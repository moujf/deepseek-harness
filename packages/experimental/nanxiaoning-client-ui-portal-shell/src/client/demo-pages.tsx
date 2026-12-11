/**
 * The V6 demo pages of this increment: the role overview, the workbench, the
 * task centre, and the placeholder shown by navigation entries whose page is
 * not built yet.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ReactNode } from 'react'
import { useState } from 'react'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import type { DemoBusinessObject, DemoRoleData, DemoTask, DemoTaskEnvironment } from './demo-data.ts'
import { DEMO_ROLES, DEMO_TASK_TABS, resolveDemoRole } from './demo-data.ts'
import type { PortalLocaleKey, PortalTranslate } from './locales.ts'
import css from './Portal.module.css'
import type { PortalPageInjection } from './shell.ts'
import { TaskTable, WorkTable } from './tables.tsx'
import { Panel, PageShell, StatsGrid } from './ui.tsx'
import { V6Icon } from './V6Icon.tsx'

/** Dependencies of the three demo pages. */
export interface DemoPageDeps {
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
}

/** Dependencies of the placeholder page. */
export interface PendingPageDeps {
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
  /** Resolve one page's sidebar label in its own locale namespace. */
  readonly labelOf: (page: PortalPageDescriptor) => string
}

/** Props of a demo page body: dependencies plus the shell's page injection. */
interface DemoPageProps extends DemoPageDeps, PortalPageInjection {}

/** Personal-workspace tiles of the overview, in the prototype's order. */
const PERSONAL_TILES: readonly { readonly path: string; readonly labelKey: PortalLocaleKey }[] = [
  { path: '/personal', labelKey: 'tileWorkspace' },
  { path: '/personal/knowledge', labelKey: 'tileKnowledge' },
  { path: '/personal/skills', labelKey: 'tileSkills' },
  { path: '/personal/runtime', labelKey: 'tileRuntime' },
]

/**
 * Resolve the demo content of the signed-in principal's role.
 * @param principal - authenticated caller, or undefined while anonymous.
 * @returns the role's demo data.
 */
function roleDataOf(principal: AuthPrincipal | undefined): DemoRoleData {
  return DEMO_ROLES[resolveDemoRole(principal?.roles ?? [])]
}

/**
 * Build the tasks agent assistance would create for the given business
 * objects, skipping objects that already have one.
 * @param tasks - tasks that already exist.
 * @param objects - business objects to assist.
 * @returns the tasks to add.
 */
function createAssistTasks(tasks: readonly DemoTask[], objects: readonly DemoBusinessObject[]): readonly DemoTask[] {
  return objects
    .filter(object => !tasks.some(task => task.related.includes(object.id)))
    .map(object => ({ id: `AI-${object.id}`, nameKey: object.nameKey, environment: 'server', state: 'plan', related: [object.id] }))
}

/**
 * Row selection and assistance-task state shared by the home and work pages.
 * @param role - demo content of the signed-in role.
 * @returns selected ids, the combined task list, and the table handlers.
 */
function useWorkState(role: DemoRoleData) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [created, setCreated] = useState<readonly DemoTask[]>([])
  const tasks = [...role.tasks, ...created]

  const toggle = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const assist = (ids: readonly string[]): void => {
    const next = createAssistTasks(tasks, role.objects.filter(object => ids.includes(object.id)))
    if (next.length > 0) setCreated(current => [...current, ...next])
  }
  return { selected, tasks, toggle, assist }
}

/**
 * Create the role overview page.
 * @param deps - translator.
 * @returns the page component.
 */
export function createHomePage(deps: DemoPageDeps) {
  return function HomePage(props: PortalPageInjection): ReactNode {
    return <HomeContent {...deps} {...props} />
  }
}

/**
 * Role overview: statistics, key business, assistant entry, tasks, and the
 * personal workspace shortcuts.
 * @param props - translator and page injection.
 * @returns the page content.
 */
