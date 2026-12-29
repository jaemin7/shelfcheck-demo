import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { applyLostStatus, classify, trackBooks, addRecord, summarize, sheetText, shelfLabel, normalize, validCode, temporaryShelfName, removeShelf } from '../src/domain.js'

const catalog = JSON.parse(gunzipSync(readFileSync('public/catalog.json.gz')))
const { books } = catalog

// Extra test-only combinations exercise review and migration without extending the demo.
const edgeCases = {
  ...books,
  M960006:['검토용 가상 자료', '', 'DEMO-06', '상태 미지정', 7],
  M970007:['이관용 가상 자료', '', 'DEMO-07', '소재불명', 8],
}

test('five fictional books and precedence across all rows', () => {
  assert.equal(catalog.count,5)
  assert.equal(Object.keys(books).length,catalog.count)
  const totals = { keep: 0, preserve: 0, discard: 0, review: 0, lost: 0 }
  let overlap=0, lostOverlap=0
  for (const [id, row] of Object.entries(books)) {
    assert(validCode(id))
    const book = classify(books,id)
    totals[book.kind]++
    if (row[3] === '소재불명') {
      assert.equal(book.kind,'lost')
      if (!row[2]) lostOverlap++
    }
    if (row[3]==='폐기' && !row[2]) {
      assert.equal(book.kind,'discard')
      assert.match(book.reason,/보존번호도 없음/)
      overlap++
    }
  }
  assert.equal(overlap,1)
  assert.equal(lostOverlap,1)
  assert.deepEqual(totals, { keep: 1, discard: 2, preserve: 1, lost: 1, review: 0 })
})

test('synthetic registration examples and invalid inputs',()=>{
  for (const [id, kind] of Object.entries({W910001:'keep', E920002:'discard', M930003:'lost', N940004:'preserve', W950005:'discard'})) {
    assert.equal(classify(books,id).kind,kind)
  }
  assert.equal(classify(books,'W910001').storage,'DEMO-01')
  for (const value of ['9781234567890','W91000','W9100011','X910001','W91O001','']) {
    assert.throws(()=>classify(books,value))
  }
  assert.throws(()=>classify(null,'W910001'))
  assert.equal(normalize(' n940004 '),'N940004')
  assert.equal(shelfLabel('1'),'S-00001')
  assert.equal(shelfLabel('s-00001'),'S-00001')
})

test('each shelf counts a registration once, missing rows are separate from blank E',()=>{
  const books = edgeCases
  let shelf={records:[]}
  for(const id of ['W910001','E920002','N940004','N999999','M960006','E920002','M930003','M970007','M930003']) {
    shelf = addRecord(shelf,classify(books,id),123)
  }
  assert.deepEqual(summarize(shelf.records),{
    total:7,discard:2,preserve:1,lost:2,truck:3,keep:1,review:1,overlap:1,missing:1,
  })
  assert.equal(sheetText(shelf.records),'7\t2\t3')
})

test('upgrade both legacy lost cases once without touching other records or times', () => {
  const books = edgeCases
  const lost = ['M930003', 'M970007'].map(code => ({...classify(books,code), time:123}))
  assert.equal(lost.filter(item => !item.storage).length,1)
  const old = lost.map(book => ({...book, kind:book.storage ? 'review' : 'preserve', reason:'기존 판정'}))
  const current = old.map(applyLostStatus)
  assert.deepEqual(current,lost)
  assert.deepEqual(current.map(applyLostStatus),current)
  assert.equal(sheetText(current),'2\t0\t2')
  for (const code of ['E920002','N940004','W910001','N999999','M960006']) {
    const book = classify(books,code)
    assert.equal(applyLostStatus(book),book)
  }
})

test('temporary shelf names fill gaps without colliding with saved names',()=>{
  const shelves = [{name:'임시 선반 3'}, {name:'임시 선반 1'}, {name:'S-00001'}]
  assert.equal(temporaryShelfName([]),'임시 선반 1')
  assert.equal(temporaryShelfName(shelves),'임시 선반 2')
  assert.equal(temporaryShelfName([...shelves, {name:'임시 선반 2'}]),'임시 선반 4')
})

