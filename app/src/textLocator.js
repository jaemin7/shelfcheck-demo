// Locate a short dark-on-light printed line without relying on a barcode.
// Work on one full RGBA camera frame, keeping all coordinates in input pixels.
let buffers
function prepare({ width: w, height: h, data }) {
  const stride = w + 1
  // Reuse working memory across frames. All output crops are independent.
  if (buffers?.w !== w || buffers?.h !== h) {
    buffers = {
      w, h, sums: new Uint32Array(stride * (h + 1)), gray: new Uint8Array(w * h),
      ink: new Uint8Array(w * h), points: new Uint32Array(w * h),
    }
  }
  const { gray, sums } = buffers
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0, p = y * w, k = y * stride + 1; x < w; x++, p++, k++) {
      gray[p] = (data[4 * p] + 2 * data[4 * p + 1] + data[4 * p + 2]) >> 2
      row += gray[p]
      sums[k + stride] = sums[k] + row
    }
  }

  return buffers
}

// Keep the full-frame coordinates, pixel resolution and contrast windows.
// Once stripes identify one label, avoid scanning print across the cover.
function searchBounds(corners, w, h) {
  if (!corners) return { x0:1, x1:w-1, y0:1, y1:h-1 }
  const xs = corners.map(p => p[0]), ys = corners.map(p => p[1])
  return {
    x0:Math.max(1, Math.floor(Math.min(...xs))-12),
    x1:Math.min(w-1, Math.ceil(Math.max(...xs))+12),
    y0:Math.max(1, Math.floor(Math.min(...ys))-12),
    y1:Math.min(h-1, Math.ceil(Math.max(...ys))+12),
  }
}

function findInk({ w, h, gray, ink, sums, bounds }, r, strength) {
  // A broad window catches clean strokes. A tighter window separates
  // neighboring digits joined by low contrast or slight motion blur.
  const stride = w + 1
  const {x0, x1, y0, y1} = bounds
  for (let y = y0; y < y1; y++) {
    const top = Math.max(0, y - r) * stride, bottom = Math.min(h, y + r + 1) * stride
    const rows = (bottom - top) / stride
    for (let x = x0, p = y * w + x0; x < x1; x++, p++) {
      if (gray[p] > 187) continue
      const l = Math.max(0, x - r), right = Math.min(w, x + r + 1)
      const total = sums[bottom + right] - sums[bottom + l] - sums[top + right] + sums[top + l]
      if ((gray[p] + 9) * (right - l) * rows < total * strength) ink[p] = 1
    }
  }
}

function components({ ink, points, w, h, bounds }) {
  // Retain each accepted part's pixel indices to measure it from any angle.
  const parts = []
  let start = 0
  const {x0, x1, y0, y1} = bounds
  const stop = (y1 - 1)*w + x1
  for (let i = y0*w+x0; i < stop; i++) {
    if (!ink[i]) continue
    let minX = w, maxX = 0, minY = h, maxY = 0, end = start
    points[end++] = i
    ink[i] = 0
    // The outermost row and column are zero, so neighbors cannot wrap.
    for (let j = start; j < end; j++) {
      const p = points[j], x = p % w, y = Math.floor(p / w)
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      if (ink[p - 1]) { points[end++] = p - 1; ink[p - 1] = 0 }
      if (ink[p + 1]) { points[end++] = p + 1; ink[p + 1] = 0 }
      if (ink[p - w]) { points[end++] = p - w; ink[p - w] = 0 }
      if (ink[p + w]) { points[end++] = p + w; ink[p + w] = 0 }
    }
    const n = end - start
    if (n < 12 || n > w * h * .02 || minX <= x0 || minY <= y0 || maxX >= x1-1 || maxY >= y1-1) continue
    const dx = maxX - minX + 1, dy = maxY - minY + 1
    const size = Math.max(dx, dy), fill = n / (dx * dy)
    if (size < 7 || size > Math.max(w, h) * .25 || Math.min(dx, dy) < size * .2) continue
    if (fill > .95 || fill < .14) continue
    const x = (minX + maxX) / 2, y = (minY + maxY) / 2
    parts.push({ x, y, size, start, end, n, center: (x / w - .5) ** 2 + (y / h - .5) ** 2 })
    start = end
  }
  // Bound work even if the frame contains a page of tiny print.
  if (parts.length > 360) {
    parts.sort((a, b) => a.center - b.center)
    parts.length = 360
  }
  return parts.sort((a, b) => a.x - b.x)
}

