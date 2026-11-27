import { useState } from 'preact/hooks'
import { CUR_LIST, fmt, shares, shortSigned, type Cur, type Expense } from '../money'
import {
  ago, dayBucket, findGroup, fmtDate, groupBalances, groupDates, groupPlan, groupTotal, initials, nameOf, person,
  resetAll, setDefaultCur, setMyName, type Group, type LogEntry, type State,
} from '../model'
import { Chev, HeroMoney, Ic, Top } from './bits'
import { go, openSheet, showToast, type Route } from './nav'
import { openAdd } from './AddSheet'

export function Dock({ route }: { route: Route }) {
  const t = route.gid ? 'groups' : route.tab
  const Tab = ({ k, icon, label }: { k: Route['tab']; icon: 'home' | 'act' | 'me'; label: string }) => (
    <button class={`tab ${t === k ? 'on' : ''}`} aria-current={t === k ? 'page' : undefined} onClick={() => go({ tab: k })}><Ic n={icon} />{label}</button>
  )
  return (
    <div class="dock">
      <nav class="tabpill" aria-label="Main"><Tab k="groups" icon="home" label="Groups" /><Tab k="activity" icon="act" label="Activity" /><Tab k="you" icon="me" label="You" /></nav>
      <button class="plus" aria-label="Add expense" onClick={() => openAdd(route.gid ?? null)}><Ic n="plus" /></button>
    </div>
  )
}

export const Tile = ({ g, size }: { g: Group; size?: number }) =>
  g.icon
    ? <span class="tile emo" style={size ? { width: size, height: size, fontSize: size / 2 } : undefined}>{g.icon}</span>
    : <span class="tile" style={size ? { width: size, height: size, fontSize: size / 3 } : undefined}>{initials(g.name)}</span>

function groupSub(g: Group) {
  const n = g.people.length
  if (g.solo && !g.sync && g.expenses.length <= 1) return `${n} people · one expense`
  return `${n} people · ${groupDates(g)}`
}

// ---------------- Groups (home) ----------------
export function Groups({ s }: { s: State }) {
  if (!s.groups.length) return (
    <>
      <Top><div class="appbar"><div class="h-title">Groups</div></div>
        <div class="hero"><div class="hero-sub" style={{ fontSize: 16, color: '#fff', maxWidth: 290 }}>Split a bill in seconds. No account, and nobody needs the app.</div></div></Top>
      <div class="body"><div class="card blk" style={{ alignItems: 'flex-start', gap: 10, padding: 20 }}>
        <div style={{ fontWeight: 700, fontSize: 18 }}>Nothing to split yet</div>
        <p class="hint">Tap <b>+</b>, type what it cost, and add who was there by name. You can turn it into a group for a trip or a flat later.</p>
        <button class="btn pri" onClick={() => openAdd(null)}><Ic n="plus" />Add your first expense</button></div></div>
    </>
  )
  const cur = s.groups[0].cur
  const owe: [Group, number][] = [], owed: [Group, number][] = []
  for (const g of s.groups) { const b = groupBalances(g)[g.me] || 0; if (b < 0) owe.push([g, b]); if (b > 0) owed.push([g, b]) }
  const where = (l: [Group, number][]) => !l.length ? 'nothing open' : l.length === 1 ? 'in ' + l[0][0].name : `in ${l.length} groups`
  const mixed = new Set(s.groups.map(g => g.cur)).size > 1
  const Fig = ({ lbl, v, l }: { lbl: string; v: number; l: [Group, number][] }) => (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div class="lbl">{lbl}</div>
      <HeroMoney c={v} cur={cur} max={40} min={20} style={v ? undefined : { opacity: .45 }} />
      <div class="hero-sub" style={{ fontSize: 13 }}>{where(l)}</div>
    </div>
  )
  return (
    <>
      <Top><div class="appbar"><div class="h-title">Groups</div></div>
        <div class="hero" style={{ flexDirection: 'row', gap: 14 }}>
          <Fig lbl="You owe" v={-owe.filter(x => x[0].cur === cur).reduce((a, x) => a + x[1], 0)} l={owe} />
          <div style={{ width: 1, background: 'rgba(255,255,255,.16)' }} />
          <Fig lbl="You’re owed" v={owed.filter(x => x[0].cur === cur).reduce((a, x) => a + x[1], 0)} l={owed} />
        </div>
        {mixed && <div class="hero" style={{ paddingTop: 10 }}><div class="hero-sub" style={{ fontSize: 12.5 }}>Totals are in {cur}. Groups in other currencies show their own amounts below.</div></div>}
      </Top>
      <div class="body">
        <div class="card">{s.groups.map(g => {
          const b = groupBalances(g)[g.me] || 0
          return (
            <button class="row" key={g.id} onClick={() => go({ tab: 'groups', gid: g.id })}>
              <Tile g={g} />
              <span class="main"><span class="t">{g.name}</span><span class="s">{groupSub(g)}</span></span>
              <span class="r">{b
                ? <><span class={`m ${b < 0 ? 'neg' : 'pos'}`}>{fmt(Math.abs(b), g.cur, { sym: false })}{g.cur !== cur ? ' ' + g.cur : ''}</span><span class="s">{b < 0 ? 'you owe' : 'you’re owed'}</span></>
                : <><span class="m mut">—</span><span class="s">settled</span></>}</span>
            </button>
          )
        })}</div>
        {s.log.length > 0 && <>
          <div class="sec"><span class="lbl">Latest</span><button class="link" onClick={() => go({ tab: 'activity' })}>See all</button></div>
          <div class="card">{s.log.slice(-3).reverse().map(a => <ActRow key={a.id} s={s} a={a} />)}</div>
        </>}
      </div>
    </>
  )
}

