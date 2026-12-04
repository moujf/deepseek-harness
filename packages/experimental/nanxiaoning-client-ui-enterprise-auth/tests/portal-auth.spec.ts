/**
 * A3-5/A3-6 service-layer behaviour: bootstrap from sessionStorage, login and
 * logout transitions, expiry handling, `requireToken`/`can`, and the 401/403
 * mapping. The Remote is a structural fake so no Host process, wire, or
 * browser is involved.
 */

import { describe, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { AuthPrincipal, SessionToken, UserId } from '@nanxiaoning/dsh-portal-contract/types'
import type { EnterpriseAuthRemote } from '../src/client/portal-auth.ts'
import { PortalAuthService } from '../src/client/portal-auth.ts'
import type { SessionStorageLike } from '../src/client/session.ts'
import { SESSION_STORAGE_KEY } from '../src/client/session.ts'
import { PortalAuthError } from '../src/client/types.ts'
import type { AuthState } from '../src/client/types.ts'
import { mapRemoteError } from '../src/client/errors.ts'

/** Fixed epoch the clock returns until a test advances it. */
const NOW = Date.UTC(2026, 0, 1, 0, 0, 0)

/** In-memory storage that mirrors the browser sessionStorage surface. */
class MemoryStorage implements SessionStorageLike {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }

  has(key: string): boolean {
    return this.values.has(key)
  }
}

/** Structural fake of the generated namespace. */
class FakeRemote implements EnterpriseAuthRemote {
  readonly login = vi.fn<EnterpriseAuthRemote['login']>()
  readonly currentUser = vi.fn<EnterpriseAuthRemote['currentUser']>()
  readonly logout = vi.fn<EnterpriseAuthRemote['logout']>()
}

/** A valid principal; individual tests override expiry or permissions. */
function principal(patch: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    userId: 'user-1' as UserId,
    username: 'clerk1',
    displayName: '经办一号',
    roles: ['clerk'],
    permissions: ['portal.enter', 'personal.use', 'agent.read'],
    expiresAt: new Date(NOW + 60_000).toISOString(),
    ...patch,
  }
}

/** A successful Remote result. */
function ok<T>(value: T): RemoteResult<T> {
  return { ok: true, value }
}

/** A failed Remote result carrying one stable code. */
function failed(code: string, message: string): RemoteResult<never> {
  return { ok: false, error: new RemoteError(code as never, message, {} as never) }
}

/** Harness with a clock the test can advance. */
function setup(options: { token?: string; storage?: MemoryStorage } = {}) {
  const storage = options.storage ?? new MemoryStorage()
  if (options.token !== undefined) storage.setItem(SESSION_STORAGE_KEY, options.token)
  let now = NOW
  const remote = new FakeRemote()
  const auth = new PortalAuthService({
    remote,
    sessionStorage: storage,
    now: () => now,
  })
  return {
    auth,
    remote,
    storage,
    advance: (milliseconds: number) => { now += milliseconds },
  }
}

