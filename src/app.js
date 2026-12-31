(() => {
  'use strict'
  const $ = selector => document.querySelector(selector)
  const icon = name => '<svg aria-hidden="true"><use href="#ico-' + name + '"/></svg>'
  const catalog = ShelfLogic.createCatalog()
  let registering = false
  const current = () => registering ? DemoRegister.current : DemoShelves.current
  const covers = ['forest', 'orbit', 'wave', 'garden', 'moon'].map(name => 'art/' + name + '.svg')
  const labels = { discard:'폐기도서', keep:'그대로 둘 도서', lost:'소재불명 도서', preserve:'보존번호 없는 도서' }
  const symbols = { discard:'trash', keep:'tick', lost:'lost', preserve:'archive' }
  const reasons = {
    keep: '보존번호가 있어요. 원래 자리에 두세요.',
    discard: '소장상태가 폐기예요.',
    lost: '소재불명 도서라 북트럭도서로 집계했어요.',
    preserve: '보존번호가 없어 북트럭도서로 집계했어요.',
  }
  const decision = book => book.kind !== 'truck' ? book.kind : book.status === '소재불명' ? 'lost' : 'preserve'
  const scanner = $('.scanner'), view = $('#viewer'), dialog = $('dialog')
  const verdict = $('.verdict'), query = $('#query')
  let timer, toastTimer, sound, playing, next, hold, position
  const steps = [[0,false],[0,false],[1,true], ...catalog.slice(1).map((_,i)=>[i+1,false])]

  function notify(message) {
    clearTimeout(toastTimer)
    const toast = $('#toast')
    toast.textContent = message
    toast.hidden = false
    toastTimer = setTimeout(() => { toast.hidden = true }, 2100)
  }

  function open(title, html) {
    dialog.classList.remove('drawer')
    $('#menu').setAttribute('aria-expanded', 'false')
    $('#dialog-title').textContent = title
    const content = $('#dialog-content')
    content.innerHTML = html
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    pauseIfNeeded()
    return content
  }
  const close = () => dialog.close()
  $('#close').onclick = close
  dialog.onclick = e => {
    const rect = dialog.getBoundingClientRect()
    if (e.target === dialog && (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)) close()
  }
  for (const [id, name] of [['work','work'],['copy-row','copy'],['preview','preview']]) {
    $('#' + id).onclick = () => DemoSheet[name]({shelf:current(),open,close,notify,refresh})
  }
  const ui = {open,close,notify,change:resetView}
  $('#shelves').onclick = () => DemoShelves.select(ui)
  $('#add-shelf').onclick = () => DemoShelves.create(ui)
  $('#register-work').onclick = () => DemoRegister.work(ui, false)
  $('#copy-column').onclick = () => DemoRegister.work(ui, true)
  $('#next-task').onclick = () => DemoRegister.clear(ui, true)
  dialog.onclose = () => $('#menu').setAttribute('aria-expanded', 'false')
  $('#menu').onclick = () => {
    const root = open('메뉴', '<nav aria-label="작업 메뉴">' +
      '<button>' + icon('scan') + '도서 스캔</button>' +
      '<button>' + icon('archive') + '선반 등록</button>' +
      '<button id="about">' + icon('info') + '사용 안내' + icon('next') + '</button></nav>')
    dialog.classList.add('drawer')
    $('#menu').setAttribute('aria-expanded', 'true')
    const [scan, register] = root.querySelectorAll('button')
    const active = registering ? register : scan
    active.setAttribute('aria-current', 'page')
    active.insertAdjacentHTML('beforeend', icon('tick'))
    scan.onclick = () => choose(false)
    register.onclick = () => choose(true)
    $('#about').onclick = help
  }
  function choose(mode) {
    close()
    if (mode === registering) return
    registering = mode
    $('h1').textContent = mode ? '선반 등록' : '도서 스캔'
    $('#scan-actions').hidden = $('#scan-tally').hidden = $('#history').hidden = mode
    $('#register-tally').hidden = $('#next-task').hidden = !mode
    $('#idle p').textContent = mode ? '가상 도서 5권의 등록번호를 차례로 읽어요' : '가상 도서 5권을 차례로 비추고 자동으로 분류해요'
    $('#manual button').innerHTML = mode ? icon('plus') + '추가' : icon('search') + '조회'
    $('.recent h2').innerHTML = icon('history') + (mode ? '등록 목록' : '최근 스캔')
    resetView()
    window.scrollTo(0, 0)
  }
  function help() {
    const root = open('사용 안내', '<div class="stack">' +
      '<p><b>안드 v2.5 체험판</b>에서 서가 한 칸을 정리해 보세요. 실제 카메라와 도서관 자료를 사용하지 않아요.</p>' +
      '<p><b>카메라 켜기</b>를 누르면 가상 도서 다섯 권이 지나가요. 첫 책의 중복 스캔과 두 번째 책의 5·6 오인식을 확인해 보세요.</p>' +
      '<p>표지나 등록번호로 한 권씩 조회할 수도 있어요. 같은 선반에서 같은 책은 한 번만 세요.</p>' +
      '<p><b>시트용 복사</b>로 5칸이나 3칸을 복사한 뒤 <b>입력 시트 열기</b>에서 <b>붙여넣기</b>를 눌러 보세요.</p>' +
      '<p><b>선반 등록</b>에서는 등록번호만 모아요. 시트용 복사에서 가상 작업자를 선택해 복사하고 <b>등록 시트 열기 → 붙여넣기</b>를 누르세요. 작업을 마치면 <b>다음 작업</b>으로 넘어가세요.</p>' +
      '<p class="note">새로고침하면 선반과 기록이 초기화돼요.</p><button class="primary">카메라 켜기</button></div>')
    root.querySelector('button').onclick = () => { close(); start() }
  }
  $('#truck-info').onclick = () => open('북트럭도서 안내',
    '<div class="stack"><p>보존번호가 없거나 소재불명으로 표시된 책은 따로 옮겨요.</p>' +
    '<p>두 조건에 모두 해당하면 소재불명으로 한 번만 세요. 폐기도서는 보존번호가 없어도 폐기도서로만 집계해요.</p></div>')

  function recordsIn(root) {
    const records = current().records
    if (!records.length) {
      root.innerHTML = '<p class="empty">' + icon('scan') + '아직 스캔한 도서가 없어요</p>'
      return
    }
    root.replaceChildren()
    for (const book of [...records].reverse()) {
      const button = document.createElement('button')
      button.className = 'record ' + book.kind
      button.innerHTML = '<strong>' + labels[decision(book)] + '</strong>' + book.code +
        '<span>' + book.title + '</span><time>' + book.time + '</time>' + icon('next')
      button.onclick = () => detail(book)
      root.append(button)
    }
  }

  function refresh() {
    const shelf = current()
    document.querySelectorAll('.book').forEach((el,i) =>
      el.classList.toggle('counted',shelf.records.some(item => item.code === catalog[i].code)))
    if (registering) return DemoRegister.refresh(ui)
    const counts = ShelfLogic.summarize(shelf.records)
    for (const key of ['total','discard','truck']) $('#' + key).textContent = counts[key]
    const lost = shelf.records.filter(book => decision(book) === 'lost').length
    $('#preserve').textContent = (counts.truck - lost) + '권'
    $('#lost-count').textContent = lost + '권'
    $('#worker').textContent = shelf.worker || '이름 입력'
    $('#stamp').textContent = shelf.stamp
    $('#shelves span').textContent = shelf.name
    $('#copy-row').disabled = $('#clear').hidden = !counts.total
    recordsIn($('#results'))
  }

  function resetView() {
    $('#register-status').hidden = true
    stop()
    verdict.hidden = true
    query.value = ''
    $('#manual p').hidden = true
    refresh()
  }

  function confirmClear(all) {
    const root = open(all ? '체험판 초기화' : '스캔 기록 전체 삭제',
      '<div class="stack"><p>' + (all ? '모든 가상 선반과 기록을 지우고 처음으로 돌아갈까요?' :
      '현재 선반의 스캔 기록 ' + current().records.length + '권을 지울까요?') +
      '</p><button class="secondary danger">' + (all ? '초기화' : '전체 삭제') + '</button><button class="flat">취소</button></div>')
    root.querySelector('.flat').onclick = close
    root.querySelector('.danger').onclick = () => {
      if (all) { DemoShelves.reset(); DemoRegister.reset(); choose(false) }
      else Object.assign(current(), {records:[], pendingPaste:null, sheetRow:null})
      close()
      resetView()
      notify(all ? '체험판을 초기화했어요.' : '선반 집계를 비웠어요.')
      if (all) window.scrollTo(0,0)
    }
  }
  $('#clear').onclick = () => registering ? DemoRegister.clear(ui, false) : confirmClear(false)
  $('#reset').onclick = () => confirmClear(true)
  $('#history').onclick = () => recordsIn(open(current().name + ' · 스캔 기록', ''))

  function undo(book) {
    current().records = current().records.filter(row => row.code !== book.code)
    close()
    stop()
    verdict.hidden = true
    refresh()
    notify(book.code + ' 집계를 취소했어요.')
  }
  function facts(book) {
    return '<span>보존번호 <b>' + (book.storage || '없음') + '</b>　소장상태 <b>' + book.status + '</b></span>'
  }
  function detail(book) {
    const root = open('도서 상세', '<div class="stack"><h3>' + book.title + '</h3><b>' +
      labels[decision(book)] + ' · ' + book.code + '</b><p>' + reasons[decision(book)] +
      '</p><div class="facts row">' + facts(book) + '</div><button class="secondary">' + icon('undo') + '집계 취소</button></div>')
    root.querySelector('button').onclick = () => undo(book)
  }
  function display(book, duplicate) {
    const kind = decision(book)
    verdict.hidden = false
    verdict.className = 'panel verdict ' + book.kind
    verdict.innerHTML = '<button id="dismiss" aria-label="판정 결과 닫기">' + icon('x') + '</button>' +
      '<div class="line"><span class="icon">' + icon(symbols[kind]) + '</span><div><h2>' + labels[kind] + '</h2>' +
      '<div class="code">' + book.code + (duplicate ? '<small>이미 집계됨</small>' : '') + '</div></div></div>' +
      '<p>' + reasons[kind] + '</p><button class="book-title">' + book.title + icon('next') + '</button>' +
      '<div class="facts row">' + facts(book) + '<button id="undo">' + icon('undo') + '집계 취소</button></div>'
    $('#dismiss').onclick = () => { verdict.hidden = true; if (!view.hidden) live('판정 결과를 닫았어요.') }
    $('#undo').onclick = () => undo(book)
    $('.book-title').onclick = () => detail(book)
  }

  function live(html, kind = '') {
    $('#live').className = kind
    $('#live').innerHTML = html
  }

  // 카메라 시연에서는 캔버스에서 복원한 두 값만 판정에 사용한다.
  function collect(input) {
    const shelf = current()
    const result = ShelfLogic.scan(catalog,shelf.records,input,registering)
    const { outcome, book } = result
    view.dataset.phase = outcome
    if (!book) {
      verdict.hidden = true
      live(outcome === 'conflict' ? (registering ? '등록 보류' : '집계 보류') + ' · 인쇄 ' + input.printed + ' ≠ 바코드 ' + input.barcode : '등록번호를 확인할 수 없어요', 'hold')
      return
    }
    const duplicate = outcome === 'duplicate'
    if (!duplicate) {
      const time = new Date().toTimeString().slice(0,8)
      shelf.records = [...shelf.records, {...book, time}]
      beep()
    }
    if (registering) {
      if (!duplicate) shelf.pending = null
      const message = book.code + ' · ' + (duplicate ? '이미 등록됨' : '등록됨')
      live(message, 'keep')
      $('#register-status').textContent = message
      $('#register-status').hidden = false
      refresh()
      return
    }
    live(labels[decision(book)] + '<b>' + book.code + '</b>' + (duplicate ? '<small>이미 집계됨</small>' : ''),book.kind)
    display(book, duplicate)
    refresh()
  }

  $('#manual').onsubmit = event => {
    event.preventDefault()
    const code = query.value.trim().toUpperCase()
    const warning = $('#manual p')
    if (!catalog.some(item => item.code === code)) {
      warning.hidden = false
      warning.textContent = /^D[0-9]+$/.test(code) && code.length !== 7
        ? '등록번호는 영문 한 글자와 숫자 6자리예요. 자릿수를 확인해 주세요.' : '아래 가상 서가의 등록번호를 입력해 주세요.'
      query.focus()
      return
    }
    stop()
    warning.hidden = true
    query.value = ''
    query.blur()
    collect({printed:code,barcode:code})
    const target = registering ? $('#register-status') : verdict
    target.scrollIntoView({block:'nearest'})
  }
  query.oninput = () => { $('#manual p').hidden = true }
  query.onfocus = pauseIfNeeded

  function beep() {
    if (!sound) return
    const oscillator = sound.createOscillator(), volume = sound.createGain()
    oscillator.frequency.value = 920
    oscillator.connect(volume).connect(sound.destination)
    volume.gain.setValueAtTime(.045, sound.currentTime)
    volume.gain.exponentialRampToValueAtTime(.001, sound.currentTime + .09)
    oscillator.start()
    oscillator.stop(sound.currentTime + .1)
  }
  $('#sound').onclick = async () => {
    try {
      if (sound) { sound.close(); sound = null }
      else {
        sound = new (window.AudioContext || window.webkitAudioContext)()
        await sound.resume()
      }
    } catch { sound = null; notify('이 브라우저에서 인식음을 켤 수 없어요.') }
    $('#sound').innerHTML = icon(sound ? 'sound' : 'mute')
    $('#sound').setAttribute('aria-label', sound ? '인식음 끄기' : '인식음 켜기')
    beep()
  }
  $('#zoom').onclick = () => {
    const zoom = String(({1:1.5,1.5:2,2:1})[view.dataset.zoom] || 1)
    view.dataset.zoom = zoom
    $('#zoom').textContent = zoom + '×'
  }
  $('#lamp').onclick = () => {
    const on = view.classList.toggle('lit')
    $('#lamp').setAttribute('aria-pressed', on)
    $('#lamp').setAttribute('aria-label', on ? '조명 끄기' : '조명 켜기')
  }

  function showControls(active) {
    scanner.classList.toggle('active',active)
    $('#idle').hidden = active
    view.hidden = !active
    for (const id of ['#zoom','#lamp','#stop']) $(id).hidden = !active
    $('#camera-state').textContent = active ? '인식 중' : '스캔 대기'
  }
  function stop() {
    clearTimeout(timer)
    playing = hold = false
    next = null
    if (view.classList.contains('lit')) $('#lamp').click()
    view.dataset.zoom = '1'
    $('#zoom').textContent = '1×'
    showControls(false)
  }
  $('#stop').onclick = stop

  function schedule(fn, delay) {
    clearTimeout(timer)
    next = fn
    timer = setTimeout(fn, delay)
  }
  function pauseIfNeeded() {
    if (view.hidden || !next || hold) return
    hold = true
    clearTimeout(timer)
    $('#camera-state').textContent = '일시 정지'
    live('<button id="resume">' + icon('play') + '계속 스캔</button>')
    $('#resume').onclick = () => {
      hold = false
      $('#camera-state').textContent = '인식 중'
      live('스캔 중…')
      schedule(next, 240)
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseIfNeeded() })

  function show(index, mismatch) {
    const book = catalog[index]
    $('#cover').src = covers[index]
    DemoLabel.paint($('#label'),book.code,mismatch ? 'D240566' : book.code)
    view.dataset.phase = 'enter'
    void view.offsetWidth
    view.dataset.phase = 'reading'
    $('#camera-state').textContent = playing ? '인식 중 · ' + (position + 1) + '/' + steps.length : '인식 중'
    live('등록번호 확인 중…')
    schedule(() => {
      next = null
      try { collect(DemoLabel.read($('#label'))) }
      catch { live('브라우저에서 라벨을 읽을 수 없어요.', 'hold'); return }
      if (playing && position + 1 < steps.length) {
        schedule(() => show(...steps[++position]), mismatch ? 2350 : 1610)
      } else {
        playing = false
        $('#camera-state').textContent = mismatch ? (registering ? '등록 보류' : '집계 보류') : '시연 완료'
        if (mismatch) {
          const retry = document.createElement('button')
          retry.textContent = '다시 스캔'
          retry.onclick = () => start(index)
          $('#live').append(retry)
        }
      }
    },890)
  }

  function start(index, mismatch=false) {
    stop()
    playing = index === undefined
    position = 0
    showControls(true)
    show(...(playing ? steps[0] : [index,mismatch]))
    const rect = scanner.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > innerHeight) scanner.scrollIntoView({block:'center'})
  }
  $('#auto').onclick = () => start()
  $('#conflict').onclick = () => start(1,true)
  catalog.forEach((book,index) => {
    const button = document.createElement('button')
    button.className = 'book'
    button.innerHTML = '<img alt="" src="' + covers[index] + '">' + book.code
    button.setAttribute('aria-label',book.title + ' 스캔')
    button.onclick = () => start(index)
    $('#books').append(button)
  })
  resetView()
})()
