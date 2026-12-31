// With NODE_PATH and PLAYWRIGHT_BROWSERS_PATH set, run against a local share
// preview: node tests/ios-sheet.mjs http://127.0.0.1:4183/
// Checks the representations sent by the web app, not native Sheets paste.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Do not expose a private invitation through Playwright protocol/API logs.
delete process.env.DEBUG
delete process.env.PWDEBUG
let stage = 'local preview address'

function localPreview() {
  const preview = new URL(process.argv[2] || 'http://127.0.0.1:4183/')
  assert(['localhost', '127.0.0.1', '[::1]'].includes(preview.hostname))
  assert(['http:', 'https:'].includes(preview.protocol))
  assert(!preview.username && !preview.password && !preview.hash)
  stage = 'local invitation file'
  const path = new URL('../release/ShelfCheck-demo-link.txt', import.meta.url)
  const fragment = new URL(readFileSync(path, 'utf8').trim()).hash
  assert.match(fragment, /^#k=[A-Za-z0-9_-]{22}$/)
  preview.hash = fragment
  return preview
}

function mockClipboard() {
  // Keep copies in this page only. Resolve deferred Blobs the way WebKit does.
  window.sheetWrites = []
  class MockItem {
    static supports(type) { return type === 'text/html' || type === 'text/plain' }
    constructor(data) {
      this.types = Object.keys(data)
      this.data = data
    }
    async getType(type) {
      const blob = await this.data[type]
      if (!(blob instanceof Blob) || blob.type !== type) throw new TypeError('Clipboard Blob')
      return blob
    }
  }
  Object.defineProperty(window, 'ClipboardItem', {value: MockItem})
  Object.defineProperty(navigator, 'clipboard', {value: {
    async write(items) {
      const [item] = items
      const entry = {method: 'write', count: items.length, types: item.types}
      for (const type of item.types) {
        const value = await (await item.getType(type)).text()
        if (type === 'text/plain') entry.tsv = value
        if (type === 'text/html') {
          const doc = new DOMParser().parseFromString(value, 'text/html')
          entry.tables = doc.querySelectorAll('table').length
          entry.fonts = Array.from(doc.querySelectorAll('td'), cell =>
            [cell.style.fontFamily.replace(/['"]/g, ''), cell.style.fontSize])
          entry.fills = Array.from(doc.querySelectorAll('td'), cell =>
            [cell.style.backgroundColor, cell.getAttribute('bgcolor')])
          entry.rows = Array.from(doc.querySelectorAll('tr'), row =>
            Array.from(row.cells, cell => cell.textContent))
        }
      }
      window.sheetWrites.push(entry)
    },
    async writeText(text) {
      window.sheetWrites.push({method: 'writeText', text})
    },
  }})
}

async function check(page) {
  const dialog = page.getByRole('dialog')
  const button = name => page.getByRole('button', {name, exact: true})
  const worker = '테스트 & <b>"학생"</b>'
  const stamp = '260115_11시'
  const counts = ['1', '0', '0']
  const full = [worker, stamp, ...counts]
  stage = 'book lookup'
  await page.getByLabel('등록번호 직접 입력').fill('W910001')
  await button('조회').click()
  await page.locator('.verdict.keep .code', {hasText: 'W910001'}).waitFor()

  stage = 'worker and time'
  await button('시트용 복사').click()
  const name = dialog.getByLabel('작업자', {exact: true})
  await name.fill(worker)
  await dialog.getByLabel('작업 날짜', {exact: true}).fill('2026-01-15')
  await dialog.getByLabel('작업 시간', {exact: true}).selectOption('11')

  let writes = 0
  async function copy(label, alternatives = false) {
    stage = label
    if (!await dialog.isVisible()) {
      stage = label + ' reopen'
      await button('시트용 복사').click()
      await dialog.waitFor({state: 'visible'})
    }
    stage = label + ' name'
    assert.equal(await name.inputValue(), worker)
    if (alternatives) {
      const summary = dialog.locator('summary', {hasText: '한 칸에 다 들어갈 때'})
      await summary.waitFor()
      if (!await summary.evaluate(el => el.parentElement.open)) await summary.click()
    }
    stage = label + ' click'
    await button(label).click()
    stage = label + ' write'
    await page.waitForFunction(n => window.sheetWrites.length >= n, ++writes)
    if (!alternatives || label.includes('수식')) {
      stage = label + ' close'
      await dialog.waitFor({state: 'hidden'})
    }
    const entries = await page.evaluate(() => window.sheetWrites)
    assert.equal(entries.length, writes)
    return entries.at(-1)
  }

  for (const [label, values] of [['이름부터 5칸 복사', full], ['권수만 3칸 복사', counts]]) {
    assert.deepEqual(await copy(label), {
      method: 'write', count: 1, types: ['text/html', 'text/plain'],
      tables: 1, rows: [values], tsv: values.join('\t'),
      fonts: values.map(() => ['Malgun Gothic', '10pt']),
      fills: values.map((_, i) => values === full && i < 2
        ? ['rgb(255, 242, 204)', '#FFF2CC'] : ['', null]),
    })
  }
  console.log('PASS yellow worker and time only, 3 unfilled counts, Malgun Gothic 10pt, HTML before TSV')
  for (const [label, text] of [
    ['5칸 수식 복사', '={"테스트 & <b>""학생""</b>","260115_11시",1,0,0}'],
    ['3칸 수식 복사', '={1,0,0}'],
  ]) {
    assert.deepEqual(await copy(label, true), {method: 'writeText', text})
  }
  console.log('PASS plain-text array formulas')
  for (const [label, text] of [
    ['작업자 복사', worker], ['작업일시 복사', stamp],
    ['총 권수 복사', '1'], ['폐기도서 수 복사', '0'], ['북트럭도서 수 복사', '0'],
  ]) {
    assert.deepEqual(await copy(label, true), {method: 'writeText', text})
    await dialog.getByRole('status').filter({hasText: label + ' 완료'}).waitFor()
  }
  console.log('PASS individual values including zeros')

  stage = 'open registration'
  await dialog.getByRole('button', { name: '닫기', exact: true }).click()
  await button('메뉴 열기').click()
  await button('선반 등록').click()
  for (const value of ['w910001', 'e920002', 'W910001']) {
    await page.getByLabel('등록번호 직접 입력').fill(value)
    await button('추가').click()
  }
  assert.equal(await page.locator('.register-list li').count(), 2)
  await button('시트용 복사').click()
  const registrationLink = dialog.locator('a.sheet-link')
  const id = process.env.SHELFCHECK_DEMO_REGISTER_SHEET_ID?.trim()
  const gid = process.env.SHELFCHECK_DEMO_REGISTER_GID?.trim()
  if (id) {
    const url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit'
    assert.equal(await registrationLink.getAttribute('href'), url + (gid ? '?gid=' + gid + '#gid=' + gid : ''))
  } else assert.equal(await registrationLink.count(), 0)
  await dialog.getByLabel('작업자', {exact: true}).fill(worker)
  await dialog.getByLabel('작업 날짜', {exact: true}).fill('2026-01-15')
  const codes = ['W910001', 'E920002']
  for (const [label, values] of [
    ['날짜와 이름 포함 복사', ['1월 15일', worker, ...codes]],
    ['등록번호만 복사', codes],
  ]) {
    stage = label
    await button(label).click()
    await page.waitForFunction(n => window.sheetWrites.length >= n, ++writes)
    const entry = await page.evaluate(() => window.sheetWrites.at(-1))
    assert.equal(entry.tsv, values.join('\n'))
    assert.deepEqual(entry.rows, values.map(value => [value]))
    assert.deepEqual(entry.fills, values.map(() => ['', null]))
    assert.deepEqual(entry.fonts, values.map(() => ['Malgun Gothic', '10pt']))
  }
  console.log('PASS registration, duplicate prevention, sheet isolation and two vertical clipboard formats')
}

async function run() {
  const preview = localPreview()
  stage = 'Playwright WebKit startup'
  const {webkit, devices} = createRequire(import.meta.url)('playwright')
  const browser = await webkit.launch({headless: true})
  try {
    // This test targets the clipboard UI, isolated from service worker caches.
    const context = await browser.newContext({...devices['iPhone 13'], serviceWorkers: 'block'})
    let external = false
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== preview.origin) {
        external = true
        return route.abort()
      }
      // Never follow a preview-server redirect to a public host.
      try {
        const response = await route.fetch({maxRedirects: 0})
        if (response.status() >= 300 && response.status() < 400) return await route.abort()
        await route.fulfill({response})
      } catch {
        await route.abort().catch(() => {})
      }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    let pageError = false
    page.on('pageerror', () => { pageError = true })
    await page.addInitScript(mockClipboard)
    stage = 'local iPhone preview'
    assert((await page.goto(preview.href, {waitUntil: 'domcontentloaded'}))?.ok())
    assert(await page.evaluate(() => /iPhone/.test(navigator.userAgent)))
    stage = 'local catalog'
    await page.locator('.manual button[type="submit"]:enabled').waitFor({timeout: 60000})
    const sheetId = process.env.SHELFCHECK_DEMO_SHEET_ID?.trim()
    if (sheetId) {
      stage = 'sheet shortcut'
      const link = page.locator('.summary a.sheet-link')
      await link.waitFor()
      assert.equal(await link.getAttribute('href'),
        'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit?usp=sharing')
      assert.equal(await link.getAttribute('target'), '_blank')
      console.log('PASS local sheet shortcut without navigation')
    }
    await check(page)
    stage = 'page errors or external requests'
    assert(!pageError && !external)
  } finally {
    await browser.close()
  }
}

try {
  await run()
} catch (error) {
  // Only static labels and a bounded reason, never URLs, payloads or raw logs.
  const reason = error?.name === 'TimeoutError' ? 'timeout' :
    error?.code === 'ERR_ASSERTION' ? 'unexpected result' : 'unavailable'
  console.error('FAIL', stage, reason)
  process.exitCode = 1
}
