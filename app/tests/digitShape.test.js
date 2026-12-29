import test from 'node:test'
import assert from 'node:assert/strict'
import { readPrintedCode } from '../src/ocr.js'
import { trackBooks } from '../src/domain.js'

// A synthetic print sample with different dimensions and edges from the
// reference silhouettes. No video, catalog or Tesseract installation needed.
const font = {
  E: [127,127,96,96,126,126,96,96,127,127],
  1: [12,28,60,12,12,12,12,12,12,12],
  2: [62,127,99,3,6,12,24,48,127,127],
  3: [62,127,99,3,30,30,3,99,127,62],
  4: [6,14,30,54,102,102,127,127,6,6],
  5: [126,126,96,126,127,99,35,99,127,62],
  6: [30,63,99,126,127,99,99,99,127,62],
}

function line(text) {
  const width=360, height=90
  const data=new Uint8ClampedArray(width*height*4).fill(255)
  for (let i=0; i<text.length; i++) {
    for (let y=0; y<60; y++) for (let x=0; x<42; x++) {
      const row=font[text[i]][Math.floor(y/6)]
      if (!(row & (64 >> Math.floor(x/6)))) continue
      const k=((y+15)*width+14+i*48+x)*4
      data[k]=data[k+1]=data[k+2]=20
    }
  }
  return {data,width,height,aspect:5.6}
}
function reads(...responses) {
  let index=0
  return { recognize:async () => ({ data:{text:responses[index++] ?? '',confidence:97} }) }
}
for (const [id,wrong] of [['E123456','E123466'],['E123465','E123455']]) {
  test('verify both directions of a 5/6 disagreement for '+id, async () => {
    const image=line(id)
    // The blocky 6 has weaker shape evidence. In OCR-only mode the
    // safe outcome is to withhold that correction until another frame.
    const solo = await readPrintedCode(image,reads(wrong,wrong,'E1234'))
    assert.equal(solo, id === 'E123456' ? id : null)
    assert.equal(await readPrintedCode(image,reads(wrong,wrong,'E1324')),null)
    assert.equal(await readPrintedCode(image,reads(wrong,wrong)),null)
    assert.equal(await readPrintedCode(image,reads(wrong),id),id)
    const conflict=await readPrintedCode(image,reads(id,id),wrong)
    assert.notEqual(conflict,wrong)
    const step=trackBooks()
    for (let ms=0;ms<500;ms+=100) {
      assert.equal(step([conflict],ms,{[wrong]:[]},wrong).fresh,null)
    }
    assert.equal(await readPrintedCode(image,reads('',''),id),null)
  })
}
test('never assemble a number from partial OCR or contrary digits', async () => {
  const image=line('E123456')
  assert.equal(await readPrintedCode(image,reads('E12346','E12346','E1234')),null)
  assert.equal(await readPrintedCode(image,reads('E123466','E132466','E1234')),null)
})

test('do not retry fragments or turn a time limit into a barcode-only read', async () => {
  const id='E123456', image=line(id)
  let calls=0
  const worker={recognize:async () => ({data:{text:++calls===1?'NN2':id,confidence:98}})}
  assert.equal(await readPrintedCode(image,worker,id),null)
  assert.equal(calls,1)
  const expired=()=>true
  assert.equal(await readPrintedCode(image,reads('E12345',id),id,expired),null)
  const printed=await readPrintedCode(image,reads('E223456',id),id,expired)
  const result=trackBooks()([printed],100,{[id]:[]},id)
  assert.equal(result.mismatch,true)
  assert.equal(result.fresh,null)
})
