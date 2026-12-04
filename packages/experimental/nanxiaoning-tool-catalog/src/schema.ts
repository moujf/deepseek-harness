/**
 * Zod record schemas and Remote error-code declarations of the tool catalog
 * (C1). Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §8, §12.
 *
 * @module @nanxiaoning/dsh-tool-catalog/schema
 */

import { z } from 'zod'
import type { JsonObject, JsonValue, ToolId } from '@nanxiaoning/dsh-portal-contract/types'

/** Kinds a cataloged tool can have. */
export const toolKindSchema = z.enum(['native', 'rpa', 'a2a', 'mcp', 'http'])
/** Where a record came from. */
export const toolSourceSchema = z.enum(['official', 'enterprise'])
/** Authentication kinds a tool can declare. */
export const toolAuthKindSchema = z.enum(['none', 'api-key', 'oauth2', 'mtls', 'credential-ref'])

/** Any lossless JSON value; the catalog stores plain JSON metadata only. */
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]))

/** JSON object of tool metadata. */
export const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), jsonValueSchema)

/** ISO 8601 UTC timestamp with millisecond precision. */
export const isoDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u, 'expected an ISO 8601 UTC timestamp')

/** Base shape of one stored catalog record, before the readonly freeze. */
const toolRecordShape = {
  id: z.string(),
  name: z.string().min(1),
  displayName: z.string(),
  description: z.string(),
  kind: toolKindSchema,
  source: toolSourceSchema,
  endpoint: z.string().optional(),
  authKind: toolAuthKindSchema.optional(),
  credentialRef: z.string().optional(),
  mcpServerId: z.string().optional(),
  businessLine: z.string().optional(),
  enabled: z.boolean(),
  metadata: jsonObjectSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
}

/**
 * One stored catalog record. `metadata.officialRemoved` marks an official
 * record whose tool the official registry no longer provides (see the
 * `src/sync.ts` removal policy note).
 */
export const toolRecordSchema = z.object(toolRecordShape).readonly()

/** Input of one enterprise tool creation. */
export const createToolInputSchema = z.object({
  name: z.string().min(1),
  displayName: z.string().min(1),
  description: z.string(),
  kind: toolKindSchema,
  endpoint: z.string().optional(),
  authKind: toolAuthKindSchema.optional(),
  credentialRef: z.string().optional(),
  mcpServerId: z.string().optional(),
  businessLine: z.string().optional(),
  enabled: z.boolean().optional(),
  metadata: jsonObjectSchema.optional(),
})

/** Enterprise-owned update fields only; name/kind/source are immutable. */
export const updateToolInputSchema = createToolInputSchema.omit({ name: true, kind: true })

/** One row of the stored `tools` table, inferred from {@link toolRecordSchema}. */
export type StoredToolRecord = z.infer<typeof toolRecordSchema>

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The tool does not exist. */
    'tool-catalog/not-found': { readonly toolId: ToolId }
    /** Another tool already uses this name. */
    'tool-catalog/duplicate-name': { readonly name: string }
    /** Official tools can only be enabled or disabled, not edited. */
    'tool-catalog/official-readonly': { readonly toolId: ToolId }
    /** An input field failed validation. */
    'tool-catalog/invalid-input': { readonly field?: string }
  }
}
