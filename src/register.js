(() => {
  'use strict'

  const today = () => {
    const now = new Date()
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  }
  const displayDate = date => {
    const [, month, day] = date.split('-')
    return Number(month) + '월 ' + Number(day) + '일'
  }
  const empty = (worker = '', task = 1) => ({ records: [], date: '', worker, task })
  let data = empty()

  function detail(ui, code) {
    const root = ui.open('등록 내역', `
      <div class="stack">
        <div class="row">등록번호<b>${code}</b></div>
        <button class="secondary danger">등록 취소</button>
        <button class="flat">닫기</button>
      </div>`)
    root.querySelector('.flat').onclick = ui.close
    root.querySelector('.danger').onclick = () => {
      data.records = data.records.filter(row => row.code !== code)
      data.pending = null
      ui.close()
      ui.change()
      ui.notify(code + ' 등록을 취소했어요.')
    }
  }

  function refresh(ui) {
    const count = data.records.length
    document.querySelector('#register-count').textContent = count + '권'
    document.querySelector('#register-date').textContent = displayDate(data.date || today())
    document.querySelector('#register-worker').textContent = data.worker || '이름 입력'
    for (const id of ['#copy-column', '#next-task']) document.querySelector(id).disabled = !count
    document.querySelector('#clear').hidden = !count
    const results = document.querySelector('#results')
    results.innerHTML = count ? '' : '<p class="empty">스캔하거나 직접 입력한 등록번호가 여기에 표시돼요.</p>'
    for (let i = count - 1; i >= 0; i--) {
      const { code } = data.records[i]
      const button = document.createElement('button')
      button.className = 'record registered'
      button.setAttribute('aria-label', code + ' 등록 내역')
      button.innerHTML = '<span>' + (i + 1) + '</span><b>' + code + '</b><svg aria-hidden="true"><use href="#ico-next"/></svg>'
      button.onclick = () => detail(ui, code)
      results.append(button)
    }
  }

  function clear(ui, next) {
    const root = ui.open(next ? '다음 작업 시작' : '등록 목록 전체 삭제', `
      <div class="stack">
        <p>${next ? '시트에 붙여넣기를 마쳤나요? 현재 목록을 지우고 오늘 날짜로 새 작업을 시작해요.' : '현재 목록에서 등록번호를 모두 지울까요?'}</p>
        <p><b>${data.records.length}권</b>의 기록을 삭제하면 되돌릴 수 없어요.</p>
        <button class="secondary danger">${next ? '다음 작업 시작' : '전체 삭제'}</button>
        <button class="flat">취소</button>
      </div>`)
    root.querySelector('.flat').onclick = ui.close
    root.querySelector('.danger').onclick = () => {
      if (next) data = empty(data.worker, data.task + 1)
      else Object.assign(data, { records: [], pending: null })
      ui.close()
      ui.change()
      window.scrollTo(0, 0)
    }
  }

  // 붙여넣기는 이 작업에서 복사한 값만 사용한다. 기기 클립보드를 읽지 않는다.
  function preview(ui) {
    const { pending, task } = data
    const root = ui.open('등록 시트', `
      <div class="stack">
        <div class="row demo-heading">가상 선반 ${task}<span class="demo-badge">모의 시트</span></div>
        <table class="demo-grid register-grid" aria-label="모의 등록 시트">
          <thead><tr><th>행</th><th>항목</th><th>가상 선반 ${task}</th></tr></thead>
          <tbody></tbody>
        </table>
        <p class="note" role="status"></p>
        <button class="primary"><svg aria-hidden="true"><use href="#ico-paste"/></svg>붙여넣기</button>
      </div>`)
    const body = root.querySelector('tbody')
    const prompt = root.querySelector('[role=status]')
    const button = root.querySelector('button')
    const cells = []
    const size = pending ? pending.offset + pending.values.length : Math.max(2 + data.records.length, data.pasted?.length || 0)
    for (let i = 0; i < size; i++) {
      const row = body.insertRow()
      row.insertCell().textContent = i + 2
      row.insertCell().textContent = ['날짜', '작업자'][i] || '등록번호'
      const cell = row.insertCell()
      cell.textContent = data.pasted?.[i] || ''
      cells.push(cell)
    }
    if (!pending) {
      prompt.textContent = data.pasted ? '이 작업에서 마지막으로 붙여넣은 결과예요.' : '‘시트용 복사’에서 먼저 복사해 주세요.'
      button.disabled = true
      return
    }
    const { offset, values } = pending
    cells[offset].className = 'selected'
    prompt.textContent = (offset + 2) + '행부터 ' + values.length + '칸을 세로로 채워요.'
    button.onclick = () => {
      cells[offset].className = ''
      data.pasted = cells.map(cell => cell.textContent)
      values.forEach((value, i) => { cells[offset + i].textContent = data.pasted[offset + i] = value })
      data.pending = null
      button.disabled = true
      button.textContent = '붙여넣기 완료'
      prompt.textContent = '등록번호 ' + data.records.length + '개를 스캔 순서대로 붙여넣었어요.'
    }
  }

  function work(ui, copying) {
    const root = ui.open(copying ? '시트용 복사' : '작업 정보 설정', `
      <form class="stack demo-work demo-copy">
        ${copying ? `<div class="paste-guide">
          <strong>첫 번째 빈 선반의 2행 셀을 한 번만 눌러 선택한 뒤 붙여넣으세요.</strong>
          <span>날짜와 이름 아래에 등록번호 ${data.records.length}개가 스캔 순서대로 들어가요.</span>
          <span>커서가 깜빡일 때 붙여넣으면 한 셀에 다 들어가요.</span>
        </div>` : ''}
        <label for="day">작업 날짜</label>
        <div class="demo-time">
          <input type="date" id="day" name="day" min="2000-01-01" max="2099-12-31" required>
          <button type="button" class="secondary today">오늘</button>
        </div>
        <label class="field">작업자<select name="worker"><option value="">가상 작업자 선택</option></select></label>
        ${copying ? `<button class="primary" type="submit">날짜와 이름 포함 복사</button>
          <button class="secondary" type="submit" formnovalidate>등록번호만 복사</button>
          <p class="note">번호만 복사했다면 4행 셀을 한 번만 눌러 붙여넣으세요.</p>
          <p class="note" role="status" hidden></p>
          <textarea rows="4" readonly aria-label="직접 복사할 내용" hidden></textarea>
          <button class="flat" type="button"><svg aria-hidden="true"><use href="#ico-sheet"/></svg>등록 시트 열기</button>`
          : '<button class="primary" type="submit">저장</button>'}
      </form>`)
    const form = root.querySelector('form')
    const { day, worker } = form.elements
    for (const alias of DemoSheet.aliases) worker.add(new Option(alias, alias))
    worker.value = data.worker
    day.value = data.date || today()
    const primary = form.querySelector('.primary')
    const status = form.querySelector('[role=status]')
    const fallback = form.querySelector('textarea')
    const update = () => {
      primary.disabled = !day.validity.valid || (copying && !worker.value)
      if (copying) status.hidden = fallback.hidden = true
    }
    form.oninput = update
    form.querySelector('.today').onclick = () => { day.value = today(); update() }
    if (copying) form.querySelector('.flat').onclick = () => preview(ui)
    update()
    form.onsubmit = async event => {
      event.preventDefault()
      const full = event.submitter === primary
      if (full && primary.disabled) return
      if (day.validity.valid) {
        data.date = day.value === today() ? '' : day.value
        data.worker = worker.value
        refresh(ui)
      }
      if (!copying) return ui.close()
      const values = ShelfLogic.column(data.records, displayDate(day.value), full ? worker.value : '')
      data.pending = { offset: full ? 0 : 2, values }
      const text = values.join('\n')
      update()
      for (const field of form.elements) field.disabled = true
      try {
        await navigator.clipboard.writeText(text)
        status.textContent = data.records.length + '권 복사 완료 · 등록 시트에서 붙여넣으세요.'
      } catch {
        fallback.value = text
        fallback.hidden = false
        status.textContent = '모의 시트에는 바로 붙여넣을 수 있어요. 다른 앱에서는 아래 내용을 직접 복사해 주세요.'
      } finally {
        status.hidden = false
        for (const field of form.elements) field.disabled = false
        primary.disabled = !day.validity.valid || !worker.value
        if (form.closest('dialog[open]')) form.querySelector('.flat').scrollIntoView({ block: 'nearest' })
      }
    }
  }

  globalThis.DemoRegister = Object.freeze({
    get current() { return data }, reset() { data = empty() }, work, clear, refresh,
  })
})()
