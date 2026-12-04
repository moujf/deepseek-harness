import { describe, expect, it } from 'vitest'
import { inject } from '../src/client/index.ts'

describe('assistant Client face', () => {
  it('requires the official conversation, card and sidebar seats', () => {
    expect(inject).toContain('portalNav')
    expect(inject).toContain('actionCards')
    expect(inject).toContain('sidebarRightTabs')
  })
})
