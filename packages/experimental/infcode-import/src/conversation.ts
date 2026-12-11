/**
 * Conversion of one infcode session (its messages and parts) into the seed log
 * of one DSH Session.
 *
 * Messages group by `turn_id`; every group opens with its user message (the
 * infcode database always orders it first, and its `turn_id` is that message's
 * own id). Each remaining assistant message becomes one step. Reasoning, text,
 * and tool parts replay as content blocks and `tool/call` + `tool/result`
 * pairs; patch and question parts become prefixed text so the model history
 * stays complete. Synthetic user parts are injected editor context, not human
 * input, and stay out. The last assistant message's `finish` names the turn
 * end: `stop` completes it, anything else leaves it interrupted.
 */

import { brandNumber, brandString } from '@deepseek-ai/dsh-brand'
import type {
  AssistantMessage, ContentBlock, LlmFailure, MessageId, SystemMessage, ToolCallBlock, ToolCallId, ToolResultMessage, UserMessage,
} from '@deepseek-ai/dsh-llm'
import type { SessionEvent, SessionSeq } from '@deepseek-ai/dsh-session'
import { normalizeSessionTitle } from '@deepseek-ai/dsh-session-title'
import type { InfcodeMessageRow, InfcodePartRow, InfcodeSessionRow } from './types.ts'

/** Default largest UTF-8 size of an imported title. */
export const MAX_TITLE_BYTES = 80

/** A session that cannot be imported; the message names the defect. */
export class InfcodeConversationError extends Error {
  override readonly name = 'InfcodeConversationError'
}

/** Inputs that make the conversion deterministic and pure. */
export interface ConvertInfcodeOptions {
  /** Largest UTF-8 size of the imported title; longer titles are truncated. */
  readonly maxTitleBytes: number
}

/** One converted infcode session. */
export interface ConvertedInfcodeSession {
  /** Normalized session title, or null when it is absent or normalizes to empty. */
  readonly title: string | null
  /** Epoch milliseconds of the first event, used as the Session creation time. */
  readonly createdAt: number
  /** Session working directory from the infcode `directory` column; null when unrecorded. */
  readonly cwd: string | null
  /** Seed events contiguous from seq 0. */
  readonly events: readonly SessionEvent[]
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type EventInput = DistributiveOmit<SessionEvent, 'seq' | 'time'>

/** One tool part split into its call and result halves. */
interface PendingCall {
  readonly block: ToolCallBlock
  readonly text: string
  readonly isError: boolean
  readonly time: number
}

/**
 * Convert one infcode session into the seed log of a DSH Session.
 * @param session - the `session` row.
 * @param messages - its `message` rows; any order, the conversion sorts them.
 * @param parts - its `part` rows; any order, the conversion sorts them.
 * @param options - title limit.
 * @returns the title, creation time, working directory, and seed events.
 * @throws {InfcodeConversationError} when the session has no turn with a user message.
 */
export function convertInfcodeSession(
  session: InfcodeSessionRow,
  messages: readonly InfcodeMessageRow[],
  parts: readonly InfcodePartRow[],
  options: ConvertInfcodeOptions,
): ConvertedInfcodeSession {
  const partsOf = groupParts(parts)
  const orderedMessages = [...messages].sort(byTimeThenId)
  const groups = new Map<string, InfcodeMessageRow[]>()
  for (const message of orderedMessages) {
    const group = groups.get(message.turn_id) ?? []
    group.push(message)
    groups.set(message.turn_id, group)
  }
  const log = new LogBuilder()
  const normalized = session.title === null ? '' : normalizeSessionTitle(session.title, options.maxTitleBytes)
  const title = normalized.length === 0 ? null : normalized
  let turn = 0
  for (const group of groups.values()) {
    const user = group.find(message => message.data.role === 'user')
    if (user === undefined) continue
    const replies = group.filter(message => message.data.role === 'assistant')
    turn++
    log.turn(turn, title, user, replies, partsOf)
  }
  if (turn === 0) throw new InfcodeConversationError(`session ${session.id} has no turn with a user message`)
  return { title, createdAt: log.events[0]!.time, cwd: session.directory, events: log.events }
}

/** Accumulates seed events with contiguous seqs and non-decreasing times. */
class LogBuilder {
  readonly events: SessionEvent[] = []
  private time = 0

