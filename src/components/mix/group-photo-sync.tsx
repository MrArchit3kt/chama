"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, CheckCircle2, ClipboardList, Loader2, Plus, ScanText, UserPlus, X } from "lucide-react";
import {
  previewGroupNames,
  syncQueueFromGroupList,
  type GroupPreview,
  type GroupSyncResult,
} from "@/server/mix/group-photo-sync";
import { readTextLinesFromPhoto } from "@/lib/ocr-client";
import type { MixGameKey } from "@/lib/mix-games";

type GroupPhotoSyncProps = {
  game: MixGameKey;
  gameLabel: string;
  /**
   * Lecture par IA configurée côté serveur (ANTHROPIC_API_KEY) : la photo
   * est lue et appliquée en une étape. Sinon, lecture gratuite sur le
   * téléphone (OCR) suivie d'une vérification des noms par l'admin.
   */
  aiPhotoReading: boolean;
};

type Review = Extract<GroupPreview, { ok: true }>;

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

function toggled(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function ReviewSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-xs font-bold uppercase tracking-wider text-white/55">{title}</p>
      {hint ? <p className="neon-text-muted -mt-1 text-xs">{hint}</p> : null}
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/**
 * Photo du groupe (admin) : met la file à jour — les présents entrent, les
 * absents sortent. La génération reste manuelle : l'admin vérifie la file
 * juste en dessous puis clique sur Générer.
 */
export function GroupPhotoSync({ game, gameLabel, aiPhotoReading }: GroupPhotoSyncProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<GroupSyncResult | null>(null);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [pasted, setPasted] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // Lecture gratuite : progression puis aperçu à valider.
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [checkedPlayers, setCheckedPlayers] = useState<Set<string>>(new Set());
  const [checkedGuests, setCheckedGuests] = useState<Set<string>>(new Set());
  const [unknown, setUnknown] = useState<{ text: string; checked: boolean }[]>([]);
  const [kept, setKept] = useState<Set<string>>(new Set());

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
        setReview(null);
        router.refresh();
      }
    });
  };

  const readForFree = async (file: File) => {
    setOcrProgress(0);
    let lines: Awaited<ReturnType<typeof readTextLinesFromPhoto>>;
    try {
      lines = await readTextLinesFromPhoto(file, (value) => setOcrProgress(value));
    } catch {
      setOcrProgress(null);
      setResult({
        ok: false,
        message: "La lecture n’a pas pu démarrer sur cet appareil. Réessaie, ou colle la liste des pseudos.",
      });
      return;
    }
    if (lines.length === 0) {
      setOcrProgress(null);
      setResult({ ok: false, message: "Aucun texte lisible sur cette photo. Cadre l’écran du groupe de plus près, bien droit, sans reflet." });
      return;
    }
    startTransition(async () => {
      const preview = await previewGroupNames(game, lines);
      setOcrProgress(null);
      if (!preview.ok) {
        setResult(preview);
        return;
      }
      setReview(preview);
      setCheckedPlayers(new Set(preview.players.map((p) => p.id)));
      setCheckedGuests(new Set(preview.guests.map((g) => g.id)));
      setUnknown(preview.unknown.map((text) => ({ text, checked: false })));
      setKept(new Set());
    });
  };

  const sendPhoto = async (file: File) => {
    setResult(null);
    setReview(null);
    if (fileRef.current) fileRef.current.value = "";

    if (!aiPhotoReading) {
      setThumbnail(URL.createObjectURL(file));
      await readForFree(file);
      return;
    }

    const blob = await compressImage(file);
    setThumbnail(URL.createObjectURL(blob));
    const data = new FormData();
    data.set("photo", blob, blob instanceof File ? blob.name : "groupe.jpg");
    run(data);
  };

  const sendPasted = () => {
    const data = new FormData();
    data.set("names", pasted);
    run(data);
  };

  const applyReview = () => {
    if (!review) return;
    const keptPlayers = review.absent.filter((a) => a.kind === "player" && kept.has(a.id)).map((a) => a.id);
    const keptGuests = review.absent.filter((a) => a.kind === "guest" && kept.has(a.id)).map((a) => a.id);
    const selection = {
      playerIds: [...checkedPlayers, ...keptPlayers],
      guestIds: [...checkedGuests, ...keptGuests],
      newGuests: unknown.filter((u) => u.checked && u.text.trim().length > 0).map((u) => u.text.trim()),
    };
    const data = new FormData();
    data.set("selection", JSON.stringify(selection));
    run(data);
  };

  const reading = ocrProgress !== null;
  const done = result?.ok ? result : null;
  const changed = done
    ? done.added.length + done.removed.length + done.guests.length + done.needRank.length + done.toCheck.length > 0
    : false;
  const selectedCount = review
    ? checkedPlayers.size + checkedGuests.size + kept.size + unknown.filter((u) => u.checked && u.text.trim()).length
    : 0;
  const leaving = review ? review.absent.filter((a) => !kept.has(a.id)).length : 0;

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
        disabled={pending || reading}
        onClick={() => fileRef.current?.click()}
        className="neon-button w-full px-4 py-3.5 text-base"
      >
        {reading ? (
          <>
            <ScanText className="h-5 w-5 animate-pulse" /> Lecture des pseudos… {Math.round((ocrProgress ?? 0) * 100)} %
          </>
        ) : pending && !showPaste && !review ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" /> Lecture des pseudos…
          </>
        ) : (
          <>
            <Camera className="h-5 w-5" /> {done || review ? "Nouvelle photo du groupe" : "Photo du groupe"}
          </>
        )}
      </button>

      {!done && !review ? (
        <p className="neon-text-muted text-xs leading-5">
          {aiPhotoReading
            ? "Photographie l’écran du groupe : les joueurs présents entrent dans la file, ceux qui n’y sont plus en sortent."
            : "Lecture gratuite, directement sur ton téléphone : photographie l’écran du groupe bien droit et net, puis vérifie les noms reconnus avant de valider."}
        </p>
      ) : null}

      {result && !result.ok ? (
        <p className="text-sm font-medium text-rose-400" role="alert">
          {result.message}
        </p>
      ) : null}

      {review ? (
        <div className="relative grid gap-3 rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.06] p-3.5">
          <button
            type="button"
            onClick={() => setReview(null)}
            className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-white/50 hover:bg-white/10 hover:text-white"
            aria-label="Annuler"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-3 pr-8">
            {thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbnail} alt="Photo lue" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
            ) : null}
            <div className="min-w-0">
              <p className="font-bold text-cyan-100">Vérifie la lecture</p>
              <p className="neon-text-muted text-xs">Touche un nom pour le cocher ou le décocher.</p>
            </div>
          </div>

          {review.players.length > 0 ? (
            <ReviewSection title={`Reconnus (${review.players.length})`}>
              {review.players.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="chip"
                  data-active={checkedPlayers.has(p.id) ? "true" : undefined}
                  aria-pressed={checkedPlayers.has(p.id)}
                  onClick={() => setCheckedPlayers((set) => toggled(set, p.id))}
                >
                  {checkedPlayers.has(p.id) ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {p.name}
                  {!p.sure ? <span className="text-amber-300">· lu « {p.read} »</span> : null}
                </button>
              ))}
            </ReviewSection>
          ) : (
            <p className="text-sm text-amber-300">Aucun joueur inscrit reconnu sur la photo.</p>
          )}

          {review.guests.length > 0 ? (
            <ReviewSection title={`Invités déjà connus (${review.guests.length})`}>
              {review.guests.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="chip"
                  data-active={checkedGuests.has(g.id) ? "true" : undefined}
                  aria-pressed={checkedGuests.has(g.id)}
                  onClick={() => setCheckedGuests((set) => toggled(set, g.id))}
                >
                  {checkedGuests.has(g.id) ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {g.nickname}
                </button>
              ))}
            </ReviewSection>
          ) : null}

          {unknown.length > 0 ? (
            <div className="grid gap-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-white/55">Pas reconnus ({unknown.length})</p>
              <p className="neon-text-muted -mt-1 text-xs">
                {game === "ROCKET_LEAGUE"
                  ? "Coche ceux qui jouent : tu les ajouteras ensuite en invités avec leur rang. Corrige l’orthographe si besoin."
                  : "Coche ceux qui jouent pour les ajouter en invités. Corrige l’orthographe si besoin ; ignore le reste."}
              </p>
              {unknown.map((u, index) => (
                <div key={index} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                  <button
                    type="button"
                    className="chip"
                    data-active={u.checked ? "true" : undefined}
                    aria-pressed={u.checked}
                    aria-label={u.checked ? `Ne pas ajouter ${u.text}` : `Ajouter ${u.text} en invité`}
                    onClick={() =>
                      setUnknown((list) => list.map((item, i) => (i === index ? { ...item, checked: !item.checked } : item)))
                    }
                  >
                    {u.checked ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    Invité
                  </button>
                  <input
                    value={u.text}
                    onChange={(e) =>
                      setUnknown((list) => list.map((item, i) => (i === index ? { ...item, text: e.target.value } : item)))
                    }
                    maxLength={40}
                    aria-label="Pseudo lu"
                    className="w-full px-3 py-1.5 text-sm"
                  />
                </div>
              ))}
            </div>
          ) : null}

          {review.absent.length > 0 ? (
            <ReviewSection
              title={`Pas sur la photo (${review.absent.length})`}
              hint="Ils sortiront de la file. Touche un nom pour le garder (s’il est là mais n’a pas été lu)."
            >
              {review.absent.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="chip"
                  data-active={kept.has(a.id) ? "true" : undefined}
                  aria-pressed={kept.has(a.id)}
                  onClick={() => setKept((set) => toggled(set, a.id))}
                >
                  {kept.has(a.id) ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5 text-rose-300" />}
                  {a.name}
                  {kept.has(a.id) ? <span className="text-emerald-300">· gardé</span> : null}
                </button>
              ))}
            </ReviewSection>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <button
              type="button"
              disabled={pending || selectedCount === 0}
              onClick={applyReview}
              className="neon-button px-4 py-3 text-sm"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Mettre la file à jour ({selectedCount} joueur{selectedCount > 1 ? "s" : ""}
              {leaving > 0 ? `, ${leaving} sortie${leaving > 1 ? "s" : ""}` : ""})
            </button>
            <button type="button" onClick={() => setReview(null)} className="btn-ghost px-4 py-3 text-sm">
              Annuler
            </button>
          </div>
        </div>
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
