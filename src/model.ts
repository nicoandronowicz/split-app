/* eslint-disable @typescript-eslint/no-explicit-any */
import { get, set } from 'idb-keyval'
import { useEffect, useState } from 'preact/hooks'
import { balances, plan, type Cents, type Cur, type Expense, type Pid, type Settlement, type Transfer } from './money'
import type { Env, Op, Shared } from './sync/ops'
import { applyLang, locale, t, type LangPref } from './i18n'

export type Person = { id: Pid; name: string; alias?: string }
export type Group = {
  id: string; name: string; icon?: string; cur: Cur; me: Pid; solo?: boolean
  people: Person[]; expenses: Expense[]; settlements: Settlement[]; at: number
  /** The settle-up plan as it was before the latest expense change, so we can show what moved.
   *  `planBefore` is for the group's currency; `planBeforeBy` has every currency the group uses. */
  planBefore?: Transfer[]; planBeforeBy?: Partial<Record<Cur, Transfer[]>>; planReason?: PlanReason
  claims?: Record<Pid, string>
  /** Present once the group is shared by link. */
  sync?: SyncInfo
}
/** Why the settle-up plan changed. `who` is a name, or absent when it was me. */
export type PlanReason = { kind: 'added' | 'edited' | 'deleted'; desc: string; who?: string } | string
export type SyncInfo = {
  room: string; key: string
  seq: number          // last server op applied
  base: Shared         // the group as the server log has it, up to `seq`
  outbox: (Env & { sent?: boolean })[]  // my changes not yet seen back from the server
  lastOk?: number; error?: string
  /** The server says this room is gone or the link is wrong: stop polling. */
  dead?: boolean
}
export type LogEntry = {
  id: string; gid: string; kind: 'exp' | 'edit' | 'del' | 'pay' | 'new' | 'join'
  by?: Pid; name?: string; from?: Pid; to?: Pid; desc?: string; amount?: Cents; cur?: Cur; at: number
}
export type State = { v: 1; myName: string; defaultCur: Cur; groups: Group[]; log: LogEntry[]; deviceId: string; lang?: LangPref }

const KEY = 'split-state-v1'
const fresh = (): State => ({ v: 1, myName: '', defaultCur: 'USD', groups: [], log: [], deviceId: uid() + uid() })

let state: State = fresh()
let loaded = false
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export async function load() {
  try { const s = await get<State>(KEY); if (s && s.v === 1) state = { ...s, deviceId: s.deviceId || uid() + uid() } } catch { /* private mode: keep in memory */ }
  applyLang(state.lang)
  loaded = true
  emit()
}
let saveT: ReturnType<typeof setTimeout> | undefined
function persist() {
  clearTimeout(saveT)
  saveT = setTimeout(flush, 150)
}
/** Write right away. Called when the app goes to the background, since iOS may kill it any moment after. */
export function flush() { clearTimeout(saveT); saveT = undefined; set(KEY, state).catch(() => {}) }
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
  addEventListener('pagehide', flush)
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
  // fn may have read balances mid-change (notePlan does, before it adds or removes an expense),
  // which would cache numbers for a group that then changed. Drop those so screens recompute.
  for (const g of next.groups) { balMemo.delete(g); planMemo.delete(g); viewMemo.delete(g) }
  state = next
  persist(); emit()
  return snap
}
/**
 * Undo. For groups on this phone only, the old copy simply comes back. For shared groups we never
 * rewind sync state: we work out what the action changed (before vs after) and send the reverse as
 * new changes, so the undo reaches everyone and nobody else's edits are lost.
 */
