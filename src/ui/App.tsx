import { Component, type ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { t } from '../i18n'
import { clearPlanNote, findGroup, undo, update, useStore } from '../model'
import { AddSheet } from './AddSheet'
import { Ic, refitAll } from './bits'
import { closeSheet, go, hideToast, useNav } from './nav'
import { Activity, Dock, GroupView, Groups, Welcome, You } from './screens'
import { ExpenseSheet, GroupSettings, SettleSheet, WhySheet } from './sheets'
import { JoinScreen, ShareSheet } from './sharing'
import { startSync, syncAll } from '../sync/sync'

/** If a screen ever crashes, show a way out instead of a blank app. Data on the phone is untouched. */
class Boundary extends Component<{ children: ComponentChildren; onReset?: () => void }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  componentDidCatch(e: unknown) { console.error(e) }
  render() {
    if (!this.state.err) return this.props.children
    return <div class="body" style={{ marginTop: 0, paddingTop: 60, alignItems: 'center', textAlign: 'center' }}>
      <div style={{ fontWeight: 700, fontSize: 18 }}>{t('Something went wrong on this screen.')}</div>
      <p class="hint">{t('Your data is safe on this phone.')}</p>
      <button class="btn pri" onClick={() => { this.setState({ err: false }); closeSheet(); go({ tab: 'groups' }) }}>{t('Back to groups')}</button>
    </div>
  }
}

