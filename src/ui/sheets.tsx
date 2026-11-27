import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { decOf, fmt, liveFormat, parseAmt, planDiff, samePlan, shares, type Cur, type Pid } from '../money'
import { plural, t, tj } from '../i18n'
import {
  deleteExpense, deleteGroup, expCur, findGroup, fmtDate, getState, groupBalances, groupCurs, groupPlan, groupTotal, inCur, initials, nameOf, person,
  recordPayment, saveGroupSettings, uid, type Group, type PlanReason,
} from '../model'
import { Chev, HeroMoney, Ic, Ln, Receipt, SheetTop, fit, CurSelect } from './bits'
import { draftFrom } from './draft'
import { closeSheet, go, openSheet, showToast } from './nav'
import { expMeta, payLine } from './screens'

const Close = () => <button class="tl" onClick={closeSheet}>{t('Close')}</button>

export function reasonText(r?: PlanReason) {
  if (!r) return ''
  if (typeof r === 'string') return r
  if (!r.who) return t(r.kind === 'added' ? '{desc} was added' : r.kind === 'edited' ? '{desc} was edited' : '{desc} was deleted', { desc: r.desc })
  return t(r.kind === 'added' ? '{name} added {desc}' : r.kind === 'edited' ? '{name} edited {desc}' : '{name} deleted {desc}', { name: r.who, desc: r.desc })
}

// ---------------- the "why" receipt ----------------
export function WhyReceipt({ g, pid }: { g: Group; pid: Pid }) {
  const cur = g.cur, you = pid === g.me
  let part = 0, paid = 0
  const pl: [string, number][] = [], pd: [string, number][] = []
  for (const e of g.expenses) {
    const s = shares(e, cur)[pid] || 0, p = e.paid[pid] || 0
    if (s) { part += s; pl.push([e.desc, s]) }
    if (p) { paid += p; pd.push([e.desc, p]) }
  }
  const sent = g.settlements.filter(s => s.from === pid), recv = g.settlements.filter(s => s.to === pid)
  const bal = paid - part + sent.reduce((a, s) => a + s.amt, 0) - recv.reduce((a, s) => a + s.amt, 0)
  const F = (v: number) => fmt(v, cur, { sym: false })
  const to = groupPlan(g).filter(x => x.from === pid)
  const left = to.length === 1 ? t('Left to pay {name}', { name: nameOf(g, to[0].to) }) : t('Left to pay')
  return (
    <Receipt>
      <div class="hd"><span>{you ? t('Your share of each expense') : t('{name}’s share of each expense', { name: person(g, pid).name })}</span><span>{cur}</span></div>
      {pl.length ? pl.map(([k, v]) => <Ln k={k} v={F(v)} />) : <div class="ln mut"><span class="k">{t('Not in any expense')}</span></div>}
      <div class="rule" /><Ln cls="tot" k={you ? t('Your share in total') : t('Their share in total')} v={F(part)} />
      {pd.length > 0 && <><div class="hd"><span>{you ? t('What you paid') : t('What {name} paid', { name: person(g, pid).name })}</span><span /></div>
        {pd.map(([k, v]) => <Ln k={k} v={F(v)} />)}<div class="rule" /><Ln cls="tot" k={you ? t('You paid in total') : t('They paid in total')} v={F(paid)} /></>}
      {(sent.length > 0 || recv.length > 0) && <><div class="hd"><span>{t('Settle-up payments')}</span><span /></div>
        {sent.map(s => <Ln k={t('Sent to {name}', { name: nameOf(g, s.to) })} v={F(s.amt)} />)}{recv.map(s => <Ln k={t('Got from {name}', { name: nameOf(g, s.from) })} v={F(s.amt)} />)}</>}
      <div class="rule2" />
      <Ln cls="tot" k={bal < 0 ? left : bal > 0 ? t('Still to get back') : t('Even')} v={F(Math.abs(bal))} vcls={bal < 0 ? 'neg' : bal > 0 ? 'pos' : ''} />
      <div class="foot">{sent.length || recv.length
        ? (you ? t('Your share, minus what you paid, plus payments. That’s the whole calculation.') : t('Their share, minus what they paid, plus payments. That’s the whole calculation.'))
        : (you ? t('Your share, minus what you paid. That’s the whole calculation.') : t('Their share, minus what they paid. That’s the whole calculation.'))}</div>
    </Receipt>
  )
}