export function undo(before: string, after: string) {
  const B = JSON.parse(before) as State, A = JSON.parse(after) as State
  update(s => {
    const groups: Group[] = []
    for (const cur of s.groups) {
      const a = A.groups.find(g => g.id === cur.id), b = B.groups.find(g => g.id === cur.id)
      if (!a) { groups.push(cur); continue }                       // appeared after the action: keep
      if (!b) { if (cur.sync) groups.push(cur); continue }         // created by the action: drop
      if (!cur.sync) { groups.push(b); continue }
      revertShared(s, cur, b, a); groups.push(cur)
    }
    for (const b of B.groups) if (!A.groups.some(g => g.id === b.id) && !s.groups.some(g => g.id === b.id)) groups.push(b) // deleted by the action
    s.groups = B.groups.map(b => groups.find(g => g.id === b.id)).filter(Boolean).concat(groups.filter(g => !B.groups.some(b => b.id === g.id))) as Group[]
    const newLog = new Set(A.log.map(l => l.id)); B.log.forEach(l => newLog.delete(l.id))
    s.log = s.log.filter(l => !newLog.has(l.id))
  })
}
function revertShared(s: State, cur: Group, b: Group, a: Group) {
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
  for (const [list, op, del] of [['expenses', 'exp', 'expDel'], ['settlements', 'pay', 'payDel']] as const) {
    const bl = b[list] as { id: string }[], al = a[list] as { id: string }[]
    const ids = new Set([...bl, ...al].map(x => x.id))
    for (const id of ids) {
      const bx = bl.find(x => x.id === id), ax = al.find(x => x.id === id)
      if (same(bx, ax)) continue
      const curList = cur[list] as { id: string }[]
      if (bx) { (cur as any)[list] = curList.some(x => x.id === id) ? curList.map(x => (x.id === id ? bx : x)) : [...curList, bx]; queue(s, cur, op === 'exp' ? { t: 'exp', e: bx as Expense } : { t: 'pay', s: bx as Settlement }) }
      else { (cur as any)[list] = curList.filter(x => x.id !== id); queue(s, cur, del === 'expDel' ? { t: 'expDel', id } : { t: 'payDel', id }) }
    }
  }
  for (const bp of b.people) { const ap = a.people.find(p => p.id === bp.id); if (ap && ap.name !== bp.name) { cur.people = cur.people.map(p => (p.id === bp.id ? bp : p)); queue(s, cur, { t: 'person', p: bp }) } }
  for (const ap of a.people) if (!b.people.some(p => p.id === ap.id)) { cur.people = cur.people.filter(p => p.id !== ap.id); queue(s, cur, { t: 'personDel', id: ap.id }) }
  for (const bp of b.people) if (!a.people.some(p => p.id === bp.id) && !cur.people.some(p => p.id === bp.id)) { cur.people.push(bp); queue(s, cur, { t: 'person', p: bp }) }
  if (a.name !== b.name || a.icon !== b.icon) { cur.name = b.name; cur.icon = b.icon; queue(s, cur, { t: 'meta', name: b.name, icon: b.icon, cur: cur.cur }) }
}
/** Old-style full restore, only for state that has no shared groups (kept for safety). */
export function restore(snap: string) { state = JSON.parse(snap); persist(); emit() }

export function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } }
export function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3) }

// ---------- derived ----------
export const findGroup = (s: State, id: string) => s.groups.find(g => g.id === id)
export const person = (g: Group, pid: Pid): Person => g.people.find(p => p.id === pid) || { id: pid, name: '?' }
export const nameOf = (g: Group, pid: Pid) => (pid === g.me ? t('You') : person(g, pid).name)
// Balances and plans are recomputed a lot while rendering; cache them per group object.
const balMemo = new WeakMap<Group, Record<Pid, Cents>>(), planMemo = new WeakMap<Group, Transfer[]>()
export const groupBalances = (g: Group) => {
  let b = balMemo.get(g)
  if (!b) { b = balances(g.people.map(p => p.id), g.expenses, g.settlements, g.cur); balMemo.set(g, b) }
  return b
}
/** Includes anyone who still has a balance even if they were removed from the people list. */
export const groupPlan = (g: Group) => {
  let p = planMemo.get(g)
  if (!p) { const b = groupBalances(g); const order = g.people.map(x => x.id); for (const k in b) if (!order.includes(k)) order.push(k); p = plan(order, b); planMemo.set(g, p) }
  return p
}
/** Total of the expenses in the group's own currency (a currency view only holds its own). */
export const groupTotal = (g: Group) => g.expenses.reduce((a, e) => a + (expCur(g, e) === g.cur ? e.amount : 0), 0)

