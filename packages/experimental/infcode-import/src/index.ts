/**
 * Import infcode (VSCode extension) conversation databases as stored DSH Sessions.
 * @module @deepseek-ai/dsh-infcode-import
 */

export { InfcodeConversationError, convertInfcodeSession, MAX_TITLE_BYTES } from './conversation.ts'
export type { ConvertInfcodeOptions, ConvertedInfcodeSession } from './conversation.ts'
export { InfcodeDatabaseError, openInfcodeDatabase } from './db.ts'
export type { InfcodeDatabase } from './db.ts'
export { importInfcodeDatabase, infcodeSessionId } from './importer.ts'
export type { InfcodeImportDependencies, InfcodeImportOptions, InfcodeImportSummary, InfcodeSessionOutcome } from './importer.ts'
export type { InfcodeMessageRow, InfcodePartRow, InfcodeSessionRow } from './types.ts'
