/**
 * Nan Xiaoning P0 personal skill management Host plugin (F3).
 *
 * Implements the `personalSkills` Typert Remote service: create, edit,
 * enable/disable, and remove SKILL.md text files under the user-dsh skill
 * root (`~/.dsh/skills` or `$DSH_HOME/skills`). Writes go through `ctx.fs`
 * (atomic, auto-mkdir); the official `skill-filesystem` provider rescans its
 * roots on every `list()`, so a write is visible to the model without a
 * restart. Skills outside the personal root stay read-only.
 *
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §5.3.
 *
 * @module @nanxiaoning/dsh-personal-skills
 */

import { rm } from 'node:fs/promises'
import { join, resolve as resolvePath } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import z from '@deepseek-ai/schemastery'
import type { FileSystem } from '@deepseek-ai/dsh-fs'
import type { AuthPrincipal, Permission, SessionToken, UserId } from '@nanxiaoning/dsh-portal-contract/types'
import { stringify as stringifyYaml, parse as parseYaml } from 'yaml'
import './schema.ts'
import type { PersonalSkillMetadata, PersonalSkillRecord, SavePersonalSkillInput } from './types.ts'

export type { PersonalSkillMetadata, PersonalSkillRecord, SavePersonalSkillInput } from './types.ts'

/**
 * Minimal authorization surface this package consumes. The real
 * `enterpriseAuth` service (A3) is structurally compatible; tests substitute
 * their own implementation through the same injection point.
 */
export interface PersonalSkillsAuth {
  /** Resolve the caller or throw the auth error carrying the required permission. */
  assert(token: SessionToken, permission: Permission): AuthPrincipal
}

/** Plugin configuration. `personal.use` gates every method. */
export const Config = z.object({
  /** Skill root managed by this service; defaults to the user-dsh root. */
  skillRoot: z.string().default(''),
}) as unknown as z<ConfigShape>

/** Declared shape of {@link Config}. */
export interface ConfigShape {
  /** Explicit skill root override; empty resolves the default user-dsh root. */
  readonly skillRoot: string
}

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/**
 * The personal skill management Host service. Remote namespace
 * `personalSkills`. Every method re-asserts `personal.use` per call.
 */
export default class PersonalSkills extends TypertRemoteService {
  static inject = ['fs', 'enterpriseAuth']
  static Config = Config

  /** @param ctx - Host context carrying the filesystem and auth services. */
  constructor(
    ctx: Context,
    config: ConfigShape,
  ) {
    super(ctx, 'personalSkills')
    this.root = config.skillRoot === '' ? join(resolveDshHome(), 'skills') : resolvePath(config.skillRoot)
  }

  /** Absolute personal skill root this service manages. */
  private readonly root: string

  private auth(): PersonalSkillsAuth {
    const auth = this.ctx.get('enterpriseAuth') as PersonalSkillsAuth | undefined
    if (auth === undefined) {
      throw new RemoteError('gateway/internal', 'the enterprise auth service is not available', {})
    }
    return auth
  }

  private fs(): FileSystem {
    return (this.ctx as unknown as { fs: FileSystem }).fs
  }

  /**
   * List the skills under the personal root with their edit metadata.
   * @param token - caller session token; requires `personal.use`.
   * @returns the editable skills, ordered by name.
   */
  @Remote
  async list(token: SessionToken): Promise<readonly PersonalSkillRecord[]> {
    this.auth().assert(token, 'personal.use')
    const entries = await this.readRootEntries()
    const records: PersonalSkillRecord[] = []
    for (const name of entries) {
      const record = await this.readRecord(name)
      if (record !== undefined) records.push(record)
    }
    records.sort((left, right) => left.name.localeCompare(right.name))
    return records
  }

