/**
 * HTTP client for the loopback bridge served inside Trae. All requests carry
 * the discovery file's bearer token and stay on 127.0.0.1; failures classify
 * into the run failure taxonomy with the bridge stage that produced them.
 *
 * @module @deepseek-ai/dsh-subagent-trae/bridge-client
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BRIDGE_PROTOCOL_VERSION,
  BRIDGE_RUN_FAILURE_REASONS,
  type BridgeDiscovery,
  type BridgeRunAccepted,
  type BridgeRunOutcome,
  type BridgeRunRequest,
} from './protocol.ts'

/** The bridge endpoint a dispatching provider talks to. */
export interface BridgeEndpoint {
  readonly port: number
  readonly token: string
}

/** Failure facts for one bridge interaction, mirroring the codex taxonomy. */
export interface BridgeFailureFacts {
  readonly stage: 'handshake' | 'inject' | 'capture' | 'transport'
  readonly category: 'access-policy' | 'service' | 'transport' | 'product-error' | 'invalid-result' | 'unknown'
  readonly httpStatus?: number | undefined
}

/**
 * Read and validate the bridge discovery file published by the serving
 * Trae window.
 * @param bridgeDir - Directory holding `bridge.json`.
 * @returns The validated discovery facts.
 * @throws When the file is missing, unreadable, or incompatible with this
 *   provider's protocol version.
 */
export function readBridgeDiscovery(bridgeDir: string): BridgeEndpoint {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(bridgeDir, 'bridge.json'), 'utf8'))
  } catch (error: unknown) {
    throw Object.assign(new Error(
      `subagent-trae: the bridge discovery file is missing or unreadable (${bridgeDir}); start Trae once with the bridge extension enabled`,
    ), { cause: error })
  }
  const discovery = raw as Partial<BridgeDiscovery> | undefined
  if (
    discovery?.protocolVersion !== BRIDGE_PROTOCOL_VERSION
    || typeof discovery.port !== 'number' || !Number.isInteger(discovery.port)
    || discovery.port < 1 || discovery.port > 65_535
    || typeof discovery.token !== 'string' || discovery.token.length === 0
  ) {
    throw new Error(
      `subagent-trae: the bridge discovery file is incompatible with bridge protocol ${BRIDGE_PROTOCOL_VERSION} (${bridgeDir}); reload or restart Trae so the bridge extension republishes it`,
    )
  }
  return { port: discovery.port, token: discovery.token }
}

/**
 * Probe the bridge health endpoint.
 * @param endpoint - Discovery-derived endpoint.
 * @param timeoutMs - Whole-probe deadline in milliseconds.
 * @returns Whether the bridge answered healthy within the deadline.
 */
export async function probeBridgeHealth(endpoint: BridgeEndpoint, timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/health`, {
      method: 'GET',
      headers: { authorization: `Bearer ${endpoint.token}` },
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel()
    return response.status === 200
  } catch {
    return false
  }
}

/**
 * Poll the health endpoint until the bridge answers or the deadline passes.
 * @param endpoint - Discovery-derived endpoint.
 * @param timeoutMs - Total wait budget in milliseconds.
 * @returns Whether the bridge became healthy within the budget.
 */
export async function waitForBridgeHealth(endpoint: BridgeEndpoint, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await probeBridgeHealth(endpoint, Math.min(2_000, Math.max(deadline - Date.now(), 1)))) {
      return true
    }
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, 500))
  }
}

/**
 * Dispatch one run to the bridge and await its terminal outcome. The run is
 * accepted synchronously and collected by polling `GET /run/<id>`, so no HTTP
 * call stays open longer than a poll interval and a disconnected client never
 * loses the terminal state. Local cancellation (or the watchdog firing) posts
 * `/cancel` and stops polling.
 * @param endpoint - Discovery-derived endpoint.
 * @param request - Validated run request.
 * @param signal - Request cancellation signal from the subagent service.
 * @param watchdogMs - Client-side wall bound; the bridge also enforces its own.
 * @returns The bridge's terminal outcome.
 */
export async function runOnBridge(
  endpoint: BridgeEndpoint,
  request: BridgeRunRequest,
  signal: AbortSignal,
  watchdogMs: number,
): Promise<BridgeRunOutcome> {
  const accept = await bridgeJson('POST', endpoint, '/run', request, signal)
  if (accept.status === 401) {
    throw handshakeFailure(accept.status)
  }
  if (accept.status === 409) {
    throw Object.assign(new Error(
      `subagent-trae: the bridge is busy: ${errorMessage(accept.body)}`,
    ), { facts: { stage: 'capture', category: 'service', httpStatus: 409 } satisfies BridgeFailureFacts })
  }
  if (accept.status !== 200 || (accept.body as BridgeRunAccepted | undefined)?.accepted !== true) {
    throw captureFailure(accept.status, accept.body)
  }
  const deadline = Date.now() + watchdogMs
  try {
    for (;;) {
      signal.throwIfAborted()
      if (Date.now() >= deadline) {
        throw Object.assign(new Error(
          `subagent-trae: run ${request.id} did not settle within the client watchdog`,
        ), { facts: { stage: 'capture', category: 'product-error' } satisfies BridgeFailureFacts })
      }
      await new Promise(resolve => setTimeout(resolve, 1_000))
      signal.throwIfAborted()
      const poll = await bridgeJson('GET', endpoint, `/run/${request.id}`, undefined, signal)
      if (poll.status === 200) {
        const body = poll.body as { state?: unknown } | undefined
        if (body?.state === 'running') continue
        return validateOutcome(poll.body, request.id)
      }
      if (poll.status === 404) {
        throw Object.assign(new Error(
          `subagent-trae: run ${request.id} vanished from the bridge (the serving Trae window restarted?)`,
        ), { facts: { stage: 'capture', category: 'invalid-result' } satisfies BridgeFailureFacts })
      }
      if (poll.status === 401) {
        throw handshakeFailure(poll.status)
      }
      throw captureFailure(poll.status, poll.body)
    }
  } catch (error: unknown) {
    void cancelRun(endpoint, request.id)
    if (signal.aborted) {
      throw Object.assign(new Error('subagent-trae: run was cancelled locally'), {
        facts: { stage: 'capture', category: 'unknown' } satisfies BridgeFailureFacts,
      })
    }
    if (error instanceof Error && 'facts' in error) throw error
    throw Object.assign(new Error(
      `subagent-trae: could not reach the bridge at 127.0.0.1:${endpoint.port}: ${error instanceof Error ? error.message : String(error)}`,
    ), {
      facts: { stage: 'transport', category: 'transport' } satisfies BridgeFailureFacts,
      cause: error,
    })
  }
}

/** One classified JSON exchange with the bridge. */
async function bridgeJson(
  method: 'GET' | 'POST',
  endpoint: BridgeEndpoint,
  pathWithQuery: string,
  body: unknown,
  signal: AbortSignal,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`http://127.0.0.1:${endpoint.port}${pathWithQuery}`, {
    method,
    headers: {
      authorization: `Bearer ${endpoint.token}`,
      ...body === undefined ? {} : { 'content-type': 'application/json' },
    },
    ...body === undefined ? {} : { body: JSON.stringify(body) },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  })
  const json: unknown = await response.json().catch(() => undefined)
  return { status: response.status, body: json }
}

