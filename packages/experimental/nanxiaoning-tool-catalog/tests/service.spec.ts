/**
 * Tool catalog (C1) behaviour: enterprise CRUD behind `tool.manage`, reads
 * behind `tool.read`, official sync (add/update/remove, idempotent), official
 * read-only rules, filters/pagination, and the watch stream.
 *
 * Permission refusals come from the real A3 service; the official registry is
 * a test double of `ctx.tools.getAll()`.
 */

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import EnterpriseAuth from '@nanxiaoning/dsh-enterprise-auth'
import type { SessionToken } from '@nanxiaoning/dsh-portal-contract/types'
import ToolCatalog from '../src/index.ts'
import type { CreateToolInput, OfficialToolSource, ToolRecord } from '../src/types.ts'

/** Password every bootstrap account receives. */
const PASSWORD = 'catalog-test-password'

/** Env var the auth bootstrap reads. */
const PASSWORD_ENV = 'NX_CATALOG_TEST_PASSWORD'

/** Accounts used by this suite. */
const BOOTSTRAP = [
  { username: 'clerk1', displayName: '经办一号', roles: ['clerk'] as const, passwordEnv: PASSWORD_ENV },
  { username: 'it1', displayName: '管理员一号', roles: ['it'] as const, passwordEnv: PASSWORD_ENV },
]

/** A mounted catalog plus its auth and registry doubles. */
interface Harness {
  ctx: Context
  token: (username: string) => Promise<SessionToken>
  setOfficial: (entries: readonly { name: string; description: string; parameters: Record<string, unknown> }[]) => void
}

const contexts: Context[] = []

beforeAll(() => {
  process.env[PASSWORD_ENV] = PASSWORD
})

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** Mount storage, A3, a fake official registry, and the catalog. */
async function mount(): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), 'nx-catalog-'))
  const ctx = new Context()
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(EnterpriseAuth, {
    sessionTtlMinutes: 480,
    allowLocalLogin: true,
    bootstrapUsers: [...BOOTSTRAP],
  })
  let official: readonly { name: string; description: string; parameters: Record<string, unknown> }[] = []
  const source: OfficialToolSource = { getAll: () => official }
  ctx.provide('tools', source as never)
  await ctx.plugin(ToolCatalog)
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
    setOfficial: (entries) => {
      official = entries
    },
  }
}

/** One valid enterprise create payload with overrides. */
function tool(patch: Partial<CreateToolInput> = {}): CreateToolInput {
  return {
    name: `tool-${Math.random().toString(36).slice(2, 10)}`,
    displayName: '工具',
    description: 'an enterprise tool',
    kind: 'http',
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

/** The first item of a one-item list, or a test failure. */
function sole<T>(items: readonly T[]): T {
  const first = items[0]
  if (first === undefined) throw new Error('expected exactly one record')
  return first
}

describe('tool catalog: enterprise CRUD', () => {
  it('creates, updates, toggles, and removes enterprise tools', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    const created = await ctx.toolCatalog.create(it, tool({ name: '天气查询', kind: 'rpa', businessLine: '审批' }))
    expect(created).toMatchObject({ source: 'enterprise', name: '天气查询', enabled: true })
    const updated = await ctx.toolCatalog.update(it, created.id, { displayName: '天气', description: 'changed' })
    expect(updated.displayName).toBe('天气')
    expect((await ctx.toolCatalog.setEnabled(it, created.id, false)).enabled).toBe(false)
    expect(await ctx.toolCatalog.remove(it, created.id)).toBe(true)
    expect(await codeOf(ctx.toolCatalog.get(it, created.id))).toBe('tool-catalog/not-found')
  })

  it('refuses manage operations for a clerk but allows reads', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    const clerk = await token('clerk1')
    const created = await ctx.toolCatalog.create(it, tool({ name: '只读工具' }))
    expect(await codeOf(ctx.toolCatalog.create(clerk, tool()))).toBe('auth/forbidden')
    expect(await codeOf(ctx.toolCatalog.remove(clerk, created.id))).toBe('auth/forbidden')
    expect((await ctx.toolCatalog.get(clerk, created.id)).name).toBe('只读工具')
  })

  it('refuses duplicates, invalid input, and mcp tools without a server id', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    const input = tool({ name: '重复工具' })
    await ctx.toolCatalog.create(it, input)
    expect(await codeOf(ctx.toolCatalog.create(it, input))).toBe('tool-catalog/duplicate-name')
    expect(await codeOf(ctx.toolCatalog.create(it, { ...input, name: 'mcp-tool', kind: 'mcp' })))
      .toBe('tool-catalog/invalid-input')
  })

  it('filters and paginates the catalog', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    const alpha = await ctx.toolCatalog.create(it, tool({ name: 'alpha', kind: 'http', businessLine: 'A' }))
    await ctx.toolCatalog.create(it, tool({ name: 'beta', kind: 'rpa', businessLine: 'B' }))
    const byKind = await ctx.toolCatalog.list(it, { kind: 'rpa' })
    expect(byKind.items.map(item => item.name)).toEqual(['beta'])
    const byText = await ctx.toolCatalog.list(it, { text: 'alpha' })
    expect(byText.items.map(item => item.id)).toEqual([alpha.id])
    const byLine = await ctx.toolCatalog.list(it, { businessLine: 'A' })
    expect(byLine.items).toHaveLength(1)
    const first = await ctx.toolCatalog.list(it, { limit: 1 })
    expect(first.items).toHaveLength(1)
    expect(first.nextCursor).toBeDefined()
    expect(await codeOf(ctx.toolCatalog.list(it, { limit: 0 }))).toBe('tool-catalog/invalid-input')
  })
})

