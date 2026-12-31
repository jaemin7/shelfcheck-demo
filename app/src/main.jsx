import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, Check, ChevronDown, CircleHelp, Copy, Database, History as HistoryIcon, Keyboard, Library, Pencil, Plus, Search, ShieldAlert, Trash2 } from 'lucide-react'
import Scanner, { lengthMessage } from './Scanner.jsx'
import Registration from './Registration.jsx'
import { MenuButton, SideMenu } from './SideMenu.jsx'
import { Rules, Verdict, Rows, Modal, ShelfList, ShelfForm, ConfirmDelete, WorkSummary, WorkForm, CopySummary, SheetLink, History, Help, OtherCopies, TruckHelp } from './Log.jsx'
import { expectedCount, loadCatalog, installOffline } from './catalog.js'
import { accessKey, shared, rememberAccess } from './share.js'
import { inputSheetUrl } from './sheet.js'
import { registrationSheetUrl } from './registerSheet.js'
import { releaseVersion, ReleaseNotes, shouldShowRelease, markReleaseSeen, Invitation, InstallGuide, showInstall, inKakao } from './Install.jsx'
import { openAndroidSheet } from './native.js'
import { warmOcr } from './ocr.js'
import { warmup } from './decoder.js'
import { addRecord, applyLostStatus, classify, kinds, normalize, removeShelf, summarize, temporaryShelfName, validCode } from './domain.js'
import { newWork, saveWork, workFor } from './work.js'
import mark from './mark.svg'
import './style.css'
import './work.css'

const STORE = 'shelfcheck.example.logs.v1'
function initial() {
  const empty = { activeId: 1, shelves: [{ id: 1, name: temporaryShelfName([]), records: [] }] }
  try {
    const data = JSON.parse(localStorage.getItem(STORE))
    if (!data) return empty
    if (!data.shelves.some(s => s.id === data.activeId) || !data.shelves.every(s => Array.isArray(s.records))) throw Error()
    for (const shelf of data.shelves) {
      shelf.records = shelf.records.map(applyLostStatus)
      if (shelf.records.length && !shelf.work) shelf.work = workFor(shelf)
    }
    return data
  } catch {
    return { ...empty, unavailable: true }
  }
}

