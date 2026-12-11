/**
 * HTTP client for the server-side capability plaza API.
 *
 * The server answers every endpoint with the LEAF `AjaxResponse` envelope
 * (`{ appcode, code, data, map, msg }`). `appcode === '0'` means success and
 * `data` carries the payload; anything else is a business failure whose `msg`
 * is the reason shown to the user. Transport failures (network, CORS, 5xx)
 * surface as {@link CapabilityApiError} with a `kind` so the UI can tell
 * "server said no" apart from "server unreachable".
 *
 * The caller's identity travels in two headers — `X-User-Id` and
 * `X-User-Roles` — because the server has no session of its own yet (PRD
 * OP-02). The server's CORS policy allows exactly these headers.
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza/client
 */

/** Envelope shape returned by every capability-plaza endpoint. */
interface AjaxResponse<Value> {
  readonly appcode: string
  readonly code: string
  readonly data: Value
  readonly map: Record<string, unknown>
  readonly msg: string
}

/** Why a call failed. */
export type CapabilityApiErrorKind = 'business' | 'unauthorized' | 'forbidden' | 'transport'

/** A failed capability-plaza call. */
export class CapabilityApiError extends Error {
  /** Failure category, for UI branching. */
  readonly kind: CapabilityApiErrorKind
  /** HTTP status, when a response arrived. */
  readonly status?: number

  constructor(kind: CapabilityApiErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'CapabilityApiError'
    this.kind = kind
    if (status !== undefined) this.status = status
  }
}

/** Who the request speaks for. */
export interface CapabilityCaller {
  /** Stable user identity, sent as `X-User-Id`. */
  readonly userId: string
  /** Role codes, sent comma-joined as `X-User-Roles`. */
  readonly roles: readonly string[]
}

/** One business capability as the portal sees it. */
export interface CapabilityItem {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly description?: string | null
  readonly bizDomain?: string | null
  readonly status: 'ENABLED' | 'DISABLED'
}

/** Subscription state returned by subscribe/unsubscribe. */
export interface SubscriptionState {
  readonly capabilityCode: string
  readonly status: 'SUBSCRIBED' | 'CANCELLED'
}

/** Result of a use-intake call. */
export interface UseResult {
  readonly accepted: boolean
  readonly taskId: string
}

/** One shared-skill catalog entry (metadata only; never the body). */
export interface SharedSkillItem {
  readonly id: string
  readonly code: string
  readonly version: string
  readonly name: string
  readonly description?: string | null
  readonly contentRef: string
  readonly contentDigest?: string | null
  readonly reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
  readonly publishScope: string
  readonly provider?: string | null
  readonly changeNote?: string | null
}

/** One shared-skill install record for the signed-in caller. */
export interface SharedSkillInstallItem {
  readonly id: string
  readonly principalId: string
  readonly principalRole?: string | null
  readonly code: string
  readonly name: string
  readonly version: string
  readonly contentRef?: string | null
  readonly contentDigest?: string | null
  readonly installTime: number
}

/** Options for {@link CapabilityApi}. */
export interface CapabilityApiOptions {
  /** Base URL, e.g. `http://10.100.136.215:30372` (no trailing slash). */
  readonly baseUrl: string
  /** Supplies the caller per request, so a re-login is picked up live. */
  readonly caller: () => CapabilityCaller | undefined
  /** Fetch implementation; defaults to the global one. */
  readonly fetchImpl?: typeof fetch
}

/** Server-side capability plaza client. */
export class CapabilityApi {
  private readonly baseUrl: string
  private readonly caller: () => CapabilityCaller | undefined
  private readonly fetchImpl: typeof fetch

  constructor(options: CapabilityApiOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.caller = options.caller
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  }

  /** Visible capabilities for the caller's roles. */
  visible(): Promise<CapabilityItem[]> {
    return this.post<CapabilityItem[]>('/capability/portal/visible', {})
  }

  /** Subscribed capabilities, including ones since disabled. */
  my(): Promise<CapabilityItem[]> {
    return this.post<CapabilityItem[]>('/capability/portal/my', {})
  }

  /** Subscribe to one capability (idempotent). */
  subscribe(capabilityCode: string): Promise<SubscriptionState> {
    return this.post<SubscriptionState>('/capability/portal/subscribe', { capabilityCode })
  }

  /** Unsubscribe from one capability (idempotent). */
  unsubscribe(capabilityCode: string): Promise<SubscriptionState> {
    return this.post<SubscriptionState>('/capability/portal/unsubscribe', { capabilityCode })
  }

  /** Use a capability: validate constraints, then accept a task. */
  use(capabilityCode: string, businessIds: readonly string[] = [], instruction?: string): Promise<UseResult> {
    return this.post<UseResult>('/capability/portal/use', {
      capabilityCode,
      ...(businessIds.length === 0 ? {} : { businessIds }),
      ...(instruction === undefined ? {} : { instruction }),
    })
  }

  /** Approved shared skills in the caller's publish scope. */
  sharedCatalog(): Promise<SharedSkillItem[]> {
    return this.post<SharedSkillItem[]>('/shared-skill/portal/catalog', {})
  }

  /** Shared skills the caller has installed. */
  installed(): Promise<SharedSkillInstallItem[]> {
    return this.post<SharedSkillInstallItem[]>('/shared-skill/portal/installed', {})
  }

  /** Install an approved shared skill (idempotent). */
  install(code: string, version?: string): Promise<SharedSkillInstallItem> {
    return this.post<SharedSkillInstallItem>('/shared-skill/portal/install', {
      code,
      ...(version === undefined ? {} : { version }),
    })
  }

  /**
   * POST one endpoint and unwrap the envelope.
   * @param path - absolute path beginning with `/`.
   * @param body - JSON body.
   * @returns the envelope's `data`.
   * @throws CapabilityApiError on transport failure, missing identity, or `appcode !== '0'`.
   */
  private async post<Value>(path: string, body: unknown): Promise<Value> {
    const caller = this.caller()
    if (caller === undefined || caller.userId === '') {
      throw new CapabilityApiError('unauthorized', '尚未登录，无法调用服务端能力')
    }

    let response: Response
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': caller.userId,
          'X-User-Roles': caller.roles.join(','),
        },
        body: JSON.stringify(body),
      })
    } catch (cause) {
      throw new CapabilityApiError('transport', `无法连接服务端：${messageOf(cause)}`)
    }

    if (response.status === 401) {
      throw new CapabilityApiError('unauthorized', '未提供调用方身份（X-User-Id）', 401)
    }
    if (response.status === 403) {
      throw new CapabilityApiError('forbidden', await readMessage(response) || '无权访问该接口', 403)
    }

    let envelope: AjaxResponse<Value>
    try {
      envelope = (await response.json()) as AjaxResponse<Value>
    } catch (cause) {
      throw new CapabilityApiError('transport', `响应不是合法 JSON：${messageOf(cause)}`, response.status)
    }

    if (envelope.appcode !== '0') {
      throw new CapabilityApiError('business', envelope.msg === '' ? '服务端拒绝了该操作' : envelope.msg, response.status)
    }
    return envelope.data
  }
}

/**
 * Best-effort read of an error envelope's message.
 * @param response - a response that failed.
 * @returns the message, or an empty string when unreadable.
 */
async function readMessage(response: Response): Promise<string> {
  try {
    const parsed = (await response.json()) as { msg?: unknown }
    return typeof parsed.msg === 'string' ? parsed.msg : ''
  } catch {
    return ''
  }
}

/**
 * Render an unknown thrown value as a message.
 * @param cause - anything thrown.
 * @returns the message text.
 */
function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