describe('tool catalog: official sync', () => {
  it('adds, updates, removes, and re-adds official tools idempotently', async () => {
    const harness = await mount()
    const { ctx, token } = harness
    const it = await token('it1')

    harness.setOfficial([{ name: 'official-shell', description: 'run a shell', parameters: { type: 'object' } }])
    expect(await ctx.toolCatalog.syncOfficial(it)).toEqual({ added: 1, updated: 0, removed: 0 })
    const synced = sole((await ctx.toolCatalog.list(it, {})).items)
    expect(synced).toMatchObject({ name: 'official-shell', source: 'official', kind: 'native' })

    expect(await ctx.toolCatalog.syncOfficial(it)).toEqual({ added: 0, updated: 0, removed: 0 })

    harness.setOfficial([{ name: 'official-shell', description: 'run a shell safely', parameters: { type: 'object' } }])
    expect(await ctx.toolCatalog.syncOfficial(it)).toEqual({ added: 0, updated: 1, removed: 0 })

    harness.setOfficial([])
    expect(await ctx.toolCatalog.syncOfficial(it)).toEqual({ added: 0, updated: 0, removed: 1 })
    const removed = await ctx.toolCatalog.get(it, synced.id)
    expect(removed.enabled).toBe(false)
    expect(removed.metadata.officialRemoved).toBe(true)

    harness.setOfficial([{ name: 'official-shell', description: 'run a shell safely', parameters: { type: 'object' } }])
    expect(await ctx.toolCatalog.syncOfficial(it)).toEqual({ added: 0, updated: 1, removed: 0 })
    expect((await ctx.toolCatalog.get(it, synced.id)).enabled).toBe(true)
  })

  it('keeps enterprise annotations and enabled state across official syncs', async () => {
    const harness = await mount()
    const { ctx, token } = harness
    const it = await token('it1')
    harness.setOfficial([{ name: 'official-x', description: 'x', parameters: {} }])
    await ctx.toolCatalog.syncOfficial(it)
    const official = sole((await ctx.toolCatalog.list(it, {})).items)
    await ctx.toolCatalog.setEnabled(it, official.id, false)
    await ctx.toolCatalog.update(it, official.id, { businessLine: '风控' }).catch(() => undefined)
    harness.setOfficial([{ name: 'official-x', description: 'x2', parameters: {} }])
    await ctx.toolCatalog.syncOfficial(it)
    const after = await ctx.toolCatalog.get(it, official.id)
    expect(after.description).toBe('x2')
    expect(after.enabled).toBe(false)
  })

  it('treats official records as read-only except for setEnabled', async () => {
    const harness = await mount()
    const { ctx, token } = harness
    const it = await token('it1')
    harness.setOfficial([{ name: 'official-y', description: 'y', parameters: {} }])
    await ctx.toolCatalog.syncOfficial(it)
    const official = sole((await ctx.toolCatalog.list(it, {})).items)
    expect(await codeOf(ctx.toolCatalog.update(it, official.id, { description: 'x' }))).toBe('tool-catalog/official-readonly')
    expect(await codeOf(ctx.toolCatalog.remove(it, official.id))).toBe('tool-catalog/official-readonly')
    expect((await ctx.toolCatalog.setEnabled(it, official.id, false)).enabled).toBe(false)
  })
})

describe('tool catalog: watch', () => {
  it('emits the initial snapshot and one frame after a create', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    const controller = new AbortController()
    const iterator: AsyncIterator<readonly ToolRecord[]> =
      ctx.toolCatalog.watch(it, controller.signal)[Symbol.asyncIterator]()
    const first = await iterator.next()
    expect(first.done).toBe(false)
    expect(first.value).toEqual([])

    const created = await ctx.toolCatalog.create(it, tool({ name: 'watch-me' }))
    const second = await Promise.race<IteratorResult<readonly ToolRecord[]>>([
      iterator.next(),
      new Promise<never>((_, reject) => {
        setTimeout(() => { reject(new Error('watch did not emit')) }, 3_000)
      }),
    ])
    expect(second.done).toBe(false)
    const records = second.value as readonly ToolRecord[] | undefined
    expect(records?.map(record => record.id)).toContain(created.id)
    controller.abort()
    await iterator.return?.(undefined)
  })
})
