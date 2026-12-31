(() => {
  'use strict'

  // 데모 전용 등록번호와 가상 도서 목록을 매번 새로 만듭니다.
  function createCatalog() {
    return [
      { code: 'D120351', title: '구름이 머무는 숲', status: '소장', storage: 'DEMO-01' },
      { code: 'D240565', title: '여름의 궤도', status: '폐기', storage: '' },
      { code: 'D310842', title: '파도의 지도', status: '소재불명', storage: '' },
      { code: 'D458096', title: '꽃의 시간', status: '소장', storage: '' },
      { code: 'D562173', title: '달빛 산책', status: '폐기', storage: 'DEMO-05' },
    ]
  }

  function classify(book) {
    if (book.status === '폐기') return 'discard'
    if (book.status === '소재불명' || !book.storage) return 'truck'
    return 'keep'
  }

  const validCode = value => typeof value === 'string' && /^D[0-9]{6}$/.test(value)

  function scan(catalog, records, input, registering = false) {
    const { printed, barcode } = input ?? {}
    const unchanged = outcome => ({ outcome, records, book: null })

    // 모의 입력은 두 판독값이 정확히 일치해야 합니다. 숫자를 추측해 바꾸지 않습니다.
    if (!validCode(printed) || !validCode(barcode)) return unchanged('invalid')
    if (printed !== barcode) return unchanged('conflict')
    const entry = catalog.find(item => item.code === printed)
    if (!entry) return unchanged('unknown')

    const previous = records.find(item => item.code === printed)
    if (previous) return { outcome: 'duplicate', records, book: previous }

    const book = Object.freeze(registering ? { code: printed } : { ...entry, kind: classify(entry) })
    return { outcome: 'added', records: Object.freeze([...records, book]), book }
  }

  function summarize(records) {
    const counts = { total: records.length, discard: 0, truck: 0, keep: 0 }
    for (const book of records) counts[book.kind]++
    return counts
  }

  function row(records, full = true) {
    const { total, discard, truck } = summarize(records)
    const counts = [total, discard, truck].map(String)
    return full ? ['체험자', '260115_10시', ...counts] : counts
  }

  // 화면에서만 역순으로 보여 주고 시트에는 스캔 순서를 유지한다.
  function column(records, day, worker) {
    const codes = records.map(record => record.code)
    return worker ? [day, worker, ...codes] : codes
  }

  const api = Object.freeze({ createCatalog, scan, summarize, row, column })
  if (typeof module === 'object' && module.exports) module.exports = api
  else globalThis.ShelfLogic = api
})()
