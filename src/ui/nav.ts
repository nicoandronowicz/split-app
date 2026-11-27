import { useEffect, useState } from 'preact/hooks'
import type { Cur, Pid } from '../money'
import type { Draft } from './draft'
import { parseJoin } from '../sync/sync'
import { getState } from '../model'

export type Route = { tab: 'groups' | 'activity' | 'you'; gid?: string; join?: { room: string; key: string } }
export type Sheet =
  | { type: 'add'; draft: Draft; step: 1 | 2 }
  | { type: 'why'; gid: string; pid: Pid; cur?: Cur }
  | { type: 'exp'; gid: string; eid: string }
  | { type: 'settle'; gid: string; cur?: Cur }
  | { type: 'gset'; gid: string }
  | { type: 'share'; gid: string }
export type Toast = { msg: string; snap?: string; after?: string; id: number }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '')
  if (h.startsWith('j/')) { const j = parseJoin(location.hash); if (j) return { tab: 'groups', join: j } }
  if (h.startsWith('g/')) { try { return { tab: 'groups', gid: decodeURIComponent(h.slice(2)) } } catch { return { tab: 'groups' } } }
  if (h === 'activity' || h === 'you') return { tab: h }
  return { tab: 'groups' }
}

let route: Route = parseHash()
let sheet: Sheet | null = null
let toast: Toast | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
addEventListener('hashchange', () => { route = parseHash(); sheet = null; emit() })

export function useNav() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick(x => x + 1); subs.add(f); f(); return () => { subs.delete(f) } }, [])
  return { route, sheet, toast }
}
export function go(r: Route, replace = false) {
  const h = r.gid ? `#/g/${encodeURIComponent(r.gid)}` : r.tab === 'groups' ? '#/' : `#/${r.tab}`
  if (replace) { history.replaceState(null, '', h); route = r; sheet = null; emit() }
  else if (location.hash !== h) location.hash = h
  else { route = r; emit() }
}
export function openSheet(s: Sheet) { sheet = s; emit() }
export const isSheetOpen = () => !!sheet
export function closeSheet() { sheet = null; emit() }
let tt: ReturnType<typeof setTimeout> | undefined
export function showToast(msg: string, snap?: string) {
  // `after` is the state right after the action, so undo can tell exactly what that action changed.
  toast = { msg, snap, after: snap ? JSON.stringify(getState()) : undefined, id: Date.now() }; emit()
  clearTimeout(tt); tt = setTimeout(() => { toast = null; emit() }, 5200)
}
export function hideToast() { toast = null; emit() }
