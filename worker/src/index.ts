// Split sync relay.
// Stores an append-only list of encrypted operations per shared group ("room").
// It never sees the encryption key: the key lives in the share link's #fragment.
// Writers prove they have the link with a token derived one-way from the key;
// we only keep a SHA-256 hash of that token.

import { DurableObject } from 'cloudflare:workers'

export interface Env { ROOMS: DurableObjectNamespace<Room>; ALLOWED_ORIGINS: string }

const MAX_BODY = 512 * 1024          // per request
const MAX_OP = 96 * 1024             // per encrypted op
const MAX_ROOM_BYTES = 20 * 1024 * 1024
const READ_BUDGET = 1024 * 1024      // per read response
const ID_RE = /^[A-Za-z0-9_-]{16,64}$/
const OP_ID_RE = /^[A-Za-z0-9_-]{4,64}$/

const sha256 = async (s: string) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}
const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } })

type InOp = { id: string; data: string }

export class Room extends DurableObject<Env> {
  sql = this.ctx.storage.sql
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
                   CREATE TABLE IF NOT EXISTS ops (seq INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, at INTEGER NOT NULL);`)
    // v2: op ids make re-sent ops (after a lost response) harmless.
    const cols = this.sql.exec<{ name: string }>(`SELECT name FROM pragma_table_info('ops')`).toArray().map(c => c.name)
    if (!cols.includes('op_id')) this.sql.exec(`ALTER TABLE ops ADD COLUMN op_id TEXT`)
    this.sql.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ops_opid ON ops(op_id)`)
  }
  private get(k: string) { return this.sql.exec<{ v: string }>(`SELECT v FROM meta WHERE k=?`, k).toArray()[0]?.v }
  private put(k: string, v: string | number) { this.sql.exec(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, k, String(v)) }

  async create(hash: string) {
    if (this.get('auth')) return { status: 409 }
    this.put('auth', hash); this.put('bytes', 0)
    return { status: 201 }
  }
  async append(hash: string, ops: InOp[]) {
    const h = this.get('auth')
    if (!h) return { status: 404 }
    if (h !== hash) return { status: 403 }
    let bytes = Number(this.get('bytes') || 0)
    const add = ops.reduce((a, o) => a + o.data.length, 0)
    if (bytes + add > MAX_ROOM_BYTES) return { status: 507, error: 'room full' }
    const now = Date.now()
    for (const o of ops) {
      const r = this.sql.exec(`INSERT OR IGNORE INTO ops (data, at, op_id) VALUES (?, ?, ?)`, o.data, now, o.id)
      if (r.rowsWritten) bytes += o.data.length
    }
    this.put('bytes', bytes)
    const head = this.sql.exec<{ m: number | null }>(`SELECT MAX(seq) AS m FROM ops`).one().m ?? 0
    return { status: 200, head }
  }
  async read(hash: string, after: number) {
    const h = this.get('auth')
    if (!h) return { status: 404 }
    if (h !== hash) return { status: 403 }
    const ops: { seq: number; data: string }[] = []
    let size = 0
    for (const row of this.sql.exec<{ seq: number; data: string }>(`SELECT seq, data FROM ops WHERE seq > ? ORDER BY seq LIMIT 2000`, after)) {
      if (ops.length && size + row.data.length > READ_BUDGET) break
      ops.push(row); size += row.data.length
    }
    const head = this.sql.exec<{ m: number | null }>(`SELECT MAX(seq) AS m FROM ops`).one().m ?? 0
    return { status: 200, ops, head }
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('origin') || ''
    const allowed = env.ALLOWED_ORIGINS.split(',').map(s => s.trim())
    const cors: HeadersInit = allowed.includes(origin)
      ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS', 'access-control-allow-headers': 'authorization,content-type', 'access-control-max-age': '86400', vary: 'origin' }
      : {}
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    const url = new URL(req.url)
    const m = url.pathname.match(/^\/r\/([^/]+)(\/ops)?$/)
    if (!m) return json({ ok: true, service: 'split-sync' }, 200, cors)
    const room = m[1]
    if (!ID_RE.test(room)) return json({ error: 'bad room' }, 400, cors)
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    if (!/^[a-f0-9]{64}$/.test(token)) return json({ error: 'missing token' }, 401, cors)
    const hash = await sha256(token)
    const stub = env.ROOMS.get(env.ROOMS.idFromName(room))

    if (req.method === 'PUT' && !m[2]) {
      const r = await stub.create(hash)
      return json(r, r.status, cors)
    }
    if (req.method === 'POST' && m[2]) {
      const len = Number(req.headers.get('content-length'))
      if (!len) return json({ error: 'length required' }, 411, cors)
      if (len > MAX_BODY) return json({ error: 'too large' }, 413, cors)
      const text = await req.text()
      if (text.length > MAX_BODY) return json({ error: 'too large' }, 413, cors)
      let body: { ops?: unknown }
      try { body = JSON.parse(text) } catch { return json({ error: 'bad json' }, 400, cors) }
      const raw = body.ops
      if (!Array.isArray(raw) || !raw.length || raw.length > 500) return json({ error: 'bad ops' }, 400, cors)
      // Accept {id, data} (current) or a bare string (first app version).
      const ops: InOp[] = []
      for (const o of raw) {
        const op = typeof o === 'string' ? { id: crypto.randomUUID(), data: o } : o as InOp
        if (!op || typeof op.data !== 'string' || op.data.length > MAX_OP || typeof op.id !== 'string' || !OP_ID_RE.test(op.id.replace(/-/g, '_'))) return json({ error: 'bad ops' }, 400, cors)
        ops.push(op)
      }
      const r = await stub.append(hash, ops)
      return json(r, r.status, cors)
    }
    if (req.method === 'GET' && m[2]) {
      const after = Math.max(0, Number(url.searchParams.get('after') || 0) | 0)
      const r = await stub.read(hash, after)
      return json(r, r.status, cors)
    }
    return json({ error: 'not found' }, 404, cors)
  },
} satisfies ExportedHandler<Env>
