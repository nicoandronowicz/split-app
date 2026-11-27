import { useState } from 'preact/hooks'
import { fmt, shares, shortSigned, type Cur, type Expense } from '../money'
import { list, plural, t, tj, type LangPref } from '../i18n'
import {
  ago, createGroup, getState, dayBucket, expCur, findGroup, fmtDate, groupBalances, groupCurs, groupDates, groupPlan, groupTotal, inCur, initials, myBalances, nameOf, person,
  resetAll, setDefaultCur, setLangPref, setMyName, type Group, type LogEntry, type State,
} from '../model'
import { Chev, HeroMoney, Ic, Top, CurSelect } from './bits'
import { go, openSheet, showToast, type Route } from './nav'
import { openAdd } from './AddSheet'

function DockTab({ k, on, icon, label }: { k: Route['tab']; on: boolean; icon: 'home' | 'act' | 'me'; label: string }) {
  return <button class={`tab ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => go({ tab: k })}><Ic n={icon} />{label}</button>
}
export function Dock({ route }: { route: Route }) {
  const cur = route.gid ? 'groups' : route.tab
  return (
    <div class="dock">
      <nav class="tabpill" aria-label={t('Main')}>
        <DockTab k="groups" on={cur === 'groups'} icon="home" label={t('Groups')} />
        <DockTab k="activity" on={cur === 'activity'} icon="act" label={t('Activity')} />
        <DockTab k="you" on={cur === 'you'} icon="me" label={t('You')} />
      </nav>
      <button class="plus" aria-label={t('Add expense')} onClick={() => openAdd(route.gid ?? null)}><Ic n="plus" /></button>
    </div>
  )
}

export const Tile = ({ g, size }: { g: Group; size?: number }) =>
  g.icon
    ? <span class="tile emo" style={size ? { width: size, height: size, fontSize: size / 2 } : undefined}>{g.icon}</span>
    : <span class="tile" style={size ? { width: size, height: size, fontSize: size / 3 } : undefined}>{initials(g.name)}</span>

function groupSub(g: Group) {
  const people = plural(g.people.length, '1 person', '{n} people')
  if (g.solo && !g.sync && g.expenses.length <= 1) return `${people} · ${t('one expense')}`
  return `${people} · ${groupDates(g)}`
}

function Fig({ lbl, v, cur, where }: { lbl: string; v: number; cur: Cur; where: string }) {
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div class="lbl">{lbl}</div>
      <HeroMoney c={v} cur={cur} max={40} min={20} style={v ? undefined : { opacity: .45 }} />
      <div class="hero-sub" style={{ fontSize: 13 }}>{where}</div>
    </div>
  )
}

// ---------------- Groups (home) ----------------
export function Groups({ s }: { s: State }) {
  if (!s.groups.length) return (
    <>
      <Top><div class="appbar"><div class="h-title">{t('Groups')}</div></div>
        <div class="hero"><div class="hero-sub" style={{ fontSize: 16, color: '#fff', maxWidth: 290 }}>{t('Split a bill in seconds. No account, and nobody needs the app.')}</div></div></Top>
      <div class="body"><div class="card blk" style={{ alignItems: 'flex-start', gap: 10, padding: 20 }}>
        <div style={{ fontWeight: 700, fontSize: 18 }}>{t('Nothing to split yet')}</div>
        <p class="hint">{tj('Tap {plus}, type what it cost, and add who was there by name. You can turn it into a group for a trip or a flat later.', { plus: <b>+</b> })}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button class="btn pri" onClick={() => openAdd(null)}><Ic n="plus" />{t('Add your first expense')}</button>
          <button class="btn" onClick={newGroup}>{t('Create a group')}</button></div></div></div>
    </>
  )
  const cur = s.groups[0].cur
  // Totals in one currency; balances in any other currency show on each group's row.
  const owe: [Group, number][] = [], owed: [Group, number][] = []
  let mixed = false
  for (const g of s.groups) for (const [c, b] of myBalances(g)) {
    if (c !== cur) { mixed = true; continue }
    if (b < 0) owe.push([g, b]); if (b > 0) owed.push([g, b])
  }
  const where = (l: [Group, number][]) => !l.length ? t('nothing open') : l.length === 1 ? t('in {name}', { name: l[0][0].name }) : t('in {n} groups', { n: l.length })
  return (
    <>
      <Top><div class="appbar"><div class="h-title">{t('Groups')}</div></div>
        <div class="hero" style={{ flexDirection: 'row', gap: 14 }}>
          <Fig lbl={t('You owe')} cur={cur} v={-owe.reduce((a, x) => a + x[1], 0)} where={where(owe)} />
          <div style={{ width: 1, background: 'rgba(255,255,255,.16)' }} />
          <Fig lbl={t('You’re owed')} cur={cur} v={owed.reduce((a, x) => a + x[1], 0)} where={where(owed)} />
        </div>
        {mixed && <div class="hero" style={{ paddingTop: 10 }}><div class="hero-sub" style={{ fontSize: 12.5 }}>{t('Totals are in {cur}. Groups in other currencies show their own amounts below.', { cur })}</div></div>}
      </Top>
      <div class="body">
        <div class="card">{s.groups.map(g => {
          const bs = myBalances(g), b = bs.length === 1 ? bs[0][1] : 0
          const code = (c: Cur) => (c !== cur || bs.length > 1 ? ' ' + c : '')
          return (
            <button class="row" key={g.id} onClick={() => go({ tab: 'groups', gid: g.id })}>
              <Tile g={g} />
              <span class="main"><span class="t">{g.name}</span><span class="s">{groupSub(g)}</span></span>
              <span class="r">{bs.length > 1
                ? <>{bs.map(([c, v]) => <span class={`m ${v < 0 ? 'neg' : 'pos'}`}>{fmt(v, c, { sign: true, sym: false })}{code(c)}</span>)}</>
                : b ? <><span class={`m ${b < 0 ? 'neg' : 'pos'}`}>{fmt(Math.abs(b), bs[0][0], { sym: false })}{code(bs[0][0])}</span><span class="s">{b < 0 ? t('you owe') : t('you’re owed')}</span></>
                : <><span class="m mut">—</span><span class="s">{t('settled')}</span></>}</span>
            </button>
          )
        })}</div>
        <button class="card row newg" onClick={newGroup}><span class="tile"><Ic n="plus" /></span><span class="main"><span class="t">{t('New group')}</span></span></button>
        {s.log.length > 0 && <>
          <div class="sec"><span class="lbl">{t('Latest')}</span><button class="link" onClick={() => go({ tab: 'activity' })}>{t('See all')}</button></div>
          <div class="card">{s.log.slice(-3).reverse().map(a => <ActRow key={a.id} s={s} a={a} />)}</div>
        </>}
      </div>
    </>
  )
}

function actText(g: Group, a: LogEntry) {
  const c = a.cur ?? g.cur
  const m = <span class="m">{fmt(a.amount || 0, c)}{groupCurs(g).length > 1 ? ' ' + c : ''}</span>
  const mine = (a.by || a.from) === g.me
  const who = (pid?: string) => (pid ? person(g, pid).name : '')
  switch (a.kind) {
    case 'exp': return mine ? tj('You added {desc} {amt}', { desc: a.desc, amt: m }) : tj('{name} added {desc} {amt}', { name: who(a.by), desc: a.desc, amt: m })
    case 'edit': return mine ? t('You edited {desc}', { desc: a.desc! }) : t('{name} edited {desc}', { name: who(a.by), desc: a.desc! })
    case 'del': return mine ? t('You deleted {desc}', { desc: a.desc! }) : t('{name} deleted {desc}', { name: who(a.by), desc: a.desc! })
    case 'pay': {
      const to = a.to === g.me ? null : who(a.to)
      if (mine) return tj('You paid {to} {amt}', { to: to!, amt: m })
      return to ? tj('{name} paid {to} {amt}', { name: who(a.from), to, amt: m }) : tj('{name} paid you {amt}', { name: who(a.from), amt: m })
    }
    case 'new': return t('You started {name}', { name: g.name })
    case 'join': return a.by === g.me ? t('You joined {group}', { group: g.name }) : t('{name} joined {group}', { name: a.name || '', group: g.name })
  }
}
function ActRow({ s, a }: { s: State; a: LogEntry }) {
  const g = findGroup(s, a.gid)
  if (!g) return null
  const who = a.by || a.from || g.me
  return (
    <button class="row" onClick={() => go({ tab: 'groups', gid: g.id })}>
      <span class={`av ${who === g.me ? 'me' : ''}`}>{(person(g, who).name || a.name || '?')[0]}</span>
      <span class="main"><span class="t" style={{ fontWeight: 500, fontSize: 14.5 }}>{actText(g, a)}</span><span class="s">{g.name} · {ago(a.at)}</span></span>
    </button>
  )
}

export function Activity({ s }: { s: State }) {
  const log = s.log.slice().reverse()
  const days = ['Today', 'Yesterday', 'Earlier'] as const
  return (
    <>
      <Top pb={40}><div class="appbar"><div class="h-title">{t('Activity')}</div></div>
        <div class="hero"><div class="hero-sub">{t('Everything added, edited or paid, in every group.')}</div></div></Top>
      <div class="body">
        {!log.length && <div class="card empty">{t('Nothing yet. Add an expense with +.')}</div>}
        {days.map(d => {
          const items = log.filter(a => dayBucket(a.at) === d)
          return items.length ? <><div class="sec"><span class="lbl">{t(d)}</span></div><div class="card">{items.map(a => <ActRow key={a.id} s={s} a={a} />)}</div></> : null
        })}
      </div>
    </>
  )
}

const rowLabel = { fontWeight: 500, fontSize: 15 }

export function You({ s }: { s: State }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(s.myName)
  return (
    <>
      <Top><div class="appbar"><div class="h-title" onClick={diagTap}>{t('You')}</div></div>
        <div class="hero" style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <span class="av me" style={{ width: 60, height: 60, fontSize: 24, boxShadow: 'none' }}>{(s.myName || '?')[0]}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}><div class="h-sm" style={{ fontSize: 24 }}>{s.myName}</div><div class="hero-sub">{t('No account, no password.')}</div></div>
        </div></Top>
      <div class="body">
        <div class="card">
          {editing
            ? <form class="blk" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; setMyName(name); setEditing(false); showToast(t('Name saved')) }}>
              <div class="lbl">{t('Your name')}</div><div class="prow"><input class="txtin" value={name} onInput={e => setName(e.currentTarget.value)} aria-label={t('Your name')} />
                <button class="btn pri" type="submit" style={{ height: 44 }} disabled={!name.trim()}>{t('Save')}</button></div></form>
            : <button class="row" onClick={() => { setName(s.myName); setEditing(true) }}><span class="main"><span class="t" style={rowLabel}>{t('Your name')}</span></span><span class="mut">{s.myName}</span><Chev /></button>}
          <label class="row" style={{ flexWrap: 'wrap' }}><span class="main"><span class="t" style={rowLabel}>{t('Language')}</span><span class="s">{t('Automatic follows your phone')}</span></span>
            <select class="txtin" style={{ flex: '0 0 auto', width: 132 }} value={s.lang ?? 'auto'} onChange={e => setLangPref(e.currentTarget.value as LangPref)} aria-label={t('Language')}>
              <option value="auto">{t('Automatic')}</option><option value="en">English</option><option value="es">Español</option></select></label>
          <label class="row" style={{ flexWrap: 'wrap' }}><span class="main"><span class="t" style={rowLabel}>{t('Default currency')}</span><span class="s">{t('For new groups')}</span></span>
            <CurSelect style={{ flex: '0 0 auto', width: 100 }} value={s.defaultCur} onChange={setDefaultCur} /></label>
        </div>
        <div class="sec"><span class="lbl">{t('Your data')}</span></div>
        <div class="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div class="bul"><Ic n="lock" /><span>{tj('Everything lives on this phone. Groups you share sync {e2e}: the key is only in the link, so the server stores data it can’t read.', { e2e: <b>{t('end-to-end encrypted')}</b> })}</span></div>
          <div class="bul"><Ic n="check" /><span>{t('New phone? Open the group link again and pick your name.')}</span></div>
        </div>
        <div class="card"><button class="row" onClick={() => exportCsv(s)}><span class="main"><span class="t" style={rowLabel}>{t('Export everything (CSV)')}</span></span><Chev /></button>
          <button class="row" onClick={() => { if (confirm(t('Delete all groups and expenses on this phone? This can’t be undone.'))) { resetAll(); go({ tab: 'groups' }) } }}><span class="main"><span class="t" style={{ ...rowLabel, color: 'var(--neg)' }}>{t('Delete everything on this phone')}</span></span></button></div>
      </div>
    </>
  )
}

function exportCsv(s: State) {
  const q = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`
  const rows = [[t('Group'), t('Date'), t('Expense'), t('Currency'), t('Amount'), t('Paid by'), t('Split')]]
  for (const g of s.groups) for (const e of g.expenses) {
    const c = expCur(g, e), sh = shares(e, c)
    rows.push([g.name, e.date, e.desc, c, (e.amount / 100).toFixed(2),
      Object.entries(e.paid).map(([k, v]) => `${person(g, k).name} ${(v / 100).toFixed(2)}`).join('; '),
      Object.entries(sh).map(([k, v]) => `${person(g, k).name} ${(v / 100).toFixed(2)}`).join('; ')])
  }
  const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'split-export.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// ---------------- Group ----------------
export function expMeta(g: Group, e: Expense) {
  const sh = shares(e, expCur(g, e)), me = g.me
  const payers = Object.keys(e.paid).filter(k => e.paid[k])
  const pt = payers.length === 1 && payers[0] === me ? t('You paid') : t('{names} paid', { names: payers.map(k => nameOf(g, k)).join(' + ') })
  const ins = Object.keys(sh).filter(k => sh[k])
  const it = e.split.mode === 'items' ? t('by item') : e.split.mode === 'amounts' ? t('custom amounts') : ins.length === g.people.length ? t('all in') : t('{n} of {total} in', { n: ins.length, total: g.people.length })
  const net = (e.paid[me] || 0) - (sh[me] || 0)
  return { line: `${pt} · ${it}`, net, inIt: !!(sh[me] || e.paid[me]) }
}

function potLine(g: Group, b: Record<string, number>) {
  const cr = g.people.filter(p => b[p.id] > 0), db = g.people.filter(p => b[p.id] < 0)
  const T = <b>{fmt(cr.reduce((a, p) => a + b[p.id], 0), g.cur)}</b>
  const n = (p: { id: string; name: string }) => (p.id === g.me ? t('you') : p.name)
  const getters = list(cr.map(n)), payers = list(db.map(n))
  const meGets = cr.some(p => p.id === g.me) && cr.length === 1
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1)
  if (meGets) return tj('You get back {amt}, exactly what {payers} owe together.', { amt: T, payers })
  return tj(cr.length === 1 ? '{getters} gets back {amt}, exactly what {payers} owe together.' : '{getters} get back {amt}, exactly what {payers} owe together.', { getters: cap(getters), amt: T, payers })
}

export function GroupView({ g: g0 }: { g: Group }) {
  // Debts never mix currencies: pick one to see its balances and plan. Expenses below show all.
  const curs = groupCurs(g0), multi = curs.length > 1
  const [pick, setPick] = useState<Cur>(g0.cur)
  const g = inCur(g0, curs.includes(pick) ? pick : g0.cur)
  const me = g.me, b = groupBalances(g), pl = groupPlan(g), mb = b[me] || 0, cur = g.cur
  const lbl = mb < 0 ? t('You owe') : mb > 0 ? t('You’re owed') : t('You’re even')
  const mine = pl.filter(x => x.from === me), toMe = pl.filter(x => x.to === me)
  const bold = (pid: string, amt: number) => <b>{person(g, pid).name} {fmt(amt, cur)}</b>
  const join = (els: any[]) => els.flatMap((el, i) => (i ? [t(' and '), el] : [el]))
  let sub
  if (mb < 0) sub = tj('Pay {who} and you’re even.', { who: join(mine.map(x => bold(x.to, x.amt))) })
  else if (mb > 0) sub = toMe.length > 2 ? t('{n} people pay you back.', { n: toMe.length })
    : tj(toMe.length > 1 ? '{who} pay you.' : '{who} pays you.', { who: join(toMe.map(x => bold(x.from, x.amt))) })
  else sub = pl.length ? t('Others still have payments to make.') : g.expenses.length ? t('Everyone’s even. Nice.') : t('Tap + to add the first expense.')
  const short = fmt(Math.abs(mb), cur).replace(/[.,]00$/, '')
  const whyLbl = short.length <= 8 ? t('Why {amt}?', { amt: short }) : t('See why')
  const max = Math.max(1, ...Object.values(b).map(Math.abs))
  const anyOpen = Object.values(b).some(v => v)
  const expenses = g0.expenses.slice().sort((x, y) => (y.date + y.at).localeCompare(x.date + x.at))
  const code = (c: Cur) => (multi ? c + ' ' : '')
  const myIn = (c: Cur) => groupBalances(inCur(g0, c))[me] || 0
  return (
    <>
      <Top>
        <div class="appbar">
          <button class="ib" aria-label={t('Back to groups')} onClick={() => go({ tab: 'groups' })}><Ic n="back" /></button>
          <div class="h-sm">{g.name}</div>
          <button class="ib" aria-label={t('Group settings')} onClick={() => openSheet({ type: 'gset', gid: g.id })}><Ic n="gear" /></button>
          <button class="ib" aria-label={g.sync ? t('Shared, see link') : t('Invite people')} onClick={() => openSheet({ type: 'share', gid: g.id })}><Ic n="share" /></button>
        </div>
        <div class="hero">
          {multi && <div class="seg cur-seg" role="group" aria-label={t('Currency')}>{curs.map(c =>
            <button class={c === cur ? 'on' : ''} aria-pressed={c === cur} onClick={() => setPick(c)}>{c}{myIn(c) ? <i class={myIn(c) < 0 ? 'neg' : 'pos'} /> : null}</button>)}</div>}
          <div class="lbl">{lbl}</div>
          <HeroMoney c={Math.abs(mb)} cur={cur} />
          <div class="hero-sub">{sub}</div>
          <div class="hero-row">
            {pl.length > 0 && <button class="btn pri" onClick={() => openSheet({ type: 'settle', gid: g.id, cur })}>{t('Settle up')}</button>}
            {mb !== 0 && <button class="btn" onClick={() => openSheet({ type: 'why', gid: g.id, pid: me, cur })}>{whyLbl}</button>}
          </div>
        </div>
      </Top>
      <div class="body">
        {g.sync?.error && <div class="card blk" style={{ background: 'var(--mine)', padding: '10px 14px' }}><p class="hint">{t(g.sync.error)}. {t('Your changes are saved on this phone and will sync later.')}</p></div>}
        {g.expenses.length > 0 && !anyOpen && (
          <button class="card row" style={{ borderRadius: 22 }} onClick={() => openSheet({ type: 'settle', gid: g.id, cur })}>
            <span class="tile" style={{ background: '#DDF2E7', color: 'var(--pos)' }}><Ic n="check" /></span>
            <span class="main"><span class="t">{t('Everyone’s settled')}</span><span class="s">{plural(g.settlements.length, '1 payment · see the summary', '{n} payments · see the summary')}</span></span><Chev />
          </button>
        )}
        {g.expenses.length > 0 && anyOpen && (
          <div class="card bals">
            <div class="bal-head"><span class="lbl">{t('Balances')}</span><span class="legend"><span><i style={{ background: 'var(--neg-bar)' }} />{t('owes')}</span><span><i style={{ background: 'var(--pos-bar)' }} />{t('is owed')}</span></span></div>
            {g.people.map(p => {
              const v = b[p.id] || 0, w = Math.max(2, Math.round((Math.abs(v) / max) * 100)), isMe = p.id === me
              return (
                <button class={`bal ${v ? '' : 'even'}`} key={p.id} onClick={() => openSheet({ type: 'why', gid: g.id, pid: p.id, cur })}
                  aria-label={`${nameOf(g, p.id)}: ${v < 0 ? t('owes') : v > 0 ? t('is owed') : t('even')} ${fmt(Math.abs(v), cur)}`}>
                  <span class="nm">{isMe ? <b>{t('You')}</b> : p.name}</span>
                  <span class="L">{v < 0 && <span class="bn" style={{ width: w + '%' }} />}</span>
                  <span class="R">{v > 0 && <span class="bp" style={{ width: w + '%' }} />}</span>
                  <span class={`m ${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}`}>{v ? (isMe ? <b>{shortSigned(v)}</b> : shortSigned(v)) : t('even')}</span>
                </button>
              )
            })}
            <div class="pot">{potLine(g, b)}</div>
          </div>
        )}
        <div class="sec"><span class="lbl">{t('Expenses')}</span><span class="lbl m">{curs.map(c => code(c) + fmt(groupTotal(inCur(g0, c)), c, { sym: false })).join(' · ')}</span></div>
        <div class="card">
          {expenses.length ? expenses.map(e => {
            const mm = expMeta(g0, e), ec = expCur(g0, e)
            return (
              <button class="row" key={e.id} onClick={() => openSheet({ type: 'exp', gid: g.id, eid: e.id })}>
                <span class="main">
                  <span class="ln" style={{ padding: 0 }}><span class="k t">{e.desc}</span><span class="dots" /><span class="m">{code(ec)}{fmt(e.amount, ec, { sym: false })}</span></span>
                  <span class="ln" style={{ padding: 0, alignItems: 'center' }}><span class="k s">{fmtDate(e.date)} · {mm.line}</span><span style={{ flex: 1 }} />
                    {mm.inIt ? <span class={`m ${mm.net > 0 ? 'pos' : mm.net < 0 ? 'neg' : 'mut'}`} style={{ fontSize: 12.5 }}>{t('you')} {fmt(mm.net, ec, { sign: true, sym: false })}</span> : <span class="m mut" style={{ fontSize: 12.5 }}>{t('not in')}</span>}
                  </span>
                </span>
              </button>
            )
          }) : <div class="empty">{tj('Nothing yet. Tap {plus} to add the first expense.', { plus: <b>+</b> })}</div>}
        </div>
        {g0.settlements.length > 0 && <>
          <div class="sec"><span class="lbl">{t('Payments')}</span></div>
          <div class="card">{g0.settlements.slice().reverse().map(x => (
            <div class="row" key={x.id}><span class="main"><span class="ln" style={{ padding: 0 }}><span class="k" style={{ fontSize: 14.5, color: 'var(--muted)' }}>{payLine(g, x.from, x.to)}</span><span class="dots" /><span class="m mut" style={{ fontSize: 14 }}>{code(expCur(g0, x))}{fmt(x.amt, expCur(g0, x), { sym: false })}</span></span></span><span class="paid">{t('Paid')}</span></div>
          ))}</div>
        </>}
      </div>
    </>
  )
}

/** "You paid Ana" / "Ana paid you" / "Ana paid Bruno" */
export function payLine(g: Group, from: string, to: string) {
  if (from === g.me) return t('You paid {name}', { name: person(g, to).name })
  if (to === g.me) return t('{name} paid you', { name: person(g, from).name })
  return t('{from} paid {to}', { from: person(g, from).name, to: person(g, to).name })
}

// ---------------- Welcome ----------------
export function Welcome({ onDone }: { onDone: (name: string, cur: Cur) => void }) {
  const [name, setName] = useState('')
  const [cur, setCur] = useState<Cur>('USD')
  return (
    <>
      <Top pb={52}><div class="appbar" /><div class="hero" style={{ gap: 12 }}>
        <div class="h-title" style={{ fontSize: 34, lineHeight: 1.05 }}>{t('Split bills without the math.')}</div>
        <div class="hero-sub" style={{ fontSize: 15.5 }}>{t('No account, no password. Friends don’t need the app.')}</div></div></Top>
      <div class="body" style={{ paddingBottom: 40 }}>
        <form class="card blk welcome" onSubmit={e => { e.preventDefault(); if (name.trim()) onDone(name.trim(), cur) }}>
          <label class="lbl" for="wname">{t('What should friends call you?')}</label>
          <input id="wname" class="txtin" style={{ flex: 'none', height: 50 }} value={name} onInput={e => setName(e.currentTarget.value)} placeholder={t('Your first name')} autocomplete="given-name" enterkeyhint="go" />
          <label class="lbl" for="wcur">{t('Usual currency')}</label>
          <CurSelect id="wcur" style={{ flex: 'none', height: 50 }} value={cur} onChange={setCur} />
          <button class="btn pri cta" type="submit" disabled={!name.trim()}>{t('Start')}</button>
        </form>
        <p class="hint" style={{ textAlign: 'center' }}>{t('Your name is only shown to people you split with.')}</p>
      </div>
    </>
  )
}

/** Hidden: tap "You" five times to show screen measurements, for layout bugs on real phones. */
let taps = 0, tapT: ReturnType<typeof setTimeout> | undefined
function diagTap() {
  taps++; clearTimeout(tapT); tapT = setTimeout(() => { taps = 0 }, 1500)
  if (taps < 5) return
  taps = 0
  const old = document.querySelector('.app .diag'); if (old) { old.remove(); return }
  const probe = (css: string) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;' + css; document.body.appendChild(d); const r = d.getBoundingClientRect(); d.remove(); return r }
  const app = document.querySelector('.app')!.getBoundingClientRect()
  const lines = [
    `standalone mq: ${matchMedia('(display-mode: standalone)').matches}  nav.standalone: ${(navigator as any).standalone}`,
    `screen: ${screen.width}x${screen.height}  inner: ${innerWidth}x${innerHeight}  dpr: ${devicePixelRatio}`,
    `visualViewport: ${visualViewport?.width}x${visualViewport?.height}  clientH: ${document.documentElement.clientHeight}`,
    `fixed inset0 h: ${probe('top:0;bottom:0').height}  100lvh: ${probe('height:100lvh').height}  100svh: ${probe('height:100svh').height}  100dvh: ${probe('height:100dvh').height}`,
    `safe top/bottom: ${probe('height:env(safe-area-inset-top)').height} / ${probe('height:env(safe-area-inset-bottom)').height}`,
    `.app: top ${app.top} bottom ${app.bottom}  html class: ${document.documentElement.className || '-'}`,
    `ua: ${navigator.userAgent}`,
  ]
  const d = document.createElement('div'); d.className = 'diag'; d.textContent = lines.join('\n') + '\n\n(tap here to close)'
  d.onclick = () => d.remove()
  document.querySelector('.app')!.appendChild(d)
}

/** Make an empty group and open its settings to name it and add people. */
function newGroup() {
  const s = getState()
  const id = createGroup(t('New group'), s.defaultCur)
  go({ tab: 'groups', gid: id })
  setTimeout(() => openSheet({ type: 'gset', gid: id }), 50)
}
