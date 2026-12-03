/**
 * One-shot Trae run lifecycle: ensure the bridge extension is installed,
 * ensure Trae is serving the loopback bridge with the delegating workspace
 * open, dispatch the prompt through the bridge, and settle the result under
 * the subagent seam contract. A run never owns Trae's process: the desktop
 * application is shared state that outlives every single run.
 *
 * @module @deepseek-ai/dsh-subagent-trae/run
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  settleRunResult,
  subprocessRunHandle,
  type SubagentResult,
  type SubagentRun,
  type SubagentStartRequest,
} from '@deepseek-ai/dsh-subagent'
import {
  cancelRun,
  readBridgeDiscovery,
  runOnBridge,
  waitForBridgeHealth,
} from './bridge-client.ts'
import { installBridge, traeCliInvocation } from './install-bridge.ts'
import {
  composeDelegatedPrompt,
  doneMarkerFor,
  type BridgeRunOutcome,
} from './protocol.ts'
import {
  launchTraeDetached,
  resolveTraeExecutable,
  TRAE_NOT_FOUND_MESSAGE,
  type TraeExecutableCandidate,
} from './trae-app.ts'

/** Inputs the provider fixes for every run of one configured provider instance. */
export interface TraeRunSpec {
  /** Workspace directory Trae operates on (the delegating session's cwd). */
  cwd: string
  /** Explicit Trae executable from configuration; discovery is the fallback. */
  traeExecutable: string | undefined
  /** Trae data folder name under the user home directory. */
  traeDataFolder: string
  /** Whether a missing bridge may be installed into Trae automatically. */
  autoInstallBridge: boolean
  /** Total wall bound of one dispatched run. */
  runTimeoutMs: number
  /** Wait budget for Trae to start serving the bridge after a launch. */
  launchTimeoutMs: number
  /** Environment entries layered onto the launched Trae application. */
  env: Readonly<Record<string, string>>
}

/** Failure facts of one Trae run, mirroring the codex stage/category split. */
export interface TraeFailureFacts {
  readonly stage: 'install' | 'launch' | 'handshake' | 'inject' | 'capture' | 'transport'
  readonly category:
    | 'access-policy'
    | 'service'
    | 'transport'
    | 'product-error'
    | 'invalid-result'
    | 'process'
    | 'unknown'
  readonly httpStatus?: number | undefined
}

/** Workspace directory holding every run's handoff file, under the cwd. */
const HANDOFF_DIR = '.dsh-trae'

/**
 * Classify a run failure the same way the codex backend does.
 * @param facts - Stage and category of the failure.
 * @returns One-line diagnostic without run-specific secrets.
 */
function failureDiagnostic(facts: TraeFailureFacts): string {
  const fields = [`stage: ${facts.stage}`, `category: ${facts.category}`]
  if (facts.httpStatus !== undefined) fields.push(`HTTP status: ${facts.httpStatus}`)
  return `Product subagent failure (product: Trae; ${fields.join('; ')})`
}

/**
 * Typed run failure carrying bridge failure facts.
 */
export class TraeRunFailure extends Error {
  /**
   * @param facts - Bridge failure facts for the diagnostic.
   * @param cause - Underlying thrown value, when any.
   */
  constructor(
    readonly facts: TraeFailureFacts,
    cause?: unknown,
  ) {
    super(
      `subagent-trae: ${failureDiagnostic(facts)}${cause instanceof Error ? `: ${cause.message}` : ''}`,
      cause === undefined ? undefined : { cause },
    )
    this.name = 'TraeRunFailure'
  }
}

/**
 * Validate and preserve the one-shot task before crossing the bridge.
 * @param prefix - Diagnostic prefix (the configured provider name).
 * @param prompt - Task content accepted from the shared subagent service.
 * @returns The exact non-empty text block sequence.
 */
export function textTask(prefix: string, prompt: readonly ContentBlock[]): string[] {
  if (prompt.length === 0) {
    throw new Error(`${prefix}: the one-shot task must contain only text blocks`)
  }
  const texts: string[] = []
  for (const block of prompt) {
    if (block.type !== 'text') {
      throw new Error(`${prefix}: the one-shot task must contain only text blocks`)
    }
    texts.push(block.text)
  }
  if (texts.every(text => text.trim().length === 0)) {
    throw new Error(`${prefix}: the one-shot task must not be empty`)
  }
  return texts
}

