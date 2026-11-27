// All amounts are integer cents ("minor units × 100"), even for currencies we show without decimals.
// Everything here is pure, so it's easy to test and to trust.

export type Cents = number
export type Pid = string

export const CURRENCIES = {
  USD: { dec: 2 }, EUR: { dec: 2 }, GBP: { dec: 2 }, BRL: { dec: 2 }, MXN: { dec: 2 }, UYU: { dec: 2 },
  ARS: { dec: 0 }, CLP: { dec: 0 }, COP: { dec: 0 },
} as const
export type Cur = keyof typeof CURRENCIES
export const CUR_LIST = Object.keys(CURRENCIES) as Cur[]

const NF: Record<number, Intl.NumberFormat> = {
  0: new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
}
const dec = (cur: Cur) => CURRENCIES[cur]?.dec ?? 2

/** Smallest amount we split into, in cents: 1 cent, or 1 whole unit for no-decimal currencies. */
export const unit = (cur: Cur) => (dec(cur) === 0 ? 100 : 1)

export const MINUS = '−'

export function fmt(c: Cents, cur: Cur, o: { sign?: boolean; sym?: boolean } = {}): string {
  const s = NF[dec(cur)].format(Math.abs(c) / 100)
  const sg = o.sign ? (c > 0 ? '+' : c < 0 ? MINUS : '') : c < 0 ? MINUS : ''
  return sg + (o.sym === false ? '' : '$') + s
}

/** For charts: full number under 10K, K under a million, M from a million up. */
export function shortAmt(c: Cents): string {
  const a = Math.abs(c) / 100
  if (a >= 999_500) return (a >= 1e7 ? Math.round(a / 1e5) / 10 : Math.round(a / 1e4) / 100) + 'M'
  if (a >= 1e4) return Math.round(a / 1e3) + 'K'
  return NF[0].format(Math.round(a))
}
export const shortSigned = (c: Cents) => (c > 0 ? '+' : c < 0 ? MINUS : '') + shortAmt(c)

/** Integer and decimal parts for big hero numbers. */
export function heroParts(c: Cents, cur: Cur): { int: string; dec: string } {
  const [i, f] = NF[dec(cur)].format(Math.abs(c) / 100).split('.')
  return { int: i, dec: f ?? '' }
}

export function parseAmt(str: string, cur: Cur): Cents {
  const v = parseFloat(String(str).replace(/[^\d.]/g, ''))
  if (!isFinite(v)) return 0
  const u = unit(cur)
  return Math.round((v * 100) / u) * u
}

/** Keeps typing natural: digits, one dot (if the currency has decimals), thousands commas. */
export function liveFormat(value: string, cur: Cur): string {
  let raw = value.replace(/[^\d.]/g, '')
  if (dec(cur) === 0) raw = raw.replace(/\./g, '')
  const dot = raw.indexOf('.')
  let ip = dot < 0 ? raw : raw.slice(0, dot)
  const fp = dot < 0 ? null : raw.slice(dot + 1).replace(/\./g, '').slice(0, 2)
  ip = ip.replace(/^0+(?=\d)/, '').slice(0, 11)
  return ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fp !== null ? '.' + fp : '')
}
export const inputVal = (c: Cents | undefined, cur: Cur) => (c ? fmt(c, cur, { sym: false }).replace(/\.00$/, '') : '')

/** Even split. Leftover units go to the first people in the list, so it always adds up exactly. */
export function splitEven(total: Cents, ids: Pid[], cur: Cur): Record<Pid, Cents> {
  const out: Record<Pid, Cents> = {}
  if (!ids.length) return out
  const u = unit(cur)
  const units = Math.round(total / u)
  const base = Math.floor(units / ids.length)
  let rem = units - base * ids.length
  for (const id of ids) {
    out[id] = (base + (rem > 0 ? 1 : 0)) * u
    if (rem > 0) rem--
  }
  return out
}

export function eachText(total: Cents, ids: Pid[], cur: Cur): string {
  const s = Object.values(splitEven(total, ids, cur))
  if (!s.length) return ''
  const hi = Math.max(...s), lo = Math.min(...s)
  if (hi === lo) return `${fmt(hi, cur)} each`
  const nLo = s.filter(v => v === lo).length
  return `${fmt(hi, cur)} each (${nLo === 1 ? 'one person' : nLo + ' people'} ${fmt(lo, cur)})`
}