/** Several currencies? Say which one this sheet is about. */
const inCurTag = (g0: Group, cur: Cur) => (groupCurs(g0).length > 1 ? ` · ${cur}` : '')

export function WhySheet({ gid, pid, cur }: { gid: string; pid: Pid; cur?: Cur }) {
  const g0 = findGroup(getState(), gid); if (!g0) return null
  const g = inCur(g0, cur ?? g0.cur)
  const v = groupBalances(g)[pid] || 0, isMe = pid === g.me, name = person(g, pid).name, amt = fmt(Math.abs(v), g.cur)
  const title = isMe
    ? t(v < 0 ? 'Why you owe {amt}' : v > 0 ? 'Why you’re owed {amt}' : 'Why you’re even', { amt })
    : t(v < 0 ? 'Why {name} owes {amt}' : v > 0 ? 'Why {name} is owed {amt}' : 'Why {name} is even', { name, amt })
  return (
    <>
      <SheetTop left={<Close />} right={<span class="step">{inCurTag(g0, g.cur).slice(3)}</span>}><div class="stitle"><div class="sheet-ttl">{title}</div></div></SheetTop>
      <div class="sheet-scroll print">
        <WhyReceipt g={g} pid={pid} />
        <p class="hint" style={{ padding: '0 4px' }}>{t('Settle up only suggests who sends money to whom. It never changes how much anyone owes.')}</p>
      </div>
    </>
  )
}

// ---------------- one expense ----------------
export function ExpenseSheet({ gid, eid }: { gid: string; eid: string }) {
  const g = findGroup(getState(), gid), e = g?.expenses.find(x => x.id === eid)
  if (!g || !e) return null
  const cur = expCur(g, e), me = g.me, sh = shares(e, cur), mm = expMeta(g, e), net = (e.paid[me] || 0) - (sh[me] || 0)
  const F = (v: number) => fmt(v, cur, { sym: false })
  return (
    <>
      <SheetTop left={<Close />} right={<button class="tl acc" onClick={() => openSheet({ type: 'add', step: 2, draft: draftFrom(g, e) })}>{t('Edit')}</button>}>
        <div class="stitle"><div class="sheet-ttl">{e.desc}</div><HeroMoney c={e.amount} cur={cur} max={44} style={{ color: '#fff' }} /><div class="sheet-sub">{fmtDate(e.date)} · {mm.line}</div></div>
      </SheetTop>
      <div class="sheet-scroll print">
        <Receipt>
          <div class="hd"><span>{t('Paid')}</span><span>{cur}</span></div>
          {Object.keys(e.paid).filter(k => e.paid[k]).map(k => <Ln cls={k === me ? 'me' : ''} k={nameOf(g, k)} v={F(e.paid[k])} />)}
          {e.split.mode === 'items' && <><div class="hd"><span>{t('How it splits')}</span><span /></div>
            {e.split.items.map(it => <Ln cls="mut" k={`${it.name || t('Item')} · ${it.in.map(k => nameOf(g, k)).join(', ')}`} v={F(it.amt)} />)}</>}
          <div class="hd"><span>{t('Each person’s part')}</span><span /></div>
          {g.people.filter(p => sh[p.id]).map(p => <Ln cls={p.id === me ? 'me' : ''} k={nameOf(g, p.id)} v={F(sh[p.id])} />)}
          <div class="rule2" />
          <Ln cls="tot" k={net > 0 ? t('You get back') : net < 0 ? t('You owe for this') : t('You’re not affected')} v={F(Math.abs(net))} vcls={net > 0 ? 'pos' : net < 0 ? 'neg' : ''} />
        </Receipt>
        <button class="danger" onClick={() => { const snap = deleteExpense(gid, eid); closeSheet(); showToast(t('Deleted {desc}', { desc: e.desc }), snap) }}>{t('Delete expense')}</button>
      </div>
    </>
  )
}

