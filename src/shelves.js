(() => {
  'use strict'

  // 선반별 시연 기록은 현재 탭에서만 유지합니다.
  const newShelf = name => ({ name, records: [], worker: '', stamp: '260115_10시' })
  let shelves, active

  function reset() {
    active = newShelf('임시 선반 1')
    shelves = [active]
  }

  function temporaryName() {
    let n = 1
    while (shelves.some(s => s.name === '임시 선반 ' + n)) n++
    return '임시 선반 ' + n
  }

  function finish(ui, shelf, message) {
    active = shelf
    ui.change()
    ui.close()
    ui.notify(message)
  }

  function edit(ui, shelf) {
    const temp = shelf?.name.startsWith('임시 선반 ') ? shelf.name : temporaryName()
    const root = ui.open(shelf ? '선반번호 설정' : '새 선반', `
      <form class="stack">
        <label class="field">가상 선반번호
          <input name="number" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="예) 12">
        </label>
        <p class="note"></p>
        <button class="primary" type="submit"></button>
      </form>`)
    const form = root.querySelector('form')
    const input = form.elements.namedItem('number')
    if (shelf?.name.startsWith('가상 선반 ')) input.value = shelf.name.split(' ').pop()
    root.querySelector('.note').textContent = '번호를 비워 두면 ‘' + temp + '’으로 저장해요.'
    root.querySelector('button').textContent = shelf ? '저장' : '선반 만들기'
    input.oninput = () => input.setCustomValidity('')
    form.onsubmit = event => {
      event.preventDefault()
      const value = input.value.trim()
      const name = value ? '가상 선반 ' + Number(value) : temp
      if (value && (!/^\d{1,4}$/.test(value) || Number(value) < 1)) {
        input.setCustomValidity('1부터 9999까지의 숫자를 입력해 주세요.')
      } else if (shelves.some(s => s !== shelf && s.name === name)) {
        input.setCustomValidity('이미 사용 중인 선반번호예요.')
      }
      if (!input.reportValidity()) return
      if (shelf) shelf.name = name
      else shelves.push(newShelf(name))
      finish(ui, shelf || shelves.at(-1), name + '에 집계해요.')
    }
  }

  function remove(ui, shelf) {
    const root = ui.open('선반 삭제', `
      <div class="stack">
        <p></p>
        <button class="secondary danger" type="button">선반 삭제</button>
        <button class="flat" type="button">취소</button>
      </div>`)
    root.querySelector('p').textContent = '선반 이름은 ‘' + shelf.name + '’입니다. 스캔 기록 ' + shelf.records.length + '권과 함께 삭제할까요?'
    root.querySelector('.flat').onclick = () => select(ui)
    root.querySelector('.danger').onclick = () => {
      shelves = shelves.filter(s => s !== shelf)
      if (!shelves.length) reset()
      finish(ui, active === shelf ? shelves[0] : active, '선반을 삭제했어요.')
    }
  }

  function select(ui) {
    const root = ui.open('작업 선반', `
      <div class="stack">
        <button class="flat" type="button">현재 선반번호 수정</button>
        <div class="stack" data-shelves></div>
        <button class="primary" type="button">+ 새 선반</button>
      </div>`)
    root.querySelector('.flat').onclick = () => edit(ui, active)
    root.querySelector('.primary').onclick = () => edit(ui)
    const list = root.querySelector('[data-shelves]')
    for (const shelf of shelves) {
      const row = document.createElement('div')
      row.className = 'row'
      row.innerHTML = '<button type="button" class="secondary"></button><button type="button" class="flat danger">삭제</button>'
      const [pick, drop] = row.children
      pick.textContent = (shelf === active ? '✓ ' : '') + shelf.name + ' · ' + shelf.records.length + '권'
      pick.setAttribute('aria-pressed', String(shelf === active))
      pick.onclick = () => shelf === active ? ui.close() : finish(ui, shelf, '작업 선반을 변경했어요.')
      drop.setAttribute('aria-label', shelf.name + ' 삭제')
      drop.onclick = () => remove(ui, shelf)
      list.append(row)
    }
  }

  reset()
  globalThis.DemoShelves = Object.freeze({ get current() { return active }, select, create: ui => edit(ui), reset })
})()
