/**
 * Full-screen login gate mounted on `shell.overlay`.
 *
 * The gate is imperative DOM rather than a React component on purpose: this
 * package must not add a new dependency declaration just to import React, and
 * React is already a platform external at runtime. The slot entry registered
 * by the plugin anchors the gate in the official overlay order; the shared
 * `PortalAuthService` drives every visual transition.
 *
 * Contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §3.5. `anonymous`,
 * `authenticating`, `bootstrapping`, and `error` cover the whole viewport;
 * `authenticated` hides it. No browser API is touched at module load; the
 * document is resolved only when {@link mountLoginGate} is called from `apply`.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client/gate
 */

import type { PortalAuth } from './types.ts'

/** A refused login the gate should explain until the next attempt. */
interface LoginFailure {
  readonly code: string
  readonly message: string
}

/** Options for {@link mountLoginGate}. */
export interface LoginGateOptions {
  /** The shared session service. */
  readonly auth: PortalAuth
  /** Document to mount into; defaults to the ambient browser document. */
  readonly document?: Document
}

/** Handle returned to the plugin fiber. */
export interface LoginGateHandle {
  /** Unsubscribe and remove the overlay. */
  dispose(): void
}

/** Copy shown for each login refusal the Host can return. */
function loginFailureMessage(failure: LoginFailure): string {
  switch (failure.code) {
    case 'auth/invalid-credentials': return '用户名或密码错误'
    case 'auth/user-disabled': return '账号已停用，请联系管理员'
    case 'auth/expired': return '会话已过期，请重新登录'
    case 'auth/forbidden': return '无权访问（403）'
    default: return `登录失败：${failure.message}`
  }
}

/** Resolve the ambient document lazily, inside the plugin's `apply`. */
function requireDocument(): Document {
  const candidate = (globalThis as { readonly document?: Document }).document
  if (candidate === undefined) throw new Error('the portal login gate requires a browser document')
  return candidate
}

/**
 * Mount the login gate as a fixed, full-viewport overlay.
 * @param options - the session service and an optional test document.
 * @returns the handle the plugin disposes with its fiber.
 */
export function mountLoginGate(options: LoginGateOptions): LoginGateHandle {
  const doc = options.document ?? requireDocument()
  const auth = options.auth

  const root = doc.createElement('div')
  root.id = 'portal-login-gate'
  root.dataset.portalLoginGate = 'overlay'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', '企业门户登录')
  Object.assign(root.style, {
    position: 'fixed', inset: '0', zIndex: '2147483647', display: 'flex',
    alignItems: 'center', justifyContent: 'center',
    background: 'rgba(17, 24, 39, 0.72)', backdropFilter: 'blur(2px)',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  } satisfies Partial<CSSStyleDeclaration>)

  const card = doc.createElement('form')
  Object.assign(card.style, {
    width: 'min(360px, calc(100vw - 48px))', boxSizing: 'border-box', padding: '28px',
    borderRadius: '12px', background: '#ffffff', boxShadow: '0 20px 48px rgba(15, 23, 42, 0.35)',
    display: 'flex', flexDirection: 'column', gap: '14px',
  } satisfies Partial<CSSStyleDeclaration>)

  const title = doc.createElement('h1')
  title.textContent = '南小宁'
  Object.assign(title.style, { margin: '0', fontSize: '22px', color: '#0f172a' })

  const subtitle = doc.createElement('p')
  subtitle.textContent = '企业门户登录'
  Object.assign(subtitle.style, { margin: '0 0 4px', fontSize: '13px', color: '#64748b' })

  const username = doc.createElement('input')
  username.type = 'text'
  username.name = 'username'
  username.autocomplete = 'username'
  username.placeholder = '用户名'
  username.setAttribute('aria-label', '用户名')
  Object.assign(username.style, { padding: '9px 11px', fontSize: '14px', border: '1px solid #cbd5e1', borderRadius: '8px' })

  const password = doc.createElement('input')
  password.type = 'password'
  password.name = 'password'
  password.autocomplete = 'current-password'
  password.placeholder = '密码'
  password.setAttribute('aria-label', '密码')
  Object.assign(password.style, { padding: '9px 11px', fontSize: '14px', border: '1px solid #cbd5e1', borderRadius: '8px' })

  const error = doc.createElement('p')
  error.setAttribute('role', 'alert')
  Object.assign(error.style, { minHeight: '18px', margin: '0', fontSize: '13px', color: '#b91c1c' })

  const submit = doc.createElement('button')
  submit.type = 'submit'
  submit.textContent = '登录'
  Object.assign(submit.style, {
    padding: '10px 14px', fontSize: '14px', fontWeight: '600', color: '#ffffff',
    background: '#1d4ed8', border: '0', borderRadius: '8px', cursor: 'pointer',
  })

  card.append(title, subtitle, username, password, error, submit)
  root.append(card)
  doc.body.append(root)

  let lastFailure: LoginFailure | undefined
  let busy = false

  const render = (): void => {
    const state = auth.state.getSnapshot()
    if (state.status === 'authenticated') {
      lastFailure = undefined
      root.style.display = 'none'
      password.value = ''
      return
    }
    root.style.display = 'flex'
    root.dataset.status = state.status
    const pending = state.status === 'bootstrapping' || state.status === 'authenticating'
    username.disabled = pending
    password.disabled = pending
    submit.disabled = pending
    if (state.status === 'bootstrapping') submit.textContent = '正在验证会话…'
    else if (state.status === 'authenticating') submit.textContent = '登录中…'
    else submit.textContent = '登录'
    if (state.status === 'error') error.textContent = `登录服务异常：${state.message}`
    else if (lastFailure !== undefined) error.textContent = loginFailureMessage(lastFailure)
    else error.textContent = ''
  }

  const submitForm = async (): Promise<void> => {
    const state = auth.state.getSnapshot()
    if (busy || state.status === 'bootstrapping' || state.status === 'authenticating') return
    busy = true
    lastFailure = undefined
    try {
      const outcome = await auth.login(username.value.trim(), password.value)
      if (outcome.kind === 'failed') lastFailure = { code: outcome.code, message: outcome.message }
    } finally {
      busy = false
      render()
    }
  }

  const onSubmit = (event: SubmitEvent): void => {
    event.preventDefault()
    void submitForm()
  }
  card.addEventListener('submit', onSubmit)

  const unsubscribe = auth.state.subscribe(render)
  render()

  return {
    dispose: () => {
      unsubscribe()
      card.removeEventListener('submit', onSubmit)
      root.remove()
    },
  }
}
