import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { curSym, decOf as decCur, eachText, fmt, liveFormat, parseAmt, shares, type Cur, type Pid } from '../money'
import { list, t, tj } from '../i18n'
import { createSoloGroup, findGroup, getState, person, saveExpense, uid, type Group } from '../model'
import { Ic, Ln, Receipt, SheetTop, fit, type IconName, CurOptions } from './bits'
import { amountOf, check, newDraft, newTmp, toExpense, type Draft } from './draft'
import { closeSheet, go, openSheet, showToast } from './nav'

export function openAdd(gid: string | null) {
  const s = getState()
  const g = gid ? findGroup(s, gid) : undefined
  const draft = g ? newDraft(g) : newDraft(newTmp(s.myName, s.defaultCur), { home: true })
  openSheet({ type: 'add', draft, step: 1 })
}

const decOf = (g: Group) => decCur(g.cur)

/** Small amount field. Module-level so it keeps focus while the sheet re-renders. */
function MoneyIn({ value, onSet, label, g }: { value: string; onSet: (v: string) => void; label: string; g: Group }) {
  return <span class="mny"><i aria-hidden="true">{curSym(g.cur)}</i><input class="numin" inputmode={decOf(g) ? 'decimal' : 'numeric'} placeholder="0" value={value} aria-label={label}
    onInput={e => { const v = liveFormat(e.currentTarget.value, g.cur); e.currentTarget.value = v; onSet(v) }} /></span>
}
/** Card title with a small icon. */
const Lbl = ({ ic, children }: { ic: IconName; children: string }) => <div class="lbl ico"><Ic n={ic} />{children}</div>

export function AddSheet({ init, step: step0 }: { init: Draft; step: 1 | 2 }) {
  const [d, setD] = useState<Draft>(init)
  const [step, setStep] = useState(step0)
  const s = getState()
  const g0: Group | undefined = d.gid === null ? d.tmp : findGroup(s, d.gid)
  if (!g0) return null
  // The sheet works in the expense's currency. For an existing group a different one is stored on the
  // expense; for a new expense "on its own" it becomes the new group's currency.
  const g: Group = d.cur && d.cur !== g0.cur ? { ...g0, cur: d.cur } : g0
  const up = (o: Partial<Draft>) => setD(x => ({ ...x, ...o }))
  const cur = g.cur, T = amountOf(d, cur)
  const err = check(d, g)

  function save() {
    if (err || !g) return
    const e = toExpense(d, g)
    if (d.gid !== null && g.cur !== g0!.cur) e.cur = g.cur
    let snap: string, gid: string
    if (d.gid === null) {
      const others = g.people.filter(p => p.id !== g.me).map(p => p.name)
      const name = others.length ? t('With {names}', { names: list(others.length > 3 ? [...others.slice(0, 2), t('{n} more', { n: others.length - 2 })] : others) }) : d.desc.trim() || t('Split')
      gid = g.id
      snap = createSoloGroup({ ...g, name }, e)
    } else {
      gid = d.gid
      const r = saveExpense(gid, e, !!d.editId)
      if (r === null) { closeSheet(); showToast(t('This expense was deleted on another phone.')); return }
      snap = r
    }
    closeSheet()
    go({ tab: 'groups', gid })
    showToast(t(d.editId ? 'Saved {desc}' : 'Added {desc}', { desc: e.desc }), snap)
  }

  return step === 1 ? <Step1 d={d} g={g} up={up} setD={setD} next={() => T && setStep(2)} />
    : <Step2 d={d} g={g} up={up} back={() => setStep(1)} save={save} err={err} />
}

function AmountInput({ value, onChange, g, autoFocus }: { value: string; onChange: (v: string) => void; g: Group; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    fit(ref.current)
    if (autoFocus) try { ref.current?.focus({ preventScroll: true }) } catch { /* ignore */ }
  }, [])
  useLayoutEffect(() => fit(ref.current), [value])
  return <input ref={ref} class="amt-in fit" data-max="56" data-min="28" inputmode={decOf(g) ? 'decimal' : 'numeric'} autocomplete="off" placeholder="0"
    aria-label={t('Amount in {cur}', { cur: g.cur })} value={value} onInput={e => { const v = liveFormat(e.currentTarget.value, g.cur); e.currentTarget.value = v; onChange(v) }} />
}

