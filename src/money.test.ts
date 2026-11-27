import { describe, expect, it } from 'vitest'
import { afterEach, } from 'vitest'
import { balances, eachText, fmt, liveFormat, parseAmt, plan, planDiff, setNumStyle, shares, shortAmt, splitEven, type Expense } from './money'

const ex = (amount: number, paid: Record<string, number>, split: Expense['split']): Expense =>
  ({ id: 'e', desc: 'x', amount, paid, split, date: '2026-11-21', by: 'n', at: 0 })

// The Bariloche trip from the designs, in cents.
const people = ['a', 'b', 'n', 'c']
const trip = [
  ex(48000, { a: 48000 }, { mode: 'equal', in: people }),
  ex(9000, { b: 9000 }, { mode: 'equal', in: ['a', 'b', 'n'] }),
  ex(16000, { n: 10000, c: 6000 }, { mode: 'equal', in: people }),
  ex(3600, { n: 3600 }, { mode: 'equal', in: ['b', 'n', 'c'] }),
]

describe('formatting', () => {
  it('formats USD with cents and ARS without', () => {
    expect(fmt(6600, 'USD')).toBe('$66.00')
    expect(fmt(-6600, 'USD', { sign: true, sym: false })).toBe('−66.00')
    expect(fmt(287250000, 'ARS')).toBe('$2,872,500')
  })
  it('uses full numbers under 10K, K under a million, M from a million', () => {
    expect(shortAmt(17800)).toBe('178')
    expect(shortAmt(845000)).toBe('8,450')
    expect(shortAmt(58000000)).toBe('580K')
    expect(shortAmt(14000000)).toBe('140K')
    expect(shortAmt(104000000)).toBe('1.04M')
    expect(shortAmt(99960000)).toBe('1M')
    expect(shortAmt(1245000000)).toBe('12.5M')
  })
  it('parses typed amounts, rounding pesos to whole units', () => {
    expect(parseAmt('1,234.56', 'USD')).toBe(123456)
    expect(parseAmt('12,450,000', 'ARS')).toBe(1245000000)
    expect(parseAmt('', 'USD')).toBe(0)
  })
  it('formats while typing', () => {
    expect(liveFormat('1234567', 'ARS')).toBe('1,234,567')
    expect(liveFormat('84.505', 'USD')).toBe('84.50')
    expect(liveFormat('12.5', 'ARS')).toBe('125')
    expect(liveFormat('007', 'USD')).toBe('7')
  })
})

describe('splitting', () => {
  it('always adds up exactly, extra cents go to the first people', () => {
    const s = splitEven(5600, ['n', 'l', 't'], 'USD')
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBe(5600)
    expect(s).toEqual({ n: 1867, l: 1867, t: 1866 })
    expect(eachText(5600, ['n', 'l', 't'], 'USD')).toBe('$18.67 each (one person $18.66)')
  })
  it('splits pesos in whole units', () => {
    const s = splitEven(10000000 + 100, ['a', 'b', 'c'], 'ARS')
    Object.values(s).forEach(v => expect(v % 100).toBe(0))
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBe(10000100)
  })
  it('splits by item, rest between everyone in', () => {
    const e = ex(18000, { n: 18000 }, { mode: 'items', in: people, items: [{ id: 'i', name: 'Wine', amt: 4800, in: ['b', 'n', 'c'] }] })
    expect(shares(e, 'USD')).toEqual({ a: 3300, b: 4900, n: 4900, c: 4900 })
  })
  it('uses custom amounts as given', () => {
    expect(shares(ex(120000, { n: 120000 }, { mode: 'amounts', parts: { n: 72000, s: 48000 } }), 'USD')).toEqual({ n: 72000, s: 48000 })
  })
})

describe('balances and settling', () => {
  it('matches the trip numbers and sums to zero', () => {
    const b = balances(people, trip, [], 'USD')
    expect(b).toEqual({ a: 29000, b: -11200, n: -6600, c: -11200 })
    expect(Object.values(b).reduce((x, y) => x + y, 0)).toBe(0)
  })
  it('settle-up payments move balances toward zero', () => {
    const b = balances(people, trip, [{ id: 's', from: 'c', to: 'a', amt: 11200, date: '', at: 0 }], 'USD')
    expect(b.c).toBe(0)
    expect(b.a).toBe(17800)
  })
  it('plans payments that leave everyone even, and is deterministic', () => {
    const b = balances(people, trip, [], 'USD')
    const p = plan(people, b)
    const after = { ...b }
    for (const t of p) { after[t.from] += t.amt; after[t.to] -= t.amt }
    expect(Object.values(after).every(v => v === 0)).toBe(true)
    expect(plan(people, b)).toEqual(p)
    expect(p.every(t => b[t.from] < 0 && b[t.to] > 0)).toBe(true)
  })
  it('describes what changed for me between two plans', () => {
    const before = plan(people, balances(people, trip, [], 'USD'))
    const after = plan(people, balances(people, [...trip, ex(9600, { n: 5600, c: 4000 }, { mode: 'equal', in: people })], [], 'USD'))
    const d = planDiff(people, 'n', before, after)
    expect(d.totalWas).toBe(-6600)
    expect(d.totalNow).toBe(-6600 + 5600 - 2400)
    expect(d.rows.length).toBeGreaterThan(0)
  })
})

describe('Spanish number style', () => {
  afterEach(() => setNumStyle('en'))
  it('formats 1.234,56 and pesos as 2.872.500', () => {
    setNumStyle('es')
    expect(fmt(123456, 'USD')).toBe('$1.234,56')
    expect(fmt(287250000, 'ARS')).toBe('$2.872.500')
    expect(fmt(845000, 'ARS')).toBe('$8.450')
    expect(shortAmt(104000000)).toBe('1,04M')
  })
  it('reads both the comma key and a typed dot as decimals', () => {
    setNumStyle('es')
    expect(liveFormat('1234,5', 'USD')).toBe('1.234,5')
    expect(liveFormat('84.5', 'USD')).toBe('84,5')
    expect(liveFormat('1.234', 'USD')).toBe('1.234')
    expect(liveFormat('1.2345', 'USD')).toBe('12.345')
    expect(parseAmt('1.234,56', 'USD')).toBe(123456)
    expect(parseAmt('12.450.000', 'ARS')).toBe(1245000000)
  })
})
