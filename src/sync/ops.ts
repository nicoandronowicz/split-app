// Shared groups are an ordered log of small operations. Every phone replays the same log in the
// server's order, so everyone ends up with the same group. Operations are idempotent upserts and deletes.
import type { Cur, Expense, Pid, Settlement } from '../money'
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Person = { id: Pid; name: string; alias?: string }
export type Shared = {
  name: string; icon?: string; cur: Cur
  people: Person[]; expenses: Expense[]; settlements: Settlement[]
  /** person id → device id of the phone that picked that name */
  claims: Record<Pid, string>
}
export type Op =
  | { t: 'snap'; g: Shared }
  | { t: 'meta'; name: string; icon?: string; cur?: Cur }
  | { t: 'person'; p: Person }
  | { t: 'personDel'; id: Pid }
  | { t: 'exp'; e: Expense }
  | { t: 'expDel'; id: string }
  | { t: 'pay'; s: Settlement }
  | { t: 'payDel'; id: string }
  | { t: 'claim'; pid: Pid }
/** What actually goes (encrypted) to the server. */
export type Env = { id: string; dev: string; who: Pid; at: number; op: Op }

export const emptyShared = (): Shared => ({ name: '', cur: 'USD', people: [], expenses: [], settlements: [], claims: {} })

const upsert = <T extends { id: string }>(list: T[], x: T) => (list.some(o => o.id === x.id) ? list.map(o => (o.id === x.id ? x : o)) : [...list, x])

// ---- validation: anyone with the link can write, so never trust an op's shape ----
const isStr = (x: unknown, max = 500): x is string => typeof x === 'string' && x.length <= max
const isAmt = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= 1e15
const isIds = (x: unknown): x is string[] => Array.isArray(x) && x.length <= 500 && x.every(v => isStr(v, 64))
const isMoneyMap = (x: unknown) => !!x && typeof x === 'object' && Object.entries(x as object).every(([k, v]) => isStr(k, 64) && isAmt(v))
function validExpense(e: any): e is Expense {
  if (e?.cur !== undefined && !KNOWN_CUR.includes(e.cur)) return false
  if (!e || !isStr(e.id, 64) || !isStr(e.desc) || !isAmt(e.amount) || e.amount <= 0 || !isMoneyMap(e.paid) || !isStr(e.date, 32)) return false
  const sp = e.split
  if (!sp) return false
  if (sp.mode === 'equal') return isIds(sp.in)
  if (sp.mode === 'amounts') return isMoneyMap(sp.parts)
  if (sp.mode === 'items') return isIds(sp.in) && Array.isArray(sp.items) && sp.items.every((i: any) => i && isStr(i.id, 64) && isStr(i.name) && isAmt(i.amt) && isIds(i.in))
  return false
}
const validPay = (p: any): p is Settlement => !!p && (p.cur === undefined || KNOWN_CUR.includes(p.cur)) && isStr(p.id, 64) && isStr(p.from, 64) && isStr(p.to, 64) && isAmt(p.amt) && p.amt > 0
const validPerson = (p: any): p is Person => !!p && isStr(p.id, 64) && isStr(p.name, 80) && p.name.trim().length > 0
const KNOWN_CUR = ['USD', 'EUR', 'GBP', 'BRL', 'MXN', 'UYU', 'ARS', 'CLP', 'COP']

/** Is this person referenced by any expense, item or payment? Then they can't be removed. */
export function personInUse(s: Shared, id: Pid) {
  return s.expenses.some(e => e.paid[id] || (e.split.mode === 'amounts' ? id in e.split.parts : e.split.in.includes(id) || (e.split.mode === 'items' && e.split.items.some(i => i.in.includes(id)))))
    || s.settlements.some(x => x.from === id || x.to === id)
}

/** Applies one op. Malformed ops are ignored (returns the state unchanged). */
export function applyOp(s: Shared, env: Env): Shared {
  const o = env?.op as Op | undefined
  if (!o || typeof o !== 'object') return s
  switch (o.t) {
    case 'snap': {
      // Only valid as the very first thing in a log (old app versions); a late or repeated one is ignored.
      if (s.people.length || s.expenses.length || !o.g || !Array.isArray(o.g.people)) return s
      const g = o.g
      return { ...emptyShared(), name: isStr(g.name) ? g.name : '', icon: isStr(g.icon, 16) ? g.icon : undefined, cur: KNOWN_CUR.includes(g.cur) ? g.cur : 'USD',
        people: g.people.filter(validPerson), expenses: (g.expenses || []).filter(validExpense), settlements: (g.settlements || []).filter(validPay), claims: { ...(g.claims || {}) } }
    }
    case 'meta': return isStr(o.name) ? { ...s, name: o.name, icon: isStr(o.icon, 16) ? o.icon : undefined, cur: s.expenses.length || !o.cur || !KNOWN_CUR.includes(o.cur) ? s.cur : o.cur } : s
    case 'person': return validPerson(o.p) ? { ...s, people: upsert(s.people, { id: o.p.id, name: o.p.name, ...(isStr(o.p.alias, 80) ? { alias: o.p.alias } : {}) }) } : s
    case 'personDel': return isStr(o.id, 64) && !personInUse(s, o.id) ? { ...s, people: s.people.filter(p => p.id !== o.id) } : s
    case 'exp': return validExpense(o.e) ? { ...s, expenses: upsert(s.expenses, o.e) } : s
    case 'expDel': return isStr(o.id, 64) ? { ...s, expenses: s.expenses.filter(e => e.id !== o.id) } : s
    case 'pay': return validPay(o.s) ? { ...s, settlements: upsert(s.settlements, o.s) } : s
    case 'payDel': return isStr(o.id, 64) ? { ...s, settlements: s.settlements.filter(x => x.id !== o.id) } : s
    // Last claim wins, so a new phone can take over a name (for example after losing the old one).
    case 'claim': return isStr(o.pid, 64) && isStr(env.dev, 80) ? { ...s, claims: { ...s.claims, [o.pid]: env.dev } } : s
    default: return s
  }
}
export const applyAll = (s: Shared, envs: Env[]) => envs.reduce(applyOp, s)
export const pickShared = (g: Omit<Shared, 'claims'> & { claims?: Shared['claims'] }): Shared => ({
  name: g.name, icon: g.icon, cur: g.cur, people: g.people, expenses: g.expenses, settlements: g.settlements, claims: g.claims || {},
})
