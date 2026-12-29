export const validCode = code => /^[EWMN][0-9]{6}$/.test(code)
export const normalize = raw => raw.trim().toUpperCase()
export const kinds = { discard: '폐기도서', preserve: '보존번호 없는 도서', lost: '소재불명 도서', keep: '그대로 둘 도서', review: '확인 필요' }

// Use the saved status so upgrades don't need to look up old scans again.
export function applyLostStatus(book) {
  if (book.status !== '소재불명' || book.missing) return book
  return { ...book, kind: 'lost', reason: book.storage
    ? '소장상태가 소재불명이라 북트럭도서로 집계했어요.'
    : '보존번호도 없어요. 북트럭도서로 한 번만 세요.' }
}

// This is called only after verifying the full catalog. Invalid scans never mean "not found".
export function classify(books, code) {
  if (!books || !validCode(code)) throw new Error('등록번호 또는 도서 목록을 확인해 주세요.')
  const row = books[code]
  if (!row) return { code, kind: 'discard', reason: '엑셀 목록에 등록번호 없음', missing: true }
  const [title, author, storage, status, rowNumber] = row
  const book = { code, title, author, storage, status, rowNumber }
  if (status === '폐기') {
    return { ...book, kind: 'discard', reason: storage ? '소장상태가 폐기' : '소장상태가 폐기 · 보존번호도 없음' }
  }
  if (status === '소재불명') return applyLostStatus(book)
  if (!storage) return { ...book, kind: 'preserve', reason: '보존번호 없음 (E열)' }
  if (status === '블라인딩') return { ...book, kind: 'keep', reason: '블라인딩 · 보존번호 있음' }
  return { ...book, kind: 'review', reason: '소장상태가 ' + (status || '빈칸') + ' · 담당자 확인 필요' }
}

export function summarize(records) {
  const counts = { total: records.length, discard: 0, preserve: 0, lost: 0, keep: 0, review: 0, overlap: 0, missing: 0 }
  for (const item of records) {
    counts[item.kind]++
    if (item.status === '폐기' && !item.storage) counts.overlap++
    if (item.missing) counts.missing++
  }
  return { ...counts, truck: counts.preserve + counts.lost }
}

export function sheetText(records) {
  const { total, discard, truck } = summarize(records)
  return [total, discard, truck].join('\t')
}

export function shelfLabel(value) {
  const text = normalize(value)
  const match = /^S-?(\d{1,5})$|^(\d{1,5})$/.exec(text)
  return match ? 'S-' + (match[1] || match[2]).padStart(5, '0') : text
}

export function temporaryShelfName(shelves) {
  const names = new Set(shelves.map(s => s.name))
  let index = 1
  while (names.has('임시 선반 ' + index)) index++
  return '임시 선반 ' + index
}

export function removeShelf(data, id) {
  const shelves = data.shelves.filter(s => s.id !== id)
  if (shelves.length === data.shelves.length) return data
  if (!shelves.length) shelves.push({ id: 1, name: '', records: [] })
  return { ...data, shelves, activeId: id === data.activeId ? shelves[0].id : data.activeId }
}

export function addRecord(shelf, book, time) {
  if (shelf.records.some(r => r.code === book.code)) return shelf
  return { ...shelf, records: [{ ...book, time }, ...shelf.records] }
}

// Only the printed line can start or advance a candidate. An optional
// independent, matching machine-readable ID can corroborate it. Neither
// database membership nor a barcode alone can generate a printed reading.
export function trackBooks() {
  let shown = null, lastSeen = -Infinity, lastConfirmed = null, lastMatch = -Infinity
  let candidate = null, first = 0, hits = 0, gaps = 0
  function reset() {
    candidate = null
    hits = gaps = 0
  }
  return (codes, now, books, check = '', ambiguous = false) => {
    const distinct = [...new Set(codes.filter(c => typeof c === 'string' && validCode(c)))]
    const printed = distinct.length === 1 ? distinct[0] : null
    const other = typeof check === 'string' && validCode(check) ? check : null
    const mismatch = !!(printed && other && printed !== other)
    const conflict = ambiguous || distinct.length > 1 || mismatch
    const code = conflict ? null : printed
    if (!code) gaps++
    if (now - first > 1200 || conflict || (code && candidate !== code) || gaps > 1) reset()
    if (shown && (conflict || (code ? code !== shown : now - lastSeen >= 420))) {
      shown = null
      reset()
    }
    let fresh = null
    if (code) {
      lastSeen = now
      if (!candidate) { candidate = code; first = now }
      // Repeated misreads on a moving book can also be valid catalog IDs.
      // Require stronger evidence for one/two-digit changes on the same view.
      const near = lastConfirmed && code !== lastConfirmed && now - lastMatch < 650 &&
        [...code].filter((c,i) => c !== lastConfirmed[i]).length <= 2
      const known = !!books[code]
      const needed = code === other ? (known ? 1 : 2) : near ? 4 : known ? 2 : 3
      if (++hits >= needed && code !== shown) {
        // A fleeting wrong digit or reflection must not replay the sound,
        // reopen a dismissed card or flag the same stationary book as a duplicate.
        if (lastConfirmed !== code || now - lastMatch >= 650) fresh = code
        shown = code
      }
      if (shown === code) { lastConfirmed = code; lastMatch = now }
    }
    return { shown, fresh, conflict, mismatch, checking: !!code && !shown }
  }
}
