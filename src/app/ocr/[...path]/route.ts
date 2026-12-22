import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Fichiers du moteur de lecture gratuite (Tesseract, OCR dans le navigateur
 * de l'admin) servis par le site lui-même : pas de CDN externe (bloqué par
 * la CSP), et la photo du groupe ne quitte jamais le téléphone.
 *
 * Liste fermée : seuls ces fichiers de node_modules sont exposés.
 */

const CORE_VARIANTS = ["", "-simd", "-relaxedsimd", "-lstm", "-simd-lstm", "-relaxedsimd-lstm"];

const FILES: Record<string, { file: string; type: string }> = {
  "worker.min.js": { file: "node_modules/tesseract.js/dist/worker.min.js", type: "text/javascript; charset=utf-8" },
  // Données de langue compressées : décompressées par Tesseract lui-même
  // (surtout pas de Content-Encoding, sinon le navigateur le ferait avant).
  "lang/eng.traineddata.gz": {
    file: "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    type: "application/octet-stream",
  },
  ...Object.fromEntries(
    CORE_VARIANTS.map((variant) => [
      `core/tesseract-core${variant}.wasm.js`,
      { file: `node_modules/tesseract.js-core/tesseract-core${variant}.wasm.js`, type: "text/javascript; charset=utf-8" },
    ]),
  ),
};

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await params;
  const entry = FILES[parts.join("/")];
  if (!entry) return new Response("Not found", { status: 404 });

  try {
    // Chemins fixes de la liste ci-dessus : inutile de tracer tout le projet.
    const data = await readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), entry.file));
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": entry.type,
        // Mis à jour seulement avec les paquets : une semaine de cache suffit.
        "Cache-Control": "public, max-age=604800",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
