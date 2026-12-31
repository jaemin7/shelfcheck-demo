import test from 'node:test'
import assert from 'node:assert/strict'

// Emulate the native bridge. Neither shortcut sends a URL or the copied records.
test('Android sheet shortcuts are isolated even when the registration destination is absent', async t => {
  const oldLocation = globalThis.location
  const oldWindow = globalThis.window
  t.after(() => {
    if (oldLocation === undefined) delete globalThis.location
    else globalThis.location = oldLocation
    if (oldWindow === undefined) delete globalThis.window
    else globalThis.window = oldWindow
  })
  globalThis.location = { protocol: 'https:', hostname: 'appassets.androidplatform.net' }
  const messages = []
  const postMessage = raw => messages.push(JSON.parse(raw))
  for (const [index, bridge] of [
    { postMessage },
    { postMessage, hasRegistrationSheet: () => false },
    { postMessage, hasRegistrationSheet: () => true },
  ].entries()) {
    globalThis.window = { ShelfCamera: bridge }
    const { openAndroidSheet, openRegistrationSheet } = await import('../src/native.js?bridge=' + index)
    messages.length = 0
    openAndroidSheet()
    assert.deepEqual(messages, [{ action: 'openSheet' }])
    if (index === 2) {
      messages.length = 0
      openRegistrationSheet({ url: 'ignored', records: ['E000001'] })
      assert.deepEqual(messages, [{ action: 'openRegistrationSheet' }])
    } else {
      assert.equal(openRegistrationSheet, null)
    }
  }
  globalThis.location.hostname = 'localhost'
  const web = await import('../src/native.js?bridge=web')
  assert.equal(web.openRegistrationSheet, null)
  assert.equal(web.openAndroidSheet, null)
})
