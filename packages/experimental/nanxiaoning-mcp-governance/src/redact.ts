/**
 * Secret masking and probe-failure classification for the MCP governance
 * plugin (C4-3).
 *
 * Masking is the invariant that makes the domain trustworthy enough to hold
 * templates at all: an `env`/`headers` value that is exactly one
 * `${credential:REF}` template travels to callers unchanged (the reference
 * names a credential; it is not a secret), while every other value is replaced
 * by `'***'` before it leaves the Host through any Remote return value.
 *
 * @module @nanxiaoning/dsh-mcp-governance/redact
 */

import type { McpManagedServerStatus } from '@deepseek-ai/dsh-mcp-manager/types'
import type { McpServerRecord, McpServerView } from './types.ts'

/** Placeholder written over every non-template `env`/`headers` value. */
const MASKED = '***'

/** One whole `${credential:REF}` template token, matching the official client's grammar. */
const CREDENTIAL_TEMPLATE = /^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/

/** Whether one stored value is a template and therefore visible to callers. */
export function isTemplateValue(value: string): boolean {
  return CREDENTIAL_TEMPLATE.test(value)
}

/**
 * Mask one record's `env`/`headers`: template values and empty strings pass
 * through (an empty string is explicitly unset, not a secret), everything else
 * becomes `'***'`. The record itself is never mutated.
 */
export function maskRecord(record: McpServerRecord): McpServerRecord {
  return {
    ...record,
    ...record.env === undefined ? {} : { env: maskRecordValueMap(record.env) },
    ...record.headers === undefined ? {} : { headers: maskRecordValueMap(record.headers) },
  }
}

/** Apply the per-value masking rule over one string record. */
function maskRecordValueMap(values: Readonly<Record<string, string>>): Record<string, string> {
  const masked: Record<string, string> = {}
  for (const [key, value] of Object.entries(values)) masked[key] = isTemplateValue(value) || value === '' ? value : MASKED
  return masked
}

/**
 * Merge one masked record with the official manager's runtime facts. A record
 * without a live registration (disabled, or enabled but not yet reconciled)
 * reports `{ state: 'disabled' }`; an enabled record with no view yet reports
 * the manager's fallback, which defaults to a first connection attempt.
 */
export function toView(
  record: McpServerRecord,
  managerView: { readonly status?: McpManagedServerStatus | undefined; readonly authorization?: unknown } | undefined,
): McpServerView {
  const status = managerView?.status
    ?? (record.enabled ? { state: 'connecting' as const, attempt: 0 } : { state: 'disabled' as const })
  const authorization = record.enabled && managerView !== undefined ? managerView.authorization : undefined
  const masked = maskRecord(record)
  if (authorization === undefined) return { ...masked, status }
  return { ...masked, status, authorization: authorization as NonNullable<McpServerView['authorization']> }
}

/** The four failure families the connection test surfaces to the UI. */
export type ProbeFailureKind = 'connection' | 'auth' | 'protocol' | 'timeout'

/**
 * One classified probe failure: the `reason` string is a stable
 * `<kind>: <diagnostic>` form. `diagnostic` is the official probe failure's
 * message, which the official client has already redacted against every
 * secret it resolved during the probe.
 */
export interface ClassifiedProbeFailure {
  readonly kind: ProbeFailureKind
  readonly reason: string
  readonly diagnostic: string
}

/** Words a probe diagnostic uses when the connection itself failed. */
const CONNECTION_HINTS = /refused|unreachable|dns|enotfound|econn|network|fetch failed|spawn|enoent|closed/i

/** Words a probe diagnostic uses when the server rejected credentials. */
const AUTH_HINTS = /unauthorized|forbidden|401|403|auth|credential|token|oauth/i

/** Words a probe diagnostic uses when the peer spoke a non-MCP protocol. */
const PROTOCOL_HINTS = /protocol|json-rpc|content-type|malformed|invalid response|negotiat/i

/**
 * Classify one failed probe outcome into the four UI families. The official
 * `McpProbeFailure` carries only a stage (`connect`/`list`), a duration, and a
 * diagnostic string, so classification reads the diagnostic; `timeout` is
 * recognized first from its wording, then auth, then protocol, and anything
 * else counts as a connection failure.
 */
export function classifyProbeFailure(failure: { readonly stage: string; readonly message: string }): ClassifiedProbeFailure {
  const diagnostic = failure.message
  let kind: ProbeFailureKind
  if (/\btimeout\b|timed out|budget elapsed/i.test(diagnostic)) kind = 'timeout'
  else if (AUTH_HINTS.test(diagnostic)) kind = 'auth'
  else if (PROTOCOL_HINTS.test(diagnostic)) kind = 'protocol'
  else if (CONNECTION_HINTS.test(diagnostic)) kind = 'connection'
  else kind = failure.stage === 'list' ? 'protocol' : 'connection'
  return { kind, reason: `${kind}: ${diagnostic}`, diagnostic }
}

/**
 * The error code raised when the official manager or client refuses a probe or
 * registration because a `${credential:REF}` names a credential with no stored
 * value. Mirrors the official client's `MCP_CREDENTIAL_NOT_FOUND`.
 */
export const MISSING_CREDENTIAL_CODE = 'MCP_CREDENTIAL_NOT_FOUND'

/**
 * Extract the first `${credential:REF}` reference named by a thrown or
 * described credential failure, for the `credential-missing` error details.
 * The reference grammar matches the official client's template parser.
 */
export function credentialReferenceIn(diagnostic: string): string | undefined {
  const match = /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/.exec(diagnostic)
  return match?.[1]
}