// ---------- currencies ----------
// A group can mix currencies. Debts are kept apart per currency, never converted: each currency is
// worked out as its own small group (a "view"), so balances, plans and receipts reuse the same math.
export const expCur = (g: Group, x: { cur?: Cur }): Cur => x.cur ?? g.cur
/** Currencies in use, the group's own first. */
export function groupCurs(g: Group): Cur[] {
  const out: Cur[] = [g.cur]
  for (const x of [...g.expenses, ...g.settlements]) { const c = expCur(g, x); if (!out.includes(c)) out.push(c) }
  return out
}
const viewMemo = new WeakMap<Group, Map<Cur, Group>>()
/** The group as if it only had `cur`. With a single currency that's the group itself. */
export function inCur(g: Group, cur: Cur): Group {
  if (cur === g.cur && !g.expenses.some(e => e.cur && e.cur !== g.cur) && !g.settlements.some(x => x.cur && x.cur !== g.cur)) return g
  let m = viewMemo.get(g)
  if (!m) { m = new Map(); viewMemo.set(g, m) }
  let v = m.get(cur)
  if (!v) {
    const before = cur === g.cur ? g.planBefore : g.planBeforeBy ? g.planBeforeBy[cur] ?? [] : undefined
    v = { ...g, cur, expenses: g.expenses.filter(e => expCur(g, e) === cur), settlements: g.settlements.filter(x => expCur(g, x) === cur), planBefore: before, planBeforeBy: undefined }
    m.set(cur, v)
  }
  return v
}
/** My balance in each currency, only the ones that aren't zero. */
export const myBalances = (g: Group): [Cur, Cents][] =>
  groupCurs(g).map(c => [c, groupBalances(inCur(g, c))[g.me] || 0] as [Cur, Cents]).filter(([, v]) => v)
export const initials = (n: string) => n.replace(/[^\p{L} ]/gu, '').split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '·'

// ---------- dates ----------
export const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }
export const fmtDate = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
export function dayBucket(at: number): 'Today' | 'Yesterday' | 'Earlier' {
  const d = new Date(at), n = new Date()
  const start = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
  return at >= start ? 'Today' : at >= start - 864e5 ? 'Yesterday' : (void d, 'Earlier')
}
export function ago(at: number) {
  const m = Math.round((Date.now() - at) / 6e4)
  if (m < 1) return t('Just now')
  if (m < 60) return t('{n} min ago', { n: m })
  const h = Math.round(m / 60)
  if (h < 24) return t('{n}h ago', { n: h })
  return new Date(at).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
}
export function groupDates(g: Group) {
  if (!g.expenses.length) return fmtDate(todayISO())
  const ds = g.expenses.map(e => e.date).sort()
  const a = fmtDate(ds[0]), b = fmtDate(ds[ds.length - 1])
  return a === b ? a : `${a} – ${b}`
}

// ---------- actions ----------
/** For shared groups, record the change so it gets encrypted and sent. */
export function queue(s: State, g: Group, op: Op) {
  if (g.sync) g.sync.outbox.push({ id: uid(), dev: s.deviceId, who: g.me, at: Date.now(), op })
}
export const log = (s: State, e: Omit<LogEntry, 'id' | 'at'>) => { s.log.push({ ...e, id: uid(), at: Date.now() }); if (s.log.length > 300) s.log.shift() }
export const notePlan = (g: Group, reason: PlanReason) => {
  if (g.planBefore) return
  const by: Partial<Record<Cur, Transfer[]>> = {}
  for (const c of groupCurs(g)) by[c] = groupPlan(inCur(g, c))
  g.planBefore = by[g.cur] ?? []; g.planBeforeBy = by; g.planReason = reason
}