export function App() {
  const { s, loaded } = useStore()
  const { route, sheet, toast } = useNav()
  const appRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  const ptrRef = useRef<HTMLDivElement>(null)
  const lastSheet = useRef(sheet)

  // When the settle sheet closes, the "what changed" note has been seen.
  useEffect(() => {
    const prev = lastSheet.current
    if (prev && prev.type === 'settle' && prev !== sheet) clearPlanNote(prev.gid)
    lastSheet.current = sheet
  }, [sheet])
  useEffect(() => { viewRef.current?.scrollTo(0, 0) }, [route.tab, route.gid])
  useEffect(() => {
    const fonts = (document as any).fonts
    fonts?.ready?.then(refitAll)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeSheet() }
    addEventListener('keydown', onKey); addEventListener('resize', refitAll)
    // Focusing a field mid-animation makes browsers scroll clipped containers; keep them pinned.
    const pin = () => appRef.current?.querySelectorAll<HTMLElement>('.sheet').forEach(el => { if (el.scrollTop) el.scrollTop = 0 })
    const a = appRef.current
    const pinApp = () => { if (a && a.scrollTop) a.scrollTop = 0; pin() }
    a?.addEventListener('scroll', pinApp, true)
    a?.addEventListener('focusin', () => { pinApp(); requestAnimationFrame(pinApp) })
    // iOS scrolls the whole page to show a focused field and sometimes leaves it there after the
    // keyboard closes, so the fixed layout ends up shifted. Put it back once no field has focus.
    const typing = () => { const el = document.activeElement; return !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) }
    const unshift = () => { if (!typing() && (scrollY || scrollX)) scrollTo(0, 0) }
    a?.addEventListener('focusout', () => setTimeout(unshift, 80))
    const vv = window.visualViewport
    const onVV = () => { if (vv && vv.height >= innerHeight - 1) unshift() }
    vv?.addEventListener('resize', onVV)
    return () => { removeEventListener('keydown', onKey); removeEventListener('resize', refitAll); vv?.removeEventListener('resize', onVV) }
  }, [])
  useEffect(() => { document.documentElement.classList.toggle('sheet-open', !!sheet) }, [sheet])
  useEffect(() => {
    // iOS 26 Home Screen app: the page comes up short of the screen (see styles.css, ios-short).
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone
    // innerHeight can report the full screen while fixed layout is still short, so measure a probe.
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;top:0;bottom:0;width:1px;visibility:hidden;pointer-events:none'
    document.body.appendChild(probe)
    const check = () => {
      const portrait = innerHeight > innerWidth
      const screenH = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width)
      const kb = window.visualViewport && window.visualViewport.height < innerHeight - 1 // keyboard open: leave as is
      const h = Math.min(innerHeight, probe.getBoundingClientRect().height)
      if (!kb) document.documentElement.classList.toggle('ios-short', !!standalone && screenH - h > 20)
    }
    check(); addEventListener('resize', check)
    return () => removeEventListener('resize', check)
  }, [])

  useEffect(() => { if (loaded) startSync() }, [loaded])
  usePullToRefresh(viewRef, ptrRef, !!sheet, loaded && !!s.myName && !route.join)
  useSwipeAway(appRef, loaded && !!s.myName && !route.join)
  if (!loaded) return <div class="app" />
  if (route.join) return <div class="app" ref={appRef}><JoinScreen key={route.join.room} room={route.join.room} keyStr={route.join.key} /><div class={`toast ${toast ? 'show' : ''}`} role="status">{toast?.msg}</div></div>
  if (!s.myName) return (
    <div class="app" ref={appRef}><div class="view"><Welcome onDone={(name, cur) => update(x => { x.myName = name; x.defaultCur = cur })} /></div></div>
  )

  const g = route.gid ? findGroup(s, route.gid) : undefined
  if (route.gid && !g) { setTimeout(() => go({ tab: 'groups' })); }
  const view = g ? <GroupView g={g} /> : route.tab === 'activity' ? <Activity s={s} /> : route.tab === 'you' ? <You s={s} /> : <Groups s={s} />

  const sheetEl = !sheet ? null
    : sheet.type === 'add' ? <AddSheet key={JSON.stringify([sheet.draft.gid, sheet.draft.editId, sheet.step])} init={sheet.draft} step={sheet.step} />
      : sheet.type === 'why' ? <WhySheet gid={sheet.gid} pid={sheet.pid} cur={sheet.cur} />
        : sheet.type === 'exp' ? <ExpenseSheet gid={sheet.gid} eid={sheet.eid} />
          : sheet.type === 'settle' ? <SettleSheet key={sheet.gid + (sheet.cur ?? '')} gid={sheet.gid} cur={sheet.cur} />
            : sheet.type === 'share' ? <ShareSheet key={sheet.gid} gid={sheet.gid} />
            : <GroupSettings key={sheet.gid} gid={sheet.gid} />

  return (
    <div class={`app ${sheet ? 'sheet-open' : ''}`} ref={appRef}>
      <div class="ptr" ref={ptrRef} aria-hidden="true"><Ic n="refresh" /></div>
      <div class="view" ref={viewRef}><Boundary key={route.gid || route.tab}>{view}</Boundary></div>
      <div class="fade-b" />
      <Dock route={route} />
      <div class="dim" onClick={closeSheet} />
      <div class="sheet" role="dialog" aria-modal="true" aria-hidden={!sheet}><Boundary key={sheet ? sheet.type : 'none'}>{sheetEl}</Boundary></div>
      <div class={`toast ${toast ? 'show' : ''}`} role="status" aria-live="polite">
        {toast && <><span class="tx">{toast.msg}</span>{toast.snap && <button onClick={() => { undo(toast.snap!, toast.after!); hideToast(); closeSheet() }}>{t('Undo')}</button>}</>}
      </div>
    </div>
  )
}

/**
 * Pull down at the top of a screen to refresh: fetches changes for shared groups and checks for a
 * new version of the app. Everything else already lives on the phone, so there is nothing to reload.
 */