// ---------------- settle up ----------------
function PlanDiffCard({ g }: { g: Group }) {
  const before = g.planBefore!, now = groupPlan(g), me = g.me, cur = g.cur
  const d = planDiff(g.people.map(p => p.id), me, before, now)
  const F = (v: number) => fmt(Math.abs(v), cur, { sym: false })
  const head = <div class="hd"><span>{t('Changed: {why}', { why: reasonText(g.planReason) })}</span><span>{t('was · now')}</span></div>
  if (!d.rows.length) return <Receipt torn={false} style={{ background: 'var(--mine)' }}>{head}<div class="ln"><span class="k" style={{ whiteSpace: 'normal' }}>{t('Your payments are the same. Only payments between others moved.')}</span></div></Receipt>
  const label = (pid: Pid, v: number) => (v > 0 ? t('{name} pays you', { name: person(g, pid).name }) : t('You pay {name}', { name: person(g, pid).name }))
  return (
    <Receipt torn={false} style={{ background: 'var(--mine)' }}>
      {head}
      {d.rows.slice(0, 4).map(r => <div class="ln"><span class="k">{label(r.pid, r.now || r.was)}</span><span class="dots" />
        <span class="m mut" style={{ textDecoration: 'line-through' }}>{r.was ? F(r.was) : '—'}</span><span class="m">{r.now ? F(r.now) : t('none')}</span></div>)}
      {d.rows.length > 4 && <div class="ln mut"><span class="k">{t('and {n} more', { n: d.rows.length - 4 })}</span></div>}
      <div class="rule" />
      <div class="ln tot"><span class="k">{t('Your total')}</span><span class="dots" />
        <span class="m mut" style={{ textDecoration: 'line-through', fontWeight: 400 }}>{fmt(d.totalWas, cur, { sign: true, sym: false })}</span>
        <span class={`m ${d.totalNow > 0 ? 'pos' : d.totalNow < 0 ? 'neg' : ''}`}>{fmt(d.totalNow, cur, { sign: true, sym: false })}</span></div>
      <div class="foot">{t('+ means you get money back, − means you pay.')}</div>
    </Receipt>
  )
}

type Confirm = { from: Pid; to: Pid; amtStr: string; free?: boolean; planned?: number }

