const ios = location.protocol === 'shelfcheck:' && window.webkit?.messageHandlers?.shelfScanner
const android = location.hostname === 'appassets.androidplatform.net' && window.ShelfCamera
export const hasNativeCamera = !!(ios || android)

// The Android activity owns the approved destination, even before a scan.
export const openAndroidSheet = android && typeof android.postMessage === 'function'
  ? () => android.postMessage(JSON.stringify({ action: 'openSheet' }))
  : null

// Older Android builds and builds without a registration sheet have no shortcut.
export const openRegistrationSheet = openAndroidSheet && typeof android.hasRegistrationSheet === 'function'
  && android.hasRegistrationSheet()
  ? () => android.postMessage(JSON.stringify({ action: 'openRegistrationSheet' }))
  : null

export function sendCamera(action, session, payload = {}) {
  const message = { action, session, ...payload }
  if (ios) ios.postMessage(message)
  else if (android) android.postMessage(JSON.stringify(message))
}

// Convert CSS viewport coordinates to the native preview's coordinate system.
// Nothing from the video stream is handed to JS, only validated text strings.
export function connectPreview(node, session, onEvent) {
  const rect = () => {
    const { left, top, width, height } = node.getBoundingClientRect()
    return { left, top, width, height, viewportWidth: innerWidth, viewportHeight: innerHeight }
  }
  let frame = 0
  function position() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0
      sendCamera('layout', session, { rect: rect() })
    })
  }
  const observer = new ResizeObserver(position)
  observer.observe(node)
  window.addEventListener('scroll', position, { passive: true })
  window.addEventListener('resize', position)
  window.visualViewport?.addEventListener('resize', position)
  window.shelfScanEvent = event => {
    if (event?.session === session) onEvent(event)
  }
  document.documentElement.classList.add('native-preview')
  sendCamera('start', session, { rect: rect() })
  return () => {
    observer.disconnect()
    window.removeEventListener('scroll', position)
    window.removeEventListener('resize', position)
    window.visualViewport?.removeEventListener('resize', position)
    cancelAnimationFrame(frame)
    delete window.shelfScanEvent
    document.documentElement.classList.remove('native-preview')
    sendCamera('stop', session)
  }
}
