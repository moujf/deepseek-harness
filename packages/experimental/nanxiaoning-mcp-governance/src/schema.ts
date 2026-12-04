/**
 * Zod schemas, the storage-domain declaration, and the Remote error codes of
 * the MCP governance plugin (C4).
 *
 * The record schema validates every durable write into the `mcp-governance`
 * domain and every create/update input at the method boundary; the error
 * codes merge into the shared `RemoteErrorDetailsMap` (contract
 * `02-插件接口契约.md` §9.1, §12).
 *
 * @module @nanxiaoning/dsh-mcp-governance/schema
 */

import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { McpServerId } from '@nanxiaoning/dsh-portal-contract/types'
import type { McpServerRecord } from './types.ts'

/**
 * A secret-bearing value: either exactly one `${credential:REF}` template with
 * a POSIX-style reference, or the empty string (explicitly unset). Any other
 * plaintext is rejected — secrets never persist in the governance domain.
 */
export const secretValueSchema = z.string().refine(
  (value): boolean => value === '' || /^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value),
  { message: 'secret values must be a ${credential:REF} template or the empty string' },
)

/** Transport union shared by records and inputs. */
export const transportSchema = z.enum(['stdio', 'streamable-http'])

/** Tool-loading union shared by records and inputs. */
export const toolLoadingSchema = z.enum(['eager', 'on-demand'])

/** Deployment scope union shared by records and inputs. */
export const scopeSchema = z.enum(['global', 'project'])

/**
 * One governed server record as stored in the domain. Creation stamps
 * `createdAt`/`updatedAt`; updates restamp `updatedAt`. `env`/`headers`
 * values pass through {@link secretValueSchema}.
 */
export const mcpServerRecordSchema = z.object({
  id: z.string(),
  name: z.string().min(1).regex(/^[A-Za-z_][A-Za-z0-9_-]*$/, 'name must be a serverName-safe identifier'),
  displayName: z.string().min(1),
  transport: transportSchema,
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  cwd: z.string().optional(),
  env: z.record(z.string(), secretValueSchema).optional(),
  url: z.string().optional(),
  headers: z.record(z.string(), secretValueSchema).optional(),
  toolLoading: toolLoadingSchema,
  scope: scopeSchema,
  businessLine: z.string().optional(),
  allowedRoles: z.array(z.enum(['clerk', 'review', 'risk', 'leader', 'it'])),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

/** The record type as validated by {@link mcpServerRecordSchema}; ids brand here. */
export type StoredMcpServerRecord = z.infer<typeof mcpServerRecordSchema>

/**
 * The `mcp_governance` storage domain: one `servers` table keyed by id.
 * Storage domain names must match `^[a-z][a-z0-9_]*$`, so the hyphenated
 * contract name is spelled with an underscore on the medium.
 */
export const mcpGovernanceDomain = defineDomain({
  name: 'mcp_governance',
  version: 1,
  tables: { servers: domainTable<McpServerId, McpServerRecord>(mcpServerRecordSchema as unknown as z.ZodType<McpServerRecord>) },
})

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The MCP server does not exist. */
    'mcp-governance/not-found': { readonly serverId: McpServerId }
    /** Another governed server already uses this name. */
    'mcp-governance/duplicate-name': { readonly name: string }
    /** The official manager already owns this name. */
    'mcp-governance/name-taken': { readonly name: string }
    /** The server name cannot be changed after creation. */
    'mcp-governance/name-immutable': { readonly serverId: McpServerId }
    /** The registration entry failed validation. */
    'mcp-governance/invalid-entry': { readonly field?: string; readonly reason: string }
    /** The official manager rejected the registration. */
    'mcp-governance/registration-failed': { readonly name: string; readonly reason: string }
    /** A connection test failed. */
    'mcp-governance/probe-failed': { readonly name: string; readonly reason: string }
    /** A referenced credential is not configured. */
    'mcp-governance/credential-missing': { readonly name: string; readonly reference: string }
  }
}