/**
 * Poll for a readable discovery file plus a healthy bridge, for the
 * post-launch wait where the file itself may appear late.
 * @param bridgeDir - Bridge discovery directory.
 * @param timeoutMs - Total wait budget.
 * @param signal - Cancellation signal; an abort ends the wait immediately.
 * @returns Whether a healthy bridge appeared within the budget.
 */
async function waitForBridgeServing(
  bridgeDir: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (signal.aborted) return false
    try {
      if (await waitForBridgeHealth(readBridgeDiscovery(bridgeDir), 1_000)) return true
    } catch {
      // Discovery file not published yet.
    }
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, 500))
  }
}

/**
 * Ensure a bridge endpoint exists for the configured Trae installation. A
 * serving bridge wins immediately (the extension can only reload on a window
 * reload, so installing while one serves would change nothing visible);
 * otherwise the extension is installed (when allowed), Trae is launched on
 * the workspace, and the bridge wait begins.
 * @param prefix - Diagnostic prefix (the configured provider name).
 * @param spec - Run specification.
 * @param signal - Cancellation signal from the subagent request.
 * @returns The discovered bridge endpoint.
 */
async function ensureBridge(
  prefix: string,
  spec: TraeRunSpec,
  signal: AbortSignal,
): Promise<{ port: number; token: string }> {
  const home = process.env.USERPROFILE ?? process.env.HOME
  if (home === undefined || home.length === 0) {
    throw new TraeRunFailure({ stage: 'install', category: 'unknown' })
  }
  const dataRoot = join(home, spec.traeDataFolder)
  const bridgeDir = join(dataRoot, 'dsh-bridge')
  try {
    return readBridgeDiscovery(bridgeDir)
  } catch {
    // No serving bridge yet: install, launch, and wait below.
  }
  let executable: TraeExecutableCandidate | undefined
  try {
    executable = resolveTraeExecutable(spec.traeExecutable)
  } catch (error: unknown) {
    // An explicitly configured executable that does not exist is a
    // misconfiguration: it fails loud with its own message.
    if (error instanceof Error && error.message.startsWith('subagent-trae: configured')) throw error
    throw new TraeRunFailure({ stage: 'launch', category: 'unknown' }, error)
  }
  if (executable === undefined) {
    throw new TraeRunFailure(
      { stage: 'launch', category: 'access-policy' },
      new Error(TRAE_NOT_FOUND_MESSAGE),
    )
  }
  if (spec.autoInstallBridge) {
    try {
      installBridge({
        extensionsDir: join(dataRoot, 'extensions'),
        cli: traeCliInvocation(executable.path),
      })
    } catch (error: unknown) {
      if (error instanceof Error && error.message.startsWith('subagent-trae:')) throw error
      throw new TraeRunFailure({ stage: 'install', category: 'access-policy' }, error)
    }
  }
  try {
    launchTraeDetached(executable.path, spec.cwd, spec.env)
  } catch (error: unknown) {
    throw new TraeRunFailure({ stage: 'launch', category: 'process' }, error)
  }
  if (!(await waitForBridgeServing(bridgeDir, spec.launchTimeoutMs, signal))) {
    if (signal.aborted) {
      throw new Error(`${prefix}: request was aborted while waiting for Trae to start`)
    }
    throw new TraeRunFailure(
      { stage: 'launch', category: 'process' },
      new Error(
        `${prefix}: Trae did not start serving the bridge within ${spec.launchTimeoutMs} ms; ` +
        'confirm the bridge extension is enabled and the workspace opened (a first start can require a manual login or window reload)',
      ),
    )
  }
  try {
    return readBridgeDiscovery(bridgeDir)
  } catch (error: unknown) {
    throw new TraeRunFailure({ stage: 'handshake', category: 'invalid-result' }, error)
  }
}

