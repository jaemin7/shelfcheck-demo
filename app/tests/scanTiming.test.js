import test from 'node:test'
import assert from 'node:assert/strict'
import { scanBudget, scanDelay } from '../src/scanTiming.js'

const label=(x,check='')=>({check,corners:[[x,0],[x+200,0],[x+200,50],[x,50]]})
test('long searches require a recurring label, never two slow searches in a row', () => {
  const budget=scanBudget()
  assert.equal(budget(label(0),0),135)
  assert.equal(budget(label(200),80),135)
  assert.equal(budget(label(205),170),320)
  assert.equal(budget(label(205),400),135)
  assert.equal(budget(label(205),1000),135)
  assert.equal(budget({},1070),135)
  assert.equal(budget(label(205),1110),135)
})

test('a change in barcode ends a long retry even if the new book did not move', () => {
  const budget=scanBudget()
  assert.equal(budget(label(0,'E123456'),0),135)
  assert.equal(budget(label(0,'E123455'),110),135)
  assert.equal(budget(label(0,'E123455'),200),320)
})

test('unconfirmed text gets a prompt second look without catch-up bursts', () => {
  assert.equal(scanDelay(32,true,false),18)
  assert.equal(scanDelay(32,false,false),33)
  assert.equal(scanDelay(32,true,true),43)
  assert.equal(scanDelay(175,true,false),4)
})
