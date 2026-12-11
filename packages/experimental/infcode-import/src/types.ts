/**
 * Wire types of the infcode SQLite conversation database
 * (`~/.infcode/infcode-vscode.db`, Drizzle schema).
 *
 * Rows are decoded by `db.ts`; only fields the conversion reads are typed.
 * Everything else stays as the loose record the JSON column carried.
 */

/** One `session` row: a conversation container. */
export interface InfcodeSessionRow {
  readonly id: string
  readonly project_id: string
  readonly title: string | null
  readonly directory: string | null
  readonly time_created: number
  readonly time_updated: number
}

/** One `message` row: a user or assistant message envelope without its parts. */
export interface InfcodeMessageRow {
  readonly id: string
  readonly turn_id: string
  readonly time_created: number
  readonly data: {
    readonly role: string
    readonly finish?: string | null
    readonly parentID?: string | null
    readonly time?: { readonly created?: number; readonly completed?: number }
    /** Provider id recorded on an assistant message (the extension writes it at the top level). */
    readonly providerID?: string | null
    /** Model id recorded on an assistant message. */
    readonly modelID?: string | null
  } & Record<string, unknown>
}

/** One `part` row: one typed content fragment of its message. */
export interface InfcodePartRow {
  readonly id: string
  readonly message_id: string
  readonly time_created: number
  readonly data: {
    readonly type: string
    readonly text?: string
    readonly synthetic?: boolean
    readonly tool?: string
    readonly callID?: string
    readonly state?: {
      readonly status?: string
      readonly input?: unknown
      readonly output?: string
      readonly error?: string
    }
  } & Record<string, unknown>
}