function Step1({ d, g, up, setD, next }: { d: Draft; g: Group; up: (o: Partial<Draft>) => void; setD: (f: (d: Draft) => Draft) => void; next: () => void }) {
  const s = getState()
  const T = amountOf(d, g.cur)
  const descRef = useRef<HTMLInputElement>(null)
  const showDest = d.home && s.groups.length > 0
  const sugg = [...new Set(g.expenses.map(e => e.desc.split(' ')[0]).concat(
    [t('Dinner'), t('Groceries'), t('Taxi'), t('Drinks'), t('Lunch'), t('Coffee'), t('Fuel'), t('Hotel'), t('Tickets'), t('Rent')]))].slice(0, 12)
  const quick = <div class="meta qrow">{sugg.map(x => <button type="button" class="mchip" onClick={() => { up({ desc: x }); if (T) next() }}>{x}</button>)}</div>
  function dest(id: string) {
    setD(x => {
      const keep = { amtStr: x.amtStr, desc: x.desc, home: true, cur: x.cur }
      if (id === 'tmp') return newDraft(x.tmp ?? newTmp(s.myName, s.defaultCur), keep)
      return newDraft(findGroup(s, id)!, keep)
    })
  }
  return (
    <>
      <SheetTop left={<button class="tl" onClick={closeSheet}>{t('Cancel')}</button>} center={d.editId ? t('Edit expense') : t('New expense')} right={<span class="step">{t('1 of 2')}</span>}>
        <div class="amtrow"><label class="cur-chip pick">{g.cur}<Ic n="chev" />
          <select value={g.cur} aria-label={t('Currency')} onChange={e => { const c = e.currentTarget.value as Cur; up({ cur: c, amtStr: liveFormat(d.amtStr, c) }) }}>
            <CurOptions /></select></label>
          <AmountInput value={d.amtStr} g={g} autoFocus={!d.editId} onChange={v => up({ amtStr: v })} /></div>
        <form style={{ padding: '10px 20px 0', display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={e => { e.preventDefault(); next() }}>
          <input ref={descRef} class="desc-in" placeholder={t('What was it? Dinner, taxi, groceries…')} aria-label={t('What was it')} value={d.desc}
            onInput={e => up({ desc: e.currentTarget.value })} enterkeyhint="next" />
          {quick}
          {showDest && <>
            <div class="lbl" style={{ marginTop: 6, marginBottom: -4 }}>{t('Where does it go?')}</div>
            <div class="meta qrow">
              {[{ id: 'tmp', name: t('On its own') }, ...s.groups].map(x => {
                const on = x.id === 'tmp' ? d.gid === null : d.gid === x.id
                return <button type="button" class={`mchip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => dest(x.id)}>{x.id === 'tmp' && <Ic n="plus" />}{x.name}</button>
              })}
            </div></>}
          <button class="btn pri" type="submit" style={{ width: '100%', height: 50, fontSize: 16, marginTop: 10 }} disabled={!T}>{t('Next: who paid and who’s in')}</button>
        </form>
      </SheetTop>
      <div class="sheet-scroll" style={{ marginTop: -20, paddingTop: 12 }}>
        <p class="hint" style={{ padding: '0 4px' }}>{d.gid === null
          ? t('On its own: next you add who was there, by name. It shows up in your list like a small group, and you can add more to it later.')
          : t('In {name}. You paid and everyone’s in, unless you change it on the next step.', { name: g.name })}</p>
      </div>
    </>
  )
}

function Step2({ d, g, up, back, save, err }: { d: Draft; g: Group; up: (o: Partial<Draft>) => void; back: () => void; save: () => void; err: string | null }) {
  const cur = g.cur, me = g.me, T = amountOf(d, cur)
  const who = (pid: Pid) => (pid === me ? t('You') : person(g, pid).name)
  const toggle = (arr: Pid[], p: Pid) => (arr.includes(p) ? arr.filter(k => k !== p) : g.people.map(x => x.id).filter(k => k === p || arr.includes(k)))
  const sumStr = (m: Record<string, string>, ids?: Pid[]) => Object.entries(m).filter(([k]) => !ids || ids.includes(k)).reduce((a, [, v]) => a + parseAmt(v, cur), 0)
  const stat = (p: number) => p === T ? <span class="ok">{t('Adds up to {amt}', { amt: fmt(T, cur) })}</span> : p < T ? tj('{amt} left', { amt: <b>{fmt(T - p, cur)}</b> }) : <span class="bad">{t('{amt} too much', { amt: fmt(p - T, cur) })}</span>

  // people editing, only for a new expense "on its own"
  const [name, setName] = useState('')
  const s = getState()
  const known = d.gid === null ? [...new Set(s.groups.flatMap(x => x.people.map(p => p.name)))].filter(n => n !== s.myName && !g.people.some(p => p.name === n)).slice(0, 6) : []
  function addPerson(n: string) {
    n = n.trim(); if (!n || !d.tmp || g.people.some(p => p.name.toLowerCase() === n.toLowerCase())) return
    const id = uid()
    up({ tmp: { ...d.tmp, people: [...d.tmp.people, { id, name: n }] }, inIds: [...d.inIds, id] })
  }
  function rmPerson(id: Pid) {
    if (!d.tmp) return
    const { [id]: _a, ...paidStr } = d.paidStr; const { [id]: _b, ...partStr } = d.partStr
    up({ tmp: { ...d.tmp, people: d.tmp.people.filter(p => p.id !== id) }, inIds: d.inIds.filter(k => k !== id), paidStr, partStr,
      payer: d.payer === id ? me : d.payer, items: d.items.map(i => ({ ...i, in: i.in.filter(k => k !== id) })) })
  }

  const n = d.inIds.length
  const parts = sumStr(d.partStr, d.inIds)
  const itemsUsed = d.items.reduce((a, i) => a + parseAmt(i.amtStr, cur), 0)
  const rest = T - itemsUsed

  return (
    <>
      <SheetTop pb={36} left={<button class="tl" onClick={back}><Ic n="back" />{t('Back')}</button>}
        center={<span style={{ display: 'flex', gap: 5, justifyContent: 'center' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.desc || t('Expense')}</span><span>· {fmt(T, cur)}</span></span>}
        right={<span class="step">{t('2 of 2')}</span>} />
      <div class="sheet-scroll">
        {d.gid === null && (
          <div class="card blk">
            <div class="blk-h"><Lbl ic="users">{t('Who was there')}</Lbl><span class="hint">{t('No invites needed')}</span></div>
            <div class="chips">{g.people.map(p => p.id === me
              ? <span class="chip">{t('You')}</span>
              : <button class="chip" onClick={() => rmPerson(p.id)} aria-label={t('Remove {name}', { name: p.name })}>{p.name}<Ic n="x" /></button>)}</div>
            <form class="prow" onSubmit={e => { e.preventDefault(); addPerson(name); setName('') }}>
              <input class="txtin" placeholder={t('Type a name')} value={name} onInput={e => setName(e.currentTarget.value)} enterkeyhint="done" aria-label={t('Add a name')} />
              <button class="btn" type="submit" style={{ height: 44 }}>{t('Add')}</button></form>
            {known.length > 0 && <div class="chips">{known.map(k => <button class="chip sug" onClick={() => addPerson(k)}><Ic n="plus" />{k}</button>)}</div>}
          </div>
        )}
        {/* Splitting needs someone else: ask for people first, then show who paid and who's in. */}
        {d.gid === null && g.people.length < 2 ? <p class="hint" style={{ padding: '0 4px' }}>{t('Add at least one person. Then you pick who paid and who’s in.')}</p> : <>

        <div class="card blk"><Lbl ic="wallet">{t('Who paid')}</Lbl>
          {d.payMode === 'one' ? <>
            <div class="chips">{g.people.map(p => <button class={`chip ${p.id === d.payer ? 'sel' : 'off'}`} aria-pressed={p.id === d.payer} onClick={() => up({ payer: p.id })}>{who(p.id)}</button>)}</div>
            <button class="link" onClick={() => up({ payMode: 'many', paidStr: { [d.payer]: d.amtStr } })}><Ic n="plus" />{t('More than one person paid')}</button>
          </> : <>
            {g.people.map(p => <div class="prow"><span class="nm"><span class={`av ${p.id === me ? 'me' : ''}`}>{p.name[0]}</span>{who(p.id)}</span>
              <MoneyIn g={g} value={d.paidStr[p.id] || ''} label={t('{name} paid', { name: p.name })} onSet={v => up({ paidStr: { ...d.paidStr, [p.id]: v } })} /></div>)}
            <div class="blk-h"><span class="hint">{stat(sumStr(d.paidStr))}</span>
              <button class="link" onClick={() => { const top = Object.entries(d.paidStr).sort((a, b) => parseAmt(b[1], cur) - parseAmt(a[1], cur))[0]; up({ payMode: 'one', payer: top ? top[0] : me }) }}>{t('One person paid')}</button></div>
          </>}
        </div>

        <div class="card blk"><Lbl ic="split">{t('Who’s in this expense')}</Lbl>
          <div class="chips">{g.people.map(p => { const on = d.inIds.includes(p.id); return <button class={`chip ${on ? 'tick' : 'off out'}`} aria-pressed={on} onClick={() => up({ inIds: toggle(d.inIds, p.id) })}>{on && <Ic n="check" />}{who(p.id)}</button> })}</div>
          <div class="seg" role="group" aria-label={t('How to split')}>
            {/* "By item" is parked in the backlog; still offered when editing an expense that uses it. */}
            {([['equal', t('Equally')], ['amounts', t('Amounts')], ...(d.mode === 'items' ? [['items', t('By item')]] : [])] as ['equal' | 'amounts' | 'items', string][]).map(([k, l]) =>
              <button class={d.mode === k ? 'on' : ''} aria-pressed={d.mode === k} onClick={() => {
                const o: Partial<Draft> = { mode: k }
                if (k === 'amounts' && !Object.values(d.partStr).some(Boolean)) {
                  const ids = d.inIds, base = Object.fromEntries(ids.map(id => [id, '']))
                  const ev = shares({ amount: T, split: { mode: 'equal', in: ids } }, cur)
                  o.partStr = { ...base, ...Object.fromEntries(Object.entries(ev).map(([id, v]) => [id, liveFormat(fmt(v, cur, { sym: false }), cur)])) }
                }
                if (k === 'items' && !d.items.length) o.items = [{ id: uid(), name: '', amtStr: '', in: [] }]
                up(o)
              }}>{l}</button>)}
          </div>
          {d.mode === 'equal' && <p class="hint">{n ? tj(n === g.people.length ? 'Split equally between everyone: {each}.' : 'Split equally between {n}: {each}.', { n, each: <b>{eachText(T, d.inIds, cur, t)}</b> }) : t('Tap names to include people.')}</p>}
          {d.mode === 'amounts' && <>
            {d.inIds.map(k => <div class="prow"><span class="nm"><span class={`av ${k === me ? 'me' : ''}`}>{person(g, k).name[0]}</span>{who(k)}</span>
              <span class="pc">{T > 0 && parseAmt(d.partStr[k] || '', cur) ? Math.round(parseAmt(d.partStr[k], cur) / T * 100) + '%' : ''}</span>
              <MoneyIn g={g} value={d.partStr[k] || ''} label={t('{name}’s part', { name: person(g, k).name })} onSet={v => up({ partStr: { ...d.partStr, [k]: v } })} /></div>)}
            <p class="hint">{stat(parts)}</p></>}
          {d.mode === 'items' && <>
            <p class="hint">{t('Add what only some people had. Everything else is split between everyone in.')}</p>
            {d.items.map(it => {
              const setIt = (o: Partial<typeof it>) => up({ items: d.items.map(x => (x.id === it.id ? { ...x, ...o } : x)) })
              return (
                <div class="item" key={it.id}>
                  <div class="prow">
                    <input class="txtin" placeholder={t('Item, e.g. Wine')} value={it.name} aria-label={t('Item name')} onInput={e => setIt({ name: e.currentTarget.value })} />
                    <MoneyIn g={g} value={it.amtStr} label={t('Item amount')} onSet={v => setIt({ amtStr: v })} />
                    <button class="x" aria-label={t('Remove item')} onClick={() => up({ items: d.items.filter(x => x.id !== it.id) })}><Ic n="x" /></button>
                  </div>
                  <div class="chips">{g.people.map(p => { const on = it.in.includes(p.id); return <button class={`chip ${on ? '' : 'off out'}`} aria-pressed={on} onClick={() => setIt({ in: on ? it.in.filter(k => k !== p.id) : [...it.in, p.id] })}>{who(p.id)}</button> })}</div>
                </div>
              )
            })}
            <button class="link" onClick={() => up({ items: [...d.items, { id: uid(), name: '', amtStr: '', in: [] }] })}><Ic n="plus" />{t('Add an item')}</button>
            <p class="hint">{rest < 0 ? <span class="bad">{t('Items are {amt} over the total', { amt: fmt(-rest, cur) })}</span>
              : tj(n === g.people.length ? 'The rest, {rest}, is split between everyone{each}.' : 'The rest, {rest}, is split between {n}{each}.', { rest: <b>{fmt(rest, cur)}</b>, n, each: n && rest ? `: ${eachText(rest, d.inIds, cur, t)}` : '' })}</p>
          </>}
        </div>

        <Slip d={d} g={g} err={err} />
        </>}
      </div>
      <div class="sheet-foot"><button class="btn pri cta" disabled={!!err} onClick={save}>{err ?? (d.editId ? t('Save changes') : t('Add {amt}', { amt: fmt(T, cur) }))}</button></div>
    </>
  )
}

function Slip({ d, g, err }: { d: Draft; g: Group; err: string | null }) {
  const cur = g.cur, me = g.me, e = toExpense(d, g), sh = shares(e, cur)
  const who = (k: Pid) => (k === me ? t('You') : person(g, k).name)
  const names = (ids: Pid[]) => (ids.length === g.people.length ? t('everyone') : ids.map(who).join(', '))
  const F = (v: number) => fmt(v, cur, { sym: false })
  const payers = Object.keys(e.paid).filter(k => e.paid[k])
  const myPaid = e.paid[me] || 0, myPart = sh[me] || 0, net = myPaid - myPart
  let how = null
  if (e.split.mode === 'items') {
    const used = e.split.items.reduce((a, i) => a + i.amt, 0)
    how = <><div class="hd"><span>{t('How it splits')}</span><span /></div>
      {e.split.items.map(it => <Ln cls="mut" k={`${it.name || t('Item')} · ${names(it.in)}`} v={F(it.amt)} />)}
      {e.amount - used > 0 && <Ln cls="mut" k={`${t('The rest')} · ${names(e.split.in)}`} v={F(e.amount - used)} />}</>
  }
  return (
    <Receipt>
      {how}
      <div class="hd"><span class="ico"><Ic n="receipt" />{t('Each person’s part')}</span><span>{cur}</span></div>
      {g.people.map(p => sh[p.id] ? <Ln cls={p.id === me ? 'me' : ''} k={who(p.id)} v={F(sh[p.id])} />
        : <div class="ln mut"><span class="k">{who(p.id)}</span><span class="dots" style={{ opacity: .4 }} /><span class="m">{t('not in')}</span></div>)}
      <div class="hd"><span>{t('Paid')}</span><span /></div>
      {payers.length ? payers.map(k => <Ln cls={k === me ? 'me' : ''} k={who(k)} v={F(e.paid[k])} />) : <div class="ln mut"><span class="k">{t('No one yet')}</span></div>}
      {err ? <div class="ln tot warn"><span class="k">{err}</span></div> : <>
        <div class="rule2" />
        <Ln cls="tot" k={net > 0 ? t('You’ll be owed') : net < 0 ? t('You’ll owe') : t('Nothing changes for you')} v={fmt(net, cur, { sign: true, sym: false })} vcls={net > 0 ? 'pos' : net < 0 ? 'neg' : ''} />
        {(net || myPart) ? <div class="foot">{t('You paid {paid} and your share is {part}.', { paid: fmt(myPaid, cur), part: fmt(myPart, cur) })}</div> : null}
      </>}
    </Receipt>
  )
}
