"use client";

// OCR fallback for PDFs that are just images (Canva exports, scans, "print to image").
// Runs fully in the browser: pdf.js renders each page, Tesseract reads the text.
// Nothing is uploaded; the first run downloads the English language data (~10 MB) and caches it.

const MAX_PAGES = 2; // resumes are 1-2 pages; keeps OCR under ~15s
const SCALE = 2.2; // render resolution; higher reads small fonts better

export async function ocrPdf(file: File, onProgress?: (pct: number) => void): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  // Worker file is copied to /public from the same installed pdfjs-dist version.
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = Math.min(pdf.numPages, MAX_PAGES);

  const { createWorker } = await import("tesseract.js");
  let pageIndex = 0;
  const worker = await createWorker("eng", 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") onProgress?.(Math.round(((pageIndex + m.progress) / pages) * 100));
    },
  });

  try {
    const out: string[] = [];
    for (pageIndex = 0; pageIndex < pages; pageIndex++) {
      const page = await pdf.getPage(pageIndex + 1);
      const viewport = page.getViewport({ scale: SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas not supported");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const { data } = await worker.recognize(canvas);
      out.push(data.text);
    }
    return out.join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  } finally {
    await worker.terminate();
    await pdf.destroy();
  }
}
