// @vitest-environment jsdom
/**
 * Login gate DOM behaviour: the overlay covers every unauthenticated state,
 * disables the form while the session is being restored or a login is in
 * flight, explains the known refusal codes, and disappears once authenticated.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { AuthPrincipal, SessionToken, UserId } from '@nanxiaoning/dsh-portal-contract/types'
import type { EnterpriseAuthRemote } from '../src/client/portal-auth.ts'
import { PortalAuthService } from '../src/client/portal-auth.ts'
import type { SessionStorageLike } from '../src/client/session.ts'
import { mountLoginGate } from '../src/client/gate.ts'
import type { LoginGateHandle } from '../src/client/gate.ts'

const NOW = Date.UTC(2026, 0, 1, 0, 0, 0)
const handles: LoginGateHandle[] = []

class MemoryStorage implements SessionStorageLike {
  private readonly values = new Map<string, string>()
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
  removeItem(key: string): void { this.values.delete(key) }
}

class FakeRemote implements EnterpriseAuthRemote {
  readonly login = vi.fn<EnterpriseAuthRemote['login']>()
  readonly currentUser = vi.fn<EnterpriseAuthRemote['currentUser']>()
  readonly logout = vi.fn<EnterpriseAuthRemote['logout']>()
}

function principal(): AuthPrincipal {
  return {
    userId: 'user-1' as UserId,
    username: 'clerk1',
    displayName: '经办一号',
    roles: ['clerk'],
    permissions: ['portal.enter', 'personal.use'],
    expiresAt: new Date(NOW + 60_000).toISOString(),
  }
}

function ok<T>(value: T): RemoteResult<T> {
  return { ok: true, value }
}

function failed(code: string, message: string): RemoteResult<never> {
  return { ok: false, error: new RemoteError(code as never, message, {} as never) }
}

function setup() {
  const remote = new FakeRemote()
  const storage = new MemoryStorage()
  const auth = new PortalAuthService({ remote, sessionStorage: storage, now: () => NOW })
  return { auth, remote, storage }
}

function mount(auth: PortalAuthService): void {
  handles.push(mountLoginGate({ auth, document }))
}

function root(): HTMLElement {
  const element = document.getElementById('portal-login-gate')
  if (element === null) throw new Error('login gate not mounted')
  return element
}

function input(name: string): HTMLInputElement {
  const element = document.querySelector<HTMLInputElement>(`#portal-login-gate input[name="${name}"]`)
  if (element === null) throw new Error(`missing input ${name}`)
  return element
}

function submitButton(): HTMLButtonElement {
  const element = document.querySelector<HTMLButtonElement>('#portal-login-gate button[type="submit"]')
  if (element === null) throw new Error('missing submit button')
  return element
}

function submit(): void {
  const form = document.querySelector<HTMLFormElement>('#portal-login-gate form')
  if (form === null) throw new Error('missing form')
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

afterEach(() => {
  for (const handle of handles.splice(0)) handle.dispose()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('login gate', () => {
  it('shows a disabled form while the stored session is being verified', async () => {
    const { auth, remote } = setup()
    remote.currentUser.mockResolvedValue(ok(principal()))
    mount(auth)
    expect(root().style.display).toBe('flex')
    expect(root().dataset.status).toBe('bootstrapping')
    expect(submitButton().disabled).toBe(true)
    expect(submitButton().textContent).toBe('正在验证会话…')
    await auth.start()
    expect(root().dataset.status).toBe('anonymous')
    expect(submitButton().disabled).toBe(false)
    expect(submitButton().textContent).toBe('登录')
  })

  it('hides itself after a successful login', async () => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    mount(auth)
    await auth.start()
    input('username').value = 'clerk1'
    input('password').value = 'secret'
    submit()
    await vi.waitFor(() => { expect(root().style.display).toBe('none') })
    expect(auth.state.getSnapshot().status).toBe('authenticated')
    expect(input('password').value).toBe('')
  })

  it('disables the form while a login is in flight', async () => {
    const { auth, remote } = setup()
    const pending = Promise.withResolvers<RemoteResult<{ token: SessionToken; principal: AuthPrincipal }>>()
    remote.login.mockReturnValue(pending.promise)
    mount(auth)
    await auth.start()
    submit()
    await vi.waitFor(() => { expect(submitButton().textContent).toBe('登录中…') })
    expect(submitButton().disabled).toBe(true)
    pending.resolve(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    await vi.waitFor(() => { expect(root().style.display).toBe('none') })
  })

  it.each([
    ['auth/invalid-credentials', '用户名或密码错误'],
    ['auth/user-disabled', '账号已停用，请联系管理员'],
    ['auth/forbidden', '无权访问（403）'],
  ])('explains a refused login (%s)', async (code, copy) => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(failed(code, 'refused'))
    mount(auth)
    await auth.start()
    submit()
    await vi.waitFor(() => {
      const alert = document.querySelector('#portal-login-gate [role="alert"]')
      expect(alert?.textContent).toBe(copy)
    })
    expect(root().style.display).toBe('flex')
  })

  it('renders the boot error state and keeps the form available', async () => {
    const { auth, remote, storage } = setup()
    storage.setItem('nx.session', 'token-dead')
    remote.currentUser.mockResolvedValue(failed('gateway/internal', 'host exploded'))
    mount(auth)
    await auth.start()
    expect(root().dataset.status).toBe('error')
    expect(document.querySelector('#portal-login-gate [role="alert"]')?.textContent)
      .toBe('登录服务异常：host exploded')
    expect(submitButton().disabled).toBe(false)
  })

  it('mounts hidden when the session is already authenticated', async () => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    await auth.login('clerk1', 'secret')
    mount(auth)
    expect(root().style.display).toBe('none')
  })

  it('removes the overlay and stops following state on dispose', async () => {
    const { auth, remote } = setup()
    remote.login.mockResolvedValue(ok({ token: 'token-live' as SessionToken, principal: principal() }))
    mount(auth)
    await auth.start()
    handles.pop()?.dispose()
    expect(document.getElementById('portal-login-gate')).toBeNull()
    await auth.login('clerk1', 'secret')
    expect(document.getElementById('portal-login-gate')).toBeNull()
  })
})
