/**
 * notify-hub external send API client used by the DSH plugin.
 * Contains no DSH imports so validation and transport behavior can be tested alone.
 */

export const DEFAULTS = Object.freeze({
  baseUrl: '',
  sendKey: '',
  timeoutSeconds: 25,
  maxRetries: 2,
})

export const TIMEOUT_SECONDS = Object.freeze({ min: 5, max: 300, default: 25 })
export const MAX_RETRIES = Object.freeze({ min: 0, max: 5, default: 2 })
export const SEVERITIES = Object.freeze(['info', 'warning', 'critical'])
export const NOTIFICATION_STATUSES = Object.freeze(['success', 'partial', 'failed', 'skipped', 'processing'])
export const DELIVERY_STATUSES = Object.freeze(['pending', 'success', 'failed', 'skipped'])

export const MAX_TITLE_RUNES = 200
export const MAX_CONTENT_RUNES = 100_000
export const MAX_METADATA_BYTES = 64 * 1024
export const MAX_IDEMPOTENCY_KEY_RUNES = 200
export const MAX_SEND_KEY_CHARS = 4096

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_RETRY_AFTER_MS = 30_000
const MAX_ERROR_MESSAGE_CHARS = 500
const MAX_ERROR_CODE_CHARS = 100
const MAX_DELIVERY_ERROR_CHARS = 1000
const MAX_DELIVERY_REASON_CHARS = 200
const MAX_NETWORK_DETAIL_CHARS = 200

export class NotifyHubClientError extends Error {
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'NotifyHubClientError'
    this.code = code
    this.upstreamStatus = options.upstreamStatus
    this.upstreamCode = options.upstreamCode
    this.retryAfterMs = options.retryAfterMs
    this.retryable = options.retryable === true
  }
}

