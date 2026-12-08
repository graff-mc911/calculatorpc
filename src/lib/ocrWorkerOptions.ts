/**
 * Tesseract runs from our own origin (files copied by scripts/copy-ocr-assets.mjs).
 * Only the language data (plain data, not code) still comes from cdn.jsdelivr.net.
 * workerBlobURL:false → the worker is a normal same-origin script, so CSP needs no blob: workers.
 */
export function ocrWorkerOptions(): {
  workerPath: string;
  corePath: string;
  workerBlobURL: boolean;
  errorHandler: (err: unknown) => void;
} {
  const base = `${window.location.origin}/vendor/tesseract`;
  return {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    workerBlobURL: false,
    // Without a handler tesseract.js re-throws worker errors (e.g. language data offline) as an
    // uncaught exception. The job promise is still rejected, and callers fall back gracefully.
    errorHandler: (err) => console.warn('[ocr]', err),
  };
}
