(() => {
  'use strict'

  const aliases = ['체험자', '체험자 A', '체험자 B']
  const headings = ['작업자', '작업일시', '총 권수', '폐기도서', '북트럭도서']
  const stampPattern = /^(\d\d)(\d\d)(\d\d)_([01]\d|2[0-3])시$/
  const copyIcon = '<svg aria-hidden="true"><use href="#ico-copy"/></svg>'

  // 모의 시트와 클립보드에는 정해진 별칭, 일시, 집계 숫자만 넣는다.
  function values(shelf) {
    const row = ShelfLogic.row(shelf.records)
    if (aliases.includes(shelf.worker)) row[0] = shelf.worker
    if (stampPattern.test(shelf.stamp)) row[1] = shelf.stamp
    return row
  }

  const fields = `
    <label class="field">작업자 이름<select name="worker" aria-label="가상 작업자"></select></label>
    <div class="row demo-heading">작업일시<output></output></div>
    <div class="demo-time">
      <input name="day" aria-label="작업 날짜" type="date" min="2000-01-01" max="2099-12-31" required>
      <select name="hour" aria-label="작업 시간"></select>
    </div>`

  function workFields(form, shelf) {
    const { worker, day, hour } = form.elements
    const [alias, stamp] = values(shelf)
    const [, year, month, date, time] = stamp.match(stampPattern)
    for (const name of aliases) worker.add(new Option(name, name))
    for (let h = 0; h < 24; h++) {
      const value = String(h).padStart(2, '0')
      hour.add(new Option(value + '시', value))
    }
    worker.value = alias
    day.value = '20' + [year, month, date].join('-')
    hour.value = time
    const output = form.querySelector('output')
    const update = () => {
      const stamp = day.validity.valid ? day.value.slice(2).replaceAll('-', '') + '_' + hour.value + '시' : ''
      if (output) output.value = stamp
      return stamp
    }
    update()
    form.addEventListener('input', update)
    return () => {
      shelf.worker = worker.value
      shelf.stamp = update()
    }
  }

  function work({ shelf, open, close, notify, refresh }) {
    const root = open('작업 정보 설정', `
      <form class="stack demo-work">
        <label class="field">작업자<select name="worker"></select></label>
        <p class="note">체험판에서는 가상 작업자 이름을 선택해 주세요.</p>
        <div class="demo-time">
          <label class="field">작업 날짜<input name="day" type="date" min="2000-01-01" max="2099-12-31" required></label>
          <label class="field">시간<select name="hour"></select></label>
        </div>
        <button class="primary" type="submit">저장</button>
      </form>`)
    const form = root.querySelector('form')
    const save = workFields(form, shelf)
    form.onsubmit = event => {
      event.preventDefault()
      save()
      refresh()
      close()
      notify('작업 정보를 저장했어요.')
    }
  }

  function preview({ shelf, open }) {
    const copied = shelf.pendingPaste
    const previous = shelf.sheetRow ?? Array(headings.length).fill('')
    const root = open('입력 시트', `
      <div class="stack">
        <div class="row demo-heading"><strong class="demo-shelf"></strong><span class="demo-badge">모의 시트</span></div>
        <table class="demo-grid" aria-label="현재 선반의 모의 입력 시트">
          <thead><tr></tr></thead>
          <tbody><tr></tr></tbody>
        </table>
        <p class="note"><span role="status"></span><br>실제 시트에는 기록되지 않아요.</p>
        <button class="primary" type="button"><svg aria-hidden="true"><use href="#ico-paste"/></svg>붙여넣기</button>
      </div>`)
    root.querySelector('.demo-shelf').textContent = shelf.name
    const [header, row] = root.querySelectorAll('tr')
    for (const [index, title] of headings.entries()) {
      const th = document.createElement('th')
      th.scope = 'col'
      th.textContent = title
      header.append(th)
      row.insertCell().textContent = previous[index]
    }
    const button = root.querySelector('.primary')
    const status = root.querySelector('[role=status]')
    if (!copied) {
      button.disabled = true
      status.textContent = shelf.sheetRow ? '이 선반에 마지막으로 붙여넣은 결과예요.'
        : shelf.records.length ? '선반 집계에서 ‘시트용 복사’를 먼저 눌러 주세요.'
        : '책을 스캔한 뒤 선반 집계에서 ‘시트용 복사’를 눌러 주세요.'
      return
    }
    const start = headings.length - copied.length
    status.textContent = '‘' + headings[start] + '’부터 ' + copied.length + '칸에 붙여넣을 수 있어요.'
    button.onclick = () => {
      shelf.sheetRow = [...previous.slice(0, start), ...copied]
      shelf.pendingPaste = null
      for (const [i, value] of shelf.sheetRow.entries()) row.cells[i].textContent = value
      button.disabled = true
      button.innerHTML = '<svg aria-hidden="true"><use href="#ico-tick"/></svg>붙여넣기 완료'
      status.textContent = '‘' + headings[start] + '’부터 ' + copied.length + '칸을 채웠어요.'
    }
  }

  function copy({ shelf, open, close, notify, refresh }) {
    const [, , total, discard, truck] = values(shelf)
    const lost = shelf.records.filter(book => book.kind === 'truck' && book.status === '소재불명').length
    const root = open('작업 시트에 붙여넣기', `
      <form class="stack demo-work demo-copy">
        <div class="paste-guide">
          <strong>‘작업자’ 이름 칸에 붙여넣으세요.</strong>
          <span><b class="demo-shelf"></b> 행에 다섯 칸이 한 번에 입력돼요.</span>
        </div>
        ${fields}
        <dl>
          <div><dt>총 권수</dt><dd>${total}권</dd></div>
          <div><dt>폐기도서 수</dt><dd>${discard}권</dd></div>
          <div><dt>북트럭도서 수</dt><dd>${truck}권</dd></div>
        </dl>
        <p class="note"><b>북트럭도서 ${truck}권</b> = 보존번호 없음 ${truck - lost}권 + 소재불명 ${lost}권</p>
        <textarea rows="2" readonly aria-label="직접 복사할 내용" hidden></textarea>
        <p class="note" role="status" hidden></p>
        <button class="primary" type="submit" data-copy="5">${copyIcon}이름부터 5칸 복사</button>
        <button class="secondary" type="submit" data-copy="3" formnovalidate>권수만 3칸 복사</button>
        <p class="note counts-guide">권수만 복사하면 ‘총 권수’ 칸에 붙여넣으세요.</p>
      </form>`)
    root.querySelector('.demo-shelf').textContent = shelf.name
    const form = root.querySelector('form')
    const save = workFields(form, shelf)
    const status = form.querySelector('[role=status]')
    const manual = form.querySelector('textarea')
    const buttons = form.querySelectorAll('[data-copy]')
    const resetFallback = () => { manual.hidden = status.hidden = true }
    form.oninput = resetFallback
    form.onsubmit = async event => {
      event.preventDefault()
      if (buttons[0].disabled) return
      const full = event.submitter?.dataset.copy !== '3'
      const target = full ? '‘작업자’ 이름 칸' : '‘총 권수’ 칸'
      if (form.checkValidity()) {
        save()
        refresh()
      } else if (full) return
      // 모의 시트는 이 선반에서 복사한 값만 사용하며 기기 클립보드를 읽지 않는다.
      const copied = values(shelf).slice(full ? 0 : 2)
      shelf.pendingPaste = copied
      const text = copied.join('\t')
      resetFallback()
      for (const button of buttons) button.disabled = true
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        if (!form.closest('dialog[open]')) return
        manual.value = text
        manual.hidden = status.hidden = false
        status.textContent = '모의 시트에는 바로 붙여넣을 수 있어요. 다른 앱에 넣으려면 위 내용을 직접 복사해 ' + target + '에 붙여넣으세요.'
        manual.focus()
        manual.select()
        status.scrollIntoView({ block: 'nearest' })
        return
      } finally {
        for (const button of buttons) button.disabled = false
      }
      if (!form.closest('dialog[open]')) return
      close()
      notify(copied.length + '칸 복사 완료 · ‘입력 시트 열기’를 눌러 주세요.')
    }
  }

  globalThis.DemoSheet = Object.freeze({ work, preview, copy, aliases: Object.freeze(aliases) })
})()