export class NotifyHubInputError extends Error {
  constructor(violations) {
    super(violations.join('; '))
    this.name = 'NotifyHubInputError'
    this.violations = violations
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldValue(field, fallback) {
  if (field === undefined || field === null) return fallback
  if (typeof field === 'object' && typeof field.get === 'function') return field.get() ?? fallback
  return field
}

function configError(message) {
  return new NotifyHubClientError('NOTIFY_HUB_CONFIG', message)
}

function notConfigured(message) {
  return new NotifyHubClientError('NOTIFY_HUB_NOT_CONFIGURED', message)
}

function invalidResponse(message, status) {
  return new NotifyHubClientError('NOTIFY_HUB_INVALID_RESPONSE', message, { upstreamStatus: status })
}

export function redactSecret(text, secret) {
  const value = String(text ?? '')
  if (typeof secret !== 'string' || secret === '') return value
  return value.split(secret).join('***')
}

function truncate(value, maxChars) {
  const text = String(value)
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}...`
}

function sanitizedCause(error, message, secret, maxChars = MAX_ERROR_MESSAGE_CHARS) {
  const safe = new Error(truncate(redactSecret(message, secret), maxChars))
  if (error && typeof error === 'object') {
    if (typeof error.name === 'string' && error.name !== '') safe.name = error.name
    if (typeof error.stack === 'string') safe.stack = redactSecret(error.stack, secret)
  }
  return safe
}

function runeCount(value) {
  return [...value].length
}

function hasControlCharacters(value) {
  return /[\u0000-\u001f\u007f]/.test(value)
}

function isLoopbackHostname(hostname) {
  let host = String(hostname).toLowerCase()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (host === 'localhost' || host === '::1') return true
  if (/^127(?:\.\d{1,3}){3}$/.test(host)) return true
  if (host === '::ffff:7f00:1') return true
  if (/^::ffff:127(?:\.\d{1,3}){3}$/.test(host)) return true
  return false
}

/**
 * Normalize a configured notify-hub base address to `<origin><prefix>/api/v1`.
 * HTTPS is required except for loopback development hosts.
 * @param {string} value - origin or `/api/v1` base URL entered by the user.
 * @returns {string} normalized API base URL without a trailing slash.
 */
export function normalizeBaseUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw configError('notify-hub base URL is not configured. Set it in the DSH Plugins page.')
  }
  const trimmed = value.trim()
  let url
  try {
    url = new URL(trimmed)
  } catch {
    throw configError('notify-hub base URL must be a valid absolute URL.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw configError('notify-hub base URL must use https:// (http:// is allowed only for loopback hosts).')
  }
  if (url.username !== '' || url.password !== '') {
    throw configError('notify-hub base URL must not contain credentials.')
  }
  if (url.search !== '' || url.hash !== '') {
    throw configError('notify-hub base URL must not contain a query string or fragment.')
  }
  if (url.protocol === 'http:' && !isLoopbackHostname(url.hostname)) {
    throw configError('notify-hub base URL must use https:// (http:// is allowed only for loopback hosts).')
  }

  let path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  if (path === '') path = ''
  if (path.endsWith('/notifications') || path.endsWith('/send/channels')) {
    throw configError('notify-hub base URL must be the server origin or end with /api/v1, not an endpoint path.')
  }
  if (!path.endsWith('/api/v1')) path = `${path}/api/v1`
  return `${url.origin}${path}`
}

function readRawConfig(config) {
  const source = isRecord(config) ? config : {}
  return {
    baseUrl: fieldValue(source.baseUrl, DEFAULTS.baseUrl),
    sendKey: fieldValue(source.sendKey, DEFAULTS.sendKey),
    timeoutSeconds: fieldValue(source.timeoutSeconds, DEFAULTS.timeoutSeconds),
    maxRetries: fieldValue(source.maxRetries, DEFAULTS.maxRetries),
  }
}

/**
 * Best-effort read of the configured send key for redacting unexpected errors.
 * Never throws and never validates; only string values are returned.
 * @param {object} config - plugin Config.
 * @returns {string} trimmed key, or '' when unavailable.
 */
export function readConfiguredSendKey(config) {
  try {
    const source = isRecord(config) ? config : {}
    const value = fieldValue(source.sendKey, '')
    return typeof value === 'string' ? value.trim() : ''
  } catch {
    return ''
  }
}

/**
 * Read and validate a live plugin Config snapshot.
 * @param {object} config - plugin Config (may contain volatile getters).
 * @returns {{baseUrl: string, sendKey: string, timeoutMs: number, maxRetries: number}}
 */
export function resolveClientConfig(config) {
  const raw = readRawConfig(config)

  if (raw.baseUrl !== '' && typeof raw.baseUrl !== 'string') {
    throw configError('notify-hub base URL must be a string.')
  }
  if (raw.sendKey !== '' && typeof raw.sendKey !== 'string') {
    throw configError('notify-hub send key must be a string.')
  }
  const timeoutSeconds = raw.timeoutSeconds === undefined ? DEFAULTS.timeoutSeconds : raw.timeoutSeconds
  if (!Number.isInteger(timeoutSeconds)
    || timeoutSeconds < TIMEOUT_SECONDS.min
    || timeoutSeconds > TIMEOUT_SECONDS.max) {
    throw configError(`notify-hub timeoutSeconds must be an integer from ${TIMEOUT_SECONDS.min} to ${TIMEOUT_SECONDS.max}.`)
  }
  const maxRetries = raw.maxRetries === undefined ? DEFAULTS.maxRetries : raw.maxRetries
  if (!Number.isInteger(maxRetries) || maxRetries < MAX_RETRIES.min || maxRetries > MAX_RETRIES.max) {
    throw configError(`notify-hub maxRetries must be an integer from ${MAX_RETRIES.min} to ${MAX_RETRIES.max}.`)
  }

  const rawBaseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : ''
  const sendKey = typeof raw.sendKey === 'string' ? raw.sendKey.trim() : ''
  if (rawBaseUrl === '' && sendKey === '') {
    throw notConfigured('notify-hub is not configured. Set the base URL and send key in the DSH Plugins page.')
  }
  if (rawBaseUrl === '') {
    throw notConfigured('notify-hub base URL is not configured. Set it in the DSH Plugins page.')
  }
  if (sendKey === '') {
    throw notConfigured('notify-hub send key is not configured. Set it in the DSH Plugins page.')
  }
  if (sendKey.length > MAX_SEND_KEY_CHARS) {
    throw configError(`notify-hub send key must be at most ${MAX_SEND_KEY_CHARS} characters.`)
  }
  if (hasControlCharacters(sendKey)) {
    throw configError('notify-hub send key contains control characters.')
  }

  return {
    baseUrl: normalizeBaseUrl(rawBaseUrl),
    sendKey,
    timeoutMs: timeoutSeconds * 1000,
    maxRetries,
  }
}

/**
 * Validate and normalize a notification submission before it is sent.
 * The resulting request never contains a `channels` field.
 * @param {object} input - title, content, severity, optional metadata and idempotencyKey.
 * @returns {{payload: {title: string, content: string, severity: string, metadata?: object}, idempotencyKey?: string}}
 */
export function prepareSendInput(input) {
  const source = isRecord(input) ? input : {}
  const violations = []

  if (source.channels !== undefined) {
    violations.push('channels is not allowed; notify-hub routes notifications through the send key task route')
  }

  const title = typeof source.title === 'string' ? source.title.trim() : ''
  if (title === '') violations.push('title must be a non-empty string')
  else if (runeCount(title) > MAX_TITLE_RUNES) violations.push(`title must be at most ${MAX_TITLE_RUNES} characters`)

  const content = typeof source.content === 'string' ? source.content : ''
  if (typeof source.content !== 'string' || content.trim() === '') {
    violations.push('content must be a non-empty string')
  } else if (runeCount(content) > MAX_CONTENT_RUNES) {
    violations.push(`content must be at most ${MAX_CONTENT_RUNES} characters`)
  }

  const severity = source.severity
  if (!SEVERITIES.includes(severity)) {
    violations.push(`severity must be one of ${SEVERITIES.join(', ')}`)
  }

  let metadata
  if (source.metadata !== undefined) {
    if (!isRecord(source.metadata)) {
      violations.push('metadata must be a JSON object')
    } else {
      try {
        const encoded = JSON.stringify(source.metadata)
        if (encoded === undefined) violations.push('metadata must be a JSON object')
        else if (Buffer.byteLength(encoded, 'utf8') > MAX_METADATA_BYTES) {
          violations.push(`metadata must be at most ${MAX_METADATA_BYTES} bytes`)
        } else {
          metadata = source.metadata
        }
      } catch {
        violations.push('metadata must be JSON-serializable')
      }
    }
  }

  let idempotencyKey
  if (source.idempotencyKey !== undefined) {
    if (typeof source.idempotencyKey !== 'string') {
      violations.push('idempotencyKey must be a string')
    } else {
      const key = source.idempotencyKey.trim()
      if (key === '') violations.push('idempotencyKey must not be empty')
      else if (runeCount(key) > MAX_IDEMPOTENCY_KEY_RUNES) {
        violations.push(`idempotencyKey must be at most ${MAX_IDEMPOTENCY_KEY_RUNES} characters`)
      } else if (hasControlCharacters(key)) {
        violations.push('idempotencyKey must not contain control characters')
      } else {
        idempotencyKey = key
      }
    }
  }

  if (violations.length > 0) throw new NotifyHubInputError(violations)

  const payload = { title, content, severity }
  if (metadata !== undefined) payload.metadata = metadata
  return { payload, ...(idempotencyKey === undefined ? {} : { idempotencyKey }) }
}

function parseUpstreamError(text, secret) {
  try {
    const body = JSON.parse(text)
    if (!isRecord(body) || !isRecord(body.error)) return { code: undefined, message: undefined }
    const code = typeof body.error.code === 'string'
      ? truncate(redactSecret(body.error.code.trim(), secret), MAX_ERROR_CODE_CHARS)
      : undefined
    const message = typeof body.error.message === 'string'
      ? truncate(redactSecret(body.error.message.trim(), secret), MAX_ERROR_MESSAGE_CHARS)
      : undefined
    return { code: code || undefined, message: message || undefined }
  } catch {
    return { code: undefined, message: undefined }
  }
}

function httpStatusError(status, text, headers, secret) {
  const upstream = parseUpstreamError(text, secret)
  const details = []
  if (upstream.code) details.push(`code=${upstream.code}`)
  if (upstream.message) details.push(upstream.message)
  const message = `notify-hub returned HTTP ${status}${details.length ? ` (${details.join(': ')})` : ''}`

  let code
  if (status === 408) code = 'NOTIFY_HUB_TIMEOUT'
  else if (status === 401) code = 'NOTIFY_HUB_UNAUTHORIZED'
  else if (status === 403) code = 'NOTIFY_HUB_FORBIDDEN'
  else if (status === 404) code = 'NOTIFY_HUB_NOT_FOUND'
  else if (status === 409) code = 'NOTIFY_HUB_CONFLICT'
  else if (status === 429) code = 'NOTIFY_HUB_RATE_LIMITED'
  else if (status >= 500) code = 'NOTIFY_HUB_UNAVAILABLE'
  else code = 'NOTIFY_HUB_BAD_REQUEST'

  const retryable = status === 408 || status === 429 || (status >= 500 && status <= 599)
  const retryAfterMs = retryable ? parseRetryAfter(headers?.get?.('retry-after')) : undefined
  return new NotifyHubClientError(code, truncate(message, MAX_ERROR_MESSAGE_CHARS), {
    upstreamStatus: status,
    upstreamCode: upstream.code,
    retryable,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  })
}

/**
 * Parse an HTTP Retry-After header (delta seconds or HTTP date) into a bounded delay.
 * @param {string | null | undefined} value - header value.
 * @param {number} now - current epoch milliseconds.
 * @returns {number | undefined} delay in milliseconds, capped at 30 seconds.
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    if (!Number.isFinite(seconds)) return undefined
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS)
  }
  // Reject bare numbers (including negatives/fractions) that Date.parse would
  // otherwise interpret as years; HTTP dates always start with a weekday name.
  if (!/^[A-Za-z]{3}/.test(trimmed)) return undefined
  const at = Date.parse(trimmed)
  if (!Number.isFinite(at)) return undefined
  return Math.max(0, Math.min(at - now, MAX_RETRY_AFTER_MS))
}

function abortError(signal) {
  if (signal && signal.reason !== undefined) return signal.reason
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal))
      return
    }
    let timer
    const onAbort = () => {
      clearTimeout(timer)
      cleanup()
      reject(abortError(signal))
    }
    const cleanup = () => signal?.removeEventListener('abort', onAbort)
    timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function readResponseText(response) {
  const declared = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    try {
      await response.body?.cancel?.()
    } catch {}
    throw invalidResponse(`notify-hub response exceeded ${MAX_RESPONSE_BYTES} bytes`, response.status)
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
      throw invalidResponse(`notify-hub response exceeded ${MAX_RESPONSE_BYTES} bytes`, response.status)
    }
    return text
  }

  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      total += chunk.byteLength
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {})
        throw invalidResponse(`notify-hub response exceeded ${MAX_RESPONSE_BYTES} bytes`, response.status)
      }
      chunks.push(chunk)
    }
  } finally {
    reader.releaseLock?.()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

async function fetchResponse({ url, init, timeoutMs, signal, fetchImpl, secret, timeoutLabel }) {
  if (signal?.aborted) throw abortError(signal)
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onAbort = () => controller.abort(signal.reason)
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
      redirect: 'manual',
    })
    const text = await readResponseText(response)
    if (signal?.aborted) throw abortError(signal)
    if (timedOut) {
      throw new NotifyHubClientError(
        'NOTIFY_HUB_TIMEOUT',
        `notify-hub request timed out after ${timeoutLabel}.`,
        { retryable: true },
      )
    }
    return { response, text }
  } catch (error) {
    if (signal?.aborted) throw abortError(signal)
    if (error instanceof NotifyHubClientError) throw error
    if (timedOut) {
      throw new NotifyHubClientError(
        'NOTIFY_HUB_TIMEOUT',
        `notify-hub request timed out after ${timeoutLabel}.`,
        {
          cause: sanitizedCause(error, error?.message ?? 'request timed out', secret, MAX_NETWORK_DETAIL_CHARS),
          retryable: true,
        },
      )
    }
    const detail = truncate(redactSecret(error?.message ?? 'network request failed', secret), MAX_NETWORK_DETAIL_CHARS)
    throw new NotifyHubClientError(
      'NOTIFY_HUB_NETWORK',
      `Could not reach notify-hub: ${detail}`,
      { cause: sanitizedCause(error, detail, secret, MAX_NETWORK_DETAIL_CHARS), retryable: true },
    )
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function retryDelay(error, attempt, random) {
  if (typeof error.retryAfterMs === 'number') return error.retryAfterMs
  const base = Math.min(1000 * 2 ** attempt, MAX_RETRY_AFTER_MS)
  const jitter = Math.floor((typeof random === 'function' ? random() : Math.random()) * 250)
  return Math.min(base + jitter, MAX_RETRY_AFTER_MS)
}

async function withRetries(operation, { maxRetries, signal, sleep, random }) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation(attempt)
    } catch (error) {
      const retryable = error instanceof NotifyHubClientError && error.retryable
      if (!retryable || attempt >= maxRetries) throw error
      if (signal?.aborted) throw abortError(signal)
      await sleep(retryDelay(error, attempt, random), signal)
    }
  }
}

function safeToken(value, secret, maxChars = 200) {
  return truncate(redactSecret(value, secret), maxChars)
}

function parseNotificationResponse(data, secret) {
  if (!isRecord(data)) throw invalidResponse('notify-hub returned a non-object notification response')
  if (typeof data.id !== 'string' || data.id.trim() === '') {
    throw invalidResponse('notify-hub notification response is missing a valid id')
  }
  if (!NOTIFICATION_STATUSES.includes(data.status)) {
    throw invalidResponse(`notify-hub notification response has an unknown status: ${safeToken(String(data.status), secret, MAX_ERROR_CODE_CHARS)}`)
  }
  if (!SEVERITIES.includes(data.severity)) {
    throw invalidResponse(`notify-hub notification response has an unknown severity: ${safeToken(String(data.severity), secret, MAX_ERROR_CODE_CHARS)}`)
  }
  if (!Array.isArray(data.deliveries)) {
    throw invalidResponse('notify-hub notification response is missing deliveries')
  }

  const deliveries = data.deliveries.map((delivery, index) => {
    if (!isRecord(delivery)) {
      throw invalidResponse(`notify-hub delivery ${index} is not an object`)
    }
    if (typeof delivery.channel_id !== 'string' || typeof delivery.channel_name !== 'string'
      || typeof delivery.channel_type !== 'string') {
      throw invalidResponse(`notify-hub delivery ${index} is missing channel fields`)
    }
    if (!DELIVERY_STATUSES.includes(delivery.status)) {
      throw invalidResponse(`notify-hub delivery ${index} has an unknown status: ${safeToken(String(delivery.status), secret, MAX_ERROR_CODE_CHARS)}`)
    }
    const normalized = {
      channelId: safeToken(delivery.channel_id, secret),
      channelName: safeToken(delivery.channel_name, secret),
      channelType: safeToken(delivery.channel_type, secret, 100),
      status: delivery.status,
    }
    if (typeof delivery.skip_reason === 'string' && delivery.skip_reason !== '') {
      normalized.skipReason = safeToken(delivery.skip_reason, secret, MAX_DELIVERY_REASON_CHARS)
    }
    if (typeof delivery.error === 'string' && delivery.error !== '') {
      normalized.error = safeToken(delivery.error, secret, MAX_DELIVERY_ERROR_CHARS)
    }
    return normalized
  })

  const counts = { success: 0, failed: 0, skipped: 0, pending: 0 }
  for (const delivery of deliveries) counts[delivery.status] += 1

  const result = {
    id: safeToken(data.id, secret),
    status: data.status,
    severity: data.severity,
    deliveries,
    counts,
  }
  if (typeof data.route_id === 'string' && data.route_id !== '') {
    result.routeId = safeToken(data.route_id, secret)
  }
  if (typeof data.route_name === 'string' && data.route_name !== '') {
    result.routeName = safeToken(data.route_name, secret)
  }
  return result
}

function parseChannelsResponse(data, secret) {
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw invalidResponse('notify-hub channels response is missing an items array')
  }
  return data.items.map((item, index) => {
    if (!isRecord(item)) throw invalidResponse(`notify-hub channel ${index} is not an object`)
    if (typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.type !== 'string') {
      throw invalidResponse(`notify-hub channel ${index} is missing id, name, or type`)
    }
    if (!SEVERITIES.includes(item.min_severity)) {
      throw invalidResponse(`notify-hub channel ${index} has an unknown min_severity: ${safeToken(String(item.min_severity), secret, MAX_ERROR_CODE_CHARS)}`)
    }
    return {
      id: safeToken(item.id, secret),
      name: safeToken(item.name, secret),
      type: safeToken(item.type, secret, 100),
      minSeverity: item.min_severity,
    }
  })
}

function classifyNonSuccess(response, text, secret, expectedStatus) {
  const status = response.status
  if (status >= 300 && status < 400) {
    throw new NotifyHubClientError(
      'NOTIFY_HUB_REDIRECT_BLOCKED',
      `notify-hub responded with redirect HTTP ${status}; redirects are not allowed. Configure the final HTTPS base URL.`,
      { upstreamStatus: status },
    )
  }
  if (status >= 200 && status < 300) {
    throw invalidResponse(`notify-hub returned HTTP ${status} instead of ${expectedStatus}`, status)
  }
  throw httpStatusError(status, text, response.headers, secret)
}

/**
 * Send one notification using the notify-hub send-key API.
 * @param {{baseUrl: string, sendKey: string, timeoutMs: number, maxRetries: number}} resolvedConfig
 * @param {{payload: object, idempotencyKey?: string}} prepared - output of prepareSendInput.
 * @param {{signal?: AbortSignal, fetch?: Function, sleep?: Function, random?: Function}} options
 */
export async function sendNotification(resolvedConfig, prepared, options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    throw new NotifyHubClientError('NOTIFY_HUB_NETWORK', 'No fetch implementation is available.', { retryable: true })
  }
  const sleep = options.sleep ?? defaultSleep
  const random = options.random ?? Math.random
  const signal = options.signal
  const body = JSON.stringify(prepared.payload)
  const headers = {
    accept: 'application/json',
    'content-type': 'application/json',
    'X-API-Key': resolvedConfig.sendKey,
  }
  if (prepared.idempotencyKey) headers['Idempotency-Key'] = prepared.idempotencyKey
  const url = `${resolvedConfig.baseUrl}/notifications`

  return withRetries(async () => {
    const { response, text } = await fetchResponse({
      url,
      init: { method: 'POST', headers, body },
      timeoutMs: resolvedConfig.timeoutMs,
      signal,
      fetchImpl,
      secret: resolvedConfig.sendKey,
      timeoutLabel: `${resolvedConfig.timeoutMs / 1000}s`,
    })
    if (response.status !== 201) {
      classifyNonSuccess(response, text, resolvedConfig.sendKey, 201)
    }
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw invalidResponse('notify-hub returned invalid JSON for an accepted notification', response.status)
    }
    const result = parseNotificationResponse(data, resolvedConfig.sendKey)
    return {
      ...result,
      ...(prepared.idempotencyKey === undefined ? {} : { idempotencyKey: prepared.idempotencyKey }),
    }
  }, {
    maxRetries: resolvedConfig.maxRetries,
    signal,
    sleep,
    random,
  })
}

/**
 * List the enabled channels available to the configured send key's route.
 * @param {{baseUrl: string, sendKey: string, timeoutMs: number, maxRetries: number}} resolvedConfig
 * @param {{signal?: AbortSignal, fetch?: Function, sleep?: Function, random?: Function}} options
 * @returns {Promise<{items: Array<{id: string, name: string, type: string, minSeverity: string}>}>}
 */
export async function listChannels(resolvedConfig, options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    throw new NotifyHubClientError('NOTIFY_HUB_NETWORK', 'No fetch implementation is available.', { retryable: true })
  }
  const sleep = options.sleep ?? defaultSleep
  const random = options.random ?? Math.random
  const signal = options.signal
  const url = `${resolvedConfig.baseUrl}/send/channels`

  return withRetries(async () => {
    const { response, text } = await fetchResponse({
      url,
      init: {
        method: 'GET',
        headers: { accept: 'application/json', 'X-API-Key': resolvedConfig.sendKey },
      },
      timeoutMs: resolvedConfig.timeoutMs,
      signal,
      fetchImpl,
      secret: resolvedConfig.sendKey,
      timeoutLabel: `${resolvedConfig.timeoutMs / 1000}s`,
    })
    if (response.status !== 200) {
      classifyNonSuccess(response, text, resolvedConfig.sendKey, 200)
    }
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw invalidResponse('notify-hub returned invalid JSON for the channel list', response.status)
    }
    return { items: parseChannelsResponse(data, resolvedConfig.sendKey) }
  }, {
    maxRetries: resolvedConfig.maxRetries,
    signal,
    sleep,
    random,
  })
}
