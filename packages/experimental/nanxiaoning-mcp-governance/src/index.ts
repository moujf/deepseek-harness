/**
 * Nan Xiaoning P0 MCP governance (C4): wraps ctx.mcpManager with records, probe, disposer ownership
 *
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md`.
 * STATUS: skeleton entry — the implementer replaces this file.
 *
 * @module @nanxiaoning/dsh-mcp-governance
 */

import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionToken } from '@nanxiaoning/dsh-portal-contract/types'

export default class Service extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'mcpGovernance')
  }

  /** Placeholder Remote method; replaced by the implementation. */
  @Remote
  ping(token: SessionToken, message: string): Promise<string> {
    void token
    return Promise.resolve(message)
  }
}
