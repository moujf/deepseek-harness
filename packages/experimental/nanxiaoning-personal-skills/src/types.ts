/**
 * Public types of the personal skill management plugin (F3).
 *
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §5.3.
 *
 * @module @nanxiaoning/dsh-personal-skills/types
 */

import type { IsoDateTime, UserId } from '@nanxiaoning/dsh-portal-contract/types'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Personal skill management Host service (F3). */
    personalSkills: import('./index.ts').default
  }
}

/** One editable personal skill, as listed and returned by the service. */
export interface PersonalSkillRecord {
  /** Kebab-case skill name; also the directory name under the skill root. */
  readonly name: string
  /** Absolute path of the SKILL.md file. */
  readonly path: string
  /** Short routing description (frontmatter `description`). */
  readonly description: string
  /** Optional routing guidance (frontmatter `whenToUse`). */
  readonly whenToUse?: string
  /** Markdown instruction body after the frontmatter. */
  readonly body: string
  /** Whether the model can invoke it; `false` after `disable`. */
  readonly enabled: boolean
  /** Edit counter stored in frontmatter `metadata.version`; starts at 1. */
  readonly version: number
}

/** Fields accepted by `save` when creating or editing a personal skill. */
export interface SavePersonalSkillInput {
  /** Target skill name; validated by the official `isSkillName` rule. */
  readonly name: string
  /** Short routing description. */
  readonly description: string
  /** Optional routing guidance. */
  readonly whenToUse?: string
  /** Markdown instruction body. */
  readonly body: string
  /** Version the caller last read; required for edits, ignored for creates. */
  readonly expectedVersion?: number
}

/** Owner and audit information kept in frontmatter `metadata`. */
export interface PersonalSkillMetadata {
  /** Creating user, recorded on `save` when absent. */
  readonly owner?: UserId
  /** Last editing user. */
  readonly updatedBy?: UserId
  /** Creation time. */
  readonly createdAt?: IsoDateTime
  /** Last edit time. */
  readonly updatedAt?: IsoDateTime
  /** Edit counter. */
  readonly version?: number
}