function actText(g: Group, a: LogEntry) {
  const m = (c?: number) => <span class="m">{fmt(c || 0, g.cur)}</span>
  switch (a.kind) {
    case 'exp': return <>{nameOf(g, a.by!)} added {a.desc} {m(a.amount)}</>
    case 'edit': return <>{nameOf(g, a.by!)} edited {a.desc}</>
    case 'del': return <>{nameOf(g, a.by!)} deleted {a.desc}</>
    case 'pay': return <>{nameOf(g, a.from!)} paid {a.to === g.me ? 'you' : person(g, a.to!).name} {m(a.amount)}</>
    case 'new': return <>You started {g.name}</>
    case 'join': return <>{a.by === g.me ? 'You' : a.name} joined {g.name}</>
  }
}
function ActRow({ s, a }: { s: State; a: LogEntry }) {
  const g = findGroup(s, a.gid)
  if (!g) return null
  const who = a.by || a.from || g.me
  return (
    <button class="row" onClick={() => go({ tab: 'groups', gid: g.id })}>
      <span class={`av ${who === g.me ? 'me' : ''}`}>{person(g, who).name[0] || '?'}</span>
      <span class="main"><span class="t" style={{ fontWeight: 500, fontSize: 14.5 }}>{actText(g, a)}</span><span class="s">{g.name} · {ago(a.at)}</span></span>
    </button>
  )
}

export function Activity({ s }: { s: State }) {
  const log = s.log.slice().reverse()
  const days = ['Today', 'Yesterday', 'Earlier'] as const
  return (
    <>
      <Top pb={40}><div class="appbar"><div class="h-title">Activity</div></div>
        <div class="hero"><div class="hero-sub">Everything added, edited or paid, in every group.</div></div></Top>
      <div class="body">
        {!log.length && <div class="card empty">Nothing yet. Add an expense with +.</div>}
        {days.map(d => {
          const items = log.filter(a => dayBucket(a.at) === d)
          return items.length ? <><div class="sec"><span class="lbl">{d}</span></div><div class="card">{items.map(a => <ActRow key={a.id} s={s} a={a} />)}</div></> : null
        })}
      </div>
    </>
  )
}

