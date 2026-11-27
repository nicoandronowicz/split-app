import { describe, expect, it } from 'vitest'
import { deleteExpense, findGroup, getState, groupBalances, groupPlan, saveExpense, undo, update } from './model'
import { applyOp, emptyShared, type Env } from './sync/ops'
import type { Expense } from './money'

const exp = (id: string, amount: number): Expense => ({ id, desc: id, amount, paid: { me: amount }, split: { mode: 'equal', in: ['me', 'j'] }, date: '2026-11-27', by: 'me', at: 1 })

function sharedGroup() {
  update(s => {
    s.groups = [{ id: 'g1', name: 'Trip', cur: 'USD', me: 'me', people: [{ id: 'me', name: 'Nico' }, { id: 'j', name: 'Juli' }], expenses: [exp('pizza', 9600)], settlements: [], at: 0,
      sync: { room: 'r'.repeat(22), key: 'k'.repeat(43), seq: 7, base: emptyShared(), outbox: [] } }]
  })
}
const undoLast = (before: string) => undo(before, JSON.stringify(getState()))

describe('undo in a shared group', () => {
  it('reverts an added expense by sending a delete, without rewinding sync', () => {
    sharedGroup()
    const before = saveExpense('g1', exp('taxi', 2000), false)!
    undoLast(before)
    const g = findGroup(getState(), 'g1')!
    expect(g.expenses.map(e => e.id)).toEqual(['pizza'])
    expect(g.sync!.seq).toBe(7)
    expect(g.sync!.outbox.map(o => o.op.t)).toEqual(['exp', 'expDel'])
  })
  it('brings back a deleted expense and keeps changes made by others meanwhile', () => {
    sharedGroup()
    const before = deleteExpense('g1', 'pizza')
    const after = JSON.stringify(getState()) // captured when the toast appears, like the app does
    // someone else's expense arrives before the undo
    update(s => { findGroup(s, 'g1')!.expenses.push(exp('remote', 500)) })
    undo(before, after)
    const g = findGroup(getState(), 'g1')!
    expect(g.expenses.map(e => e.id).sort()).toEqual(['pizza', 'remote'])
    expect(g.sync!.outbox.at(-1)!.op.t).toBe('exp')
  })
  it('refuses to resurrect an expense deleted elsewhere while editing', () => {
    sharedGroup()
    update(s => { findGroup(s, 'g1')!.expenses = [] })
    expect(saveExpense('g1', exp('pizza', 1), true)).toBeNull()
  })
})

describe('malformed ops are ignored', () => {
  const env = (op: unknown): Env => ({ id: 'x', dev: 'd', who: 'w', at: 0, op: op as Env['op'] })
  it('skips broken expenses, unknown currencies and late snapshots', () => {
    let s = applyOp(emptyShared(), env({ t: 'person', p: { id: 'a', name: 'Ana' } }))
    s = applyOp(s, env({ t: 'exp', e: { id: 'bad', desc: 'x', amount: 100, paid: {} } }))      // no split
    s = applyOp(s, env({ t: 'exp', e: { ...exp('neg', 1), amount: -5 } }))
    s = applyOp(s, env({ t: 'meta', name: 'Trip', cur: 'JPY' }))
    s = applyOp(s, env({ t: 'snap', g: { ...emptyShared(), name: 'wiped' } }))
    s = applyOp(s, env({ t: 'nonsense' }))
    expect(s.expenses).toHaveLength(0)
    expect(s.cur).toBe('USD')
    expect(s.name).toBe('Trip')
    expect(s.people).toHaveLength(1)
  })
  it('never removes someone who is in an item', () => {
    let s = applyOp(emptyShared(), env({ t: 'person', p: { id: 'p', name: 'P' } }))
    s = applyOp(s, env({ t: 'exp', e: { ...exp('e', 1000), split: { mode: 'items', in: ['me'], items: [{ id: 'i', name: 'Wine', amt: 500, in: ['p'] }] } } }))
    s = applyOp(s, env({ t: 'personDel', id: 'p' }))
    expect(s.people.map(p => p.id)).toEqual(['p'])
  })
})

describe('balances after a change', () => {
  it('reflect an expense added right after the screen read them', () => {
    sharedGroup()
    expect(groupBalances(findGroup(getState(), 'g1')!)).toEqual({ me: 4800, j: -4800 })
    saveExpense('g1', { ...exp('taxi', 2000), paid: { j: 2000 } }, false)
    const g = findGroup(getState(), 'g1')!
    expect(groupBalances(g)).toEqual({ me: 3800, j: -3800 })
    expect(groupPlan(g)).toEqual([{ from: 'j', to: 'me', amt: 3800 }])
  })
  it('reflect a deleted expense', () => {
    sharedGroup()
    deleteExpense('g1', 'pizza')
    expect(groupBalances(findGroup(getState(), 'g1')!)).toEqual({ me: 0, j: 0 })
  })
})
