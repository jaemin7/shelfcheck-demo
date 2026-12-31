const test = require('node:test')
const assert = require('node:assert/strict')
const { createCatalog, scan, summarize, row, column } = require('../src/logic.js')

const catalog = createCatalog()
const [a, b, c, d, e] = catalog.map(book => book.code)
const match = code => ({ printed: code, barcode: code })

test('가상 목록을 다시 만들면 변경 사항이 남지 않는다', () => {
  const copy = createCatalog()
  assert.equal(copy.length, 5)
  assert.equal(new Set(copy.map(book => book.code)).size, 5)
  copy[0].title = '다른 책'
  assert.deepEqual(createCatalog(), catalog)
})

test('새 책을 추가해도 원본 목록과 이전 기록은 바뀌지 않는다', () => {
  const empty = Object.freeze([])
  const first = scan(catalog, empty, match(a))
  assert.equal(first.outcome, 'added')
  assert.deepEqual(first.book, { ...catalog[0], kind: 'keep' })
  assert.ok(Object.isFrozen(first.book))
  assert.ok(Object.isFrozen(first.records))
  const second = scan(catalog, first.records, match(b))
  assert.equal(second.records.length, 2)
  assert.deepEqual(first.records, [first.book])
  assert.deepEqual(empty, [])
  assert.deepEqual(catalog, createCatalog())
})

test('폐기는 보존번호가 없어도 폐기 한 권으로만 센다', () => {
  const result = scan(catalog, [], match(b))
  assert.equal(result.book.kind, 'discard')
  assert.deepEqual(summarize(result.records), { total: 1, discard: 1, truck: 0, keep: 0 })
})

test('소재불명과 보존번호 없음이 겹쳐도 북트럭 한 권으로만 센다', () => {
  for (const [status, storage] of [['소재불명', ''], ['소재불명', 'DEMO-02'], ['소장', '']]) {
    const sample = [{ ...catalog[2], status, storage }]
    const result = scan(sample, [], match(c))
    assert.equal(result.book.kind, 'truck')
    assert.deepEqual(summarize(result.records), { total: 1, discard: 0, truck: 1, keep: 0 })
  }
})

test('이미 센 책을 다시 비추면 기존 결과를 반환한다', () => {
  const first = scan(catalog, [], match(a))
  const records = scan(catalog, first.records, match(b)).records
  const again = scan(catalog, records, match(a))
  assert.equal(again.outcome, 'duplicate')
  assert.equal(again.book, first.book)
  assert.equal(again.records, records)
})

test('5와 6이 다르면 대조를 우선하고 목록 일치나 중복으로 확정하지 않는다', () => {
  const records = scan(catalog, [], match(b)).records
  for (const [printed, barcode] of [[b, 'D240566'], ['D240566', b], [a, b]]) {
    const result = scan(catalog, records, { printed, barcode })
    assert.equal(result.outcome, 'conflict')
    assert.equal(result.records, records)
    assert.equal(result.book, null)
  }
})

test('한쪽만 읽히거나 형식이 잘못된 입력은 집계하지 않는다', () => {
  const records = scan(catalog, [], match(a)).records
  for (const input of [null, {}, { printed: b }, { barcode: b }, match(''), match('D12345'),
    match('D1234567'), match('240565'), match(240565), match([b]), match(' ' + b)]) {
    const result = scan(catalog, records, input)
    assert.equal(result.outcome, 'invalid')
    assert.equal(result.records, records)
    assert.equal(result.book, null)
  }
})

test('목록에 없는 번호는 따로 안내하고 기록을 유지한다', () => {
  const records = scan(catalog, [], match(a)).records
  const result = scan(catalog, records, match('D000000'))
  assert.equal(result.outcome, 'unknown')
  assert.equal(result.records, records)
  assert.equal(result.book, null)
})

test('보존번호가 없는 소장 도서와 보존번호가 있는 폐기 도서를 구분한다', () => {
  assert.equal(scan(catalog, [], match(d)).book.kind, 'truck')
  assert.equal(scan(catalog, [], match(e)).book.kind, 'discard')
})

test('체험 순서대로 입력하면 중복과 충돌을 제외한 5권의 한 행이 완성된다', () => {
  assert.deepEqual(row([], false), ['0', '0', '0'])
  let records = []
  const sequence = [match(a), match(a), { printed: 'D240566', barcode: b }, match(b), match(c), match(d), match(e)]
  for (const input of sequence) records = scan(catalog, records, input).records
  assert.deepEqual(summarize(records), { total: 5, discard: 2, truck: 2, keep: 1 })
  assert.deepEqual(row(records), ['체험자', '260115_10시', '5', '2', '2'])
  assert.deepEqual(row(records, false), ['5', '2', '2'])
})

test('선반 등록은 가상 도서의 등록번호만 한 번씩 모으고 스캔한 순서로 복사한다', () => {
  let records = []
  for (const code of [b, a, b, c]) records = scan(catalog, records, match(code), true).records
  assert.deepEqual(records, [{ code: b }, { code: a }, { code: c }])
  assert.deepEqual(column(records, '1월 2일', '체험자'), ['1월 2일', '체험자', b, a, c])
  assert.equal(column(records).join('\n'), [b, a, c].join('\n'))
  assert.equal(scan(catalog, records, match('D000000'), true).outcome, 'unknown')
  assert.equal(scan(catalog, records, { printed: a, barcode: b }, true).outcome, 'conflict')
  assert.equal(scan(catalog, records, match('D12345'), true).outcome, 'invalid')
})
