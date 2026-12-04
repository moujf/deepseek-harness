/**
 * MCP governance (C4) behaviour: governed records around a manager double,
 * credential-template enforcement, secret masking, re-registration on
 * connection changes, disposer ownership on disable/remove, permission
 * checks, probe classification, and watch release.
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
import McpGovernance from '../src/index.ts'
import { classifyProbeFailure, maskRecord } from '../src/redact.ts'
import type { CreateMcpServerInput, McpServerRecord, McpServerView } from '../src/types.ts'

/** Password every bootstrap account receives. */
const PASSWORD = 'mcp-test-password'

/** Env var the auth bootstrap reads. */
const PASSWORD_ENV = 'NX_MCP_TEST_PASSWORD'

/** Accounts used by this suite. */
const BOOTSTRAP = [
  { username: 'clerk1', displayName: '经办一号', roles: ['clerk'] as const, passwordEnv: PASSWORD_ENV },
  { username: 'it1', displayName: '管理员一号', roles: ['it'] as const, passwordEnv: PASSWORD_ENV },
]

/** Test double of the official manager surface C4 consumes. */
class FakeManager {
  readonly entries = new Map<string, unknown>()
  readonly disposals: string[] = []
  /** When set, the next `register` throws it. */
  failNextRegister: Error | undefined
  /** Probe behaviour; replaced per test. */
  probeImpl: (name: string) => Promise<unknown> = async () => ({ ok: true, tools: [] })

  register(name: string, entry: unknown): () => void {
    if (this.failNextRegister !== undefined) {
      const error = this.failNextRegister
      this.failNextRegister = undefined
      throw error
    }
    if (this.entries.has(name)) throw new Error(`already configured or registered: ${name}`)
    this.entries.set(name, entry)
    let disposed = false
    return () => {
      if (disposed) return
      disposed = true
      this.entries.delete(name)
      this.disposals.push(name)
    }
  }

  list(): { name: string; configured: boolean; status: { state: string }; authorization?: unknown }[] {
    return [...this.entries.keys()].map(name => ({
      name,
      configured: true,
      status: this.entries.has(name) ? { state: 'ready' } : { state: 'disabled' },
    }))
  }

  probe(name: string): Promise<unknown> {
    return this.probeImpl(name)
  }

  async *watch(signal: AbortSignal): AsyncIterable<readonly { name: string; configured: boolean; status: { state: string } }[]> {
    yield this.list()
    if (signal.aborted) return
    await new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => { resolve() }, { once: true })
    })
  }
}

interface Harness {
  ctx: Context
  manager: FakeManager
  token: (username: string) => Promise<SessionToken>
}

const contexts: Context[] = []

beforeAll(() => {
  process.env[PASSWORD_ENV] = PASSWORD
})

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** Mount storage, A3, the manager double, and the governance plugin. */
async function mount(): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), 'nx-mcp-'))
  const ctx = new Context()
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(EnterpriseAuth, {
    sessionTtlMinutes: 480,
    allowLocalLogin: true,
    bootstrapUsers: [...BOOTSTRAP],
  })
  const manager = new FakeManager()
  ctx.provide('mcpManager', manager as never)
  await ctx.plugin(McpGovernance, { defaultToolLoading: 'on-demand' })
  contexts.push(ctx)
  const cache = new Map<string, SessionToken>()
  return {
    ctx,
    manager,
    token: async (username: string): Promise<SessionToken> => {
      const cached = cache.get(username)
      if (cached !== undefined) return cached
      const { token } = await ctx.enterpriseAuth.login({ username, password: PASSWORD })
      cache.set(username, token)
      return token
    },
  }
}

