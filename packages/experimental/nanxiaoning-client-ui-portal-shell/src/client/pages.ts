/**
 * The portal pages this package contributes to the V6 skeleton: the three demo
 * pages of the core group, and the placeholder pages of the navigation entries
 * whose own page is not built yet.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type {
  PortalPageDescriptor,
  PortalPageGroup,
  RoleId,
} from '@nanxiaoning/dsh-portal-contract/types'
import { createHomePage, createPendingPage, createTasksPage, createWorkPage } from './demo-pages.tsx'
import { PORTAL_LOCALE_NAMESPACE } from './locales.ts'
import type { PortalLocaleKey, PortalTranslate } from './locales.ts'

/** Dependencies of the skeleton's own pages. */
export interface SkeletonPageDeps {
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
  /** Resolve one page's label in its own locale namespace. */
  readonly labelOf: (page: PortalPageDescriptor) => string
}

/** One page this package registers. */
interface SkeletonPageSpec {
  /** Page id and `main` panel key. */
  readonly id: string
  /** Hash route. */
  readonly path: `/${string}`
  /** Sidebar group. */
  readonly group: PortalPageGroup
  /** Dictionary key of the sidebar label. */
  readonly labelKey: PortalLocaleKey
  /** Sort order inside its group. */
  readonly order: number
  /** Roles allowed to see the page; omitted means every authenticated user. */
  readonly roles?: readonly RoleId[]
  /** Component registered as the page's `main` panel. */
  readonly component: PortalPageDescriptor['component']
}

/**
 * Build the descriptors this package registers with `portalNav`.
 * @param deps - translator and label resolver.
 * @returns the page descriptors, in registration order.
 */
export function createSkeletonPages(deps: SkeletonPageDeps): readonly PortalPageDescriptor[] {
  const pending = createPendingPage(deps)
  const specs: readonly SkeletonPageSpec[] = [
    { id: 'home', path: '/home', group: 'core', labelKey: 'navHome', order: 1, component: createHomePage(deps) },
    { id: 'work', path: '/work', group: 'core', labelKey: 'navWork', order: 2, component: createWorkPage(deps) },
    { id: 'tasks', path: '/tasks', group: 'core', labelKey: 'navTasks', order: 4, component: createTasksPage(deps) },
    { id: 'quick', path: '/quick', group: 'public', labelKey: 'navQuick', order: 20, component: pending },
    // `capabilities` and `mycaps` are registered by
    // @nanxiaoning/dsh-client-ui-capability-plaza; keeping placeholder rows here
    // would collide on page id.
    { id: 'knowledge', path: '/knowledge', group: 'public', labelKey: 'navKnowledge', order: 23, component: pending },
    { id: 'data', path: '/data', group: 'public', labelKey: 'navData', order: 24, component: pending },
    { id: 'employees', path: '/employees', group: 'public', labelKey: 'navEmployees', order: 25, component: pending },
    { id: 'personal-settings', path: '/personal/settings', group: 'public', labelKey: 'navPersonalSettings', order: 26, component: pending },
    { id: 'governance', path: '/governance', group: 'admin', labelKey: 'navGovernance', order: 30, roles: ['it'], component: pending },
    { id: 'edgegov', path: '/edgegov', group: 'admin', labelKey: 'navEdgegov', order: 31, roles: ['it'], component: pending },
    { id: 'manage', path: '/manage', group: 'admin', labelKey: 'navManage', order: 32, roles: ['it'], component: pending },
  ]
  return specs.map(spec => ({
    id: spec.id,
    path: spec.path,
    group: spec.group,
    locale: PORTAL_LOCALE_NAMESPACE,
    labelKey: spec.labelKey,
    order: spec.order,
    ...(spec.roles === undefined ? {} : { roles: spec.roles }),
    component: spec.component,
  }))
}
