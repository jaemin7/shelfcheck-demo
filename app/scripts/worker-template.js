const prefix = 'seoga-' + self.registration.scope + '-'
const current = prefix + '__REV__'
const files = __FILES__
const hashes = __HASHES__
const urls = new Set(files.map(file => new URL(file, self.registration.scope).href))

// Fetch in small batches on phones. A server's HTML fallback or a partial
// model must never become the user's only offline copy.
async function store(cache, file) {
  const url = new URL(file, self.registration.scope).href
  const response = await fetch(url, {cache:'reload'})
  if (response.status !== 200 || response.type === 'opaque') throw Error(file)
  const type = response.headers.get('Content-Type') || ''
  if (file.endsWith('.js') && !/javascript|ecmascript/i.test(type)) throw Error(file)
  if (file !== 'index.html' && /text\/html/i.test(type)) throw Error(file)
  if (hashes[file]) {
    const data = await response.clone().arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', data)
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
    if (!hashes[file].includes(hash)) throw Error(file)
  }
  if (response.redirected && file === 'index.html') {
    const headers = new Headers(response.headers)
    headers.delete('content-encoding')
    headers.delete('content-length')
    await cache.put(url, new Response(response.body,{headers}))
  } else await cache.put(url, response)
}

async function ensureStored() {
  const cache = await caches.open(current)
  const saved = new Set((await cache.keys()).map(req => req.url))
  const missing = files.filter(file => !saved.has(new URL(file, self.registration.scope).href))
  for (let i = 0; i < missing.length; i += 3) {
    await Promise.all(missing.slice(i,i+3).map(file => store(cache,file)))
  }
  const keys = new Set((await cache.keys()).map(req => req.url))
  return [...urls].every(url => keys.has(url))
}

self.addEventListener('install', event => {
  event.waitUntil(ensureStored().then(ok => { if (!ok) throw Error('Incomplete install') }))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== current) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('message', event => {
  if (event.data !== 'verify-offline' || !event.ports[0]) return
  event.waitUntil(ensureStored().then(ok => event.ports[0].postMessage(ok),
    () => event.ports[0].postMessage(false)))
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  url.search = url.hash = ''
  const key = url.href === self.registration.scope ? url.href + 'index.html' : url.href
  if (!urls.has(key)) return
  event.respondWith(caches.open(current).then(async cache => {
    const cached = await cache.match(key, {ignoreVary:true})
    if (cached) return cached
    await store(cache, decodeURIComponent(key.slice(self.registration.scope.length)))
    return cache.match(key, {ignoreVary:true})
  }))
})