export function SettleSheet({ gid, cur: cur0 }: { gid: string; cur?: Cur }) {
  const [c, setC] = useState<Confirm | null>(null)
  const g0 = findGroup(getState(), gid); if (!g0) return null
  const g = inCur(g0, cur0 ?? g0.cur)
  const cur = g.cur, me = g.me, pl = groupPlan(g), done = g.settlements
  if (c) return <ConfirmPay g={g} c={c} setC={setC} />
  if (!pl.length) return <EvenSheet g={g} />
  const pctv = Math.round((done.length / (done.length + pl.length)) * 100)
  const myT = pl.find(x => x.from === me)
  const mark = (from: Pid, to: Pid, amt: number) => setC({ from, to, amtStr: liveFormat(fmt(amt, cur, { sym: false }), cur), planned: amt })
  const sorted = pl.slice().sort((x, y) => Number(y.from === me || y.to === me) - Number(x.from === me || x.to === me))
  const changed = g.planBefore && !samePlan(g.planBefore, pl)
  return (
    <>
      <SheetTop left={<Close />} right={<span class="step">{t('{done} of {total} paid', { done: done.length, total: done.length + pl.length })}{inCurTag(g0, cur)}</span>}>
        <div class="stitle"><div class="sheet-ttl">{t(pl.length === 1 ? '1 payment left and {name} is even' : '{n} payments left and {name} is even', { n: pl.length, name: g.name })}</div><div class="prog"><i style={{ width: pctv + '%' }} /></div></div>
      </SheetTop>
      <div class="sheet-scroll print">
        {changed && <PlanDiffCard g={g} />}
        {groupBalances(g)[me] ? <WhyReceipt g={g} pid={me} /> : null}
        <div class="card">{sorted.map(x => {
          const to = person(g, x.to), mine = x.from === me || x.to === me
          const who = x.from === me ? t('You pay {name}', { name: to.name }) : x.to === me ? t('{name} pays you', { name: person(g, x.from).name }) : t('{from} pays {to}', { from: person(g, x.from).name, to: to.name })
          return (
            <div class={`tr ${mine ? 'mine' : ''}`} style={{ flexWrap: 'wrap', rowGap: 4 }}>
              <span class={`av ${x.from === me ? 'me' : ''}`}>{person(g, x.from).name[0]}</span>
              <span class="who">{who}</span>
              <span class="m">{fmt(x.amt, cur, { sym: false })}</span>
              {x.from !== me && <button class="sm" onClick={() => mark(x.from, x.to, x.amt)}>{x.to === me ? t('Got it') : t('Paid')}</button>}
              {x.from === me && to.alias && <span class="alias">{t('Alias')} <span class="m" style={{ color: 'var(--ink)', fontSize: 13 }}>{to.alias}</span>
                <button class="link" style={{ marginLeft: 'auto', fontSize: 13.5, padding: '0 4px' }} onClick={() => { navigator.clipboard?.writeText(to.alias!).catch(() => {}); showToast(t('Alias copied')) }}><Ic n="copy" />{t('Copy')}</button></span>}
            </div>
          )
        })}</div>
        {done.length > 0 && <><div class="sec"><span class="lbl">{t('Already paid')}</span></div>
          <div class="card">{done.slice().reverse().map(s => (
            <div class="tr done"><span class="av">{person(g, s.from).name[0]}</span><span class="who">{payLine(g, s.from, s.to)}<br /><span style={{ fontSize: 12.5 }}>{fmtDate(s.date)}</span></span>
              <span class="m mut">{fmt(s.amt, cur, { sym: false })}</span><span class="paid">{t('Paid')}</span></div>))}</div></>}
        <div class="card"><button class="row" onClick={() => setC({ free: true, from: me, to: g.people.find(p => p.id !== me)!.id, amtStr: '' })}>
          <span class="main"><span class="t" style={{ fontSize: 15 }}>{t('Record a different payment')}</span><span class="s">{t('Someone paid a different amount or person')}</span></span><Chev /></button></div>
        <p class="hint" style={{ padding: '0 4px' }}>{t('Everyone who owes pays someone who’s owed. This plan stays put until an expense is added, edited or deleted, and then we show you what changed.')}</p>
      </div>
      {myT && <div class="sheet-foot"><button class="btn pri cta" onClick={() => mark(myT.from, myT.to, myT.amt)}>{t('I paid {name} {amt}', { name: person(g, myT.to).name, amt: fmt(myT.amt, cur) })}</button></div>}
    </>
  )
}

function ConfirmPay({ g, c, setC }: { g: Group; c: Confirm; setC: (c: Confirm | null) => void }) {
  const cur = g.cur, me = g.me, amt = parseAmt(c.amtStr, cur)
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { fit(ref.current); if (c.free) ref.current?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => fit(ref.current), [c.amtStr])
  const pick = (key: 'from' | 'to', sel: Pid) => <div class="chips" style={{ justifyContent: 'center' }}>{g.people.map(p =>
    <button class={`chip ${p.id === sel ? 'sel' : 'off'}`} onClick={() => setC({ ...c, [key]: p.id })}>{p.id === me ? t('You') : p.name}</button>)}</div>
  const ok = amt > 0 && c.from !== c.to
  const owed = -(groupBalances(g)[c.from] || 0)
  const tooMuch = amt > 0 && ((c.planned && amt > c.planned) || (!c.planned && owed > 0 && amt > owed))
  return (
    <>
      <SheetTop left={<button class="tl" onClick={() => setC(null)}><Ic n="back" />{t('Back')}</button>} center={t('Record a payment')} />
      <div class="sheet-scroll"><div class="card confirm">
        {c.free && <><div class="lbl">{t('Who paid')}</div>{pick('from', c.from)}<div class="lbl">{t('To')}</div>{pick('to', c.to)}</>}
        <div class="pair"><span class={`av ${c.from === me ? 'me' : ''}`}>{person(g, c.from).name[0]}</span><Ic n="arrow" /><span class={`av ${c.to === me ? 'me' : ''}`}>{person(g, c.to).name[0]}</span></div>
        <div style={{ fontSize: 17, fontWeight: 600 }}>{payLine(g, c.from, c.to)}</div>
        <span class="lbl">{t('Amount')} · {cur}</span>
        <input ref={ref} class="big fit" data-max="40" data-min="24" inputmode={decOf(cur) ? 'decimal' : 'numeric'} value={c.amtStr} aria-label={t('Amount paid')}
          onInput={e => { const v = liveFormat(e.currentTarget.value, cur); e.currentTarget.value = v; setC({ ...c, amtStr: v }) }} />
        <p class={`hint ${tooMuch ? 'bad' : ''}`}>{tooMuch ? t('That’s more than what’s owed. Double-check the amount.') : t('Paid less? Change the amount and the rest stays pending.')}</p>
      </div></div>
      <div class="sheet-foot"><button class="btn pri cta" disabled={!ok} onClick={() => {
        if (tooMuch && !confirm(t('Record {amt}? That’s more than what’s owed.', { amt: fmt(amt, cur) }))) return
        const snap = recordPayment(g.id, c.from, c.to, amt, cur); setC(null)
        showToast(t('Recorded: {what} {amt}', { what: payLine(g, c.from, c.to), amt: fmt(amt, cur) }), snap)
      }}>{t('Confirm payment')}</button></div>
    </>
  )
}

