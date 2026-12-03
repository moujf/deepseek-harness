/**
 * H1 spike: prove the three Host-side integration seams the P0 contract relies
 * on, without changing any official package.
 *
 * 1. A new Host plugin can expose a Typert Remote service, and the Gateway
 *    enforces a `remote-access` policy keyed on a non-owner Principal.
 * 2. `ctx.actionCards.register` accepts a new action kind from a plugin.
 * 3. A governance plugin can wrap the public `ctx.mcpManager` surface.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { z } from 'zod'
import RemoteAccessService, {
  type RemoteAccessBinding,
  type RemoteAccessRole,
} from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import {
  Remote,
  TypertRemoteService,
  type PrincipalMap,
} from '@deepseek-ai/dsh-typert-protocol'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import { fixture } from '../../../interaction/action-cards/tests/fixture.ts'
import type {
  ActionCardId,
  ActionCardResult,
} from '../../../interaction/action-cards/src/index.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** Spike-only non-owner caller minted by the enterprise login layer. */
    'spike-user': { readonly kind: 'spike-user'; readonly userId: string; readonly role: 'clerk' | 'it' }
  }
}

type SpikeUser = PrincipalMap['spike-user']

const roots: Context[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose()))
})

/** Minimal Remote service standing in for `dsh-agent-registry`. */
class SpikeRegistry extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'spikeRegistry')
  }

  @Remote
  ping(value: string): string {
    return `${this.ctx.invocation?.peer.principal.kind ?? 'none'}:${value}`
  }
}

/** The same action list the portal policy would grant one role. */
const PORTAL_ACTIONS = ['spikeRegistry/ping'] as const

function globalRole(): RemoteAccessRole<'global'> {
  return { name: 'portal:it', resource: 'global', actions: PORTAL_ACTIONS }
}

function globalBinding(): RemoteAccessBinding {
  return { role: globalRole(), resource: { kind: 'global' } }
}

async function mountGateway(): Promise<Context> {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccessService)
  await ctx.plugin(TypertGatewayService)
  await ctx.plugin(SpikeRegistry)
  return ctx
}

function peer(ctx: Context, user: SpikeUser): Peer {
  return new Peer(ctx[Context.root], { principal: user })
}

describe('H1 / Host Remote + Gateway policy', () => {
  it('exposes a new Remote namespace and enforces a non-owner policy before dispatch', async () => {
    const ctx = await mountGateway()
    const calls: string[] = []
    ctx.remoteAccess.registerPolicy('spike-user', {
      bindings: (principal) => {
        calls.push(principal.userId)
        return principal.role === 'it' ? [globalBinding()] : []
      },
    })

    const clerk = peer(ctx, { kind: 'spike-user', userId: 'u-clerk', role: 'clerk' })
    const admin = peer(ctx, { kind: 'spike-user', userId: 'u-it', role: 'it' })

    await expect(ctx.typertGateway.invoke({
      peer: clerk, namespace: 'spikeRegistry', method: 'ping', args: { value: 'deny' },
    })).rejects.toMatchObject({
      code: 'remote-access/denied',
      details: { action: 'spikeRegistry/ping', reason: 'no-allow' },
    })

    await expect(ctx.typertGateway.invoke({
      peer: admin, namespace: 'spikeRegistry', method: 'ping', args: { value: 'allow' },
    })).resolves.toBe('spike-user:allow')

    // The policy sees the principal, not a token argument, so role changes are
    // enforced by the Gateway on every call.
    expect(calls).toEqual(['u-clerk', 'u-it'])
  })

  it('short-circuits the owner Peer without asking the policy', async () => {
    const ctx = await mountGateway()
    let asked = 0
    ctx.remoteAccess.registerPolicy('spike-user', {
      bindings: () => { asked += 1; return [] },
    })
    await expect(ctx.typertGateway.invoke({
      peer: new Peer(ctx[Context.root], { principal: { kind: 'owner' } }),
      namespace: 'spikeRegistry', method: 'ping', args: { value: 'owner' },
    })).resolves.toBe('owner:owner')
    expect(asked).toBe(0)
  })
})

