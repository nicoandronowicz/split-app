import { useEffect, useState } from 'preact/hooks'
import { fmt } from '../money'
import { plural, t } from '../i18n'
import { ago, findGroup, getState, groupTotal, type Group } from '../model'
import type { Shared } from '../sync/ops'
import { fetchRoom, fmtSynced, joinRoom, lastSynced, linkFor, shareGroup, syncEnabled, syncGroup } from '../sync/sync'
import { Chev, Ic, SheetTop, Top } from './bits'
import { closeSheet, go, showToast } from './nav'

async function sendLink(g: Group, link: string) {
  const text = t('Join "{name}" to split expenses. No app or account needed.', { name: g.name })
  try {
    if (navigator.share) { await navigator.share({ title: g.name, text, url: link }); return }
  } catch { return /* cancelled */ }
  try { await navigator.clipboard.writeText(link); showToast(t('Link copied')) } catch { showToast(t('Couldn’t copy. Select the link and copy it.')) }
}

export function ShareSheet({ gid }: { gid: string }) {
  const g = findGroup(getState(), gid)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!g) return null
  const link = linkFor(g)
  const others = g.people.filter(p => p.id !== g.me)
  const joined = (pid: string) => !!g.claims?.[pid]

  async function create() {
    setBusy(true); setErr('')
    try { const l = await shareGroup(gid); await sendLink(findGroup(getState(), gid)!, l) }
    catch { setErr(t('Couldn’t create the link. Check your connection and try again.')) }
    finally { setBusy(false) }
  }

  return (
    <>
      <SheetTop left={<button class="tl" onClick={closeSheet}>{t('Close')}</button>}>
        <div class="stitle"><div class="sheet-ttl">{link ? t('{name} is shared', { name: g.name }) : t('Invite people to {name}', { name: g.name })}</div>
          <div class="sheet-sub">{link ? t(fmtSynced(g)) + (lastSynced(g) ? ` · ${ago(lastSynced(g)!).toLowerCase()}` : '') : t('Optional. You can keep tracking everything yourself.')}</div></div>
      </SheetTop>
      <div class="sheet-scroll">
        {!syncEnabled && <div class="card blk"><p class="hint">{t('Sharing isn’t switched on in this version yet.')}</p></div>}
        {link && <div class="card linkbox"><span class="m" style={{ userSelect: 'all' }}>{link.replace(/^https?:\/\//, '').slice(0, 42)}…</span>
          <button class="btn" style={{ height: 40 }} onClick={() => { navigator.clipboard?.writeText(link).then(() => showToast(t('Link copied')), () => {}) }}><Ic n="copy" />{t('Copy')}</button></div>}
        <div class="card blk" style={{ gap: 4 }}>
          <div class="bul"><Ic n="check" /><span>{t('Opens in any browser. Nothing to install, no account.')}</span></div>
          <div class="bul"><Ic n="check" /><span>{t('They tap their name from the list, and they’re in. Anyone with the link can add and edit expenses.')}</span></div>
          <div class="bul"><Ic n="lock" /><span>{t('The key is inside the link, so our server only stores scrambled data it can’t read.')}</span></div>
        </div>
        {link && others.length > 0 && <>
          <div class="sec"><span class="lbl">{t('Who’s joined')}</span></div>
          <div class="card">{others.map(p => <div class="row"><span class="av">{p.name[0]}</span><span class="main"><span class="t" style={{ fontSize: 15 }}>{p.name}</span></span>
            <span class={`s ${joined(p.id) ? 'ok' : 'mut'}`} style={{ fontSize: 13 }}>{joined(p.id) ? t('Joined') : t('Not yet')}</span></div>)}</div>
        </>}
        {err && <p class="hint bad" style={{ padding: '0 4px' }}>{err}</p>}
      </div>
      {syncEnabled && <div class="sheet-foot">
        {link
          ? <button class="btn pri cta" onClick={() => sendLink(g, link)}><Ic n="share" />{t('Send the link')}</button>
          : <button class="btn pri cta" disabled={busy} onClick={create}>{busy ? t('Creating a secure link…') : t('Create a share link')}</button>}
      </div>}
    </>
  )
}

type Loaded = { shared: Shared; seq: number }

export function JoinScreen({ room, keyStr }: { room: string; keyStr: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [err, setErr] = useState('')
  const [name, setName] = useState('')
  const [busyJoin, setBusyJoin] = useState(false)
  const s = getState()
  const existing = s.groups.find(g => g.sync?.room === room)

  useEffect(() => {
    if (existing) { void syncGroup(existing.id); go({ tab: 'groups', gid: existing.id }, true); return }
    fetchRoom(room, keyStr).then(r => setData({ shared: r.shared, seq: r.seq }), e => setErr((e as { status?: number }).status === 404 || (e as { status?: number }).status === 403 ? t('This link doesn’t work anymore. Ask for a new one.') : t('Couldn’t load the group. Check your connection and try again.')))
  }, [room])

  const join = (choice: { pid: string } | { name: string }) => {
    if (!data || busyJoin) return
    setBusyJoin(true)
    const gid = joinRoom(room, keyStr, data, choice)
    go({ tab: 'groups', gid }, true)
    showToast(t('You’re in {name}', { name: data.shared.name }))
  }
  const sh = data?.shared
  const inviter = sh ? sh.people.find(p => sh.claims[p.id]) : undefined
  const g: Group | undefined = sh ? ({ ...sh, id: '', me: '', at: 0 }) : undefined
  return (
    <div class="view">
      <Top pb={48}>
        <div class="appbar"><span class="badge"><Ic n="lock" />{t('Encrypted link')}</span></div>
        <div class="hero">
          {sh ? <>
            <div class="hero-sub">{inviter ? t('{name} invited you to', { name: inviter.name }) : t('You’re invited to')}</div>
            <div class="h-title" style={{ fontSize: 34 }}>{sh.name}</div>
            <div class="hero-sub">{plural(sh.people.length, '1 person', '{n} people')} · {t('{amt} so far', { amt: fmt(groupTotal(g!), sh.cur) })}</div>
          </> : <div class="hero-sub" style={{ fontSize: 16 }}>{err || t('Opening the group…')}</div>}
        </div>
      </Top>
      <div class="body" style={{ paddingBottom: 40 }}>
        {sh && <>
          <div class="sec"><span class="lbl">{t('Who are you?')}</span></div>
          <div class="card">{sh.people.map(p => {
            const taken = !!sh.claims[p.id]
            return <button class="row" onClick={() => { if (!taken || confirm(t('{name} already joined on another phone. Is that you on a new phone?', { name: p.name }))) join({ pid: p.id }) }}>
              <span class="av">{p.name[0]}</span><span class="main"><span class="t">{p.name}</span>{taken && <span class="s">{t('Already joined')}</span>}</span><Chev /></button>
          })}</div>
          <form class="card blk" onSubmit={e => { e.preventDefault(); if (name.trim()) join({ name }) }}>
            <div class="lbl">{t('Not on the list?')}</div>
            <div class="prow"><input class="txtin" value={name} onInput={e => setName(e.currentTarget.value)} placeholder={t('Your name')} aria-label={t('Your name')} />
              <button class="btn pri" type="submit" style={{ height: 44 }} disabled={!name.trim() || busyJoin}>{t('Join')}</button></div>
          </form>
          <p class="hint" style={{ textAlign: 'center' }}>{t('No account or password. Your name is only shown to this group.')}</p>
        </>}
        {err && <button class="btn" style={{ alignSelf: 'center' }} onClick={() => go({ tab: 'groups' }, true)}>{t('Go to my groups')}</button>}
      </div>
    </div>
  )
}
