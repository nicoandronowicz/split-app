// Shared groups are an ordered log of small operations. Every phone replays the same log in the
// server's order, so everyone ends up with the same group. Operations are idempotent upserts and deletes.
import type { Cur, Expense, Pid, Settlement } from '../money'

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

export function applyOp(s: Shared, env: Env): Shared {
  const o = env.op
  switch (o.t) {
    case 'snap': return { ...emptyShared(), ...structuredClone(o.g), claims: { ...o.g.claims } }
    case 'meta': return { ...s, name: o.name, icon: o.icon, cur: s.expenses.length || !o.cur ? s.cur : o.cur }
    case 'person': return { ...s, people: upsert(s.people, o.p) }
    case 'personDel': {
      const used = s.expenses.some(e => e.paid[o.id] || ('in' in e.split ? e.split.in.includes(o.id) : o.id in e.split.parts))
      return used ? s : { ...s, people: s.people.filter(p => p.id !== o.id) }
    }
    case 'exp': return { ...s, expenses: upsert(s.expenses, o.e) }
    case 'expDel': return { ...s, expenses: s.expenses.filter(e => e.id !== o.id) }
    case 'pay': return { ...s, settlements: upsert(s.settlements, o.s) }
    case 'payDel': return { ...s, settlements: s.settlements.filter(x => x.id !== o.id) }
    // Last claim wins, so a new phone can take over a name (for example after losing the old one).
    case 'claim': return { ...s, claims: { ...s.claims, [o.pid]: env.dev } }
  }
}
export const applyAll = (s: Shared, envs: Env[]) => envs.reduce(applyOp, s)
export const pickShared = (g: Omit<Shared, 'claims'> & { claims?: Shared['claims'] }): Shared => ({
  name: g.name, icon: g.icon, cur: g.cur, people: g.people, expenses: g.expenses, settlements: g.settlements, claims: g.claims || {},
})