export function saveExpense(gid: string, e: Expense, isEdit: boolean): string | null {
  const g0 = findGroup(state, gid)
  if (isEdit && !g0?.expenses.some(o => o.id === e.id)) return null
  return update(s => {
    const g = findGroup(s, gid)!
    notePlan(g, { kind: isEdit ? 'edited' : 'added', desc: e.desc })
    if (isEdit) {
      const old = g.expenses.find(o => o.id === e.id)
      if (!old) return // deleted on another phone while being edited: don't bring it back
      const ne = { ...e, by: old?.by ?? e.by, at: old?.at ?? e.at }
      g.expenses = g.expenses.map(o => (o.id === e.id ? ne : o)); queue(s, g, { t: 'exp', e: ne })
      log(s, { gid, kind: 'edit', by: g.me, desc: e.desc })
    } else { g.expenses.push(e); queue(s, g, { t: 'exp', e }); log(s, { gid, kind: 'exp', by: g.me, desc: e.desc, amount: e.amount, cur: e.cur }) }
  })
}
/** An empty named group; people and currency are set right after in its settings. */
export function createGroup(name: string, cur: Cur): string {
  const id = uid()
  update(s => {
    s.groups.unshift({ id, name, cur, me: 'me', people: [{ id: 'me', name: s.myName }], expenses: [], settlements: [], at: Date.now() })
    log(s, { gid: id, kind: 'new', by: 'me', desc: name })
  })
  return id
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
    notePlan(g, { kind: 'deleted', desc: e.desc })
    g.expenses = g.expenses.filter(x => x.id !== eid); queue(s, g, { t: 'expDel', id: eid })
    log(s, { gid, kind: 'del', by: g.me, desc: e.desc })
  })
}
export function recordPayment(gid: string, from: Pid, to: Pid, amt: Cents, cur?: Cur) {
  return update(s => {
    const g = findGroup(s, gid)!
    const st: Settlement = { id: uid(), from, to, amt, date: todayISO(), at: Date.now(), ...(cur && cur !== g.cur ? { cur } : {}) }
    g.settlements.push(st); queue(s, g, { t: 'pay', s: st })
    log(s, { gid, kind: 'pay', from, to, amount: amt, cur: st.cur })
  })
}
export const clearPlanNote = (gid: string) => {
  const g = findGroup(state, gid)
  if (g?.planBefore || g?.planBeforeBy) update(s => { const x = findGroup(s, gid)!; delete x.planBefore; delete x.planBeforeBy; delete x.planReason })
}
/**
 * Saves the settings form against the *current* group, so people who joined or were renamed
 * on other phones while the sheet was open aren't lost: only what this form changed is applied.
 */
export function saveGroupSettings(gid: string, f: { name: string; icon: string; cur: Cur; people: Person[]; orig: Record<Pid, string>; removed: Pid[] }) {
  return update(s => {
    const g = findGroup(s, gid)!
    g.name = f.name.trim(); g.icon = f.icon || undefined
    if (!g.expenses.length) g.cur = f.cur
    queue(s, g, { t: 'meta', name: g.name, icon: g.icon, cur: g.cur })
    const next = g.people.filter(p => !f.removed.includes(p.id)).map(p => {
      const edited = f.people.find(q => q.id === p.id)
      const nm = edited?.name.trim()
      if (edited && nm && nm !== f.orig[p.id] && nm !== p.name) { const np = { ...p, name: nm }; queue(s, g, { t: 'person', p: np }); return np }
      return p
    })
    for (const q of f.people) if (!(q.id in f.orig) && q.name.trim() && !next.some(p => p.id === q.id)) { const np = { id: q.id, name: q.name.trim() }; next.push(np); queue(s, g, { t: 'person', p: np }) }
    for (const id of f.removed) if (g.people.some(p => p.id === id)) queue(s, g, { t: 'personDel', id })
    g.people = next
  })
}
export const deleteGroup = (gid: string) => update(s => { s.groups = s.groups.filter(g => g.id !== gid) })
export const setMyName = (n: string) => update(s => {
  s.myName = n.trim()
  for (const g of s.groups) { const me = g.people.find(p => p.id === g.me); if (me && me.name !== s.myName) { me.name = s.myName; queue(s, g, { t: 'person', p: me }) } }
})
export const setDefaultCur = (c: Cur) => update(s => { s.defaultCur = c })
export const setLangPref = (l: LangPref) => { applyLang(l); update(s => { s.lang = l }) }
export const resetAll = () => update(s => { const d = s.deviceId; Object.assign(s, fresh(), { deviceId: d }) })
