import { fmt, inputVal, parseAmt, type Cents, type Cur, type Expense, type Pid } from '../money'
import { expCur, todayISO, uid, type Group } from '../model'
import { t } from '../i18n'

/** Text the person typed is kept as strings; cents are derived, so the caret never fights formatting. */
export type DraftItem = { id: string; name: string; amtStr: string; in: Pid[] }
export type Draft = {
  gid: string | null          // null = "on its own" (uses `tmp`)
  tmp?: Group                 // the small new group for an expense on its own
  home: boolean               // opened from the home screen: show the "where does it go" picker
  editId: string | null
  amtStr: string; desc: string; date: string
  /** Currency picked for this expense; absent = the group's. */
  cur?: Cur
  payMode: 'one' | 'many'; payer: Pid; paidStr: Record<Pid, string>
  inIds: Pid[]; mode: 'equal' | 'amounts' | 'items'; partStr: Record<Pid, string>; items: DraftItem[]
}

export function newTmp(myName: string, cur: Cur): Group {
  return { id: uid(), name: '', cur, me: 'me', solo: true, people: [{ id: 'me', name: myName || t('You') }], expenses: [], settlements: [], at: Date.now() }
}

export function newDraft(g: Group, o: Partial<Draft> = {}): Draft {
  return {
    gid: g.solo && !g.expenses.length ? null : g.id, tmp: g.solo && !g.expenses.length ? g : undefined,
    home: false, editId: null, amtStr: '', desc: '', date: todayISO(),
    payMode: 'one', payer: g.me, paidStr: {}, inIds: g.people.map(p => p.id), mode: 'equal', partStr: {}, items: [], ...o,
  }
}

export function draftFrom(g: Group, e: Expense): Draft {
  const payers = Object.keys(e.paid).filter(k => e.paid[k])
  const sp = e.split
  const cur = expCur(g, e)
  const s = (o: Record<Pid, Cents>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, inputVal(v, cur)]))
  return {
    gid: g.id, home: false, editId: e.id, amtStr: inputVal(e.amount, cur), desc: e.desc, date: e.date, cur: e.cur,
    payMode: payers.length > 1 ? 'many' : 'one', payer: payers[0] ?? g.me, paidStr: s(e.paid),
    inIds: sp.mode === 'amounts' ? Object.keys(sp.parts) : [...sp.in], mode: sp.mode,
    partStr: sp.mode === 'amounts' ? s(sp.parts) : {},
    items: sp.mode === 'items' ? sp.items.map(it => ({ id: it.id, name: it.name, amtStr: inputVal(it.amt, cur), in: [...it.in] })) : [],
  }
}

export const amountOf = (d: Draft, cur: Cur) => parseAmt(d.amtStr, cur)
const centsMap = (m: Record<Pid, string>, cur: Cur) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, parseAmt(v, cur)]).filter(([, v]) => v)) as Record<Pid, Cents>

export function toExpense(d: Draft, g: Group): Expense {
  const cur = g.cur, amount = amountOf(d, cur)
  const paid = d.payMode === 'one' ? { [d.payer]: amount } : centsMap(d.paidStr, cur)
  const split: Expense['split'] =
    d.mode === 'amounts' ? { mode: 'amounts', parts: Object.fromEntries(Object.entries(centsMap(d.partStr, cur)).filter(([k]) => d.inIds.includes(k))) }
      : d.mode === 'items' ? { mode: 'items', in: [...d.inIds], items: d.items.map(i => ({ id: i.id, name: i.name.trim(), amt: parseAmt(i.amtStr, cur), in: [...i.in] })).filter(i => i.amt) }
        : { mode: 'equal', in: [...d.inIds] }
  return { id: d.editId || uid(), desc: d.desc.trim() || t('Expense'), amount, paid, split, date: d.date, by: g.me, at: Date.now() }
}

/** First problem that stops saving, in plain words, or null. */
export function check(d: Draft, g: Group): string | null {
  const cur = g.cur, T = amountOf(d, cur)
  if (!T) return t('Enter an amount')
  if (d.gid === null && g.people.length < 2) return t('Add who you’re splitting with')
  if (d.payMode === 'many') {
    const p = Object.values(centsMap(d.paidStr, cur)).reduce((a, b) => a + b, 0)
    if (p < T) return t('{amt} left to assign to payers', { amt: fmt(T - p, cur) })
    if (p > T) return t('Payers add up to {amt} too much', { amt: fmt(p - T, cur) })
  }
  if (!d.inIds.length) return t('Pick who’s in')
  if (d.mode === 'amounts') {
    const parts = centsMap(d.partStr, cur)
    const p = d.inIds.reduce((a, k) => a + (parts[k] || 0), 0)
    if (p < T) return t('{amt} left to split', { amt: fmt(T - p, cur) })
    if (p > T) return t('Parts add up to {amt} too much', { amt: fmt(p - T, cur) })
  }
  if (d.mode === 'items') {
    const u = d.items.reduce((a, i) => a + parseAmt(i.amtStr, cur), 0)
    if (u > T) return t('Items add up to {amt} more than the total', { amt: fmt(u - T, cur) })
    const bad = d.items.find(i => parseAmt(i.amtStr, cur) && !i.in.length)
    if (bad) return bad.name ? t('Pick who had {item}', { item: bad.name }) : t('Pick who had that item')
  }
  return null
}
