import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { CONTENT_TYPE_BY_EXT, resolveMediaPath } from "@/lib/media-storage";

/**
 * Sert les photos/vidéos du fil (stockées hors de public/, voir
 * media-storage.ts) aux seuls membres connectés. Gère les requêtes
 * partielles (Range) : indispensable pour lire et avancer dans une vidéo,
 * en particulier sur Safari/iPhone qui refuse de lire sans.
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return new Response("Non autorisé", { status: 401 });

  const { path: segments } = await ctx.params;
  const relative = segments.join("/");
  const absolute = resolveMediaPath(relative);
  const ext = path.extname(relative).slice(1).toLowerCase();
  const contentType = CONTENT_TYPE_BY_EXT[ext];
  if (!absolute || !contentType) return new Response("Introuvable", { status: 404 });

  let size: number;
  try {
    size = (await fsp.stat(absolute)).size;
  } catch {
    return new Response("Introuvable", { status: 404 });
  }

  // Noms de fichiers aléatoires et jamais réécrits : cache long côté navigateur.
  const baseHeaders = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };

  const range = request.headers.get("range");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;

  if (match && (match[1] || match[2])) {
    let start: number;
    let end: number;
    if (match[1]) {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    } else {
      // "bytes=-500" : les 500 derniers octets
      start = Math.max(0, size - Number(match[2]));
      end = size - 1;
    }

    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }

    const stream = Readable.toWeb(fs.createReadStream(absolute, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = Readable.toWeb(fs.createReadStream(absolute)) as ReadableStream;
  return new Response(stream, { headers: { ...baseHeaders, "Content-Length": String(size) } });
}
