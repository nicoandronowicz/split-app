import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { CUR_LIST, curSym, decSep, heroParts, MINUS, type Cents, type Cur } from '../money'
import { locale } from '../i18n'

const SVG: Record<string, string> = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="15" width="7" height="5" rx="1.5"/><rect x="14" y="15" width="7" height="5" rx="1.5"/></svg>',
  act: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-3.6 3.8-5.3 7-5.3s6 1.7 7 5.3"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M8 8l4-4 4 4"/><path d="M6 12v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.7.8 2.8 2.6 3 5.2"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="3.5" y="8" width="17" height="11" rx="2.5"/><circle cx="16" cy="13.5" r="1.2" fill="currentColor"/></svg>',
  split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M12 12l6 6"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h12v17l-2.5-1.6L13 20.5l-2.5-1.6L8 20.5l-2-1.3z"/><path d="M9 8.5h6M9 12h6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="arr"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
}
export type IconName = keyof typeof SVG
/** Inline SVG icon. `display:contents` keeps the existing `.x svg` CSS working. */
export const Ic = ({ n }: { n: IconName }) => <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: SVG[n] }} />
export const Chev = () => <span style={{ color: '#B7BDB8', width: 18, display: 'grid', flex: '0 0 auto' }}><Ic n="chev" /></span>

/** Receipt line with dotted leader: label ........ amount */
export function Ln({ k, v, cls = '', vcls = '', vstyle }: { k: ComponentChildren; v?: ComponentChildren; cls?: string; vcls?: string; vstyle?: any }) {
  return <div class={`ln ${cls}`}><span class="k">{k}</span><span class="dots" />{v !== undefined && <span class={`m ${vcls}`} style={vstyle}>{v}</span>}</div>
}

export function Receipt({ children, torn = true, style }: { children: ComponentChildren; torn?: boolean; style?: any }) {
  return <div class="rcpt-w"><div class={`rcpt ${torn ? 'torn' : ''}`} style={style}>{children}</div></div>
}

// ---------- shrink-to-fit for big numbers ----------
let meas: HTMLSpanElement | null = null
export function fit(el: HTMLElement | HTMLInputElement | null) {
  if (!el) return
  const max = +(el.dataset.max || 56), min = +(el.dataset.min || 24)
  el.style.fontSize = max + 'px'
  if (!meas) { meas = document.createElement('span'); meas.className = 'meas money num'; document.querySelector('.app')?.appendChild(meas) }
  const cs = getComputedStyle(el)
  meas.style.font = cs.font; meas.style.fontStretch = cs.fontStretch; meas.style.letterSpacing = cs.letterSpacing; meas.style.fontSize = max + 'px'
  if (el instanceof HTMLInputElement) meas.textContent = el.value || el.placeholder || ''
  else meas.innerHTML = el.innerHTML
  const w = meas.getBoundingClientRect().width
  const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 4
  if (w > avail && avail > 0) el.style.fontSize = Math.max(min, Math.floor((max * avail) / w)) + 'px'
}
export const refitAll = () => document.querySelectorAll<HTMLElement>('.app .fit').forEach(fit)

export function HeroMoney({ c, cur, max = 58, min = 26, sign = false, style }: { c: Cents; cur: Cur; max?: number; min?: number; sign?: boolean; style?: any }) {
  const ref = useRef<HTMLDivElement>(null)
  const p = heroParts(c, cur)
  useLayoutEffect(() => fit(ref.current), [c, cur])
  return (
    <div ref={ref} class="num money fit" data-max={max} data-min={min} style={style}>
      {sign && c < 0 && <span class="sg">{MINUS}</span>}<span class="cur">{curSym(cur)}</span>{p.int}{p.dec && <span class="dec">{decSep()}{p.dec}</span>}
    </div>
  )
}

export function Top({ children, pb }: { children: ComponentChildren; pb?: number }) {
  return <div class="top" style={pb !== undefined ? { paddingBottom: pb } : undefined}><div class="status" />{children}</div>
}

export function SheetTop({ left, center, right, children, pb }: { left?: ComponentChildren; center?: ComponentChildren; right?: ComponentChildren; children?: ComponentChildren; pb?: number }) {
  return (
    <div class="sheet-top" style={pb !== undefined ? { paddingBottom: pb } : undefined}>
      <div class="grab" />
      <div class="sbar"><span class="l">{left}</span><span class="c">{center}</span><span class="r">{right}</span></div>
      {children}
    </div>
  )
}

/** "ARS · Peso argentino": code first, name in the app's language. The closed select shows the code. */
export const CurOptions = () => <>{CUR_LIST.map(c => <option value={c}>{curLabel(c)}</option>)}</>
const names = new Map<string, Intl.DisplayNames>()
export function curLabel(c: Cur) {
  try {
    const loc = locale(); let dn = names.get(loc)
    if (!dn) { dn = new Intl.DisplayNames([loc], { type: 'currency' }); names.set(loc, dn) }
    const n = dn.of(c) ?? ''
    return n ? `${c} · ${n[0].toUpperCase()}${n.slice(1)}` : c
  } catch { return c }
}

/** Currency picker that shows just the code when closed and "code · name" in the list. */
export function CurSelect({ value, onChange, disabled, style, id }: { value: Cur; onChange: (c: Cur) => void; disabled?: boolean; style?: any; id?: string }) {
  return (
    <label class={`txtin cursel ${disabled ? 'dis' : ''}`} style={style}>{value}
      <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.currentTarget.value as Cur)}><CurOptions /></select>
    </label>
  )
}
