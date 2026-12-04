/**
 * Zod schemas, the storage-domain declaration, and the Remote error codes of
 * the agent registry plugin (B1).
 *
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §7.
 *
 * @module @nanxiaoning/dsh-agent-registry/schema
 */

import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { AgentId, Permission } from '@nanxiaoning/dsh-portal-contract/types'

/** Lifecycle statuses. */
export const agentStatusSchema = z.enum(['draft', 'pending', 'published', 'offline', 'rejected'])

/** Visibility scopes. */
export const agentVisibilitySchema = z.enum(['private', 'org', 'public'])

/** ISO 8601 UTC timestamp with millisecond precision. */
const isoDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u, 'expected an ISO 8601 UTC timestamp')

/** Stored agent row, before the public view re-brands its ids. */
const agentRecordShape = {
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  category: z.string().min(1),
  ownerId: z.string().min(1),
  ownerName: z.string().min(1),
  status: agentStatusSchema,
  visibility: agentVisibilitySchema,
  version: z.number().int().positive(),
  presetId: z.string().optional(),
  skillIds: z.array(z.string()),
  toolIds: z.array(z.string()),
  modelId: z.string().optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  publishedAt: isoDateTimeSchema.optional(),
  createdBy: z.string().min(1),
  updatedBy: z.string().min(1),
}

/** One stored agent row. */
export const agentRecordSchema = z.object(agentRecordShape).readonly()

/** One stored version snapshot, keyed `${agentId}@${version}`. */
export const agentVersionSchema = z.object({
  agentId: z.string().min(1),
  version: z.number().int().positive(),
  snapshot: agentRecordSchema,
  createdAt: isoDateTimeSchema,
  createdBy: z.string().min(1),
}).readonly()

/** Creation input. */
export const createAgentInputSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  category: z.string().min(1),
  visibility: agentVisibilitySchema,
  presetId: z.string().optional(),
  skillIds: z.array(z.string()).optional(),
  toolIds: z.array(z.string()).optional(),
  modelId: z.string().optional(),
})

/** Update input; `expectedVersion` is required, `name`/`kind` stay editable per contract. */
export const updateAgentInputSchema = z.object({
  expectedVersion: z.number().int().positive(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  category: z.string().min(1).optional(),
  visibility: agentVisibilitySchema.optional(),
  presetId: z.string().optional(),
  skillIds: z.array(z.string()).optional(),
  toolIds: z.array(z.string()).optional(),
  modelId: z.string().optional(),
})

/** Inferred stored shapes. */
export type StoredAgentRecord = z.infer<typeof agentRecordSchema>
/** Stored version shape. */
export type StoredAgentVersion = z.infer<typeof agentVersionSchema>

/**
 * The `agent_registry` v1 domain. Storage names must match
 * `^[a-z][a-z0-9_]*$`, so the hyphenated contract name is spelled with an
 * underscore on the medium.
 */
export const agentRegistryDomain = defineDomain({
  name: 'agent_registry',
  version: 1,
  tables: {
    agents: domainTable<AgentId, StoredAgentRecord>(agentRecordSchema as unknown as z.ZodType<StoredAgentRecord>),
    agent_versions: domainTable<string, StoredAgentVersion>(agentVersionSchema as unknown as z.ZodType<StoredAgentVersion>),
  },
})

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The agent does not exist. */
    'agent-registry/not-found': { readonly agentId: AgentId }
    /** Another agent already uses this name. */
    'agent-registry/duplicate-name': { readonly name: string }
    /** The caller's expected version is stale. */
    'agent-registry/version-conflict': { readonly expected: number; readonly actual: number }
    /** The requested status transition is illegal. */
    'agent-registry/invalid-transition': {
      readonly from: 'draft' | 'pending' | 'published' | 'offline' | 'rejected'
      readonly to: 'draft' | 'pending' | 'published' | 'offline' | 'rejected'
    }
    /** An input field failed validation. */
    'agent-registry/invalid-input': { readonly field?: string }
    /** The caller is neither the owner nor an `it` operator. */
    'auth/forbidden': { readonly permission: Permission }
  }
}
