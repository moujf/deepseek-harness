/**
 * Nan Xiaoning P0 identity and permissions Host plugin (A3).
 *
 * Implements the `enterpriseAuth` Typert Remote service: method-level token
 * authentication (login/logout/currentUser), the 5-role × 17-permission
 * matrix, per-call `assert`/`can` used by every other enterprise Host
 * plugin, and the audit trail. Interface contract:
 * `nanxiaoning-portal/02design/02-插件接口契约.md` §3.
 *
 * STATUS: skeleton entry — the A3 implementer replaces this file. Kept
 * buildable so workspace registration stays green while implementation
 * proceeds.
 *
 * @module @nanxiaoning/dsh-enterprise-auth
 */

import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionToken } from '@nanxiaoning/dsh-portal-contract/types'

export default class EnterpriseAuth extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'enterpriseAuth')
  }

  /** Placeholder Remote method; replaced by the A3 implementation. */
  @Remote
  ping(token: SessionToken, message: string): Promise<string> {
    void token
    return Promise.resolve(message)
  }
}
