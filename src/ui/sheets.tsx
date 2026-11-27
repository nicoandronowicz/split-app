import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { CUR_LIST, CURRENCIES, fmt, liveFormat, parseAmt, planDiff, samePlan, shares, type Cur, type Pid } from '../money'
import {
  deleteExpense, deleteGroup, findGroup, fmtDate, getState, groupBalances, groupPlan, groupTotal, initials, nameOf, person,
  recordPayment, saveGroupSettings, type Group, type Person,
} from '../model'
import { Chev, HeroMoney, Ic, Ln, Receipt, SheetTop, fit } from './bits'
import { draftFrom } from './draft'
import { closeSheet, go, openSheet, showToast } from './nav'
import { expMeta } from './screens'

const Close = () => <button class="tl" onClick={closeSheet}>Close</button>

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
  const toWhom = (() => { const t = groupPlan(g).filter(x => x.from === pid); return t.length === 1 ? ' ' + nameOf(g, t[0].to) : '' })()
  return (
    <Receipt>
      <div class="hd"><span>{you ? 'Your' : person(g, pid).name + '’s'} part of each</span><span>{cur}</span></div>
      {pl.length ? pl.map(([k, v]) => <Ln k={k} v={F(v)} />) : <div class="ln mut"><span class="k">Not in any expense</span></div>}
      <div class="rule" /><Ln cls="tot" k={you ? 'Your share' : 'Their share'} v={F(part)} />
      {pd.length > 0 && <><div class="hd"><span>{you ? 'You' : 'They'} covered</span><span /></div>
        {pd.map(([k, v]) => <Ln k={k} v={F(v)} />)}<div class="rule" /><Ln cls="tot" k={you ? 'You covered' : 'They covered'} v={F(paid)} /></>}
      {(sent.length > 0 || recv.length > 0) && <><div class="hd"><span>Settle-up payments</span><span /></div>
        {sent.map(s => <Ln k={`Sent to ${nameOf(g, s.to)}`} v={F(s.amt)} />)}{recv.map(s => <Ln k={`Got from ${nameOf(g, s.from)}`} v={F(s.amt)} />)}</>}
      <div class="rule2" />
      <Ln cls="tot" k={bal < 0 ? 'Left to pay' + toWhom : bal > 0 ? 'Still to get back' : 'Even'} v={F(Math.abs(bal))} vcls={bal < 0 ? 'neg' : bal > 0 ? 'pos' : ''} />
      <div class="foot">Share, minus what {you ? 'you' : 'they'} covered{sent.length || recv.length ? ', plus payments' : ''}. That’s the whole calculation.</div>
    </Receipt>
  )
}

export function WhySheet({ gid, pid }: { gid: string; pid: Pid }) {
  const g = findGroup(getState(), gid); if (!g) return null
  const v = groupBalances(g)[pid] || 0, isMe = pid === g.me, who = isMe ? 'you' : person(g, pid).name
  const t = v < 0 ? `Why ${who} ${isMe ? 'owe' : 'owes'} ${fmt(-v, g.cur)}` : v > 0 ? `Why ${who} ${isMe ? 'are' : 'is'} owed ${fmt(v, g.cur)}` : `Why ${who} ${isMe ? 'are' : 'is'} even`
  return (
    <>
      <SheetTop left={<Close />}><div class="stitle"><div class="sheet-ttl">{t[0].toUpperCase() + t.slice(1)}</div></div></SheetTop>
      <div class="sheet-scroll print">
        <WhyReceipt g={g} pid={pid} />
        <p class="hint" style={{ padding: '0 4px' }}>Settle up only suggests who sends money to whom. It never changes how much anyone owes.</p>
      </div>
    </>
  )
}

