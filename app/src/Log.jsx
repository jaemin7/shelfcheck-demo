import { useState, useEffect, useRef, useMemo } from 'react'
import { Archive, Check, ChevronRight, CircleHelp, Clock3, Copy, FileSpreadsheet, Library, MapPinOff, Pencil, ScanLine, Trash2, Undo2, X } from 'lucide-react'
import { classify, kinds, shelfLabel, sheetText, summarize, temporaryShelfName } from './domain.js'
import { isAppleWeb, sheetFormula, workError, workRow, workTime, writeClipboard } from './work.js'
import { openAndroidSheet } from './native.js'

export const icons = { discard: Trash2, preserve: Archive, lost: MapPinOff, keep: Check, review: CircleHelp }

export function TruckHelp() {
  return <div className="truck-help">
    <div className="rule preserve">
      <span className="symbol"><Archive/></span><b>{kinds.preserve}</b>
      <span>엑셀의 보존번호가 비어 있는 책</span>
    </div>
    <div className="rule lost">
      <span className="symbol"><MapPinOff/></span><b>{kinds.lost}</b>
      <span>소장상태가 ‘소재불명’인 책</span>
    </div>
    <p>두 조건이 겹치면 <b>북트럭도서로 한 번만</b> 세요. 세부 내역에는 ‘소재불명’으로 표시해요.</p>
    <p>폐기도서는 보존번호가 없어도 폐기로만 세요.</p>
    <p>시트의 ‘북트럭도서 수’ 칸에는 두 항목을 더한 <b>북트럭도서 합계</b>가 들어가요.</p>
  </div>
}

export function Rules() {
  return <section className="rules card">
    <h2>판정 기준</h2>
    {[
      ['discard', '소장상태가 폐기이거나 목록에 없는 책'],
      ['lost', '소장상태가 소재불명인 책 · 북트럭도서'],
      ['preserve', '폐기·소재불명 외에 보존번호가 없는 책 · 북트럭도서'],
      ['keep', '블라인딩이고 보존번호가 있는 책'],
    ].map(([key, text]) => {
      const Icon = icons[key]
      return <div className={'rule ' + key} key={key}>
        <span className="symbol"><Icon/></span><b>{kinds[key]}</b><span>{text}</span>
      </div>
    })}
  </section>
}

export function Verdict({ book, duplicate, undo, detail = false, open, onDismiss }) {
  const Icon = icons[book.kind]
  return <section className={'verdict card ' + book.kind} aria-live="polite">
    {onDismiss && <button type="button" className="icon-button dismiss" aria-label="판정 결과 닫기" onClick={onDismiss}><X/></button>}
    <div className="verdict-top">
      <span className="symbol"><Icon/></span>
      <div className="verdict-heading">
        <strong>{kinds[book.kind]}</strong>
        <div><b className="code">{book.code}</b>{duplicate && <em>이미 집계됨</em>}</div>
      </div>
    </div>
    <p className="reason">{book.kind === 'preserve' ? '보존번호가 없어 북트럭도서로 집계했어요.' : book.reason}</p>
    {book.missing ? <p className="missing">책에 적힌 등록번호와 일치하는지 다시 확인해 주세요.</p>
      : <>{detail ? <h3>{book.title || '서명 없음'}</h3>
        : <button className="book-link" onClick={open} aria-label="도서 상세 보기">
            <span className="clamp">{book.title || '서명 없음'}</span><ChevronRight/>
          </button>}
      <p className="author">{book.author || '저자 미상'}</p></>}
    <div className="verdict-foot">
      <div>
        {!book.missing && <>
          <span>보존번호 <b>{book.storage || '없음'}</b></span>
          <span>소장상태 <b>{book.status || '없음'}</b></span>
          {detail && <span>엑셀 <b>{book.rowNumber.toLocaleString()}행</b></span>}
        </>}
      </div>
      <button type="button" className="flat" onClick={undo}><Undo2/>집계 취소</button>
    </div>
  </section>
}

