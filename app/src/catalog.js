import { sha256 } from '@noble/hashes/sha2'
import { gunzipSync } from 'fflate'
import url from '../public/catalog.json.gz?url'
import { shared, openCatalog } from './share.js'

export const android = location.hostname === 'appassets.androidplatform.net'
const ios = location.protocol === 'shelfcheck:' && location.hostname === 'local'
export const expectedCount = __CATALOG_COUNT__

export async function loadCatalog(secret) {
  const path = new URL(url, document.baseURI).href
  let dataBuffer
  try {
    const response = await fetch(path)
    if (!response.ok) throw new Error('도서 목록을 불러오지 못했습니다.')
    dataBuffer = await response.arrayBuffer()
  } catch (e) {
    if (!ios) throw e
    dataBuffer = await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('GET', path)
      request.responseType = 'arraybuffer'
      request.onload = () => request.response?.byteLength ? resolve(request.response) : reject(e)
      request.onerror = () => reject(e)
      request.send()
    })
  }
  if (shared) dataBuffer = await openCatalog(dataBuffer, secret)
  const packed = new Uint8Array(dataBuffer)
  const bytes = packed[0] === 0x1f && packed[1] === 0x8b ? gunzipSync(packed) : packed
  const digest = crypto.subtle ? await crypto.subtle.digest('SHA-256', bytes) : sha256(bytes)
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  if (hash !== __CATALOG_HASH__) throw new Error('도서 목록이 손상되었습니다.')
  const data = JSON.parse(new TextDecoder().decode(bytes))
  if (data.count !== expectedCount || Object.keys(data.books).length !== expectedCount) {
    throw new Error('도서 목록의 권수가 일치하지 않습니다.')
  }
  return data.books
}

export async function installOffline() {
  if (android || ios) return true
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return false
  const sw = navigator.serviceWorker
  // An installed app must never wait on a network update when launched offline.
  const previous = await sw.getRegistration()
  if (!previous?.active) {
    const registration = await sw.register('./sw.js')
    const installing = registration.installing
    if (installing) await new Promise((resolve, reject) => {
      function changed() {
        if (installing.state === 'activated') resolve()
        if (installing.state === 'redundant') reject(new Error('저장에 실패했어요.'))
      }
      installing.addEventListener('statechange', changed)
      changed()
    })
  }
  await sw.ready
  if (!sw.controller) await new Promise(resolve => sw.addEventListener('controllerchange',resolve,{once:true}))
  const channel = new MessageChannel()
  const verified = new Promise(resolve => {
    const timeout = setTimeout(() => resolve(false), 45000)
    channel.port1.onmessage = ({data}) => { clearTimeout(timeout); resolve(data === true) }
  })
  sw.controller.postMessage('verify-offline',[channel.port2])
  const ok = await verified
  channel.port1.close()
  if (ok) navigator.storage?.persist?.().catch(() => {})
  return ok
}
