/**
 * Client half of the enterprise identity plugin: mounts the `enterpriseAuth`
 * Remote, provides `ctx.portalAuth`, and registers the full-screen login gate
 * on `shell.overlay` (id `portal-login-gate`).
 *
 * The gate lives beside the official layout rather than inside a portal page,
 * so it covers the app even when no portal shell plugin is loaded. The token
 * only protects the enterprise Remote methods (contract §3.4/§15); this plugin
 * never registers `connection.authentication`.
 *
 * Contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §3.5.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import enterpriseAuthRemote from '@nanxiaoning/dsh-enterprise-auth/remote'
import { mountLoginGate } from './gate.ts'
import type { EnterpriseAuthRemote } from './portal-auth.ts'
import { PortalAuthService } from './portal-auth.ts'

/** Services this plugin requires before activation. */
export const inject = ['slots', 'locale', 'remote'] as const

/**
 * Minimal structural face of the slot registry this plugin uses.
 *
 * The official `Context.slots` declaration lives in `dsh-client-ui-renderer`,
 * which this identity package does not depend on (it only needs the slots seat
 * that the shell already provides). Declaring the two methods structurally
 * keeps the client bundle's module edges clean.
 */
interface SlotRegistration {
  inject(name: string, callback: () => () => void): void
  register(options: { readonly name: string; readonly id: string }, component: () => null): () => void
}

/** The shell services this plugin reads from the injected scope. */
interface SlotsContext {
  readonly slots: SlotRegistration
  /** Cordis fiber effect, declared structurally for the same reason as `inject`. */
  effect(execute: () => (() => void), label: string): unknown
}

/** The generated Remote mount plus its newly installed namespace. */
interface EnterpriseRemoteContext {
  readonly remote: {
    $mount(contribution: unknown): Promise<unknown>
    readonly enterpriseAuth: EnterpriseAuthRemote
  }
}

/**
 * `ctx.inject` is contributed by Cordis' registry augmentation; this project's
 * fixed tsconfig loads that module through a different declaration identity,
 * so the method is declared structurally here while the runtime call is the
 * real one.
 */
interface InjectingContext {
  inject(dependencies: readonly string[], callback: (scope: ClientContext) => void): unknown
}

/** Read the generated namespace from a context whose service type is erased. */
function enterpriseRemote(ctx: ClientContext): EnterpriseRemoteContext['remote'] {
  return (ctx as unknown as EnterpriseRemoteContext).remote
}

/**
 * Activate the client identity plugin.
 *
 * The generated Remote contribution is mounted first; only then does the
 * plugin inject `remote.enterpriseAuth`, build the session service, provide it
 * to every other client plugin, and start restoring the session.
 *
 * @param ctx - Client root context.
 */
export async function apply(ctx: ClientContext): Promise<void> {
  await enterpriseRemote(ctx).$mount(enterpriseAuthRemote)
  const injecting = ctx as unknown as InjectingContext
  injecting.inject(['remote.enterpriseAuth'], (scope) => {
    const auth = new PortalAuthService({ remote: enterpriseRemote(scope).enterpriseAuth })
    scope.reflect.provide('portalAuth', auth)
    const gate = mountLoginGate({ auth })
    const scoped = scope as unknown as SlotsContext
    scoped.effect(() => {
      return () => { gate.dispose() }
    }, 'enterprise-auth: login gate')
    scoped.slots.inject('shell.overlay', () => {
      return scoped.slots.register({ name: 'shell.overlay', id: 'portal-login-gate' }, () => null)
    })
    void auth.start()
  })
}
