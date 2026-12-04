/**
 * Enterprise auth (A3) behaviour: login, session resolution, expiry, logout,
 * lockout, the role matrix as seen through `assert`/`can`, live role updates,
 * restart persistence, scrypt storage, and the audit trail.
 *
 * The Host is mounted the way the profile composes it: real storage hub, JSON
 * backend on a temp root, storage-domain facility, then the auth plugin.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import type { AuditId, RoleId, UserId } from '@nanxiaoning/dsh-portal-contract/types'
import EnterpriseAuth from '../src/index.ts'
import { hashPassword, verifyPassword } from '../src/password.ts'
import type { AuditRecord, Config, RoleRecord, UserRecord } from '../src/types.ts'

/** Password every bootstrap account receives in this suite. */
const PASSWORD = 'portal-test-password'

/** Env var the bootstrap config reads. */
const PASSWORD_ENV = 'NX_AUTH_TEST_PASSWORD'

/** Accounts seeded for every mount. */
const BOOTSTRAP: Config['bootstrapUsers'] = [
  { username: 'clerk1', displayName: '经办一号', roles: ['clerk'], passwordEnv: PASSWORD_ENV },
  { username: 'review1', displayName: '审核一号', roles: ['review'], passwordEnv: PASSWORD_ENV },
  { username: 'risk1', displayName: '风控一号', roles: ['risk'], passwordEnv: PASSWORD_ENV },
  { username: 'leader1', displayName: '领导一号', roles: ['leader'], passwordEnv: PASSWORD_ENV },
  { username: 'it1', displayName: '管理员一号', roles: ['it'], passwordEnv: PASSWORD_ENV },
]

/** Base configuration; individual tests override TTL or login policy. */
const BASE_CONFIG: Config = {
  sessionTtlMinutes: 480,
  allowLocalLogin: true,
  bootstrapUsers: BOOTSTRAP,
}

/** Tables the service exposes only through its own methods; tests read them directly. */
interface AuthInternals {
  usersTable: KvTable<UserId, UserRecord>
  rolesTable: KvTable<RoleId, RoleRecord>
  auditTable: KvTable<AuditId, AuditRecord>
}

const contexts: Context[] = []

beforeAll(() => {
  process.env[PASSWORD_ENV] = PASSWORD
})

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** Mount one auth Host over a fresh (or reused) JSON root. */
async function mount(root: string = mkdtempSync(join(tmpdir(), 'nx-auth-')), config: Partial<Config> = {}): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(EnterpriseAuth, { ...BASE_CONFIG, ...config })
  contexts.push(ctx)
  return ctx
}

/** The tables behind one mounted service. */
function internals(ctx: Context): AuthInternals {
  return ctx.enterpriseAuth as unknown as AuthInternals
}

/** The Remote code one rejected call carries, or undefined when it resolved. */
async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise
    return undefined
  } catch (error) {
    return remoteErrorOf(error)?.code
  }
}

/** Login with the suite password. */
function login(ctx: Context, username: string, password: string = PASSWORD) {
  return ctx.enterpriseAuth.login({ username, password })
}

describe('enterprise auth: login and session', () => {
  it('seeds the matrix roles and issues a scrypt-backed session', async () => {
    const ctx = await mount()
    const result = await login(ctx, 'clerk1')
    expect(result.token).toMatch(/^[A-Za-z0-9_-]+$/u)
    expect(result.principal).toMatchObject({ username: 'clerk1', roles: ['clerk'] })
    expect(result.principal.permissions).toContain('portal.enter')
    expect(result.principal.permissions).not.toContain('tool.manage')
    expect(result.principal.expiresAt > new Date().toISOString()).toBe(true)

    const principal = await ctx.enterpriseAuth.currentUser(result.token)
    expect(principal.userId).toBe(result.principal.userId)

    const users = internals(ctx).usersTable
    const stored = [...users.entries()].find(([, user]) => user.username === 'clerk1')?.[1]
    expect(stored?.passwordHash.startsWith('scrypt$')).toBe(true)
    expect(stored?.passwordHash).not.toContain(PASSWORD)
    expect(stored?.passwordSalt).toMatch(/^[0-9a-f]+$/u)
  })

  it('does not distinguish an unknown username from a wrong password', async () => {
    const ctx = await mount()
    expect(await codeOf(login(ctx, 'clerk1', 'wrong'))).toBe('auth/invalid-credentials')
    expect(await codeOf(login(ctx, 'nobody', PASSWORD))).toBe('auth/invalid-credentials')
    expect(internals(ctx).usersTable.size).toBe(BOOTSTRAP.length)
  })

  it('reports a disabled account after its correct password', async () => {
    const ctx = await mount()
    const users = internals(ctx).usersTable
    const stored = [...users.entries()].find(([, user]) => user.username === 'clerk1')?.[1]
    expect(stored).toBeDefined()
    if (stored === undefined) return
    await users.put(stored.id, { ...stored, enabled: false })
    expect(await codeOf(login(ctx, 'clerk1'))).toBe('auth/user-disabled')
    expect(await codeOf(login(ctx, 'clerk1', 'wrong'))).toBe('auth/invalid-credentials')
  })

  it('rejects an expired token with auth/expired', async () => {
    const ctx = await mount(undefined, { sessionTtlMinutes: 0 })
    const { token } = await login(ctx, 'clerk1')
    expect(await codeOf(ctx.enterpriseAuth.currentUser(token))).toBe('auth/expired')
    expect(await codeOf(ctx.enterpriseAuth.currentUser(token))).toBe('auth/unauthenticated')
  })

  it('logs out idempotently and rejects the dead token', async () => {
    const ctx = await mount()
    const { token } = await login(ctx, 'clerk1')
    await ctx.enterpriseAuth.logout(token)
    expect(await codeOf(ctx.enterpriseAuth.currentUser(token))).toBe('auth/unauthenticated')
    await expect(ctx.enterpriseAuth.logout(token)).resolves.toBeUndefined()
    expect(await codeOf(ctx.enterpriseAuth.currentUser(token))).toBe('auth/unauthenticated')
  })

  it('locks an account after five consecutive failures', async () => {
    const ctx = await mount()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await codeOf(login(ctx, 'clerk1', 'wrong'))).toBe('auth/invalid-credentials')
    }
    // Even the correct password is refused while locked.
    expect(await codeOf(login(ctx, 'clerk1', PASSWORD))).toBe('auth/invalid-credentials')
  })

  it('refuses every login when local login is disabled', async () => {
    const ctx = await mount(undefined, { allowLocalLogin: false })
    expect(await codeOf(login(ctx, 'clerk1'))).toBe('auth/invalid-credentials')
  })
})

