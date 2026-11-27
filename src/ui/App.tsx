import { Component, type ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { t } from '../i18n'
import { clearPlanNote, findGroup, undo, update, useStore } from '../model'
import { AddSheet } from './AddSheet'
import { refitAll } from './bits'
import { closeSheet, go, hideToast, useNav } from './nav'
import { Activity, Dock, GroupView, Groups, Welcome, You } from './screens'
import { ExpenseSheet, GroupSettings, SettleSheet, WhySheet } from './sheets'
import { JoinScreen, ShareSheet } from './sharing'
import { startSync } from '../sync/sync'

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
      : sheet.type === 'why' ? <WhySheet gid={sheet.gid} pid={sheet.pid} />
        : sheet.type === 'exp' ? <ExpenseSheet gid={sheet.gid} eid={sheet.eid} />
          : sheet.type === 'settle' ? <SettleSheet key={sheet.gid} gid={sheet.gid} />
            : sheet.type === 'share' ? <ShareSheet key={sheet.gid} gid={sheet.gid} />
            : <GroupSettings key={sheet.gid} gid={sheet.gid} />

  return (
    <div class={`app ${sheet ? 'sheet-open' : ''}`} ref={appRef}>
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
