/**
 * The V6 sidebar: brand, role card, grouped portal navigation, fold control,
 * and the account card.
 *
 * The component is registered into the official `sidebar` slot at a lower
 * priority than the shipped occupant, so it shadows the official column
 * without replacing its registrations: disposing this entry restores the
 * official sidebar with every portal menu entry intact.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import type { PortalPageDescriptor, PortalPageGroup } from '@nanxiaoning/dsh-portal-contract/types'
import { roleIdentityOf } from './demo-data.ts'
import { pageIconOf } from './icons.ts'
import type { PortalLocaleKey, PortalTranslate } from './locales.ts'
import { groupPages } from './nav-source.ts'
import type { PortalNavSource } from './nav-source.ts'
import css from './Portal.module.css'
import { V6Icon } from './V6Icon.tsx'

/** Props of {@link PortalSidebar}. */
export interface PortalSidebarProps {
  /** True while the column is folded to its icon rail. */
  readonly collapsed: boolean
  /** Navigation state the chrome renders from. */
  readonly source: PortalNavSource
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
  /** Resolve one page's label in its own locale namespace. */
  readonly labelOf: (page: PortalPageDescriptor) => string
  /** Product name shown in the brand. */
  readonly productName: string
  /** Navigate to a portal path. */
  readonly navigate: (path: string) => void
  /** Fold or expand the column. */
  readonly onToggle: () => void
  /** Clear the session. */
  readonly onLogout: () => void
}

/** Dictionary key of each sidebar group title. */
const GROUP_TITLE_KEYS: Readonly<Record<PortalPageGroup, PortalLocaleKey>> = {
  core: 'groupCore',
  personal: 'groupPersonal',
  public: 'groupPublic',
  admin: 'groupAdmin',
}

/**
 * Render the V6 sidebar column.
 * @param props - column state, navigation source, translator, and callbacks.
 * @returns the sidebar aside element.
 */
export function PortalSidebar(props: PortalSidebarProps): ReactNode {
  const { collapsed, source, t, labelOf, productName, navigate, onToggle, onLogout } = props
  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)
  const role = roleIdentityOf(snapshot.principal, t)
  const groups = groupPages(snapshot.pages)
  const activeId = snapshot.current?.page.id
  const displayName = snapshot.principal?.displayName ?? t('anonymous')
  const foldLabel = collapsed ? t('expand') : t('fold')

  return <aside className={css.sidebar} data-folded={collapsed} data-portal-sidebar="v6">
    <div className={css.brand}>
      <span className={css.logo}><V6Icon name="bot" /></span>
      <div className={css.brandText}>
        <b className={css.brandName}>{productName}</b>
        <small className={css.brandSub}>{t('brandSubtitle')}</small>
      </div>
    </div>
    <div className={css.scroll}>
      <div className={css.role}>
        {role.name}
        <small className={css.roleSub}>{role.post}</small>
      </div>
      {groups.map(group => <section key={group.group}>
        <div className={css.section}>{t(GROUP_TITLE_KEYS[group.group])}</div>
        {group.pages.map((page) => {
          const label = labelOf(page)
          const active = page.id === activeId
          return <button
            key={page.id}
            type="button"
            className={active ? `${css.nav} ${css.navActive}` : css.nav}
            title={label}
            aria-current={active ? 'page' : undefined}
            data-portal-nav={page.id}
            onClick={() => { navigate(page.path) }}
          >
            <V6Icon name={pageIconOf(page.id)} />
            <span className={css.navLabel}>{label}</span>
          </button>
        })}
      </section>)}
    </div>
    <div className={css.footer}>
      <button
        type="button"
        className={css.fold}
        title={foldLabel}
        aria-label={foldLabel}
        onClick={onToggle}
      >
        <V6Icon name="menu" />
        <span className={css.navLabel}>{foldLabel}</span>
      </button>
      <button
        type="button"
        className={css.account}
        title={t('logout')}
        data-portal-account={displayName}
        onClick={onLogout}
      >
        <span className={css.avatar}>{role.name.slice(0, 1)}</span>
        <span className={css.accountText}>
          <b className={css.accountName}>{displayName}</b>
          <small className={css.accountSub}>{t('accountSubtitle')}</small>
        </span>
      </button>
    </div>
  </aside>
}
