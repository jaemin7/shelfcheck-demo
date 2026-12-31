export const shared = import.meta.env?.MODE === 'share'
const storageKey = 'shelfcheck.example.access.v1'

export function keyFromLink(value) {
  return /#k=([A-Za-z0-9_-]{22})(?:$|[&\s])/.exec(value.trim())?.[1] || ''
}
export function accessKey() {
  if (!shared) return ''
  const incoming = keyFromLink(location.hash)
  if (incoming) return incoming
  try { return localStorage.getItem(storageKey) || '' } catch { return '' }
}
export function rememberAccess(secret) {
  try {
    localStorage.setItem(storageKey, secret)
    return localStorage.getItem(storageKey) === secret
  } catch { return false }
}
export async function openCatalog(buffer, secret) {
  const raw = atob(secret.replaceAll('-','+').replaceAll('_','/') + '==')
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(raw, c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt'])
  const data = new Uint8Array(buffer)
  return crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12)}, key, data.subarray(12))
}