function HomeContent({ t, page, principal, navigate }: DemoPageProps): ReactNode {
  const role = roleDataOf(principal)
  const { selected, tasks, toggle, assist } = useWorkState(role)

  return <PageShell
    pageId={page.id}
    title={t('homeTitle', { role: t(role.nameKey) })}
    subtitle={t('homeSubtitle')}
    t={t}
  >
    <StatsGrid stats={role.stats} t={t} />
    <div className={css.homeGrid}>
      <Panel
        title={t('panelKeyBusiness')}
        action={<button type="button" className={css.panelLink} onClick={() => { navigate('/work') }}>{t('linkWorkbench')}</button>}
      >
        <WorkTable objects={role.objects} tasks={tasks} selected={selected} t={t} onToggle={toggle} onAssist={assist} />
      </Panel>
      <Panel title={t('panelAssistant')}>
        <div className={css.hero}>
          <span className={`${css.icoBox} ${css.icoBoxBig}`}><V6Icon name="bot" /></span>
          <h2 className={css.heroTitle}>{t('assistantHeroTitle')}</h2>
          <p className={css.heroBody}>{t('assistantHeroBody')}</p>
          <button
            type="button"
            className={`${css.btn} ${css.btnPrimary}`}
            onClick={() => { navigate('/assistant') }}
          >{t('startSession')}</button>
        </div>
      </Panel>
      <Panel
        title={t('panelMyTasks')}
        action={<button type="button" className={css.panelLink} onClick={() => { navigate('/tasks') }}>{t('linkAllTasks')}</button>}
      >
        <TaskTable tasks={tasks.slice(0, 4)} showRelated={false} t={t} />
      </Panel>
      <Panel title={t('panelPersonalSpace')}>
        <div className={css.tileGrid}>
          {PERSONAL_TILES.map(tile => <button
            key={tile.path}
            type="button"
            className={css.tile}
            onClick={() => { navigate(tile.path) }}
          >
            <span className={css.icoBox}><V6Icon name="file" /></span>
            <b className={css.tileName}>{t(tile.labelKey)}</b>
          </button>)}
        </div>
      </Panel>
    </div>
  </PageShell>
}

/**
 * Create the workbench page.
 * @param deps - translator.
 * @returns the page component.
 */
export function createWorkPage(deps: DemoPageDeps) {
  return function WorkPage(props: PortalPageInjection): ReactNode {
    return <WorkContent {...deps} {...props} />
  }
}

/**
 * Workbench: the role's statistics above its full business task list.
 * @param props - translator and page injection.
 * @returns the page content.
 */
function WorkContent({ t, page, principal }: DemoPageProps): ReactNode {
  const role = roleDataOf(principal)
  const { selected, tasks, toggle, assist } = useWorkState(role)

  return <PageShell pageId={page.id} title={t('workTitle')} subtitle={t('workSubtitle')} t={t}>
    <StatsGrid stats={role.stats} t={t} />
    <Panel title={t('panelTaskList')}>
      <WorkTable objects={role.objects} tasks={tasks} selected={selected} t={t} onToggle={toggle} onAssist={assist} />
    </Panel>
  </PageShell>
}

/**
 * Create the task centre page.
 * @param deps - translator.
 * @returns the page component.
 */
export function createTasksPage(deps: DemoPageDeps) {
  return function TasksPage(props: PortalPageInjection): ReactNode {
    return <TasksContent {...deps} {...props} />
  }
}

/**
 * Task centre: the role's agent tasks filtered by execution environment.
 * @param props - translator and page injection.
 * @returns the page content.
 */
function TasksContent({ t, page, principal }: DemoPageProps): ReactNode {
  const role = roleDataOf(principal)
  const [tab, setTab] = useState<'all' | DemoTaskEnvironment>('all')
  const tasks = tab === 'all' ? role.tasks : role.tasks.filter(task => task.environment === tab)

  return <PageShell pageId={page.id} title={t('tasksTitle')} subtitle={t('tasksSubtitle')} t={t}>
    <div className={css.tabs}>
      {DEMO_TASK_TABS.map(entry => <button
        key={entry.id}
        type="button"
        className={entry.id === tab ? `${css.btn} ${css.btnPrimary} ${css.btnSmall}` : `${css.btn} ${css.btnSmall}`}
        onClick={() => { setTab(entry.id) }}
      >{t(entry.labelKey)}</button>)}
    </div>
    <Panel title={t('panelMyTaskList')}>
      <TaskTable tasks={tasks} showRelated t={t} />
    </Panel>
  </PageShell>
}

/**
 * Create the placeholder page shown by navigation entries this increment has
 * not built.
 * @param deps - translator and label resolver.
 * @returns the page component.
 */
export function createPendingPage(deps: PendingPageDeps) {
  return function PendingPage({ page }: PortalPageInjection): ReactNode {
    return <PageShell pageId={page.id} title={deps.labelOf(page)} subtitle={deps.t('pendingNote')} t={deps.t} />
  }
}
