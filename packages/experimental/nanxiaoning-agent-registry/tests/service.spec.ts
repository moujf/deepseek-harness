/**
 * Agent registry (B1) behaviour: create/update/versions, the publish state
 * machine with and without approval, filters and scope, ownership and the
 * `it` override, the audit trail, and the watch stream.
 *
 * The registry is mounted over the real A3 auth service, so permission
 * refusals come from the production role matrix rather than a test stub.
 */

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import EnterpriseAuth from '@nanxiaoning/dsh-enterprise-auth'
import type { AuditId, SessionToken } from '@nanxiaoning/dsh-portal-contract/types'
import AgentRegistry from '../src/index.ts'
import type { AgentSummary, CreateAgentInput } from '../src/types.ts'

/** Password every bootstrap account receives. */
const PASSWORD = 'registry-test-password'

/** Env var the auth bootstrap reads. */
const PASSWORD_ENV = 'NX_REGISTRY_TEST_PASSWORD'

/** Accounts used by this suite. */
const BOOTSTRAP = [
  { username: 'review1', displayName: '审核一号', roles: ['review'] as const, passwordEnv: PASSWORD_ENV },
  { username: 'review2', displayName: '审核二号', roles: ['review'] as const, passwordEnv: PASSWORD_ENV },
  { username: 'clerk1', displayName: '经办一号', roles: ['clerk'] as const, passwordEnv: PASSWORD_ENV },
  { username: 'it1', displayName: '管理员一号', roles: ['it'] as const, passwordEnv: PASSWORD_ENV },
]

/** Minimal shape of one audit row this suite inspects. */
interface AuditRow {
  readonly action: string
  readonly permission?: string
  readonly method: string
  readonly target?: string
  readonly outcome: string
  readonly reason?: string
}

/** A mounted registry plus its auth service. */
interface Harness {
  ctx: Context
  token: (username: string) => Promise<SessionToken>
}

const contexts: Context[] = []

beforeAll(() => {
  process.env[PASSWORD_ENV] = PASSWORD
})

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** Mount storage, A3, and the registry over a fresh JSON root. */
async function mount(options: { requireApproval?: boolean } = {}): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), 'nx-registry-'))
  const ctx = new Context()
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(EnterpriseAuth, {
    sessionTtlMinutes: 480,
    allowLocalLogin: true,
    bootstrapUsers: [...BOOTSTRAP],
  })
  await ctx.plugin(AgentRegistry, { requireApproval: options.requireApproval ?? false })
  contexts.push(ctx)
  const cache = new Map<string, SessionToken>()
  return {
    ctx,
    token: async (username: string): Promise<SessionToken> => {
      const cached = cache.get(username)
      if (cached !== undefined) return cached
      const { token } = await ctx.enterpriseAuth.login({ username, password: PASSWORD })
      cache.set(username, token)
      return token
    },
  }
}

/** One valid create payload with overrides. */
function draft(patch: Partial<CreateAgentInput> = {}): CreateAgentInput {
  return {
    name: `agent-${Math.random().toString(36).slice(2, 10)}`,
    description: 'an agent',
    category: '审批',
    visibility: 'org',
    ...patch,
  }
}

/** The Remote code one rejected call carries. */
async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise
    return undefined
  } catch (error) {
    return remoteErrorOf(error)?.code
  }
}

/** The audit rows the A3 service persisted. */
function audits(ctx: Context): KvTable<AuditId, AuditRow> {
  return (ctx.enterpriseAuth as unknown as { auditTable: KvTable<AuditId, AuditRow> }).auditTable
}

describe('agent registry: create and versions', () => {
  it('creates a draft owned by the caller at version 1', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const input = draft({ name: '报销助手', skillIds: ['skill-a'] })
    const created = await ctx.agentRegistry.create(review, input)
    expect(created).toMatchObject({
      name: '报销助手',
      status: 'draft',
      version: 1,
      ownerName: '审核一号',
      skillIds: ['skill-a'],
    })
    expect((await ctx.agentRegistry.versions(review, created.id))).toHaveLength(1)
  })

  it('refuses duplicate names and invalid input', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const input = draft({ name: '唯一名字' })
    await ctx.agentRegistry.create(review, input)
    expect(await codeOf(ctx.agentRegistry.create(review, input))).toBe('agent-registry/duplicate-name')
    expect(await codeOf(ctx.agentRegistry.create(review, { ...input, name: '' }))).toBe('agent-registry/invalid-input')
  })

  it('versions a publication snapshot and orders newest first', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const created = await ctx.agentRegistry.create(review, draft())
    const updated = await ctx.agentRegistry.update(review, created.id, {
      expectedVersion: 1,
      description: 'changed',
    })
    expect(updated.version).toBe(2)
    const history = await ctx.agentRegistry.versions(review, created.id)
    expect(history.map(entry => entry.version)).toEqual([2, 1])
    expect(history[0]?.snapshot.description).toBe('changed')
  })

  it('rejects a stale expected version', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const created = await ctx.agentRegistry.create(review, draft())
    await ctx.agentRegistry.update(review, created.id, { expectedVersion: 1, description: 'first' })
    expect(await codeOf(ctx.agentRegistry.update(review, created.id, { expectedVersion: 1, description: 'stale' })))
      .toBe('agent-registry/version-conflict')
  })
})

