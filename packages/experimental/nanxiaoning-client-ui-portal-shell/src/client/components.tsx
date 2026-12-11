/**
 * Minimal React components registered into the official sidebar/main slots.
 *
 * The bundle ships no static business pages; `PlaceholderPage` exists so a
 * plugin (and the H1-4 acceptance test) can prove the registration chain end
 * to end. Icons degrade to the label's first character when a descriptor
 * supplies none.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { MouseEvent, ReactNode } from 'react'
import { createElement } from 'react'
import type { PortalPageDescriptor, PortalPageProps } from '@nanxiaoning/dsh-portal-contract/types'
import type { PortalTranslate } from './locales.ts'
import css from './BrandName.module.css'

/** Props supplied to the sidebar brand occupant. */
export interface BrandNameProps {
  /** Value of `config.productName`. */
  readonly productName: string
  /** Second brand line, resolved from the `portal.v6` dictionary. */
  readonly subtitle: string
}

/**
 * Render the configured product name over its subtitle in
 * `sidebar.brand.name`, matching the reference prototype's two-line brand.
 * @param props - product name and subtitle.
 * @returns the brand block.
 */
export function BrandName({ productName, subtitle }: BrandNameProps): ReactNode {
  return createElement(
    'span',
    { 'data-portal-brand': productName, className: css.brand },
    createElement('b', { className: css.name }, productName),
    createElement('small', { className: css.subtitle }, subtitle),
  )
}

/** Props supplied to one `sidebar.panellist` icon. */
export interface PortalMenuIconProps {
  readonly page: PortalPageDescriptor
  readonly onOpen: () => void
  readonly active?: boolean
}

/**
 * Render one portal menu entry and route its click through `portalNav.open`.
 *
 * The official sidebar selects `options.id` itself; stopping propagation here
 * lets a page whose `panelId` differs from its `id` (e.g. the assistant page
 * reusing `conversation`) keep a single navigation path.
 *
 * @param props - page, open callback, active flag.
 * @returns the menu glyph.
 */
export function PortalMenuIcon({ page, onOpen, active }: PortalMenuIconProps): ReactNode {
  const handleClick = (event: MouseEvent<HTMLSpanElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    onOpen()
  }
  const activeAttribute = active === true ? { 'data-active': 'true' } : {}
  const icon = page.icon
  const glyph = typeof icon === 'function'
    ? createElement(icon as (props: { size: number; active: boolean }) => ReactNode, { size: 16, active: active === true })
    : page.labelKey.slice(0, 1).toUpperCase()
  return createElement(
    'span',
    {
      ...activeAttribute,
      'data-portal-menu': page.id,
      'aria-hidden': true,
      onClick: handleClick,
    },
    glyph,
  )
}

/** Props supplied to the sidebar footer identity action. */
export interface AuthFooterProps {
  readonly displayName: string
  readonly roles: readonly string[]
  readonly onLogout: () => void
}

/**
 * Render the signed-in identity and roles in `sidebar.footer.action`.
 * @param props - identity and logout callback.
 * @returns the footer button.
 */
export function AuthFooter({ displayName, roles, onLogout }: AuthFooterProps): ReactNode {
  const label = roles.length === 0 ? displayName : `${displayName} (${roles.join(', ')})`
  const handleClick = (): void => {
    onLogout()
  }
  return createElement(
    'button',
    { type: 'button', 'data-portal-auth': displayName, onClick: handleClick },
    label,
  )
}

/** Props supplied to the 403/404 status panel. */
export interface PortalStatusPageProps {
  readonly title: string
  readonly detail: string
}

/** Props supplied to one status route panel. */
export interface StatusPageProps {
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
}

/**
 * Render a status panel for unknown or forbidden routes.
 * @param props - status title and detail.
 * @returns the status main element.
 */
export function PortalStatusPage({ title, detail }: PortalStatusPageProps): ReactNode {
  return createElement(
    'main',
    { 'data-portal-status': title },
    createElement('h1', null, title),
    createElement('p', null, detail),
  )
}

/**
 * Render the 403 panel shown when the principal may not open a route.
 * @param props - translator.
 * @returns the forbidden status page.
 */
export function ForbiddenPage({ t }: StatusPageProps): ReactNode {
  return PortalStatusPage({ title: t('statusForbiddenTitle'), detail: t('statusForbiddenDetail') })
}

/**
 * Render the 404 panel shown for an unknown route.
 * @param props - translator.
 * @returns the not-found status page.
 */
export function NotFoundPage({ t }: StatusPageProps): ReactNode {
  return PortalStatusPage({ title: t('statusNotFoundTitle'), detail: t('statusNotFoundDetail') })
}

/**
 * Render a page title in the `main` slot. This is the H1-4 acceptance page and
 * the unit-test fixture for registration arguments.
 * @param props - page descriptor and injected navigation fields.
 * @returns the page main element.
 */
export function PlaceholderPage({ page }: PortalPageProps): ReactNode {
  return createElement(
    'main',
    { 'data-portal-page': page.id },
    createElement('h1', null, page.labelKey),
  )
}
