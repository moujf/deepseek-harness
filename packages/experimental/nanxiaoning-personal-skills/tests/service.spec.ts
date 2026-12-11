/**
 * Personal skill management (F3) behaviour: save creates and edits, version
 * conflicts, duplicate names, enable/disable through the
 * `disable-model-invocation` frontmatter key, delete, and permission
 * refusal. The service is mounted over the real A3 auth and the real
 * local filesystem plugin with a temp skill root.
 */

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFile, access } from 'node:fs/promises'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import EnterpriseAuth from '@nanxiaoning/dsh-enterprise-auth'
import type { SessionToken } from '@nanxiaoning/dsh-portal-contract/types'
import PersonalSkills from '../src/index.ts'

/** Password every bootstrap account receives. */
const PASSWORD = 'skills-test-password'

/** Env var the auth bootstrap reads. */
const PASSWORD_ENV = 'NX_SKILLS_TEST_PASSWORD'

/** Accounts used by this suite. */
const BOOTSTRAP = [
  { username: 'clerk1', displayName: '经办一号', roles: ['clerk'] as const, passwordEnv: PASSWORD_ENV },
  { username: 'leader1', displayName: '领导一号', roles: ['leader'] as const, passwordEnv: PASSWORD_ENV },
]

const contexts: Context[] = []

beforeAll(() => {
  process.env[PASSWORD_ENV] = PASSWORD
})

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

/** Mount fs-local, A3, and the personal skill service over a fresh temp root. */
async function mount(): Promise<{ ctx: Context; root: string; token: (username: string) => Promise<SessionToken> }> {
  const root = mkdtempSync(join(tmpdir(), 'nx-skills-'))
  const ctx = new Context()
  await ctx.plugin(LocalFileSystem, {})
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(EnterpriseAuth, {
    sessionTtlMinutes: 480,
    allowLocalLogin: true,
    bootstrapUsers: [...BOOTSTRAP],
  })
  await ctx.plugin(PersonalSkills, { skillRoot: root })
  contexts.push(ctx)
  const cache = new Map<string, SessionToken>()
  const token = async (username: string): Promise<SessionToken> => {
    const cached = cache.get(username)
    if (cached !== undefined) return cached
    const result = await ctx.enterpriseAuth.login({ username, password: PASSWORD })
    cache.set(username, result.token)
    return result.token
  }
  return { ctx, root, token }
}

/** Extract a RemoteError code, or undefined when the promise resolves. */
async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise
    return undefined
  } catch (error) {
    return remoteErrorOf(error)?.code
  }
}

/** A valid creation input. */
function draft(name = 'demo-note'): { name: string; description: string; body: string; whenToUse?: string } {
  return {
    name,
    description: '演示技能：把内容整理成纪要',
    body: '# 纪要\n\n按要点整理。',
    ...(name === 'demo-note' ? { whenToUse: '整理会议记录时' } : {}),
  }
}

