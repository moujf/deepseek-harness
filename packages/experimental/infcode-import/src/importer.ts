/**
 * Import of every session of one infcode conversation database as stored DSH
 * Sessions, one conversation at a time.
 *
 * Every infcode session becomes one Session under the deterministic id
 * `infcode-<sha256>`, so re-running the import skips what it already wrote.
 * A session without a recorded working directory cannot be resumed and is
 * reported as failed instead of stored. `dryRun` converts and validates every
 * session without writing any log.
 */

import { createHash } from 'node:crypto'
import { brandNumber, brandString } from '@deepseek-ai/dsh-brand'
import { SESSION_FORMAT_VERSION, validateSessionLog } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader, SessionId, SessionLogOffset } from '@deepseek-ai/dsh-session'
import { SessionAlreadyExistsError } from '@deepseek-ai/dsh-session-persistence'
import type { SessionHandle } from '@deepseek-ai/dsh-session-persistence'
import { convertInfcodeSession, InfcodeConversationError, MAX_TITLE_BYTES } from './conversation.ts'
import { openInfcodeDatabase } from './db.ts'
import type { InfcodeDatabase } from './db.ts'
import type { InfcodeSessionRow } from './types.ts'

/** Prefix hashed with the infcode session id into the deterministic Session id. */
const SESSION_ID_PREFIX = 'infcode-import:'

/** Services one import uses. */
export interface InfcodeImportDependencies {
  /** Durable store receiving each imported Session; a `SessionPersistence` satisfies it. */
  readonly persistence: {
    create(header: SessionHeader, options?: { signal?: AbortSignal }): Promise<Pick<SessionHandle, 'append' | 'flush' | 'close'>>
  }
  /**
   * Optional Session-list projection cache refreshed after each stored log.
   * Without it the Sessions are still correct, but the list cannot show their
   * titles: the cache is the only source of cold-Session projections.
   */
  readonly projectionCache?: {
    coldSnapshot(header: SessionHeader, inheritedEventCount: SessionLogOffset, events: readonly SessionEvent[]): unknown
  } | undefined
  /** Diagnostic for each session that was not stored and each skipped event. */
  readonly warn: (message: string) => void
}

/** One import request. */
export interface InfcodeImportOptions {
  /** infcode database file to read, read-only. */
  readonly dbPath: string
  /** Convert and validate every session without writing any log. */
  readonly dryRun?: boolean | undefined
  /** Cancellation checked between sessions. */
  readonly signal?: AbortSignal | undefined
}

/** One session the import reached, imported, skipped, or could not store. */
export type InfcodeSessionOutcome =
  | { readonly kind: 'imported'; readonly sessionId: SessionId; readonly infcodeId: string; readonly title: string | null }
  | { readonly kind: 'skipped'; readonly sessionId: SessionId | null; readonly infcodeId: string; readonly title: string | null; readonly reason: 'already-imported' | 'empty' }
  | { readonly kind: 'failed'; readonly infcodeId: string; readonly title: string | null; readonly reason: string }

/** Summary of one completed import. */
export interface InfcodeImportSummary {
  /** Sessions the database lists. */
  readonly total: number
  /** Sessions stored (or, on a dry run, validated) by this run. */
  readonly imported: number
  /** Sessions skipped because this run already imported them earlier. */
  readonly skipped: number
  /** Sessions that could not be converted or stored. */
  readonly failed: number
  /** Per-session outcomes, newest first like the database listing. */
  readonly outcomes: readonly InfcodeSessionOutcome[]
}

/** The deterministic Session id of one infcode session; re-imports reuse it. */
export function infcodeSessionId(infcodeId: string): SessionId {
  const digest = createHash('sha256').update(`${SESSION_ID_PREFIX}${infcodeId}`).digest('hex')
  return brandString<SessionId>(`infcode-${digest}`)
}

/**
 * Import every session of one infcode database.
 * @param deps - persistence and diagnostics.
 * @param options - the database path and run mode.
 * @returns the per-session outcomes and counts.
 */