// This is a read-only lookup. Two copies with the same title may have different decisions.
export function OtherCopies({ books, book }) {
  const [limit, setLimit] = useState(6)
  const matches = useMemo(() => {
    const ids = []
    for (const id in books) {
      if (id !== book.code && books[id][0] === book.title) ids.push(id)
    }
    return ids
  }, [books, book])
  return <div className="other-copies">
    <h3>같은 서명의 다른 등록번호 · {matches.length}건</h3>
    {matches.slice(0, limit).map(id => {
      const copy = classify(books, id)
      return <div key={id} className={'sibling ' + copy.kind}>
        <strong>{copy.code}</strong>
        <span>{copy.author || '저자 미상'}<br/>{copy.status} · {copy.storage || '보존번호 없음'}</span>
        <b>{kinds[copy.kind]}</b>
      </div>
    })}
    {limit < matches.length && <button className="flat" onClick={() => setLimit(limit + 10)}>더 보기</button>}
  </div>
}

function rowTime(ms) {
  return new Date(ms).toTimeString().slice(0, 8)
}

export function Rows({ records, onPick }) {
  return records.length ? <ul className="rows">{records.map(rec =>
    <li key={rec.code}><button type="button" className={rec.kind} onClick={() => onPick(rec)}>
      <b className="badge">{kinds[rec.kind]}</b>
      <span className="code">{rec.code}</span>
      <span className="row-title">{rec.missing ? '목록에 없는 등록번호' : rec.title}</span>
      <time>{rowTime(rec.time)}</time><ChevronRight/>
    </button></li>
  )}</ul> : <p className="empty"><ScanLine/>아직 스캔한 도서가 없어요</p>
}