  /**
   * Read one personal skill's full body for editing.
   * @param token - caller session token; requires `personal.use`.
   * @param name - kebab-case skill name.
   * @returns the skill record.
   * @throws RemoteError `personal-skills/not-found` when absent.
   */
  @Remote
  async read(token: SessionToken, name: string): Promise<PersonalSkillRecord> {
    this.auth().assert(token, 'personal.use')
    const record = await this.readRecord(name)
    if (record === undefined) throw notFound(name)
    return record
  }

  /**
   * Create or edit one personal skill. Creates reject an existing name;
   * edits require the version the caller last read.
   * @param token - caller session token; requires `personal.use`.
   * @param input - skill fields; `expectedVersion` distinguishes edit from create.
   * @returns the saved record.
   * @throws RemoteError `personal-skills/invalid-input`, `duplicate-name`,
   *   `not-found`, or `version-conflict`.
   */
  @Remote
  async save(token: SessionToken, input: SavePersonalSkillInput): Promise<PersonalSkillRecord> {
    const principal = this.auth().assert(token, 'personal.use')
    const name = typeof input.name === 'string' ? input.name : ''
    const description = typeof input.description === 'string' ? input.description : ''
    const body = typeof input.body === 'string' ? input.body : ''
    if (!NAME_PATTERN.test(name)) {
      throw invalidInput('name')
    }
    if (description.trim() === '') throw invalidInput('description')
    if (body.trim() === '') throw invalidInput('body')
    const whenToUse = typeof input.whenToUse === 'string' && input.whenToUse.trim() !== ''
      ? input.whenToUse
      : undefined

    const existing = await this.readRecord(name)
    const editing = existing !== undefined
    if (existing === undefined && await this.nameIsTaken(name)) throw duplicate(name)
    if (editing && input.expectedVersion === undefined) throw invalidInput('expectedVersion')
    if (input.expectedVersion !== undefined && (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)) {
      throw invalidInput('expectedVersion')
    }
    if (editing && input.expectedVersion !== existing.version) {
      throw new RemoteError('personal-skills/version-conflict', `expected version ${String(input.expectedVersion)} but the skill is at ${String(existing.version)}`, {
        expected: input.expectedVersion ?? 0,
        actual: existing.version,
      })
    }

    const priorOwner = existingOwnerOf(await this.readRawMetadata(name))
    const metadata: PersonalSkillMetadata = {
      ...(priorOwner === undefined ? { owner: principal.userId } : { owner: priorOwner }),
      updatedBy: principal.userId,
      ...(existing === undefined ? { createdAt: nowIso() } : {}),
      updatedAt: nowIso(),
      version: (existing?.version ?? 0) + 1,
    }
    const disabled = existing !== undefined && !existing.enabled
    const content = renderSkillFile({ name, description, ...(whenToUse === undefined ? {} : { whenToUse }), body, metadata, disabled })
    await this.writeFile(name, content)
    const record = await this.readRecord(name)
    if (record === undefined) {
      throw new RemoteError('gateway/internal', `skill "${name}" could not be re-read after writing`, { name })
    }
    return record
  }

  /**
   * Disable one personal skill: the model catalog stops listing it, the file stays.
   * @param token - caller session token; requires `personal.use`.
   * @param name - kebab-case skill name.
   * @returns the updated record.
   * @throws RemoteError `personal-skills/not-found`.
   */
  @Remote
  async disable(token: SessionToken, name: string): Promise<PersonalSkillRecord> {
    this.auth().assert(token, 'personal.use')
    return await this.setDisabled(name, true)
  }

  /**
   * Enable one personal skill: the model catalog lists it again.
   * @param token - caller session token; requires `personal.use`.
   * @param name - kebab-case skill name.
   * @returns the updated record.
   * @throws RemoteError `personal-skills/not-found`.
   */
  @Remote
  async enable(token: SessionToken, name: string): Promise<PersonalSkillRecord> {
    this.auth().assert(token, 'personal.use')
    return await this.setDisabled(name, false)
  }

