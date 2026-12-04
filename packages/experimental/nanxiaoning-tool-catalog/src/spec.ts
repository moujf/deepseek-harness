/**
 * Storage-domain declaration of the tool catalog (C1): domain `tool_catalog`
 * v1 with a single `tools` table keyed by {@link ToolId}. Storage domain names
 * must match `^[a-z][a-z0-9_]*$`, so the hyphenated contract name is spelled
 * with an underscore on the medium. Interface contract:
 * `nanxiaoning-portal/02design/02-插件接口契约.md` §8.
 *
 * @module @nanxiaoning/dsh-tool-catalog/spec
 */

import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { ToolId } from '@nanxiaoning/dsh-portal-contract/types'
import { toolRecordSchema, type StoredToolRecord } from './schema.ts'

/** The tool-catalog domain: one `tools` table of whole catalog records. */
export const toolCatalogDomain = defineDomain({
  name: 'tool_catalog',
  version: 1,
  tables: { tools: domainTable<ToolId, StoredToolRecord>(toolRecordSchema) },
})
