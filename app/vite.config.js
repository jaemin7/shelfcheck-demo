import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

// The local XLSX export is intentionally excluded from source control and public copying.
const catalog = gunzipSync(readFileSync('public/catalog.json.gz'))
const hash = createHash('sha256').update(catalog).digest('hex')
const count = JSON.parse(catalog).count

export default defineConfig({
  base: './',
  publicDir: 'static',
  plugins: [react()],
  define: {
    __SEALED_SHEET_ID__: JSON.stringify(''),
    __CATALOG_HASH__: JSON.stringify(hash),
    __CATALOG_COUNT__: count,
  },
  // Even a five-row catalog is fetched as a distinct file on Android and in the PWA.
  build: { target: 'es2020', assetsInlineLimit: 0 },
})