/** One valid stdio create payload. */
function stdio(patch: Partial<CreateMcpServerInput> = {}): CreateMcpServerInput {
  return {
    name: `srv-${Math.random().toString(36).slice(2, 8)}`,
    displayName: '文件服务',
    transport: 'stdio',
    command: 'node',
    scope: 'global',
    env: { TOKEN: '${credential:fs_token}' },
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

describe('mcp governance: registration lifecycle', () => {
  it('creates, registers, and masks credential templates', async () => {
    const { ctx, manager, token } = await mount()
    const it = await token('it1')
    const created = await ctx.mcpGovernance.create(it, stdio({ name: 'fs-server' }))
    expect(manager.entries.has('fs-server')).toBe(true)
    expect(created.env).toEqual({ TOKEN: '${credential:fs_token}' })
    expect((await ctx.mcpGovernance.list(it)).map(view => view.name)).toEqual(['fs-server'])
  })

  it('refuses plaintext secrets and malformed transports', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    expect(await codeOf(ctx.mcpGovernance.create(it, stdio({ env: { TOKEN: 'super-secret' } }))))
      .toBe('mcp-governance/invalid-entry')
    expect(await codeOf(ctx.mcpGovernance.create(it, stdio({ transport: 'streamable-http', url: undefined, command: 'node' }))))
      .toBe('mcp-governance/invalid-entry')
    expect(await codeOf(ctx.mcpGovernance.create(it, stdio({ name: '' }))))
      .toBe('mcp-governance/invalid-entry')
  })

  it('refuses a duplicate governed name and a manager name collision', async () => {
    const { ctx, manager, token } = await mount()
    const it = await token('it1')
    const input = stdio({ name: 'dup-server' })
    await ctx.mcpGovernance.create(it, input)
    expect(await codeOf(ctx.mcpGovernance.create(it, input))).toBe('mcp-governance/duplicate-name')

    manager.entries.set('taken-server', {})
    expect(await codeOf(ctx.mcpGovernance.create(it, stdio({ name: 'taken-server' }))))
      .toBe('mcp-governance/name-taken')
  })

  it('does not persist a record when registration fails', async () => {
    const { ctx, manager, token } = await mount()
    const it = await token('it1')
    manager.failNextRegister = new Error('boom')
    expect(await codeOf(ctx.mcpGovernance.create(it, stdio({ name: 'failing-server' }))))
      .toBe('mcp-governance/registration-failed')
    expect(await ctx.mcpGovernance.list(it)).toEqual([])
  })

  it('re-registers on a connection change and releases on disable/remove', async () => {
    const { ctx, manager, token } = await mount()
    const it = await token('it1')
    const created = await ctx.mcpGovernance.create(it, stdio({ name: 'conn-server' }))
    await ctx.mcpGovernance.update(it, created.id, { command: 'node2' })
    expect(manager.disposals).toContain('conn-server')
    expect((manager.entries.get('conn-server') as { command?: string }).command).toBe('node2')

    await ctx.mcpGovernance.setEnabled(it, created.id, false)
    expect(manager.entries.has('conn-server')).toBe(false)
    await ctx.mcpGovernance.setEnabled(it, created.id, true)
    expect(manager.entries.has('conn-server')).toBe(true)

    expect(await ctx.mcpGovernance.remove(it, created.id)).toBe(true)
    expect(manager.entries.has('conn-server')).toBe(false)
    expect(await ctx.mcpGovernance.remove(it, created.id)).toBe(false)
  })
})

describe('mcp governance: permissions and probe', () => {
  it('refuses mcp.manage for a clerk while allowing mcp.read', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    const clerk = await token('clerk1')
    const created = await ctx.mcpGovernance.create(it, stdio())
    expect(await codeOf(ctx.mcpGovernance.create(clerk, stdio()))).toBe('auth/forbidden')
    expect(await codeOf(ctx.mcpGovernance.setEnabled(clerk, created.id, false))).toBe('auth/forbidden')
    await expect(ctx.mcpGovernance.list(clerk)).resolves.toHaveLength(1)
  })

  it('classifies probe failures and credential misses', async () => {
    const { ctx, manager, token } = await mount()
    const it = await token('it1')
    const refused = await ctx.mcpGovernance.create(it, stdio({ name: 'probe-refused' }))
    manager.probeImpl = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9') }
    expect(await codeOf(ctx.mcpGovernance.probe(it, refused.id))).toBe('mcp-governance/probe-failed')

    const missing = await ctx.mcpGovernance.create(it, stdio({ name: 'probe-missing' }))
    manager.probeImpl = async () => {
      throw Object.assign(new Error('credential "${credential:missing_ref}" is not configured'), {
        code: 'MCP_CREDENTIAL_NOT_FOUND',
      })
    }
    expect(await codeOf(ctx.mcpGovernance.probe(it, missing.id))).toBe('mcp-governance/credential-missing')
  })
})

describe('mcp governance: watch and redaction units', () => {
  it('streams one initial frame and ends on abort', async () => {
    const { ctx, token } = await mount()
    const it = await token('it1')
    await ctx.mcpGovernance.create(it, stdio({ name: 'watch-server' }))
    const controller = new AbortController()
    const iterator: AsyncIterator<readonly McpServerView[]> =
      ctx.mcpGovernance.watch(it, controller.signal)[Symbol.asyncIterator]()
    const first = await iterator.next()
    expect(first.done).toBe(false)
    const views = first.value as readonly McpServerView[] | undefined
    expect(views?.map(view => view.name)).toEqual(['watch-server'])
    controller.abort()
    await expect(iterator.next()).resolves.toEqual({ done: true, value: undefined })
  })

  it('masks every non-template secret value and classifies probe families', () => {
    const record: McpServerRecord = {
      id: 'mcp-1' as McpServerRecord['id'],
      name: 'srv',
      displayName: 'Srv',
      transport: 'stdio',
      command: 'node',
      env: { KEEP: '${credential:ref}', EMPTY: '', SECRET: 'plaintext' },
      headers: { AUTH: 'Bearer abc' },
      toolLoading: 'on-demand',
      scope: 'global',
      allowedRoles: [],
      enabled: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const masked = maskRecord(record)
    expect(masked.env).toEqual({ KEEP: '${credential:ref}', EMPTY: '', SECRET: '***' })
    expect(masked.headers).toEqual({ AUTH: '***' })
    expect(record.env?.SECRET).toBe('plaintext')

    expect(classifyProbeFailure({ stage: 'connect', message: 'request timed out' }).kind).toBe('timeout')
    expect(classifyProbeFailure({ stage: 'connect', message: '401 unauthorized' }).kind).toBe('auth')
    expect(classifyProbeFailure({ stage: 'list', message: 'invalid response content-type' }).kind).toBe('protocol')
    expect(classifyProbeFailure({ stage: 'connect', message: 'ECONNREFUSED' }).kind).toBe('connection')
  })
})
