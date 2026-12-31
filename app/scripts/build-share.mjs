import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { createCipheriv, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { build } from 'vite'
import config from '../vite.config.js'
import { registrationDestination, sealRegistrationSheet } from './registration-sheet.mjs'

// Build independently from dist/ so the signed Android and native iOS bundles are unaffected.
const root = '.test-data/share'
const outDir = root + '/dist'
mkdirSync(root, { recursive:true })
mkdirSync('release', { recursive:true })
const linkFile = 'release/ShelfCheck-demo-link.txt'
const sheetId = (process.env.SHELFCHECK_DEMO_SHEET_ID || '').trim()
if (sheetId && !/^[A-Za-z0-9_-]+$/.test(sheetId)) throw Error('Expected a spreadsheet ID, not a URL')
const base = new URL(process.argv[2])
if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash) throw Error('Expected HTTPS origin')
let secret
try {
  const saved = new URL(readFileSync(linkFile,'utf8').trim())
  secret = saved.hash.slice(3)
  if (saved.origin !== base.origin || !/^#k=[A-Za-z0-9_-]{22}$/.test(saved.hash)) throw Error('Wrong origin or invalid link')
} catch (e) {
  if (e.code !== 'ENOENT') throw e
  secret = randomBytes(16).toString('base64url')
  writeFileSync(linkFile, base.href + '#k=' + secret + '\n', {flag:'wx',mode:0o600})
}
function seal(input) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-128-gcm', Buffer.from(secret,'base64url'),nonce)
  return Buffer.concat([nonce,cipher.update(input),cipher.final(),cipher.getAuthTag()])
}
const packed = readFileSync('public/catalog.json.gz')
const sealed = seal(packed)
const sealedSheet = sheetId ? seal(Buffer.from(sheetId,'utf8')).toString('base64') : ''
const registration = registrationDestination(process.env)
const sealedRegistration = sealRegistrationSheet(registration, secret)
const bin = resolve(root, 'books.bin')
writeFileSync(bin, sealed)
await build({ ...config, mode:'share', configFile:false,
  define:{...config.define, __SEALED_SHEET_ID__:JSON.stringify(sealedSheet),
    __REGISTER_SHEET__:JSON.stringify(sealedRegistration)},
  resolve: {alias:[{find:'../public/catalog.json.gz?url',replacement:bin + '?url'}]},
  build:{...config.build,outDir,emptyOutDir:true},
})
// Let installation inherit the document URL, including its local-only fragment.
const manifest = JSON.parse(readFileSync(outDir+'/manifest.webmanifest','utf8'))
delete manifest.start_url
manifest.id = './'
writeFileSync(outDir+'/manifest.webmanifest',JSON.stringify(manifest))
execFileSync(process.execPath, ['scripts/offline.js',outDir], {stdio:'inherit'})
let found = 0
let foundRegistration = false
for (const file of readdirSync(outDir,{recursive:true,withFileTypes:true})) {
  if (!file.isFile()) continue
  const body = readFileSync(resolve(file.parentPath,file.name))
  if (body.includes(secret) || file.name.includes('catalog') || body.includes(packed.subarray(0,1024))) throw Error('Unexpected private material in output')
  if (body.equals(sealed)) found++
  if (registration) {
    if (body.includes('/d/' + registration.id + '/') ||
      (registration.id.length >= 16 && body.includes(registration.id))) {
      throw Error('Unexpected registration destination in output')
    }
    if (file.name.endsWith('.js') && body.includes(sealedRegistration)) foundRegistration = true
  }
}
if (registration && !foundRegistration) throw Error('Missing sealed registration destination')
if (found !== 1) throw Error('Missing sealed catalog')
console.log('Verified share build with one encrypted catalog. Local invitation saved separately.')