/** The bearer-token failure facts. */
function handshakeFailure(status: number): Error {
  return Object.assign(new Error('subagent-trae: the bridge rejected the bearer token'), {
    facts: { stage: 'handshake', category: 'access-policy', httpStatus: status } satisfies BridgeFailureFacts,
  })
}

/** A 4xx/5xx bridge response outside the happy path. */
function captureFailure(status: number, body: unknown): Error {
  const message = (body as { message?: unknown } | undefined)?.message
  return Object.assign(new Error(
    `subagent-trae: bridge run failed with HTTP ${status}${typeof message === 'string' ? `: ${message}` : ''}`,
  ), {
    facts: {
      stage: status === 502 ? 'inject' : 'capture',
      category: 'product-error',
      httpStatus: status,
    } satisfies BridgeFailureFacts,
  })
}

/** The message text of a bridge error body, when any. */
function errorMessage(body: unknown): string {
  const message = (body as { message?: unknown } | undefined)?.message
  return typeof message === 'string' ? message : 'HTTP body did not carry a message'
}

/**
 * Post `/cancel` for one run; failures are contained (the run may already
 * have settled, or the window may be gone).
 * @param endpoint - Discovery-derived endpoint.
 * @param id - Run identity to cancel.
 * @returns Whether the bridge acknowledged an in-flight cancellation.
 */
export async function cancelRun(endpoint: BridgeEndpoint, id: string): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/cancel`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(2_000),
    })
    await response.body?.cancel()
    return response.status === 200
  } catch {
    return false
  }
}

/**
 * Validate a 200 `/run` body against the protocol contract.
 * @param body - Parsed response body.
 * @param id - Run identity the response belongs to.
 * @returns The validated outcome.
 * @throws With `invalid-result` facts when the body violates the contract.
 */
function validateOutcome(body: unknown, id: string): BridgeRunOutcome {
  const outcome = body as BridgeRunOutcome | undefined
  if (outcome?.ok === true) {
    if (typeof outcome.answer !== 'string' || outcome.answer.length === 0) {
      throw invalidOutcome(id, 'completed run returned an empty answer')
    }
    return {
      ok: true,
      answer: outcome.answer,
      ...typeof outcome.sessionId === 'string' ? { sessionId: outcome.sessionId } : {},
    }
  }
  if (outcome?.ok === false && typeof outcome.reason === 'string'
    && (BRIDGE_RUN_FAILURE_REASONS as readonly string[]).includes(outcome.reason)) {
    return {
      ok: false,
      reason: outcome.reason,
      ...typeof outcome.message === 'string' ? { message: outcome.message } : {},
      ...typeof outcome.partial === 'string' ? { partial: outcome.partial } : {},
    }
  }
  throw invalidOutcome(id, 'response body does not match the bridge protocol')
}

/**
 * Build a protocol-violation failure with `invalid-result` facts.
 * @param id - Run identity.
 * @param detail - What violated the contract.
 * @returns The typed error.
 */
function invalidOutcome(id: string, detail: string): Error {
  return Object.assign(new Error(`subagent-trae: run ${id}: ${detail}`), {
    facts: { stage: 'capture', category: 'invalid-result' } satisfies BridgeFailureFacts,
  })
}