  add(event: EventInput): SessionSeq {
    const seq = brandNumber<SessionSeq>(this.events.length)
    this.events.push({ ...event, seq, time: this.time })
    return seq
  }

  private at(time: number): void {
    this.time = Math.max(this.time, time)
  }

  turn(turn: number, title: string | null, user: InfcodeMessageRow, replies: readonly InfcodeMessageRow[], partsOf: ReadonlyMap<string, InfcodePartRow[]>): void {
    this.at(user.time_created)
    this.add({ type: 'turn/start', data: { turn } })
    let step = 1
    this.add({ type: 'step/start', data: { turn, step } })
    if (turn === 1) {
      // An empty system head holds surface node 0, so a resumed Agent replaces it
      // with the real prompt instead of appending a system message after the
      // imported history, which the stored format rejects.
      const head: SystemMessage = { id: brandString<MessageId>(`${user.id}__system`), role: 'system', content: [], source: { kind: 'system-prompt' } }
      this.add({ type: 'system/message', data: { turn, step, message: head }, surfaceOp: 'append' })
    }
    this.at(user.time_created)
    this.add({ type: 'user/message', data: this.userMessage(user, partsOf), surfaceOp: 'append' })
    if (title !== null && turn === 1) {
      this.add({ type: 'session/title', data: { title, messageSeqs: [], source: { kind: 'user' } } })
    }
    if (replies.length === 0) {
      this.closeTurn(turn, step, {
        kind: 'error',
        error: { code: 'INFCODE_IMPORT_NO_REPLY', message: 'The infcode database contains no reply to this message.' },
      })
      return
    }
    for (const [position, reply] of replies.entries()) {
      if (position > 0) {
        this.add({ type: 'step/end', data: { turn, step } })
        step++
        this.add({ type: 'step/start', data: { turn, step } })
      }
      this.at(reply.time_created)
      const { content, calls } = this.replyContent(reply, partsOf)
      const source = {
        kind: 'model' as const,
        provider: reply.data.providerID ?? 'infcode',
        model: reply.data.modelID ?? 'infcode',
      }
      const message: AssistantMessage = {
        id: brandString<MessageId>(reply.id), role: 'assistant',
        content: [...content, ...calls.map(call => call.block)], source,
      }
      this.add({ type: 'assistant/message', data: { turn, step, message, stream: [] }, surfaceOp: 'append' })
      for (const call of calls) {
        this.at(call.time)
        const callSeq = this.add({
          type: 'tool/call', data: { turn, step, callId: call.block.id, name: call.block.name, arguments: call.block.arguments },
        })
        const result: ToolResultMessage = {
          id: brandString<MessageId>(`${reply.id}__${call.block.id}`), role: 'tool',
          content: [{ type: 'text', text: call.text }], isError: call.isError,
          source: { kind: 'tool', callId: call.block.id }, toolCallId: call.block.id,
        }
        this.add({
          type: 'tool/result', data: { turn, step, message: result }, surfaceOp: 'append', sourceEventSeqs: [callSeq],
        })
      }
    }
    const last = replies[replies.length - 1]!
    const reason = last.data.finish === 'stop'
      ? { kind: 'completed' as const }
      : { kind: 'interrupted' as const }
    this.closeTurn(turn, step, reason)
  }

  private closeTurn(turn: number, step: number, reason: { kind: 'completed' } | { kind: 'interrupted' } | { kind: 'error'; error: LlmFailure }): void {
    this.add({ type: 'step/end', data: { turn, step } })
    this.add({ type: 'turn/end', data: { turn, reason } })
  }

