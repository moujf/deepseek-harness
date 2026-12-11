/**
 * My capabilities page: the capabilities this principal subscribed to.
 *
 * The server returns subscribed capabilities even when they have since been
 * disabled, so the page can keep offering "unsubscribe" — without that, a
 * disabled capability would silently strand the subscription record.
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza/client
 */

import type { ReactNode } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { CapabilityApi, CapabilityItem } from './api.ts'
import { CapabilityApiError } from './api.ts'
import css from './Capability.module.css'
import type { CapabilityTranslate } from './locales.ts'
import { ActionButton, Badge, PageFooter, PageHeader, Panel } from './ui.tsx'

/** Dependencies of the "my capabilities" page. */
export interface MyCapabilitiesPageDeps {
  readonly api: CapabilityApi
  readonly t: CapabilityTranslate
  /** Route back to the plaza. */
  readonly openCapabilities: () => void
}

/** Load state of the subscribed list. */
type Loaded =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly items: readonly CapabilityItem[] }
  | { readonly kind: 'error'; readonly message: string }

/**
 * Render the "my capabilities" page.
 * @param deps - API client, translator, and cross-page navigation.
 * @returns the page component.
 */
export function createMyCapabilitiesPage(deps: MyCapabilitiesPageDeps) {
  return function MyCapabilitiesPage(): ReactNode {
    return <MyCapabilitiesContent {...deps} />
  }
}

/**
 * "My capabilities" body.
 * @param deps - API client, translator, and cross-page navigation.
 * @returns the page content.
 */
function MyCapabilitiesContent({ api, t, openCapabilities }: MyCapabilitiesPageDeps): ReactNode {
  const [state, setState] = useState<Loaded>({ kind: 'loading' })
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState<string | undefined>(undefined)

  const reload = useCallback(async () => {
    setState({ kind: 'loading' })
    try {
      const items = await api.my()
      setState({ kind: 'ready', items })
    } catch (cause) {
      setState({ kind: 'error', message: describe(cause, t) })
    }
  }, [api, t])

  useEffect(() => {
    void reload()
  }, [reload])

  const unsubscribe = async (item: CapabilityItem): Promise<void> => {
    setBusy(item.code)
    setNotice(undefined)
    try {
      await api.unsubscribe(item.code)
      setNotice(t('unsubscribedNotice'))
      await reload()
    } catch (cause) {
      setNotice(describe(cause, t))
    } finally {
      setBusy(undefined)
    }
  }

  return <main className={css.page} data-portal-page="mycaps">
    <PageHeader title={t('pageMycapsTitle')} subtitle={t('pageMycapsSubtitle')} />

    <div className={css.tabs}>
      <span className={css.spacer} />
      <ActionButton label={t('actionDiscover')} onClick={openCapabilities} />
    </div>

    {notice === undefined ? null : <div className={css.notice}>{notice}</div>}

    <Panel
      title={t('panelServer')}
      action={<span className={css.badges}>
        <Badge tone="grey">{state.kind === 'ready'
          ? `${state.items.length}`
          : t('loading')}</Badge>
      </span>}
    >
      {renderBody(state, busy, t, item => void unsubscribe(item))}
    </Panel>

    <PageFooter text={t('pageMycapsSubtitle')} />
  </main>
}

/**
 * Render the subscribed cards, the loading line, or the empty state.
 * @param state - load state.
 * @param busy - capability code whose action is in flight.
 * @param t - translator.
 * @param onUnsubscribe - unsubscribe callback.
 * @returns the zone body.
 */
function renderBody(
  state: Loaded,
  busy: string | undefined,
  t: CapabilityTranslate,
  onUnsubscribe: (item: CapabilityItem) => void,
): ReactNode {
  if (state.kind === 'loading') return <p className={css.empty}>{t('loading')}</p>
  if (state.kind === 'error') return <p className={css.alert}>{state.message}</p>
  if (state.items.length === 0) return <p className={css.empty}>{t('emptyNoSubscription')}</p>

  return <div className={css.grid}>
    {state.items.map((item) => {
      const disabled = item.status === 'DISABLED'
      return <article key={item.code} className={css.card}>
        <div className={css.cardRow}>
          <span className={css.ico} aria-hidden="true">◎</span>
          <div>
            <div className={css.cardTitle}>{item.name}</div>
            <p className={css.cardDesc}>{item.description ?? item.code}</p>
          </div>
        </div>
        <div className={css.badges}>
          <Badge tone="blue">{t('badgeServer')}</Badge>
          {disabled ? <Badge tone="grey">{t('badgeDisabled')}</Badge> : null}
        </div>
        <div className={css.actions}>
          <ActionButton
            label={t('actionUnsubscribe')}
            disabled={busy === item.code}
            onClick={() => onUnsubscribe(item)}
          />
        </div>
      </article>
    })}
  </div>
}

/**
 * Turn a thrown value into a user-facing message.
 * @param cause - anything thrown by the API client.
 * @param t - translator.
 * @returns the message to show.
 */
function describe(cause: unknown, t: CapabilityTranslate): string {
  if (cause instanceof CapabilityApiError) {
    if (cause.kind === 'unauthorized') return t('errorUnauthorized')
    if (cause.kind === 'forbidden') return t('errorForbidden')
    if (cause.kind === 'transport') return t('errorTransport')
    return cause.message
  }
  return cause instanceof Error ? cause.message : String(cause)
}