describe('H1 / ActionCard kind registration', () => {
  it('registers a portal kind and refuses a duplicate action', async () => {
    const f = await fixture()
    const kind = {
      action: 'portal_task_plan',
      details: z.object({ title: z.string(), steps: z.array(z.string()).default([]) }),
      verbs: { approve: { writes: true }, cancel: { writes: true } },
      act: async (
        _agent: unknown,
        card: { readonly cardId: ActionCardId },
        verb: string,
      ): Promise<ActionCardResult> => ({
        status: 'settled' as const,
        decision: { cardId: card.cardId, action: 'portal_task_plan', phase: verb },
      }),
    }
    const dispose = f.ctx.actionCards.register(kind)
    expect(() => f.ctx.actionCards.register(kind)).toThrow(/already registered/)
    dispose()
    // Disposal makes the action available to a later plugin generation.
    const second = f.ctx.actionCards.register(kind)
    second()
  })
})

/** The public MCP surface a governance plugin may wrap; no protocol types leak. */
interface FakeMcpManager {
  register(name: string, entry: { readonly transport: string }): () => void
  list(): readonly { readonly name: string }[]
  probe(name: string): Promise<{ readonly ok: boolean }>
  watch(signal: AbortSignal): AsyncIterable<readonly { readonly name: string }[]>
}

class FakeMcp extends Service<FakeMcpManager> {
  readonly entries = new Map<string, { readonly transport: string }>()
  constructor(ctx: Context) {
    super(ctx, 'mcpManager')
  }
  register(name: string, entry: { readonly transport: string }): () => void {
    this.entries.set(name, entry)
    return () => { this.entries.delete(name) }
  }
  list(): readonly { readonly name: string }[] {
    return [...this.entries.keys()].map(name => ({ name }))
  }
  async probe(name: string): Promise<{ readonly ok: boolean }> {
    return { ok: this.entries.has(name) }
  }
  async *watch(signal: AbortSignal): AsyncIterable<readonly { readonly name: string }[]> {
    yield this.list()
    await new Promise<void>(resolve => signal.addEventListener('abort', () => { resolve() }, { once: true }))
  }
}

/** Minimal governance wrapper: owns one manager registration per record. */
class SpikeGovernance extends Service<SpikeGovernance> {
  static inject = ['mcpManager']
  readonly disposers = new Map<string, () => void>()
  constructor(ctx: Context) {
    super(ctx, 'spikeGovernance')
  }
  create(name: string): void {
    this.disposers.set(name, this.ctx.mcpManager.register(name, { transport: 'stdio' }))
  }
  remove(name: string): void {
    this.disposers.get(name)?.()
    this.disposers.delete(name)
  }
}

describe('H1 / MCP Manager wrapping', () => {
  it('delegates register/list/probe/watch and restores state on removal', async () => {
    const ctx = new Context()
    roots.push(ctx)
    await ctx.plugin(FakeMcp)
    await ctx.plugin(SpikeGovernance)
    const fake = ctx.get('mcpManager') as unknown as FakeMcpManager
    const governance = ctx.get('spikeGovernance') as SpikeGovernance

    governance.create('docs')
    expect(fake.list()).toEqual([{ name: 'docs' }])
    await expect(fake.probe('docs')).resolves.toEqual({ ok: true })

    const streamAbort = new AbortController()
    const stream = fake.watch(streamAbort.signal)[Symbol.asyncIterator]()
    await expect(stream.next()).resolves.toEqual({ done: false, value: [{ name: 'docs' }] })
    streamAbort.abort()
    await stream.return?.()

    governance.remove('docs')
    expect(fake.list()).toEqual([])
    await expect(fake.probe('docs')).resolves.toEqual({ ok: false })
  })
})