export async function importInfcodeDatabase(deps: InfcodeImportDependencies, options: InfcodeImportOptions): Promise<InfcodeImportSummary> {
  using database = openInfcodeDatabase(options.dbPath)
  const outcomes: InfcodeSessionOutcome[] = []
  let imported = 0
  let skipped = 0
  let failed = 0
  for (const session of database.sessions) {
    options.signal?.throwIfAborted()
    const outcome = await importSession(deps, options, session, database)
    outcomes.push(outcome)
    if (outcome.kind === 'imported') imported++
    else if (outcome.kind === 'skipped') skipped++
    else failed++
  }
  return { total: outcomes.length, imported, skipped, failed, outcomes }
}

async function importSession(
  deps: InfcodeImportDependencies,
  options: InfcodeImportOptions,
  session: InfcodeSessionRow,
  database: InfcodeDatabase,
): Promise<InfcodeSessionOutcome> {
  try {
    const messages = database.messagesOf(session.id)
    const parts = database.partsOf(session.id)
    // A session the extension created but never used carries no messages; there
    // is nothing to import and it is not an error.
    if (messages.length === 0) {
      deps.warn(`infcode-import: session ${session.id} (${session.title ?? 'untitled'}) skipped: no messages`)
      return { kind: 'skipped', sessionId: infcodeSessionId(session.id), infcodeId: session.id, title: session.title, reason: 'empty' }
    }
    const converted = convertInfcodeSession(session, messages, parts, { maxTitleBytes: MAX_TITLE_BYTES })
    if (converted.cwd === null || converted.cwd.length === 0) {
      const reason = 'no working directory recorded; a Session without one cannot be resumed'
      deps.warn(`infcode-import: session ${session.id} (${session.title ?? 'untitled'}) was not stored: ${reason}`)
      return { kind: 'failed', infcodeId: session.id, title: session.title, reason }
    }
    const id = infcodeSessionId(session.id)
    const header: SessionHeader = { version: SESSION_FORMAT_VERSION, id, createdAt: converted.createdAt, cwd: converted.cwd, isSeeded: false }
    // Run the seed validation of a live Session before storing the log.
    validateSessionLog(header, converted.events)
    if (options.dryRun === true) {
      return { kind: 'imported', sessionId: id, infcodeId: session.id, title: session.title }
    }
    try {
      await writeSession(deps, header, converted.events, options)
    } catch (error) {
      if (!(error instanceof SessionAlreadyExistsError)) throw error
      // The log is already stored; still refresh the listing cache so a re-run
      // backfills Sessions imported before the cache write existed.
      deps.projectionCache?.coldSnapshot(header, brandNumber<SessionLogOffset>(0), converted.events)
      deps.warn(`infcode-import: session ${session.id} (${session.title ?? 'untitled'}) skipped: already imported as ${id}`)
      return { kind: 'skipped', sessionId: id, infcodeId: session.id, title: session.title, reason: 'already-imported' }
    }
    return { kind: 'imported', sessionId: id, infcodeId: session.id, title: session.title }
  } catch (error) {
    if (error instanceof InfcodeConversationError) {
      const reason = error.message
      deps.warn(`infcode-import: session ${session.id} (${session.title ?? 'untitled'}) was not stored: ${reason}`)
      return { kind: 'failed', infcodeId: session.id, title: session.title, reason }
    }
    const reason = error instanceof Error ? error.message : String(error)
    deps.warn(`infcode-import: session ${session.id} (${session.title ?? 'untitled'}) failed: ${reason}`)
    return { kind: 'failed', infcodeId: session.id, title: session.title, reason }
  }
}

async function writeSession(
  deps: InfcodeImportDependencies,
  header: SessionHeader,
  events: readonly SessionEvent[],
  options: InfcodeImportOptions,
): Promise<void> {
  const handle = await deps.persistence.create(header, options.signal === undefined ? {} : { signal: options.signal })
  try {
    await handle.append(events, options.signal === undefined ? {} : { signal: options.signal })
    await handle.flush()
  } finally {
    await handle.close()
  }
  // The durable log lands first; the derived listing cache follows so it can
  // never lead the log. The cache is fail-soft, so a miss only costs a title.
  deps.projectionCache?.coldSnapshot(header, brandNumber<SessionLogOffset>(0), events)
}