test('deleting a shelf preserves remaining data and always leaves a usable shelf',()=>{
  const a = {id:1,name:'',records:[{code:'W910001'}]}
  const b = {id:2,name:'S-00001',records:[{code:'E920002'}]}
  const c = {id:3,name:'임시 선반 1',records:[]}
  const data = {activeId:2,shelves:[c,b,a]}
  assert.equal(removeShelf(data,42),data)
  assert.deepEqual(removeShelf(data,1),{activeId:2,shelves:[c,b]})
  assert.deepEqual(removeShelf(data,2),{activeId:3,shelves:[c,a]})
  const last = removeShelf({activeId:1,shelves:[a]},1)
  assert.deepEqual(last,{activeId:1,shelves:[{id:1,name:'',records:[]}]})
  assert.equal(a.records.length,1)
  assert.equal(data.shelves.length,3)
})

test('printed numbers need two matching frames, with at most one gap',()=>{
  const step = trackBooks()
  const a = ['W910001'], b = ['E920002']
  assert.equal(step(a, 0, books).fresh, null)
  assert.equal(step([], 90, books).fresh, null)
  assert.equal(step(a, 190, books).fresh, a[0])
  assert.equal(step(a, 280, books).fresh, null)
  assert.equal(step(b, 350, books).fresh, null)
  assert.equal(step(b, 450, books).fresh, b[0])
  assert.equal(step([], 900, books).shown, null)
  assert.equal(step(b, 1100, books).fresh, null)
  assert.equal(step(b, 1200, books).fresh, b[0])
})

test('never join readings across conflicts, long gaps, or multiple empty frames',()=>{
  const step = trackBooks()
  const a = 'N940004', b = 'E920002'
  assert.equal(step([a,a], 1, books).fresh, null)
  assert.equal(step([a,b], 10, books).conflict, true)
  for (const [ms,codes] of [[90,[a]],[110,[b]],[200,[a]],[250,[]],[330,[]],[410,[a]],[2100,[a]],[2110,['W91001','9781234567890']]]) {
    assert.equal(step(codes, ms, books).fresh,null)
  }
  assert.equal(step([a], 2250, books).fresh, a)
})

test('an unknown printed number needs a third observation before disposal',()=>{
  const step = trackBooks()
  for (const t of [0, 100]) assert.equal(step(['N999999'], t, books).fresh,null)
  assert.equal(step(['N999999'], 200, books).fresh,'N999999')
})

test('a wobbling digit cannot re-trigger a held result or change the count',()=>{
  const next = trackBooks()
  assert.equal(next(['E920002'],0,books,'E920002').fresh,'E920002')
  assert.equal(next(['E920012'],100,books).fresh,null)
  assert.equal(next(['E920022'],220,books,'E920002').fresh,null)
  assert.equal(next(['E920002'],350,books,'E920002').fresh,null)
  assert.equal(next(['E920002'],400,books).shown,'E920002')
})

test('prices, ISBN, title fragments and bars alone cannot trigger a decision',()=>{
  const check = trackBooks()
  for (let t=0;t<=500;t+=100) {
    assert.equal(check(['2026','1234567','9780000000000','A123456','ISBN E920002','E9200028','W91O001'],t,books,'E920002').fresh,null)
  }
  assert.equal(check(['E920002'],600,books,'E920022').mismatch,true)
  assert.equal(check(['E920002'],700,books,'E920002').fresh,'E920002')
  assert.equal(check(['E920022'],800,books).fresh,null)
  assert.equal(check(['E920022'],900,books).fresh,null)
  assert.equal(check(['E920022'],1000,books).fresh,null)
  assert.equal(check(['E920022'],1100,books).fresh,'E920022')
  assert.equal(check(['E920002'],1200,books,'E920002').fresh,'E920002')
})
