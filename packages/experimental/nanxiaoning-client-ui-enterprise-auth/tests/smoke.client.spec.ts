/**
 * Skeleton smoke test for the client identity package.
 *
 * Proves the package exports a loadable client entry and the portalAuth error
 * surface; A3-5/A3-6 replace this with the session lifecycle suite.
 */

import { describe, expect, it } from 'vitest'
import { inject } from '../src/client/index.ts'
import { PortalAuthError } from '../src/client/types.ts'

describe('client identity skeleton', () => {
  it('declares its client service dependencies', () => {
    expect(inject).toContain('slots')
    expect(inject).toContain('locale')
    expect(inject).toContain('remote')
  })

  it('carries the unauthenticated and expired codes', () => {
    expect(new PortalAuthError('auth/unauthenticated').code).toBe('auth/unauthenticated')
    expect(new PortalAuthError('auth/expired').code).toBe('auth/expired')
  })
})
