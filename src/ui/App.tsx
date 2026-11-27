import { useEffect, useRef } from 'preact/hooks'
import { clearPlanNote, findGroup, restore, update, useStore } from '../model'
import { AddSheet } from './AddSheet'
import { refitAll } from './bits'
import { closeSheet, go, hideToast, useNav } from './nav'
import { Activity, Dock, GroupView, Groups, Welcome, You } from './screens'
import { ExpenseSheet, GroupSettings, SettleSheet, WhySheet } from './sheets'
import { JoinScreen, ShareSheet } from './sharing'
import { startSync } from '../sync/sync'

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
    return () => { removeEventListener('keydown', onKey); removeEventListener('resize', refitAll) }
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
      <div class="view" ref={viewRef}>{view}</div>
      <div class="fade-b" />
      <Dock route={route} />
      <div class="dim" onClick={closeSheet} />
      <div class="sheet" role="dialog" aria-modal="true" aria-hidden={!sheet}>{sheetEl}</div>
      <div class={`toast ${toast ? 'show' : ''}`} role="status" aria-live="polite">
        {toast && <><span class="tx">{toast.msg}</span>{toast.snap && <button onClick={() => { restore(toast.snap!); hideToast(); closeSheet() }}>Undo</button>}</>}
      </div>
    </div>
  )
}
