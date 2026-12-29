// Match exactly the portion visible through the centered object-fit:cover video.
export function capture(video, canvas, zoom) {
  const width = video.clientWidth, height = video.clientHeight
  const scale = Math.min(video.videoWidth / width, video.videoHeight / height) / zoom
  const sw = width * scale, sh = height * scale
  const factor = Math.min(1, 1280 / Math.max(sw, sh))
  const w = Math.round(sw * factor), h = Math.round(sh * factor)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(video,(video.videoWidth-sw)/2,(video.videoHeight-sh)/2,sw,sh,0,0,w,h)
  return context.getImageData(0,0,w,h)
}

// Camera controls are optional. Some WebViews silently ignore unsupported options.
export async function focus(track, point) {
  const caps = track?.getCapabilities?.() || {}
  const options = {}
  if (point) {
    if (!caps.pointsOfInterest && !navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest) return
    options.pointsOfInterest = [point]
  }
  if (caps.focusMode?.includes('continuous')) options.focusMode = 'continuous'
  if (caps.exposureMode?.includes('continuous')) options.exposureMode = 'continuous'
  if (Object.keys(options).length === 0) return
  try {
    await track.applyConstraints({ advanced: [options] })
  } catch {
    if (options.focusMode) await track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(() => {})
  }
}

export function focusOnNumber(video, digital, corners, width, height) {
  const track = video.srcObject?.getVideoTracks()[0]
  if (!track) return
  const fit = Math.min(video.videoWidth/video.clientWidth, video.videoHeight/video.clientHeight) / digital
  const x = corners.reduce((sum,p) => sum + p[0], 0) / corners.length / width
  const y = corners.reduce((sum,p) => sum + p[1], 0) / corners.length / height
  focus(track, {
    x: .5 + (x-.5)*video.clientWidth*fit/video.videoWidth,
    y: .5 + (y-.5)*video.clientHeight*fit/video.videoHeight,
  })
}

export async function applyZoom(track, requested) {
  const range = track.getCapabilities?.().zoom
  if (!range?.max) return requested
  const step = range.step || .01
  const min = range.min ?? 1
  const zoom = Math.max(min, Math.min(range.max, min + Math.round((requested-min)/step)*step))
  try { await track.applyConstraints({ advanced: [{zoom}] }) } catch { /* use the visible, software crop */ }
  return Math.max(1, requested / (track.getSettings?.().zoom || 1))
}
