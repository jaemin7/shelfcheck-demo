import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronRight, Copy, FileSpreadsheet, Keyboard, ListOrdered, Pencil, Plus, ShieldAlert, Trash2, Undo2, X } from 'lucide-react'
import Scanner, { lengthMessage } from './Scanner.jsx'
import { openRegistrationSheet } from './native.js'
import { Modal } from './Log.jsx'
import { normalize, validCode } from './domain.js'
import { newWork, workError } from './work.js'
import { displayDate, registrationColumn, writeRegistrationColumn } from './registrationColumn.js'
import {
  addRegistration, initialRegister, nextRegistration, registrationForToday, removeRegistration, saveRegistration,
} from './register.js'
import './registration.css'

// Keep the working copy above the camera, even when the user changes task
// after a failed storage write. Back-to-back camera callbacks share this ref.
export default function Registration({ visible, ...props }) {
  const [data, setData] = useState(initialRegister)
  const current = useRef(data)
  const [failed, setFailed] = useState(!!data.unavailable)
  function commit(next) {
    current.current = next
    setData(next)
    const saved = saveRegistration(next)
    setFailed(!saved)
    return saved
  }
  useEffect(() => {
    if (!visible) return
    let timer
    function refreshDate() {
      clearTimeout(timer)
      if (document.hidden) return
      const now = new Date()
      const next = registrationForToday(current.current, now)
      if (next !== current.current) commit(next)
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = setTimeout(refreshDate, midnight - now)
    }
    refreshDate()
    document.addEventListener('visibilitychange', refreshDate)
    window.addEventListener('pageshow', refreshDate)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refreshDate)
      window.removeEventListener('pageshow', refreshDate)
    }
  }, [visible])
  if (!visible) return null
  return <RegistrationScreen {...props} data={data} current={current} commit={commit} failed={failed}/>
}

