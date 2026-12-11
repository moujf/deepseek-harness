/**
 * Behaviour tests for the capability API client: envelope unwrapping, error
 * classification, and the identity headers the server requires.
 */

import { describe, expect, it, vi } from 'vitest'
import { CapabilityApi, CapabilityApiError } from '../src/client/api.ts'
import type { CapabilityCaller } from '../src/client/api.ts'

const CALLER: CapabilityCaller = { userId: 'u-1', roles: ['clerk', 'review'] }

/** Build a fetch stub returning one canned response. */
function fetchReturning(status: number, body: unknown): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })) as unknown as typeof fetch
}

/** Build a client over one stub. */
function clientWith(fetchImpl: typeof fetch, caller: CapabilityCaller | undefined = CALLER): CapabilityApi {
  return new CapabilityApi({ baseUrl: 'http://server.test', caller: () => caller, fetchImpl })
}

describe('CapabilityApi', () => {
  it('unwraps the data of a successful envelope', async () => {
    const api = clientWith(fetchReturning(200, {
      appcode: '0', code: '', msg: '',
      data: [{ id: '1', code: 'pension', name: '养老待遇核定', status: 'ENABLED' }],
      map: {},
    }))

    const items = await api.visible()

    expect(items).toHaveLength(1)
    expect(items[0]?.code).toBe('pension')
  })

  it('sends the caller identity in both headers', async () => {
    const fetchImpl = fetchReturning(200, { appcode: '0', code: '', msg: '', data: [], map: {} })
    const api = clientWith(fetchImpl)

    await api.my()

    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(init.headers).toMatchObject({ 'X-User-Id': 'u-1', 'X-User-Roles': 'clerk,review' })
    expect(init.method).toBe('POST')
  })

  it('raises a business error carrying the server message', async () => {
    const api = clientWith(fetchReturning(200, {
      appcode: '1', code: '', msg: '超出批量限制：单批最多 20 条', data: null, map: {},
    }))

    await expect(api.use('pension')).rejects.toMatchObject({
      kind: 'business',
      message: '超出批量限制：单批最多 20 条',
    })
  })

  it('classifies 401 as unauthorized', async () => {
    const api = clientWith(fetchReturning(401, { appcode: '1', code: '', msg: '', data: null, map: {} }))

    await expect(api.visible()).rejects.toMatchObject({ kind: 'unauthorized' })
  })

  it('classifies 403 as forbidden with the server message', async () => {
    const api = clientWith(fetchReturning(403, {
      appcode: '1', code: '', msg: '需要省端管理员角色', data: null, map: {},
    }))

    await expect(api.visible()).rejects.toMatchObject({
      kind: 'forbidden',
      message: '需要省端管理员角色',
    })
  })

  it('refuses to call without a principal', async () => {
    // Pass an explicit resolver returning undefined: a default parameter would
    // silently fall back to CALLER and never exercise the anonymous path.
    const api = new CapabilityApi({
      baseUrl: 'http://server.test',
      caller: () => undefined,
      fetchImpl: fetchReturning(200, {}),
    })

    await expect(api.visible()).rejects.toMatchObject({ kind: 'unauthorized' })
  })

  it('classifies a network failure as transport', async () => {
    const failing = vi.fn(async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    const api = clientWith(failing)

    const error = await api.visible().catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(CapabilityApiError)
    expect((error as CapabilityApiError).kind).toBe('transport')
  })

  it('omits empty businessIds so the batch check does not fire', async () => {
    const fetchImpl = fetchReturning(200, {
      appcode: '0', code: '', msg: '', data: { accepted: true, taskId: 'T-1' }, map: {},
    })
    const api = clientWith(fetchImpl)

    await api.use('pension')

    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({ capabilityCode: 'pension' })
  })
})
