import test from 'node:test'
import assert from 'node:assert/strict'
import { readLabel39 } from '../src/code39.js'
import { trackBooks } from '../src/domain.js'

// Synthetic thin/wide bars, independent of the reader's correlation code.
const runs = {
  '*':'nwnnwnwnn', E:'wnnnwwnnn', M:'wnwnnnnwn', N:'nnnnwnnww', W:'wwwnnnnnn',
  D:'nnnnwwnnw', F:'nnwnwwnnn',
  0:'nnnwwnwnn', 1:'wnnwnnnnw', 2:'nnwwnnnnw', 3:'wnwwnnnnn', 4:'nnnwwnnnw',
  5:'wnnwwnnnn', 6:'nnwwwnnnn', 7:'nnnwnnwnw', 8:'wnnwnnwnn', 9:'nnwwnnwnn',
}
function label(code, reverse=false) {
  const ink = []
  for (const c of '*'+code+'*') {
    if (ink.length) ink.push(230)
    for (const [i,run] of [...runs[c]].entries()) {
      const value = i%2 ? 230 : 35
      ink.push(value)
      if (run==='w') ink.push(value)
    }
  }
  const width=576, height=60, data=new Uint8ClampedArray(width*height*4)
  const row = ink.flatMap(v=>[v,v,v,v])
  if (reverse) row.reverse()
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const k=x-56-Math.round(y*.09)
    let sum=0
    for (let p=-2;p<=2;p++) sum+=row[k+p] ?? 230
    const i=(y*width+x)*4
    data[i]=data[i+1]=data[i+2]=sum/5
    data[i+3]=255
  }
  return {width,height,data}
}

test('read blurred, tilted stripes in both directions for every library prefix', () => {
  for (const code of ['E123456','W650789','M902365','N413856']) {
    for (const reverse of [false,true]) assert.equal(readLabel39(label(code,reverse)),code)
  }
})

test('reject a missing band majority, contradictory bands, and unrelated codes', () => {
  const a=label('E123455'), b=label('E123456')
  const band=a.width*4*20
  a.data.fill(255,0,band)
  assert.equal(readLabel39(a),'E123455')
  a.data.fill(255,band,band*2)
  assert.equal(readLabel39(a),'')
  a.data.set(b.data.subarray(0,band*2))
  assert.equal(readLabel39(a),null)
  for (const other of ['D123455','F123455','E12F455','1234567','E12345','E1234567']) {
    assert.equal(readLabel39(label(other)),'',other)
  }
})

test('barcode cannot confirm a missing printed number or an OCR disagreement', () => {
  const check=readLabel39(label('E123455'))
  const track=trackBooks(), catalog={E123455:[],E123456:[]}
  for(let ms=0;ms<500;ms+=100) {
    assert.equal(track([],ms,catalog,check).fresh,null)
    const mismatch=track(['E123456'],ms+50,catalog,check)
    assert.equal(mismatch.fresh,null)
    assert.equal(mismatch.conflict,true)
  }
  assert.equal(track([check],500,catalog,check).fresh,check)
})