function usePullToRefresh(view: { current: HTMLDivElement | null }, ind: { current: HTMLDivElement | null }, off: boolean, ready: boolean) {
  const offRef = useRef(off); offRef.current = off
  useEffect(() => {
    const v = view.current, el = ind.current
    if (!v || !el) return
    const MAX = 110, TRIGGER = 70
    let y0: number | null = null, d = 0, busy = false
    const show = (dist: number, anim = false) => {
      el.style.transition = anim ? 'transform .25s, opacity .25s' : 'none'
      el.style.opacity = String(Math.min(1, dist / TRIGGER))
      el.style.transform = `translateY(${dist - 50}px) rotate(${dist * 3}deg)`
    }
    const start = (e: TouchEvent) => { y0 = !busy && !offRef.current && v.scrollTop <= 0 ? e.touches[0].clientY : null; d = 0 }
    const move = (e: TouchEvent) => {
      if (y0 === null) return
      const dy = e.touches[0].clientY - y0
      if (dy <= 0 || v.scrollTop > 0) { if (d) show(0); d = 0; return }
      d = Math.min(MAX, dy * 0.5); show(d)
    }
    const end = async () => {
      if (y0 === null) return
      y0 = null
      if (d < TRIGGER) { show(0, true); return }
      busy = true; show(TRIGGER, true); el.classList.add('go')
      const reg = navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {})
      await Promise.all([syncAll().catch(() => {}), reg, new Promise(r => setTimeout(r, 700))])
      el.classList.remove('go'); show(0, true); busy = false
    }
    v.addEventListener('touchstart', start, { passive: true })
    v.addEventListener('touchmove', move, { passive: true })
    v.addEventListener('touchend', end); v.addEventListener('touchcancel', end)
    return () => { v.removeEventListener('touchstart', start); v.removeEventListener('touchmove', move); v.removeEventListener('touchend', end); v.removeEventListener('touchcancel', end) }
  }, [ready])
}

/**
 * Swipe to dismiss: the "Added …" toast goes with a swipe sideways or down; a sheet closes when it's
 * dragged down from its top strip (the handle and title), so scrolling inside it never closes it.
 */
function useSwipeAway(app: { current: HTMLDivElement | null }, ready: boolean) {
  useEffect(() => {
    const a = app.current
    if (!a) return
    let el: HTMLElement | null = null, kind: 'toast' | 'sheet' | null = null, x0 = 0, y0 = 0, dx = 0, dy = 0
    const start = (e: TouchEvent) => {
      const tgt = e.target as HTMLElement, p = e.touches[0]
      el = null; kind = null; dx = dy = 0; x0 = p.clientX; y0 = p.clientY
      const toast = tgt.closest<HTMLElement>('.toast.show')
      if (toast && !tgt.closest('button')) { el = toast; kind = 'toast'; return }
      const sh = tgt.closest<HTMLElement>('.sheet')
      if (sh && a.classList.contains('sheet-open') && p.clientY - sh.getBoundingClientRect().top < 90) { el = sh; kind = 'sheet' }
    }
    const move = (e: TouchEvent) => {
      if (!el) return
      const p = e.touches[0]; dx = p.clientX - x0; dy = p.clientY - y0
      el.style.transition = 'none'
      if (kind === 'toast') el.style.transform = Math.abs(dx) > Math.abs(dy) ? `translateX(${dx}px)` : `translateY(${Math.max(0, dy)}px)`
      else el.style.transform = `translateY(${Math.max(0, dy)}px)`
    }
    const end = () => {
      if (!el) return
      const node = el; el = null
      const gone = kind === 'toast' ? Math.abs(dx) > 70 || dy > 40 : dy > 110
      node.style.transition = 'transform .25s, opacity .25s'
      if (!gone) { node.style.transform = ''; return }
      if (kind === 'toast') { node.style.transform = Math.abs(dx) > 70 ? `translateX(${dx > 0 ? 120 : -120}%)` : 'translateY(150%)'; node.style.opacity = '0'; hideToast() }
      else { node.style.transform = 'translateY(105%)'; closeSheet() }
      setTimeout(() => { node.style.transition = ''; node.style.transform = ''; node.style.opacity = '' }, 350)
    }
    a.addEventListener('touchstart', start, { passive: true })
    a.addEventListener('touchmove', move, { passive: true })
    a.addEventListener('touchend', end); a.addEventListener('touchcancel', end)
    return () => { a.removeEventListener('touchstart', start); a.removeEventListener('touchmove', move); a.removeEventListener('touchend', end); a.removeEventListener('touchcancel', end) }
  }, [ready])
}