  private userMessage(user: InfcodeMessageRow, partsOf: ReadonlyMap<string, InfcodePartRow[]>): UserMessage {
    const lines: string[] = []
    for (const part of partsOf.get(user.id) ?? []) {
      if (part.data.type !== 'text' || part.data.synthetic === true) continue
      if (typeof part.data.text === 'string' && part.data.text.length > 0) lines.push(part.data.text)
    }
    const text = lines.join('\n')
    // A user message without any content keeps one empty text block: the row
    // renders, and the request assembly drops it like any empty user message.
    return {
      id: brandString<MessageId>(user.id), role: 'user',
      content: [{ type: 'text', text }], source: { kind: 'user' },
    }
  }

  private replyContent(reply: InfcodeMessageRow, partsOf: ReadonlyMap<string, InfcodePartRow[]>): { content: ContentBlock[]; calls: PendingCall[] } {
    const content: ContentBlock[] = []
    const calls: PendingCall[] = []
    for (const part of partsOf.get(reply.id) ?? []) {
      const data = part.data
      switch (data.type) {
        case 'reasoning':
          if (typeof data.text === 'string' && data.text.length > 0) content.push({ type: 'reasoning', text: data.text })
          break
        case 'text':
          if (typeof data.text === 'string' && data.text.length > 0) content.push({ type: 'text', text: data.text })
          break
        case 'tool': {
          const call = toolCall(data, part.time_created)
          if (call !== undefined) calls.push(call)
          break
        }
        case 'patch':
          content.push({ type: 'text', text: `[patch] ${patchSummary(data)}` })
          break
        case 'question':
          content.push({ type: 'text', text: `[question] ${questionSummary(data)}` })
          break
        // Structural markers and duplicates carry no model-visible content;
        // file parts are attachments whose bytes the database does not keep.
        case 'step-start':
        case 'step-finish':
        case 'question-summary':
        case 'file':
          break
        default:
          break
      }
    }
    return { content, calls }
  }
}

/** Split one tool part into its call and result halves; unknown shapes replays as nothing. */
function toolCall(data: InfcodePartRow['data'], time: number): PendingCall | undefined {
  if (typeof data.tool !== 'string' || data.tool.length === 0 || typeof data.callID !== 'string' || data.callID.length === 0) return undefined
  const state = data.state
  const block: ToolCallBlock = {
    type: 'tool-call', id: brandString<ToolCallId>(data.callID), name: data.tool,
    arguments: JSON.stringify(state?.input ?? {}),
  }
  const isError = state?.status === 'error'
  const text = isError
    ? (typeof state?.error === 'string' && state.error.length > 0 ? state.error : 'Error: the infcode database records this tool call as failed.')
    : (typeof state?.output === 'string' ? state.output : '')
  return { block, text, isError, time }
}

/** The file list of a patch part, or its id when no list is present. */
function patchSummary(data: InfcodePartRow['data']): string {
  const files = Array.isArray(data.files) ? data.files.filter((file): file is string => typeof file === 'string') : []
  if (files.length === 0) return 'changed files unrecorded'
  const shown = files.length > 8 ? [...files.slice(0, 8), `… +${files.length - 8} more`] : files
  return shown.join(', ')
}

/** The header and question text of a question part. */
function questionSummary(data: InfcodePartRow['data']): string {
  const questions = Array.isArray(data.questions) ? data.questions : []
  const lines = questions.flatMap((question): string[] => {
    if (typeof question !== 'object' || question === null) return []
    const record = question as Record<string, unknown>
    const header = typeof record.header === 'string' ? record.header : ''
    const text = typeof record.question === 'string' ? record.question : ''
    return text.length > 0 ? [header.length > 0 ? `${header}: ${text}` : text] : []
  })
  return lines.length === 0 ? 'approval requested' : lines.join(' | ')
}

function groupParts(parts: readonly InfcodePartRow[]): Map<string, InfcodePartRow[]> {
  const groups = new Map<string, InfcodePartRow[]>()
  for (const part of [...parts].sort(byTimeThenId)) {
    const group = groups.get(part.message_id) ?? []
    group.push(part)
    groups.set(part.message_id, group)
  }
  return groups
}

function byTimeThenId(a: { time_created: number; id: string }, b: { time_created: number; id: string }): number {
  return a.time_created - b.time_created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
