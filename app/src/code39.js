// Fallback for blurred 2:1 Code 39 stickers. Only works on the rectified
// crop from locateSticker(). Never use catalog entries or OCR hints here.
// A set bit doubles the width of a stroke or space, MSB first.
const symbols = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*'
const masks = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064,
  0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00D, 0x10C, 0x04C, 0x01C,
  0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016,
  0x181, 0x0C1, 0x1C0, 0x091, 0x190, 0x0D0, 0x085, 0x184, 0x0C4, 0x0A8,
  0x0A2, 0x08A, 0x02A, 0x094,
]
const guard = symbols.indexOf('*')
const prefixes = [...'EMNW'].map(s => symbols.indexOf(s))
const digits = Array.from({length:10}, (_,i) => i)
const indices = masks.map((_,i) => i)
const nonPrefixes = indices.filter(i => !prefixes.includes(i))
const nonDigits = indices.slice(10)

// Each symbol has nine runs totaling twelve modules. Sample twice per
// module. Smooth ideal ink edges with a small binomial blur and normalize
// for contrast, so weak narrow strokes survive without a hard threshold.
const templates = masks.map(mask => {
  const points = [1,1,1,1]
  for (let i = 0; i < 9; i++) {
    const width = mask & (256 >> i) ? 4 : 2
    for (let k = 0; k < width; k++) points.push(i % 2)
  }
  points.push(1,1,1,1)
  const v = points.slice(4,-4).map((_,i) => points[i+2] + 4*points[i+3]
    + 6*points[i+4] + 4*points[i+5] + points[i+6])
  const mean = v.reduce((a,b) => a+b) / v.length
  const norm = Math.hypot(...v.map(x => x - mean))
  return Float64Array.from(v, x => (x - mean) / norm)
})

function correlation(row, x, unit, index) {
  if (x < 0 || x + 11.75*unit >= row.length - 1) return -1
  let sum = 0, squares = 0, dot = 0
  const template = templates[index]
  for (let i = 0; i < 24; i++) {
    const z = x + unit * (i + .5) * .5
    const k = z | 0
    const v = row[k] + (z-k) * (row[k+1] - row[k])
    sum += v
    squares += v*v
    dot += v*template[i]
  }
  const variance = squares - sum*sum/24
  return variance > 24 * 8 * 8 ? dot / Math.sqrt(variance) : -1
}

function findGuards(row, end) {
  // Nine symbols and eight one-module gaps. The crop includes 24% margin.
  const base = row.length / 1.24 / 116
  const candidates = []
  for (let a = 0; a <= 12; a++) {
    const unit = base * (.76 + .03*a)
    for (let k = 0; k < row.length*.23; k++) {
      const x = end ? row.length-1-k-12*unit : k
      const score = correlation(row, x, unit, guard)
      if (score > .73) candidates.push({x, unit, score})
    }
  }
  return candidates.sort((a,b) => b.score-a.score).slice(0,45)
}

function decode(row) {
  const left = findGuards(row, false)
  if (!left.length) return ''
  const right = findGuards(row, true)
  let best = 1.46, start, unit
  for (const a of left) for (const b of right) {
    const pitch = (b.x-a.x)/104 // 8 * (12 + 1)
    const penalty = Math.abs(a.unit/pitch-1) + Math.abs(b.unit/pitch-1)
    const score = a.score + b.score - 1.5*penalty
    if (score > best) {
      best = score
      start = a.x + 6*(a.unit-pitch)
      unit = (b.x + 6*(b.unit-pitch) - start)/104
    }
  }
  if (!unit) return ''

  let code = '', total = 0, previous = 0
  for (let i = 1; i < 8; i++) {
    let first = -1, second = -1, winner, shift
    for (const j of i === 1 ? prefixes : digits) {
      // Allow perspective drift within a character, keeping neighbouring
      // character positions consistent. Compare runners-up across symbols.
      let peak = -1, delta
      for (let offset = -26; offset <= 26; offset++) {
        const x = start + (13*i + offset*.1)*unit
        const s = correlation(row, x, unit, j) - Math.abs(offset)*.0015
        if (s > peak) { peak = s; delta = offset }
      }
      if (peak > first) {
        second = first
        first = peak
        winner = j
        shift = delta
      } else second = Math.max(second, peak)
    }
    if (first < .66 || first-second < .075 || Math.abs(shift-previous) > 16) return ''
    // Never force a foreign Code 39 label into the library alphabet. Check
    // the other symbols near the fitted position, including digits in front.
    for (const j of i === 1 ? nonPrefixes : nonDigits) {
      for (let k = -8; k <= 8; k += 2) {
        const x = start + (13*i + (shift+k)*.1)*unit
        if (correlation(row, x, unit, j) > first+.02) return ''
      }
    }
    previous = shift
    total += first
    code += symbols[winner]
  }
  return total >= 7*.79 && Math.abs(previous) <= 16 ? code : ''
}

// Require independent agreement at two heights. This is corroborating
// evidence only, never a standalone reason to record a book. Return an
// empty string for no reading and null for conflicting evidence.
export function readLabel39({width, height, data}) {
  if (width < 200 || height < 20 || data.length !== width*height*4) return ''
  let result = '', count = 0
  for (const center of [.5, 14/60, 46/60]) {
    const row = new Float64Array(width)
    const from = Math.round(height*(center-.1)), to = Math.round(height*(center+.1))
    for (let y = from; y < to; y++) {
      for (let x = 0; x < width; x++) row[x] += data[(y*width+x)*4+1]
    }
    for (let x = 0; x < width; x++) row[x] /= to-from
    const value = decode(row) || decode(row.reverse())
    if (!value) continue
    if (result && result !== value) return null
    result = value
    count++
  }
  return count >= 2 ? result : ''
}
