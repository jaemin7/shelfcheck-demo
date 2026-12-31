import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, LoaderCircle, Pause, Zap, ZapOff, Volume2, VolumeX } from 'lucide-react'
import { decode, warmup } from './decoder.js'
import { hasNativeCamera, connectPreview, sendCamera } from './native.js'
import { readPrintedCode, warmOcr } from './ocr.js'
import { createLengthWarningTracker } from './iosLength.js'
import { trackBooks, kinds } from './domain.js'
import { capture, applyZoom, focus, focusOnNumber } from './camera.js'
import { scanBudget, scanDelay } from './scanTiming.js'
import { isAppleWeb } from './work.js'
import { frameSampler } from './frameChoice.js'
import book from './book.svg'

// WebView callbacks are global. Never reuse an ID when switching work screens.
let nativeSession = 0
export const lengthMessage = '등록번호를 확인해 주세요. 영문 1자 뒤에 숫자 6자리가 있어야 해요.'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function mediaProblem(error) {
  if (error.name === 'NotAllowedError') return '카메라 권한을 허용한 뒤 다시 시도해 주세요.'
  if (error.name === 'NotFoundError') return '연결된 카메라가 없습니다. 아래에 등록번호를 입력해 주세요.'
  if (error.name === 'NotReadableError') return '카메라를 사용하는 다른 앱을 닫은 뒤 다시 시도해 주세요.'
  return error.message || '카메라를 열 수 없습니다. 직접 입력을 이용해 주세요.'
}