function RegistrationScreen({ books, paused, problem, data, current, commit, failed, registrationUrl }) {
  const { records, work } = data
  const [modal, setModal] = useState('')
  const [result, setResult] = useState(null)
  const [input, setInput] = useState('')
  const [focused, setFocused] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const field = useRef(null)
  const close = () => setModal('')
  function record(code) {
    if (!validCode(code)) return
    const prev = current.current
    const next = addRegistration(prev, code)
    if (next !== prev) commit(next)
    setResult({ code, duplicate: next === prev })
    setInput('')
    setInvalid(false)
  }
  function submit(event) {
    event.preventDefault()
    const code = normalize(input)
    if (!validCode(code)) {
      setInvalid(true)
      field.current.focus()
      return
    }
    record(code)
    field.current.blur()
  }
  function remove(code) {
    commit(removeRegistration(current.current, code))
    if (code === result?.code) setResult(null)
    close()
  }
  function clear() {
    commit(modal === 'next' ? nextRegistration(current.current) : { ...current.current, records: [] })
    setResult(null)
    setInput('')
    setInvalid(false)
    close()
    window.scrollTo(0, 0)
  }
  function store(work) {
    return commit({ ...current.current, work: { ...work, worker: work.worker.trim() } })
  }
  return <>
    {(problem || failed) && <div className="alert" role="alert">
      <ShieldAlert/>{failed ? '기기에 저장하지 못했어요. 앱을 닫기 전에 목록을 복사해 주세요.' : problem}
    </div>}
    <div className="line headline">
      <h1>선반 등록</h1>
      <button className="outline add" disabled={!records.length} onClick={() => setModal('next')}>다음 작업<ArrowRight/></button>
    </div>
    <div className="workspace registration">
      <section className="card summary">
        <div className="line summary-heading">
          <h2>등록 도서 <strong className="register-count">{records.length}권</strong></h2>
          <div className="sheet-actions">
            <button className="flat copy" disabled={!records.length} onClick={() => setModal('copy')}><Copy/>시트용 복사</button>
          </div>
        </div>
        <button className="work-summary" onClick={() => setModal('work')} aria-label="작업 날짜 및 작업자 설정">
          <span>작업 날짜</span><b>{displayDate(work.date)}</b>
          <span>작업자</span><b className={work.worker ? '' : 'work-placeholder'}>{work.worker || '이름 입력'}</b>
          <Pencil/>
        </button>
      </section>
      <Scanner books={books} paused={paused || !!modal || focused || !!input}
        onRead={record} registrationResult={result}/>
      <form className="manual" onSubmit={submit}>
        <div className={'input-wrap ' + (invalid ? 'bad' : '')}>
          <Keyboard/>
          <input ref={field} placeholder="등록번호 직접 입력" aria-label="등록번호 직접 입력"
            value={input} autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck="false"
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onChange={ev => { setInput(ev.target.value.toUpperCase()); setInvalid(false) }}/>
          {input && <button className="clear" type="button" aria-label="입력 지우기"
            onClick={() => { setInput(''); setInvalid(false); field.current.blur() }}><X/></button>}
        </div>
        <button type="submit"><Plus/>추가</button>
        {invalid && <p className="error" role="alert">{/^[EWMN][0-9]+$/.test(normalize(input))
          ? lengthMessage : 'E, W, M, N 중 한 글자와 숫자 6자리를 입력해 주세요.'}</p>}
      </form>
    </div>
    <section className="card recent">
      <div className="line">
        <h2><ListOrdered/>등록 목록</h2>
        {!!records.length && <button className="flat clear-records" onClick={() => setModal('clear')}><Trash2/>전체 삭제</button>}
      </div>
      {result && <div className="registration-status" role="status">{result.code} · {result.duplicate ? '이미 등록됨' : '등록됨'}</div>}
      {records.length ? <ol className="register-list" reversed>{records.map(({ code }, i) =>
        <li key={code}>
          <button type="button" aria-label={code + ' 등록 내역'} onClick={() => setModal({ code })}>
            <span>{records.length - i}</span><b className="code">{code}</b><ChevronRight/>
          </button>
        </li>)}</ol> : <p className="empty">스캔하거나 직접 입력한 등록번호가 여기에 표시돼요.</p>}
    </section>
    {modal.code && <Modal title="등록 내역" close={close}>
      <div className="register-detail">
        <span>등록번호</span><b className="code">{modal.code}</b>
      </div>
      <div className="register-confirm confirm-delete">
        <button type="button" className="outline" onClick={close}>닫기</button>
        <button type="button" className="primary danger" onClick={() => remove(modal.code)}><Undo2/>등록 취소</button>
      </div>
    </Modal>}
    {modal === 'copy' && <Modal title="시트용 복사" close={close}>
      <RegistrationCopy data={data} store={store} registrationUrl={registrationUrl}/>
    </Modal>}
    {modal === 'work' && <Modal title="작업 정보 설정" close={close}>
      <WorkEditor work={work} store={store} close={close}/>
    </Modal>}
    {(modal === 'clear' || modal === 'next') && <Modal title={modal === 'clear' ? '등록 목록 전체 삭제' : '다음 작업 시작'} close={close}>
      <p>{modal === 'next' ? '시트에 붙여넣기를 마쳤나요? 현재 목록을 지우고 오늘 날짜로 새 작업을 시작해요.' : '현재 목록에서 등록번호를 모두 지울까요?'}</p>
      <p><b>{records.length}권</b>의 기록을 삭제하면 되돌릴 수 없어요.</p>
      <div className="register-confirm">
        <button className="outline" onClick={close}>취소</button>
        <button className="primary danger" onClick={clear}>{modal === 'next' ? '다음 작업 시작' : '전체 삭제'}</button>
      </div>
    </Modal>}
  </>
}

