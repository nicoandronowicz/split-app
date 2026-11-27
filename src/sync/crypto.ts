// End-to-end encryption for shared groups.
// The 32-byte key only ever lives on phones and in the share link's #fragment (never sent to any server).

const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0))

export const randomId = (bytes = 16) => b64u(crypto.getRandomValues(new Uint8Array(bytes)))
export const newKey = () => randomId(32)

/** Proof of having the link, derived one-way from the key. The server only stores a hash of this. */
export async function authToken(key: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('split-auth:' + key))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}

const keyCache = new Map<string, Promise<CryptoKey>>()
function aesKey(key: string) {
  let k = keyCache.get(key)
  if (!k) { k = crypto.subtle.importKey('raw', unb64u(key), 'AES-GCM', false, ['encrypt', 'decrypt']); keyCache.set(key, k) }
  return k
}

export async function seal(key: string, data: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), new TextEncoder().encode(JSON.stringify(data))))
  const out = new Uint8Array(iv.length + ct.length); out.set(iv); out.set(ct, iv.length)
  return b64u(out)
}

export async function open<T>(key: string, sealed: string): Promise<T> {
  const raw = unb64u(sealed)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await aesKey(key), raw.slice(12))
  return JSON.parse(new TextDecoder().decode(pt)) as T
}