export type Item = { id: string; name: string; amt: Cents; in: Pid[] }
export type Split =
  | { mode: 'equal'; in: Pid[] }
  | { mode: 'amounts'; parts: Record<Pid, Cents> }
  | { mode: 'items'; in: Pid[]; items: Item[] }
export type Expense = { id: string; desc: string; amount: Cents; paid: Record<Pid, Cents>; split: Split; date: string; by: Pid; at: number }
export type Settlement = { id: string; from: Pid; to: Pid; amt: Cents; date: string; at: number }
export type Transfer = { from: Pid; to: Pid; amt: Cents }

export function shares(e: Pick<Expense, 'amount' | 'split'>, cur: Cur): Record<Pid, Cents> {
  const sp = e.split
  const out: Record<Pid, Cents> = {}
  const add = (s: Record<Pid, Cents>) => { for (const k in s) out[k] = (out[k] || 0) + s[k] }
  if (sp.mode === 'amounts') {
    for (const [k, v] of Object.entries(sp.parts)) if (v) out[k] = v
    return out
  }
  if (sp.mode === 'items') {
    let used = 0
    for (const it of sp.items) { if (!it.amt) continue; used += it.amt; add(splitEven(it.amt, it.in, cur)) }
    const rest = e.amount - used
    if (rest > 0) add(splitEven(rest, sp.in, cur))
    return out
  }
  return splitEven(e.amount, sp.in, cur)
}

/** Each person's balance: what they paid minus their share, adjusted by settle-up payments. Sums to zero. */
export function balances(people: Pid[], expenses: Expense[], settlements: Settlement[], cur: Cur): Record<Pid, Cents> {
  const b: Record<Pid, Cents> = {}
  for (const p of people) b[p] = 0
  for (const e of expenses) {
    const sh = shares(e, cur)
    for (const k in e.paid) b[k] = (b[k] || 0) + e.paid[k]
    for (const k in sh) b[k] = (b[k] || 0) - sh[k]
  }
  for (const s of settlements) { b[s.from] = (b[s.from] || 0) + s.amt; b[s.to] = (b[s.to] || 0) - s.amt }
  return b
}

/**
 * Pot model: everyone short pays someone ahead. Largest first, ties broken by list order,
 * so the same balances always give the same plan.
 */
export function plan(order: Pid[], b: Record<Pid, Cents>): Transfer[] {
  const cr = order.filter(k => b[k] > 0).map(k => ({ k, v: b[k] })).sort((x, y) => y.v - x.v)
  const db = order.filter(k => b[k] < 0).map(k => ({ k, v: -b[k] })).sort((x, y) => y.v - x.v)
  const out: Transfer[] = []
  let i = 0, j = 0
  while (i < db.length && j < cr.length) {
    const v = Math.min(db[i].v, cr[j].v)
    if (v > 0) out.push({ from: db[i].k, to: cr[j].k, amt: v })
    db[i].v -= v; cr[j].v -= v
    if (!db[i].v) i++
    if (!cr[j].v) j++
  }
  return out
}

/** Net per counterpart for `me`: positive = they pay me, negative = I pay them. */
export function netFor(me: Pid, l: Transfer[]): Record<Pid, Cents> {
  const m: Record<Pid, Cents> = {}
  for (const t of l) {
    if (t.to === me) m[t.from] = (m[t.from] || 0) + t.amt
    if (t.from === me) m[t.to] = (m[t.to] || 0) - t.amt
  }
  return m
}

/** What changed for `me` between two plans, person by person. */
export function planDiff(order: Pid[], me: Pid, before: Transfer[], now: Transfer[]) {
  const A = netFor(me, before), B = netFor(me, now)
  const rows = order.filter(k => (A[k] || 0) !== (B[k] || 0)).map(k => ({ pid: k, was: A[k] || 0, now: B[k] || 0 }))
  const tot = (o: Record<Pid, Cents>) => Object.values(o).reduce((a, x) => a + x, 0)
  return { rows, totalWas: tot(A), totalNow: tot(B) }
}

export const samePlan = (a: Transfer[], b: Transfer[]) => JSON.stringify(a) === JSON.stringify(b)
