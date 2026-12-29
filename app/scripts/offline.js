import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

const dir = process.argv[2] || 'dist'
const files = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => entry.parentPath.replaceAll('\\', '/').slice(dir.length) + '/' + entry.name)
  .map(name => name.replace(/^\//, '')).sort()

const hash = createHash('sha256')
const template = readFileSync('scripts/worker-template.js', 'utf8')
hash.update(template)
const hashes = {}
for (const file of files) {
  const content = readFileSync(dir + '/' + file)
  hash.update(file).update(content)
  if (/\.(?:js|wasm|bin|gz|woff2)$/.test(file)) {
    // CDNs may serve a .gz resource as gzip-encoded or as the original archive.
    const forms = file.endsWith('.gz') ? [content, gunzipSync(content)] : [content]
    hashes[file] = forms.map(bytes => createHash('sha256').update(bytes).digest('hex'))
  }
}
const revision = hash.digest('hex').slice(0, 16)
writeFileSync(dir + '/sw.js', template.replace('__REV__', revision).replace('__FILES__', JSON.stringify(files)).replace('__HASHES__', JSON.stringify(hashes)))
console.log('Offline assets:', files.length, revision)
