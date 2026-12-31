import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REGISTER_STORE, initialRegister, saveRegistration, addRegistration,
  removeRegistration, nextRegistration, registrationForToday,
} from '../src/register.js'

function memory() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
}

test('registration accepts confirmed codes without a catalog and keeps the latest first', () => {
  const start = initialRegister(memory())
  const first = addRegistration(start, 'W000001', 1)
  const second = addRegistration(first, 'E000002', 2)
  assert.deepEqual(start.records, [])
  assert.deepEqual(second.records, [{ code: 'E000002', time: 2 }, { code: 'W000001', time: 1 }])
  assert.equal(addRegistration(second, 'W000001', 3), second)
  for (const code of ['X000003', 'W00001', 'w000004', 'E000003\r\n', ['N000003'], null]) {
    assert.equal(addRegistration(second, code), second)
  }
  assert.equal(addRegistration(second, 'M000003', NaN), second)
  const removed = removeRegistration(second, 'W000001')
  assert.deepEqual(removed.records, [{ code: 'E000002', time: 2 }])
  assert.equal(removeRegistration(removed, 'W000001'), removed)
  assert.equal(addRegistration(removed, 'W000001', 4).records[0].time, 4)
})

test('150 records round-trip separately from scan logs, without extra fields', () => {
  const storage = memory()
  const logs = 'shelfcheck.example.logs.v1'
  storage.setItem(logs, '{"shelves":[]}')
  let state = initialRegister(storage)
  for (let i = 1; i <= 150; i++) {
    state = addRegistration(state, 'N' + String(i).padStart(6, '0'), i)
  }
  assert.equal(state.records.length, 150)
  const extra = { ...state, records: state.records.map(record => ({ ...record, extra: true })) }
  assert.equal(saveRegistration(extra, storage), true)
  assert.equal(REGISTER_STORE, 'shelfcheck.example.register.v1')
  assert.equal(storage.getItem(logs), '{"shelves":[]}')
  storage.setItem(logs, '{}')
  const loaded = initialRegister(storage)
  assert.deepEqual(loaded, state)
  assert.deepEqual(JSON.parse(storage.getItem(REGISTER_STORE)), state)
  assert.equal(loaded.records[0].code, 'N000150')
  assert.equal(loaded.records[149].code, 'N000001')
})

test('next batch keeps worker, resets date and allows a code from the previous batch', () => {
  const state = addRegistration(initialRegister(memory()), 'M000001', 1)
  state.work.worker = 'test'
  const next = nextRegistration(state, new Date(2028, 1, 29, 8).getTime())
  assert.deepEqual(next, { records: [], work: { worker: 'test', date: '2028-02-29', hour: '08' } })
  assert.equal(addRegistration(next, 'M000001', 2).records.length, 1)
  assert.equal(state.records.length, 1)
})

test('automatic registration date follows local midnight without changing the batch', () => {
  const storage = memory()
  const start = new Date(2028, 1, 28, 23, 59)
  const state = nextRegistration(initialRegister(storage), start)
  state.work.worker = 'test'
  const added = addRegistration(state, 'E000001', start.getTime())
  assert.equal(registrationForToday(added, start), added)
  const tomorrow = registrationForToday(added, new Date(2028, 1, 29, 0, 0))
  assert.equal(tomorrow.work.date, '2028-02-29')
  assert.equal(tomorrow.work.worker, 'test')
  assert.equal(tomorrow.records, added.records)
  assert.equal(added.work.date, '2028-02-28')
  assert.ok(saveRegistration(added, storage))
  assert.equal(initialRegister(storage).work.date, initialRegister(memory()).work.date)
})

test('a manually selected date survives reopening until next work or reset to today', () => {
  const storage = memory()
  const state = initialRegister(storage)
  state.work = { ...state.work, date: '2028-01-05', manualDate: true }
  assert.ok(saveRegistration(state, storage))
  assert.deepEqual(initialRegister(storage), state)
  const day = new Date(2028, 1, 29, 9)
  assert.equal(registrationForToday(state, day), state)
  assert.equal(nextRegistration(state, day).work.date, '2028-02-29')
  assert.equal(nextRegistration(state, day).work.manualDate, undefined)
  state.work.manualDate = false
  assert.ok(saveRegistration(state, storage))
  assert.equal(initialRegister(storage).work.manualDate, undefined)
  assert.equal(registrationForToday(state, day).work.date, '2028-02-29')
})

test('failed writes leave the in-memory batch available for retry', () => {
  const storage = memory()
  const state = addRegistration(initialRegister(storage), 'W000003', 1)
  assert.equal(saveRegistration(state, { setItem() { throw Error('full') } }), false)
  assert.equal(state.records.length, 1)
  assert.equal(saveRegistration(state, storage), true)
  assert.deepEqual(initialRegister(storage), state)
  assert.equal(saveRegistration({ ...state, records: [null] }, storage), false)
  assert.deepEqual(initialRegister(storage), state)
})

test('unreadable data is never replaced even after adding or clearing a batch', () => {
  const storage = memory()
  const state = addRegistration(initialRegister(storage), 'W000005', 5)
  const badRecords = JSON.stringify({ ...state, records: [...state.records, ...state.records] })
  for (const raw of ['{', 'null', '{}', badRecords]) {
    storage.setItem(REGISTER_STORE, raw)
    const loaded = initialRegister(storage)
    assert.equal(loaded.unavailable, true)
    const edited = addRegistration(loaded, 'N000006', 6)
    assert.equal(saveRegistration(edited, storage), false)
    assert.equal(saveRegistration(nextRegistration(edited), storage), false)
    assert.equal(storage.getItem(REGISTER_STORE), raw)
  }
  assert.equal(initialRegister({ getItem() { throw Error('denied') } }).unavailable, true)
})
