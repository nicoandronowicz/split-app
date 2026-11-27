import { useEffect, useState } from 'preact/hooks'
import type { Pid } from '../money'
import type { Draft } from './draft'

export type Route = { tab: 'groups' | 'activity' | 'you'; gid?: string }
export type Sheet =
  | { type: 'add'; draft: Draft; step: 1 | 2 }
  | { type: 'why'; gid: string; pid: Pid }
  | { type: 'exp'; gid: string; eid: string }
  | { type: 'settle'; gid: string }
  | { type: 'gset'; gid: string }
export type Toast = { msg: string; snap?: string; id: number }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '')
  if (h.startsWith('g/')) return { tab: 'groups', gid: decodeURIComponent(h.slice(2)) }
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
export function go(r: Route) {
  const h = r.gid ? `#/g/${encodeURIComponent(r.gid)}` : r.tab === 'groups' ? '#/' : `#/${r.tab}`
  if (location.hash !== h) location.hash = h
  else { route = r; emit() }
}
export function openSheet(s: Sheet) { sheet = s; emit() }
export function closeSheet() { sheet = null; emit() }
let tt: ReturnType<typeof setTimeout> | undefined
export function showToast(msg: string, snap?: string) {
  toast = { msg, snap, id: Date.now() }; emit()
  clearTimeout(tt); tt = setTimeout(() => { toast = null; emit() }, 5200)
}
export function hideToast() { toast = null; emit() }
