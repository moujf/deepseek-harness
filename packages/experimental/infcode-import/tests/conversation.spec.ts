import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SESSION_FORMAT_VERSION, validateSessionLog } from '@deepseek-ai/dsh-session'
import type { SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import { convertInfcodeSession, InfcodeConversationError } from '../src/conversation.ts'
import type { InfcodeMessageRow, InfcodePartRow, InfcodeSessionRow } from '../src/types.ts'

const FIXTURE = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/sample-session.json', import.meta.url)), 'utf8')) as {
  session: InfcodeSessionRow
  messages: InfcodeMessageRow[]
  parts: InfcodePartRow[]
}

const OPTIONS = { maxTitleBytes: 80 }

/** Convert the captured session and validate it through the live seed checks. */
function convertFixture() {
  const converted = convertInfcodeSession(FIXTURE.session, FIXTURE.messages, FIXTURE.parts, OPTIONS)
  const header: SessionHeader = {
    version: SESSION_FORMAT_VERSION, id: 'imported', createdAt: converted.createdAt,
    cwd: converted.cwd ?? '/tmp/imported', isSeeded: false,
  }
  expect(() => validateSessionLog(header, converted.events)).not.toThrow()
  return converted
}

const types = (events: readonly { type: string }[]): string[] => events.map(event => event.type)

describe('convertInfcodeSession', () => {
  it('converts the captured session with contiguous seqs and non-decreasing times', () => {
    const { events } = convertFixture()
    expect(events.map((event, index) => event.seq === index)).not.toContain(false)
    for (let index = 1; index < events.length; index++) {
      expect(events[index]!.time).toBeGreaterThanOrEqual(events[index - 1]!.time)
    }
  })

  it('opens with turn/start, an empty system head, and the user message', () => {
    const { events, title, cwd } = convertFixture()
    expect(types(events.slice(0, 4))).toEqual(['turn/start', 'step/start', 'system/message', 'user/message'])
    expect(events[0]!.data).toEqual({ turn: 1 })
    expect(title).toBe(FIXTURE.session.title)
    expect(cwd).toBe(FIXTURE.session.directory)
  })

  it('keeps the real user text and drops synthetic parts', () => {
    const user = convertFixture().events.find(event => event.type === 'user/message')
    expect(user?.data.role).toBe('user')
    const blocks = (user?.data.content ?? []) as Array<{ type: string; text?: string }>
    expect(blocks).toHaveLength(1)
    expect(blocks[0]!.type).toBe('text')
    expect(blocks[0]!.text).toContain('版本管理')
    expect(blocks.map(block => block.text)).not.toContain(expect.stringContaining('<environment_details>'))
  })

  it('gives every assistant message one step with reasoning, text, and tool calls', () => {
    const { events } = convertFixture()
    const assistantMessages = FIXTURE.messages.filter(message => message.data.role === 'assistant')
    expect(events.filter(event => event.type === 'assistant/message')).toHaveLength(assistantMessages.length)
    expect(events.filter(event => event.type === 'step/start')).toHaveLength(assistantMessages.length)
    const first = events.find(event => event.type === 'assistant/message')!
    expect(first.data.message.source).toEqual({ kind: 'model', provider: 'acode', model: 'glm-5.3' })
    const blockTypes = (first.data.message.content as Array<{ type: string }>).map(block => block.type)
    expect(blockTypes).toContain('reasoning')
  })

  it('pairs each tool call with a tool result and marks errors', () => {
    const { events } = convertFixture()
    const calls = events.filter(event => event.type === 'tool/call')
    const results = events.filter(event => event.type === 'tool/result')
    expect(calls.length).toBeGreaterThan(0)
    expect(results).toHaveLength(calls.length)
    const failed = results.find(event => event.data.message.isError === true)
    expect(failed?.data.message.source).toMatchObject({ kind: 'tool' })
  })

  it('closes the final turn as completed and records patches as text', () => {
    const { events } = convertFixture()
    const ends = events.filter(event => event.type === 'turn/end')
    expect(ends).toHaveLength(1)
    expect(ends[0]!.data.reason).toEqual({ kind: 'completed' })
    const textBlocks = events
      .filter(event => event.type === 'assistant/message')
      .flatMap(event => (event.data.message.content as Array<{ type: string; text?: string }>))
      .filter(block => block.type === 'text' && block.text !== undefined)
    expect(textBlocks.some(block => block.text!.startsWith('[patch]'))).toBe(true)
  })
})

