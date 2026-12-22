"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, ClipboardList, Loader2, TriangleAlert, UserPlus, X } from "lucide-react";
import { syncQueueFromGroupList, type GroupSyncResult } from "@/server/mix/group-photo-sync";
import type { MixGameKey } from "@/lib/mix-games";

type GroupPhotoSyncProps = {
  game: MixGameKey;
  gameLabel: string;
  /** La lecture IA est configurée côté serveur (ANTHROPIC_API_KEY). */
  photoEnabled: boolean;
};

/** Réduit la photo (2000 px max, JPEG) : envoi rapide même en 4G, et sous la limite de l'API. */
async function compressImage(file: File): Promise<Blob> {
  const MAX_SIDE = 2000;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    // Format que le navigateur ne sait pas décoder (HEIC sur ordinateur...) :
    // on envoie tel quel, le serveur expliquera s'il ne peut pas le lire.
    return file;
  }
}

function NameLine({ label, names, tone }: { label: string; names: string[]; tone: string }) {
  if (names.length === 0) return null;
  return (
    <p className="text-sm text-white/80">
      <span className={`font-semibold ${tone}`}>
        {label} ({names.length}) :
      </span>{" "}
      {names.join(", ")}
    </p>
  );
}

/**
 * Photo du groupe (admin) : met la file à jour d'un coup — les présents
 * entrent, les absents sortent. La génération reste manuelle : l'admin
 * vérifie la file juste en dessous puis clique sur Générer.
 */
export function GroupPhotoSync({ game, gameLabel, photoEnabled }: GroupPhotoSyncProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<GroupSyncResult | null>(null);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [showPaste, setShowPaste] = useState(!photoEnabled);
  const [pasted, setPasted] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (thumbnail) URL.revokeObjectURL(thumbnail);
    };
  }, [thumbnail]);

  const run = (data: FormData) => {
    data.set("game", game);
    startTransition(async () => {
      const res = await syncQueueFromGroupList(data);
      setResult(res);
      if (res.ok) {
        setPasted("");
        router.refresh();
      }
    });
  };

  const sendPhoto = async (file: File) => {
    const blob = await compressImage(file);
    setThumbnail(URL.createObjectURL(blob));
    const data = new FormData();
    data.set("photo", blob, blob instanceof File ? blob.name : "groupe.jpg");
    run(data);
    if (fileRef.current) fileRef.current.value = "";
  };

  const sendPasted = () => {
    const data = new FormData();
    data.set("names", pasted);
    run(data);
  };

  const done = result?.ok ? result : null;
  const changed = done
    ? done.added.length + done.removed.length + done.guests.length + done.needRank.length + done.toCheck.length > 0
    : false;

  return (
    <div className="grid gap-3">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void sendPhoto(file);
        }}
      />

      <button
        type="button"
        disabled={!photoEnabled || pending}
        onClick={() => fileRef.current?.click()}
        className="neon-button w-full px-4 py-3.5 text-base"
      >
        {pending && !showPaste ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" /> Lecture des pseudos…
          </>
        ) : (
          <>
            <Camera className="h-5 w-5" /> {done ? "Nouvelle photo du groupe" : "Photo du groupe"}
          </>
        )}
      </button>

      {!photoEnabled ? (
        <p className="flex items-start gap-2 text-xs text-amber-300">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Lecture de photo pas encore activée sur le serveur (clé ANTHROPIC_API_KEY). Colle la liste des pseudos en attendant.
        </p>
      ) : !done ? (
        <p className="neon-text-muted text-xs">
          Photographie l’écran du groupe : les joueurs présents entrent dans la file, ceux qui n’y sont plus en sortent.
        </p>
      ) : null}

      {result && !result.ok ? (
        <p className="text-sm font-medium text-rose-400" role="alert">
          {result.message}
        </p>
      ) : null}

      {done ? (
        <div className="relative rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.07] p-3.5" role="status">
          <button
            type="button"
            onClick={() => setResult(null)}
            className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-white/50 hover:bg-white/10 hover:text-white"
            aria-label="Fermer le résumé"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-3 pr-8">
            {thumbnail && done.source === "photo" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbnail} alt="Photo envoyée" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" />
            )}
            <p className="font-bold text-emerald-200">
              {changed ? "File" : "File déjà à jour"} {gameLabel} : {done.total} joueur{done.total > 1 ? "s" : ""}
            </p>
          </div>

          <div className="mt-2 grid gap-1">
            <NameLine label="Connectés" names={done.added} tone="text-emerald-300" />
            <NameLine label="Invités" names={done.guests} tone="text-sky-300" />
            <NameLine label="Retirés" names={done.removed} tone="text-rose-300" />
            {done.toCheck.length > 0 ? (
              <p className="text-sm text-white/80">
                <span className="font-semibold text-amber-300">À vérifier :</span>{" "}
                {done.toCheck.map((c) => `« ${c.raw} » → ${c.name}`).join(", ")}
              </p>
            ) : null}
            {done.needRank.length > 0 ? (
              <p className="text-sm text-amber-300">
                Non inscrits, à ajouter en invités avec leur rang : {done.needRank.join(", ")}
              </p>
            ) : null}
          </div>

          {done.generatorNote ? (
            <p className="mt-2 text-sm text-amber-300">{done.generatorNote}</p>
          ) : (
            <p className="neon-text-muted mt-2 text-xs">
              Vérifie la file ci-dessous, ajoute ou retire quelqu’un si besoin, puis clique sur « Générer les équipes ».
            </p>
          )}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setShowPaste((v) => !v)}
        className="btn-ghost justify-start px-0 py-1 text-sm"
        aria-expanded={showPaste}
      >
        <ClipboardList className="h-4 w-4" /> {showPaste ? "Masquer la liste de pseudos" : "Ou coller une liste de pseudos"}
      </button>

      {showPaste ? (
        <div className="grid gap-2">
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={4}
            placeholder={"Un pseudo par ligne\nDylan93\nPeneloPRO\n..."}
            className="w-full px-3 py-2.5 text-sm"
          />
          <button
            type="button"
            disabled={pending || pasted.trim().length === 0}
            onClick={sendPasted}
            className="neon-button-secondary px-4 py-3 text-sm"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Mettre la file à jour
          </button>
        </div>
      ) : null}
    </div>
  );
}
