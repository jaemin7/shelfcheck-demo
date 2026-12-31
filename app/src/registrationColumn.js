import { isAppleWeb, workError, writeClipboard } from './work.js'

export function displayDate(date) {
  const [, month, day] = date.split('-')
  return Number(month) + '월 ' + Number(day) + '일'
}

// Screen order is newest first. Never mutate it when exporting a column.
export function registrationColumn({ work, records }, full = true) {
  if (!records.length || (full && (workError(work) || !work.worker.trim()))) return null
  const cells = records.map(record => record.code).reverse()
  if (full) cells.unshift(displayDate(work.date), work.worker.trim())
  return cells.join('\n')
}

function columnTable(text) {
  const font = "font-family:'Malgun Gothic';font-size:10pt"
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
  const rows = escaped.split('\n').map(value =>
    `<tr><td style="${font}">${value}</td></tr>`).join('')
  return `<table style="${font}"><tbody>${rows}</tbody></table>`
}

export async function writeRegistrationColumn(text, host = window) {
  const clipboard = host.navigator?.clipboard
  if (clipboard?.write && host.ClipboardItem && isAppleWeb(host)) {
    // Keep the table first for iOS spreadsheet apps, even for a single code.
    try {
      return await clipboard.write([new host.ClipboardItem({
        'text/html': new Blob([columnTable(text)], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })])
    } catch { /* Try the same column as plain text if HTML is rejected. */ }
  }
  return writeClipboard(text, host)
}