// An open editor follows the automatic date until the user edits that field.
function useWorkDraft(work) {
  const [changes, setChanges] = useState({})
  const draft = registrationForToday({ work: { ...work, ...changes } }).work
  return [draft, patch => setChanges(prev => ({ ...prev, ...patch }))]
}

function RegistrationCopy({ data, store, registrationUrl }) {
  const [draft, setDraft] = useWorkDraft(data.work)
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const [fallback, setFallback] = useState('')
  const ready = !workError(draft) && !!draft.worker.trim()
  const count = data.records.length
  async function copy(full) {
    const text = registrationColumn({ ...data, work: draft }, full)
    if (pending || !text) return
    setPending(true)
    setFallback('')
    const saved = workError(draft) ? true : store(draft)
    const row = full ? 2 : 4
    try {
      await writeRegistrationColumn(text)
      setStatus(count + '권 복사 완료 · ' + row + '행 셀을 한 번 선택한 뒤 붙여넣으세요.' +
        (saved ? '' : ' 기기에는 저장하지 못했어요.'))
    } catch {
      setFallback(text)
      setStatus('아래 내용을 길게 눌러 복사한 뒤 ' + row + '행에 붙여넣으세요.')
    } finally { setPending(false) }
  }
  return <div className="copy-summary register-copy">
    <div className="paste-guide">
      <strong>첫 번째 빈 선반의 2행 셀을 한 번만 눌러 선택한 뒤 붙여넣으세요.</strong>
      <span>날짜와 이름 아래에 등록번호 {count}개가 스캔 순서대로 들어가요.</span>
      <span className="paste-caution">커서가 깜빡일 때 붙여넣으면 한 셀에 다 들어가요.</span>
    </div>
    <RegistrationFields draft={draft} change={value => { setDraft(value); setStatus(''); setFallback('') }}/>
    <button className="primary" disabled={!ready || pending} onClick={() => copy(true)}><Copy/>날짜와 이름 포함 복사</button>
    <button className="counts-only" disabled={pending} onClick={() => copy(false)}>등록번호만 복사</button>
    <small>번호만 복사했다면 4행 셀을 한 번만 눌러 붙여넣으세요.</small>
    <div className="paste-options">
      {status && <span role="status">{status}</span>}
      {fallback && <textarea className="manual-copy" aria-label="직접 복사할 내용" readOnly rows={4}
        value={fallback} onFocus={e => e.target.select()}/>}
      {openRegistrationSheet ? <button className="sheet-link" onClick={openRegistrationSheet} disabled={pending}>
        <FileSpreadsheet/>등록 시트 열기
      </button> : registrationUrl && <a className="sheet-link" href={registrationUrl}
        target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        <FileSpreadsheet/>등록 시트 열기
      </a>}
    </div>
  </div>
}

function WorkEditor({ work, store, close }) {
  const [draft, setDraft] = useWorkDraft(work)
  const error = workError(draft)
  return <form onSubmit={event => {
    event.preventDefault()
    if (!error) { store(draft); close() }
  }}>
    <RegistrationFields draft={draft} change={setDraft}/>
    <button type="submit" className="primary" disabled={!!error}>저장</button>
  </form>
}

function RegistrationFields({ draft, change }) {
  const error = workError(draft)
  return <div className="work-fields registration-fields">
    <label htmlFor="registration-date">작업 날짜</label>
    <div className="registration-date">
      <input id="registration-date" type="date" value={draft.date}
        onChange={e => change({ date: e.target.value, manualDate: e.target.value !== newWork().date })}/>
      <button type="button" className="outline" onClick={() => change({ date: newWork().date, manualDate: false })}>오늘</button>
    </div>
    <label htmlFor="registration-name">작업자</label>
    <input id="registration-name" placeholder="이름 입력" maxLength={40} autoComplete="off" value={draft.worker}
      onChange={e => change({ worker: e.target.value })}/>
    {error && <span className="error" role="alert">{error}</span>}
  </div>
}
