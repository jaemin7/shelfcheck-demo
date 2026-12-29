(() => {
  'use strict'

  const aliases = ['체험자', '체험자 A', '체험자 B']
  const headings = ['작업자', '작업일시', '총 권수', '폐기도서', '북트럭도서']
  const stampPattern = /^(\d\d)(\d\d)(\d\d)_([01]\d|2[0-3])시$/

  // 모의 시트와 클립보드에는 정해진 별칭, 일시, 집계 숫자만 넣는다.
  function values(shelf) {
    const row = ShelfLogic.row(shelf.records)
    if (aliases.includes(shelf.worker)) row[0] = shelf.worker
    if (stampPattern.test(shelf.stamp)) row[1] = shelf.stamp
    return row
  }

  function work({ shelf, open, close, notify, refresh }, afterSave = close) {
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
    form.onsubmit = event => {
      event.preventDefault()
      shelf.worker = worker.value
      shelf.stamp = day.value.slice(2).replaceAll('-', '') + '_' + hour.value + '시'
      refresh()
      afterSave()
      notify('작업 정보를 저장했어요.')
    }
  }

  function preview(context) {
    const { shelf, open } = context
    const root = open('입력 시트 미리보기', `
      <div class="stack">
        <strong class="demo-shelf"></strong>
        <table class="demo-grid" aria-label="현재 선반의 모의 입력 시트">
          <thead><tr></tr></thead>
          <tbody><tr></tr></tbody>
        </table>
        <p class="note">가상 선반의 집계 결과예요. 외부 시트로 전송하지 않아요.</p>
        <button class="primary">시트용 복사</button>
      </div>`)
    root.querySelector('.demo-shelf').textContent = shelf.name
    const [header, row] = root.querySelectorAll('tr')
    const cells = values(shelf)
    for (const [index, title] of headings.entries()) {
      const th = document.createElement('th')
      th.scope = 'col'
      th.textContent = title
      header.append(th)
      row.insertCell().textContent = cells[index]
    }
    const button = root.querySelector('.primary')
    button.disabled = !shelf.records.length
    button.onclick = () => copy(context)
  }

  function copy(context) {
    const { shelf, open } = context
    const cells = values(shelf)
    const root = open('작업 시트에 붙여넣기', `
      <div class="stack demo-copy">
        <button class="demo-row"><span></span>수정</button>
        <button class="primary" data-copy="5"><svg aria-hidden="true"><use href="#ico-copy"/></svg>이름부터 5칸 복사</button>
        <button class="secondary" data-copy="3">권수만 3칸 복사</button>
        <p class="note">권수만 복사하면 ‘총 권수’ 칸부터 붙여넣으세요.</p>
        <p class="note" role="status" hidden></p>
        <textarea rows="2" readonly aria-label="직접 복사할 내용" hidden></textarea>
        <button class="flat demo-preview">입력 시트 열기</button>
      </div>`)
    const panel = root.querySelector('.demo-copy')
    const status = panel.querySelector('[role=status]')
    const manual = panel.querySelector('textarea')
    panel.querySelector('.demo-row span').textContent = cells.slice(0, 2).join(' · ') + ' · 총 ' + cells[2] + '권'
    panel.querySelector('.demo-row').onclick = () => work(context, () => copy(context))
    panel.querySelector('.demo-preview').onclick = () => preview(context)
    for (const button of panel.querySelectorAll('[data-copy]')) {
      const count = Number(button.dataset.copy)
      const text = cells.slice(-count).join('\t')
      button.onclick = async () => {
        manual.hidden = status.hidden = true
        try {
          await navigator.clipboard.writeText(text)
          status.textContent = count + '칸 복사 완료'
        } catch {
          status.textContent = '아래 내용을 길게 눌러 복사하세요.'
          manual.value = text
          manual.hidden = false
          manual.focus()
          manual.select()
        }
        status.hidden = false
        status.scrollIntoView({ block: 'nearest' })
      }
    }
  }

  globalThis.DemoSheet = Object.freeze({ work, preview, copy })
})()
