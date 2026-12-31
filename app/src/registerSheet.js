import { openCatalog } from './share.js'

// Match Android's fixed host, workbook ID and optional tab. Never accept a URL
// from the build environment or use the count sheet as a fallback.
export function registrationTargetUrl(id, gid) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return ''
  if (typeof gid !== 'string' || (gid && (!/^[0-9]{1,10}$/.test(gid) || Number(gid) > 2147483647))) return ''
  const url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit'
  return gid ? url + '?gid=' + gid + '#gid=' + gid : url
}

// Only the share build supplies an encrypted destination. A missing shortcut
// or a bad payload must leave the catalog and other sheet usable.
export async function registrationSheetUrl(secret) {
  const sealed = typeof __REGISTER_SHEET__ === 'undefined' ? '' : __REGISTER_SHEET__
  if (!sealed || !secret) return ''
  try {
    const bytes = Uint8Array.from(atob(sealed), c => c.charCodeAt(0))
    const data = JSON.parse(new TextDecoder().decode(await openCatalog(bytes, secret)))
    return registrationTargetUrl(data.id, data.gid)
  } catch {
    return ''
  }
}
