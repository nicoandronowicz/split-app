import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { CURRENCIES, eachText, fmt, liveFormat, parseAmt, shares, type Pid } from '../money'
import { createSoloGroup, findGroup, getState, person, saveExpense, uid, type Group } from '../model'
import { Ic, Ln, Receipt, SheetTop, fit } from './bits'
import { amountOf, check, newDraft, newTmp, toExpense, type Draft } from './draft'
import { closeSheet, go, openSheet, showToast } from './nav'

export function openAdd(gid: string | null) {
  const s = getState()
  const g = gid ? findGroup(s, gid) : undefined
  const draft = g ? newDraft(g) : newDraft(newTmp(s.myName, s.defaultCur), { home: true })
  openSheet({ type: 'add', draft, step: 1 })
}

const decOf = (g: Group) => CURRENCIES[g.cur].dec

/** Small amount field. Module-level so it keeps focus while the sheet re-renders. */
function MoneyIn({ value, onSet, label, g }: { value: string; onSet: (v: string) => void; label: string; g: Group }) {
  return <input class="numin" inputmode={decOf(g) ? 'decimal' : 'numeric'} placeholder="0" value={value} aria-label={label}
    onInput={e => { const v = liveFormat(e.currentTarget.value, g.cur); e.currentTarget.value = v; onSet(v) }} />
}

