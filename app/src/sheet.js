import { openCatalog } from './share.js'

// Only the encrypted spreadsheet ID ships in the public bundle. It uses the
// invitation key and its own random nonce in the same format as the catalog.
const sealedId = __SEALED_SHEET_ID__

export async function inputSheetUrl(secret) {
  if (!sealedId) return ''
  const bytes = Uint8Array.from(atob(sealedId), c => c.charCodeAt(0))
  const id = new TextDecoder().decode(await openCatalog(bytes, secret))
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return ''
  return 'https://docs.google.com/spreadsheets/d/' + id + '/edit?usp=sharing'
}
