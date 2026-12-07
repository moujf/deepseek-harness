/**
 * Skeleton smoke test for the portal shell package.
 *
 * Proves the package exposes a loadable client entry with the shell's service
 * dependencies; F1-1/F1-2 replace this with the registration and routing suite.
 */

import { describe, expect, it } from 'vitest'
import { inject } from '../src/client/index.ts'

describe('portal shell skeleton', () => {
  it('declares its client service dependencies', () => {
    expect(inject).toContain('slots')
    expect(inject).toContain('layout')
    expect(inject).toContain('portalAuth')
    expect(inject).toContain('theme')
  })
})
