/**
 * A3-6 unified error mapping: Remote codes, non-Remote throws, and the reusable
 * 403 notice helper panels call before rendering a forbidden state.
 */

import { describe, expect, it } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { UserId } from '@nanxiaoning/dsh-portal-contract/types'
import { handleForbidden, mapRemoteError } from '../src/client/errors.ts'

describe('mapRemoteError', () => {
  it('classifies the three session branches', () => {
    expect(mapRemoteError(new RemoteError('auth/unauthenticated', 'gone', {}))).toEqual({
      kind: 'unauthenticated', code: 'auth/unauthenticated', message: 'gone',
    })
    expect(mapRemoteError(new RemoteError('auth/expired', 'elapsed', {}))).toEqual({
      kind: 'expired', code: 'auth/expired', message: 'elapsed',
    })
    expect(mapRemoteError(new RemoteError('auth/forbidden', 'missing', { permission: 'tool.manage' }))).toEqual({
      kind: 'forbidden', code: 'auth/forbidden', message: 'missing',
    })
  })

  it('keeps every other Remote code as other', () => {
    expect(mapRemoteError(new RemoteError('auth/user-disabled', 'disabled', {
      userId: 'user-1' as UserId,
    }))).toMatchObject({ kind: 'other', code: 'auth/user-disabled' })
    expect(mapRemoteError(new RemoteError('gateway/internal', 'exploded', {})))
      .toMatchObject({ kind: 'other', code: 'gateway/internal' })
  })

  it('normalizes plain errors and non-error throws', () => {
    expect(mapRemoteError(new Error('offline'))).toEqual({ kind: 'other', code: 'unknown', message: 'offline' })
    expect(mapRemoteError('bad gateway')).toEqual({ kind: 'other', code: 'unknown', message: 'bad gateway' })
    expect(mapRemoteError(42)).toEqual({ kind: 'other', code: 'unknown', message: 'unexpected remote failure' })
  })

  it('ignores objects without the RemoteError marker', () => {
    expect(mapRemoteError({ code: 'auth/expired', message: 'fake' }))
      .toEqual({ kind: 'other', code: 'unknown', message: 'unexpected remote failure' })
  })
})

describe('handleForbidden', () => {
  it('returns a renderable notice only for auth/forbidden', () => {
    expect(handleForbidden(new RemoteError('auth/forbidden', 'denied', { permission: 'admin.view' }))).toEqual({
      kind: 'forbidden', code: 'auth/forbidden', message: 'denied',
    })
    expect(handleForbidden(new RemoteError('auth/expired', 'expired', {}))).toBeUndefined()
    expect(handleForbidden(new Error('offline'))).toBeUndefined()
    expect(handleForbidden(undefined)).toBeUndefined()
  })
})
