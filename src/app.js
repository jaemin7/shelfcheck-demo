(() => {
  'use strict'
  const { createCatalog, scan, summarize, row } = globalThis.ShelfLogic
  const catalog = createCatalog()
  const covers = ['forest', 'orbit', 'wave', 'garden', 'moon']
  const labels = { keep: '그대로', discard: '폐기도서', truck: '북트럭도서' }
  function reason({ kind, status, storage }) {
    if (kind === 'keep') return '보존번호가 있어요. 원래 자리에 두세요.'
    if (kind === 'discard') return storage
      ? '보존번호가 있지만 소장상태가 폐기예요.'
      : '보존번호가 없어도 폐기 상태를 우선해요.'
    if (status === '소재불명') return storage
      ? '소재불명 도서라 북트럭으로 옮겨요.'
      : '소재불명과 보존번호 없음이 겹쳐 한 권만 세요.'
    return '보존번호가 없어 북트럭으로 옮겨요.'
  }
  const $ = selector => document.querySelector(selector)
  let records = []
  let full = true
  const view = $('#viewer')
  // 첫 책은 중복, 두 번째 책은 번호 불일치 후 재시도를 보여 준다.
  const steps = [[0, false], [0, false], [1, true],
    ...catalog.slice(1).map((_, i) => [i + 1, false])]
  let timer, advance, paused = false, automatic = false
  let inView = -1
  let conflict = false
  let revision = 0

  const books = catalog.map(({ code, title }, index) => {
    const button = document.createElement('button')
    const image = '<img src="art/' + covers[index] + '.svg" alt="">'
    button.className = 'book'
    button.setAttribute('aria-label', title + ' 스캔')
    button.innerHTML = image + '<span class="barcode">' + DemoLabel.thumbnail(code) + code + '</span>' +
      '<span class="checked"><svg><use href="#tick"/></svg></span>'
    button.addEventListener('click', () => single(index))
    if (index % 3 === 0) {
      const tier = document.createElement('div')
      tier.className = 'tier'
      $('#books').append(tier)
    }
    $('#books').lastElementChild.append(button)
    const item = document.createElement('li')
    item.innerHTML = image + '<div><b>' + title + '</b><small>' + code +
      '</small></div><span class="tag"></span>'
    const replay = document.createElement('button')
    replay.setAttribute('aria-label', title + ' 다시 보기')
    replay.append(...item.childNodes)
    replay.addEventListener('click', () => single(index))
    item.append(replay)
    $('#results').append(item)
    return { button, tag: item.querySelector('.tag'), code }
  })

  function setMessage(type, title, detail) {
    $('.feedback').dataset.outcome = type
    const icon = { added: 'tick', duplicate: 'info', conflict: 'warn', invalid: 'warn', reading: 'scan', idle: 'scan' }[type]
    $('.state-icon use').setAttribute('href', '#' + icon)
    $('#verdict').textContent = title
    $('#detail').textContent = detail
    conflict = type === 'conflict'
    $('#conflict span').textContent = conflict ? '다시 스캔' : '5·6 오인식 체험'
  }

  function renderSheet() {
    revision++
    const values = row(records)
    document.querySelectorAll('tbody td').forEach((cell, i) => {
      cell.textContent = values[i]
    })
    $('table').classList.toggle('only-counts', !full)
    $('#all').setAttribute('aria-pressed', String(full))
    $('#counts').setAttribute('aria-pressed', String(!full))
    $('#copy-row').disabled = !records.length || automatic || view.dataset.phase === 'reading'
    $('#fallback').hidden = true
    $('#copy-status').textContent = full
      ? '가상 데이터만 사용하며 외부 시트에 전송하지 않아요.'
      : '작업자와 일시를 뺀 권수 세 칸만 복사해요.'
  }

  function render() {
    const totals = summarize(records)
    for (const key of ['total', 'discard', 'truck']) $('#' + key).textContent = totals[key]
    $('#step').textContent = records.length + ' / ' + books.length + '권'
    for (const { button, tag, code } of books) {
      const entry = records.find(r => r.code === code)
      const held = conflict && code === catalog[1].code
      button.classList.toggle('counted', !!entry)
      tag.closest('li').classList.toggle('current', !view.hidden && catalog[inView]?.code === code)
      tag.dataset.kind = entry?.kind || (held ? 'hold' : 'pending')
      tag.textContent = entry ? labels[entry.kind] : held ? '집계 보류' : '스캔 전'
    }
    renderSheet()
  }

  // 판독 단계에서는 어느 책의 라벨을 그렸는지 전달받지 않는다.
  function measure() {
    let printed = '', barcode = ''
    try {
      const values = DemoLabel.read($('#label'))
      printed = values.printed
      barcode = values.barcode
    } catch {
      // 픽셀 읽기를 차단하는 브라우저에서는 확인되지 않은 책을 집계하지 않는다.
    }
    $('#print-value').textContent = printed || '미확인'
    $('#bar-value').textContent = barcode || '미확인'
    const result = scan(catalog, records, { printed, barcode })
    records = result.records
    view.dataset.phase = result.outcome
    $('#conflict').disabled = false
    if (result.outcome === 'conflict') {
      setMessage('conflict', '번호 불일치 · 집계 보류', '')
      const detail = $('#detail')
      for (const [prefix, value] of [['인쇄 ', printed], [' ≠ 바코드 ', barcode]]) {
        const mark = document.createElement('mark')
        mark.textContent = value.slice(-1)
        detail.append(prefix, value.slice(0, -1), mark)
      }
    } else if (result.outcome === 'duplicate') {
      setMessage('duplicate', '이미 집계한 책이에요', result.book.title + ' · 총 권수는 그대로예요.')
    } else if (result.outcome === 'added') {
      const kind = result.book.kind
      setMessage('added', result.book.title + ' · ' + labels[kind], reason(result.book))
    } else {
      setMessage('invalid', '판독 보류', '두 번호를 확인할 수 없어 집계하지 않았어요.')
    }
    render()
  }

  function controls() {
    $('#auto span').textContent = automatic ? (paused ? '계속 보기' : '일시 정지') : '카메라 시연'
    $('#auto use').setAttribute('href', automatic ? (paused ? '#play' : '#pause') : '#camera')
    view.classList.toggle('paused', paused)
  }

  function later(fn, delay) {
    clearTimeout(timer)
    advance = fn
    timer = setTimeout(fn, delay)
  }

  function stop() {
    clearTimeout(timer)
    paused = automatic = false
    advance = null
    $('#conflict').disabled = false
    controls()
  }

  function back() {
    stop()
    if (view.dataset.phase === 'reading') {
      setMessage('idle', '스캔 대기 중', '같은 책을 다시 비춰도 한 권만 세요.')
    }
    view.hidden = true
    view.dataset.phase = 'idle'
    $('#books').removeAttribute('inert')
    render()
  }

  function reset() {
    records = []
    full = true
    setMessage('idle', '스캔 대기 중', '같은 책을 다시 비춰도 한 권만 세요.')
    back()
  }

  function showLabel(index, mismatch, step) {
    const { code, title } = catalog[index]
    inView = index
    $('#books').setAttribute('inert', '')
    view.hidden = false
    view.dataset.phase = 'enter'
    $('#cover').src = 'art/' + covers[index] + '.svg'
    $('#sequence').textContent = automatic ? (step + 1) + ' / ' + steps.length : '한 권 보기'
    $('#print-value').textContent = $('#bar-value').textContent = '···'
    DemoLabel.paint($('#label'), code, mismatch ? 'D240566' : code)
    // 새 책이 들어올 때만 애니메이션을 다시 시작한다.
    void view.offsetWidth
    view.dataset.phase = 'reading'
    $('#conflict').disabled = true
    setMessage('reading', title, '등록번호와 바코드를 읽고 있어요.')
    render()
    later(() => {
      measure()
      if (!automatic) {
        if (!conflict) later(back, 2200)
      } else if (step + 1 < steps.length) {
        later(() => showLabel(...steps[step + 1], step + 1), conflict ? 2250 : 1600)
      } else {
        stop()
        $('#sequence').textContent = '시연 완료'
        render()
      }
    }, 890)
  }

  function single(index, mismatch = false) {
    stop()
    showLabel(index, mismatch, 0)
  }

  function play() {
    reset()
    automatic = true
    controls()
    showLabel(...steps[0], 0)
  }

  function togglePause() {
    if (!automatic) return play()
    paused = !paused
    if (paused) clearTimeout(timer)
    else later(advance, 620)
    controls()
  }

  async function copy() {
    const current = revision
    const cells = row(records, full)
    const text = cells.join('\t')
    try {
      await navigator.clipboard.writeText(text)
      if (revision !== current) return
      $('#fallback').hidden = true
      $('#copy-status').textContent = cells.length + '칸을 복사했어요. 스프레드시트에 붙여넣어 보세요.'
    } catch {
      if (revision !== current) return
      $('#copy-status').textContent = '브라우저에서 자동 복사를 허용하지 않았어요.'
      $('#fallback').hidden = false
      $('#output').value = text
      $('#output').focus()
      $('#output').select()
    }
  }

  $('#about').onclick = () => {
    if (automatic && !paused) togglePause()
    $('dialog').showModal()
  }
  $('#close').onclick = () => $('dialog').close()
  $('#demo-start').onclick = () => { $('dialog').close(); play() }
  $('#conflict').onclick = () => single(1, !conflict)
  $('#auto').onclick = togglePause
  $('#back').onclick = back
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && automatic && !paused) togglePause()
  })
  $('#clear').onclick = reset
  $('#all').onclick = () => { full = true; renderSheet() }
  $('#counts').onclick = () => { full = false; renderSheet() }
  $('#copy-row').onclick = copy
  render()
})()
