// Copies the Tesseract worker + WASM core from node_modules into public/vendor/tesseract so OCR
// code runs from our own origin (no third-party script execution; CSP can stay strict).
// Runs automatically before `vite build` / `vite` (npm prebuild/predev). Output is git-ignored.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const out = join(process.cwd(), 'public', 'vendor', 'tesseract');
mkdirSync(out, { recursive: true });
const tjs = dirname(require.resolve('tesseract.js/package.json'));
const core = dirname(require.resolve('tesseract.js-core/package.json'));
const files = [
  [join(tjs, 'dist', 'worker.min.js'), 'worker.min.js'],
  // OEM 1 (LSTM only) is used everywhere → only the *-lstm cores are ever requested
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((f) => [join(core, f), f]),
];
for (const [from, name] of files) {
  if (!existsSync(from)) throw new Error(`OCR asset missing: ${from}`);
  copyFileSync(from, join(out, name));
}
console.log(`OCR assets → public/vendor/tesseract (${files.length} files)`);
