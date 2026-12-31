import test from 'node:test'
import assert from 'node:assert/strict'
import { registrationColumn, writeRegistrationColumn } from '../src/registrationColumn.js'

const work = { date: '2028-03-09', hour: '13', worker: '  가상 & <b>"O\'K"</b>  ' }
const records = [{ code: 'E000002' }, { code: 'W000001' }]
const codes = ['W000001', 'E000002']

function device(userAgent = 'iPhone') {
  const writes = []
  const clipboard = {
    write: items => writes.push(items),
    writeText: text => writes.push(text),
  }
  const host = {
    location: { protocol: 'https:' },
    navigator: { userAgent, clipboard },
    ClipboardItem: class { constructor(data) { Object.assign(this, data) } },
  }
  return { host, clipboard, writes }
}

test('iPhone writes one unfilled column and identical plain text in scan order', async () => {
  const { host, writes } = device()
  const font = `style="font-family:'Malgun Gothic';font-size:10pt"`
  for (const full of [true, false]) {
    const text = registrationColumn({ work, records }, full)
    await writeRegistrationColumn(text, host)
    assert.equal(writes.length, 1)
    const items = writes.pop()
    assert.equal(items.length, 1)
    const [item] = items
    assert.deepEqual(Object.keys(item), ['text/html', 'text/plain'])
    for (const type of Object.keys(item)) assert.equal(item[type].type, type)
    const values = full ? ['3월 9일', work.worker.trim(), ...codes] : codes
    assert.equal(await item['text/plain'].text(), values.join('\n'))
    if (full) values[1] = '가상 &amp; &lt;b&gt;&quot;O&#39;K&quot;&lt;/b&gt;'
    const rows = values.map(value => `<tr><td ${font}>${value}</td></tr>`).join('')
    assert.equal(await item['text/html'].text(), `<table ${font}><tbody>${rows}</tbody></table>`)
  }
})

test('iPad desktop mode includes a single code as one table cell', async () => {
  const { host, writes } = device('Macintosh')
  Object.assign(host.navigator, { platform: 'MacIntel', maxTouchPoints: 5 })
  await writeRegistrationColumn(registrationColumn({ work, records: [records[1]] }, false), host)
  const [[item]] = writes
  assert.equal(await item['text/plain'].text(), codes[0])
  assert.match(await item['text/html'].text(), /<tbody><tr><td [^>]+>W000001<\/td><\/tr><\/tbody>/)
})

test('Android and iOS without HTML support retain newline-separated text and surface manual fallback', async () => {
  const text = registrationColumn({ work, records }, false)
  const android = device('Android')
  await writeRegistrationColumn(text, android.host)
  assert.deepEqual(android.writes, [codes.join('\n')])
  const { host, clipboard, writes } = device()
  clipboard.write = async () => { throw Error('HTML unsupported') }
  await writeRegistrationColumn(text, host)
  delete host.ClipboardItem
  await writeRegistrationColumn(text, host)
  assert.deepEqual(writes, [text, text])
  clipboard.writeText = async () => { throw Error('denied') }
  await assert.rejects(writeRegistrationColumn(text, host), /denied/)
})

test('packaged iOS continues to use the native text bridge', async () => {
  const { host, writes } = device()
  host.location.protocol = 'shelfcheck:'
  host.webkit = { messageHandlers: { shelfScanner: { postMessage: value => writes.push(value) } } }
  const text = registrationColumn({ work, records })
  await writeRegistrationColumn(text, host)
  assert.deepEqual(writes, [{ action: 'copy', value: text }])
})