export default function Scanner({ books, paused, onRead, result, registrationResult }) {
  const video = useRef(null)
  // React clears the video ref before effect cleanup when switching tasks.
  const cameraStream = useRef(null)
  const surface = useRef(null)
  const disconnect = useRef(null)
  const tracker = useRef(trackBooks())
  const [zoom, setZoom] = useState(1)
  const [digital, setDigital] = useState(1)
  const [adjusting, setAdjusting] = useState(false)
  const [state, setState] = useState('off')
  const [problem, setProblem] = useState('')
  const [hint, setHint] = useState('')
  const [lengthWarning, setLengthWarning] = useState(false)
  const warningTimer = useRef()
  const [inFrame, setInFrame] = useState('')
  // Losing the printed number re-arms the tracker without dismissing the last decision.
  const confirmed = result?.book
  const [light, setLight] = useState(null)
  const [sound, setSound] = useState(false)
  const audio = useRef(null)
  const current = useRef({})
  const running = state === 'live'
  const opening = state === 'opening'
  current.current = { paused: paused || adjusting, onRead, sound, books }
  const epoch = useRef(0)

  function clearWarning() {
    clearTimeout(warningTimer.current)
    warningTimer.current = undefined
    setLengthWarning(false)
  }

  function showLengthWarning() {
    clearTimeout(warningTimer.current)
    setLengthWarning(true)
    warningTimer.current = setTimeout(clearWarning, 2200)
  }

  function stop(message = '') {
    clearWarning()
    epoch.current++
    disconnect.current?.()
    disconnect.current = null
    cameraStream.current?.getTracks().forEach(track => {
      track.onended = null
      track.stop()
    })
    cameraStream.current = null
    if (video.current) video.current.srcObject = null
    setState('off')
    setProblem(message)
    setLight(null)
    setDigital(1)
    setZoom(1)
    setAdjusting(false)
    tracker.current = trackBooks()
    setInFrame('')
    setHint('')
  }

  useEffect(() => {
    const hide = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', hide)
      stop()
      audio.current?.close()
    }
  }, [])

  function feedback() {
    navigator.vibrate?.(55)
    const ctx = audio.current
    if (!current.current.sound || !ctx) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 910
    gain.gain.value = 0.07
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.1)
  }

  function toggleSound() {
    if (!sound) {
      const Context = window.AudioContext || window.webkitAudioContext
      if (!Context) return
      audio.current ??= new Context()
      audio.current.resume().catch(() => {})
    }
    setSound(!sound)
  }

  function accept(codes, hasRegion = false, check = '', ambiguous = false) {
    if (current.current.paused || !current.current.books) return
    const outcome = tracker.current(codes, performance.now(), current.current.books, check, ambiguous)
    setInFrame(outcome.shown || '')
    if (outcome.fresh) {
      current.current.onRead(outcome.fresh)
      feedback()
    }
    setHint(outcome.mismatch ? '번호가 다르게 읽혀 다시 확인 중이에요'
      : outcome.conflict ? '한 번에 한 권만 비춰 주세요'
      : outcome.checking || (hasRegion && !outcome.shown) ? '등록번호 확인 중…' : '')
    return outcome
  }

  function startNative() {
    const session = ++nativeSession
    epoch.current = session
    setProblem('')
    setState('opening')
    const timeout = setTimeout(() => {
      if (epoch.current === session) stop('카메라를 다시 켜 주세요.')
    }, 30000)
    try {
      const detach = connectPreview(surface.current, session, event => {
        if (session !== epoch.current) return
        if (event.type === 'ready') {
          clearTimeout(timeout)
          setLight(event.torch ? false : null)
          setState('live')
        } else if (event.type === 'frame' && Array.isArray(event.codes)) {
          // A warning has no code. It must never become a candidate or trigger feedback.
          if (!current.current.paused && event.lengthWarning === true && !event.codes.length) {
            showLengthWarning()
          } else if (warningTimer.current && event.codes.length) clearWarning()
          accept(event.codes, false, event.check)
        } else if (event.type === 'error') {
          stop(event.message || '인식기를 다시 켜 주세요.')
        } else if (event.type === 'stopped') stop()
      })
      disconnect.current = () => { clearTimeout(timeout); detach() }
    } catch {
      clearTimeout(timeout)
      stop('카메라를 연결하지 못했습니다. 앱을 다시 열어 주세요.')
    }
  }

  async function start() {
    if (hasNativeCamera) return startNative()
    if (!navigator.mediaDevices?.getUserMedia) {
      stop('앱 또는 HTTPS 주소에서 카메라를 열어 주세요.')
      return
    }
    const token = ++epoch.current
    setProblem('')
    setState('opening')
    // Load local models during permission/stream negotiation.
    warmOcr().catch(() => {})
    warmup().catch(() => {})
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      if (epoch.current !== token || !video.current) {
        stream.getTracks().forEach(t => t.stop())
        return
      }
      cameraStream.current = stream
      const track = stream.getVideoTracks()[0]
      track.onended = () => { if (epoch.current === token) stop('카메라 연결이 끊겼습니다.') }
      const caps = track.getCapabilities?.()
      if (caps?.torch) setLight(false)
      focus(track)
      video.current.srcObject = stream
      await Promise.race([video.current.play(), wait(10000).then(() => { throw new Error('카메라 연결이 지연돼요. 다시 시도해 주세요.') })])
      if (epoch.current === token) setState('live')
    } catch (error) {
      if (epoch.current === token) stop(mediaProblem(error))
    }
  }

  useEffect(() => {
    setInFrame('')
    if (paused || !running) clearWarning()
    if (hasNativeCamera) {
      if (running) sendCamera(paused ? 'pause' : 'resume', epoch.current)
      return
    }
    if (!running || paused || adjusting) return
    let cancelled = false
    const el = video.current
    const canvas = document.createElement('canvas')
    const token = epoch.current
    const ended = () => cancelled || token !== epoch.current || current.current.paused
    const sampler = isAppleWeb() ? frameSampler(el, () => capture(el, canvas, digital), ended) : null
    async function scan() {
      setHint('인식 준비 중…')
      await Promise.all([warmOcr(), warmup()])
      let previous = -1
      let lastFrameAt = performance.now()
      let unreadSince = 0
      let lastRefocus = 0
      const budget = scanBudget()
      const lengthTracker = createLengthWarningTracker()
      let seeking = true, hadRegion = false
      // One decode at a time. When seeking, compare at most two exposures.
      while (!ended()) {
        if (el.readyState < 2 || el.currentTime === previous || !el.clientWidth || !el.videoWidth) {
          if (performance.now() - lastFrameAt > 10000) throw new Error('카메라 영상이 멈췄어요. 다시 시도해 주세요.')
          await wait(el.readyState < 2 ? 45 : 12)
          continue
        }
        previous = el.currentTime
        const started = performance.now()
        lastFrameAt = started
        const latest = capture(el, canvas, digital)
        const frame = sampler?.choose(latest, started) ?? latest
        const {width, height} = frame
        if (seeking) sampler?.start(started, hadRegion)
        const { lines, corners, ambiguous, check } = await decode(frame)
        if (ended()) return
        const deadline = started + budget({check, corners}, started)
        const stale = () => ended() || performance.now() >= deadline
        let printed = null
        for (const line of lines) {
          const read = await readPrintedCode(line.image, undefined, check, stale, lengthTracker.observe)
          if (ended()) return
          if (read) {
            printed = read
            if (!check || check === read) break
          }
          // Avoid spending a long time on an old frame when a book moves.
          if (stale()) break
        }
        if (lengthTracker.finish(printed, check, ambiguous, performance.now())) showLengthWarning()
        else if (warningTimer.current && (printed || check || ambiguous)) clearWarning()
        const outcome = accept(printed ? [printed] : [], !!corners, check, ambiguous)
        hadRegion = !!corners
        seeking = !outcome?.shown && !outcome?.conflict && !outcome?.checking
        if (!seeking) sampler?.reset()
        if (!corners || printed) unreadSince = 0
        else {
          unreadSince ||= started
          // Re-target only on a persistent unread label, without pulsing the lens every frame.
          if (started - unreadSince > 400 && started - lastRefocus > 1800) {
            focusOnNumber(el, digital, corners, width, height)
            lastRefocus = started
          }
        }
        await wait(scanDelay(performance.now()-started, !!corners, printed && outcome?.shown === printed))
      }
    }
    scan().catch(error => { if (!ended()) stop(mediaProblem(error)) })
    return () => { cancelled = true; sampler?.reset() }
  }, [running, paused, adjusting, digital])

  async function changeZoom() {
    const next = zoom === 1 ? 1.5 : zoom === 1.5 ? 2 : 1
    if (hasNativeCamera) {
      sendCamera('zoom', epoch.current, {value: next})
      setZoom(next)
      return
    }
    const track = video.current?.srcObject?.getVideoTracks()[0]
    if (!track || adjusting) return
    const token = epoch.current
    setAdjusting(true)
    const software = await applyZoom(track, next)
    if (token !== epoch.current) return
    setZoom(next)
    setDigital(software)
    setAdjusting(false)
  }

  async function torch() {
    if (hasNativeCamera) {
      sendCamera('torch', epoch.current, {value: !light})
      setLight(!light)
      return
    }
    try {
      await video.current.srcObject.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !light }] })
      setLight(!light)
    } catch { setLight(null) }
  }

  return <div ref={surface} className={'scanner ' + (running || opening ? 'active' : '')}>
    <video ref={video} style={{ transform:'scale(' + digital + ')' }} muted playsInline autoPlay aria-label="실시간 등록번호 인식 화면" />
    <div className="scanner-tools">
      <span className="scan-state"><i/>{opening ? '연결 중' : running ? (paused ? '일시 정지' : '인식 중') : '스캔 대기'}</span>
      <div>
        {running && <button type="button" className="zoom" onClick={changeZoom} disabled={adjusting}
          aria-label={'카메라 확대 ' + zoom + '배'}>{zoom}×</button>}
        {light !== null && <button type="button" aria-label={light ? '조명 끄기' : '조명 켜기'} onClick={torch}>{light ? <Zap/> : <ZapOff/>}</button>}
        <button type="button" aria-label={sound ? '인식음 끄기' : '인식음 켜기'} title={sound ? '인식음 끄기' : '인식음 켜기'} onClick={toggleSound}>{sound ? <Volume2/> : <VolumeX/>}</button>
        {(running || opening) && <button type="button" className="stop" onClick={() => stop()}><Pause size={15} fill="currentColor"/> 정지</button>}
      </div>
    </div>
    {running ? <>
      <div className="target brackets" aria-hidden="true"><i/><i/><i/><i/></div>
      {(confirmed || registrationResult) && hint && !lengthWarning && !paused && !inFrame && <span className="reading-note">{hint}</span>}
      {lengthWarning && !paused ? <div role="alert" className="live-hint length-warning">{lengthMessage}</div>
        : registrationResult ? <div className="live-hint live-result">
        <span>{registrationResult.duplicate ? '이미 등록됨' : '등록됨'}</span>
        <span className="code">{registrationResult.code}</span>
      </div> : confirmed ? <div className={'live-hint live-result ' + confirmed.kind}>
        <span>{kinds[confirmed.kind]}</span>
        <span className="code">{confirmed.code}</span>
        {inFrame !== confirmed.code ? <small>최근 판정</small> : result.duplicate && <small>이미 집계됨</small>}
      </div> : <div className="live-hint">{paused ? '인식 일시 정지' : hint || '인쇄된 등록번호를 비춰 주세요'}</div>}
    </> : <div className="camera-idle">
      <div className="illustration brackets"><i/><i/><i/><i/>
        <img src={book} alt="" draggable="false" />
      </div>
      <p className={problem ? 'cam-error' : ''} role="status">{problem || '책에 적힌 등록번호를 비추면 자동으로 인식해요'}</p>
      <button type="button" className="start" onClick={start} disabled={!books || opening}>
        {opening ? <LoaderCircle className="spin"/> : problem ? <CameraOff/> : <Camera/>}
        {opening ? '카메라 연결 중' : problem ? '다시 시도' : '카메라 켜기'}
      </button>
    </div>}
  </div>
}
