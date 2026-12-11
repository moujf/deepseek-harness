/**
 * Capability plaza page: the server-side public business capabilities plus the
 * approved shared-skill catalog.
 *
 * The page mirrors the V6 prototype's three zones — business capabilities,
 * personal skills, shared skills — but only the first and third have a server
 * side, so this page renders those two. Personal skills stay in the personal
 * workspace plugin.
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza/client
 */

import type { ReactNode } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { CapabilityApi, CapabilityItem, SharedSkillInstallItem, SharedSkillItem } from './api.ts'
import { CapabilityApiError } from './api.ts'
import css from './Capability.module.css'
import type { CapabilityTranslate } from './locales.ts'
import { fill } from './locales.ts'
import { ActionButton, Badge, PageFooter, PageHeader, Panel } from './ui.tsx'

/** Which zone the tab strip shows. */
type Tab = 'all' | 'server' | 'shared'

/** Dependencies of the plaza page. */
export interface CapabilitiesPageDeps {
  readonly api: CapabilityApi
  readonly t: CapabilityTranslate
  /** Route to the "my capabilities" page. */
  readonly openMyCapabilities: () => void
}

/** Load state shared by both server-backed zones. */
interface Loaded<Value> {
  readonly kind: 'loading' | 'ready' | 'error'
  readonly value?: Value
  readonly message?: string
}

/**
 * Render the capability plaza page.
 * @param deps - API client, translator, and cross-page navigation.
 * @returns the page component.
 */
export function createCapabilitiesPage(deps: CapabilitiesPageDeps) {
  return function CapabilitiesPage(): ReactNode {
    return <CapabilitiesContent {...deps} />
  }
}

/**
 * Plaza page body.
 * @param deps - API client, translator, and cross-page navigation.
 * @returns the page content.
 */
function CapabilitiesContent({ api, t, openMyCapabilities }: CapabilitiesPageDeps): ReactNode {
  const [tab, setTab] = useState<Tab>('all')
  const [capabilities, setCapabilities] = useState<Loaded<CapabilityItem[]>>({ kind: 'loading' })
  const [myCodes, setMyCodes] = useState<ReadonlySet<string>>(new Set())
  const [shared, setShared] = useState<Loaded<SharedSkillItem[]>>({ kind: 'loading' })
  const [installedCodes, setInstalledCodes] = useState<ReadonlySet<string>>(new Set())
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState<string | undefined>(undefined)

  const reloadCapabilities = useCallback(async () => {
    setCapabilities({ kind: 'loading' })
    try {
      const [visible, mine] = await Promise.all([api.visible(), api.my()])
      setCapabilities({ kind: 'ready', value: visible })
      setMyCodes(new Set(mine.map(item => item.code)))
    } catch (cause) {
      setCapabilities({ kind: 'error', message: describe(cause, t) })
    }
  }, [api, t])

  const reloadShared = useCallback(async () => {
    setShared({ kind: 'loading' })
    try {
      const [catalog, mine] = await Promise.all([api.sharedCatalog(), api.installed()])
      setShared({ kind: 'ready', value: catalog })
      setInstalledCodes(new Set(mine.map((item: SharedSkillInstallItem) => item.code)))
    } catch (cause) {
      setShared({ kind: 'error', message: describe(cause, t) })
    }
  }, [api, t])

  useEffect(() => {
    void reloadCapabilities()
    void reloadShared()
  }, [reloadCapabilities, reloadShared])

  const toggleSubscription = async (item: CapabilityItem): Promise<void> => {
    const subscribed = myCodes.has(item.code)
    setBusy(item.code)
    setNotice(undefined)
    try {
      if (subscribed) await api.unsubscribe(item.code)
      else await api.subscribe(item.code)
      setNotice(subscribed ? t('unsubscribedNotice') : t('subscribedNotice'))
      await reloadCapabilities()
    } catch (cause) {
      setNotice(describe(cause, t))
    } finally {
      setBusy(undefined)
    }
  }

  const useCapability = async (item: CapabilityItem): Promise<void> => {
    setBusy(item.code)
    setNotice(undefined)
    try {
      const result = await api.use(item.code)
      setNotice(fill(t('useAccepted'), { taskId: result.taskId }))
    } catch (cause) {
      setNotice(describe(cause, t))
    } finally {
      setBusy(undefined)
    }
  }

  const installSkill = async (item: SharedSkillItem): Promise<void> => {
    if (installedCodes.has(item.code)) {
      setNotice(t('alreadyInstalled'))
      return
    }
    setBusy(item.code)
    setNotice(undefined)
    try {
      await api.install(item.code, item.version)
      setNotice(fill(t('installedNotice'), { name: item.name }))
      await reloadShared()
    } catch (cause) {
      setNotice(describe(cause, t))
    } finally {
      setBusy(undefined)
    }
  }

  const showServer = tab === 'all' || tab === 'server'
  const showShared = tab === 'all' || tab === 'shared'

  return <main className={css.page} data-portal-page="capabilities">
    <PageHeader title={t('pageCapabilitiesTitle')} subtitle={t('pageCapabilitiesSubtitle')} />

    <div className={css.tabs}>
      <TabButton label={t('tabAll')} active={tab === 'all'} onClick={() => setTab('all')} />
      <TabButton label={t('tabServer')} active={tab === 'server'} onClick={() => setTab('server')} />
      <TabButton label={t('tabShared')} active={tab === 'shared'} onClick={() => setTab('shared')} />
      <span className={css.spacer} />
      <ActionButton label={t('actionMine')} onClick={openMyCapabilities} />
    </div>

    {notice === undefined ? null : <div className={css.notice}>{notice}</div>}

    {showServer
      ? <Panel
        title={t('panelServer')}
        action={<span className={css.badges}>
          <Badge tone="grey">{capabilities.kind === 'ready'
            ? fill(t('countCapabilities'), { n: String(capabilities.value?.length ?? 0) })
            : t('loading')}</Badge>
        </span>}
      >
        <ServerZone state={capabilities} myCodes={myCodes} busy={busy} t={t}
          onToggle={item => void toggleSubscription(item)}
          onUse={item => void useCapability(item)} />
      </Panel>
      : null}

    {showShared
      ? <Panel
        title={t('panelShared')}
        action={<span className={css.badges}>
          <Badge tone="grey">{shared.kind === 'ready'
            ? fill(t('countShared'), { n: String(shared.value?.length ?? 0) })
            : t('loading')}</Badge>
        </span>}
      >
        <SharedZone state={shared} installedCodes={installedCodes} busy={busy} t={t}
          onInstall={item => void installSkill(item)} />
      </Panel>
      : null}

    <PageFooter text={t('pageCapabilitiesSubtitle')} />
  </main>
}

