/**
 * HTTP API client (docs/architecture.md §1, roadmap R04).
 *
 * - access token lives only in module memory (not in localStorage);
 * - 401 -> single-flight refresh (one inflight promise for all parallel
 *   requests) -> one retry of original request; repeated 401 -> logout+redirect;
 * - network error on GET -> one automatic retry;
 * - optional AbortSignal + default 30s timeout; caller aborts surface as
 *   ABORTED, timeouts as NETWORK, and neither expires the session.
 */
import { tGlobal } from '@/i18n'
import type { AccessTokenResponse, ApiErrorBody } from './types'

export const API_BASE = '/api/v1'
const DEFAULT_TIMEOUT_MS = 30_000

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, string[]>

  constructor(status: number, code: string, message: string, details?: Record<string, string[]>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }

  static network(message?: string): ApiError {
    return new ApiError(0, 'NETWORK', message ?? tGlobal('errors.serverUnavailable'))
  }

  static aborted(message?: string): ApiError {
    return new ApiError(0, 'ABORTED', message ?? tGlobal('errors.network'))
  }

  static badResponse(status = 200): ApiError {
    return new ApiError(status, 'BAD_RESPONSE', tGlobal('errors.serverError', { status }))
  }
}

export interface UploadProgress {
  loaded: number
  total: number
  /** 0..100, or 0 if total is unknown. */
  percent: number
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** JSON object (serialized) or FormData for multipart requests. */
  body?: unknown
  /** Add Authorization: Bearer (default true). */
  auth?: boolean
  query?: Record<string, string | number | boolean | null | undefined>
  headers?: Record<string, string>
  /** Request body upload progress (multipart). Enables XHR transport. */
  onUploadProgress?: (progress: UploadProgress) => void
  /** Caller abort; combined with the default request timeout. */
  signal?: AbortSignal
  /** Override default 30s timeout; `false` disables the timeout. */
  timeoutMs?: number | false
}

/* ------------------------------------------------------------------ */
/* Token and callbacks (registered by store - no circular imports)   */
/* ------------------------------------------------------------------ */

let accessToken: string | null = null

export function setAccessToken(token: string | null): void {
  accessToken = token
  if (token !== null) {
    // New token - next expiry is allowed to notify once again.
    sessionExpiredNotified = false
  }
}

export function getAccessToken(): string | null {
  return accessToken
}

let unauthorizedHandler: (() => void) | null = null

/** Repeated 401 after refresh -> store does logout + redirect + toast. */
export function setOnUnauthorized(handler: () => void): void {
  unauthorizedHandler = handler
}

/**
 * Spam protection: N parallel requests failing with same 401 must
 * call unauthorizedHandler exactly once.
 */
let sessionExpiredNotified = false

let tokenRefreshedHandler: ((data: AccessTokenResponse) => void) | null = null

/** Successful refresh -> store updates user/token. */
export function setOnTokenRefreshed(handler: (data: AccessTokenResponse) => void): void {
  tokenRefreshedHandler = handler
}

/* ------------------------------------------------------------------ */
/* Abort / timeout helpers                                             */
/* ------------------------------------------------------------------ */

function isAbortError(error: unknown): boolean {
  if (error instanceof ApiError) return error.code === 'ABORTED'
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

function mergeSignals(signals: AbortSignal[]): AbortSignal | undefined {
  const active = signals.filter(Boolean)
  if (active.length === 0) return undefined
  if (active.length === 1) return active[0]
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any(active)
  }

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort()
      return controller.signal
    }
    signal.addEventListener('abort', onAbort, { once: true })
  }
  return controller.signal
}

function createTimeoutSignal(ms: number): { signal: AbortSignal; clear: () => void } {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    const signal = AbortSignal.timeout(ms)
    return { signal, clear: () => undefined }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  }
}

/* ------------------------------------------------------------------ */
/* Single-flight refresh                                               */
/* ------------------------------------------------------------------ */

let refreshInflight: Promise<boolean> | null = null

function refreshSession(): Promise<boolean> {
  if (refreshInflight === null) {
    refreshInflight = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) {
          return false
        }
        const data = (await res.json()) as AccessTokenResponse
        if (!data || typeof data.accessToken !== 'string' || !data.accessToken) {
          return false
        }
        setAccessToken(data.accessToken)
        tokenRefreshedHandler?.(data)

        return true
      } catch {
        return false
      } finally {
        refreshInflight = null
      }
    })()
  }

  return refreshInflight
}

