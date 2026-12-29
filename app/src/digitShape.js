// Small type sketches for a second, local digit reader. Include other round
// digits as competitors so an ambiguous patch need not become a 5 or a 6.
// A soft edge lets us compare grayscale gradients without binarizing again.
const drawings = [
  '555555555. ..666666.. ...8888... ..000000.. ..999999.. ..333333..',
  '555555555. .66666666. .88888888. .00000000. .99999999. .33333333.',
  '555555555. 6666..666. .888..888. 000....000 999....999 333....333',
  '555....... 666...666. .888..888. 000....000 999....999 .......333',
  '55555555.. 66666666.. .888..888. 000....000 999....999 ......333.',
  '555555555. 666666666. ..888888.. 000....000 999....999 ....33333.',
  '5555..5555 6666..6666 .88888888. 000....000 9999..9999 ....33333.',
  '555....555 666....666 .888..888. 000....000 .999999999 .......333',
  '.5.....555 666....666 888....888 000....000 ..99999999 .......333',
  '555....555 666....666 888....888 000....000 .......999 333....333',
  '555....555 666....666 888....888 000....000 999....999 333....333',
  '5555..555. 6666..6666 8888..8888 0000..0000 9999..9999 3333..3333',
  '.55555555. .66666666. .88888888. .00000000. .99999999. .33333333.',
  '..555555.. ..666666.. ..888888.. ..000000.. ..999999.. ..333333..',
]
const shapes = [...'568093'].map((digit, index) => {
  const mask = drawings.map(row => row.split(' ')[index])
  const ink = (x,y) => +(mask[y]?.[x] === digit)
  const patch = []
  for (let y=0;y<14;y++) for (let x=0;x<10;x++) {
    patch.push(4*ink(x,y)+ink(x-1,y)+ink(x+1,y)+ink(x,y-1)+ink(x,y+1))
  }
  const mean = patch.reduce((a,b) => a+b)/patch.length
  const norm = Math.hypot(...patch.map(n => n-mean))
  return {digit, values:Float32Array.from(patch, n => (n-mean)/norm)}
})

function inspectDigit(line,i) {
  if (line.cells.length !== 7) return null
  const p=line.cells[i], w=p.right-p.left+1, h=p.height
  if (w < 8 || h < 14 || w/h < .31 || w/h > 1.15 || h < .72*line.height) return null
  const partX=p.x-line.cx
  const partY=p.y-line.cy-line.slope*partX
  const patch = new Float32Array(140)
  const scores = new Float32Array(shapes.length).fill(-1)
  for (const scale of [1, .88]) {
    const width=w*scale
    for (const offset of [-.05,0,.05]) {
      let sum=0,squares=0
      for(let j=0;j<14;j++) for(let k=0;k<10;k++){
        const x=partX+offset*w+((k+.5)/10-.5)*width, y=partY+((j+.5)/14-.5)*h
        const dx=width*.025, dy=h*.018
        const v=255-(line.sample(x-dx,y-dy,line.shear)+line.sample(x+dx,y+dy,line.shear)
                     +line.sample(x+dx,y-dy,line.shear)+line.sample(x-dx,y+dy,line.shear))/4
        patch[j*10+k]=v
        sum+=v
        squares+=v*v
      }
      const norm=Math.sqrt(Math.max(0,squares-sum*sum/140))
      if(norm<12*Math.sqrt(140))continue
      for(let j=0;j<shapes.length;j++){
        let dot=0
        for(let k=0;k<140;k++) dot+=patch[k]*shapes[j].values[k]
        scores[j]=Math.max(scores[j],dot/norm)
      }
    }
  }
  const best=Math.max(...scores), at=scores.indexOf(best)
  scores[at]=-1
  return {digit:shapes[at].digit,score:best,margin:best-Math.max(...scores)}
}

export function digitAt(line,i) {
  if (!(i in line.readings)) line.readings[i]=inspectDigit(line,i)
  return line.readings[i]
}

// Only a veto for merged 0/8 candidates. Never infer a new ID or change
// 5/6 from this grid. A separate first letter can be wider than the digits.
export function projectedDigit(line,i) {
  const firstWidth = line.parts[0].right-line.parts[0].left
  const pitch = firstWidth > line.width*.23 ? line.width/6.86 : (line.width-firstWidth)/6
  if (pitch < .38*line.height || pitch > 1.15*line.height) return null
  const x = line.cx+line.width/2-(6.43-i)*pitch
  const cells = new Array(7)
  cells[i] = {x, y:line.cy+line.slope*(x-line.cx), left:x-.43*pitch, right:x+.43*pitch, height:line.height}
  return inspectDigit({...line,cells},i)
}