describe('agent registry: publish state machine', () => {
  it('publishes directly and takes an agent offline when approval is off', async () => {
    const { ctx, token } = await mount({ requireApproval: false })
    const review = await token('review1')
    const created = await ctx.agentRegistry.create(review, draft())
    const published = await ctx.agentRegistry.publish(review, created.id)
    expect(published.status).toBe('published')
    expect(published.publishedAt).toBeDefined()
    const offline = await ctx.agentRegistry.unpublish(review, created.id)
    expect(offline.status).toBe('offline')
    expect(await codeOf(ctx.agentRegistry.publish(review, created.id))).toBe('agent-registry/invalid-transition')
    expect(await codeOf(ctx.agentRegistry.unpublish(review, created.id))).toBe('agent-registry/invalid-transition')
  })

  it('walks draft → pending → rejected → pending → published when approval is on', async () => {
    const { ctx, token } = await mount({ requireApproval: true })
    const review = await token('review1')
    const created = await ctx.agentRegistry.create(review, draft())
    expect((await ctx.agentRegistry.publish(review, created.id)).status).toBe('pending')
    expect((await ctx.agentRegistry.reject(review, created.id, '材料不全')).status).toBe('rejected')
    expect((await ctx.agentRegistry.publish(review, created.id)).status).toBe('pending')
    expect((await ctx.agentRegistry.publish(review, created.id)).status).toBe('published')
    expect(await codeOf(ctx.agentRegistry.reject(review, created.id, 'too late'))).toBe('agent-registry/invalid-transition')
  })
})

describe('agent registry: permissions and ownership', () => {
  it('refuses create without agent.create and refuses a non-owner update', async () => {
    const { ctx, token } = await mount()
    const clerk = await token('clerk1')
    expect(await codeOf(ctx.agentRegistry.create(clerk, draft()))).toBe('auth/forbidden')

    const review1 = await token('review1')
    const review2 = await token('review2')
    const created = await ctx.agentRegistry.create(review1, draft())
    expect(await codeOf(ctx.agentRegistry.update(review2, created.id, { expectedVersion: 1, description: 'x' })))
      .toBe('auth/forbidden')
    await expect.poll(() => [...audits(ctx).entries()].some(([, entry]) => entry.action === 'denied')).toBe(true)
  })

  it('lets it override a non-owner update and audits the mutation', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const it = await token('it1')
    const created = await ctx.agentRegistry.create(review, draft())
    const updated = await ctx.agentRegistry.update(it, created.id, { expectedVersion: 1, description: 'operator fix' })
    expect(updated.description).toBe('operator fix')
    await expect.poll(() =>
      [...audits(ctx).entries()].some(([, entry]) =>
        entry.action === 'mutation' && entry.reason === 'it override' && entry.target === created.id),
    ).toBe(true)
  })

  it('lets clerk read and list but not publish', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const clerk = await token('clerk1')
    const created = await ctx.agentRegistry.create(review, draft({ name: '可读智能体' }))
    expect((await ctx.agentRegistry.get(clerk, created.id)).name).toBe('可读智能体')
    const page = await ctx.agentRegistry.list(clerk, {})
    expect(page.items.map(item => item.id)).toContain(created.id)
    expect(await codeOf(ctx.agentRegistry.publish(clerk, created.id))).toBe('auth/forbidden')
  })
})

describe('agent registry: listing', () => {
  it('filters by status, text, and the server-resolved mine scope', async () => {
    const { ctx, token } = await mount()
    const review1 = await token('review1')
    const review2 = await token('review2')
    const mine = await ctx.agentRegistry.create(review1, draft({ name: '我的智能体', category: '审批' }))
    await ctx.agentRegistry.create(review2, draft({ name: '别人的智能体', category: '查询' }))
    await ctx.agentRegistry.publish(review1, mine.id)

    const byStatus = await ctx.agentRegistry.list(review1, { status: 'published' })
    expect(byStatus.items.map(item => item.id)).toEqual([mine.id])
    const byText = await ctx.agentRegistry.list(review1, { text: '查询' })
    expect(byText.items).toHaveLength(1)
    const scoped = await ctx.agentRegistry.list(review1, { scope: 'mine' })
    expect(scoped.items.every(item => item.ownerName === '审核一号')).toBe(true)
    const external = await ctx.agentRegistry.list(review1, { scope: 'external' })
    expect(external.items).toEqual([])
    expect(await codeOf(ctx.agentRegistry.list(review1, { limit: 201 }))).toBe('agent-registry/invalid-input')
  })
})

describe('agent registry: watch', () => {
  it('emits the initial summaries and one frame after a create', async () => {
    const { ctx, token } = await mount()
    const review = await token('review1')
    const controller = new AbortController()
    const iterator: AsyncIterator<readonly AgentSummary[]> =
      ctx.agentRegistry.watch(review, controller.signal)[Symbol.asyncIterator]()
    const first = await iterator.next()
    expect(first.done).toBe(false)
    expect(first.value).toEqual([])

    const created = await ctx.agentRegistry.create(review, draft())
    const second = await Promise.race<IteratorResult<readonly AgentSummary[]>>([
      iterator.next(),
      new Promise<never>((_, reject) => {
        setTimeout(() => { reject(new Error('watch did not emit')) }, 3_000)
      }),
    ])
    expect(second.done).toBe(false)
    const summaries = second.value as readonly AgentSummary[] | undefined
    expect(summaries?.map(summary => summary.id)).toContain(created.id)
    controller.abort()
    await iterator.return?.(undefined)
  })
})