// ---------------- one expense ----------------
export function ExpenseSheet({ gid, eid }: { gid: string; eid: string }) {
  const g = findGroup(getState(), gid), e = g?.expenses.find(x => x.id === eid)
  if (!g || !e) return null
  const cur = g.cur, me = g.me, sh = shares(e, cur), mm = expMeta(g, e), net = (e.paid[me] || 0) - (sh[me] || 0)
  const F = (v: number) => fmt(v, cur, { sym: false })
  return (
    <>
      <SheetTop left={<Close />} right={<button class="tl acc" onClick={() => openSheet({ type: 'add', step: 2, draft: draftFrom(g, e) })}>Edit</button>}>
        <div class="stitle"><div class="sheet-ttl">{e.desc}</div><HeroMoney c={e.amount} cur={cur} max={44} style={{ color: '#fff' }} /><div class="sheet-sub">{fmtDate(e.date)} · {mm.line}</div></div>
      </SheetTop>
      <div class="sheet-scroll print">
        <Receipt>
          <div class="hd"><span>Paid</span><span>{cur}</span></div>
          {Object.keys(e.paid).filter(k => e.paid[k]).map(k => <Ln cls={k === me ? 'me' : ''} k={nameOf(g, k)} v={F(e.paid[k])} />)}
          {e.split.mode === 'items' && <><div class="hd"><span>How it splits</span><span /></div>
            {e.split.items.map(it => <Ln cls="mut" k={`${it.name || 'Item'} · ${it.in.map(k => nameOf(g, k)).join(', ')}`} v={F(it.amt)} />)}</>}
          <div class="hd"><span>Each person’s part</span><span /></div>
          {g.people.filter(p => sh[p.id]).map(p => <Ln cls={p.id === me ? 'me' : ''} k={nameOf(g, p.id)} v={F(sh[p.id])} />)}
          <div class="rule2" />
          <Ln cls="tot" k={net > 0 ? 'You get back' : net < 0 ? 'You owe for this' : 'You’re not affected'} v={F(Math.abs(net))} vcls={net > 0 ? 'pos' : net < 0 ? 'neg' : ''} />
        </Receipt>
        <button class="danger" onClick={() => { const snap = deleteExpense(gid, eid); closeSheet(); showToast(`Deleted ${e.desc}`, snap) }}>Delete expense</button>
      </div>
    </>
  )
}

// ---------------- settle up ----------------
function PlanDiffCard({ g }: { g: Group }) {
  const before = g.planBefore!, now = groupPlan(g), me = g.me, cur = g.cur
  const d = planDiff(g.people.map(p => p.id), me, before, now)
  const F = (v: number) => fmt(Math.abs(v), cur, { sym: false })
  const head = <div class="hd"><span>Changed: {g.planReason}</span><span>was · now</span></div>
  if (!d.rows.length) return <Receipt torn={false} style={{ background: 'var(--mine)' }}>{head}<div class="ln"><span class="k" style={{ whiteSpace: 'normal' }}>Your payments are the same. Only payments between others moved.</span></div></Receipt>
  const label = (pid: Pid, v: number) => (v > 0 ? `${person(g, pid).name} pays you` : `You pay ${person(g, pid).name}`)
  return (
    <Receipt torn={false} style={{ background: 'var(--mine)' }}>
      {head}
      {d.rows.slice(0, 4).map(r => <div class="ln"><span class="k">{label(r.pid, r.now || r.was)}</span><span class="dots" />
        <span class="m mut" style={{ textDecoration: 'line-through' }}>{r.was ? F(r.was) : '—'}</span><span class="m">{r.now ? F(r.now) : 'none'}</span></div>)}
      {d.rows.length > 4 && <div class="ln mut"><span class="k">and {d.rows.length - 4} more</span></div>}
      <div class="rule" />
      <div class="ln tot"><span class="k">Your total</span><span class="dots" />
        <span class="m mut" style={{ textDecoration: 'line-through', fontWeight: 400 }}>{fmt(d.totalWas, cur, { sign: true, sym: false })}</span>
        <span class={`m ${d.totalNow > 0 ? 'pos' : d.totalNow < 0 ? 'neg' : ''}`}>{fmt(d.totalNow, cur, { sign: true, sym: false })}</span></div>
      <div class="foot">+ means you get money back, − means you pay.</div>
    </Receipt>
  )
}

type Confirm = { from: Pid; to: Pid; amtStr: string; free?: boolean }

