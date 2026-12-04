/**
 * File preview decision and loading.
 *
 * Only small text files are read through `workspaceFiles.read`; office
 * documents and PDFs are registered as metadata only, exactly as the P0
 * contract requires. The decision is a pure function over the file name and
 * size, so tests can pin it without a Host.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type {
  DirectoryEntryLike,
  FileStatLike,
  WorkspaceFilesFace,
} from './types.ts'

/** Largest file that is read for an inline preview (256 KiB). */
export const TEXT_PREVIEW_LIMIT_BYTES = 256 * 1024

/** Page length requested from `workspaceFiles.read`. */
export const TEXT_PREVIEW_LINES = 200

/** First line of a preview page; `workspaceFiles.read` offsets are 1-based. */
export const TEXT_PREVIEW_FIRST_LINE = 1

/** Why a file is shown as metadata only. */
export type MetadataReason = 'unsupported' | 'too-large' | 'not-text'

/** Preview state machine rendered by the page. */
export type FilePreviewState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading'; readonly path: string }
  | {
    readonly kind: 'text'
    readonly path: string
    readonly text: string
    readonly truncated: boolean
    readonly lines: number
    readonly stat: FileStatLike
    readonly size?: number
  }
  | {
    readonly kind: 'metadata'
    readonly path: string
    readonly reason: MetadataReason
    readonly stat: FileStatLike
    readonly size?: number
  }
  | { readonly kind: 'error'; readonly path: string; readonly code: string; readonly message: string }

/** Extensions whose content is safe to read as UTF-8 text. */
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  'txt', 'md', 'markdown', 'json', 'jsonc', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs',
  'css', 'scss', 'less', 'html', 'htm', 'xml', 'svg', 'csv', 'log', 'yml', 'yaml',
  'ini', 'toml', 'sh', 'bash', 'zsh', 'py', 'java', 'kt', 'go', 'rs', 'sql', 'gradle',
])

/** Extensions that are registered as metadata only in P0. */
const OFFICE_EXTENSIONS: ReadonlySet<string> = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
])

/**
 * Extract a lowercased extension without its leading dot.
 * @param path - file path using either separator.
 * @returns the extension, or an empty string when there is none.
 */
export function extensionOf(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * Classify how a path may be previewed.
 * @param path - file path.
 * @returns `office` for metadata-only documents, `text` for readable text,
 *   and `binary` for everything else.
 */
export function previewKindOf(path: string): 'office' | 'text' | 'binary' {
  const extension = extensionOf(path)
  if (OFFICE_EXTENSIONS.has(extension)) return 'office'
  return TEXT_EXTENSIONS.has(extension) ? 'text' : 'binary'
}

/**
 * Render a byte count for display.
 * @param size - byte size, if known.
 * @param unknown - text shown when the size is unknown.
 * @returns a short human-readable size.
 */
export function formatBytes(size: number | undefined, unknown: string): string {
  if (size === undefined) return unknown
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Build the optional size field for a preview state.
 * @param size - byte size, if known.
 * @returns an empty object or a one-field patch.
 */
function withSize(size: number | undefined): { readonly size?: number } {
  return size === undefined ? {} : { size }
}

/**
 * Load the preview for one file: stat first, then either read a small text
 * page or return a metadata-only decision. A Remote call never rejects in the
 * normal path; assembly failures still propagate to the caller.
 * @param files - `workspaceFiles` face.
 * @param sessionId - session whose workspace resolves the path.
 * @param entry - listed entry being previewed.
 * @param signal - cancels the read.
 * @returns the preview state.
 */
export async function loadFilePreview(
  files: WorkspaceFilesFace,
  sessionId: string,
  entry: DirectoryEntryLike,
  signal: AbortSignal,
): Promise<FilePreviewState> {
  const path = entry.name
  const statResult = await files.stat(sessionId, path, signal)
  if (!statResult.ok) {
    return { kind: 'error', path, code: statResult.error.code, message: statResult.error.message }
  }
  const stat = statResult.value
  const size = stat.bytes ?? entry.size
  const kind = previewKindOf(path)
  if (kind === 'office') {
    return {
      kind: 'metadata',
      path,
      reason: 'unsupported',
      stat,
      ...withSize(size),
    }
  }
  if (size !== undefined && size > TEXT_PREVIEW_LIMIT_BYTES) {
    return {
      kind: 'metadata',
      path,
      reason: 'too-large',
      stat,
      ...withSize(size),
    }
  }
  if (kind === 'binary') {
    return {
      kind: 'metadata',
      path,
      reason: 'not-text',
      stat,
      ...withSize(size),
    }
  }
  const readResult = await files.read(
    sessionId,
    path,
    { offset: TEXT_PREVIEW_FIRST_LINE, limit: TEXT_PREVIEW_LINES },
    signal,
  )
  if (!readResult.ok) {
    // The Host refuses undecodable bytes; that is a metadata-only outcome, not
    // an error the reader must act on.
    if (readResult.error.code === 'workspace-file/not-text') {
      return {
        kind: 'metadata',
        path,
        reason: 'not-text',
        stat,
        ...withSize(size),
      }
    }
    return { kind: 'error', path, code: readResult.error.code, message: readResult.error.message }
  }
  return {
    kind: 'text',
    path,
    text: readResult.value.text,
    truncated: !readResult.value.eof,
    lines: readResult.value.lines,
    stat,
    ...withSize(size),
  }
}