/**
 * Map a terminal bridge outcome onto a seam result.
 * @param prefix - Diagnostic prefix (the configured provider name).
 * @param outcome - Terminal outcome from the bridge.
 * @returns The seam result for a completed run.
 */
function resultFor(prefix: string, outcome: BridgeRunOutcome): SubagentResult {
  if (outcome.ok) {
    return { output: [{ type: 'text', text: outcome.answer }], stopReason: 'completed' }
  }
  if (outcome.reason === 'inject') {
    throw new TraeRunFailure(
      { stage: 'inject', category: 'product-error' },
      new Error(outcome.message ?? 'prompt injection failed'),
    )
  }
  if (outcome.reason === 'timeout') {
    const detail = outcome.partial === undefined
      ? 'the handoff file was never written'
      : `the handoff file held ${outcome.partial.length} characters without the done marker`
    throw new TraeRunFailure(
      { stage: 'capture', category: 'product-error' },
      new Error(
        `${`${prefix}: run timed out; ${detail}. ${outcome.message ?? ''}`.trim()} ` +
        '(the Trae agent may be waiting for a tool approval or still working)',
      ),
    )
  }
  throw new TraeRunFailure(
    { stage: 'capture', category: 'product-error' },
    new Error(
      `${prefix}: bridge run failed (${outcome.reason})${outcome.message === undefined ? '' : `: ${outcome.message}`}`,
    ),
  )
}

/**
 * Start one one-shot Trae run and publish its seam handle.
 * @param prefix - Diagnostic prefix (the configured provider name).
 * @param request - Resolved shared subagent request.
 * @param spec - Workspace, installation, and timing policy.
 * @returns The published run after the bridge accepted the dispatch.
 */
export async function startTraeRun(
  prefix: string,
  request: SubagentStartRequest,
  spec: TraeRunSpec,
): Promise<SubagentRun> {
  const texts = textTask(prefix, request.prompt)
  if (request.signal.aborted) {
    throw new Error(`${prefix}: request was aborted before bridge dispatch`)
  }
  const endpoint = await ensureBridge(prefix, spec, request.signal)

  const id = randomUUID()
  const handoffDir = join(spec.cwd, HANDOFF_DIR)
  try {
    mkdirSync(handoffDir, { recursive: true })
  } catch (error: unknown) {
    throw new TraeRunFailure({ stage: 'capture', category: 'access-policy' }, error)
  }
  const handoffFile = join(handoffDir, `run-${id}.md`)
  rmSync(handoffFile, { force: true })
  const prompt = composeDelegatedPrompt(texts, handoffFile, doneMarkerFor(id))
  const onAbort = (): void => { void cancelRun(endpoint, id) }
  request.signal.addEventListener('abort', onAbort, { once: true })

  const collectOutput = (): ContentBlock[] => [{ type: 'text', text: texts.join('\n\n') }]
  let lastFailure: string | undefined
  const result: Promise<SubagentResult> = settleRunResult({
    attempt: async () => {
      let outcome: BridgeRunOutcome
      try {
        outcome = await runOnBridge(endpoint, {
          id,
          prompt,
          timeoutMs: spec.runTimeoutMs,
          handoffFile,
          doneMarker: doneMarkerFor(id),
        }, request.signal, spec.runTimeoutMs + 30_000)
      } catch (error: unknown) {
        // Wire-classified failures join the same typed taxonomy as the
        // bridge-outcome failures below.
        if (error instanceof Error && 'facts' in error) {
          throw new TraeRunFailure(error.facts as TraeFailureFacts, error)
        }
        throw error
      }
      return resultFor(prefix, outcome)
    },
    collectOutput,
    collectDiagnostic: () => lastFailure,
    onError: (error) => { lastFailure = error.message },
    cancelled: () => request.signal.aborted,
    signal: request.signal,
    onAbort,
  })
  return subprocessRunHandle({
    id: brandString<SessionId>(id),
    result,
    signal: request.signal,
    onAbort,
    requestCancel: () => { void cancelRun(endpoint, id) },
    teardown: async () => {
      await cancelRun(endpoint, id)
    },
  })
}