export function SettleSheet({ gid }: { gid: string }) {
  const [c, setC] = useState<Confirm | null>(null)
  const g = findGroup(getState(), gid); if (!g) return null
  const cur = g.cur, me = g.me, pl = groupPlan(g), done = g.settlements
  if (c) return <ConfirmPay g={g} c={c} setC={setC} />
  if (!pl.length) return <EvenSheet g={g} />
  const pctv = Math.round((done.length / (done.length + pl.length)) * 100)
  const myT = pl.find(t => t.from === me)
  const mark = (from: Pid, to: Pid, amt: number) => setC({ from, to, amtStr: liveFormat(fmt(amt, cur, { sym: false }), cur) })
  const sorted = pl.slice().sort((x, y) => Number(y.from === me || y.to === me) - Number(x.from === me || x.to === me))
  const changed = g.planBefore && !samePlan(g.planBefore, pl)
  return (
    <>
      <SheetTop left={<Close />} right={<span class="step">{done.length} of {done.length + pl.length} paid</span>}>
        <div class="stitle"><div class="sheet-ttl">{pl.length} payment{pl.length > 1 ? 's' : ''} left and {g.name} is even</div><div class="prog"><i style={{ width: pctv + '%' }} /></div></div>
      </SheetTop>
      <div class="sheet-scroll print">
        {changed && <PlanDiffCard g={g} />}
        {groupBalances(g)[me] ? <WhyReceipt g={g} pid={me} /> : null}
        <div class="card">{sorted.map(t => {
          const to = person(g, t.to), mine = t.from === me || t.to === me
          return (
            <div class={`tr ${mine ? 'mine' : ''}`} style={{ flexWrap: 'wrap', rowGap: 4 }}>
              <span class={`av ${t.from === me ? 'me' : ''}`}>{person(g, t.from).name[0]}</span>
              <span class="who">{t.from === me ? 'You pay' : person(g, t.from).name + ' pays'} {t.to === me ? 'you' : to.name}</span>
              <span class="m">{fmt(t.amt, cur, { sym: false })}</span>
              {t.from !== me && <button class="sm" onClick={() => mark(t.from, t.to, t.amt)}>{t.to === me ? 'Got it' : 'Paid'}</button>}
              {t.from === me && to.alias && <span class="alias">Alias <span class="m" style={{ color: 'var(--ink)', fontSize: 13 }}>{to.alias}</span>
                <button class="link" style={{ marginLeft: 'auto', fontSize: 13.5, padding: '0 4px' }} onClick={() => { navigator.clipboard?.writeText(to.alias!).catch(() => {}); showToast('Alias copied') }}><Ic n="copy" />Copy</button></span>}
            </div>
          )
        })}</div>
        {done.length > 0 && <><div class="sec"><span class="lbl">Already paid</span></div>
          <div class="card">{done.slice().reverse().map(s => (
            <div class="tr done"><span class="av">{person(g, s.from).name[0]}</span><span class="who">{nameOf(g, s.from)} paid {s.to === me ? 'you' : person(g, s.to).name}<br /><span style={{ fontSize: 12.5 }}>{fmtDate(s.date)}</span></span>
              <span class="m mut">{fmt(s.amt, cur, { sym: false })}</span><span class="paid">Paid</span></div>))}</div></>}
        <div class="card"><button class="row" onClick={() => setC({ free: true, from: me, to: g.people.find(p => p.id !== me)!.id, amtStr: '' })}>
          <span class="main"><span class="t" style={{ fontSize: 15 }}>Record a different payment</span><span class="s">Someone paid a different amount or person</span></span><Chev /></button></div>
        <p class="hint" style={{ padding: '0 4px' }}>Everyone who owes pays someone who’s owed. This plan stays put until an expense is added, edited or deleted, and then we show you what changed.</p>
      </div>
      {myT && <div class="sheet-foot"><button class="btn pri cta" onClick={() => mark(myT.from, myT.to, myT.amt)}>I paid {person(g, myT.to).name} {fmt(myT.amt, cur)}</button></div>}
    </>
  )
}

