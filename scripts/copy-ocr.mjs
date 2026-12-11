// Copies the OCR engine (tesseract.js worker, LSTM cores and English data) to
// public/ocr so the app serves it itself. Runs before dev and build.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const packageDir = (sName) => dirname(require.resolve(`${sName}/package.json`))
const sOut = 'public/ocr'
mkdirSync(sOut, { recursive: true })

const aFiles = [
  [join(packageDir('tesseract.js'), 'dist/worker.min.js'), 'worker.min.js'],
  ...['', 'simd-', 'relaxedsimd-'].map((sVariant) => [join(packageDir('tesseract.js-core'), `tesseract-core-${sVariant}lstm.wasm.js`), `tesseract-core-${sVariant}lstm.wasm.js`]),
  [join(packageDir('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'), 'eng.traineddata.gz'],
]
for (const [sFrom, sTo] of aFiles) copyFileSync(sFrom, join(sOut, sTo))
console.log(`OCR: ${aFiles.length} files in ${sOut}`)