/** One tab pill. */
function TabButton({ label, active, onClick }: {
  readonly label: string
  readonly active: boolean
  readonly onClick: () => void
}): ReactNode {
  return <button
    type="button"
    className={`${css.tab}${active ? ` ${css.tabActive}` : ''}`}
    aria-pressed={active}
    onClick={onClick}
  >{label}</button>
}

/** The business-capability cards. */
function ServerZone({ state, myCodes, busy, t, onToggle, onUse }: {
  readonly state: Loaded<CapabilityItem[]>
  readonly myCodes: ReadonlySet<string>
  readonly busy: string | undefined
  readonly t: CapabilityTranslate
  readonly onToggle: (item: CapabilityItem) => void
  readonly onUse: (item: CapabilityItem) => void
}): ReactNode {
  if (state.kind === 'loading') return <p className={css.empty}>{t('loading')}</p>
  if (state.kind === 'error') return <p className={css.alert}>{state.message}</p>
  const items = state.value ?? []
  if (items.length === 0) return <p className={css.empty}>{t('emptyNoCapability')}</p>

  return <div className={css.grid}>
    {items.map((item) => {
      const subscribed = myCodes.has(item.code)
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
          <Badge tone="grey">{t('badgePost')}</Badge>
          {disabled ? <Badge tone="grey">{t('badgeDisabled')}</Badge> : null}
        </div>
        <div className={css.actions}>
          <ActionButton
            label={subscribed ? t('actionUnsubscribe') : t('actionSubscribe')}
            disabled={busy === item.code}
            onClick={() => onToggle(item)}
          />
          <ActionButton
            label={t('actionUse')}
            primary
            disabled={busy === item.code}
            onClick={() => onUse(item)}
          />
        </div>
      </article>
    })}
  </div>
}

/** The shared-skill cards. */
function SharedZone({ state, installedCodes, busy, t, onInstall }: {
  readonly state: Loaded<SharedSkillItem[]>
  readonly installedCodes: ReadonlySet<string>
  readonly busy: string | undefined
  readonly t: CapabilityTranslate
  readonly onInstall: (item: SharedSkillItem) => void
}): ReactNode {
  if (state.kind === 'loading') return <p className={css.empty}>{t('loading')}</p>
  if (state.kind === 'error') return <p className={css.alert}>{state.message}</p>
  const items = state.value ?? []
  if (items.length === 0) return <p className={css.empty}>{t('emptyNoShared')}</p>

  return <div className={css.grid}>
    {items.map((item) => {
      const installed = installedCodes.has(item.code)
      return <article key={`${item.code}@${item.version}`} className={css.card}>
        <div className={css.cardRow}>
          <span className={css.ico} aria-hidden="true">◇</span>
          <div>
            <div className={css.cardTitle}>{item.name}</div>
            <p className={css.cardDesc}>{item.description ?? item.code} · v{item.version}</p>
          </div>
        </div>
        <div className={css.badges}>
          <Badge tone="blue">{t('badgeLocal')}</Badge>
          {installed ? <Badge tone="green">{t('actionInstalled')}</Badge> : null}
        </div>
        <div className={css.actions}>
          <ActionButton
            label={installed ? t('actionInstalled') : t('actionInstall')}
            disabled={installed || busy === item.code}
            onClick={() => onInstall(item)}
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
