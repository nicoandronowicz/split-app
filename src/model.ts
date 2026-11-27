import { get, set } from 'idb-keyval'
import { useEffect, useState } from 'preact/hooks'
import { balances, plan, type Cents, type Cur, type Expense, type Pid, type Settlement, type Transfer } from './money'

export type Person = { id: Pid; name: string; alias?: string }
export type Group = {
  id: string; name: string; icon?: string; cur: Cur; me: Pid; solo?: boolean
  people: Person[]; expenses: Expense[]; settlements: Settlement[]; at: number
  /** The settle-up plan as it was before the latest expense change, so we can show what moved. */
  planBefore?: Transfer[]; planReason?: string
}
export type LogEntry = {
  id: string; gid: string; kind: 'exp' | 'edit' | 'del' | 'pay' | 'new'
  by?: Pid; from?: Pid; to?: Pid; desc?: string; amount?: Cents; at: number
}
export type State = { v: 1; myName: string; defaultCur: Cur; groups: Group[]; log: LogEntry[] }

const KEY = 'split-state-v1'
const fresh = (): State => ({ v: 1, myName: '', defaultCur: 'USD', groups: [], log: [] })

let state: State = fresh()
let loaded = false
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export async function load() {
  try { const s = await get<State>(KEY); if (s && s.v === 1) state = s } catch { /* private mode: keep in memory */ }
  loaded = true
  emit()
}
let saveT: ReturnType<typeof setTimeout> | undefined
function persist() {
  clearTimeout(saveT)
  saveT = setTimeout(() => { set(KEY, state).catch(() => {}) }, 150)
}

export const getState = () => state
export function useStore(): { s: State; loaded: boolean } {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick(x => x + 1); subs.add(f); f(); return () => { subs.delete(f) } }, [])
  return { s: state, loaded }
}

/** Mutates a deep copy, saves, re-renders. Returns a snapshot that `restore` can undo to. */
export function update(fn: (s: State) => void): string {
  const snap = JSON.stringify(state)
  const next = JSON.parse(snap) as State
  fn(next)
  state = next
  persist(); emit()
  return snap
}
export function restore(snap: string) { state = JSON.parse(snap); persist(); emit() }

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3)

// ---------- derived ----------
export const findGroup = (s: State, id: string) => s.groups.find(g => g.id === id)
export const person = (g: Group, pid: Pid): Person => g.people.find(p => p.id === pid) || { id: pid, name: '?' }
export const nameOf = (g: Group, pid: Pid) => (pid === g.me ? 'You' : person(g, pid).name)
export const groupBalances = (g: Group) => balances(g.people.map(p => p.id), g.expenses, g.settlements, g.cur)
export const groupPlan = (g: Group) => plan(g.people.map(p => p.id), groupBalances(g))
export const groupTotal = (g: Group) => g.expenses.reduce((a, e) => a + e.amount, 0)
export const initials = (n: string) => n.replace(/[^\p{L} ]/gu, '').split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '·'

// ---------- dates ----------
export const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }
export const fmtDate = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export function dayBucket(at: number): 'Today' | 'Yesterday' | 'Earlier' {
  const d = new Date(at), n = new Date()
  const start = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
  return at >= start ? 'Today' : at >= start - 864e5 ? 'Yesterday' : (void d, 'Earlier')
}
export function ago(at: number) {
  const m = Math.round((Date.now() - at) / 6e4)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
export function groupDates(g: Group) {
  if (!g.expenses.length) return fmtDate(todayISO())
  const ds = g.expenses.map(e => e.date).sort()
  const a = fmtDate(ds[0]), b = fmtDate(ds[ds.length - 1])
  return a === b ? a : `${a} – ${b}`
}

// ---------- actions ----------
const log = (s: State, e: Omit<LogEntry, 'id' | 'at'>) => { s.log.push({ ...e, id: uid(), at: Date.now() }); if (s.log.length > 300) s.log.shift() }
const notePlan = (g: Group, reason: string) => { if (!g.planBefore) { g.planBefore = groupPlan(g); g.planReason = reason } }

export function saveExpense(gid: string, e: Expense, isEdit: boolean) {
  return update(s => {
    const g = findGroup(s, gid)!
    notePlan(g, `${e.desc} was ${isEdit ? 'edited' : 'added'}`)
    if (isEdit) { g.expenses = g.expenses.map(o => (o.id === e.id ? { ...e, by: o.by, at: o.at } : o)); log(s, { gid, kind: 'edit', by: g.me, desc: e.desc }) }
    else { g.expenses.push(e); log(s, { gid, kind: 'exp', by: g.me, desc: e.desc, amount: e.amount }) }
  })
}
/** An expense "on its own" becomes a small group of its own. */
export function createSoloGroup(g: Group, e: Expense) {
  return update(s => {
    s.groups.unshift({ ...g, expenses: [e] })
    log(s, { gid: g.id, kind: 'new', by: g.me, desc: g.name })
  })
}
export function deleteExpense(gid: string, eid: string) {
  return update(s => {
    const g = findGroup(s, gid)!, e = g.expenses.find(x => x.id === eid)!
    notePlan(g, `${e.desc} was deleted`)
    g.expenses = g.expenses.filter(x => x.id !== eid)
    log(s, { gid, kind: 'del', by: g.me, desc: e.desc })
  })
}
export function recordPayment(gid: string, from: Pid, to: Pid, amt: Cents) {
  return update(s => {
    const g = findGroup(s, gid)!
    g.settlements.push({ id: uid(), from, to, amt, date: todayISO(), at: Date.now() })
    log(s, { gid, kind: 'pay', from, to, amount: amt })
  })
}
export const clearPlanNote = (gid: string) => {
  const g = findGroup(state, gid)
  if (g?.planBefore) update(s => { const x = findGroup(s, gid)!; delete x.planBefore; delete x.planReason })
}
export function saveGroupSettings(gid: string, f: { name: string; icon: string; cur: Cur; people: Person[] }) {
  return update(s => {
    const g = findGroup(s, gid)!
    g.name = f.name.trim(); g.icon = f.icon || undefined
    if (!g.expenses.length) g.cur = f.cur
    g.people = f.people.filter(p => p.name.trim()).map(p => ({ ...p, name: p.name.trim() }))
  })
}
export const deleteGroup = (gid: string) => update(s => { s.groups = s.groups.filter(g => g.id !== gid) })
export const setMyName = (n: string) => update(s => {
  s.myName = n.trim()
  for (const g of s.groups) { const me = g.people.find(p => p.id === g.me); if (me) me.name = s.myName }
})
export const setDefaultCur = (c: Cur) => update(s => { s.defaultCur = c })
export const resetAll = () => update(s => { Object.assign(s, fresh()) })
