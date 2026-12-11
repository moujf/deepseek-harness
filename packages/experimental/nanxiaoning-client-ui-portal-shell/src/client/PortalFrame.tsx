/**
 * The V6 chrome every portal page renders inside: the page topbar above the
 * page component the shell registered for it.
 *
 * The assistant page reuses the official conversation panel instead of a
 * registered component, so it keeps the official chrome; every other page —
 * including the pages other portal plugins register — gets this frame.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ComponentType, ReactNode } from 'react'
import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { roleIdentityOf } from './demo-data.ts'
import type { PortalTranslate } from './locales.ts'
import css from './Portal.module.css'
import type { PortalPageInjection } from './shell.ts'
import { V6Icon } from './V6Icon.tsx'

/** Props one registered page component receives, including its slot shares. */
export type PortalFrameProps = PortalPageInjection & Record<string, unknown>

/** Dependencies of the page frame. */
export interface PortalFrameDeps {
  /** The page component registered for the `main` panel. */
  readonly component: ComponentType<PortalFrameProps>
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
  /** Resolve one page's label in its own locale namespace. */
  readonly labelOf: (page: PortalPageDescriptor) => string
}

/**
 * Wrap one page component in the portal frame.
 * @param deps - page component, translator, and label resolver.
 * @returns the frame component registered as the page's `main` panel.
 */
export function createPortalFrame(deps: PortalFrameDeps) {
  return function PortalFrame(props: PortalFrameProps): ReactNode {
    const role = roleIdentityOf(props.principal, deps.t)
    return <div className={css.frame} data-portal-frame={props.page.id}>
      <header className={css.topbar}>
        <div className={css.breadcrumbs}>
          <span>{deps.t('breadcrumbRoot')}</span>
          <span>/</span>
          <strong className={css.crumbCurrent}>{deps.labelOf(props.page)}</strong>
        </div>
        <div className={css.topActions}>
          <span className={css.localPill}><V6Icon name="grid" />{deps.t('localPill')}</span>
          <span className={css.serverTag}>{deps.t('serverTag')}</span>
          <span className={css.roleChip}><V6Icon name="user" />{role.name}</span>
        </div>
      </header>
      <div className={css.body}>
        <deps.component {...props} />
      </div>
    </div>
  }
}
