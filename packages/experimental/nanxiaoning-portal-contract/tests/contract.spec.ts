import { describe, expect, it } from 'vitest'
import * as contract from '../src/index.ts'

describe('portal contract constants', () => {
  it('defines the five portal roles in the documented order', () => {
    expect(contract.PORTAL_ROLES).toEqual(['clerk', 'review', 'risk', 'leader', 'it'])
  })

  it('defines the seventeen permissions in the documented order', () => {
    expect(contract.PORTAL_PERMISSIONS).toEqual([
      'portal.enter',
      'personal.use',
      'agent.read',
      'agent.create',
      'agent.write',
      'agent.publish',
      'tool.read',
      'tool.manage',
      'mcp.read',
      'mcp.manage',
      'mcp.probe',
      'skill.read',
      'model.view',
      'session.read.own',
      'session.read.all',
      'admin.view',
      'audit.read',
    ])
  })

  it('lists every remote error code from the interface contract exactly once', () => {
    expect(contract.PORTAL_ERROR_CODES).toEqual([
      'auth/invalid-credentials',
      'auth/unauthenticated',
      'auth/expired',
      'auth/user-disabled',
      'auth/forbidden',
      'agent-registry/not-found',
      'agent-registry/duplicate-name',
      'agent-registry/version-conflict',
      'agent-registry/invalid-transition',
      'agent-registry/invalid-input',
      'tool-catalog/not-found',
      'tool-catalog/duplicate-name',
      'tool-catalog/official-readonly',
      'tool-catalog/invalid-input',
      'mcp-governance/not-found',
      'mcp-governance/duplicate-name',
      'mcp-governance/name-taken',
      'mcp-governance/name-immutable',
      'mcp-governance/invalid-entry',
      'mcp-governance/registration-failed',
      'mcp-governance/probe-failed',
      'mcp-governance/credential-missing',
      'personal-store/not-found',
      'personal-store/quota-exceeded',
      'personal-store/invalid-kind',
      'gateway/bad-request',
      'gateway/cancelled',
      'gateway/internal',
    ])
    expect(new Set(contract.PORTAL_ERROR_CODES).size).toBe(contract.PORTAL_ERROR_CODES.length)
  })

  it('stays a pure contract package with no plugin activation entry', () => {
    expect(Object.keys(contract)).not.toContain('apply')
    expect(Object.keys(contract)).not.toContain('default')
  })
})