function ConfirmPay({ g, c, setC }: { g: Group; c: Confirm; setC: (c: Confirm | null) => void }) {
  const cur = g.cur, me = g.me, amt = parseAmt(c.amtStr, cur)
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { fit(ref.current); if (c.free) ref.current?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => fit(ref.current), [c.amtStr])
  const pick = (key: 'from' | 'to', sel: Pid) => <div class="chips" style={{ justifyContent: 'center' }}>{g.people.map(p =>
    <button class={`chip ${p.id === sel ? 'sel' : 'off'}`} onClick={() => setC({ ...c, [key]: p.id })}>{p.id === me ? 'You' : p.name}</button>)}</div>
  const ok = amt > 0 && c.from !== c.to
  return (
    <>
      <SheetTop left={<button class="tl" onClick={() => setC(null)}><Ic n="back" />Back</button>} center="Record a payment" />
      <div class="sheet-scroll"><div class="card confirm">
        {c.free && <><div class="lbl">Who paid</div>{pick('from', c.from)}<div class="lbl">To</div>{pick('to', c.to)}</>}
        <div class="pair"><span class={`av ${c.from === me ? 'me' : ''}`}>{person(g, c.from).name[0]}</span><Ic n="arrow" /><span class={`av ${c.to === me ? 'me' : ''}`}>{person(g, c.to).name[0]}</span></div>
        <div style={{ fontSize: 17, fontWeight: 600 }}>{nameOf(g, c.from)} paid {c.to === me ? 'you' : person(g, c.to).name}</div>
        <span class="lbl">Amount · {cur}</span>
        <input ref={ref} class="big fit" data-max="40" data-min="24" inputmode={CURRENCIES[cur].dec ? 'decimal' : 'numeric'} value={c.amtStr} aria-label="Amount paid"
          onInput={e => { const v = liveFormat(e.currentTarget.value, cur); e.currentTarget.value = v; setC({ ...c, amtStr: v }) }} />
        <p class="hint">Paid less? Change the amount and the rest stays pending.</p>
      </div></div>
      <div class="sheet-foot"><button class="btn pri cta" disabled={!ok} onClick={() => {
        const snap = recordPayment(g.id, c.from, c.to, amt); setC(null)
        showToast(`Recorded: ${nameOf(g, c.from)} paid ${c.to === me ? 'you' : person(g, c.to).name} ${fmt(amt, cur)}`, snap)
      }}>Confirm payment</button></div>
    </>
  )
}

function EvenSheet({ g }: { g: Group }) {
  const cur = g.cur, F = (v: number) => fmt(v, cur, { sym: false })
  const text = () => [`${g.name}: everyone's even.`, `${g.expenses.length} expenses, ${fmt(groupTotal(g), cur)} total.`,
    ...g.settlements.map(s => `${person(g, s.from).name} → ${person(g, s.to).name}: ${fmt(s.amt, cur)}`)].join('\n')
  return (
    <>
      <SheetTop left={<Close />}><div class="stitle"><div class="sheet-sub">All settled</div><div class="sheet-ttl" style={{ fontSize: 30 }}>Everyone’s even</div></div></SheetTop>
      <div class="sheet-scroll print">
        <Receipt style={{ paddingBottom: 90 }}>
          <div class="hd"><span>{g.name}</span><span>{cur}</span></div>
          <Ln k={`${g.expenses.length} expenses`} v={F(groupTotal(g))} />
          <div class="rule" />
          {g.settlements.map(s => <Ln k={`${nameOf(g, s.from)} → ${nameOf(g, s.to)}`} v={F(s.amt)} />)}
          <div class="rule2" /><Ln cls="tot" k="Left to pay" v={F(0)} />
          <div class="stamp">Even</div>
        </Receipt>
      </div>
      <div class="sheet-foot"><button class="btn cta" onClick={async () => {
        try { if (navigator.share) await navigator.share({ text: text() }); else { await navigator.clipboard.writeText(text()); showToast('Summary copied') } } catch { /* cancelled */ }
      }}><Ic n="share" />Share the summary</button></div>
    </>
  )
}

// ---------------- group settings ----------------
const ICONS = ['✈️', '🏔️', '🏖️', '🏠', '🍕', '🍖', '🎉', '🚗', '🛒', '⚽']
const used = (g: Group, pid: Pid) => g.expenses.some(e => e.paid[pid] || shares(e, g.cur)[pid]) || g.settlements.some(t => t.from === pid || t.to === pid)

