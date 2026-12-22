/**
 * Lecture gratuite des pseudos sur la photo du groupe : OCR Tesseract
 * exécuté dans le navigateur de l'admin (aucune clé, aucun service payant,
 * la photo ne quitte pas l'appareil). Fichiers du moteur servis par /ocr/...
 * À n'appeler que dans le navigateur.
 */
import type { Worker as TesseractWorker } from "tesseract.js";

export type OcrLine = { text: string; confidence: number };

/**
 * Plusieurs lectures de la même photo, réunies : chaque réglage rattrape
 * des noms que les autres ratent (testé sur des photos d'écran de télé de
 * biais, floues, avec reflet). "inverted" = gris inversé + contraste étiré,
 * pour le texte clair sur fond sombre des menus de jeu ; "plain" = photo
 * telle quelle (fonds clairs, Discord / WhatsApp en mode clair...).
 * Jamais d'agrandissement : il amplifie le grain et ruine la lecture.
 */
const PASSES: { longSide: number; mode: "inverted" | "plain" }[] = [
  { longSide: 1920, mode: "inverted" },
  { longSide: 1600, mode: "plain" },
  { longSide: 1600, mode: "inverted" },
];

let workerPromise: Promise<TesseractWorker> | null = null;
let onProgress: ((progress: number) => void) | null = null;

async function getWorker(): Promise<TesseractWorker> {
  workerPromise ??= (async () => {
    const mod = await import("tesseract.js");
    const tesseract = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
    const worker = await tesseract.createWorker("eng", tesseract.OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js",
      corePath: "/ocr/core",
      langPath: "/ocr/lang",
      // Worker chargé depuis notre domaine (un worker "blob:" serait bloqué par la CSP).
      workerBlobURL: false,
      logger: (message) => {
        if (message.status === "recognizing text") onProgress?.(message.progress);
      },
    });
    await worker.setParameters({
      // Texte épars : une interface de jeu, pas une page de livre.
      tessedit_pageseg_mode: tesseract.PSM.SPARSE_TEXT,
      preserve_interword_spaces: "1",
    });
    return worker;
  })().catch((error) => {
    workerPromise = null;
    throw error;
  });
  return workerPromise;
}

/** Redimensionne (sans jamais agrandir) et prépare une version de la photo. */
function renderPass(bitmap: ImageBitmap, longSide: number, mode: "inverted" | "plain"): HTMLCanvasElement {
  const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas indisponible");
  context.drawImage(bitmap, 0, 0, width, height);
  if (mode === "plain") return canvas;

  // Gris inversé, puis contraste étiré entre le 1er et le 99e centile.
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) {
    const value = 255 - Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
    pixels[i] = value;
    histogram[value] += 1;
  }
  const total = width * height;
  let low = 0;
  let high = 255;
  for (let count = 0, v = 0; v < 256; v += 1) {
    count += histogram[v];
    if (count >= total * 0.01) {
      low = v;
      break;
    }
  }
  for (let count = 0, v = 255; v >= 0; v -= 1) {
    count += histogram[v];
    if (count >= total * 0.01) {
      high = v;
      break;
    }
  }
  const range = Math.max(1, high - low);
  for (let i = 0; i < pixels.length; i += 4) {
    const value = Math.min(255, Math.max(0, ((pixels[i] - low) * 255) / range));
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

type RecognizedPage = {
  text?: string;
  blocks?: { paragraphs?: { lines?: { text: string; confidence: number }[] }[] }[] | null;
};

function pageLines(page: RecognizedPage): OcrLine[] {
  const lines: OcrLine[] = [];
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        const text = line.text.replace(/\s+/g, " ").trim();
        if (text.length >= 2) lines.push({ text, confidence: Math.round(line.confidence) });
      }
    }
  }
  if (lines.length > 0) return lines;
  // Repli : texte brut, sans indice de confiance.
  return (page.text ?? "")
    .split("\n")
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter((text) => text.length >= 2)
    .map((text) => ({ text, confidence: 60 }));
}

/** Lit les lignes de texte de la photo (0 → 1 dans `progress` pendant la lecture). */
export async function readTextLinesFromPhoto(file: Blob, progress?: (value: number) => void): Promise<OcrLine[]> {
  const [bitmap, worker] = await Promise.all([
    createImageBitmap(file, { imageOrientation: "from-image" }),
    getWorker(),
  ]);

  // Même texte lu par plusieurs passes : on garde la meilleure confiance.
  const best = new Map<string, OcrLine>();
  try {
    for (const [index, pass] of PASSES.entries()) {
      onProgress = (value) => progress?.((index + value) / PASSES.length);
      const { data } = await worker.recognize(renderPass(bitmap, pass.longSide, pass.mode), {}, { text: true, blocks: true });
      for (const line of pageLines(data as unknown as RecognizedPage)) {
        const previous = best.get(line.text);
        if (!previous || previous.confidence < line.confidence) best.set(line.text, line);
      }
    }
  } finally {
    onProgress = null;
    bitmap.close();
  }
  progress?.(1);
  return [...best.values()];
}