function fitLine(a, b, parts, points, w, h, pitch) {
  const cos = (b.x - a.x) / (6 * pitch), sin = (b.y - a.y) / (6 * pitch)
  const list = []
  // Test alignment in the coordinate system of the putative first/last
  // characters. Reject substrings of longer rows and runs of barcode bars.
  for (const part of parts) {
    if (part.x > b.x + pitch * 1.52) break
    if (part.size < pitch * .48 || part.size > pitch * 2.85 || part.x < a.x - pitch * 1.52) continue
    const x = part.x - a.x, y = part.y - a.y
    const v = (y * cos - x * sin) / pitch
    if (Math.abs(v) > .323) continue
    const u = (x * cos + y * sin) / pitch
    if (u < -1.45 || u > 7.45) continue
    if (u < -.47 || u > 6.47 || list.length >= 8) return null
    list.push({ part, u, v })
  }
  // Allow one pair of adjacent digits joined by motion blur.
  if (list.length < 6) return null
  list.sort((p, q) => p.u - q.u)
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  let maxH = 0, minH = Infinity, score = 0
  for (let i = 0; i < list.length; i++) {
    const { part, u, v } = list[i]
    if (i && u - list[i - 1].u < .42) return null
    let lo = Infinity, hi = -Infinity
    for (let j = part.start; j < part.end; j++) {
      const p = points[j], x = p % w - a.x, y = Math.floor(p / w) - a.y
      const along = x * cos + y * sin, across = y * cos - x * sin
      left = Math.min(left, along)
      right = Math.max(right, along)
      lo = Math.min(lo, across)
      hi = Math.max(hi, across)
    }
    top = Math.min(top, lo)
    bottom = Math.max(bottom, hi)
    minH = Math.min(minH, hi - lo + 1)
    maxH = Math.max(maxH, hi - lo + 1)
    if (minH < maxH * .67 || minH < pitch * .43 || maxH > pitch * 2.2) return null
    score += Math.abs(v) + Math.abs(u - Math.round(u)) * .4
  }
  const height = bottom - top + 1, width = right - left + 1
  if (width / height < 3.1 || width / height > 11) return null
  const cx = a.x + cos * (right + left) / 2 - sin * (top + bottom) / 2
  const cy = a.y + sin * (right + left) / 2 + cos * (top + bottom) / 2
  // A broad capital sometimes splits into two narrow upright strokes.
  // Prefer that pair as the prefix, but keep the other direction available.
  const startGap = list[1].u, endGap = 6 - list[list.length - 2].u
  const split = Math.max(startGap, endGap) < 1 || Math.min(startGap, endGap) < .8
  const startMass = a.n + (split && startGap < endGap ? list[1].part.n : 0)
  const endMass = b.n + (split && endGap < startGap ? list[list.length - 2].part.n : 0)
  const direction = startMass > endMass ? 1 : -1
  // Eight glyphs can be an overlong print. Keep these behind ordinary
  // candidates and never let a truncated OCR result from this crop count.
  const warningOnly = list.length === 8
  score += Math.hypot(cx / w - .5, cy / h - .5) * 4 + (1 - minH / maxH) * 3 + (warningOnly ? 8 : (7 - list.length) * .8)
  return { score, cx, cy, width, height, cos: cos * direction, sin: sin * direction, warningOnly }
}

function cropLine(line, gray, w, h, direction = 1) {
  const { cx, cy } = line
  const cos = line.cos * direction, sin = line.sin * direction
  const width = 480, height = 122
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const sx = line.width / (width * .75), sy = line.height / (height * .65)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const dx = (i - width / 2) * sx, dy = (j - height / 2) * sy
      const px = cx + dx * cos - dy * sin, py = cy + dx * sin + dy * cos
      if (px < 0 || py < 0 || px >= w - 1 || py >= h - 1) continue
      const x = Math.floor(px), y = Math.floor(py), p = x + y * w
      const a = px - x, b = py - y
      const value = ((1 - a) * gray[p] + a * gray[p + 1]) * (1 - b) +
        ((1 - a) * gray[p + w] + a * gray[p + w + 1]) * b
      const k = (j * width + i) * 4
      data[k] = data[k + 1] = data[k + 2] = value
    }
  }
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [
    cx + (cos * u * line.width - sin * v * line.height) / 2,
    cy + (sin * u * line.width + cos * v * line.height) / 2,
  ])
  return { image: { data, width, height, aspect: line.width / line.height, warningOnly: line.warningOnly }, corners }
}