function App({ secret }) {
  const [data, setData] = useState(initial)
  const active = data.shelves.find(s => s.id === data.activeId)
  const work = workFor(active, data.lastWorker)
  const counts = summarize(active.records)
  const [books, setBooks] = useState(null)
  const [sheetUrl, setSheetUrl] = useState('')
  const [registrationUrl, setRegistrationUrl] = useState('')
  const canRegister = true // Also let the local example exercise both tasks.
  const hasSheet = Boolean(sheetUrl || openAndroidSheet)
  const [offline, setOffline] = useState('기기 저장 중')
  const [installGuide, setInstallGuide] = useState(shared && showInstall)
  const [invalidLink, setInvalidLink] = useState(false)
  const [installError, setInstallError] = useState('')
  const [problem, setProblem] = useState('')
  const [saveError, setSaveError] = useState(Boolean(data.unavailable))
  const [registering, setRegistering] = useState(false)
  const [modal, setModal] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [detail, setDetail] = useState(null)
  const [result, setResult] = useState(null)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [toast, setToast] = useState('')
  const timer = useRef()
  const input = useRef(null)

  useEffect(() => {
    let active = true
    const slow = setTimeout(() => {
      if (shared) setInstallError('저장이 지연되고 있어요. 인터넷 연결과 저장 공간을 확인해 주세요.')
      setOffline('저장 확인 필요')
    }, 60000)
    async function prepare() {
      const stored = installOffline().catch(() => false)
      try {
        const list = await loadCatalog(secret)
        if (!active) return
        setBooks(list)
        // A missing shortcut must never interrupt scanning or offline setup.
        if (shared) inputSheetUrl(secret).then(url => {
          if (active) setSheetUrl(url)
        }).catch(() => {})
        if (shared) registrationSheetUrl(secret).then(url => {
          if (active) setRegistrationUrl(url)
        }).catch(() => {})
      } catch (error) {
        if (shared && error.name === 'OperationError') setInvalidLink(true)
        else setProblem('도서 목록을 불러오지 못했어요. 인터넷이 되는 곳에서 다시 열어 주세요.')
        return
      }
      if (shared && !rememberAccess(secret)) {
        setInstallError('이 기기에 링크를 저장할 수 없어요. 일반 Safari 창에서 다시 설치해 주세요.')
        setOffline('저장 확인 필요')
        return
      }
      // Wait for a verified library and a saved invitation before opening it.
      if ((shared || openAndroidSheet) && shouldShowRelease()) setModal(current => current || 'release')
      if (!await stored) {
        setOffline('오프라인 미저장')
        if (shared) setInstallError('오프라인 저장에 실패했어요. 인터넷이 되는 곳에서 다시 시도해 주세요.')
        return
      }
      if (shared) {
        setOffline('인식기 확인 중')
        await Promise.all([warmup(),warmOcr()])
      }
      if (active) {
        setInstallError('')
        setOffline('오프라인 준비 완료')
      }
    }
    prepare().catch(() => {
      setOffline('인식기 확인 필요')
      setInstallError('인식기를 열 수 없어요. 인터넷이 되는 곳에서 다시 시도해 주세요.')
    }).finally(() => clearTimeout(slow))
    return () => { active = false; clearTimeout(timer.current); clearTimeout(slow) }
  }, [])

  function notify(message) {
    clearTimeout(timer.current)
    setToast(message)
    timer.current = setTimeout(() => setToast(''), 2700)
  }
  function commit(next) {
    setData(next)
    if (next.unavailable) return false
    try {
      localStorage.setItem(STORE, JSON.stringify(next))
      setSaveError(false)
      return true
    } catch { setSaveError(true); return false }
  }
  function update(shelf) {
    commit({ ...data, shelves: data.shelves.map(s => s.id === shelf.id ? shelf : s) })
  }
  function record(code) {
    if (!books || !validCode(code)) return
    const book = classify(books, code)
    const time = Date.now()
    const next = addRecord(active, book, time)
    if (next !== active) update({ ...next, work: workFor(active, data.lastWorker, time) })
    setResult({ book, duplicate: next === active })
    setInvalid(false)
    setQuery('')
  }
  function manual(ev) {
    ev.preventDefault()
    const code = normalize(query)
    if (!validCode(code)) {
      setInvalid(true)
      input.current.focus()
      return
    }
    record(code)
    input.current.blur()
  }
  function undo(code) {
    update({ ...active, records: active.records.filter(r => r.code !== code) })
    if (result?.book.code === code) setResult(null)
    notify(code + ' 집계를 취소했어요.')
    close()
  }
  function close() {
    if (modal === 'release' && !openAndroidSheet) markReleaseSeen()
    setModal('')
    setDetail(null)
    setDeleteTarget(null)
  }
  function switchTask(next) {
    setRegistering(next)
    setFocused(false)
    setToast('')
    close()
    window.scrollTo(0, 0)
  }
  function switchTo(id, shelves = data.shelves) {
    commit({ ...data, activeId: id, shelves })
    setResult(null)
    setQuery('')
    setInvalid(false)
    close()
  }
  function saveShelf(name) {
    if (modal === 'create') {
      const id = Date.now()
      switchTo(id, [{ id, name, records: [], work: newWork(data.lastWorker, id) }, ...data.shelves])
    } else {
      update({ ...active, name, work })
      close()
    }
  }
  function deleteShelf() {
    const next = removeShelf(data, deleteTarget.id)
    if (deleteTarget.id === active.id) switchTo(next.activeId, next.shelves)
    else {
      commit(next)
      close()
    }
    notify('선반과 해당 선반의 기록을 삭제했어요.')
  }
  function clearRecords() {
    update({ ...active, records: [] })
    setResult(null)
    close()
    notify('현재 선반의 스캔 기록을 모두 삭제했어요.')
  }
  function pick(book) {
    setDetail(book)
    setModal('detail')
  }
  function storeWork(draft) {
    return commit(saveWork(data, draft))
  }
  const titles = { release: <><span className="release-badge">{releaseVersion}</span>업데이트 내역</>, help: '사용 안내', truck: '북트럭도서 안내', select: '작업 선반', edit: '선반번호 설정', create: '새 선반', work: '작업 정보 설정', copy: '작업 시트에 붙여넣기', history: (active.name || '현재 선반') + ' · 스캔 기록', detail: '도서 상세', delete: '선반 삭제', clear: '스캔 기록 전체 삭제' }

  if (invalidLink) return <Invitation invalid/>
  return <>
    <header><div className="wrap header-in">
      <div className="brand"><img src={mark} alt=""/>서가체크 예제{(shared || openAndroidSheet) && <span className="web-version">{releaseVersion}</span>}</div>
      <div className="header-info">
        <span className="db"><Database/>{expectedCount.toLocaleString()}권</span>
        <span className={'offline ' + (books && offline === '오프라인 준비 완료' ? 'ok' : '')}><i/>{problem ? '목록 오류' : !books ? '도서 목록 준비 중' : offline}</span>
        <MenuButton expanded={modal === 'menu'} open={() => setModal('menu')}/>
      </div>
    </div></header>
    <main className="wrap">
      {canRegister && <Registration visible={registering} books={books} paused={!!modal}
        problem={problem} registrationUrl={registrationUrl}/>}
      {!registering && <>
      {installGuide && <InstallGuide dismiss={() => setInstallGuide(false)}/>}
      {installError && !problem && <div role="alert" className="alert offline-warning">
        {installError}<button onClick={() => location.reload()}>다시 시도</button>
      </div>}
      {(problem || saveError) && <div className="alert" role="alert">
        <ShieldAlert/>{problem || '기기 저장 실패 · 지금 작업은 앱을 닫으면 사라집니다. 집계를 복사해 주세요.'}
        {problem && <button onClick={() => location.reload()}>다시 열기</button>}
      </div>}
      <div className="line headline">
        <h1>도서 스캔</h1>
        <div className="actions">
          <button className="outline shelf-select" onClick={() => setModal(!active.name && !counts.total && data.shelves.length === 1 ? 'edit' : 'select')}>
            <Library/><span>{active.name || '선반 설정'}</span><ChevronDown/>
          </button>
          <button className="outline add" onClick={() => setModal('create')}><Plus/>새 선반</button>
        </div>
      </div>
      <div className="workspace">
        <Scanner books={books} paused={!!modal || focused || !!query} onRead={record} result={result}/>
        <section className="card summary">
          <div className="line summary-heading">
            <h2>선반 집계</h2>
            <div className="sheet-actions">
              <button type="button" className="flat copy" onClick={() => setModal('copy')} disabled={!counts.total}><Copy/>시트용 복사</button>
              {hasSheet && <SheetLink url={sheetUrl}/>}
            </div>
          </div>
          <div className="counts">
            <div className="total"><span>총 권수</span><strong>{counts.total}<small>권</small></strong></div>
            <div className="discard"><span>{kinds.discard}</span><strong>{counts.discard}<small>권</small></strong></div>
            <div className="truck">
              <button type="button" className="truck-info" aria-label="북트럭도서 안내" aria-haspopup="dialog"
                onClick={() => setModal('truck')}>북트럭도서<CircleHelp aria-hidden="true"/></button>
              <strong>{counts.truck}<small>권</small></strong>
            </div>
          </div>
          <div className="breakdown">
            <span>보존번호 없음 <b>{counts.preserve}권</b></span>
            <span>소재불명 <b>{counts.lost}권</b></span>
          </div>
          <WorkSummary work={work} edit={() => setModal('work')}/>
        </section>
        <form className="manual" onSubmit={manual}>
          <div className={'input-wrap ' + (invalid ? 'bad' : '')}>
            <Keyboard/>
            <input ref={input} placeholder="등록번호 직접 입력 (예: W910001)" aria-label="등록번호 직접 입력"
              value={query} autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck="false"
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              onChange={ev => { setQuery(ev.target.value.toUpperCase()); setInvalid(false) }}/>
            {query && <button className="clear" type="button" aria-label="입력 지우기" onClick={() => { setQuery(''); setInvalid(false); input.current.blur() }}>×</button>}
          </div>
          <button type="submit" disabled={!books}><Search/>조회</button>
          {invalid && <p className="error" role="alert">{canRegister && /^[EWMN][0-9]+$/.test(normalize(query))
            ? lengthMessage : 'E, W, M, N 중 한 글자와 숫자 6자리를 입력해 주세요.'}</p>}
        </form>
        {result ? <Verdict {...result} open={() => pick(result.book)} undo={() => undo(result.book.code)}
          onDismiss={() => setResult(null)}/> : <Rules/>}
      </div>

      <section className="card recent">
        <div className="line">
          <h2><HistoryIcon/>최근 스캔</h2>
          <div className="recent-actions">
            {counts.total > 0 && <button className="flat clear-records" onClick={() => setModal('clear')}><Trash2/>전체 삭제</button>}
            <button className="flat" onClick={() => setModal('history')}>전체 보기<ArrowRight/></button>
          </div>
        </div>
        <Rows records={active.records.slice(0,5)} onPick={pick}/>
      </section>
      </>}
    </main>
    {modal === 'menu' && <SideMenu close={close} help={() => setModal('help')}
      registering={registering} choose={canRegister ? switchTask : undefined}/>}
    {modal && modal !== 'menu' && <Modal key={modal} title={titles[modal]} close={close}>
      {modal === 'release' && <ReleaseNotes close={close}/>}
      {modal === 'help' && <>{shared && <InstallGuide/>}<Help hasSheet={hasSheet} registering={registering} canRegister={canRegister}/></>}
      {modal === 'truck' && <TruckHelp/>}
      {modal === 'select' && <>
        <button className="flat edit-shelf" onClick={() => setModal('edit')}><Pencil/>현재 선반번호 수정</button>
        <ShelfList shelves={data.shelves} active={active} select={s => s.id === active.id ? close() : switchTo(s.id)}
          onRemove={s => { setDeleteTarget(s); setModal('delete') }}/>
        <button className="primary" onClick={() => setModal('create')}><Plus/>새 선반</button>
      </>}
      {(modal === 'create' || modal === 'edit') && <ShelfForm active={active} shelves={data.shelves} commit={saveShelf} create={modal === 'create'}/>}
      {modal === 'delete' && <ConfirmDelete shelf={deleteTarget} removeShelf onConfirm={deleteShelf} cancel={close}/>}
      {modal === 'clear' && <ConfirmDelete shelf={active} onConfirm={clearRecords} cancel={close}/>}
      {modal === 'work' && <WorkForm work={work} storeWork={storeWork} notify={notify} close={close}/>}
      {modal === 'copy' && <CopySummary shelf={active} work={work} storeWork={storeWork} notify={notify} close={close} sheetUrl={sheetUrl}/>}
      {modal === 'history' && <History shelf={active} onPick={pick}/>}
      {modal === 'detail' && <>
        <Verdict book={detail} detail undo={() => undo(detail.code)}/>
        {books && detail.title && <OtherCopies book={detail} books={books}/>}
      </>}
    </Modal>}
    {toast && <div className="toast" role="status"><Check/>{toast}</div>}
  </>
}

const secret = accessKey()
createRoot(document.getElementById('root')).render(shared && (!secret || inKakao)
  ? <Invitation fromKakao={secret && inKakao}/> : <App secret={secret}/>)
