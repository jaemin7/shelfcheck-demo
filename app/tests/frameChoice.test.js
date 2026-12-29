import assert from 'node:assert/strict'
import test from 'node:test'
import { frameSampler, preferEarlier } from '../src/frameChoice.js'

function label(contrast) {
  const width = 384, height = 288
  const data = new Uint8ClampedArray(width*height*4).fill(230)
  for (let y=120; y<152; y++) for (let x=105; x<279; x++) {
    data[(y*width+x)*4+1] = 130 + (x%4 < 2 ? contrast : -contrast)
  }
  return {width,height,data}
}

const sharp = label(96), faint = label(38)
test('choose a clearer exposure only in a short, stable view', () => {
  assert(preferEarlier(sharp,faint,33))
  for (const age of [0, -1, 56, NaN]) assert(!preferEarlier(sharp,faint,age))
  assert(!preferEarlier(sharp,sharp,33))
  assert(!preferEarlier(faint,sharp,33))
  assert(!preferEarlier(sharp,{...sharp, width:128},33))
  const next = label(38)
  next.data.fill(30)
  assert(!preferEarlier(sharp,next,33))
})

test('optional frame is consumed once, cancelled on reset, and never replayed after a pause', () => {
  let callback, stopped = false, captures = 0
  const video = {
    currentTime: 0, readyState: 4, videoWidth: 384, clientWidth: 384,
    requestVideoFrameCallback(fn) { callback=fn; return 1 },
    cancelVideoFrameCallback() { callback=null },
  }
  assert.equal(frameSampler({},null,null),null)
  const sampler = frameSampler(video,()=>{captures++; return sharp},()=>stopped)
  sampler.start(performance.now(),true)
  video.currentTime = .033
  callback()
  video.currentTime = .066
  assert.equal(sampler.choose(faint,performance.now()+30),sharp)
  assert.equal(sampler.choose(faint,performance.now()+31),faint)
  sampler.start(performance.now(),true)
  sampler.reset()
  assert.equal(callback,null)
  sampler.start(performance.now(),true)
  stopped=true
  video.currentTime = .099
  callback()
  assert.equal(captures,1)
  assert.equal(sampler.choose(faint,performance.now()+30),faint)
})
