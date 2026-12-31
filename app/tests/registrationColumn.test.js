import test from 'node:test'
import assert from 'node:assert/strict'
import { registrationColumn } from '../src/registrationColumn.js'
import { sheetText } from '../src/domain.js'
import { workRow, writeClipboard } from '../src/work.js'

const work = { worker: '  테스트  ', date: '2028-01-05', hour: '09' }
const records = [{ code: 'M000007' }, { code: 'N000006' }]
const batch = { work, records }

test('a single column starts at row 2 or row 4, never includes an extra blank cell', async () => {
  const full = registrationColumn(batch)
  assert.equal(full, '1월 5일\n테스트\nN000006\nM000007')
  assert.equal(registrationColumn(batch, false), 'N000006\nM000007')
  assert.equal(records[0].code, 'M000007')
  const sent = []
  await writeClipboard(full, { location:{ protocol:'https:' }, navigator:{ clipboard:{ writeText:t=>sent.push(t) } } })
  assert.deepEqual(sent, [full])
})

test('a missing name, CRLF, spreadsheet injection or an invalid date blocks the full column only', () => {
  for (const fields of [{ worker:' ' }, { worker:'A\r\nB' }, { worker:'A\tB' }, { worker:'=1' }, { date:'2028-02-31' }]) {
    const bad = { records, work: { ...work, ...fields } }
    assert.equal(registrationColumn(bad), null)
    assert.equal(registrationColumn(bad, false), 'N000006\nM000007')
  }
  assert.equal(registrationColumn({ work, records:[] }, false), null)
})

test('30 scans fill rows 2 through 33 and ordinary horizontal rows retain 5 and 3 columns', () => {
  const books = Array.from({length:30}, (_,i)=>({ code:'W' + String(30-i).padStart(6,'0') }))
  const cells = registrationColumn({ work, records:books }).split('\n')
  assert.equal(cells.length,32)
  assert.equal(cells[2], 'W000001')
  assert.equal(cells.at(-1), 'W000030')
  const old = [{kind:'discard'},{kind:'preserve'}]
  assert.equal(sheetText(old), '2\t1\t1')
  assert.equal(workRow(work, old), '테스트\t280105_09시\t2\t1\t1')
})