  /**
   * Delete one personal skill directory under the personal root. Named `delete`
   * because the client remote-namespace service reserves `remove` for unmounting.
   * @param token - caller session token; requires `personal.use`.
   * @param name - kebab-case skill name.
   * @returns whether a directory was removed.
   */
  @Remote
  async delete(token: SessionToken, name: string): Promise<boolean> {
    this.auth().assert(token, 'personal.use')
    if (!NAME_PATTERN.test(name)) throw invalidInput('name')
    const dir = this.dirOf(name)
    let existed: boolean
    try {
      existed = await this.fs().stat(await this.fs().resolve(dir)) !== undefined
    } catch {
      existed = false
    }
    if (!existed) throw notFound(name)
    // The FileSystem face removes files only; the skill directory is host-local
    // state this service owns, so removal recurses directly like the official
    // provider's directory scans bypass `ctx.fs`.
    await rm(dir, { recursive: true, force: true })
    return true
  }

  /** Shared disable/enable implementation: rewrite the frontmatter key. */
  private async setDisabled(name: string, disabled: boolean): Promise<PersonalSkillRecord> {
    const record = await this.readRecord(name)
    if (record === undefined) throw notFound(name)
    if (record.enabled === !disabled) return record
    const raw = await this.readFileText(name)
    if (raw === undefined) throw notFound(name)
    const parsed = parseFrontmatter(raw)
    if (parsed === undefined) {
      throw new RemoteError('gateway/internal', `skill "${name}" has malformed frontmatter`, { name })
    }
    const metadata = readMetadata(parsed.data)
    const currentVersion = metadata.version ?? record.version
    const updated: PersonalSkillMetadata = {
      ...metadata,
      updatedAt: nowIso(),
      version: currentVersion + 1,
    }
    const content = renderSkillFile({
      name: record.name,
      description: record.description,
      ...(record.whenToUse === undefined ? {} : { whenToUse: record.whenToUse }),
      body: record.body,
      metadata: updated,
      disabled,
    })
    await this.writeFile(name, content)
    const saved = await this.readRecord(name)
    if (saved === undefined) throw notFound(name)
    return saved
  }

  /** Directory names directly under the personal root. */
  private async readRootEntries(): Promise<readonly string[]> {
    const target = await this.fs().resolve(this.root)
    let entries: readonly { readonly name: string }[]
    try {
      entries = await this.fs().listDir(target)
    } catch {
      return []
    }
    return entries.map(entry => entry.name).filter(name => NAME_PATTERN.test(name))
  }

  /** Whether the name's directory already exists under the personal root. */
  private async nameIsTaken(name: string): Promise<boolean> {
    return (await this.readRootEntries()).includes(name)
  }

  /** Read and parse one skill's SKILL.md, or undefined when absent/invalid. */
  private async readRecord(name: string): Promise<PersonalSkillRecord | undefined> {
    if (!NAME_PATTERN.test(name)) return undefined
    const raw = await this.readFileText(name)
    if (raw === undefined) return undefined
    const parsed = parseFrontmatter(raw)
    if (parsed === undefined) return undefined
    const description = typeof parsed.data.description === 'string' ? parsed.data.description : ''
    if (description === '') return undefined
    const whenToUse = typeof parsed.data.whenToUse === 'string' && parsed.data.whenToUse !== ''
      ? parsed.data.whenToUse
      : undefined
    const metadata = readMetadata(parsed.data)
    const metadataVersion = metadata.version
    const version = typeof metadataVersion === 'number' && Number.isInteger(metadataVersion) && metadataVersion > 0
      ? metadataVersion
      : 1
    return {
      name,
      path: this.filePathOf(name),
      description,
      ...(whenToUse === undefined ? {} : { whenToUse }),
      body: parsed.body.trim(),
      enabled: parsed.data['disable-model-invocation'] !== true,
      version,
    }
  }

  private dirOf(name: string): string {
    return join(this.root, name)
  }