function EvenSheet({ g }: { g: Group }) {
  const cur = g.cur, F = (v: number) => fmt(v, cur, { sym: false })
  const text = () => [t('{name}: everyone’s even.', { name: g.name }), t('{n} expenses, {amt} total.', { n: g.expenses.length, amt: fmt(groupTotal(g), cur) }),
    ...g.settlements.map(s => `${person(g, s.from).name} → ${person(g, s.to).name}: ${fmt(s.amt, cur)}`)].join('\n')
  return (
    <>
      <SheetTop left={<Close />}><div class="stitle"><div class="sheet-sub">{t('All settled')}</div><div class="sheet-ttl" style={{ fontSize: 30 }}>{t('Everyone’s even')}</div></div></SheetTop>
      <div class="sheet-scroll print">
        <Receipt style={{ paddingBottom: 90 }}>
          <div class="hd"><span>{g.name}</span><span>{cur}</span></div>
          <Ln k={plural(g.expenses.length, '1 expense', '{n} expenses')} v={F(groupTotal(g))} />
          <div class="rule" />
          {g.settlements.map(s => <Ln k={`${nameOf(g, s.from)} → ${nameOf(g, s.to)}`} v={F(s.amt)} />)}
          <div class="rule2" /><Ln cls="tot" k={t('Left to pay')} v={F(0)} />
          <div class="stamp">{t('Even')}</div>
        </Receipt>
      </div>
      <div class="sheet-foot"><button class="btn cta" onClick={async () => {
        try { if (navigator.share) await navigator.share({ text: text() }); else { await navigator.clipboard.writeText(text()); showToast(t('Summary copied')) } } catch { /* cancelled */ }
      }}><Ic n="share" />{t('Share the summary')}</button></div>
    </>
  )
}

// ---------------- group settings ----------------
const ICONS = ['✈️', '🏔️', '🏖️', '🏠', '🍕', '🍖', '🎉', '🚗', '🛒', '⚽']
export const personUsed = (g: Group, pid: Pid) =>
  g.expenses.some(e => e.paid[pid] || shares(e, expCur(g, e))[pid] || (e.split.mode === 'items' && e.split.items.some(i => i.in.includes(pid))))
  || g.settlements.some(x => x.from === pid || x.to === pid)

type Form = { name: string; icon: string; cur: Cur; people: { id: Pid; name: string }[]; orig: Record<Pid, string>; removed: Pid[] }