describe('personal skill management', () => {
  it('creates a skill, writes SKILL.md, and lists it', async () => {
    const { ctx, root, token } = await mount()
    const clerk = await token('clerk1')

    const saved = await ctx.personalSkills.save(clerk, draft())
    expect(saved.name).toBe('demo-note')
    expect(saved.version).toBe(1)
    expect(saved.enabled).toBe(true)
    expect(saved.path).toBe(join(root, 'demo-note', 'SKILL.md'))

    const raw = await readFile(saved.path, 'utf8')
    expect(raw.startsWith('---\n')).toBe(true)
    expect(raw).toContain('name: demo-note')
    expect(raw).toContain('description: 演示技能：把内容整理成纪要')
    expect(raw).toContain('whenToUse: 整理会议记录时')
    expect(raw).toContain('metadata:')
    expect(raw).toContain('# 纪要')

    const list = await ctx.personalSkills.list(clerk)
    expect(list.map(record => record.name)).toEqual(['demo-note'])
  })

  it('edits with the expected version and bumps it', async () => {
    const { ctx, token } = await mount()
    const clerk = await token('clerk1')
    const first = await ctx.personalSkills.save(clerk, draft())

    const second = await ctx.personalSkills.read(clerk, 'demo-note')
    expect(second).toEqual(first)

    const edited = await ctx.personalSkills.save(clerk, {
      name: 'demo-note',
      description: '演示技能：把内容整理成两段式纪要',
      body: '# 两段式纪要\n\n要点与待办。',
      expectedVersion: first.version,
    })
    expect(edited.version).toBe(2)
    expect(edited.description).toBe('演示技能：把内容整理成两段式纪要')
    expect(edited.whenToUse).toBeUndefined()
  })

  it('rejects a stale edit and a duplicate create', async () => {
    const { ctx, token } = await mount()
    const clerk = await token('clerk1')
    await ctx.personalSkills.save(clerk, draft())

    expect(await codeOf(ctx.personalSkills.save(clerk, { ...draft(), expectedVersion: 9 })))
      .toBe('personal-skills/version-conflict')
    // An edit without the version the caller last read is refused.
    expect(await codeOf(ctx.personalSkills.save(clerk, draft('demo-note'))))
      .toBe('personal-skills/invalid-input')
    expect(await codeOf(ctx.personalSkills.save(clerk, draft('Bad_Name'))))
      .toBe('personal-skills/invalid-input')
  })

  it('reports a duplicate when the name is taken by an unmanaged directory', async () => {
    const { ctx, root, token } = await mount()
    const clerk = await token('clerk1')
    // A directory the service cannot read as a skill: frontmatter is invalid.
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir(join(root, 'occupied'))
    await writeFile(join(root, 'occupied', 'SKILL.md'), 'no frontmatter here\n')

    expect(await codeOf(ctx.personalSkills.save(clerk, draft('occupied'))))
      .toBe('personal-skills/duplicate-name')
    // With an explicit expectedVersion it is also a duplicate, not an edit.
    expect(await codeOf(ctx.personalSkills.save(clerk, { ...draft('occupied'), expectedVersion: 1 })))
      .toBe('personal-skills/duplicate-name')
  })

  it('disable removes the frontmatter key on enable and the catalog flag flips', async () => {
    const { ctx, root, token } = await mount()
    const clerk = await token('clerk1')
    const saved = await ctx.personalSkills.save(clerk, draft())

    const disabled = await ctx.personalSkills.disable(clerk, 'demo-note')
    expect(disabled.enabled).toBe(false)
    expect(disabled.version).toBe(2)
    const rawDisabled = await readFile(join(root, 'demo-note', 'SKILL.md'), 'utf8')
    expect(rawDisabled).toContain('disable-model-invocation: true')

    const enabled = await ctx.personalSkills.enable(clerk, 'demo-note')
    expect(enabled.enabled).toBe(true)
    const rawEnabled = await readFile(join(root, 'demo-note', 'SKILL.md'), 'utf8')
    expect(rawEnabled).not.toContain('disable-model-invocation')

    expect(saved.enabled).toBe(true)
  })

  it('delete deletes the skill directory', async () => {
    const { ctx, root, token } = await mount()
    const clerk = await token('clerk1')
    await ctx.personalSkills.save(clerk, draft())

    expect(await ctx.personalSkills.delete(clerk, 'demo-note')).toBe(true)
    await expect(access(join(root, 'demo-note'))).rejects.toThrow()
    expect(await codeOf(ctx.personalSkills.read(clerk, 'demo-note'))).toBe('personal-skills/not-found')
  })

  it('ignores non-skill directories and files at the root', async () => {
    const { ctx, root, token } = await mount()
    const clerk = await token('clerk1')
    await ctx.personalSkills.save(clerk, draft('alpha'))
    const { writeFile, mkdir } = await import('node:fs/promises')
    await writeFile(join(root, 'notes.txt'), 'not a skill')
    await mkdir(join(root, 'UPPER-NAME'))
    await writeFile(join(root, 'UPPER-NAME', 'SKILL.md'), '---\nname: upper\ndescription: x\n---\n')

    const list = await ctx.personalSkills.list(clerk)
    expect(list.map(record => record.name)).toEqual(['alpha'])
  })

  it('refuses calls without a valid token', async () => {
    const { ctx, token } = await mount()
    await token('clerk1')
    const bogus = 'not-a-token' as SessionToken
    expect(await codeOf(ctx.personalSkills.list(bogus))).toBe('auth/unauthenticated')
  })
})
