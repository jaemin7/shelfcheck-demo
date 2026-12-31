import { useLayoutEffect, useRef } from 'react'
import { Check, ChevronRight, CircleHelp, Library, Menu, ScanBarcode, X } from 'lucide-react'
import './menu.css'

export function MenuButton({ expanded, open }) {
  return <button type="button" className="menu-trigger" aria-label="메뉴 열기"
    aria-haspopup="dialog" aria-expanded={expanded} onClick={open}>
    <Menu aria-hidden="true"/>
  </button>
}

export function SideMenu({ close, help, registering, choose }) {
  const dialog = useRef(null)
  const start = useRef(null)

  useLayoutEffect(() => {
    const panel = dialog.current
    panel.showModal()
    return () => panel.close()
  }, [])

  // Limit the gesture to the open drawer. The camera and OS edges keep their own gestures.
  function startSwipe(event) {
    start.current = event.touches.length === 1 ? event.touches[0] : null
  }
  function endSwipe(event) {
    const from = start.current
    start.current = null
    if (!from || event.touches.length) return
    const to = event.changedTouches[0]
    const dx = to.clientX - from.clientX
    if (dx > 60 && dx > 1.5 * Math.abs(to.clientY - from.clientY)) close()
  }

  return <dialog ref={dialog} className="side-menu" aria-labelledby="side-menu-title"
    onCancel={close} onClick={event => { if (event.target === dialog.current) close() }}>
    <div className="side-menu-inner" onTouchStart={startSwipe} onTouchEnd={endSwipe}
      onTouchCancel={() => { start.current = null }}>
      <div className="side-menu-heading">
        <h2 id="side-menu-title">메뉴</h2>
        <button type="button" aria-label="메뉴 닫기" onClick={close}><X aria-hidden="true"/></button>
      </div>
      <nav aria-label="작업 메뉴">
        <button type="button" aria-current={!registering ? "page" : undefined} onClick={() => registering ? choose(false) : close()}>
          <ScanBarcode aria-hidden="true"/>도서 스캔{!registering && <Check aria-hidden="true"/>}
        </button>
        <button type="button" disabled={!choose} aria-current={registering ? "page" : undefined}
          onClick={() => registering ? close() : choose(true)}>
          <Library aria-hidden="true"/>선반 등록{!choose ? <span>준비 중</span> : registering && <Check aria-hidden="true"/>}
        </button>
      </nav>
      <div className="side-menu-footer">
        <button type="button" onClick={help}>
          <CircleHelp aria-hidden="true"/>사용 안내<ChevronRight aria-hidden="true"/>
        </button>
      </div>
    </div>
  </dialog>
}