export function GroupSettings({ gid }: { gid: string }) {
  const g0 = findGroup(getState(), gid)
  const [f, setF] = useState<Form>(() => ({
    name: g0?.name ?? '', icon: g0?.icon ?? '', cur: (g0?.cur ?? 'USD') as Cur,
    people: (g0?.people ?? []).map(p => ({ id: p.id, name: p.name })),
    orig: Object.fromEntries((g0?.people ?? []).map(p => [p.id, p.name])), removed: [],
  }))
  const [nw, setNw] = useState('')
  if (!g0) return null
  const g = g0, me = g.me
  const add = () => { const n = nw.trim(); if (!n) return; setF({ ...f, people: [...f.people, { id: uid(), name: n }] }); setNw('') }
  return (
    <>
      <SheetTop left={<button class="tl" onClick={closeSheet}>{t('Cancel')}</button>} center={t('Group settings')}>
        <div class="stitle" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {f.icon ? <span class="tile emo" style={{ width: 52, height: 52, fontSize: 26 }}>{f.icon}</span> : <span class="tile" style={{ width: 52, height: 52, fontSize: 17 }}>{initials(f.name)}</span>}
          <div class="sheet-ttl" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name || t('Untitled')}</div>
        </div>
      </SheetTop>
      <div class="sheet-scroll">
        <div class="card blk"><label class="lbl" for="gname">{t('Name')}</label><input id="gname" class="txtin" style={{ flex: 'none', height: 46 }} value={f.name} onInput={e => setF({ ...f, name: e.currentTarget.value })} /></div>
        <div class="card blk"><div class="lbl">{t('Icon')}</div><div class="chips">
          <button class={`chip ${f.icon ? 'off' : 'sel'}`} style={{ width: 44, height: 44, padding: 0, justifyContent: 'center' }} aria-label={t('Use initials')} onClick={() => setF({ ...f, icon: '' })}>{initials(f.name)}</button>
          {ICONS.map(i => <button class={`chip ${f.icon === i ? 'sel' : 'off'}`} style={{ width: 44, height: 44, padding: 0, justifyContent: 'center', fontSize: 20 }} aria-pressed={f.icon === i} onClick={() => setF({ ...f, icon: i })}>{i}</button>)}
        </div></div>
        <div class="card blk">
          <div class="blk-h"><span class="lbl">{t('People')}</span><span class="hint">{f.people.length}</span></div>
          {f.people.map(p => (
            <div class="prow" key={p.id}>
              <span class={`av ${p.id === me ? 'me' : ''}`}>{(p.name || '?')[0]}</span>
              <input class="txtin" value={p.name} aria-label={t('Name')} onInput={e => { const v = e.currentTarget.value; setF(x => ({ ...x, people: x.people.map(q => (q.id === p.id ? { ...q, name: v } : q)) })) }} />
              {p.id === me ? <span class="hint" style={{ width: 44, textAlign: 'center' }}>{t('you')}</span>
                : personUsed(g, p.id) ? <span class="hint" style={{ width: 44, textAlign: 'center', fontSize: 12, lineHeight: 1.2 }}>{t('has costs')}</span>
                  : <button class="x" aria-label={t('Remove {name}', { name: p.name })} onClick={() => setF({ ...f, people: f.people.filter(q => q.id !== p.id), removed: [...f.removed, p.id] })}><Ic n="x" /></button>}
            </div>
          ))}
          <form class="prow" onSubmit={e => { e.preventDefault(); add() }}>
            <input class="txtin" placeholder={t('Add someone by name')} value={nw} onInput={e => setNw(e.currentTarget.value)} enterkeyhint="done" aria-label={t('Add someone')} />
            <button class="btn" type="submit" style={{ height: 44 }}>{t('Add')}</button></form>
          <p class="hint">{t('People with expenses can be renamed but not removed, so the math never changes behind anyone’s back.')}</p>
        </div>
        <div class="card blk">
          <div class="blk-h" style={{ alignItems: 'center' }}><span style={{ fontWeight: 600 }}>{t('Currency')}</span>
            <CurSelect style={{ flex: '0 0 auto', width: 100 }} value={f.cur} disabled={g.expenses.length > 0} onChange={c => setF({ ...f, cur: c })} /></div>
          {g.expenses.length > 0 && <p class="hint">{t('Set before the first expense. Amounts are never converted.')}</p>}
        </div>
        <button class="danger" onClick={() => {
          if (g.sync && !confirm(t('Remove {name} from this phone? Everyone else keeps it.', { name: g.name }))) return
          const snap = deleteGroup(gid); closeSheet(); go({ tab: 'groups' }); showToast(t(g.sync ? 'Left {name}' : 'Deleted {name}', { name: g.name }), snap)
        }}>{g.sync ? t('Leave group on this phone') : t('Delete group')}</button>
      </div>
      <div class="sheet-foot"><button class="btn pri cta" disabled={!f.name.trim()} onClick={() => { const snap = saveGroupSettings(gid, f); closeSheet(); showToast(t('Group saved'), snap) }}>{t('Save changes')}</button></div>
    </>
  )
}

export { tj }
