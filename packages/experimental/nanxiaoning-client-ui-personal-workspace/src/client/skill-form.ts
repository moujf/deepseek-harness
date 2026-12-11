/**
 * Pure helpers for the personal skill form: frontmatter split/serialize with
 * the same rules the Host service and the official provider apply.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

/** Skill name rule shared with the official skill registry. */
export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** One parsed SKILL.md for form prefill. */
export interface SkillDraft {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly body: string
}

/**
 * Split one SKILL.md into its frontmatter fields and body.
 * @param raw - the whole file text.
 * @returns the draft fields, or undefined when the frontmatter is absent.
 */
export function splitSkillFile(raw: string): SkillDraft | undefined {
  const firstLineEnd = raw.indexOf('\n')
  if (firstLineEnd < 0) return undefined
  if (raw.slice(0, firstLineEnd).replace(/\r$/, '') !== '---') return undefined
  const start = firstLineEnd + 1
  const closing = findClosing(raw, start)
  if (closing === undefined) return undefined
  const fields = parseSimpleFrontmatter(raw.slice(start, closing.start))
  if (fields === undefined) return undefined
  return {
    name: typeof fields.name === 'string' ? fields.name : '',
    description: typeof fields.description === 'string' ? fields.description : '',
    ...(typeof fields.whenToUse === 'string' && fields.whenToUse !== '' ? { whenToUse: fields.whenToUse } : {}),
    body: raw.slice(closing.bodyStart).trim(),
  }
}

/**
 * Render a draft plus edit metadata as one SKILL.md file.
 * @param draft - skill fields.
 * @param options - version and disabled flag from the Host record.
 * @returns the file text.
 */
export function renderSkillFile(
  draft: SkillDraft,
  options: { readonly version?: number; readonly disabled?: boolean; readonly metadata?: Readonly<Record<string, string>> } = {},
): string {
  const lines = [
    '---',
    `name: ${draft.name}`,
    `description: ${draft.description}`,
  ]
  if (draft.whenToUse !== undefined && draft.whenToUse !== '') lines.push(`whenToUse: ${draft.whenToUse}`)
  if (options.disabled === true) lines.push('disable-model-invocation: true')
  const metadataEntries = [
    ...Object.entries(options.metadata ?? {}),
    ...(options.version === undefined ? [] : [['version', String(options.version)]] as const),
  ]
  if (metadataEntries.length > 0) {
    lines.push('metadata:')
    for (const [key, value] of metadataEntries) lines.push(`  ${key}: ${value}`)
  }
  lines.push('---', '', draft.body.trim(), '')
  return lines.join('\n')
}

/** Find the closing `---` line, mirroring the official parser. */
function findClosing(raw: string, start: number): { start: number; bodyStart: number } | undefined {
  let lineStart = start
  while (lineStart <= raw.length) {
    const nextNewline = raw.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? raw.length : nextNewline
    const line = raw.slice(lineStart, lineEnd).replace(/\r$/, '')
    if (line === '---') {
      return { start: lineStart, bodyStart: nextNewline < 0 ? raw.length : nextNewline + 1 }
    }
    if (nextNewline < 0) return undefined
    lineStart = nextNewline + 1
  }
  return undefined
}

/**
 * Parse the flat subset of YAML the skill frontmatter uses: top-level
 * scalars and one nesting level under `metadata`. Values are taken verbatim
 * after trimming; quoted strings lose their quotes.
 * @param yamlText - the frontmatter block without the `---` fences.
 * @returns the scalar map, or undefined when a scalar line is malformed.
 */
function parseSimpleFrontmatter(yamlText: string): Record<string, string> | undefined {
  const result: Record<string, string> = {}
  let inMetadata = false
  for (const rawLine of yamlText.split('\n')) {
    const line = rawLine.replace(/\r$/, '')
    if (line.trim() === '') continue
    const indent = line.length - line.trimStart().length
    if (line.trim().startsWith('#')) continue
    if (indent === 0) {
      inMetadata = false
      const separator = line.indexOf(':')
      if (separator < 0) return undefined
      const key = line.slice(0, separator).trim()
      const value = unquote(line.slice(separator + 1).trim())
      if (value === '') {
        if (key === 'metadata') inMetadata = true
        continue
      }
      result[key] = value
    } else if (inMetadata) {
      const separator = line.trim().indexOf(':')
      if (separator < 0) continue
      const key = line.trim().slice(0, separator).trim()
      const value = unquote(line.trim().slice(separator + 1).trim())
      if (key === 'version' && /^\d+$/u.test(value)) continue
      result[`metadata.${key}`] = value
    }
  }
  return result
}

/** Strip matching quotes around a scalar value. */
function unquote(value: string): string {
  if (value.length >= 2
    && ((value.startsWith('\'') && value.endsWith('\'')) || (value.startsWith('"') && value.endsWith('"')))) {
    return value.slice(1, -1)
  }
  return value
}
