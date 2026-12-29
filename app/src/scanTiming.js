// Try a fresh camera frame promptly during book changes. Spend longer on
// the fallback crops only if a difficult label stays in the same place.
// A deadline prevents starting more OCR work, never accepts a partial read.
export function scanBudget() {
  let previous
  return ({check, corners}, started) => {
    const last = previous
    previous = null
    if (!corners) return 135
    const [a,b,c] = corners
    const x = (a[0]+c[0])/2, y = (a[1]+c[1])/2
    const size = Math.hypot(a[0]-b[0],a[1]-b[1])
    if (last && started-last.started < 500 &&
        (check && last.check ? check === last.check :
          Math.hypot(last.x-x,last.y-y) < Math.min(size,last.size)*.3)) return 320
    previous = {x,y,size,check,started}
    return 135
  }
}

// Shorter intervals while waiting for a second independent reading.
// Throttle when idle or when a book is already confirmed.
export function scanDelay(elapsed, hasRegion, confirmed) {
  const period = confirmed ? 75 : hasRegion ? 50 : 65
  return Math.max(4, period-elapsed)
}
