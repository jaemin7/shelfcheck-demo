import { sheetText } from './domain.js'

const pad = n => String(n).padStart(2, '0')

// Store calendar fields in local time so a trip or time-zone change never
// shifts the date and hour that the student already entered on a shelf.
export function newWork(worker = '', timestamp = Date.now()) {
  const date = new Date(timestamp)
  return {
    worker,
    date: [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-'),
    hour: pad(date.getHours()),
  }
}

export function workFor(shelf, lastWorker = '', now = Date.now()) {
  if (shelf.work) return shelf.work
  if (!shelf.records.length) return newWork(lastWorker, now)
  // A legacy shelf has no worker attribution. Never put today's worker on it.
  let first = Infinity
  for (const { time } of shelf.records) {
    if (Number.isFinite(time) && time < first) first = time
  }
  return newWork('', Number.isFinite(first) ? first : now)
}

export function workTime({ date, hour }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3])$/.test(hour)) return ''
  const parsed = new Date(date + 'T00:00:00Z')
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return ''
  return date.slice(2).replaceAll('-', '') + '_' + hour + '시'
}

export function workError(work) {
  const name = work.worker
  if (name.length > 40) return '작업자 이름은 40자 이내로 입력해 주세요.'
  // A TSV cell must not inject another column, row or spreadsheet formula.
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name) || /^["'=+@-]/.test(name.normalize('NFKC').trim())) {
    return '작업자 이름에서 특수 기호나 줄바꿈을 지워 주세요.'
  }
  if (!workTime(work)) return '작업 날짜와 시간을 확인해 주세요.'
  return ''
}

export function workRow(work, records) {
  if (workError(work) || !work.worker.trim()) return null
  return [work.worker.trim(), workTime(work), sheetText(records)].join('\t')
}

// Google Sheets in the Korean locale can expand a single array constant.
// Only the two quoted strings are variable text. Keep all counts numeric.
export function sheetFormula(work, records, full) {
  const row = full ? workRow(work, records) : sheetText(records)
  if (!row) return null
  const entries = row.split('\t').map((cell, i) =>
    full && i < 2 ? '"' + cell.replaceAll('"', '""') + '"' : cell)
  return '={' + entries.join(',') + '}'
}

export function isAppleWeb(host = window) {
  const {userAgent = '', platform, maxTouchPoints} = host.navigator
  return /^https?:$/.test(host.location.protocol) &&
    (/iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1))
}

function tableRow(text) {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  // Sheets can import cells without their parent table's inherited style.
  const font = "font-family:'Malgun Gothic';font-size:10pt"
  const values = escaped.split('\t')
  // Only the full row starts with the sheet's yellow worker and time cells.
  // Include bgcolor as well for spreadsheet importers that discard inline CSS.
  const cells = values.map((value, index) => {
    const attributes = values.length === 5 && index < 2
      ? `bgcolor="#FFF2CC" style="${font};background-color:#FFF2CC"`
      : `style="${font}"`
    return `<td ${attributes}>${value}</td>`
  }).join('')
  return `<table style="${font}"><tbody><tr>${cells}</tr></tbody></table>`
}

export function saveWork(data, draft) {
  const worker = draft.worker.trim()
  return {
    ...data,
    lastWorker: worker,
    shelves: data.shelves.map(s => s.id === data.activeId ? { ...s, work: { ...draft, worker } } : s),
  }
}

export async function writeClipboard(text, host = window) {
  const bridge = host.webkit?.messageHandlers?.shelfScanner
  if (host.location.protocol === 'shelfcheck:' && bridge) {
    return bridge.postMessage({ action: 'copy', value: text })
  }
  const clipboard = host.navigator.clipboard
  if (text.includes('\t') && isAppleWeb(host) && host.ClipboardItem && clipboard?.write) {
    // iOS orders the representations by fidelity. Write a single item with
    // the table first so a spreadsheet can preserve the cell boundaries.
    try {
      return await clipboard.write([new host.ClipboardItem({
        'text/html': new Blob([tableRow(text)], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })])
    } catch { /* Safari versions that reject HTML may still accept text. */ }
  }
  return clipboard.writeText(text)
}