  private filePathOf(name: string): string {
    return join(this.dirOf(name), 'SKILL.md')
  }

  /** Raw frontmatter metadata of one skill, for owner preservation on edits. */
  private async readRawMetadata(name: string): Promise<PersonalSkillMetadata | undefined> {
    const raw = await this.readFileText(name)
    if (raw === undefined) return undefined
    const parsed = parseFrontmatter(raw)
    if (parsed === undefined) return undefined
    return readMetadata(parsed.data)
  }

  /** Raw file text, or undefined when the file is absent or unreadable. */
  private async readFileText(name: string): Promise<string | undefined> {
    const target = await this.fs().resolve(this.filePathOf(name))
    try {
      return await this.fs().readText(target)
    } catch {
      return undefined
    }
  }

  /** Write one SKILL.md atomically (the backend creates directories). */
  private async writeFile(name: string, content: string): Promise<void> {
    const target = await this.fs().resolve(this.filePathOf(name))
    await this.fs().writeText(target, content)
  }
}

/** Render frontmatter + body with the field order the official parser reads. */
function renderSkillFile(input: {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly body: string
  readonly metadata: PersonalSkillMetadata
  readonly disabled: boolean
}): string {
  const front: Record<string, unknown> = {
    name: input.name,
    description: input.description,
  }
  if (input.whenToUse !== undefined) front.whenToUse = input.whenToUse
  if (input.disabled) front['disable-model-invocation'] = true
  const metadata: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input.metadata)) {
    if (value !== undefined) metadata[key] = value
  }
  if (Object.keys(metadata).length > 0) front.metadata = metadata
  return `---\n${stringifyYaml(front).trimEnd()}\n---\n\n${input.body.trim()}\n`
}

/** Parse `---` frontmatter exactly the way the official provider does. */
export function parseFrontmatter(raw: string): { data: Record<string, unknown>; body: string } | undefined {
  const firstLineEnd = raw.indexOf('\n')
  if (firstLineEnd < 0) return undefined
  const firstLine = raw.slice(0, firstLineEnd).replace(/\r$/, '')
  if (firstLine !== '---') return undefined
  const start = firstLineEnd + 1
  const closing = findClosingFrontmatter(raw, start)
  if (closing === undefined) return undefined
  const yamlText = raw.slice(start, closing.start)
  const parsed: unknown = parseYaml(yamlText)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  return { data: parsed as Record<string, unknown>, body: raw.slice(closing.bodyStart) }
}

function findClosingFrontmatter(raw: string, start: number): { start: number; bodyStart: number } | undefined {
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

/** Read the `metadata` frontmatter object tolerantly. */
function readMetadata(data: Record<string, unknown>): PersonalSkillMetadata {
  const raw = data.metadata
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const record = raw as Record<string, unknown>
  const result: Record<string, string | number> = {}
  for (const key of ['owner', 'updatedBy', 'createdAt', 'updatedAt'] as const) {
    const value = record[key]
    if (typeof value === 'string' && value !== '') result[key] = value
  }
  const version = record.version
  if (typeof version === 'number' && Number.isInteger(version) && version > 0) result.version = version
  return result
}

/** The `owner` recorded when the skill was created, read from raw frontmatter. */
function existingOwnerOf(metadata: PersonalSkillMetadata | undefined): UserId | undefined {
  return metadata?.owner
}

function notFound(name: string): RemoteError {
  return new RemoteError('personal-skills/not-found', `skill "${name}" is not in the personal skill directory`, { name })
}

function duplicate(name: string): RemoteError {
  return new RemoteError('personal-skills/duplicate-name', `skill name "${name}" is already taken`, { name })
}

function invalidInput(field: string): RemoteError {
  return new RemoteError('personal-skills/invalid-input', `invalid input field: ${field}`, { field })
}

function nowIso(): string {
  return new Date().toISOString()
}
