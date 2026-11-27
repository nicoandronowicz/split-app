// Talks to the relay: sends my encrypted changes, fetches everyone else's, replays them in order.
import { fmt } from '../money'
import { findGroup, getState, log, notePlan, subscribe, uid, update, type Group, type State } from '../model'
import { authToken, newKey, open, randomId, seal } from './crypto'
import { applyAll, applyOp, emptyShared, pickShared, type Env, type Shared } from './ops'

const BASE = (import.meta.env.VITE_SYNC_URL as string | undefined)?.replace(/\/$/, '') || ''
export const syncEnabled = !!BASE

async function api(path: string, key: string, init: RequestInit = {}) {
  const res = await fetch(BASE + path, { ...init, headers: { authorization: 'Bearer ' + (await authToken(key)), 'content-type': 'application/json', ...(init.headers || {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status })
  return body
}

export const linkFor = (g: Group) => g.sync ? `${location.origin}${import.meta.env.BASE_URL}#/j/${g.sync.room}.${g.sync.key}` : ''
export function parseJoin(hash: string): { room: string; key: string } | null {
  const m = hash.match(/^#\/j\/([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{40,64})$/)
  return m ? { room: m[1], key: m[2] } : null
}

/** Reads the whole log of a room and replays it. Used to preview a link before joining. */
export async function fetchRoom(room: string, key: string, after = 0, base: Shared = emptyShared()) {
  let seq = after, shared = base
  const envs: (Env & { seq: number })[] = []
  for (;;) {
    const r = await api(`/r/${room}/ops?after=${seq}`, key) as { ops: { seq: number; data: string }[]; head: number }
    for (const o of r.ops) {
      try { const env = await open<Env>(key, o.data); envs.push({ ...env, seq: o.seq }); shared = applyOp(shared, env) } catch { /* not ours / corrupted: skip */ }
      seq = o.seq
    }
    if (!r.ops.length || seq >= r.head) break
  }
  return { shared, seq, envs }
}

// ---------- share / join ----------
export async function shareGroup(gid: string): Promise<string> {
  const g = findGroup(getState(), gid)
  if (!g) throw new Error('No group')
  if (g.sync) return linkFor(g)
  const key = newKey(), room = randomId(16)
  await api(`/r/${room}`, key, { method: 'PUT' })
  update(s => {
    const x = findGroup(s, gid)!
    const snap: Shared = { ...pickShared(x), claims: { ...(x.claims || {}), [x.me]: s.deviceId } }
    x.claims = snap.claims
    x.solo = false
    const env = (op: Env['op']): Env => ({ id: uid(), dev: s.deviceId, who: x.me, at: Date.now(), op })
    x.sync = { room, key, seq: 0, base: emptyShared(), outbox: [env({ t: 'snap', g: snap })] }
  })
  await syncGroup(gid)
  return linkFor(findGroup(getState(), gid)!)
}

export function joinRoom(room: string, key: string, data: { shared: Shared; seq: number }, choice: { pid: string } | { name: string }): string {
  let gid = ''
  update(s => {
    const pid = 'pid' in choice ? choice.pid : uid()
    const env = (op: Env['op']): Env => ({ id: uid(), dev: s.deviceId, who: pid, at: Date.now(), op })
    const outbox: Env[] = []
    if ('name' in choice) outbox.push(env({ t: 'person', p: { id: pid, name: choice.name.trim() } }))
    outbox.push(env({ t: 'claim', pid }))
    const visible = applyAll(data.shared, outbox)
    const myName = 'name' in choice ? choice.name.trim() : visible.people.find(p => p.id === pid)?.name || ''
    if (!s.myName) s.myName = myName
    gid = uid()
    s.groups.unshift({ id: gid, ...visible, me: pid, at: Date.now(), sync: { room, key, seq: data.seq, base: data.shared, outbox } })
    log(s, { gid, kind: 'join', by: pid, name: myName })
  })
  void syncGroup(gid)
  return gid
}

// ---------- the sync itself ----------
const running = new Set<string>()

export async function syncGroup(gid: string) {
  const g0 = findGroup(getState(), gid)
  if (!g0?.sync || !BASE || running.has(gid)) return
  running.add(gid)
  const { room, key } = g0.sync
  try {
    // 1. send what I changed
    const unsent = g0.sync.outbox.filter(o => !o.sent)
    for (let i = 0; i < unsent.length; i += 100) {
      const chunk = unsent.slice(i, i + 100)
      const sealed = await Promise.all(chunk.map(({ sent: _s, ...env }) => seal(key, env)))
      await api(`/r/${room}/ops`, key, { method: 'POST', body: JSON.stringify({ ops: sealed }) })
      const ids = new Set(chunk.map(o => o.id))
      update(s => { const x = findGroup(s, gid); x?.sync?.outbox.forEach(o => { if (ids.has(o.id)) o.sent = true }) })
    }
    // 2. fetch everything new and replay it
    const g1 = findGroup(getState(), gid)!
    const { envs, seq } = await fetchRoom(room, key, g1.sync!.seq, g1.sync!.base)
    update(s => {
      const x = findGroup(s, gid)
      if (!x?.sync) return
      let base = x.sync.base
      const fresh = envs.filter(e => e.seq > x.sync!.seq)
      const remote = fresh.filter(e => e.dev !== s.deviceId)
      if (remote.some(e => e.op.t === 'exp' || e.op.t === 'expDel')) notePlan(x, describe(x, remote.find(e => e.op.t === 'exp' || e.op.t === 'expDel')!))
      for (const e of fresh) {
        if (e.dev !== s.deviceId) remoteLog(s, x, base, e)
        base = applyOp(base, e)
      }
      const seen = new Set(fresh.map(e => e.id))
      const outbox = x.sync.outbox.filter(o => !seen.has(o.id))
      Object.assign(x, applyAll(base, outbox))
      x.sync = { ...x.sync, base, seq: Math.max(seq, x.sync.seq), outbox, lastOk: Date.now(), error: undefined }
    })
  } catch (err) {
    const msg = (err as { status?: number }).status === 403 || (err as { status?: number }).status === 404 ? 'This link no longer works' : navigator.onLine ? 'Couldn’t reach the server' : 'Offline'
    const cur = findGroup(getState(), gid)
    if (cur?.sync && cur.sync.error !== msg) update(s => { const x = findGroup(s, gid); if (x?.sync) x.sync.error = msg })
  } finally {
    running.delete(gid)
  }
}

function describe(g: Group, e: Env) {
  const who = g.people.find(p => p.id === e.who)?.name || 'Someone'
  if (e.op.t === 'exp') return `${who} ${g.expenses.some(x => x.id === (e.op as { e: { id: string } }).e.id) ? 'edited' : 'added'} ${e.op.e.desc}`
  if (e.op.t === 'expDel') { const id = e.op.id; return `${who} deleted ${g.expenses.find(x => x.id === id)?.desc || 'an expense'}` }
  return 'Something changed'
}

function remoteLog(s: State, g: Group, base: Shared, e: Env) {
  const o = e.op
  if (o.t === 'exp') log(s, { gid: g.id, kind: base.expenses.some(x => x.id === o.e.id) ? 'edit' : 'exp', by: e.who, desc: o.e.desc, amount: o.e.amount })
  else if (o.t === 'expDel') log(s, { gid: g.id, kind: 'del', by: e.who, desc: base.expenses.find(x => x.id === o.id)?.desc || 'an expense' })
  else if (o.t === 'pay') log(s, { gid: g.id, kind: 'pay', from: o.s.from, to: o.s.to, amount: o.s.amt })
  else if (o.t === 'claim' && base.claims[o.pid] !== e.dev) {
    const name = base.people.find(p => p.id === o.pid)?.name ?? (g.people.find(p => p.id === o.pid)?.name || 'Someone')
    log(s, { gid: g.id, kind: 'join', by: o.pid, name })
  }
}

export async function syncAll() {
  if (!BASE) return
  await Promise.all(getState().groups.filter(g => g.sync).map(g => syncGroup(g.id)))
}

let started = false
export function startSync() {
  if (started || !BASE) return
  started = true
  let t: ReturnType<typeof setTimeout> | undefined
  // push soon after any local change that left something unsent
  subscribe(() => {
    if (!getState().groups.some(g => g.sync?.outbox.some(o => !o.sent))) return
    clearTimeout(t); t = setTimeout(syncAll, 600)
  })
  setInterval(() => { if (document.visibilityState === 'visible') void syncAll() }, 15000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void syncAll() })
  addEventListener('online', () => void syncAll())
  void syncAll()
}

export const fmtSynced = (g: Group) => !g.sync ? '' : g.sync.error ? g.sync.error : g.sync.outbox.some(o => !o.sent) ? 'Sending…' : g.sync.lastOk ? 'Up to date' : 'Connecting…'
export { fmt }