export function GroupSettings({ gid }: { gid: string }) {
  const g0 = findGroup(getState(), gid)
  const [f, setF] = useState(() => ({ name: g0?.name ?? '', icon: g0?.icon ?? '', cur: (g0?.cur ?? 'USD') as Cur, people: (g0?.people ?? []).map(p => ({ ...p })) as Person[] }))
  const [nw, setNw] = useState('')
  if (!g0) return null
  const g = g0, me = g.me
  const add = () => { const n = nw.trim(); if (!n) return; setF({ ...f, people: [...f.people, { id: Math.random().toString(36).slice(2, 10), name: n }] }); setNw('') }
  return (
    <>
      <SheetTop left={<button class="tl" onClick={closeSheet}>Cancel</button>} center="Group settings">
        <div class="stitle" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {f.icon ? <span class="tile emo" style={{ width: 52, height: 52, fontSize: 26 }}>{f.icon}</span> : <span class="tile" style={{ width: 52, height: 52, fontSize: 17 }}>{initials(f.name)}</span>}
          <div class="sheet-ttl" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name || 'Untitled'}</div>
        </div>
      </SheetTop>
      <div class="sheet-scroll">
        <div class="card blk"><label class="lbl" for="gname">Name</label><input id="gname" class="txtin" style={{ flex: 'none', height: 46 }} value={f.name} onInput={e => setF({ ...f, name: e.currentTarget.value })} /></div>
        <div class="card blk"><div class="lbl">Icon</div><div class="chips">
          <button class={`chip ${f.icon ? 'off' : 'sel'}`} style={{ width: 44, height: 44, padding: 0, justifyContent: 'center' }} aria-label="Use initials" onClick={() => setF({ ...f, icon: '' })}>{initials(f.name)}</button>
          {ICONS.map(i => <button class={`chip ${f.icon === i ? 'sel' : 'off'}`} style={{ width: 44, height: 44, padding: 0, justifyContent: 'center', fontSize: 20 }} aria-pressed={f.icon === i} onClick={() => setF({ ...f, icon: i })}>{i}</button>)}
        </div></div>
        <div class="card blk">
          <div class="blk-h"><span class="lbl">People</span><span class="hint">{f.people.length}</span></div>
          {f.people.map(p => (
            <div class="prow" key={p.id}>
              <span class={`av ${p.id === me ? 'me' : ''}`}>{(p.name || '?')[0]}</span>
              <input class="txtin" value={p.name} aria-label="Name" onInput={e => { const v = e.currentTarget.value; setF(x => ({ ...x, people: x.people.map(q => (q.id === p.id ? { ...q, name: v } : q)) })) }} />
              {p.id === me ? <span class="hint" style={{ width: 44, textAlign: 'center' }}>you</span>
                : used(g, p.id) ? <span class="hint" style={{ width: 44, textAlign: 'center', fontSize: 12, lineHeight: 1.2 }}>has costs</span>
                  : <button class="x" aria-label={`Remove ${p.name}`} onClick={() => setF({ ...f, people: f.people.filter(q => q.id !== p.id) })}><Ic n="x" /></button>}
            </div>
          ))}
          <form class="prow" onSubmit={e => { e.preventDefault(); add() }}>
            <input class="txtin" placeholder="Add someone by name" value={nw} onInput={e => setNw(e.currentTarget.value)} enterkeyhint="done" aria-label="Add someone" />
            <button class="btn" type="submit" style={{ height: 44 }}>Add</button></form>
          <p class="hint">People with expenses can be renamed but not removed, so the math never changes behind anyone’s back.</p>
        </div>
        <div class="card blk">
          <div class="blk-h" style={{ alignItems: 'center' }}><span style={{ fontWeight: 600 }}>Currency</span>
            <select class="txtin" style={{ flex: '0 0 auto', width: 100 }} value={f.cur} disabled={g.expenses.length > 0} onChange={e => setF({ ...f, cur: e.currentTarget.value as Cur })}>{CUR_LIST.map(c => <option value={c}>{c}</option>)}</select></div>
          {g.expenses.length > 0 && <p class="hint">Set before the first expense. Amounts are never converted.</p>}
        </div>
        <button class="danger" onClick={() => { const snap = deleteGroup(gid); closeSheet(); go({ tab: 'groups' }); showToast(`Deleted ${g.name}`, snap) }}>Delete group</button>
      </div>
      <div class="sheet-foot"><button class="btn pri cta" disabled={!f.name.trim()} onClick={() => { const snap = saveGroupSettings(gid, f); closeSheet(); showToast('Group saved', snap) }}>Save changes</button></div>
    </>
  )
}
