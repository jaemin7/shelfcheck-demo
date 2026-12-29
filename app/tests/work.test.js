import test from 'node:test'
import assert from 'node:assert/strict'
import { newWork, saveWork, sheetFormula, workFor, workRow, workTime, writeClipboard } from '../src/work.js'

const draft = { worker: '김 예시, 이 예시', date: '2026-01-15', hour: '11' }
const records = [
  { kind: 'discard', time: new Date(2026, 0, 16, 8).getTime() },
  { kind: 'preserve', time: new Date(2026, 0, 15, 11, 59).getTime() },
  { kind: 'keep', time: new Date(2026, 0, 15, 12).getTime() },
  { kind: 'discard', missing: true, time: new Date(2026, 0, 16, 11).getTime() },
]

test('work time uses local calendar components, padding midnight and preserving leap days', () => {
  assert.equal(workTime(newWork('', new Date(2024, 1, 29, 0, 59))), '240229_00시')
  assert.equal(workTime(newWork('', new Date(2026, 0, 2, 9, 25))), '260102_09시')
  assert.equal(workTime({ ...draft, date: '2026-02-29' }), '')
  assert.equal(workTime({ ...draft, hour: '24' }), '')
  assert.equal(workTime({ ...draft, date: '' }), '')
})

test('legacy shelves retain earliest scan hour, new shelves use remembered name and current hour', () => {
  const current = new Date(2027, 0, 1, 15).getTime()
  assert.deepEqual(workFor({ records }, '다른 작업자', current), { ...draft, worker: '' })
  assert.deepEqual(workFor({ records: [] }, '새 작업자', current), { worker: '새 작업자', date: '2027-01-01', hour: '15' })
})

test('editing one shelf preserves other shelves and all records after persistence', () => {
  const data = { activeId: 1, shelves: [{ id: 1, records }, { id: 2, records: [], work: { ...draft, worker: '다른 이름' } }] }
  const saved = JSON.parse(JSON.stringify(saveWork(data, { ...draft, worker: '  김 예시, 이 예시 ' })))
  assert.equal(saved.lastWorker, draft.worker)
  assert.deepEqual(saved.shelves[0].records, records)
  assert.deepEqual(workFor(saved.shelves[0]), draft)
  assert.deepEqual(saved.shelves[1], data.shelves[1])
  assert.equal(data.lastWorker, undefined)
})

test('Sheet copy is exactly one safe five-cell row without a header', () => {
  assert.equal(workRow(draft, records), '김 예시, 이 예시\t260115_11시\t4\t2\t1')
  for (const worker of ['', '   ', '=1', ' =A2', '＋1', '-2', '@test', '홍\t길동', '가\r\n나', '\u200b=2', '"=1"']) {
    assert.equal(workRow({ ...draft, worker }, records), null)
  }
  assert.equal(workRow({ ...draft, date: '2026-01-01\n' }, records), null)
  assert.equal(workRow({ ...draft, hour: '07\t' }, records), null)
})

test('the clipboard bridge is used only by the packaged iOS scheme', async () => {
  const messages = []
  const host = {
    location: { protocol: 'shelfcheck:' },
    webkit: { messageHandlers: { shelfScanner: { postMessage: message => messages.push(message) } } },
    navigator: { clipboard: { writeText: value => messages.push(value) } },
  }
  const text = workRow(draft, records)
  await writeClipboard(text, host)
  host.location.protocol = 'https:'
  await writeClipboard(text, host)
  assert.deepEqual(messages, [{ action: 'copy', value: text }, text])
})

test('array copy quotes names inside a single literal and preserves numerical counts', () => {
  assert.equal(sheetFormula({...draft,worker:'김 "도서", 박'}, records, true),
    '={"김 ""도서"", 박","260115_11시",4,2,1}')
  assert.equal(sheetFormula({...draft,worker:'=1'}, records, true), null)
  assert.equal(sheetFormula({...draft,worker:''}, [], false), '={0,0,0}')
  assert.equal(sheetFormula({...draft,worker:'김"},1,{"박'}, records, true),
    '={"김""},1,{""박","260115_11시",4,2,1}')
})

test('iPhone and iPad offer HTML before TSV. Other devices and single values use plain text', async () => {
  const writes = []
  const host = {
    location: { protocol: 'https:' },
    navigator: {userAgent:'iPhone', clipboard:{
      write: ([item]) => writes.push(item),
      writeText: value => writes.push(value),
    }},
    ClipboardItem: class { constructor(data) { Object.assign(this, data) } },
  }
  const text = 'A & <B>\t2\t3'
  await writeClipboard(text, host)
  const item = writes.pop()
  assert.deepEqual(Object.keys(item), ['text/html','text/plain'])
  assert.equal(await item['text/plain'].text(), text)
  const font = `style="font-family:'Malgun Gothic';font-size:10pt"`
  const yellow = `bgcolor="#FFF2CC" style="font-family:'Malgun Gothic';font-size:10pt;background-color:#FFF2CC"`
  const table = (cells, styles = cells.map(() => font)) => `<table ${font}><tbody><tr>` +
    cells.map((cell, i) => `<td ${styles[i]}>${cell}</td>`).join('') + '</tr></tbody></table>'
  assert.equal(await item['text/html'].text(), table(['A &amp; &lt;B&gt;', '2', '3']))
  const row = ['테스트', '260115_11시', '10', '0', '0']
  await writeClipboard(row.join('\t'), host)
  const five = writes.pop()
  assert.equal(await five['text/html'].text(), table(row, [yellow, yellow, font, font, font]))
  assert.equal(await five['text/plain'].text(), row.join('\t'))
  await writeClipboard('={1,0,0}', host)
  assert.equal(writes.pop(), '={1,0,0}')
  await writeClipboard('0', host)
  host.navigator.userAgent = 'Android'
  await writeClipboard(text, host)
  host.navigator.userAgent = 'iPad'
  await writeClipboard(text, host)
  assert.equal(await writes.pop()['text/html'].text(), table(['A &amp; &lt;B&gt;', '2', '3']))
  host.navigator.clipboard.write = async () => { throw Error('unsupported') }
  await writeClipboard(text, host)
  assert.deepEqual(writes, ['0', text, text])
})
