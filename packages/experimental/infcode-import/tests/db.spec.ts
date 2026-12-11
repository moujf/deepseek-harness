import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import { openInfcodeDatabase, InfcodeDatabaseError } from '../src/db.ts'

const nodeRequire = createRequire(import.meta.url)
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (path: string) => { exec(sql: string): void; prepare(sql: string): { run(...params: unknown[]): void } } }

const leftovers: string[] = []
afterEach(() => { for (const dir of leftovers.splice(0)) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best effort cleanup */ } } })

/** Build a minimal infcode database with the three tables the reader queries. */
function makeDatabase(): string {
  const dir = mkdtempSync(join(tmpdir(), 'infcode-'))
  leftovers.push(dir)
  const path = join(dir, 'infcode-vscode.db')
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE session (id TEXT, project_id TEXT, title TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE message (id TEXT, session_id TEXT, turn_id TEXT, time_created INTEGER, data TEXT);
    CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
  `)
  const session = db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)')
  session.run('ses_1', 'global', 'First', 'C:\\work', 100, 300)
  session.run('ses_2', 'global', 'Second', null, 50, 200)
  const message = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)')
  message.run('msg_1', 'ses_1', 'msg_1', 110, JSON.stringify({ role: 'user', finish: null }))
  message.run('msg_2', 'ses_1', 'msg_1', 120, JSON.stringify({ role: 'assistant', finish: 'stop', model: { providerID: 'acode', modelID: 'deepseek-v4.1-flash' } }))
  const part = db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)')
  part.run('prt_1', 'msg_1', 'ses_1', 111, JSON.stringify({ type: 'text', text: 'go', synthetic: true }))
  part.run('prt_2', 'msg_1', 'ses_1', 112, JSON.stringify({ type: 'text', text: 'hello' }))
  part.run('prt_3', 'msg_2', 'ses_1', 121, JSON.stringify({ type: 'tool', tool: 'bash', callID: 'call_1', state: { status: 'completed', input: { command: 'ls' }, output: 'ok' } }))
  return path
}

describe('openInfcodeDatabase', () => {
  it('lists sessions newest first and streams rows in order', () => {
    using database = openInfcodeDatabase(makeDatabase())
    expect(database.sessions.map(session => session.id)).toEqual(['ses_1', 'ses_2'])
    expect(database.sessions[0]).toMatchObject({ title: 'First', directory: 'C:\\work', time_created: 100, time_updated: 300 })
    expect(database.sessions[1]!.directory).toBeNull()
    const messages = database.messagesOf('ses_1')
    expect(messages).toHaveLength(2)
    expect(messages[0]!.data.role).toBe('user')
    expect(messages[1]!.data.finish).toBe('stop')
    const parts = database.partsOf('ses_1')
    expect(parts.map(part => part.data.type)).toEqual(['text', 'text', 'tool'])
    expect(parts[2]!.data.callID).toBe('call_1')
    expect(database.messagesOf('ses_2')).toHaveLength(0)
  })

  it('rejects a missing file with a structured error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'infcode-'))
    leftovers.push(dir)
    expect(() => openInfcodeDatabase(join(dir, 'missing.db'))).toThrow(InfcodeDatabaseError)
  })

  it('rejects a database without the session table', () => {
    const dir = mkdtempSync(join(tmpdir(), 'infcode-'))
    leftovers.push(dir)
    const path = join(dir, 'empty.db')
    writeFileSync(path, new Uint8Array())
    expect(() => openInfcodeDatabase(path)).toThrow(/no readable session table/)
  })
})
