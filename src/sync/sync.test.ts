import { describe, expect, it } from 'vitest'
import { authToken, newKey, open, seal } from './crypto'
import { applyAll, emptyShared, type Env, type Op } from './ops'

let n = 0
const env = (op: Op, dev = 'phoneA', who = 'n'): Env => ({ id: 'op' + n++, dev, who, at: n, op })
const exp = (id: string, amount: number) => ({ id, desc: id, amount, paid: { n: amount }, split: { mode: 'equal' as const, in: ['n', 'j'] }, date: '2026-11-27', by: 'n', at: 0 })

describe('shared log', () => {
  const start = env({ t: 'snap', g: { ...emptyShared(), name: 'Trip', people: [{ id: 'n', name: 'Nico' }, { id: 'j', name: 'Juli' }], claims: { n: 'phoneA' } } })
  it('replays to the same group on every phone', () => {
    const log = [start, env({ t: 'exp', e: exp('pizza', 9600) }), env({ t: 'pay', s: { id: 'p1', from: 'j', to: 'n', amt: 4800, date: '', at: 0 } }, 'phoneB', 'j')]
    expect(applyAll(emptyShared(), log)).toEqual(applyAll(emptyShared(), log))
    const g = applyAll(emptyShared(), log)
    expect(g.expenses).toHaveLength(1)
    expect(g.settlements[0].amt).toBe(4800)
  })
  it('is idempotent: applying the same upsert twice changes nothing', () => {
    const e = env({ t: 'exp', e: exp('taxi', 2000) })
    expect(applyAll(emptyShared(), [start, e, e])).toEqual(applyAll(emptyShared(), [start, e]))
  })
  it('later edits win, deletes remove', () => {
    const g = applyAll(emptyShared(), [start, env({ t: 'exp', e: exp('taxi', 2000) }), env({ t: 'exp', e: exp('taxi', 2500) }, 'phoneB')])
    expect(g.expenses[0].amount).toBe(2500)
    expect(applyAll(g, [env({ t: 'expDel', id: 'taxi' })]).expenses).toHaveLength(0)
  })
  it('never removes a person who has expenses', () => {
    const g = applyAll(emptyShared(), [start, env({ t: 'exp', e: exp('taxi', 2000) }), env({ t: 'personDel', id: 'j' })])
    expect(g.people.map(p => p.id)).toEqual(['n', 'j'])
  })
  it('lets a new phone claim a name', () => {
    const g = applyAll(emptyShared(), [start, env({ t: 'claim', pid: 'j' }, 'phoneB', 'j'), env({ t: 'claim', pid: 'j' }, 'phoneC', 'j')])
    expect(g.claims).toEqual({ n: 'phoneA', j: 'phoneC' })
  })
})

describe('encryption', () => {
  it('round-trips and the server never sees plain text', async () => {
    const key = newKey()
    const sealed = await seal(key, { secret: 'Dinner at Alto El Fuego' })
    expect(sealed).not.toContain('Dinner')
    expect(await open(key, sealed)).toEqual({ secret: 'Dinner at Alto El Fuego' })
  })
  it('fails with the wrong key', async () => {
    const sealed = await seal(newKey(), { a: 1 })
    await expect(open(newKey(), sealed)).rejects.toBeTruthy()
  })
  it('derives a stable auth token that is not the key', async () => {
    const key = newKey()
    const t = await authToken(key)
    expect(t).toMatch(/^[a-f0-9]{64}$/)
    expect(t).toBe(await authToken(key))
    expect(t).not.toContain(key)
  })
})