export function You({ s }: { s: State }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(s.myName)
  return (
    <>
      <Top><div class="appbar"><div class="h-title">You</div></div>
        <div class="hero" style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <span class="av me" style={{ width: 60, height: 60, fontSize: 24, boxShadow: 'none' }}>{(s.myName || '?')[0]}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}><div class="h-sm" style={{ fontSize: 24 }}>{s.myName}</div><div class="hero-sub">No account, no password.</div></div>
        </div></Top>
      <div class="body">
        <div class="card">
          {editing
            ? <div class="blk"><div class="lbl">Your name</div><div class="prow"><input class="txtin" value={name} onInput={e => setName(e.currentTarget.value)} aria-label="Your name" />
              <button class="btn pri" style={{ height: 44 }} disabled={!name.trim()} onClick={() => { setMyName(name); setEditing(false); showToast('Name saved') }}>Save</button></div></div>
            : <button class="row" onClick={() => { setName(s.myName); setEditing(true) }}><span class="main"><span class="t" style={{ fontWeight: 500, fontSize: 15 }}>Your name</span></span><span class="mut">{s.myName}</span><Chev /></button>}
          <div class="row" style={{ flexWrap: 'wrap' }}><span class="main"><span class="t" style={{ fontWeight: 500, fontSize: 15 }}>Default currency</span><span class="s">For new groups</span></span>
            <select class="txtin" style={{ flex: '0 0 auto', width: 100 }} value={s.defaultCur} onChange={e => setDefaultCur(e.currentTarget.value as Cur)} aria-label="Default currency">
              {CUR_LIST.map(c => <option value={c}>{c}</option>)}</select></div>
        </div>
        <div class="sec"><span class="lbl">Your data</span></div>
        <div class="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div class="bul"><Ic n="lock" /><span>Everything lives on this phone. Groups you share sync <b>end-to-end encrypted</b>: the key is only in the link, so the server stores data it can’t read.</span></div>
          <div class="bul"><Ic n="check" /><span>New phone? Open the group link again and pick your name.</span></div>
        </div>
        <div class="card"><button class="row" onClick={() => exportCsv(s)}><span class="main"><span class="t" style={{ fontWeight: 500, fontSize: 15 }}>Export everything (CSV)</span></span><Chev /></button>
          <button class="row" onClick={() => { if (confirm('Delete all groups and expenses on this phone? This can’t be undone.')) { resetAll(); go({ tab: 'groups' }) } }}><span class="main"><span class="t" style={{ fontWeight: 500, fontSize: 15, color: 'var(--neg)' }}>Delete everything on this phone</span></span></button></div>
      </div>
    </>
  )
}

