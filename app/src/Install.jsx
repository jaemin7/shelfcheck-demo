import { useEffect, useState } from 'react'
import { Barcode, ScanText, Zap, Copy, Share, Smartphone, X, PlusSquare, WifiOff, FileSpreadsheet } from 'lucide-react'
import { keyFromLink } from './share.js'
import { openAndroidSheet } from './native.js'
import { version } from '../package.json'
import mark from './mark.svg'
import './install.css'

const isiPhone = /iPhone|iPod|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches
const kakao = /KAKAOTALK/i.test(navigator.userAgent)
export const showInstall = isiPhone && !isStandalone
export const inKakao = isiPhone && kakao

export function Invitation({ invalid, fromKakao }) {
  const [value, change] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [fallback, setFallback] = useState(false)
  function enter(ev) {
    ev.preventDefault()
    const key = keyFromLink(value)
    if (!key) { setError('카톡에서 받은 전체 링크를 복사해 주세요.'); return }
    location.hash = 'k=' + key
    location.reload()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
    } catch { setFallback(true) }
  }
  return <main className="invite wrap">
    <section className="card">
      <div className="brand"><img src={mark} alt=""/>서가체크</div>
      <h1>{fromKakao ? 'Safari에서 열어 주세요' : '작업 링크로 시작하기'}</h1>
      {fromKakao ? <>
        <p>아래 링크를 복사해 Safari 주소창에 붙여넣으세요. 인터넷이 될 때 홈 화면에 추가하고, 아이콘을 한 번 열어 두면 지하에서도 사용할 수 있어요.</p>
        <button className="primary" onClick={copy}><Copy/>{copied ? '복사 완료 · Safari에 붙여넣기' : '작업 링크 복사'}</button>
        {fallback && <textarea aria-label="작업 링크" value={location.href} readOnly onFocus={e=>e.target.select()}/>}
      </> : <form onSubmit={enter}>
        <p>{invalid ? '이 링크로 도서 목록을 열지 못했어요. 최신 작업 링크를 다시 확인해 주세요.' :
          '카톡에서 받은 서가체크 링크 전체를 붙여넣으세요. 이 기기에서 처음 한 번만 필요해요.'}</p>
        <input type="url" required value={value} autoComplete="off" autoCapitalize="none" spellCheck="false" aria-label="작업 링크"
          placeholder="작업 링크 붙여넣기" onChange={e=>{change(e.target.value);setError('')}}/>
        {error && <p role="alert">{error}</p>}
        <button className="primary">도서 목록 열기</button>
      </form>}
    </section>
  </main>
}

export function InstallGuide({ dismiss }) {
  return <section className="install-guide">
    <div className="line"><h2>지하에 내려가기 전에</h2>
      {dismiss && <button className="icon-button" aria-label="설치 안내 닫기" onClick={dismiss}><X/></button>}
    </div>
    <p><Share/><span>Safari에서 <b>공유</b>를 누르세요.</span></p>
    <p><PlusSquare/><span><b>홈 화면에 추가</b>를 선택하고 ‘웹 앱으로 열기’가 보이면 켜세요.</span></p>
    <p><Smartphone/><span>인터넷이 될 때 <b>홈 화면의 서가체크</b>를 열고 ‘오프라인 준비 완료’를 확인하세요.</span></p>
    <p><WifiOff/><span>비행기 모드에서 앱을 닫았다가 다시 열어 한 권을 스캔해 보세요.</span></p>
  </section>
}

const releaseNumber = openAndroidSheet ? version.replace(/\.0$/, '') : '4'
export const releaseVersion = (openAndroidSheet ? '안드 v' : '아이폰 v') + releaseNumber
const noticeKey = 'shelfcheck.release.v' + releaseNumber
// A previous Android build wrote 'seen' without asking. Only an explicit
// opt-out for this version can suppress its notice.
const hideKey = 'shelfcheck.release.android.hidden.v' + releaseNumber

export function shouldShowRelease() {
  if (!isStandalone && !openAndroidSheet) return false
  try {
    return openAndroidSheet ? localStorage.getItem(hideKey) !== '1' : localStorage.getItem(noticeKey) !== 'seen'
  } catch { return Boolean(openAndroidSheet) }
}

export function markReleaseSeen() {
  try { localStorage.setItem(noticeKey, 'seen') }
  catch { /* An unavailable storage area must never prevent closing. */ }
}

export function ReleaseNotes({ close }) {
  function toggleHidden(event) {
    try {
      if (event.target.checked) localStorage.setItem(hideKey, '1')
      else localStorage.removeItem(hideKey)
    } catch { event.target.checked = false }
  }
  // Keep the existing one-time presentation on iPhone.
  useEffect(() => {
    if (openAndroidSheet) return
    function visible() {
      if (document.hidden) return
      markReleaseSeen()
      document.removeEventListener('visibilitychange', visible)
    }
    document.addEventListener('visibilitychange', visible)
    const frame = requestAnimationFrame(visible)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [])
  return <div className="release-notes">
    <ul>
      {openAndroidSheet ? <>
      <li><span><Barcode/></span><div><strong>구형 바코드 인식 개선</strong>
        기존에 인식하기 어려웠던 구형 라벨도 인식할 수 있어요.</div></li>
      <li><span><Zap/></span><div><strong>인식 속도 및 정확도 개선</strong>
        라벨의 기울기를 보정하고 등록번호를 더 빠르고 정확하게 읽어요.</div></li>
      </> : <>
      <li><span><FileSpreadsheet/></span><div><strong>입력 시트 열기</strong>
        ‘선반 집계’에서 구글 시트를 바로 열어 직접 입력하거나 복사한 결과를 붙여넣을 수 있어요.</div></li>
      <li><span><Copy/></span><div><strong>시트 복사 서식 수정</strong>
        붙여넣기 글꼴을 바로잡았어요.</div></li>
      <li><span><Zap/></span><div><strong>더 빠른 연속 스캔</strong>
        선명한 장면을 골라 읽어요.</div></li>
      <li><span><Barcode/></span><div><strong>바코드 인식 개선</strong>
        바코드와 등록번호를 대조해요.</div></li>
      <li><span><ScanText/></span><div><strong>숫자 5와 6 구분 강화</strong>
        숫자 모양을 다시 확인해요.</div></li></>}
    </ul>
    {openAndroidSheet
      ? <div className="scan-tip"><b>스캔 요령</b> 바코드와 바로 아래 등록번호가 한 화면에 들어오도록 비춰 주세요.</div>
      : <div className="scan-tip"><b>스캔 요령</b> 번호와 바코드를 0.5초 비춰요.</div>}
    {openAndroidSheet && <label className="release-opt-out">
      <input type="checkbox" onChange={toggleHidden}/>다시 보지 않기
    </label>}
    <button type="button" className="primary" onClick={close}>확인</button>
  </div>
}
