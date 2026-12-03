/**
 * Wire protocol between the Trae subagent provider and the bridge extension
 * loaded inside Trae (`bridge/extension/main.js`). The bridge ships a plain
 * JavaScript copy of this contract; `BRIDGE_PROTOCOL_VERSION` guards drift —
 * a mismatch fails the handshake loudly instead of misreading a response.
 *
 * @module @deepseek-ai/dsh-subagent-trae/protocol
 */

/** Wire protocol version; bump on any request/response shape change. */
export const BRIDGE_PROTOCOL_VERSION = 2

/** Shape of `~/.<dataFolder>/dsh-bridge/bridge.json` published by the bridge. */
export interface BridgeDiscovery {
  readonly protocolVersion: number
  /** Loopback port the serving Trae window bound. */
  readonly port: number
  /** Bearer token required on every bridge request. */
  readonly token: string
  readonly pid?: number | undefined
  readonly startedAtMs?: number | undefined
}

/** One dispatched run accepted by `POST /run`. */
export interface BridgeRunRequest {
  /** Run identity; also names the handoff file and the poll endpoint. */
  readonly id: string
  /** Full delegated prompt: task text plus the file-handoff instructions. */
  readonly prompt: string
  /** Wall-clock bound the bridge also enforces on its chat watch. */
  readonly timeoutMs: number
  /** Absolute file the delegated agent writes its final answer into. */
  readonly handoffFile: string
  /** Exact marker line that terminates a complete handoff file. */
  readonly doneMarker: string
}

/** Accepted body of `POST /run`; the outcome is collected by polling. */
export interface BridgeRunAccepted {
  readonly ok: true
  readonly accepted: true
}

/** Body of `GET /run/<id>` while the run is still executing. */
export interface BridgeRunPending {
  readonly ok: true
  readonly state: 'running'
}

/** Body of `GET /run/<id>` once the run reached a terminal outcome. */
export interface BridgeRunSettled {
  readonly ok: true
  readonly state: 'done'
  readonly outcome: BridgeRunOutcome
}

/** Reasons a bridge rejects or fails a dispatched run. */
export type BridgeRunFailureReason =
  /** The handoff file did not reach the done marker within `timeoutMs`. */
  | 'timeout'
  /** `POST /cancel` arrived while the run was in flight. */
  | 'cancelled'
  /** No chat command accepted the prompt. */
  | 'inject'
  /** Another run is still active (bridge runs one at a time). */
  | 'busy'
  /** Request fields were missing or malformed. */
  | 'invalid'
  /** Bearer token mismatch. */
  | 'unauthorized'
  /** Unknown path or method. */
  | 'not-found'
  /** Unexpected bridge-side error. */
  | 'error'

/** Runtime vocabulary of {@link BridgeRunFailureReason} for wire validation. */
export const BRIDGE_RUN_FAILURE_REASONS = [
  'timeout',
  'cancelled',
  'inject',
  'busy',
  'invalid',
  'unauthorized',
  'not-found',
  'error',
] as const satisfies readonly BridgeRunFailureReason[]

/** Terminal outcome of a dispatched run. */
export type BridgeRunOutcome =
  | {
    readonly ok: true
    /** Final answer text with the done marker line removed. */
    readonly answer: string
    /** Trae chat session that received the prompt, when the chat exposes one. */
    readonly sessionId?: string | undefined
  }
  | {
    readonly ok: false
    readonly reason: BridgeRunFailureReason
    readonly message?: string | undefined
    /** Whatever the handoff file held at timeout, when any. */
    readonly partial?: string | undefined
  }

/** Prefix of the exact marker line that terminates a complete handoff file. */
const DONE_MARKER_PREFIX = '<!-- dsh-trae:done:'

/**
 * The exact marker line a complete handoff file ends with.
 * @param id - Run identity the marker is bound to.
 * @returns The marker line.
 */
export function doneMarkerFor(id: string): string {
  return `${DONE_MARKER_PREFIX}${id} -->`
}

/**
 * Compose the full prompt sent to Trae's chat: the delegated task text plus
 * the machine instructions that make the result collectable. The returned
 * text is what the provider logs as the start prompt, so the dispatched
 * string and the logged string never diverge.
 * @param taskTexts - Exact non-empty text blocks of the delegated task.
 * @param handoffFile - Absolute file the delegated agent writes.
 * @param doneMarker - Marker line from {@link doneMarkerFor}.
 * @returns The full prompt text.
 */
export function composeDelegatedPrompt(
  taskTexts: readonly string[],
  handoffFile: string,
  doneMarker: string,
): string {
  return [
    taskTexts.join('\n\n'),
    '---',
    'Delivery instructions (from the dispatching agent harness, not part of the task):',
    'When the task above is COMPLETE, write your final answer as Markdown to exactly this file:',
    handoffFile,
    `The file's last line must be exactly: ${doneMarker}`,
    'Create the parent directory if it does not exist. If you cannot complete the task, still write the file, state what blocked you, and end it with the same marker line.',
  ].join('\n')
}