/** Minimal row builders for hand-written cases. */
function session(directory: string | null = 'C:\\work'): InfcodeSessionRow {
  return { id: 'ses_1', project_id: 'global', title: 't', directory, time_created: 100, time_updated: 100 }
}

function userRow(id: string, turn: string, text: string, synthetic = false, time = 100): InfcodeMessageRow {
  return { id, turn_id: turn, time_created: time, data: { role: 'user', time: { created: time }, turn: {} } }
}

function assistantRow(id: string, turn: string, finish: string | null, time = 200): InfcodeMessageRow {
  return { id, turn_id: turn, time_created: time, data: { role: 'assistant', parentID: turn, finish, time: { created: time, completed: time + 1 } } }
}

function part(messageId: string, data: Record<string, unknown> & { type: string }, time = 150): InfcodePartRow {
  return { id: `prt_${messageId}_${data.type}`, message_id: messageId, time_created: time, data }
}

describe('hand-written conversions', () => {
  it('marks a dangling tool-calls turn as interrupted', () => {
    const messages = [userRow('msg_u', 'msg_u', 'go'), assistantRow('msg_a', 'msg_u', 'tool-calls')]
    const parts = [
      part('msg_u', { type: 'text', text: 'go' }),
      part('msg_a', { type: 'reasoning', text: 'thinking' }),
      part('msg_a', { type: 'tool', tool: 'bash', callID: 'call_1', state: { status: 'completed', input: { command: 'ls' }, output: 'ok' } }),
    ]
    const { events } = convertInfcodeSession(session(), messages, parts, OPTIONS)
    const end = events.find(event => event.type === 'turn/end')
    expect(end?.data.reason).toEqual({ kind: 'interrupted' })
  })

  it('ends a turn without any assistant reply with an error reason', () => {
    const messages = [userRow('msg_u', 'msg_u', 'go')]
    const parts = [part('msg_u', { type: 'text', text: 'go' })]
    const { events } = convertInfcodeSession(session(), messages, parts, OPTIONS)
    const end = events.find(event => event.type === 'turn/end')
    expect(end?.data.reason).toEqual({
      kind: 'error',
      error: { code: 'INFCODE_IMPORT_NO_REPLY', message: 'The infcode database contains no reply to this message.' },
    })
  })

  it('reuses infcode message and call ids', () => {
    const messages = [userRow('msg_u', 'msg_u', 'go'), assistantRow('msg_a', 'msg_u', 'tool-calls')]
    const parts = [
      part('msg_u', { type: 'text', text: 'go' }),
      part('msg_a', { type: 'text', text: 'answer' }),
      part('msg_a', { type: 'tool', tool: 'read', callID: 'call_9', state: { status: 'error', input: { filePath: 'x' }, error: 'File not found: x' } }),
    ]
    const { events } = convertInfcodeSession(session(), messages, parts, OPTIONS)
    const user = events.find(event => event.type === 'user/message')
    expect(user?.data.id).toBe('msg_u')
    const call = events.find(event => event.type === 'tool/call')
    expect(call?.data.callId).toBe('call_9')
    const result = events.find(event => event.type === 'tool/result')
    expect(result?.data.message.id).toBe('msg_a__call_9')
    expect(result?.data.message.isError).toBe(true)
  })

  it('numbers multiple assistant messages as consecutive steps of one turn', () => {
    const messages = [userRow('msg_u', 'msg_u', 'go'), assistantRow('msg_a1', 'msg_u', 'tool-calls', 200), assistantRow('msg_a2', 'msg_u', 'stop', 300)]
    const parts = [
      part('msg_u', { type: 'text', text: 'go' }),
      part('msg_a1', { type: 'tool', tool: 'bash', callID: 'call_1', state: { status: 'completed', input: { command: 'ls' }, output: 'ok' } }),
      part('msg_a2', { type: 'text', text: 'done' }, 350),
    ]
    const { events } = convertInfcodeSession(session(), messages, parts, OPTIONS)
    const steps = events.filter(event => event.type === 'step/start')
    expect(steps.map(step => step.data.step)).toEqual([1, 2])
    const end = events.find(event => event.type === 'turn/end')
    expect(end?.data.reason).toEqual({ kind: 'completed' })
  })

  it('rejects a session without user messages', () => {
    expect(() => convertInfcodeSession(session(), [], [], OPTIONS)).toThrow(InfcodeConversationError)
  })
})
