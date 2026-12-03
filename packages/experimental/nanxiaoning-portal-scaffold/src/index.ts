/**
 * Empty Host plugin used as the buildable template for portal business plugins.
 *
 * It proves the P0 Host packaging contract end to end: a Typert Remote service
 * named `portalScaffold`, `./typert` and `./remote` exports, and project
 * references that let `tsc -b` and Typert generation run before bundling.
 *
 * @module @nanxiaoning/dsh-portal-scaffold
 */

import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionToken } from '@nanxiaoning/dsh-portal-contract/types'

/** Minimal Remote service that echoes a message after accepting the session token. */
export default class PortalScaffold extends TypertRemoteService {
  /**
   * @param ctx - Host context owning the service.
   */
  constructor(ctx: Context) {
    super(ctx, 'portalScaffold')
  }

  /**
   * Echo an authenticated ping.
   * @param token - caller session token; checked by real plugins through `enterpriseAuth`.
   * @param message - message to echo.
   * @returns the same message.
   */
  @Remote
  ping(token: SessionToken, message: string): Promise<string> {
    void token
    return Promise.resolve(message)
  }
}
