import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Stockage des photos/vidéos du fil d'actualité, HORS de public/ :
 * - Next ne sert de façon fiable que les fichiers présents au build dans
 *   public/ ; ici les fichiers arrivent en continu ;
 * - la communauté est privée : /media/... vérifie la connexion avant de
 *   servir un fichier (voir src/app/media/[...path]/route.ts) ;
 * - un dossier hors du dépôt (MEDIA_STORAGE_DIR en prod) survit aux
 *   déploiements (git pull / rsync ne l'écrasent pas).
 */

export function getMediaRoot(): string {
  const configured = process.env.MEDIA_STORAGE_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "storage", "media");
}

export const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

export const VIDEO_TYPES = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
} as const;

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 80 * 1024 * 1024;

export type MediaKind = "IMAGE" | "VIDEO";

/** Type de contenu servi pour une extension stockée. */
export const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  // Les vidéos iPhone (.mov en H.264) se lisent dans Chrome/Android si on
  // les annonce en MP4 : même codec, seul le conteneur diffère.
  mov: "video/mp4",
  webm: "video/webm",
};

/**
 * Le type déclaré par le navigateur ne prouve rien : on vérifie la
 * signature binaire réelle du fichier avant de l'écrire.
 */
export function detectMediaType(buffer: Buffer): { mime: string; kind: MediaKind } | null {
  const ascii = (start: number, end: number) => buffer.subarray(start, end).toString("ascii");

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: "image/jpeg", kind: "IMAGE" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: "image/png", kind: "IMAGE" };
  }
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", kind: "IMAGE" };
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return { mime: "image/gif", kind: "IMAGE" };
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { mime: "video/webm", kind: "VIDEO" };
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    return { mime: brand === "qt  " ? "video/quicktime" : "video/mp4", kind: "VIDEO" };
  }
  return null;
}

/** Écrit le fichier sous un nom aléatoire et renvoie son chemin relatif ("feed/2026-12/xxx.jpg"). */
export async function saveMediaFile(buffer: Buffer, mime: string, folder = "feed"): Promise<string> {
  const ext =
    IMAGE_TYPES[mime as keyof typeof IMAGE_TYPES] ?? VIDEO_TYPES[mime as keyof typeof VIDEO_TYPES];
  if (!ext) throw new Error(`Type de média non pris en charge : ${mime}`);

  const month = new Date().toISOString().slice(0, 7);
  const relative = path.posix.join(folder, month, `${crypto.randomBytes(16).toString("hex")}.${ext}`);
  const absolute = path.join(getMediaRoot(), relative);

  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, buffer, { flag: "wx" });
  return relative;
}

/**
 * Chemin absolu d'un média à partir de son chemin relatif, ou null s'il
 * tente de sortir du dossier de stockage ("../").
 */
export function resolveMediaPath(relative: string): string | null {
  const root = getMediaRoot();
  const absolute = path.resolve(root, relative);
  return absolute.startsWith(root + path.sep) ? absolute : null;
}

export async function deleteMediaFile(relative: string): Promise<void> {
  const absolute = resolveMediaPath(relative);
  if (!absolute) return;
  try {
    await fs.unlink(absolute);
  } catch {
    // déjà supprimé : rien à faire
  }
}

/** URL publique (route protégée) d'un média stocké. */
export function mediaUrl(relative: string): string {
  return `/media/${relative}`;
}
