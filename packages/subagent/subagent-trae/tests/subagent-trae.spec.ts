import { startExternalActivation, externalTestParent } from '../../subagent/tests/external-activation-helpers.ts'
import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { readBridgeDiscovery } from '../src/bridge-client.ts'
import { installBridge, BRIDGE_SOURCE_DIR, readBridgeManifest } from '../src/install-bridge.ts'
import { BRIDGE_PROTOCOL_VERSION, composeDelegatedPrompt, doneMarkerFor } from '../src/protocol.ts'
import { textTask } from '../src/run.ts'
import { resolveTraeExecutable } from '../src/trae-app.ts'
import * as trae from '../src/index.ts'

const HOME_KEYS = ['USERPROFILE', 'HOME'] as const

interface StubBridge {
  readonly port: number
  readonly token: string
  readonly runBodies: Array<Record<string, unknown>>
  readonly cancelCount: () => number
  close(): Promise<void>
}

type RunHandler = (body: Record<string, unknown>) =>
  | { status: number; payload: unknown }
  | Promise<{ status: number; payload: unknown }>

/**
 * Start a stub bridge HTTP server and publish its discovery file under the
 * given data root, so a provider configured with that data root finds a
 * healthy bridge without any Trae process. The stub speaks the accept-and-poll
 * protocol: `POST /run` stores the handler's outcome, `GET /run/<id>` serves it.
 */
async function startStubBridge(dataRoot: string, runHandler: RunHandler): Promise<StubBridge> {
  const token = 'stub-bridge-token'
  const runBodies: Array<Record<string, unknown>> = []
  const outcomes = new Map<string, { status: number; payload: unknown }>()
  const accepted = new Set<string>()
  let cancels = 0
  const server: Server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      let raw = ''
      request.on('data', (chunk: Buffer) => { raw += chunk.toString() })
      request.on('end', () => {
        if (request.headers.authorization !== `Bearer ${token}`) {
          response.statusCode = 401
          response.end(JSON.stringify({ ok: false, reason: 'unauthorized' }))
          return
        }
        if (request.url === '/health') {
          response.statusCode = 200
          response.end(JSON.stringify({ ok: true, protocolVersion: BRIDGE_PROTOCOL_VERSION, busy: accepted.size > 0 }))
          return
        }
        if (request.url === '/cancel') {
          cancels += 1
          response.statusCode = 200
          response.end(JSON.stringify({ ok: true, cancelled: false }))
          return
        }
        if (request.url === '/run') {
          const body = JSON.parse(raw) as Record<string, unknown>
          runBodies.push(body)
          const id = body.id as string
          accepted.add(id)
          void Promise.resolve(runHandler(body)).then((outcome) => {
            outcomes.set(id, outcome)
          }, () => {
            outcomes.set(id, { status: 500, payload: { ok: false, reason: 'error' } })
          })
          response.statusCode = 200
          response.end(JSON.stringify({ ok: true, accepted: true }))
          return
        }
        if (request.url?.startsWith('/run/')) {
          const id = request.url.slice('/run/'.length)
          const outcome = outcomes.get(id)
          if (outcome !== undefined) {
            outcomes.delete(id)
            response.statusCode = outcome.status
            response.setHeader('content-type', 'application/json')
            response.end(JSON.stringify(outcome.payload))
            return
          }
          if (accepted.has(id)) {
            response.statusCode = 200
            response.end(JSON.stringify({ ok: true, state: 'running' }))
            return
          }
          response.statusCode = 404
          response.end(JSON.stringify({ ok: false, reason: 'not-found' }))
          return
        }
        response.statusCode = 404
        response.end(JSON.stringify({ ok: false, reason: 'not-found' }))
      })
    })().catch(() => {
      response.destroy()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = (server.address() as { port: number }).port
  const bridgeDir = join(dataRoot, 'dsh-bridge')
  mkdirSync(bridgeDir, { recursive: true })
  writeFileSync(join(bridgeDir, 'bridge.json'), JSON.stringify({
    protocolVersion: BRIDGE_PROTOCOL_VERSION,
    port,
    token,
    pid: process.pid,
  }))
  return {
    port,
    token,
    runBodies,
    cancelCount: () => cancels,
    close: () => new Promise((resolve) => {
      server.closeAllConnections()
      server.close(() => {
        resolve()
      })
    }),
  }
}

/** Default run handler: write the handoff file the request promises, then complete. */
function completingRunHandler(answer: string): RunHandler {
  return (body) => {
    const handoffFile = body.handoffFile as string
    const doneMarker = body.doneMarker as string
    mkdirSync(dirname(handoffFile), { recursive: true })
    writeFileSync(handoffFile, `${answer}\n${doneMarker}\n`)
    return { status: 200, payload: { ok: true, answer, sessionId: 'stub-session' } }
  }
}

const roots: string[] = []
const bridges: StubBridge[] = []
const savedHome: Record<string, string | undefined> = {}

afterEach(async () => {
  for (const bridge of bridges.splice(0)) await bridge.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const key of HOME_KEYS) {
    const saved = savedHome[key]
    if (saved === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = saved
  }
})

/** Redirect the provider's home lookup into a fresh temp root for one test. */
function useTempHome(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-subagent-trae-'))
  roots.push(root)
  for (const key of HOME_KEYS) {
    if (!(key in savedHome)) savedHome[key] = process.env[key]
    process.env[key] = root
  }
  return root
}

async function mountProvider(config: trae.Config = {}): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SessionProjectionRegistry)
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(trae, config)
  return ctx
}