/* ------------------------------------------------------------------ */
/* Request                                                             */
/* ------------------------------------------------------------------ */

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return execute<T>(path, options, true)
}

async function execute<T>(
  path: string,
  options: RequestOptions,
  allowRefresh: boolean
): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
  let body: BodyInit | undefined

  if (options.body !== undefined) {
    if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
      body = options.body
      // Content-Type for FormData is set by browser (with boundary).
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }
  }

  if (options.auth !== false && accessToken !== null) {
    headers['Authorization'] = `Bearer ${accessToken}`
  }

  const url = buildUrl(path, options.query)
  const timeoutMs = options.timeoutMs === false ? 0 : (options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const timeout = timeoutMs > 0 ? createTimeoutSignal(timeoutMs) : null
  const signal = mergeSignals(
    [options.signal, timeout?.signal].filter((value): value is AbortSignal => value != null)
  )

  let res: Response
  try {
    res = options.onUploadProgress
      ? await xhrRequest(url, method, headers, body, options.onUploadProgress, signal)
      : await fetchWithNetworkRetry(url, method, headers, body, signal)
  } catch (error) {
    if (isAbortError(error)) {
      throw ApiError.aborted()
    }
    throw ApiError.network()
  } finally {
    timeout?.clear()
  }

  if (res.status === 401 && options.auth !== false) {
    if (allowRefresh && (await refreshSession())) {
      // One retry after successful refresh.
      return execute<T>(path, options, false)
    }

    setAccessToken(null)
    if (!sessionExpiredNotified) {
      sessionExpiredNotified = true
      unauthorizedHandler?.()
    }
    throw await toApiError(res)
  }

  if (!res.ok) {
    throw await toApiError(res)
  }

  if (res.status === 204 || res.status === 205) {
    return undefined as T
  }

  const text = await res.text()
  if (text === '') {
    return undefined as T
  }

  try {
    return JSON.parse(text) as T
  } catch {
    throw ApiError.badResponse(res.status)
  }
}

function xhrRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body: BodyInit | undefined,
  onUploadProgress: (progress: UploadProgress) => void,
  signal?: AbortSignal
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, url)
    xhr.withCredentials = true
    xhr.responseType = 'text'

    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value)
    }

    const onAbort = () => {
      xhr.abort()
      reject(new DOMException('Aborted', 'AbortError'))
    }

    if (signal) {
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable ? event.total : 0
      const loaded = event.loaded
      const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0
      onUploadProgress({ loaded, total, percent })
    }

    xhr.onerror = () => reject(new Error('Network error'))
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'))
    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort)
      const responseHeaders = new Headers()
      const rawHeaders = xhr.getAllResponseHeaders()
      if (rawHeaders) {
        for (const line of rawHeaders.trim().split(/[\r\n]+/)) {
          const idx = line.indexOf(': ')
          if (idx > 0) responseHeaders.set(line.slice(0, idx), line.slice(idx + 2))
        }
      }
      resolve(
        new Response(xhr.responseText, {
          status: xhr.status,
          statusText: xhr.statusText,
          headers: responseHeaders,
        })
      )
    }

    xhr.send((body as XMLHttpRequestBodyInit | null | undefined) ?? null)
  })
}

/** GET requests are retried once on network error (not on abort). */
async function fetchWithNetworkRetry(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: BodyInit,
  signal?: AbortSignal
): Promise<Response> {
  const init: RequestInit = { method, headers, credentials: 'same-origin' }
  if (body !== undefined) {
    init.body = body
  }
  if (signal) {
    init.signal = signal
  }

  try {
    return await fetch(url, init)
  } catch (error) {
    if (isAbortError(error) || method !== 'GET') {
      throw error
    }

    return await fetch(url, init)
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  let code = 'HTTP_' + res.status
  let message = tGlobal('errors.serverError', { status: res.status })
  let details: Record<string, string[]> | undefined

  try {
    const data = (await res.json()) as ApiErrorBody
    if (data?.error?.code) {
      code = data.error.code
      message = data.error.message || message
      details = data.error.details
    }
  } catch {
    // Non-JSON body (e.g. HTML from proxy) - keep default.
  }

  return new ApiError(res.status, code, message, details)
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | null | undefined>
): string {
  const url = `${API_BASE}${path}`
  if (!query) {
    return url
  }

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) {
      params.set(key, String(value))
    }
  }

  const qs = params.toString()

  return qs === '' ? url : `${url}?${qs}`
}
