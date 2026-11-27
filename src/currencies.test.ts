import { describe, expect, it } from 'vitest'
import { findGroup, getState, groupBalances, groupCurs, groupPlan, groupTotal, inCur, myBalances, recordPayment, saveExpense, update } from './model'
import { applyOp, emptyShared, type Env } from './sync/ops'
import { fmt, type Expense } from './money'

// Nico (me) and Juli. Group in USD.
const exp = (id: string, amount: number, o: Partial<Expense> = {}): Expense =>
  ({ id, desc: id, amount, paid: { me: amount }, split: { mode: 'equal', in: ['me', 'j'] }, date: '2026-11-27', by: 'me', at: 1, ...o })
function group(expenses: Expense[]) {
  update(s => {
    s.groups = [{ id: 'g', name: 'Trip', cur: 'USD', me: 'me', people: [{ id: 'me', name: 'Nico' }, { id: 'j', name: 'Juli' }], expenses, settlements: [], at: 0 }]
  })
  return findGroup(getState(), 'g')!
}
const g = () => findGroup(getState(), 'g')!

describe('groups with several currencies', () => {
  it('keeps one balance per currency and never mixes them', () => {
    group([exp('hotel', 10000), exp('asado', 5000000, { cur: 'ARS', paid: { j: 5000000 } })])
    expect(groupCurs(g())).toEqual(['USD', 'ARS'])
    expect(groupBalances(inCur(g(), 'USD'))).toEqual({ me: 5000, j: -5000 })     // Juli owes me US$50
    expect(groupBalances(inCur(g(), 'ARS'))).toEqual({ me: -2500000, j: 2500000 }) // I owe Juli $25.000
    expect(myBalances(g())).toEqual([['USD', 5000], ['ARS', -2500000]])
    expect(groupTotal(g())).toBe(10000)
    expect(groupTotal(inCur(g(), 'ARS'))).toBe(5000000)
  })
  it('rounds each currency its own way', () => {
    group([exp('taxi', 100100, { cur: 'ARS', split: { mode: 'equal', in: ['me', 'j'] } })]) // $1.001 can't split in cents
    const b = groupBalances(inCur(g(), 'ARS'))
    expect(b.me + b.j).toBe(0)
    expect(Math.abs(b.j) % 100).toBe(0)
  })
  it('a single-currency group is unchanged', () => {
    const x = group([exp('pizza', 9600)])
    expect(inCur(x, 'USD')).toBe(x)
    expect(groupCurs(x)).toEqual(['USD'])
  })
  it('a payment in another currency only settles that currency', () => {
    group([exp('hotel', 10000), exp('asado', 5000000, { cur: 'ARS' })])
    recordPayment('g', 'j', 'me', 2500000, 'ARS')
    expect(groupPlan(inCur(g(), 'ARS'))).toEqual([])
    expect(groupPlan(inCur(g(), 'USD'))).toEqual([{ from: 'j', to: 'me', amt: 5000 }])
    expect(g().settlements[0].cur).toBe('ARS')
    expect(getState().log.at(-1)?.cur).toBe('ARS')
  })
  it('remembers the plan before a change for each currency', () => {
    group([exp('hotel', 10000)])
    saveExpense('g', exp('asado', 4000000, { cur: 'ARS' }), false)
    const x = g()
    expect(inCur(x, 'USD').planBefore).toEqual([{ from: 'j', to: 'me', amt: 5000 }])
    expect(inCur(x, 'ARS').planBefore).toEqual([]) // nothing in ARS before
    expect(groupPlan(inCur(x, 'ARS'))).toEqual([{ from: 'j', to: 'me', amt: 2000000 }])
  })
  it('shows the right symbol', () => {
    expect(fmt(1050, 'EUR')).toBe('€10.50')
    expect(fmt(1050, 'USD')).toBe('$10.50')
  })
})

describe('sync accepts known currencies only', () => {
  const env = (op: unknown): Env => ({ id: 'x', dev: 'd', who: 'me', at: 1, op } as Env)
  it('keeps an ARS expense, drops one with a made-up currency', () => {
    let s = applyOp(emptyShared(), env({ t: 'exp', e: exp('a', 100, { cur: 'ARS' }) }))
    s = applyOp(s, env({ t: 'exp', e: { ...exp('b', 100), cur: 'XXX' } }))
    expect(s.expenses.map(e => [e.id, e.cur])).toEqual([['a', 'ARS']])
  })
})