function textRequest(text: string, signal: AbortSignal): { prompt: ContentBlock[]; signal: AbortSignal } {
  return { prompt: [{ type: 'text', text }], signal }
}

describe('Trae handoff contract composition', () => {
  it('binds the done marker to the run id and places it in the prompt', () => {
    const marker = doneMarkerFor('run-1')
    expect(marker).toBe('<!-- dsh-trae:done:run-1 -->')
    const prompt = composeDelegatedPrompt(['do the task'], 'C:/tmp/handoff.md', marker)
    expect(prompt).toContain('do the task')
    expect(prompt).toContain('C:/tmp/handoff.md')
    expect(prompt).toContain(marker)
  })

  it('preserves only non-empty text tasks', () => {
    expect(textTask('trae', [{ type: 'text', text: 'do the task' }])).toEqual(['do the task'])
    expect(() => textTask('trae', [])).toThrow('must contain only text blocks')
    expect(() => textTask('trae', [{ type: 'text', text: '  ' }])).toThrow('must not be empty')
  })
})

describe('Trae bridge installation', () => {
  it('copies the shipped extension and removes stale versions of itself', () => {
    const extensionsDir = mkdtempSync(join(tmpdir(), 'dsh-subagent-trae-ext-'))
    roots.push(extensionsDir)
    const manifest = readBridgeManifest()
    mkdirSync(join(extensionsDir, `${manifest.publisher}.${manifest.name}-0.0.1`), { recursive: true })
    expect(installBridge({ extensionsDir })).toBe('installed')
    const target = join(extensionsDir, `${manifest.publisher}.${manifest.name}-${manifest.version}`)
    expect(readFileSync(join(target, 'package.json'), 'utf8')).toContain(manifest.name)
    expect(readdirSync(extensionsDir)).toEqual([
      `${manifest.publisher}.${manifest.name}-${manifest.version}`,
    ])
    expect(installBridge({ extensionsDir })).toBe('already')
  })

  it('ships the bridge source inside the package', () => {
    expect(readFileSync(join(BRIDGE_SOURCE_DIR, 'main.js'), 'utf8')).toContain('module.exports')
  })
})

describe('Trae bridge discovery parsing', () => {
  it('accepts a compatible discovery file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-trae-disc-'))
    roots.push(dir)
    writeFileSync(join(dir, 'bridge.json'), JSON.stringify({
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      port: 1234,
      token: 't',
    }))
    expect(readBridgeDiscovery(dir)).toEqual({ port: 1234, token: 't' })
  })

  it('rejects a missing or protocol-incompatible discovery file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-trae-disc2-'))
    roots.push(dir)
    expect(() => readBridgeDiscovery(dir)).toThrow('bridge discovery file')
    writeFileSync(join(dir, 'bridge.json'), JSON.stringify({
      protocolVersion: BRIDGE_PROTOCOL_VERSION + 1,
      port: 1234,
      token: 't',
    }))
    expect(() => readBridgeDiscovery(dir)).toThrow('incompatible with bridge protocol')
  })
})

/** Mount a configuration expected to fail load; returns the thrown error message. */
async function loadFailureMessage(config: trae.Config): Promise<string> {
  const ctx = new Context()
  try {
    // The provider's inject list must be satisfied for apply() to run.
    await ctx.plugin(SessionProjectionRegistry)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(trae, config)
    await ctx.fiber.dispose()
    throw new Error('expected the plugin load to fail')
  } catch (error: unknown) {
    await ctx.fiber.dispose().catch(() => {})
    if (error instanceof Error && error.message !== 'expected the plugin load to fail') {
      return error.message
    }
    throw error
  }
}

describe('subagent-trae configuration', () => {
  it('rejects non-positive timing bounds', async () => {
    expect(await loadFailureMessage({ runTimeoutMs: 0 }))
      .toContain('runTimeoutMs must be a positive finite number')
    expect(await loadFailureMessage({ launchTimeoutMs: -5 }))
      .toContain('launchTimeoutMs must be a positive finite number')
    expect(await loadFailureMessage({ launchTimeoutMs: MAX_TIMER_DELAY_MS + 1 }))
      .toContain('no greater than')
  })

  it('fails loud when an explicitly configured executable does not exist', async () => {
    expect(await loadFailureMessage({ traeExecutable: 'C:/definitely-missing-trae.exe' }))
      .toContain('configured traeExecutable does not exist')
  })

  it('accepts an existing configured executable', () => {
    expect(resolveTraeExecutable(process.execPath)).toEqual({
      source: 'configured',
      path: process.execPath,
    })
  })
})