function exportCsv(s: State) {
  const q = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`
  const rows = [['Group', 'Date', 'Expense', 'Currency', 'Amount', 'Paid by', 'Split']]
  for (const g of s.groups) for (const e of g.expenses) {
    const sh = shares(e, g.cur)
    rows.push([g.name, e.date, e.desc, g.cur, (e.amount / 100).toFixed(2),
      Object.entries(e.paid).map(([k, v]) => `${person(g, k).name} ${(v / 100).toFixed(2)}`).join('; '),
      Object.entries(sh).map(([k, v]) => `${person(g, k).name} ${(v / 100).toFixed(2)}`).join('; ')])
  }
  const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'split-export.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// ---------------- Group ----------------
function expMeta(g: Group, e: Expense) {
  const sh = shares(e, g.cur), me = g.me
  const payers = Object.keys(e.paid).filter(k => e.paid[k])
  const pt = `${payers.map(k => nameOf(g, k)).join(' + ')} paid`
  const ins = Object.keys(sh).filter(k => sh[k])
  const it = e.split.mode === 'items' ? 'by item' : e.split.mode === 'amounts' ? 'custom amounts' : ins.length === g.people.length ? 'all in' : `${ins.length} of ${g.people.length} in`
  const net = (e.paid[me] || 0) - (sh[me] || 0)
  return { line: `${pt} · ${it}`, net, inIt: !!(sh[me] || e.paid[me]) }
}
export { expMeta }

function potLine(g: Group, b: Record<string, number>) {
  const cr = g.people.filter(p => b[p.id] > 0), db = g.people.filter(p => b[p.id] < 0)
  const T = cr.reduce((a, p) => a + b[p.id], 0)
  const n = (p: { id: string; name: string }) => (p.id === g.me ? 'you' : p.name)
  const list = (a: typeof cr) => a.length <= 2 ? a.map(n).join(' and ') : a.slice(0, -1).map(n).join(', ') + ' and ' + n(a[a.length - 1])
  const head = list(cr)
  const one = (a: typeof cr) => a.length === 1 && a[0].id !== g.me
  return <>{head[0].toUpperCase() + head.slice(1)} {one(cr) ? 'gets' : 'get'} back <b>{fmt(T, g.cur)}</b>, exactly what {list(db)} owe{one(db) ? 's' : ''} together.</>
}

export function GroupView({ g }: { g: Group }) {
  const me = g.me, b = groupBalances(g), pl = groupPlan(g), mb = b[me] || 0, cur = g.cur
  const lbl = mb < 0 ? 'You owe' : mb > 0 ? 'You’re owed' : 'You’re even'
  const mine = pl.filter(t => t.from === me), toMe = pl.filter(t => t.to === me)
  const B = ({ c }: { c: any }) => <b>{c}</b>
  let sub
  if (mb < 0) sub = <>Pay {mine.map((t, i) => <>{i ? ' and ' : ''}<B c={`${person(g, t.to).name} ${fmt(t.amt, cur)}`} /></>)} and you’re even.</>
  else if (mb > 0) sub = toMe.length > 2 ? <>{toMe.length} people pay you back.</> : <>{toMe.map((t, i) => <>{i ? ' and ' : ''}<B c={`${person(g, t.from).name} ${fmt(t.amt, cur)}`} /></>)} {toMe.length > 1 ? 'pay' : 'pays'} you.</>
  else sub = pl.length ? 'Others still have payments to make.' : g.expenses.length ? 'Everyone’s even. Nice.' : 'Tap + to add the first expense.'
  const whyLbl = fmt(Math.abs(mb), cur).length <= 8 ? `Why ${fmt(Math.abs(mb), cur).replace(/\.00$/, '')}?` : 'See why'
  const max = Math.max(1, ...Object.values(b).map(Math.abs))
  const anyOpen = Object.values(b).some(v => v)
  return (
    <>
      <Top>
        <div class="appbar">
          <button class="ib" aria-label="Back to groups" onClick={() => go({ tab: 'groups' })}><Ic n="back" /></button>
          <div class="h-sm">{g.name}</div>
          <button class="ib" aria-label="Group settings" onClick={() => openSheet({ type: 'gset', gid: g.id })}><Ic n="gear" /></button>
          <button class="ib" aria-label={g.sync ? 'Shared, see link' : 'Invite people'} onClick={() => openSheet({ type: 'share', gid: g.id })}><Ic n="share" /></button>
        </div>
        <div class="hero">
          <div class="lbl">{lbl}</div>
          <HeroMoney c={Math.abs(mb)} cur={cur} />
          <div class="hero-sub">{sub}</div>
          <div class="hero-row">
            {pl.length > 0 && <button class="btn pri" onClick={() => openSheet({ type: 'settle', gid: g.id })}>Settle up</button>}
            {mb !== 0 && <button class="btn" onClick={() => openSheet({ type: 'why', gid: g.id, pid: me })}>{whyLbl}</button>}
          </div>
        </div>
      </Top>
      <div class="body">
        {g.expenses.length > 0 && !anyOpen && (
          <button class="card row" style={{ borderRadius: 22 }} onClick={() => openSheet({ type: 'settle', gid: g.id })}>
            <span class="tile" style={{ background: '#DDF2E7', color: 'var(--pos)' }}><Ic n="check" /></span>
            <span class="main"><span class="t">Everyone’s settled</span><span class="s">{g.settlements.length} payments · see the summary</span></span><Chev />
          </button>
        )}
        {g.expenses.length > 0 && anyOpen && (
          <div class="card bals">
            <div class="bal-head"><span class="lbl">Balances</span><span class="legend"><span><i style={{ background: 'var(--neg-bar)' }} />owes</span><span><i style={{ background: 'var(--pos-bar)' }} />is owed</span></span></div>
            {g.people.map(p => {
              const v = b[p.id] || 0, w = Math.max(2, Math.round((Math.abs(v) / max) * 100)), isMe = p.id === me
              return (
                <button class={`bal ${v ? '' : 'even'}`} key={p.id} onClick={() => openSheet({ type: 'why', gid: g.id, pid: p.id })}
                  aria-label={`${nameOf(g, p.id)}: ${v < 0 ? 'owes' : v > 0 ? 'is owed' : 'even'} ${fmt(Math.abs(v), cur)}`}>
                  <span class="nm">{isMe ? <b>You</b> : p.name}</span>
                  <span class="L">{v < 0 && <span class="bn" style={{ width: w + '%' }} />}</span>
                  <span class="R">{v > 0 && <span class="bp" style={{ width: w + '%' }} />}</span>
                  <span class={`m ${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}`}>{v ? (isMe ? <b>{shortSigned(v)}</b> : shortSigned(v)) : 'even'}</span>
                </button>
              )
            })}
            <div class="pot">{potLine(g, b)}</div>
          </div>
        )}
        <div class="sec"><span class="lbl">Expenses</span><span class="lbl m">{fmt(groupTotal(g), cur, { sym: false })}</span></div>
        <div class="card">
          {g.expenses.length ? g.expenses.slice().sort((x, y) => (y.date + y.at).localeCompare(x.date + x.at)).map(e => {
            const mm = expMeta(g, e)
            return (
              <button class="row" key={e.id} onClick={() => openSheet({ type: 'exp', gid: g.id, eid: e.id })}>
                <span class="main">
                  <span class="ln" style={{ padding: 0 }}><span class="k t">{e.desc}</span><span class="dots" /><span class="m">{fmt(e.amount, cur, { sym: false })}</span></span>
                  <span class="ln" style={{ padding: 0, alignItems: 'center' }}><span class="k s">{fmtDate(e.date)} · {mm.line}</span><span style={{ flex: 1 }} />
                    {mm.inIt ? <span class={`m ${mm.net > 0 ? 'pos' : mm.net < 0 ? 'neg' : 'mut'}`} style={{ fontSize: 12.5 }}>you {fmt(mm.net, cur, { sign: true, sym: false })}</span> : <span class="m mut" style={{ fontSize: 12.5 }}>not in</span>}
                  </span>
                </span>
              </button>
            )
          }) : <div class="empty">Nothing yet. Tap <b>+</b> to add the first expense.</div>}
        </div>
        {g.settlements.length > 0 && <>
          <div class="sec"><span class="lbl">Payments</span></div>
          <div class="card">{g.settlements.slice().reverse().map(t => (
            <div class="row" key={t.id}><span class="main"><span class="ln" style={{ padding: 0 }}><span class="k" style={{ fontSize: 14.5, color: 'var(--muted)' }}>{nameOf(g, t.from)} paid {t.to === me ? 'you' : person(g, t.to).name}</span><span class="dots" /><span class="m mut" style={{ fontSize: 14 }}>{fmt(t.amt, cur, { sym: false })}</span></span></span><span class="paid">Paid</span></div>
          ))}</div>
        </>}
      </div>
    </>
  )
}

// ---------------- Welcome ----------------
export function Welcome({ onDone }: { onDone: (name: string, cur: Cur) => void }) {
  const [name, setName] = useState('')
  const [cur, setCur] = useState<Cur>('USD')
  return (
    <>
      <Top pb={52}><div class="appbar" /><div class="hero" style={{ gap: 12 }}>
        <div class="h-title" style={{ fontSize: 34, lineHeight: 1.05 }}>Split bills without the math.</div>
        <div class="hero-sub" style={{ fontSize: 15.5 }}>No account, no password. Friends don’t need the app.</div></div></Top>
      <div class="body" style={{ paddingBottom: 40 }}>
        <form class="card blk welcome" onSubmit={e => { e.preventDefault(); if (name.trim()) onDone(name.trim(), cur) }}>
          <label class="lbl" for="wname">What should friends call you?</label>
          <input id="wname" class="txtin" style={{ flex: 'none', height: 50 }} value={name} onInput={e => setName(e.currentTarget.value)} placeholder="Your first name" autocomplete="given-name" enterkeyhint="go" />
          <label class="lbl" for="wcur">Usual currency</label>
          <select id="wcur" class="txtin" style={{ flex: 'none', height: 50 }} value={cur} onChange={e => setCur(e.currentTarget.value as Cur)}>{CUR_LIST.map(c => <option value={c}>{c}</option>)}</select>
          <button class="btn pri cta" type="submit" disabled={!name.trim()}>Start</button>
        </form>
        <p class="hint" style={{ textAlign: 'center' }}>Your name is only shown to people you split with.</p>
      </div>
    </>
  )
}