export function Modal({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={close}
     onClick={e => { if (e.target === ref.current) close() }}>
    <div className="dialog-body">
      <div className="line">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" onClick={close} className="icon-button" aria-label="닫기"><X/></button>
      </div>
      {children}
    </div>
  </dialog>
}

export function ShelfForm({ active, shelves, commit, create }) {
  const [value, setValue] = useState(create ? '' : active.name)
  const [error, setError] = useState('')
  const fallback = create ? temporaryShelfName(shelves) : ''
  function submit(ev) {
    ev.preventDefault()
    const name = shelfLabel(value) || fallback
    if (!name) { setError('선반번호를 입력해 주세요.'); return }
    if (shelves.some(s => s.name === name && (create || s.id !== active.id))) {
      setError('이미 저장된 선반입니다. 선반 목록에서 선택해 주세요.')
      return
    }
    commit(name)
  }
  return <form onSubmit={submit} className="shelf-form">
    <label htmlFor="shelf-id">선반번호{create && ' (선택)'}</label>
    <input id="shelf-id" value={value} autoFocus={!create} placeholder="예: S-00001 또는 1" maxLength={32}
      onFocus={e => { if (!create && /^임시 선반 \d+$/.test(value)) e.target.select() }}
      autoComplete="off" onChange={e => { setError(''); setValue(e.target.value) }}/>
    <p>{create ? '비워 두면 ‘' + fallback + '’으로 시작해요. 선반번호는 나중에 입력할 수 있어요.' : '현재 집계한 ' + active.records.length + '권의 기록도 이 번호에 저장돼요.'}</p>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary">{create ? '새 선반 시작' : '저장'}</button>
  </form>
}

export function ShelfList({ shelves, active, select, onRemove }) {
  return <div className="shelf-list">{shelves.map(shelf =>
    <div key={shelf.id} className="shelf-item">
      <button onClick={() => select(shelf)} className={shelf.id === active.id ? 'chosen' : ''}>
        <Library/><span>{shelf.name || '미지정 선반'}</span><small>{shelf.records.length}권</small>
        {shelf.id === active.id && <Check/>}
      </button>
      <button className="shelf-remove" aria-label={(shelf.name || '미지정 선반') + ' 삭제'}
        onClick={() => onRemove(shelf)}><Trash2/></button>
    </div>
  )}</div>
}

export function ConfirmDelete({ shelf, removeShelf, onConfirm, cancel }) {
  return <div className="confirm-delete">
    <p><b>{shelf.name || '미지정 선반'}</b><br/>
      {removeShelf ? <>이 선반과 스캔 기록 <b>{shelf.records.length}권</b>을 삭제할까요?</>
        : <>이 선반의 스캔 기록 <b>전체 {shelf.records.length}권</b>을 삭제할까요? 선반은 남고 집계는 0권으로 돌아가요.</>}
    </p>
    <p>다른 선반의 기록은 그대로 남아요. 삭제한 기록은 복구할 수 없어요.</p>
    <div className="actions">
      <button className="primary cancel" onClick={cancel}>취소</button>
      <button className="primary danger" onClick={onConfirm}><Trash2/>{removeShelf ? '선반 삭제' : '전체 삭제'}</button>
    </div>
  </div>
}

export function History({ shelf, onPick }) {
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')
  const counts = summarize(shelf.records)
  const matches = shelf.records.filter(r => (!filter || filter === r.kind) &&
    [r.code, r.title, r.author, r.storage].some(value => value?.toLowerCase().includes(query.trim().toLowerCase())))
  return <div className="history">
    <input value={query} type="search" placeholder="등록번호, 서명, 저자 또는 보존번호 검색" onChange={e => setQuery(e.target.value)} aria-label="기록 검색"/>
    <div className="filters">
      {Object.entries({ '': '전체', ...kinds }).map(([key, label]) =>
        <button key={key} className={filter === key ? 'selected' : ''} onClick={() => setFilter(key)}>
          {label} {counts[key || 'total']}
        </button>)}
    </div>
    {matches.length ? <Rows records={matches} onPick={onPick}/> : <p className="empty"><Clock3/>표시할 기록이 없어요</p>}
  </div>
}

export function WorkSummary({ work, edit }) {
  return <button type="button" className="work-summary" aria-label="작업자 및 작업일시 설정" onClick={edit}>
    <span>작업자</span>
    <b className={work.worker ? '' : 'work-placeholder'}>{work.worker || '이름 입력'}</b>
    <span>작업일시</span>
    <b>{workTime(work)}</b>
    <Pencil/>
  </button>
}

function WorkFields({ draft, change }) {
  const error = workError(draft)
  function field(name) {
    return { value: draft[name], onChange: e => change({ ...draft, [name]: e.target.value }) }
  }
  return <div className="work-fields">
    <label htmlFor="work-name">작업자 이름</label>
    <input id="work-name" aria-label="작업자" {...field('worker')} placeholder="이름 입력" maxLength={40} autoComplete="off"/>
    <div className="work-heading">
      <label htmlFor="work-date">작업일시</label>
      <output>{workTime(draft)}</output>
    </div>
    <div className="work-time">
      <input id="work-date" aria-label="작업 날짜" type="date" {...field('date')}/>
      <select aria-label="작업 시간" {...field('hour')}>
        {Array.from({ length: 24 }, (_, i) => {
          const hour = String(i).padStart(2, '0')
          return <option key={hour} value={hour}>{hour}시</option>
        })}
      </select>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
  </div>
}

export function WorkForm({ work, storeWork, notify, close }) {
  const [draft, change] = useState(work)
  function submit(event) {
    event.preventDefault()
    if (workError(draft)) return
    const saved = storeWork(draft)
    close()
    notify(saved ? '작업 정보를 저장했어요.' : '기기에 작업 정보를 저장하지 못했어요.')
  }
  return <form onSubmit={submit}>
    <WorkFields draft={draft} change={change}/>
    <p>이름은 다음 선반에도 자동으로 입력돼요. 날짜와 시간은 선반마다 따로 저장돼요.</p>
    <button className="primary" disabled={!!workError(draft)}>저장</button>
  </form>
}

export function SheetLink({ url }) {
  const label = <><FileSpreadsheet aria-hidden="true"/>입력 시트 열기</>
  if (openAndroidSheet) return <button type="button" className="flat sheet-link"
    onClick={openAndroidSheet}>{label}</button>
  return <a href={url} target="_blank" rel="noopener noreferrer" className="flat sheet-link"
    aria-label="입력 시트 열기 (새 창)" title="구글 스프레드시트에서 작업 결과 입력">
    {label}
  </a>
}

export function CopySummary({ shelf, work, storeWork, notify, close, sheetUrl }) {
  const [draft, change] = useState(work)
  const counts = summarize(shelf.records)
  const text = workRow(draft, shelf.records)
  const apple = isAppleWeb()
  const cells = [
    ['작업자', workError(draft) ? '' : draft.worker.trim()],
    ['작업일시', workTime(draft)],
    ['총 권수', String(counts.total)],
    ['폐기도서 수', String(counts.discard)],
    ['북트럭도서 수', String(counts.truck)],
  ]
  const area = useRef(null)
  const [fallback, setFallback] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  async function copy(full, mode = 'table', cell = null) {
    const row = cell ? cell[1] : mode === 'formula' ? sheetFormula(draft, shelf.records, full)
      : full ? text : sheetText(shelf.records)
    if (!row || pending) return
    setPending(true)
    setFallback('')
    setStatus('')
    const target = cell ? cell[0] : full ? '작업자' : '총 권수'
    const changed = draft.worker.trim() !== work.worker || workTime(draft) !== workTime(work)
    const save = changed && !workError(draft)
    const saved = save && storeWork(draft)
    try { await writeClipboard(row) }
    catch {
      if (!area.current) return
      area.current.value = row
      area.current.focus()
      area.current.select()
      let copied = false
      try { copied = document.execCommand('copy') } catch { /* Offer manual copying below. */ }
      if (!copied) { setFallback(target); return }
    } finally {
      setPending(false)
    }
    const message = save ? (saved ? '작업 정보를 저장했어요. ' : '기기 저장에 실패했어요. ') : ''
    if (cell) {
      setStatus(message + target + ' 복사 완료')
      return
    }
    notify(message + (mode === 'formula' ? '‘' + target + '’ 칸에 수식을 붙여넣고 완료를 누르세요.'
      : full ? '‘작업자’ 이름 칸에 붙여넣으세요.' : '‘총 권수’ 칸에 붙여넣으세요.'))
    close()
  }
  return <div className="copy-summary">
    <div className="paste-guide">
      <strong>‘작업자’ 이름 칸에 붙여넣으세요.</strong>
      <span>{shelf.name && !/^임시 선반 \d+$/.test(shelf.name) ? <b>{shelf.name}</b> : '실제로 작업한 선반'} 행에서 {apple
        ? '첫 칸을 한 번 눌러 선택하고, 글자 입력 커서가 없는 상태에서 붙여넣으세요.'
        : '이름부터 북트럭도서 수까지 한 번에 입력돼요.'}</span>
    </div>
    <WorkFields draft={draft} change={value => { change(value); setFallback(''); setStatus('') }}/>
    <dl>
      <div><dt>총 권수</dt><dd>{counts.total}권</dd></div>
      <div><dt>폐기도서 수</dt><dd>{counts.discard}권</dd></div>
      <div className="truck"><dt>북트럭도서 수</dt><dd>{counts.truck}권</dd></div>
    </dl>
    <p>‘북트럭도서 수’ 칸에 <b>북트럭도서 {counts.truck}권</b>이 들어가요. (보존번호 없음 {counts.preserve}권 + 소재불명 {counts.lost}권)</p>
    {counts.overlap > 0 && <p>보존번호 없는 폐기도서 {counts.overlap}권은 폐기로만 셌어요.</p>}
    {counts.missing > 0 && <p>목록에 없는 {counts.missing}권은 등록번호를 다시 확인하세요.</p>}
    {counts.review > 0 && <p>확인 필요 {counts.review}권은 총 책 수에만 포함했어요.</p>}
    <textarea aria-label="복사용 집계" ref={area} readOnly className={fallback ? 'manual-copy' : 'sr-only'}
      onFocus={e => e.target.select()}/>
    {fallback && <p role="alert">위 내용을 직접 복사해 ‘{fallback}’ 칸에 붙여넣으세요.</p>}
    {!draft.worker.trim() && <p>이름을 입력하면 다섯 칸을 모두 복사할 수 있어요.</p>}
    <button className="primary" disabled={!text || pending} onClick={() => copy(true)}><Copy/>이름부터 5칸 복사</button>
    <button className="flat counts-only" disabled={pending} onClick={() => copy(false)} aria-describedby="counts-guide">권수만 3칸 복사</button>
    <span id="counts-guide">권수만 복사하면 ‘총 권수’ 칸에 붙여넣으세요.</span>
    {apple && <details className="paste-options">
      <summary>한 칸에 다 들어갈 때</summary>
      <p>구글 시트에서 오른쪽 칸이 비어 있으면 첫 칸에 수식을 붙여넣고 완료를 누르세요. 한 줄로 펼쳐지며 첫 칸에서만 수정할 수 있어요.</p>
      <div className="formula-buttons">
        <button disabled={!text || pending} onClick={() => copy(true, 'formula')}>5칸 수식 복사</button>
        <button disabled={pending} onClick={() => copy(false, 'formula')}>3칸 수식 복사</button>
      </div>
      <p>오른쪽에 값이 있거나 수식이 안 되면 필요한 항목을 눌러 한 칸씩 복사하세요.</p>
      {cells.map(cell => <button className="cell-copy" key={cell[0]} aria-label={cell[0] + ' 복사'}
        disabled={!cell[1] || pending} onClick={() => copy(false, 'single', cell)}>
        <span>{cell[0]}</span><b>{cell[1] || '미입력'}</b>
        {status.endsWith(cell[0] + ' 복사 완료') ? <Check size={17}/> : <Copy size={17}/>}
      </button>)}
      <span role="status">{status}</span>
      {sheetUrl && <SheetLink url={sheetUrl}/>}
    </details>}
  </div>
}

export function Help({ hasSheet, registering, canRegister }) {
  if (registering) return <div className="help">
    <h3>책을 꽂는 순서대로 등록하기</h3>
    <p>카메라를 켜고 한 권씩 비추세요. 잘 읽히지 않으면 등록번호를 직접 입력하고 ‘추가’를 누르세요. 같은 번호는 한 번만 등록돼요.</p>
    <p>등록 목록에는 최근에 찍은 번호가 맨 위에 보여요. 잘못 넣은 번호를 누르고 ‘등록 취소’를 선택하면 그 번호만 빠져요.</p>
    <p>소문자 e와 w는 E와 W로 등록돼요. 등록번호 자릿수 안내가 뜨면 영문 한 글자와 숫자 여섯 자리가 모두 보이는지 확인하세요.</p>
    <h3>빈 선반에 붙여넣기</h3>
    <p>작업 날짜는 오늘로 자동 설정돼요. 다른 날 작업했다면 날짜를 눌러 바꿀 수 있어요.</p>
    <p>‘시트용 복사’에서 날짜와 이름을 확인한 뒤 ‘날짜와 이름 포함 복사’를 누르세요. 시트에서 첫 번째 빈 선반의 2행 셀을 한 번만 눌러 선택한 뒤 붙여넣으면 날짜, 이름, 등록번호가 차례로 들어가요.</p>
    <p>번호는 처음 찍은 책부터 들어가요. ‘등록번호만 복사’를 썼다면 4행에 붙여넣으세요. <b>커서가 깜빡일 때 붙여넣으면 한 셀에 다 들어가요.</b></p>
    <h3>다음 작업 시작하기</h3>
    <p>시트에서 마지막 등록번호까지 확인하세요. ‘다음 작업’을 누르고 확인하면 지금 목록을 지우고 새 작업을 시작해요. 이름은 유지되고 날짜는 오늘로 바뀌어요.</p>
  </div>
  return <div className="help">
    {canRegister && <p>북트럭에 빼둔 책을 다시 꽂을 때는 오른쪽 위 메뉴에서 ‘선반 등록’을 선택하세요.</p>}
    {isAppleWeb() && <p>5와 6을 구분하기 어려울 때는 바코드와 인쇄된 번호가 함께 보이게 비춰 주세요.</p>}
    <h3>선반별로 작업하기</h3>
    <p>처음에는 ‘임시 선반 1’에서 바로 스캔할 수 있어요. 선반번호를 나중에 입력하려면 화면 위 선반 이름을 누르고 ‘현재 선반번호 수정’을 선택하세요. ‘새 선반’에서 번호를 비워 두면 다음 임시 이름이 붙어요.</p>
    <p>카메라를 켜고 책에 인쇄된 등록번호를 비추세요. 번호가 작게 보이면 배율 버튼으로 확대하세요. 책을 치워도 판정은 남고 다음 번호를 읽으면 자동으로 바뀌어요.</p>
    <p>결과의 ×를 누르면 판정만 닫혀요. 같은 선반의 같은 등록번호는 한 번만 세요. 한 권을 빼려면 ‘집계 취소’를, 현재 선반 집계를 비우려면 ‘최근 스캔’의 ‘전체 삭제’를 누르세요.</p>
    <h3>작업 시트에 옮기기</h3>
    <p>선반 집계에서 작업자와 작업일시를 설정하세요. ‘시트용 복사’에서도 수정할 수 있어요. 복사하면 변경한 정보가 저장돼요.</p>
    {hasSheet && <p>‘입력 시트 열기’를 누르면 구글 시트가 따로 열려요. 인터넷이 연결된 곳에서 해당 선반의 행에 직접 입력하거나 복사한 내용을 붙여넣으세요.</p>}
    <p>‘이름부터 5칸 복사’를 누른 뒤 작업한 선반의 ‘작업자’ 이름 칸을 선택해 붙여넣으세요. 이름, 작업일시, 총 권수, 폐기도서 수, 북트럭도서 수가 차례로 들어가요.</p>
    <p>이름과 작업일시를 이미 적었다면 ‘권수만 3칸 복사’를 누르고 ‘총 권수’ 칸에 붙여넣으세요.</p>
    {isAppleWeb() && <p>한 셀에 전부 붙었다면 ‘시트용 복사’에서 ‘한 칸에 다 들어갈 때’를 펼치세요. 구글 시트용 수식이나 한 칸씩 복사를 선택할 수 있어요.</p>}
    <Rules/>
    <h3>북트럭도서 집계</h3>
    <TruckHelp/>
    <p>위 판정 기준에 해당하지 않는 책은 ‘확인 필요’로 표시하고 총 권수에만 포함해요.</p>
    <h3>지하에서 사용하기</h3>
    <p>‘오프라인 준비 완료’ 표시를 확인하세요. 도서 목록과 선반 기록은 이 기기에만 저장됩니다. 앱을 삭제하거나 사이트 데이터를 지우기 전에 집계를 작업 시트로 복사하세요.</p>
    <p>엑셀의 등록번호, 서명, 저자, 보존번호, 소장상태를 사용합니다. 카메라 영상은 저장하거나 전송하지 않습니다.</p>
  </div>
}