describe('portal auth bootstrap', () => {
  it('starts bootstrapping and becomes anonymous without a stored token', async () => {
    const { auth, remote, storage } = setup()
    expect(auth.state.getSnapshot()).toEqual({ status: 'bootstrapping' })
    await auth.start()
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(remote.currentUser).not.toHaveBeenCalled()
    expect(auth.token()).toBeUndefined()
    expect(auth.principal()).toBeUndefined()
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })

  it('restores a valid stored token through currentUser', async () => {
    const { auth, remote } = setup({ token: 'token-live' })
    const live = principal()
    remote.currentUser.mockResolvedValue(ok(live))
    const states: AuthState[] = []
    auth.subscribe(() => states.push(auth.state.getSnapshot()))
    await auth.start()
    expect(remote.currentUser).toHaveBeenCalledWith('token-live')
    expect(auth.state.getSnapshot()).toEqual({ status: 'authenticated', principal: live })
    expect(auth.token()).toBe('token-live')
    expect(auth.principal()).toEqual(live)
    expect(states.map(state => state.status)).toEqual(['authenticated'])
  })

  it('drops a stored token whose principal has already expired', async () => {
    const { auth, remote, storage } = setup({ token: 'token-old' })
    remote.currentUser.mockResolvedValue(ok(principal({ expiresAt: new Date(NOW - 1).toISOString() })))
    await auth.start()
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })

  it.each(['auth/expired', 'auth/unauthenticated'])('clears the token when currentUser answers %s', async (code) => {
    const { auth, remote, storage } = setup({ token: 'token-dead' })
    remote.currentUser.mockResolvedValue(failed(code, 'no session'))
    await auth.start()
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })

  it('surfaces an unexpected boot failure as error and still discards the token', async () => {
    const { auth, remote, storage } = setup({ token: 'token-unknown' })
    remote.currentUser.mockResolvedValue(failed('gateway/internal', 'host exploded'))
    await auth.start()
    expect(auth.state.getSnapshot()).toEqual({ status: 'error', message: 'host exploded' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })

  it('treats a thrown boot failure as an error and never rejects start', async () => {
    const { auth, remote } = setup({ token: 'token-offline' })
    remote.currentUser.mockRejectedValue(new Error('offline'))
    await expect(auth.start()).resolves.toBeUndefined()
    expect(auth.state.getSnapshot()).toEqual({ status: 'error', message: 'offline' })
  })

  it('validates only once per instance', async () => {
    const { auth, remote } = setup({ token: 'token-once' })
    remote.currentUser.mockResolvedValue(ok(principal()))
    await auth.start()
    await auth.start()
    expect(remote.currentUser).toHaveBeenCalledOnce()
  })
})

describe('portal auth login', () => {
  it('persists the token and becomes authenticated on success', async () => {
    const { auth, remote, storage } = setup()
    const live = principal()
    remote.login.mockResolvedValue(ok({ token: 'token-new' as SessionToken, principal: live }))
    const states: string[] = []
    auth.subscribe(() => states.push(auth.state.getSnapshot().status))
    const outcome = await auth.login('clerk1', 'secret')
    expect(outcome).toEqual({ kind: 'ok', principal: live })
    expect(remote.login).toHaveBeenCalledWith({ username: 'clerk1', password: 'secret' })
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBe('token-new')
    expect(auth.state.getSnapshot()).toEqual({ status: 'authenticated', principal: live })
    expect(states).toEqual(['authenticating', 'authenticated'])
  })

  it('returns a failed outcome and stays anonymous for refused credentials', async () => {
    const { auth, remote, storage } = setup()
    remote.login.mockResolvedValue(failed('auth/invalid-credentials', 'invalid username or password'))
    const outcome = await auth.login('clerk1', 'wrong')
    expect(outcome).toEqual({
      kind: 'failed',
      code: 'auth/invalid-credentials',
      message: 'invalid username or password',
    })
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })

  it('discards a previous session when a later login attempt is refused', async () => {
    const { auth, remote, storage } = setup()
    remote.login.mockResolvedValueOnce(ok({ token: 'token-first' as SessionToken, principal: principal() }))
    await auth.login('clerk1', 'secret')
    remote.login.mockResolvedValueOnce(failed('auth/invalid-credentials', 'bad credentials'))
    const outcome = await auth.login('clerk1', 'wrong')
    expect(outcome).toMatchObject({ kind: 'failed', code: 'auth/invalid-credentials' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
    expect(() => auth.requireToken()).toThrow(PortalAuthError)
  })

  it('maps a thrown login failure without throwing', async () => {
    const { auth, remote } = setup()
    remote.login.mockRejectedValue(new Error('connection lost'))
    const outcome = await auth.login('clerk1', 'secret')
    expect(outcome).toEqual({ kind: 'failed', code: 'unknown', message: 'connection lost' })
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
  })

  it('refuses a principal that is already expired at issue time', async () => {
    const { auth, remote, storage } = setup()
    remote.login.mockResolvedValue(ok({
      token: 'token-stale' as SessionToken,
      principal: principal({ expiresAt: new Date(NOW - 1).toISOString() }),
    }))
    const outcome = await auth.login('clerk1', 'secret')
    expect(outcome).toMatchObject({ kind: 'failed', code: 'auth/expired' })
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })
})

describe('portal auth logout', () => {
  it('revokes once, clears storage, and is idempotent', async () => {
    const { auth, remote, storage } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-out' as SessionToken, principal: principal() }))
    remote.logout.mockResolvedValue(ok(undefined))
    await auth.login('clerk1', 'secret')
    await auth.logout()
    expect(remote.logout).toHaveBeenCalledOnce()
    expect(remote.logout).toHaveBeenCalledWith('token-out')
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
    await auth.logout()
    expect(remote.logout).toHaveBeenCalledOnce()
  })

  it('does not call the Host when there is no token', async () => {
    const { auth, remote } = setup()
    await auth.logout()
    expect(remote.logout).not.toHaveBeenCalled()
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
  })

  it('stays anonymous when the revocation call fails', async () => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-out' as SessionToken, principal: principal() }))
    remote.logout.mockRejectedValue(new Error('offline'))
    await auth.login('clerk1', 'secret')
    await auth.logout()
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
  })
})

describe('portal auth token and permissions', () => {
  it('throws auth/unauthenticated without a session', () => {
    const { auth } = setup()
    expect(() => auth.requireToken()).toThrow(PortalAuthError)
    try {
      auth.requireToken()
    } catch (error) {
      expect((error as PortalAuthError).code).toBe('auth/unauthenticated')
    }
  })

  it('returns the token while the principal is live', async () => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    await auth.login('clerk1', 'secret')
    expect(auth.requireToken()).toBe('token-live')
  })

  it('clears the session and throws auth/expired once the clock passes expiresAt', async () => {
    const { auth, remote, storage, advance } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    await auth.login('clerk1', 'secret')
    advance(60_001)
    try {
      auth.requireToken()
      expect.unreachable('requireToken should have thrown')
    } catch (error) {
      expect((error as PortalAuthError).code).toBe('auth/expired')
    }
    expect(auth.state.getSnapshot()).toEqual({ status: 'anonymous' })
    expect(storage.has(SESSION_STORAGE_KEY)).toBe(false)
  })

  it('answers can() from the principal, and false when anonymous or expired', async () => {
    const { auth, remote, advance } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    expect(auth.can('portal.enter')).toBe(false)
    await auth.login('clerk1', 'secret')
    expect(auth.can('portal.enter')).toBe(true)
    expect(auth.can('admin.view')).toBe(false)
    advance(60_001)
    expect(auth.can('portal.enter')).toBe(false)
  })

  it('notifies subscribers on every state transition', async () => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    const statuses: string[] = []
    const unsubscribe = auth.subscribe(() => statuses.push(auth.state.getSnapshot().status))
    await auth.login('clerk1', 'secret')
    unsubscribe()
    await auth.logout()
    expect(statuses).toEqual(['authenticating', 'authenticated'])
  })
})

describe('remote error mapping', () => {
  it('maps 401, expiry, and 403 to their portal branches', () => {
    expect(mapRemoteError(new RemoteError('auth/unauthenticated', 'no session', {})))
      .toMatchObject({ kind: 'unauthenticated', code: 'auth/unauthenticated' })
    expect(mapRemoteError(new RemoteError('auth/expired', 'expired', {}))).toMatchObject({ kind: 'expired' })
    expect(mapRemoteError(new RemoteError('auth/forbidden', 'denied', { permission: 'admin.view' })))
      .toMatchObject({ kind: 'forbidden', code: 'auth/forbidden' })
  })

  it('keeps login refusals generic and turns plain throws into unknown failures', () => {
    expect(mapRemoteError(new RemoteError('auth/invalid-credentials', 'bad', { username: 'clerk1' })))
      .toMatchObject({ kind: 'other', code: 'auth/invalid-credentials' })
    expect(mapRemoteError(new Error('offline'))).toEqual({ kind: 'other', code: 'unknown', message: 'offline' })
    expect(mapRemoteError('boom')).toEqual({ kind: 'other', code: 'unknown', message: 'boom' })
  })
})
