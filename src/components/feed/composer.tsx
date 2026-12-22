"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Megaphone, X } from "lucide-react";
import { MAX_MEDIA_PER_POST, MAX_POST_LENGTH } from "@/lib/feed-types";
import { Avatar } from "@/components/feed/avatar";

type Picked = { id: string; file: File; url: string; kind: "IMAGE" | "VIDEO" };

const MAX_VIDEO_MB = 80;

/**
 * Réduit une grosse photo (souvent 4-8 Mo sur téléphone) avant l'envoi :
 * 2048 px de côté max, JPEG qualité 0,85. Les GIF (animés) et les petites
 * images partent telles quelles.
 */
async function shrinkImage(file: File): Promise<File> {
  if (file.type === "image/gif" || file.size < 1.2 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function Composer({ userName, isAdmin }: { userName: string; isAdmin: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [notifyAll, setNotifyAll] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);

  // Libère les aperçus (URL blob:) quand ils ne servent plus.
  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);
  useEffect(() => () => pickedRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  useEffect(() => {
    if (open) textArea.current?.focus();
  }, [open]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    const next: Picked[] = [];
    for (const file of Array.from(list)) {
      const kind = file.type.startsWith("video/") ? "VIDEO" : file.type.startsWith("image/") ? "IMAGE" : null;
      if (!kind) {
        setError(`« ${file.name} » n’est ni une photo ni une vidéo.`);
        continue;
      }
      if (kind === "VIDEO" && file.size > MAX_VIDEO_MB * 1024 * 1024) {
        setError(`La vidéo « ${file.name} » dépasse ${MAX_VIDEO_MB} Mo.`);
        continue;
      }
      next.push({ id: `${Date.now()}-${Math.random()}`, file, url: URL.createObjectURL(file), kind });
    }
    setPicked((current) => {
      const merged = [...current, ...next];
      if (merged.length > MAX_MEDIA_PER_POST) {
        setError(`${MAX_MEDIA_PER_POST} fichiers maximum par publication.`);
        merged.slice(MAX_MEDIA_PER_POST).forEach((p) => URL.revokeObjectURL(p.url));
      }
      return merged.slice(0, MAX_MEDIA_PER_POST);
    });
    setOpen(true);
  }

  function removePicked(id: string) {
    setPicked((current) => {
      const target = current.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return current.filter((p) => p.id !== id);
    });
  }

  function reset() {
    picked.forEach((p) => URL.revokeObjectURL(p.url));
    setPicked([]);
    setBody("");
    setNotifyAll(false);
    setProgress(null);
    setError(null);
    setOpen(false);
  }

  async function publish() {
    if (progress !== null) return;
    if (!body.trim() && picked.length === 0) {
      setError("Écris quelque chose ou ajoute une photo/vidéo.");
      return;
    }
    setError(null);
    setProgress(0);

    const form = new FormData();
    form.set("body", body.trim());
    if (notifyAll) form.set("notifyAll", "1");
    for (const p of picked) {
      form.append("media", p.kind === "IMAGE" ? await shrinkImage(p.file) : p.file);
    }

    // XMLHttpRequest plutôt que fetch : lui seul donne la progression de
    // l'envoi (utile pour une vidéo sur la 4G).
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/feed/posts");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let message = "La publication a échoué. Réessaie.";
      try {
        const data = JSON.parse(xhr.responseText) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        if (xhr.status === 413) message = "Fichier trop lourd pour le serveur.";
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        reset();
        router.refresh();
      } else {
        setProgress(null);
        setError(message);
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("Connexion perdue pendant l’envoi. Réessaie.");
    };
    xhr.send(form);
  }

  const busy = progress !== null;

  return (
    <section className="neon-card p-4" aria-label="Nouvelle publication">
      <div className="flex items-start gap-3">
        <Avatar name={userName} />
        {open ? (
          <textarea
            ref={textArea}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MAX_POST_LENGTH}
            rows={3}
            disabled={busy}
            placeholder="Quoi de neuf ? Un clip, une photo de la soirée, un message…"
            className="min-h-[84px] flex-1 resize-y rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/25"
          />
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-10 flex-1 items-center rounded-full border border-white/10 bg-white/[0.04] px-4 text-left text-sm text-white/45 hover:bg-white/[0.07]"
          >
            Quoi de neuf, {userName.split(" ")[0]} ?
          </button>
        )}
        {!open ? (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="btn-ghost h-10 w-10 rounded-full p-0"
            aria-label="Ajouter une photo ou une vidéo"
          >
            <ImagePlus className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {open ? (
        <div className="mt-3 grid gap-3">
          {picked.length > 0 ? (
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              {picked.map((p) => (
                <div key={p.id} className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-black">
                  {p.kind === "VIDEO" ? (
                    <video src={p.url} muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:)
                    <img src={p.url} alt="" className="h-full w-full object-cover" />
                  )}
                  {p.kind === "VIDEO" ? (
                    <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[10px] font-bold text-white">VIDÉO</span>
                  ) : null}
                  {!busy ? (
                    <button
                      type="button"
                      onClick={() => removePicked(p.id)}
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"
                      aria-label="Retirer ce fichier"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {isAdmin ? (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
              <input
                type="checkbox"
                checked={notifyAll}
                onChange={(e) => setNotifyAll(e.target.checked)}
                disabled={busy}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span className="text-sm">
                <span className="flex items-center gap-1.5 font-bold text-white">
                  <Megaphone className="h-4 w-4" /> Notifier tous les joueurs
                </span>
                <span className="text-xs text-white/50">Chaque joueur reçoit une alerte (et une notification sur son téléphone s’il les a activées).</span>
              </span>
            </label>
          ) : null}

          {error ? <p className="text-sm text-red-300">{error}</p> : null}

          {busy ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${progress}%` }} />
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={busy}
              className="btn-ghost h-10 gap-2 rounded-full px-3 text-sm"
            >
              <ImagePlus className="h-5 w-5" /> Photo / vidéo
            </button>
            <div className="flex-1" />
            <button type="button" onClick={reset} disabled={busy} className="btn-ghost h-10 rounded-full px-3 text-sm">
              Annuler
            </button>
            <button type="button" onClick={publish} disabled={busy} className="neon-button h-10 rounded-full px-5 text-sm">
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> {progress}%
                </>
              ) : (
                "Publier"
              )}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