function findLines(state, radius, strength) {
  const { w, h, points } = state
  findInk(state, radius, strength)
  const parts = components(state)
  const lines = []
  for (let i = 0; i < parts.length; i++) {
    const a = parts[i]
    for (let j = i + 1; j < parts.length; j++) {
      const b = parts[j]
      const dx = b.x - a.x, dy = b.y - a.y
      if (dx > a.size * 12) break
      if (b.size < a.size * .3 || b.size > a.size * 3) continue
      const pitch = Math.sqrt(dx * dx + dy * dy) / 6
      if (pitch < 5 || pitch < Math.max(a.size, b.size) * .36 || pitch > Math.min(a.size, b.size) * 1.95) continue
      const line = fitLine(a, b, parts, points, w, h, pitch)
      if (line) lines.push(line)
    }
  }
  return lines.sort((a, b) => a.score - b.score)
}

// A very soft, small line benefits from restoring stroke edges at camera
// resolution, before interpolation. Leave sharp and nearly blank regions alone.
function maybeSharpen(line, image, state) {
  if (line.width > 190) return false
  const { width, height, data } = image
  let strongest = 0
  for (let y = 4; y < height - 4; y++) {
    for (let x = 4, p = 4 * (y * width + x); x < width - 4; x++, p += 4) {
      const d = Math.abs(data[p] - data[p + 4]) + Math.abs(data[p] - data[p + width * 4])
      if (d >= 36) return false
      strongest = Math.max(strongest, d)
    }
  }
  if (strongest < 8) return false
  const { gray, sums, w, h } = state
  const stride = w + 1
  const left = Math.max(2, Math.floor(line.cx - line.width)), right = Math.min(w - 2, line.cx + line.width)
  const top = Math.max(2, Math.floor(line.cy - line.width)), bottom = Math.min(h - 2, line.cy + line.width)
  for (let y = top; y < bottom; y++) {
    const a = (y - 2) * stride, b = (y + 3) * stride
    for (let x = left; x < right; x++) {
      const local = (sums[b + x + 3] - sums[b + x - 2] - sums[a + x + 3] + sums[a + x - 2]) / 25
      const p = y * w + x
      gray[p] = Math.max(0, Math.min(255, Math.round(gray[p] * 4 - local * 3)))
    }
  }
  return true
}

export function locateText(frame, corners, stripes) {
  const state = prepare(frame)
  const { w, h, gray } = state
  state.bounds = searchBounds(corners, w, h)
  // Avoid an expensive search while moving past blank surfaces.
  let min = 255, max = 0
  for (let p = 0; p < gray.length && max - min < 28; p += 13) {
    min = Math.min(min, gray[p])
    max = Math.max(max, gray[p])
  }
  if (max - min < 28) return []
  const lines = findLines(state, 24, .7)
  if (!lines.length || lines[0].score > 1.8) {
    lines.push(...findLines(state, 8, 1))
    lines.sort((a, b) => a.score - b.score)
  }
  if (!lines.length || lines[0].score > 2.45) {
    lines.push(...findLines(state, Math.round(Math.max(w, h) / 40), .8))
    lines.sort((a, b) => a.score - b.score)
  }
  if (!lines.length) return []
  const first = lines[0]
  let front = cropLine(first, gray, w, h)
  if (maybeSharpen(first, front.image, state)) {
    front = cropLine(first, gray, w, h)
    front.image.enhanced = true
  }
  const second = lines.find(l => l.score < first.score + .45 &&
    Math.hypot(l.cx - first.cx, l.cy - first.cy) > Math.min(l.width, first.width) * .3)
  // The capital prefix is usually wider. If there is only one line, also
  // provide the opposite reading direction to handle symmetric typefaces.
  const backup = cropLine(second || first, gray, w, h, second ? 1 : -1)
  if (!second && front.image.enhanced) backup.image.enhanced = true
  // Prefer the direction in which the bars sit above the printed
  // number. Keep the reverse crop and never reorder two distinct lines.
  if (!second && stripes) {
    const [a,,b] = stripes
    const dx = first.cx - (a[0]+b[0])/2, dy = first.cy - (a[1]+b[1])/2
    if (first.cos*dy < first.sin*dx) return [backup, front]
  }
  return [front, backup]
}
