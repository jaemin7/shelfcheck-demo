import { basename } from 'node:path'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'

mkdirSync('static/ocr', { recursive: true })
for (const asset of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js/dist/worker.min.js.LICENSE.txt',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
]) copyFileSync('node_modules/' + asset, 'static/ocr/' + basename(asset))

mkdirSync('static/notices', { recursive: true })
for (const name of ['pretendard', 'lucide-react', 'react', 'react-dom', 'fflate', '@noble/hashes', 'tesseract.js-core', 'tesseract.js']) {
  const path = 'node_modules/' + name + '/'
  const license = ['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'dist/LICENSE.txt'].find(file => existsSync(path + file))
  if (license) copyFileSync(path + license, 'static/notices/' + name.replace('/', '-') + '.txt')
}
