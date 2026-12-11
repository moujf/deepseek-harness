import { describe, expect, it } from 'vitest'
import type { RoleId } from '@nanxiaoning/dsh-portal-contract/types'
import {
  DEMO_ENVIRONMENT_KEYS,
  DEMO_ROLES,
  DEMO_STATE_KEYS,
  DEMO_TASK_TABS,
  demoToneOf,
  resolveDemoRole,
  roleIdentityOf,
} from '../src/client/demo-data.ts'
import type { DemoTaskState } from '../src/client/demo-data.ts'
import { zh } from '../src/client/locales.ts'
import type { PortalTranslate } from '../src/client/locales.ts'
import { principal } from './fakes.client.ts'

const t: PortalTranslate = key => zh[key]

const ROLES: readonly RoleId[] = ['clerk', 'review', 'risk', 'leader', 'it']

describe('demoToneOf', () => {
  it('maps the prototype tones', () => {
    expect(demoToneOf('done')).toBe('green')
    expect(demoToneOf('running')).toBe('blue')
    expect(demoToneOf('failed')).toBe('red')
    expect(demoToneOf('plan')).toBe('amber')
  })
})

describe('resolveDemoRole', () => {
  it('follows the principal first role', () => {
    expect(resolveDemoRole(['risk', 'clerk'])).toBe('risk')
  })

  it('falls back to the case handler without roles', () => {
    expect(resolveDemoRole([])).toBe('clerk')
  })
})

describe('roleIdentityOf', () => {
  it('resolves the signed-in role name and post', () => {
    expect(roleIdentityOf(principal([], ['leader']), t)).toEqual({
      name: zh.roleLeader,
      post: zh.roleLeaderSub,
    })
  })

  it('resolves the case handler while anonymous', () => {
    expect(roleIdentityOf(undefined, t)).toEqual({
      name: zh.roleClerk,
      post: zh.roleClerkSub,
    })
  })
})

describe('demo content', () => {
  it('gives every role four statistics, three objects, and three tasks', () => {
    for (const role of ROLES) {
      const data = DEMO_ROLES[role]
      expect(data.stats).toHaveLength(4)
      expect(data.objects).toHaveLength(3)
      expect(data.tasks).toHaveLength(3)
      expect(data.stats.map(stat => stat.icon)).toEqual(['grid', 'clock', 'shield', 'check'])
    }
  })

  it('resolves every task state and environment to a dictionary key', () => {
    const states: readonly DemoTaskState[] = [
      'plan', 'running', 'paused', 'export', 'review', 'confirm', 'done', 'cancelled', 'failed',
    ]
    for (const state of states) expect(DEMO_STATE_KEYS[state]).toBeTypeOf('string')
    for (const environment of ['local', 'server', 'hybrid'] as const) {
      expect(DEMO_ENVIRONMENT_KEYS[environment]).toBeTypeOf('string')
    }
    expect(DEMO_TASK_TABS.map(tab => tab.id)).toEqual(['all', 'local', 'server', 'hybrid'])
  })
})