describe('enterprise auth: permission matrix', () => {
  it('allows review to publish but refuses clerk, and grants it everything', async () => {
    const ctx = await mount()
    const clerk = await login(ctx, 'clerk1')
    const review = await login(ctx, 'review1')
    const risk = await login(ctx, 'risk1')
    const leader = await login(ctx, 'leader1')
    const it = await login(ctx, 'it1')

    expect(ctx.enterpriseAuth.can(review.token, 'agent.publish')).toBe(true)
    expect(ctx.enterpriseAuth.can(clerk.token, 'agent.publish')).toBe(false)
    expect(await codeOf(Promise.resolve().then(() => ctx.enterpriseAuth.assert(clerk.token, 'agent.publish'))))
      .toBe('auth/forbidden')
    expect(ctx.enterpriseAuth.assert(it.token, 'tool.manage').username).toBe('it1')
    expect(ctx.enterpriseAuth.can(risk.token, 'audit.read')).toBe(true)
    expect(ctx.enterpriseAuth.can(leader.token, 'admin.view')).toBe(true)
    expect(ctx.enterpriseAuth.can(leader.token, 'audit.read')).toBe(false)
    expect(ctx.enterpriseAuth.can(clerk.token, 'session.read.all')).toBe(false)
    expect(ctx.enterpriseAuth.can(risk.token, 'session.read.all')).toBe(true)
  })

  it('never throws from can for unknown or dead tokens', async () => {
    const ctx = await mount()
    expect(ctx.enterpriseAuth.can('not-a-token' as never, 'portal.enter')).toBe(false)
  })

  it('reads effective permissions from the live role table on every call', async () => {
    const ctx = await mount()
    const { token } = await login(ctx, 'clerk1')
    expect(ctx.enterpriseAuth.can(token, 'portal.enter')).toBe(true)
    const roles = internals(ctx).rolesTable
    const clerk = roles.get('clerk')
    expect(clerk).toBeDefined()
    if (clerk === undefined) return
    await roles.put('clerk', { ...clerk, permissions: [] })
    expect(ctx.enterpriseAuth.can(token, 'portal.enter')).toBe(false)
    expect((await ctx.enterpriseAuth.currentUser(token)).permissions).toEqual([])
  })
})

describe('enterprise auth: persistence and audit', () => {
  it('keeps bootstrapped users across a restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'nx-auth-restart-'))
    const first = await mount(root)
    const { token } = await login(first, 'clerk1')
    expect(token).toBeDefined()
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await mount(root)
    const again = await login(second, 'clerk1')
    expect(again.principal.username).toBe('clerk1')
    expect(internals(second).usersTable.size).toBe(BOOTSTRAP.length)
    rmSync(root, { recursive: true, force: true })
  })

  it('records allow and deny outcomes for login, logout, and forbidden asserts', async () => {
    const ctx = await mount()
    const { token } = await login(ctx, 'clerk1')
    expect(await codeOf(login(ctx, 'clerk1', 'wrong'))).toBe('auth/invalid-credentials')
    expect(await codeOf(Promise.resolve().then(() => ctx.enterpriseAuth.assert(token, 'tool.manage'))))
      .toBe('auth/forbidden')
    await ctx.enterpriseAuth.logout(token)

    const audit = internals(ctx).auditTable
    await expect.poll(() => audit.size, { timeout: 5_000 }).toBeGreaterThanOrEqual(4)
    const entries = [...audit.entries()].map(([, entry]) => entry)
    expect(entries.some(entry => entry.action === 'login' && entry.outcome === 'allow')).toBe(true)
    expect(entries.some(entry => entry.action === 'login' && entry.outcome === 'deny')).toBe(true)
    expect(entries.some(entry => entry.action === 'denied' && entry.permission === 'tool.manage')).toBe(true)
    expect(entries.some(entry => entry.action === 'logout' && entry.outcome === 'allow')).toBe(true)
  })
})

describe('enterprise auth: password hashing', () => {
  it('verifies the right password and rejects the wrong one', () => {
    const { hash, salt } = hashPassword('correct horse battery staple')
    expect(hash).toContain('scrypt$16384$8$1$')
    expect(salt).toMatch(/^[0-9a-f]+$/u)
    expect(verifyPassword('correct horse battery staple', hash)).toBe(true)
    expect(verifyPassword('wrong', hash)).toBe(false)
    expect(verifyPassword('correct horse battery staple', 'not-a-hash')).toBe(false)
    expect(verifyPassword('correct horse battery staple', 'scrypt$1$2$x$zz$zz')).toBe(false)
  })
})
