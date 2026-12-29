// Compare two *unprocessed* exposures. A book change, a tie or an old
// sample always favours live video. Scores never supply a registration ID.
export function preferEarlier(earlier, latest, ageMs) {
  if (!(ageMs > 0 && ageMs <= 55) || !earlier || !latest ||
      earlier.width !== latest.width || earlier.height !== latest.height) return false
  const { width, height, data: b } = latest
  const a = earlier.data, stride = 4 * width
  if (width < 96 || height < 80 || a.length !== b.length || !a.length) return false

  // Compare local high-frequency edges on the green channel, just like
  // sticker detection. A small grid keeps a glossy patch from dominating.
  let older = 0, newer = 0, overlap = 0, difference = 0, tiles = 0
  let washedOut = 0, highlights = 0, outside = 0
  for (let y = 2; y + 32 < height; y += 32) {
    for (let x = 2; x + 32 < width; x += 32) {
      let u = 0, v = 0, change = 0, brighter = 0
      for (let j = 0; j < 32; j += 5) {
        let k = (y + j) * stride + 4*x + 1
        for (let i = 0; i < 32; i += 5, k += 20) {
          const p = a[k], q = b[k]
          const left = Math.abs(p - a[k+4]) + Math.abs(p - a[k+stride])
          const right = Math.abs(q - b[k+4]) + Math.abs(q - b[k+stride])
          u += Math.max(0, left - 20)
          v += Math.max(0, right - 20)
          change += Math.abs(p-q)
          brighter += q-p
        }
      }
      // Skip near-uniform tiles when comparing edges. Reject large
      // movements even if the next book also has a high-contrast label.
      // A reflection washes out ink locally. A moving cover tends to
      // introduce both lighter and darker pixels and new edges elsewhere.
      const glare = brighter > 49*12 && brighter > .78*change
      if (glare) {
        highlights++
        if (u > 360 && v < u*.65) washedOut += u-v
      } else {
        if (change > 49*95) return false
        outside += change
      }
      difference += change
      tiles++
      if (Math.max(u,v) < 180) continue
      older += u
      newer += v
      overlap += Math.min(u,v)
    }
  }
  if (difference >= tiles*49*12 || older <= 4000 || newer <= 500 ||
      overlap <= .72*newer) return false
  const localGlare = washedOut > 2400 && highlights < tiles*.08 &&
    outside < tiles*49*4 && overlap > .9*newer && older > newer
  return older > 1.4*newer || localGlare
}

// Keep one spare exposure while OCR is in flight, never wait for a frame.
// Only undecided scans can use it. The decoder takes ownership of the
// selected buffer, so neither exposure can provide another tracking hit.
export function frameSampler(video, capture, stopped) {
  if (!video.requestVideoFrameCallback || !video.cancelVideoFrameCallback) return null
  let ticket, pending, nextIdle = 0, cooldown = 0
  function reset() {
    if (ticket != null) video.cancelVideoFrameCallback(ticket)
    ticket = pending = undefined
  }
  function start(started, hasLabel) {
    if (ticket != null || pending || started < cooldown || (!hasLabel && started < nextIdle)) return
    nextIdle = started + 180
    const from = video.currentTime
    ticket = video.requestVideoFrameCallback(() => {
      ticket = undefined
      const time = video.currentTime, at = performance.now()
      if (stopped() || video.readyState < 2 || time <= from || at-started > 110 ||
          !video.videoWidth || !video.clientWidth) return
      try {
        const frame = capture()
        pending = {frame, time, at}
        // Back off if the extra canvas read is costly on this device.
        if (performance.now() - at > 8) cooldown = at + 1200
      } catch { /* A lost camera frame can safely be skipped. */ }
    })
  }
  return {
    reset, start,
    choose(fresh, now) {
      const spare = pending
      reset()
      if (!spare || video.currentTime <= spare.time || video.currentTime-spare.time > .055) return fresh
      return preferEarlier(spare.frame, fresh, now-spare.at) ? spare.frame : fresh
    },
  }
}