describe('subagent-trae runs over the bridge', () => {
  it('completes a dispatched run and collects the handoff answer', async () => {
    const root = useTempHome()
    const bridge = await startStubBridge(join(root, '.trae-cn'), completingRunHandler('the final answer'))
    bridges.push(bridge)
    const ctx = await mountProvider({ traeDataFolder: '.trae-cn' })
    const parent = await externalTestParent(ctx, root)
    const activation = await startExternalActivation(ctx, 'trae', {
      ...textRequest('summarize the file', new AbortController().signal),
      parent,
    })
    await expect(activation.result).resolves.toEqual({
      output: [{ type: 'text', text: 'the final answer' }],
      stopReason: 'completed',
    })
    expect(bridge.runBodies).toHaveLength(1)
    const body = bridge.runBodies[0] as Record<string, unknown>
    expect(String(body.prompt)).toContain('summarize the file')
    expect(String(body.prompt)).toContain(String(body.handoffFile))
    expect(String(body.prompt)).toContain(String(body.doneMarker))
    expect(String(body.handoffFile)).toContain('.dsh-trae')
    await ctx.fiber.dispose()
  })

  it('settles a bridge timeout as an error with an actionable diagnostic', async () => {
    const root = useTempHome()
    const bridge = await startStubBridge(join(root, '.trae-cn'), () => ({
      status: 200,
      payload: { ok: false, reason: 'timeout', message: 'bridge gave up', partial: 'half' },
    }))
    bridges.push(bridge)
    const ctx = await mountProvider({ traeDataFolder: '.trae-cn', runTimeoutMs: 60_000 })
    const parent = await externalTestParent(ctx, root)
    const activation = await startExternalActivation(ctx, 'trae', {
      ...textRequest('stuck task', new AbortController().signal),
      parent,
    })
    const result = await activation.result
    expect(result.stopReason).toBe('error')
    expect(result.diagnostic).toContain('run timed out')
    expect(result.diagnostic).toContain('waiting for a tool approval')
    await ctx.fiber.dispose()
  })

  it('settles a bridge inject failure as an error with stage facts', async () => {
    const root = useTempHome()
    const bridge = await startStubBridge(join(root, '.trae-cn'), () => ({
      status: 502,
      payload: { ok: false, reason: 'inject', message: 'no chat command accepted the prompt' },
    }))
    bridges.push(bridge)
    const ctx = await mountProvider({ traeDataFolder: '.trae-cn' })
    const parent = await externalTestParent(ctx, root)
    const activation = await startExternalActivation(ctx, 'trae', {
      ...textRequest('task', new AbortController().signal),
      parent,
    })
    const result = await activation.result
    expect(result.stopReason).toBe('error')
    expect(result.diagnostic).toContain('stage: inject')
    await ctx.fiber.dispose()
  })

  it('cancels the dispatched run on disposal and settles it as aborted', async () => {
    const root = useTempHome()
    const bridge = await startStubBridge(join(root, '.trae-cn'), () => new Promise<{ status: number; payload: unknown }>(() => {
      // Never responds; disposal must settle the run locally.
    }))
    bridges.push(bridge)
    const ctx = await mountProvider({ traeDataFolder: '.trae-cn' })
    const parent = await externalTestParent(ctx, root)
    const activation = await startExternalActivation(ctx, 'trae', {
      ...textRequest('cancel me', new AbortController().signal),
      parent,
    })
    const settled = expect(activation.result).resolves.toMatchObject({ stopReason: 'aborted' })
    await new Promise(resolve => setTimeout(resolve, 200))
    const disposal = activation.dispose()
    await settled
    await disposal
    expect(bridge.cancelCount()).toBeGreaterThan(0)
    await ctx.fiber.dispose()
  })

  // Machines with a real Trae installation resolve a default executable, so
  // the no-executable branch is only exercisable (and safe) without one.
  it.skipIf(resolveTraeExecutable(undefined) !== undefined)('reports a launch failure loudly when no bridge serves and no executable exists', async () => {
    const root = useTempHome()
    const ctx = await mountProvider({ traeDataFolder: '.trae-cn', launchTimeoutMs: 1_000 })
    const parent = await externalTestParent(ctx, root)
    const activationPromise = startExternalActivation(ctx, 'trae', {
      ...textRequest('task', new AbortController().signal),
      parent,
    })
    // No stub bridge published a discovery file and no Trae executable exists
    // under the temp home environment: the run must reject instead of launching.
    await expect(activationPromise).rejects.toThrow(/could not locate the Trae desktop application/)
    await ctx.fiber.dispose()
  })
})
