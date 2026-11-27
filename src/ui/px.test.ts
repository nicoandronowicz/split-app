import { describe, expect, it } from 'vitest'
import { px } from './px'

describe('inline style units', () => {
  it('adds px to dimensions and leaves unitless properties alone', () => {
    expect(px({ padding: 14, gap: 6, flex: 1, fontWeight: 600, opacity: 0.5, margin: 0, width: '50%' }))
      .toEqual({ padding: '14px', gap: '6px', flex: 1, fontWeight: 600, opacity: 0.5, margin: 0, width: '50%' })
  })
})
