// Find the band of parallel strokes on a library sticker. Its two axes are
// estimated separately so an oblique view can shear as well as rotate.
const cell = 10
function stripeRegions({ width: w, height: h, data }) {
  const nx = Math.floor((w - 2) / cell), ny = Math.floor((h - 2) / cell)
  const size = nx * ny
  const ux = new Float32Array(size), uy = new Float32Array(size)
  const weight = new Float32Array(size)
  const stride = w * 4
  for (let row = 0; row < ny; row++) {
    for (let col = 0; col < nx; col++) {
      let xx = 0, yy = 0, xy = 0, mass = 0
      for (let j = 0; j < cell; j += 2) {
        let k = (row * cell + j + 1) * stride + (col * cell + 1) * 4 + 1
        for (let i = 0; i < cell; i++, k += 4) {
          const dx = data[k + 4] - data[k - 4]
          const dy = data[k + stride] - data[k - stride]
          xx += dx * dx
          yy += dy * dy
          xy += dx * dy
          mass += Math.abs(dx) + Math.abs(dy)
        }
      }
      const trace = xx + yy
      if (trace < 8500 || mass < 490) continue
      const strength = Math.sqrt((xx-yy)**2 + 4*xy**2)
      if (strength < trace * .63) continue
      const index = row * nx + col
      ux[index] = (xx - yy) / strength
      uy[index] = 2 * xy / strength
      weight[index] = Math.min(mass, 4000)
    }
  }

  const groups = []
  const queue = new Int32Array(size)
  for (let seed = 0; seed < size; seed++) {
    if (!weight[seed]) continue
    let count=1, xSum=0, ySum=0, xx=0, yy=0, xy=0, dx=0, dy=0
    queue[0] = seed
    for (let pos=0; pos<count; pos++) {
      const idx = queue[pos], x = idx % nx, y = Math.floor(idx / nx)
      xSum+=x; ySum+=y; xx+=x*x; yy+=y*y; xy+=x*y
      dx += ux[idx]; dy += uy[idx]
      weight[idx] = 0
      for (let b = Math.max(0,y-1); b <= Math.min(ny-1,y+1); b++) {
        for (let a = Math.max(0,x-1); a <= Math.min(nx-1,x+1); a++) {
          const next = b * nx + a
          if (weight[next] > 0 && ux[idx]*ux[next] + uy[idx]*uy[next] > .76) {
            queue[count++] = next
            weight[next] = -1
          }
        }
      }
    }
    if (count < 16 || Math.hypot(dx,dy) < count * .79) continue
    const x = xSum/count, y = ySum/count
    xx = xx/count - x*x
    xy = xy/count - x*y
    yy = yy/count - y*y
    const a = Math.atan2(2*xy, xx-yy) / 2
    let b = Math.atan2(dy,dx) / 2
    if (Math.cos(b-a) < 0) b += Math.PI
    const cross = Math.cos(b-a)
    if (cross < .65) continue
    const length = Math.sqrt(12*(xx+yy+Math.hypot(2*xy,xx-yy))/2 + 1)
    const thick = Math.sqrt(Math.max(0, 6*(xx+yy-Math.hypot(2*xy,xx-yy))) + 1)
    if (count < length * thick * .32) continue
    if (length < 8 || thick < 1.45 || thick / length < .085 || thick / length > .66) continue
    const cx = (x + .5) * cell, cy = (y + .5) * cell
    const distance = Math.hypot(cx/w - .5, cy/h - .5)
    const score = count**.65 / (1 + 12 * distance**2)
    groups.push({ cx, cy, a, b, length:length*cell, height:thick*cell/cross, score })
  }
  return groups.sort((a,b) => b.score - a.score)
}

// Use bilinear sampling only in the candidate region, preserving small digits
// at long distances without rotating the entire high resolution video frame.
function rectifier(frame, region) {
  const { width, height, data } = frame
  const {cx, cy, a, b} = region
  const ux = Math.cos(a), uy = Math.sin(a)
  const vx = -Math.sin(b), vy = Math.cos(b)
  const point = (x,y) => [cx + ux*x + vx*y, cy + uy*x + vy*y]
  function value(x, y) {
    const px = cx + ux*x + vx*y, py = cy + uy*x + vy*y
    if (px < 0 || px >= width-1 || py < 0 || py >= height-1) return 255
    const p = 4*((py|0)*width+(px|0))+1, q = p + width*4
    const fx = px - (px|0), fy = py - (py|0)
    return ((1-fx)*data[p]+fx*data[p+4])*(1-fy) + ((1-fx)*data[q]+fx*data[q+4])*fy
  }
  function sample(w, h, y0, sw, sh, sign) {
    const data = new Uint8ClampedArray(w*h*4)
    let p = 0
    for (let row = 0; row < h; row++) {
      const y = sign * (y0 + (row/h - .5)*sh)
      for (let col = 0; col < w; col++) {
        const v = value(sign*(col/w - .5)*sw, y)
        data[p++] = v; data[p++] = v; data[p++] = v; data[p++] = 255
      }
    }
    return {width:w, height:h, data}
  }
  return { point, value, sample }
}

function extract(frame, region) {
  const { length, height } = region
  const { point, value, sample } = rectifier(frame,region)
  // Reject long edges, book spines and shelf rails that lack repeating ink.
  let maximum = 0
  for (const rate of [-.23,0,.23]) {
    let changes=0, recent=0, dir=0
    for (let x = -length*.46; x<length*.46; x++) {
      const v = value(x,rate*height)
      if ((dir>=0 && v<recent-24) || (dir<=0 && v>recent+24)) {
        changes++
        dir = v > recent ? 1 : -1
        recent = v
      } else recent = dir<0 ? Math.min(recent,v) : Math.max(recent,v)
    }
    maximum = Math.max(maximum, changes)
  }
  if (maximum < 25) return null
  // The registration line has wide, light margins. The logo/title on the
  // opposite side extends further out, which also gives the reading direction.
  function line(sign) {
    let sum=0, moment=0
    for (let t=.46; t<1.12; t+=.025) {
      let center=0, outer=0
      for (let i=-48; i<=48; i++) {
        const v = value(length*i/100, height*t*sign)
        if (Math.abs(i) <= 29) center += v
        if (Math.abs(i) >= 36) outer += v
      }
      const weight = Math.max(0,outer/26-center/59-6)
      sum += weight
      moment += t * weight
    }
    const mid = sum ? Math.max(.54, Math.min(.94, moment/sum)) : .73
    return { score:sum, sign, mid }
  }
  const candidates = [line(1),line(-1)].sort((a,b)=>b.score-a.score)
  const lines = candidates.map(({sign,mid}) => {
    const sw = length * .98
    const sh = Math.max(length*.18, Math.min(length*.34, height*.88))
    const y = height*mid
    const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,r]) => point(sign*x*sw/2, sign*(y+r*sh/2)))
    return { image:sample(544,124,y,sw,sh,sign), corners }
  })
  const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y]) => point(length*x*.68,height*y*1.19))
  return {lines, get bar() { return sample(Math.min(1050, Math.max(480, Math.round(length*1.24))), 60,0,length*1.24,height*.73,1) }, corners, length, score:region.score}
}

export function locateSticker(frame) {
  let best
  for (const region of stripeRegions(frame).slice(0,5)) {
    if (best && region.score < .6*best.score) break
    const sticker = extract(frame,region)
    if (!sticker) continue
    if (best) return { ambiguous:true }
    best = sticker
  }
  return best || null
}