export function AddSheet({ init, step: step0 }: { init: Draft; step: 1 | 2 }) {
  const [d, setD] = useState<Draft>(init)
  const [step, setStep] = useState(step0)
  const s = getState()
  const g: Group | undefined = d.gid === null ? d.tmp : findGroup(s, d.gid)
  if (!g) return null
  const up = (o: Partial<Draft>) => setD(x => ({ ...x, ...o }))
  const cur = g.cur, T = amountOf(d, cur)
  const err = check(d, g)

  function save() {
    if (err || !g) return
    const e = toExpense(d, g)
    let snap: string, gid: string
    if (d.gid === null) {
      const name = d.desc.trim() || 'Split'
      gid = g.id
      snap = createSoloGroup({ ...g, name }, e)
    } else {
      gid = d.gid
      snap = saveExpense(gid, e, !!d.editId)
    }
    closeSheet()
    go({ tab: 'groups', gid })
    showToast(d.editId ? `Saved ${e.desc}` : `Added ${e.desc}`, snap)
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
    aria-label={`Amount in ${g.cur}`} value={value} onInput={e => { const v = liveFormat(e.currentTarget.value, g.cur); e.currentTarget.value = v; onChange(v) }} />
}

function Step1({ d, g, up, setD, next }: { d: Draft; g: Group; up: (o: Partial<Draft>) => void; setD: (f: (d: Draft) => Draft) => void; next: () => void }) {
  const s = getState()
  const T = amountOf(d, g.cur)
  const descRef = useRef<HTMLInputElement>(null)
  const showDest = d.home && s.groups.length > 0
  const sugg = [...new Set(g.expenses.map(e => e.desc.split(' ')[0]).concat(['Dinner', 'Groceries', 'Taxi', 'Drinks']))].slice(0, 6)
  function dest(id: string) {
    setD(x => {
      const keep = { amtStr: x.amtStr, desc: x.desc, home: true }
      if (id === 'tmp') return newDraft(x.tmp ?? newTmp(s.myName, s.defaultCur), keep)
      return newDraft(findGroup(s, id)!, keep)
    })
  }
  return (
    <>
      <SheetTop left={<button class="tl" onClick={closeSheet}>Cancel</button>} center={d.editId ? 'Edit expense' : 'New expense'} right={<span class="step">1 of 2</span>}>
        <div class="amtrow"><span class="cur-chip">{g.cur}</span>
          <AmountInput value={d.amtStr} g={g} autoFocus={!d.editId} onChange={v => up({ amtStr: v })} /></div>
        <form style={{ padding: '10px 20px 0', display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={e => { e.preventDefault(); next() }}>
          <input ref={descRef} class="desc-in" placeholder="What was it? Dinner, taxi, groceries…" aria-label="What was it" value={d.desc}
            onInput={e => up({ desc: e.currentTarget.value })} enterkeyhint="next" />
          {showDest ? <>
            <div class="lbl" style={{ marginTop: 6, marginBottom: -4 }}>Where does it go?</div>
            <div class="meta" style={{ flexWrap: 'nowrap', overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -20px', padding: '0 20px' }}>
              {[{ id: 'tmp', name: 'On its own' }, ...s.groups].map(x => {
                const on = x.id === 'tmp' ? d.gid === null : d.gid === x.id
                return <button type="button" class={`mchip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => dest(x.id)}>{x.id === 'tmp' && <Ic n="plus" />}{x.name}</button>
              })}
            </div></>
            : <div class="meta" style={{ flexWrap: 'nowrap', overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -20px', padding: '0 20px' }}>
              {sugg.map(t => <button type="button" class="mchip" onClick={() => { up({ desc: t }); if (T) next(); }}>{t}</button>)}
            </div>}
          <button class="btn pri" type="submit" style={{ width: '100%', height: 50, fontSize: 16 }} disabled={!T}>Next: who paid and who’s in</button>
        </form>
      </SheetTop>
      <div class="sheet-scroll" style={{ marginTop: -20 }}>
        <p class="hint" style={{ padding: '4px 4px 0' }}>{d.gid === null
          ? 'On its own: next you add who was there, by name. It shows up in your list like a small group, and you can add more to it later.'
          : `In ${g.name}. You paid and everyone’s in, unless you change it on the next step.`}</p>
      </div>
    </>
  )
}

function Step2({ d, g, up, back, save, err }: { d: Draft; g: Group; up: (o: Partial<Draft>) => void; back: () => void; save: () => void; err: string | null }) {
  const cur = g.cur, me = g.me, T = amountOf(d, cur)
  const who = (pid: Pid) => (pid === me ? 'You' : person(g, pid).name)
  const toggle = (arr: Pid[], p: Pid) => (arr.includes(p) ? arr.filter(k => k !== p) : g.people.map(x => x.id).filter(k => k === p || arr.includes(k)))
  const sumStr = (m: Record<string, string>, ids?: Pid[]) => Object.entries(m).filter(([k]) => !ids || ids.includes(k)).reduce((a, [, v]) => a + parseAmt(v, cur), 0)
  const stat = (p: number) => p === T ? <span class="ok">Adds up to {fmt(T, cur)}</span> : p < T ? <><b>{fmt(T - p, cur)}</b> left</> : <span class="bad">{fmt(p - T, cur)} too much</span>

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
      <SheetTop pb={36} left={<button class="tl" onClick={back}><Ic n="back" />Back</button>}
        center={<span style={{ display: 'flex', gap: 5, justifyContent: 'center' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.desc || 'Expense'}</span><span>· {fmt(T, cur)}</span></span>}
        right={<span class="step">2 of 2</span>} />
      <div class="sheet-scroll">
        {d.gid === null && (
          <div class="card blk">
            <div class="blk-h"><span class="lbl">Who was there</span><span class="hint">No invites needed</span></div>
            <div class="chips">{g.people.map(p => p.id === me
              ? <span class="chip">You</span>
              : <button class="chip" onClick={() => rmPerson(p.id)} aria-label={`Remove ${p.name}`}>{p.name}<Ic n="x" /></button>)}</div>
            <form class="prow" onSubmit={e => { e.preventDefault(); addPerson(name); setName('') }}>
              <input class="txtin" placeholder="Type a name" value={name} onInput={e => setName(e.currentTarget.value)} enterkeyhint="done" aria-label="Add a name" />
              <button class="btn" type="submit" style={{ height: 44 }}>Add</button></form>
            {known.length > 0 && <div class="chips">{known.map(k => <button class="chip sug" onClick={() => addPerson(k)}><Ic n="plus" />{k}</button>)}</div>}
          </div>
        )}

        <div class="card blk"><div class="lbl">Who paid</div>
          {d.payMode === 'one' ? <>
            <div class="chips">{g.people.map(p => <button class={`chip ${p.id === d.payer ? 'sel' : 'off'}`} aria-pressed={p.id === d.payer} onClick={() => up({ payer: p.id })}>{who(p.id)}</button>)}</div>
            <button class="link" onClick={() => up({ payMode: 'many', paidStr: { [d.payer]: d.amtStr } })}><Ic n="plus" />More than one person paid</button>
          </> : <>
            {g.people.map(p => <div class="prow"><span class="nm"><span class={`av ${p.id === me ? 'me' : ''}`}>{p.name[0]}</span>{who(p.id)}</span>
              <MoneyIn g={g} value={d.paidStr[p.id] || ''} label={`${p.name} paid`} onSet={v => up({ paidStr: { ...d.paidStr, [p.id]: v } })} /></div>)}
            <div class="blk-h"><span class="hint">{stat(sumStr(d.paidStr))}</span>
              <button class="link" onClick={() => { const top = Object.entries(d.paidStr).sort((a, b) => parseAmt(b[1], cur) - parseAmt(a[1], cur))[0]; up({ payMode: 'one', payer: top ? top[0] : me }) }}>One person paid</button></div>
          </>}
        </div>

        <div class="card blk"><div class="lbl">Who’s in</div>
          <div class="chips">{g.people.map(p => { const on = d.inIds.includes(p.id); return <button class={`chip ${on ? '' : 'off out'}`} aria-pressed={on} onClick={() => up({ inIds: toggle(d.inIds, p.id) })}>{who(p.id)}</button> })}</div>
          <div class="seg" role="group" aria-label="How to split">
            {([['equal', 'Equally'], ['amounts', 'Amounts'], ['items', 'By item']] as const).map(([k, l]) =>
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
          {d.mode === 'equal' && <p class="hint">{n ? <>Split equally between {n === g.people.length ? 'everyone' : n}: <b>{eachText(T, d.inIds, cur)}</b>.</> : 'Tap names to include people.'}</p>}
          {d.mode === 'amounts' && <>
            {d.inIds.map(k => <div class="prow"><span class="nm"><span class={`av ${k === me ? 'me' : ''}`}>{person(g, k).name[0]}</span>{who(k)}</span>
              <span class="pc">{T > 0 && parseAmt(d.partStr[k] || '', cur) ? Math.round(parseAmt(d.partStr[k], cur) / T * 100) + '%' : ''}</span>
              <MoneyIn g={g} value={d.partStr[k] || ''} label={`${person(g, k).name}'s part`} onSet={v => up({ partStr: { ...d.partStr, [k]: v } })} /></div>)}
            <p class="hint">{stat(parts)}</p></>}
          {d.mode === 'items' && <>
            <p class="hint">Add what only some people had. Everything else is split between everyone in.</p>
            {d.items.map(it => {
              const setIt = (o: Partial<typeof it>) => up({ items: d.items.map(x => (x.id === it.id ? { ...x, ...o } : x)) })
              return (
                <div class="item" key={it.id}>
                  <div class="prow">
                    <input class="txtin" placeholder="Item, e.g. Wine" value={it.name} aria-label="Item name" onInput={e => setIt({ name: e.currentTarget.value })} />
                    <MoneyIn g={g} value={it.amtStr} label="Item amount" onSet={v => setIt({ amtStr: v })} />
                    <button class="x" aria-label="Remove item" onClick={() => up({ items: d.items.filter(x => x.id !== it.id) })}><Ic n="x" /></button>
                  </div>
                  <div class="chips">{g.people.map(p => { const on = it.in.includes(p.id); return <button class={`chip ${on ? '' : 'off out'}`} aria-pressed={on} onClick={() => setIt({ in: on ? it.in.filter(k => k !== p.id) : [...it.in, p.id] })}>{who(p.id)}</button> })}</div>
                </div>
              )
            })}
            <button class="link" onClick={() => up({ items: [...d.items, { id: uid(), name: '', amtStr: '', in: [] }] })}><Ic n="plus" />Add an item</button>
            <p class="hint">{rest < 0 ? <span class="bad">Items are {fmt(-rest, cur)} over the total</span>
              : <>The rest, <b>{fmt(rest, cur)}</b>, is split between {n === g.people.length ? 'everyone' : n}{n && rest ? `: ${eachText(rest, d.inIds, cur)}` : ''}.</>}</p>
          </>}
        </div>

        <Slip d={d} g={g} err={err} />
      </div>
      <div class="sheet-foot"><button class="btn pri cta" disabled={!!err} onClick={save}>{err ?? (d.editId ? 'Save changes' : 'Add ' + fmt(T, cur))}</button></div>
    </>
  )
}

function Slip({ d, g, err }: { d: Draft; g: Group; err: string | null }) {
  const cur = g.cur, me = g.me, e = toExpense(d, g), sh = shares(e, cur)
  const who = (k: Pid) => (k === me ? 'You' : person(g, k).name)
  const names = (ids: Pid[]) => (ids.length === g.people.length ? 'everyone' : ids.map(who).join(', '))
  const F = (v: number) => fmt(v, cur, { sym: false })
  const payers = Object.keys(e.paid).filter(k => e.paid[k])
  const myPaid = e.paid[me] || 0, myPart = sh[me] || 0, net = myPaid - myPart
  let how = null
  if (e.split.mode === 'items') {
    const used = e.split.items.reduce((a, i) => a + i.amt, 0)
    how = <><div class="hd"><span>How it splits</span><span /></div>
      {e.split.items.map(it => <Ln cls="mut" k={`${it.name || 'Item'} · ${names(it.in)}`} v={F(it.amt)} />)}
      {e.amount - used > 0 && <Ln cls="mut" k={`The rest · ${names(e.split.in)}`} v={F(e.amount - used)} />}</>
  }
  return (
    <Receipt>
      {how}
      <div class="hd"><span>Each person’s part</span><span>{cur}</span></div>
      {g.people.map(p => sh[p.id] ? <Ln cls={p.id === me ? 'me' : ''} k={who(p.id)} v={F(sh[p.id])} />
        : <div class="ln mut"><span class="k">{who(p.id)}</span><span class="dots" style={{ opacity: .4 }} /><span class="m">not in</span></div>)}
      <div class="hd"><span>Paid</span><span /></div>
      {payers.length ? payers.map(k => <Ln cls={k === me ? 'me' : ''} k={who(k)} v={F(e.paid[k])} />) : <div class="ln mut"><span class="k">No one yet</span></div>}
      {err ? <div class="ln tot warn"><span class="k">{err}</span></div> : <>
        <div class="rule2" />
        <Ln cls="tot" k={net > 0 ? 'You’ll be owed' : net < 0 ? 'You’ll owe' : 'Nothing changes for you'} v={fmt(net, cur, { sign: true, sym: false })} vcls={net > 0 ? 'pos' : net < 0 ? 'neg' : ''} />
        {(net || myPart) ? <div class="foot">You paid {fmt(myPaid, cur)}, your part is {fmt(myPart, cur)}.</div> : null}
      </>}
    </Receipt>
  )
}
