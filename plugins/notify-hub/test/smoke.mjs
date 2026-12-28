import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { ToolArgsError, validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'
import { apply, Config, inject, name } from '../index.js'
import {
  MAX_CONTENT_RUNES,
  MAX_IDEMPOTENCY_KEY_RUNES,
  MAX_METADATA_BYTES,
  MAX_SEND_KEY_CHARS,
  MAX_TITLE_RUNES,
  NotifyHubClientError,
  NotifyHubInputError,
  SEVERITIES,
  listChannels,
  normalizeBaseUrl,
  parseRetryAfter,
  prepareSendInput,
  readConfiguredSendKey,
  redactSecret,
  resolveClientConfig,
  sendNotification,
} from '../notify-hub-client.js'

const SECRET = 'nh-send-secret-9f3a2b7c'
const BASE_URL = 'https://notify.example.com/api/v1'
const originalFetch = globalThis.fetch

function jsonResponse(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return new Response(text, {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function resolvedConfig(overrides = {}) {
  return {
    baseUrl: BASE_URL,
    sendKey: SECRET,
    timeoutMs: 25_000,
    maxRetries: 0,
    ...overrides,
  }
}

async function rejectionOf(promise) {
  let rejected = false
  let error
  try {
    await promise
  } catch (caught) {
    rejected = true
    error = caught
  }
  assert.equal(rejected, true, 'expected the operation to reject')
  return error
}

function errorChainText(error) {
  const seen = new Set()
  const parts = []
  const visit = (value, depth) => {
    if (value === null || value === undefined || depth > 6) return
    if (typeof value === 'string') {
      parts.push(value)
      return
    }
    if (typeof value !== 'object') return
    if (seen.has(value)) return
    seen.add(value)
    for (const key of ['name', 'code', 'message', 'stack', 'upstreamCode']) {
      if (typeof value[key] === 'string') parts.push(value[key])
    }
    if ('cause' in value) visit(value.cause, depth + 1)
  }
  visit(error, 0)
  return parts.join('\n')
}

async function withGlobalFetch(impl, fn) {
  globalThis.fetch = impl
  try {
    return await fn()
  } finally {
    globalThis.fetch = originalFetch
  }
}

function mountPlugin(config = {}, { withWebServer = false } = {}) {
  const tools = new Map()
  const routes = new Map()
  const injected = []
  const ctx = {
    tools: {
      register(tool) {
        assert.equal(tools.has(tool.name), false, `duplicate tool ${tool.name}`)
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    inject(deps, callback) {
      injected.push([...deps])
      if (!withWebServer) return
      const webCtx = {
        webServer: {
          register(route) {
            assert.equal(routes.has(route.path), false, `duplicate route ${route.path}`)
            routes.set(route.path, route)
            return () => routes.delete(route.path)
          },
        },
        effect(fn, label) {
          assert.equal(typeof label, 'string')
          const dispose = fn()
          assert.equal(typeof dispose, 'function')
          return dispose
        },
      }
      callback(webCtx)
    },
  }
  apply(ctx, config)
  return { tools, routes, injected }
}

function execContext(signal = new AbortController().signal) {
  return { signal }
}

function sendResult(overrides = {}) {
  return {
    id: 'notif-001',
    status: 'partial',
    severity: 'warning',
    route_id: 'route-001',
    route_name: 'ops-route',
    deliveries: [
      {
        channel_id: 'ch-mail',
        channel_name: 'ops-mail',
        channel_type: 'email',
        status: 'success',
      },
      {
        channel_id: 'ch-hook',
        channel_name: 'ops-hook',
        channel_type: 'webhook',
        status: 'failed',
        error: 'HTTP 503 from downstream',
      },
      {
        channel_id: 'ch-im',
        channel_name: 'im-bridge',
        channel_type: 'im_push_bridge',
        status: 'skipped',
        skip_reason: 'severity_below_minimum',
      },
    ],
    ...overrides,
  }
}

function routeRequest(method = 'GET') {
  return { method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }
}

function routeResponse() {
  return {
    destroyed: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(body) {
      this.raw = body
      this.writableEnded = true
      this.body = body ? JSON.parse(body) : undefined
    },
  }
}

// ---------------------------------------------------------------------------
// Client: URL normalization and configuration
// ---------------------------------------------------------------------------
{
  assert.equal(normalizeBaseUrl('https://notify.example.com'), BASE_URL)
  assert.equal(normalizeBaseUrl('  https://notify.example.com/  '), BASE_URL)
  assert.equal(normalizeBaseUrl('https://notify.example.com/api/v1'), BASE_URL)
  assert.equal(normalizeBaseUrl('https://notify.example.com/api/v1/'), BASE_URL)
  assert.equal(normalizeBaseUrl('https://example.com/prefix'), 'https://example.com/prefix/api/v1')
  assert.equal(normalizeBaseUrl('https://example.com/prefix/api/v1/'), 'https://example.com/prefix/api/v1')
  assert.equal(normalizeBaseUrl('http://localhost:8080'), 'http://localhost:8080/api/v1')
  assert.equal(normalizeBaseUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080/api/v1')
  assert.equal(normalizeBaseUrl('http://127.42.0.9:8080'), 'http://127.42.0.9:8080/api/v1')
  assert.equal(normalizeBaseUrl('http://[::1]:8080'), 'http://[::1]:8080/api/v1')

  for (const bad of [
    '',
    '   ',
    'not a url',
    'ftp://notify.example.com',
    'http://notify.example.com',
    'http://localhost.evil.example.com',
    'https://user:pass@notify.example.com',
    'https://notify.example.com/api/v1?x=1',
    'https://notify.example.com/api/v1#frag',
    'https://notify.example.com/notifications',
    'https://notify.example.com/api/v1/notifications',
    'https://notify.example.com/send/channels',
  ]) {
    const error = await rejectionOf(Promise.resolve().then(() => normalizeBaseUrl(bad)))
    assert.ok(error instanceof NotifyHubClientError, `normalizeBaseUrl(${JSON.stringify(bad)})`)
    assert.equal(error.code, 'NOTIFY_HUB_CONFIG')
  }
}

{
  assert.throws(() => resolveClientConfig({}), error => error instanceof NotifyHubClientError && error.code === 'NOTIFY_HUB_NOT_CONFIGURED')
  assert.throws(
    () => resolveClientConfig({ baseUrl: 'https://notify.example.com' }),
    error => error.code === 'NOTIFY_HUB_NOT_CONFIGURED' && /send key/i.test(error.message),
  )
  assert.throws(
    () => resolveClientConfig({ sendKey: SECRET }),
    error => error.code === 'NOTIFY_HUB_NOT_CONFIGURED' && /base URL/i.test(error.message),
  )

  const plain = resolveClientConfig({
    baseUrl: ' https://notify.example.com/ ',
    sendKey: `  ${SECRET}  `,
    timeoutSeconds: 45,
    maxRetries: 1,
  })
  assert.deepEqual(plain, {
    baseUrl: BASE_URL,
    sendKey: SECRET,
    timeoutMs: 45_000,
    maxRetries: 1,
  })

  let live = {
    baseUrl: 'https://notify.example.com',
    sendKey: SECRET,
    timeoutSeconds: 60,
    maxRetries: 3,
  }
  const volatile = resolveClientConfig({
    baseUrl: { get: () => live.baseUrl },
    sendKey: { get: () => live.sendKey },
    timeoutSeconds: { get: () => live.timeoutSeconds },
    maxRetries: { get: () => live.maxRetries },
  })
  assert.deepEqual(volatile, {
    baseUrl: BASE_URL,
    sendKey: SECRET,
    timeoutMs: 60_000,
    maxRetries: 3,
  })
  live = { ...live, maxRetries: 0 }
  assert.equal(resolveClientConfig({
    baseUrl: { get: () => live.baseUrl },
    sendKey: { get: () => live.sendKey },
    timeoutSeconds: { get: () => undefined },
    maxRetries: { get: () => live.maxRetries },
  }).maxRetries, 0)
  assert.equal(resolveClientConfig({
    baseUrl: { get: () => live.baseUrl },
    sendKey: { get: () => live.sendKey },
    timeoutSeconds: { get: () => undefined },
    maxRetries: { get: () => live.maxRetries },
  }).timeoutMs, 25_000)

  const badConfigs = [
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, timeoutSeconds: 4 }, /timeoutSeconds/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, timeoutSeconds: 301 }, /timeoutSeconds/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, timeoutSeconds: 25.5 }, /timeoutSeconds/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, timeoutSeconds: '25' }, /timeoutSeconds/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, maxRetries: -1 }, /maxRetries/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, maxRetries: 6 }, /maxRetries/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, maxRetries: 1.5 }, /maxRetries/],
    [{ baseUrl: 'https://notify.example.com', sendKey: SECRET, maxRetries: '2' }, /maxRetries/],
    [{ baseUrl: 42, sendKey: SECRET }, /base URL must be a string/],
    [{ baseUrl: 'https://notify.example.com', sendKey: 42 }, /send key must be a string/],
    [{ baseUrl: 'https://notify.example.com', sendKey: 'x'.repeat(MAX_SEND_KEY_CHARS + 1) }, /at most/],
    [{ baseUrl: 'https://notify.example.com', sendKey: 'abc\ndef' }, /control characters/],
    [{ baseUrl: 'https://notify.example.com', sendKey: 'abc\tdef' }, /control characters/],
  ]
  for (const [config, pattern] of badConfigs) {
    assert.throws(() => resolveClientConfig(config), error => {
      assert.ok(error instanceof NotifyHubClientError)
      assert.equal(error.code, 'NOTIFY_HUB_CONFIG')
      assert.match(error.message, pattern)
      assert.equal(error.message.includes(SECRET), false)
      return true
    })
  }
  assert.equal(resolveClientConfig({
    baseUrl: 'https://notify.example.com',
    sendKey: 'x'.repeat(MAX_SEND_KEY_CHARS),
  }).sendKey.length, MAX_SEND_KEY_CHARS)

  assert.equal(readConfiguredSendKey({ sendKey: `  ${SECRET}  ` }), SECRET)
  assert.equal(readConfiguredSendKey({ sendKey: { get: () => SECRET } }), SECRET)
  assert.equal(readConfiguredSendKey({ sendKey: 42 }), '')
  assert.equal(readConfiguredSendKey({ sendKey: { get: () => { throw new Error(`read ${SECRET}`) } } }), '')
  assert.equal(readConfiguredSendKey(undefined), '')
}

// ---------------------------------------------------------------------------
// Client: input validation
// ---------------------------------------------------------------------------
{
  const metadata = { service: 'payment', env: 'prod', nested: { order: 123 } }
  const prepared = prepareSendInput({
    title: '  payment failed  ',
    content: ' order 123\nfailed ',
    severity: 'critical',
    metadata,
    idempotencyKey: '  event-123  ',
  })
  assert.deepEqual(prepared, {
    payload: {
      title: 'payment failed',
      content: ' order 123\nfailed ',
      severity: 'critical',
      metadata,
    },
    idempotencyKey: 'event-123',
  })
  assert.equal('channels' in prepared.payload, false)
  assert.deepEqual(prepareSendInput({
    title: 't',
    content: 'c',
    severity: 'info',
  }), { payload: { title: 't', content: 'c', severity: 'info' } })

  // Unicode code point limits, not UTF-16 length.
  assert.equal(prepareSendInput({
    title: '界'.repeat(MAX_TITLE_RUNES),
    content: '😀'.repeat(100),
    severity: 'info',
  }).payload.title.length, MAX_TITLE_RUNES)

  const circular = {}
  circular.self = circular
  const invalidInputs = [
    { title: '   ', content: 'c', severity: 'info' },
    { title: 't'.repeat(MAX_TITLE_RUNES + 1), content: 'c', severity: 'info' },
    { title: 't', content: '   ', severity: 'info' },
    { title: 't', content: 42, severity: 'info' },
    { title: 't', content: 'x'.repeat(MAX_CONTENT_RUNES + 1), severity: 'info' },
    { title: 't', content: 'c', severity: 'fatal' },
    { title: 't', content: 'c' },
    { title: 't', content: 'c', severity: 'info', metadata: [] },
    { title: 't', content: 'c', severity: 'info', metadata: null },
    { title: 't', content: 'c', severity: 'info', metadata: 'text' },
    { title: 't', content: 'c', severity: 'info', metadata: circular },
    { title: 't', content: 'c', severity: 'info', metadata: { blob: 'x'.repeat(MAX_METADATA_BYTES) } },
    { title: 't', content: 'c', severity: 'info', idempotencyKey: '' },
    { title: 't', content: 'c', severity: 'info', idempotencyKey: '   ' },
    { title: 't', content: 'c', severity: 'info', idempotencyKey: 42 },
    { title: 't', content: 'c', severity: 'info', idempotencyKey: 'k'.repeat(MAX_IDEMPOTENCY_KEY_RUNES + 1) },
    { title: 't', content: 'c', severity: 'info', idempotencyKey: 'bad\nkey' },
    { title: 't', content: 'c', severity: 'info', channels: ['ch-1'] },
    { title: 't', content: 'c', severity: 'info', channels: null },
    { title: 't', content: 'c', severity: 'info', channels: [] },
  ]
  for (const input of invalidInputs) {
    assert.throws(() => prepareSendInput(input), error => {
      assert.ok(error instanceof NotifyHubInputError)
      assert.ok(error.violations.length > 0)
      if (input.channels !== undefined) {
        assert.ok(error.violations.some(v => v.includes('channels is not allowed')))
      }
      return true
    })
  }
  assert.equal(prepareSendInput({
    title: 't',
    content: 'x'.repeat(MAX_CONTENT_RUNES),
    severity: 'info',
    metadata: { a: 'b' },
    idempotencyKey: 'k'.repeat(MAX_IDEMPOTENCY_KEY_RUNES),
  }).payload.content.length, MAX_CONTENT_RUNES)
}

// ---------------------------------------------------------------------------
// Client: Retry-After and redaction helpers
// ---------------------------------------------------------------------------
{
  const now = Date.parse('2026-12-28T00:00:00Z')
  assert.equal(parseRetryAfter('3', now), 3000)
  assert.equal(parseRetryAfter(' 0 ', now), 0)
  assert.equal(parseRetryAfter('999', now), 30_000)
  assert.equal(parseRetryAfter('Mon, 28 Dec 2026 00:00:10 GMT', now), 10_000)
  assert.equal(parseRetryAfter('Mon, 28 Dec 2026 00:00:00 GMT', now), 0)
  assert.equal(parseRetryAfter('Sun, 27 Dec 2026 00:00:00 GMT', now), 0)
  assert.equal(parseRetryAfter('garbage', now), undefined)
  assert.equal(parseRetryAfter('-1', now), undefined)
  assert.equal(parseRetryAfter('1.5', now), undefined)
  assert.equal(parseRetryAfter('2026-01-01', now), undefined)
  assert.equal(parseRetryAfter('', now), undefined)
  assert.equal(parseRetryAfter(undefined, now), undefined)

  assert.equal(redactSecret(`key ${SECRET} twice ${SECRET}`, SECRET), 'key *** twice ***')
  assert.equal(redactSecret('plain text', ''), 'plain text')
  assert.equal(redactSecret('plain text', undefined), 'plain text')
}

// ---------------------------------------------------------------------------
// Client: successful send, headers, partial/skipped results
// ---------------------------------------------------------------------------
{
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return jsonResponse(201, sendResult())
  }
  const prepared = prepareSendInput({
    title: ' payment failed ',
    content: 'order 123 failed',
    severity: 'warning',
    metadata: { service: 'payment' },
    idempotencyKey: ' event-123 ',
  })
  const result = await sendNotification(resolvedConfig(), prepared, { fetch: fetchImpl })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, `${BASE_URL}/notifications`)
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.redirect, 'manual')
  assert.equal(calls[0].init.headers.accept, 'application/json')
  assert.equal(calls[0].init.headers['content-type'], 'application/json')
  assert.equal(calls[0].init.headers['X-API-Key'], SECRET)
  assert.equal(calls[0].init.headers['Idempotency-Key'], 'event-123')
  assert.equal(calls[0].init.headers.Authorization, undefined)
  assert.deepEqual(calls[0].body, {
    title: 'payment failed',
    content: 'order 123 failed',
    severity: 'warning',
    metadata: { service: 'payment' },
  })
  assert.equal('channels' in calls[0].body, false)
  assert.deepEqual(result, {
    id: 'notif-001',
    status: 'partial',
    severity: 'warning',
    deliveries: [
      { channelId: 'ch-mail', channelName: 'ops-mail', channelType: 'email', status: 'success' },
      {
        channelId: 'ch-hook',
        channelName: 'ops-hook',
        channelType: 'webhook',
        status: 'failed',
        error: 'HTTP 503 from downstream',
      },
      {
        channelId: 'ch-im',
        channelName: 'im-bridge',
        channelType: 'im_push_bridge',
        status: 'skipped',
        skipReason: 'severity_below_minimum',
      },
    ],
    counts: { success: 1, failed: 1, skipped: 1, pending: 0 },
    routeId: 'route-001',
    routeName: 'ops-route',
    idempotencyKey: 'event-123',
  })

  const skipped = await sendNotification(resolvedConfig(), prepared, {
    fetch: async () => jsonResponse(201, {
      id: 'notif-skipped',
      status: 'skipped',
      severity: 'info',
      deliveries: [
        {
          channel_id: 'ch-mail',
          channel_name: 'ops-mail',
          channel_type: 'email',
          status: 'skipped',
          skip_reason: 'severity_below_minimum',
        },
      ],
    }),
  })
  assert.equal(skipped.status, 'skipped')
  assert.deepEqual(skipped.counts, { success: 0, failed: 0, skipped: 1, pending: 0 })
  assert.equal(skipped.deliveries[0].skipReason, 'severity_below_minimum')
  assert.equal(skipped.idempotencyKey, 'event-123')

  const pending = await sendNotification(resolvedConfig(), {
    payload: { title: 't', content: 'c', severity: 'warning' },
  }, {
    fetch: async () => jsonResponse(201, {
      id: 'notif-pending',
      status: 'processing',
      severity: 'warning',
      deliveries: [{ channel_id: 'c', channel_name: 'n', channel_type: 'log', status: 'pending' }],
    }),
  })
  assert.deepEqual(pending.counts, { success: 0, failed: 0, skipped: 0, pending: 1 })
  assert.equal('idempotencyKey' in pending, false)

  const redacted = await sendNotification(resolvedConfig(), prepared, {
    fetch: async () => jsonResponse(201, {
      id: `id-${SECRET}`,
      status: 'success',
      severity: 'warning',
      route_id: `route-${SECRET}`,
      route_name: `name-${SECRET}`,
      deliveries: [{
        channel_id: `ch-${SECRET}`,
        channel_name: `chan-${SECRET}`,
        channel_type: `type-${SECRET}`,
        status: 'failed',
        error: `err-${SECRET}`,
      }],
    }),
  })
  assert.equal(JSON.stringify(redacted).includes(SECRET), false)
  assert.equal(redacted.id, 'id-***')
  assert.equal(redacted.deliveries[0].channelName, 'chan-***')
  assert.equal(redacted.deliveries[0].error, 'err-***')
}

// ---------------------------------------------------------------------------
// Client: channels listing
// ---------------------------------------------------------------------------
{
  const calls = []
  const result = await listChannels(resolvedConfig(), {
    fetch: async (url, init) => {
      calls.push({ url, init })
      return jsonResponse(200, {
        items: [
          { id: 'ch-1', name: 'ops-mail', type: 'email', min_severity: 'warning' },
          { id: 'ch-2', name: 'ops-webhook', type: 'webhook', min_severity: 'info' },
        ],
      })
    },
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, `${BASE_URL}/send/channels`)
  assert.equal(calls[0].init.method, 'GET')
  assert.equal(calls[0].init.redirect, 'manual')
  assert.deepEqual(calls[0].init.headers, { accept: 'application/json', 'X-API-Key': SECRET })
  assert.deepEqual(result, {
    items: [
      { id: 'ch-1', name: 'ops-mail', type: 'email', minSeverity: 'warning' },
      { id: 'ch-2', name: 'ops-webhook', type: 'webhook', minSeverity: 'info' },
    ],
  })

  const empty = await listChannels(resolvedConfig(), {
    fetch: async () => jsonResponse(200, { items: [] }),
  })
  assert.deepEqual(empty, { items: [] })

  const badPayloads = [
    { items: 'nope' },
    {},
    { items: [{ id: 'ch-1', name: 'n', type: 'email' }] },
    { items: [{ id: 'ch-1', name: 'n', type: 'email', min_severity: 'fatal' }] },
    { items: [{ id: 'ch-1', name: 'n', min_severity: 'info' }] },
  ]
  for (const payload of badPayloads) {
    const error = await rejectionOf(listChannels(resolvedConfig(), {
      fetch: async () => jsonResponse(200, payload),
    }))
    assert.ok(error instanceof NotifyHubClientError)
    assert.equal(error.code, 'NOTIFY_HUB_INVALID_RESPONSE')
  }
  const wrongSuccess = await rejectionOf(listChannels(resolvedConfig(), {
    fetch: async () => jsonResponse(201, { items: [] }),
  }))
  assert.equal(wrongSuccess.code, 'NOTIFY_HUB_INVALID_RESPONSE')
}

// ---------------------------------------------------------------------------
// Client: upstream status mapping, redaction, non-retryable failures
// ---------------------------------------------------------------------------
{
  const statusCases = [
    [400, 'NOTIFY_HUB_BAD_REQUEST', false],
    [401, 'NOTIFY_HUB_UNAUTHORIZED', false],
    [403, 'NOTIFY_HUB_FORBIDDEN', false],
    [404, 'NOTIFY_HUB_NOT_FOUND', false],
    [405, 'NOTIFY_HUB_BAD_REQUEST', false],
    [408, 'NOTIFY_HUB_TIMEOUT', true],
    [409, 'NOTIFY_HUB_CONFLICT', false],
    [413, 'NOTIFY_HUB_BAD_REQUEST', false],
    [429, 'NOTIFY_HUB_RATE_LIMITED', true],
    [500, 'NOTIFY_HUB_UNAVAILABLE', true],
    [503, 'NOTIFY_HUB_UNAVAILABLE', true],
  ]
  const prepared = prepareSendInput({ title: 't', content: 'c', severity: 'info', idempotencyKey: 'k' })
  for (const [status, code, retryable] of statusCases) {
    const error = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
      fetch: async () => jsonResponse(status, {
        error: { code: 'upstream_code', message: `bad request with ${SECRET}` },
      }),
    }))
    assert.ok(error instanceof NotifyHubClientError, `HTTP ${status}`)
    assert.equal(error.code, code, `HTTP ${status}`)
    assert.equal(error.upstreamStatus, status)
    assert.equal(error.upstreamCode, 'upstream_code')
    assert.equal(error.retryable, retryable, `HTTP ${status}`)
    assert.match(error.message, new RegExp(`HTTP ${status}`))
    assert.match(error.message, /upstream_code/)
    assert.equal(error.message.includes(SECRET), false)
    assert.match(error.message, /\*\*\*/)
  }

  const redirect = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => jsonResponse(302, '', { location: 'https://evil.example.com/' }),
  }))
  assert.equal(redirect.code, 'NOTIFY_HUB_REDIRECT_BLOCKED')
  assert.equal(redirect.retryable, false)

  const rateLimited = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => jsonResponse(429, {
      error: { code: 'rate_limited', message: 'slow down' },
    }, { 'retry-after': '7' }),
  }))
  assert.equal(rateLimited.code, 'NOTIFY_HUB_RATE_LIMITED')
  assert.equal(rateLimited.retryAfterMs, 7000)

  const invalidJson = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => jsonResponse(201, 'not-json'),
  }))
  assert.equal(invalidJson.code, 'NOTIFY_HUB_INVALID_RESPONSE')

  const wrongStatus = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => jsonResponse(200, sendResult()),
  }))
  assert.equal(wrongStatus.code, 'NOTIFY_HUB_INVALID_RESPONSE')

  for (const payload of [
    sendResult({ deliveries: 'nope' }),
    sendResult({ status: 'unknown' }),
    sendResult({ severity: `bad-${SECRET}` }),
    sendResult({ deliveries: [{ channel_id: 'c', channel_name: 'n', channel_type: 't', status: `bad-${SECRET}` }] }),
    sendResult({ deliveries: [{ channel_id: 'c', channel_name: 'n', status: 'success' }] }),
  ]) {
    const error = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
      fetch: async () => jsonResponse(201, payload),
    }))
    assert.equal(error.code, 'NOTIFY_HUB_INVALID_RESPONSE')
    assert.equal(error.message.includes(SECRET), false)
  }

  const tooLargeDeclared = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => ({
      status: 201,
      headers: new Headers({ 'content-length': String(2 * 1024 * 1024 + 1) }),
      body: null,
      text: async () => '',
    }),
  }))
  assert.equal(tooLargeDeclared.code, 'NOTIFY_HUB_INVALID_RESPONSE')

  const tooLargeStream = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => new Response('x'.repeat(2 * 1024 * 1024 + 1), { status: 201 }),
  }))
  assert.equal(tooLargeStream.code, 'NOTIFY_HUB_INVALID_RESPONSE')
}

// ---------------------------------------------------------------------------
// Client: retries, backoff, Retry-After, idempotency reuse
// ---------------------------------------------------------------------------
{
  const prepared = prepareSendInput({
    title: 't',
    content: 'c',
    severity: 'warning',
    idempotencyKey: 'stable-key',
  })

  let attempts = 0
  const seen = []
  const sleeps = []
  const result = await sendNotification(resolvedConfig({ maxRetries: 2 }), prepared, {
    random: () => 0,
    sleep: async (ms, signal) => {
      sleeps.push({ ms, signal })
    },
    fetch: async (_url, init) => {
      attempts += 1
      seen.push({ headers: init.headers, body: init.body })
      if (attempts === 1) {
        return jsonResponse(500, { error: { code: 'internal_error', message: 'boom' } })
      }
      if (attempts === 2) {
        return jsonResponse(503, { error: { code: 'unavailable', message: 'retry' } })
      }
      return jsonResponse(201, {
        id: 'notif-retried',
        status: 'success',
        severity: 'warning',
        deliveries: [{ channel_id: 'c', channel_name: 'n', channel_type: 'log', status: 'success' }],
      })
    },
  })
  assert.equal(attempts, 3)
  assert.equal(result.id, 'notif-retried')
  assert.equal(result.idempotencyKey, 'stable-key')
  assert.deepEqual(sleeps.map(entry => entry.ms), [1000, 2000])
  assert.equal(seen.length, 3)
  for (const request of seen) {
    assert.equal(request.headers['Idempotency-Key'], 'stable-key')
  }
  assert.equal(new Set(seen.map(request => request.body)).size, 1)
  assert.equal(seen[0].body, JSON.stringify({ title: 't', content: 'c', severity: 'warning' }))
}

{
  const prepared = prepareSendInput({ title: 't', content: 'c', severity: 'info', idempotencyKey: 'key' })
  const sleeps = []
  let attempts = 0
  const result = await sendNotification(resolvedConfig({ maxRetries: 1 }), prepared, {
    sleep: async ms => {
      sleeps.push(ms)
    },
    fetch: async () => {
      attempts += 1
      if (attempts === 1) {
        return jsonResponse(429, { error: { code: 'rate_limited', message: 'wait' } }, { 'retry-after': '5' })
      }
      return jsonResponse(201, {
        id: 'notif-429',
        status: 'success',
        severity: 'info',
        deliveries: [],
      })
    },
  })
  assert.equal(result.id, 'notif-429')
  assert.deepEqual(sleeps, [5000])

  const cappedSleeps = []
  let cappedAttempts = 0
  await sendNotification(resolvedConfig({ maxRetries: 1 }), prepared, {
    sleep: async ms => {
      cappedSleeps.push(ms)
    },
    fetch: async () => {
      cappedAttempts += 1
      if (cappedAttempts === 1) {
        return jsonResponse(503, { error: { code: 'unavailable', message: 'retry' } }, { 'retry-after': '999' })
      }
      return jsonResponse(201, {
        id: 'notif-capped',
        status: 'success',
        severity: 'info',
        deliveries: [],
      })
    },
  })
  assert.deepEqual(cappedSleeps, [30_000])
}

{
  const prepared = prepareSendInput({ title: 't', content: 'c', severity: 'info', idempotencyKey: 'key' })
  let attempts = 0
  const sleeps = []
  const exhausted = await rejectionOf(sendNotification(resolvedConfig({ maxRetries: 2 }), prepared, {
    random: () => 0,
    sleep: async ms => {
      sleeps.push(ms)
    },
    fetch: async () => {
      attempts += 1
      return jsonResponse(503, { error: { code: 'unavailable', message: 'still down' } })
    },
  }))
  assert.equal(attempts, 3)
  assert.deepEqual(sleeps, [1000, 2000])
  assert.equal(exhausted.code, 'NOTIFY_HUB_UNAVAILABLE')

  let badAttempts = 0
  const nonRetryable = await rejectionOf(sendNotification(resolvedConfig({ maxRetries: 2 }), prepared, {
    sleep: async () => assert.fail('400 must not retry'),
    fetch: async () => {
      badAttempts += 1
      return jsonResponse(400, { error: { code: 'invalid_request', message: 'bad' } })
    },
  }))
  assert.equal(badAttempts, 1)
  assert.equal(nonRetryable.code, 'NOTIFY_HUB_BAD_REQUEST')

  let invalidAttempts = 0
  const invalid = await rejectionOf(sendNotification(resolvedConfig({ maxRetries: 2 }), prepared, {
    sleep: async () => assert.fail('invalid response must not retry'),
    fetch: async () => {
      invalidAttempts += 1
      return jsonResponse(201, 'not-json')
    },
  }))
  assert.equal(invalidAttempts, 1)
  assert.equal(invalid.code, 'NOTIFY_HUB_INVALID_RESPONSE')
}

{
  const prepared = prepareSendInput({ title: 't', content: 'c', severity: 'info', idempotencyKey: 'key' })
  let attempts = 0
  const sleeps = []
  const recovered = await sendNotification(resolvedConfig({ maxRetries: 1 }), prepared, {
    random: () => 0,
    sleep: async ms => {
      sleeps.push(ms)
    },
    fetch: async () => {
      attempts += 1
      if (attempts === 1) throw new TypeError('connect ECONNREFUSED')
      return jsonResponse(201, {
        id: 'notif-net',
        status: 'success',
        severity: 'info',
        deliveries: [],
      })
    },
  })
  assert.equal(recovered.id, 'notif-net')
  assert.equal(attempts, 2)
  assert.deepEqual(sleeps, [1000])

  const networkError = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    fetch: async () => {
      throw new TypeError(`socket failed for ${SECRET}`)
    },
  }))
  assert.equal(networkError.code, 'NOTIFY_HUB_NETWORK')
  assert.equal(networkError.retryable, true)
  assert.equal(networkError.message.includes(SECRET), false)
  assert.match(networkError.message, /\*\*\*/)
  assert.equal(errorChainText(networkError).includes(SECRET), false)
  assert.ok(networkError.cause instanceof Error)
}

{
  const prepared = prepareSendInput({ title: 't', content: 'c', severity: 'info', idempotencyKey: 'key' })
  let attempts = 0
  const sleeps = []
  const timedOut = await rejectionOf(sendNotification(resolvedConfig({ timeoutMs: 15, maxRetries: 1 }), prepared, {
    random: () => 0,
    sleep: async ms => {
      sleeps.push(ms)
    },
    fetch: async (_url, init) => await new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error(`timed out with ${SECRET}`)), { once: true })
    }),
  }))
  assert.equal(attempts, 0)
  assert.equal(timedOut.code, 'NOTIFY_HUB_TIMEOUT')
  assert.equal(timedOut.retryable, true)
  assert.deepEqual(sleeps, [1000])
  assert.equal(errorChainText(timedOut).includes(SECRET), false)
  assert.ok(timedOut.cause instanceof Error)

  // The fake fetch above was entered twice; verify with a counter on a fresh call.
  let timeoutAttempts = 0
  const timingOut = await rejectionOf(sendNotification(resolvedConfig({ timeoutMs: 15, maxRetries: 1 }), prepared, {
    sleep: async () => {},
    fetch: async (_url, init) => {
      timeoutAttempts += 1
      return await new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
      })
    },
  }))
  assert.equal(timeoutAttempts, 2)
  assert.equal(timingOut.code, 'NOTIFY_HUB_TIMEOUT')
}

// ---------------------------------------------------------------------------
// Client: cancellation propagation
// ---------------------------------------------------------------------------
{
  const prepared = prepareSendInput({ title: 't', content: 'c', severity: 'info', idempotencyKey: 'key' })

  const preAborted = new AbortController()
  const preReason = new Error('stop before request')
  preAborted.abort(preReason)
  let preCalls = 0
  const preError = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    signal: preAborted.signal,
    fetch: async () => {
      preCalls += 1
      return jsonResponse(201, {})
    },
  }))
  assert.equal(preError, preReason)
  assert.equal(preCalls, 0)

  const duringFetch = new AbortController()
  const fetchReason = new Error('stop during fetch')
  const fetchStarted = new Promise(resolve => {
    duringFetch.signal.addEventListener('abort', () => resolve(), { once: true })
  })
  const pending = sendNotification(resolvedConfig(), prepared, {
    signal: duringFetch.signal,
    fetch: async (_url, init) => await new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    }),
  })
  duringFetch.abort(fetchReason)
  await fetchStarted
  const fetchError = await rejectionOf(pending)
  assert.equal(fetchError, fetchReason)

  const duringSleep = new AbortController()
  const sleepReason = new Error('stop during backoff')
  let sleepCalls = 0
  const sleepError = await rejectionOf(sendNotification(resolvedConfig({ maxRetries: 2 }), prepared, {
    signal: duringSleep.signal,
    sleep: (ms, signal) => new Promise((_resolve, reject) => {
      sleepCalls += 1
      assert.equal(signal, duringSleep.signal)
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      queueMicrotask(() => duringSleep.abort(sleepReason))
    }),
    fetch: async () => jsonResponse(503, { error: { code: 'unavailable', message: 'retry' } }),
  }))
  assert.equal(sleepError, sleepReason)
  assert.equal(sleepCalls, 1)

  const defaultAbort = new AbortController()
  defaultAbort.abort()
  const defaultError = await rejectionOf(sendNotification(resolvedConfig(), prepared, {
    signal: defaultAbort.signal,
    fetch: async () => jsonResponse(201, {}),
  }))
  assert.equal(defaultError.name, 'AbortError')
}

// ---------------------------------------------------------------------------
// Host: exports, Config schema, registration
// ---------------------------------------------------------------------------
{
  assert.equal(name, 'notify-hub')
  assert.deepEqual(inject, ['tools'])
  assert.equal(typeof apply, 'function')
  assert.equal(typeof Config, 'function')

  const fields = Config.dict
  assert.deepEqual(Object.keys(fields).sort(), ['baseUrl', 'maxRetries', 'sendKey', 'timeoutSeconds'])
  for (const [key, field] of Object.entries(fields)) {
    assert.equal(field.meta.volatile, true, `${key} must be volatile`)
  }
  assert.equal(fields.baseUrl.meta.default, '')
  assert.equal(fields.sendKey.meta.default, '')
  assert.equal(fields.sendKey.meta.role, 'secret')
  assert.equal(fields.timeoutSeconds.meta.default, 25)
  assert.equal(fields.timeoutSeconds.meta.min, 5)
  assert.equal(fields.timeoutSeconds.meta.max, 300)
  assert.equal(fields.timeoutSeconds.meta.step, 1)
  assert.equal(fields.maxRetries.meta.default, 2)
  assert.equal(fields.maxRetries.meta.min, 0)
  assert.equal(fields.maxRetries.meta.max, 5)
  assert.equal(fields.maxRetries.meta.step, 1)

  const parsed = Config({})
  assert.equal(parsed.baseUrl.get(), '')
  assert.equal(parsed.sendKey.get(), '')
  assert.equal(parsed.timeoutSeconds.get(), 25)
  assert.equal(parsed.maxRetries.get(), 2)

  const withoutWeb = mountPlugin({})
  assert.deepEqual(withoutWeb.injected, [['webServer']])
  assert.deepEqual([...withoutWeb.tools.keys()].sort(), ['notify_hub_channels', 'notify_hub_send'])
  assert.equal(withoutWeb.routes.size, 0)

  const withWeb = mountPlugin({}, { withWebServer: true })
  assert.equal(withWeb.routes.has('/api/dsh-notify-hub/channels'), true)
  const route = withWeb.routes.get('/api/dsh-notify-hub/channels')
  assert.equal(route.kind, 'exact')
  assert.equal(route.path, '/api/dsh-notify-hub/channels')
  assert.equal(route.auth, 'required')
  assert.equal(typeof route.handler, 'function')

  const sendTool = withWeb.tools.get('notify_hub_send')
  const channelsTool = withWeb.tools.get('notify_hub_channels')
  assert.equal(sendTool.host, 'independent')
  assert.equal(channelsTool.host, 'independent')
  assert.deepEqual(sendTool.parameters.required, ['title', 'content', 'severity'])
  assert.deepEqual(sendTool.parameters.properties.severity.enum, [...SEVERITIES])
  assert.equal(sendTool.parameters.properties.metadata.additionalProperties, true)
  assert.equal(sendTool.output.schema.required.includes('idempotencyKey'), true)
  assert.equal(channelsTool.output.schema.required.includes('items'), true)

  const callView = sendTool.presentCall({
    title: 'payment failed',
    content: 'secret-ish body',
    severity: 'warning',
    idempotencyKey: 'event-1',
  })
  assert.equal(callView.card, 'generic')
  assert.equal(callView.kind, 'other')
  assert.match(callView.title, /warning/)
  assert.match(callView.title, /payment failed/)
  assert.deepEqual(callView.rawInput, { title: 'payment failed', severity: 'warning', idempotencyKey: 'event-1' })
  assert.equal(sendTool.presentCall({ title: 'bad' }), undefined)
  const channelsView = channelsTool.presentCall({})
  assert.equal(channelsView.card, 'generic')
  assert.equal(channelsView.kind, 'other')
}

// ---------------------------------------------------------------------------
// Host: notify_hub_send success, output schema, render, idempotency key
// ---------------------------------------------------------------------------
{
  const config = { baseUrl: 'https://notify.example.com', sendKey: SECRET, timeoutSeconds: 30, maxRetries: 0 }
  const { tools } = mountPlugin(config)
  const sendTool = tools.get('notify_hub_send')

  const calls = []
  await withGlobalFetch(async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return jsonResponse(201, sendResult())
  }, async () => {
    const args = {
      title: '  payment failed  ',
      content: 'order 123 failed',
      severity: 'warning',
      metadata: { service: 'payment' },
      idempotencyKey: '  event-1  ',
    }
    const value = await sendTool.execute(args, execContext())
    assert.deepEqual(validateJsonSchemaValue(sendTool.output.schema, value), [])
    assert.equal(value.id, 'notif-001')
    assert.equal(value.status, 'partial')
    assert.equal(value.severity, 'warning')
    assert.equal(value.idempotencyKey, 'event-1')
    assert.deepEqual(value.counts, { success: 1, failed: 1, skipped: 1, pending: 0 })
    assert.equal(value.deliveries[2].skipReason, 'severity_below_minimum')

    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, `${BASE_URL}/notifications`)
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.redirect, 'manual')
    assert.equal(calls[0].init.headers['X-API-Key'], SECRET)
    assert.equal(calls[0].init.headers['Idempotency-Key'], 'event-1')
    assert.deepEqual(calls[0].body, {
      title: 'payment failed',
      content: 'order 123 failed',
      severity: 'warning',
      metadata: { service: 'payment' },
    })
    assert.equal('channels' in calls[0].body, false)

    const rendered = sendTool.output.render(args, value)
    assert.equal(rendered.length, 1)
    assert.equal(rendered[0].type, 'text')
    for (const fragment of ['notif-001', 'partial', 'ops-mail', 'ops-hook', 'im-bridge', 'severity_below_minimum', 'Idempotency-Key: event-1']) {
      assert.ok(rendered[0].text.includes(fragment), `rendered output includes ${fragment}`)
    }
    assert.equal(rendered[0].text.includes(SECRET), false)
    assert.equal(rendered[0].text.includes('undefined'), false)
  })

  // HTTP 201 with failed deliveries is a successful canonical result, not an error.
  await withGlobalFetch(async () => jsonResponse(201, sendResult({
    id: 'notif-failed',
    status: 'failed',
    deliveries: [{
      channel_id: 'ch-hook',
      channel_name: 'ops-hook',
      channel_type: 'webhook',
      status: 'failed',
      error: 'timeout',
    }],
  })), async () => {
    const value = await sendTool.execute({
      title: 't',
      content: 'c',
      severity: 'critical',
      idempotencyKey: 'failed-ok',
    }, execContext())
    assert.equal(value.status, 'failed')
    assert.deepEqual(value.counts, { success: 0, failed: 1, skipped: 0, pending: 0 })
  })

  // Auto-generated idempotency key: unique per call, returned in the result and reused across retries.
  const autoCalls = []
  await withGlobalFetch(async (url, init) => {
    autoCalls.push({ url, init })
    return jsonResponse(201, {
      id: `notif-${autoCalls.length}`,
      status: 'success',
      severity: 'info',
      deliveries: [],
    })
  }, async () => {
    const first = await sendTool.execute({ title: 't1', content: 'c1', severity: 'info' }, execContext())
    const second = await sendTool.execute({ title: 't2', content: 'c2', severity: 'info' }, execContext())
    assert.match(first.idempotencyKey, /^dsh-[0-9a-f-]{36}$/)
    assert.match(second.idempotencyKey, /^dsh-[0-9a-f-]{36}$/)
    assert.notEqual(first.idempotencyKey, second.idempotencyKey)
    assert.equal(autoCalls[0].init.headers['Idempotency-Key'], first.idempotencyKey)
    assert.equal(autoCalls[1].init.headers['Idempotency-Key'], second.idempotencyKey)
    assert.equal(first.idempotencyKey.includes(SECRET), false)
  })

  // Retry reuses the explicit idempotency key and body. Retry-After: 0 keeps the test fast.
  const retryConfig = { ...config, maxRetries: 2 }
  const retryMount = mountPlugin(retryConfig)
  const retryTool = retryMount.tools.get('notify_hub_send')
  const retryCalls = []
  await withGlobalFetch(async (url, init) => {
    retryCalls.push({ url, init })
    if (retryCalls.length === 1) {
      return jsonResponse(503, { error: { code: 'unavailable', message: 'retry' } }, { 'retry-after': '0' })
    }
    return jsonResponse(201, {
      id: 'notif-retried',
      status: 'success',
      severity: 'info',
      deliveries: [],
    })
  }, async () => {
    const value = await retryTool.execute({
      title: 't',
      content: 'c',
      severity: 'info',
      idempotencyKey: 'retry-event',
    }, execContext())
    assert.equal(value.id, 'notif-retried')
    assert.equal(value.idempotencyKey, 'retry-event')
    assert.equal(retryCalls.length, 2)
    assert.equal(retryCalls[0].init.headers['Idempotency-Key'], 'retry-event')
    assert.equal(retryCalls[1].init.headers['Idempotency-Key'], 'retry-event')
    assert.equal(retryCalls[0].init.body, retryCalls[1].init.body)
    assert.deepEqual(JSON.parse(retryCalls[1].init.body), { title: 't', content: 'c', severity: 'info' })
  })

  // Volatile config references are read on every call.
  const liveState = { baseUrl: '', sendKey: '', timeoutSeconds: 30, maxRetries: 0 }
  const liveMount = mountPlugin({
    baseUrl: { get: () => liveState.baseUrl },
    sendKey: { get: () => liveState.sendKey },
    timeoutSeconds: { get: () => liveState.timeoutSeconds },
    maxRetries: { get: () => liveState.maxRetries },
  })
  const liveTool = liveMount.tools.get('notify_hub_send')
  const unconfigured = await rejectionOf(liveTool.execute({ title: 't', content: 'c', severity: 'info' }, execContext()))
  assert.equal(unconfigured.code, 'NOTIFY_HUB_NOT_CONFIGURED')
  assert.ok(unconfigured instanceof HarnessError)
  liveState.baseUrl = 'https://notify.example.com/'
  liveState.sendKey = SECRET
  const liveCalls = []
  await withGlobalFetch(async (url, init) => {
    liveCalls.push({ url, init })
    return jsonResponse(201, {
      id: 'notif-live',
      status: 'success',
      severity: 'info',
      deliveries: [],
    })
  }, async () => {
    const value = await liveTool.execute({
      title: 't',
      content: 'c',
      severity: 'info',
      idempotencyKey: 'live-key',
    }, execContext())
    assert.equal(value.id, 'notif-live')
  })
  assert.equal(liveCalls.length, 1)
  assert.equal(liveCalls[0].url, `${BASE_URL}/notifications`)
  assert.equal(liveCalls[0].init.headers['X-API-Key'], SECRET)
}

// ---------------------------------------------------------------------------
// Host: notify_hub_channels tool
// ---------------------------------------------------------------------------
{
  const config = { baseUrl: BASE_URL, sendKey: SECRET, timeoutSeconds: 30, maxRetries: 0 }
  const { tools } = mountPlugin(config)
  const channelsTool = tools.get('notify_hub_channels')

  const calls = []
  await withGlobalFetch(async (url, init) => {
    calls.push({ url, init })
    return jsonResponse(200, {
      items: [
        { id: 'ch-1', name: 'ops-mail', type: 'email', min_severity: 'warning' },
        { id: `ch-${SECRET}`, name: `chan-${SECRET}`, type: 'webhook', min_severity: 'info' },
      ],
    })
  }, async () => {
    const value = await channelsTool.execute({}, execContext())
    assert.deepEqual(validateJsonSchemaValue(channelsTool.output.schema, value), [])
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, `${BASE_URL}/send/channels`)
    assert.equal(calls[0].init.method, 'GET')
    assert.equal(calls[0].init.redirect, 'manual')
    assert.deepEqual(calls[0].init.headers, { accept: 'application/json', 'X-API-Key': SECRET })
    assert.equal(calls[0].init.body, undefined)
    assert.equal(value.items.length, 2)
    assert.deepEqual(value.items[0], { id: 'ch-1', name: 'ops-mail', type: 'email', minSeverity: 'warning' })
    assert.equal(JSON.stringify(value).includes(SECRET), false)
    assert.equal(value.items[1].name, 'chan-***')

    const rendered = channelsTool.output.render({}, value)
    assert.equal(rendered.length, 1)
    assert.equal(rendered[0].type, 'text')
    assert.ok(rendered[0].text.includes('notify-hub channels (2)'))
    assert.ok(rendered[0].text.includes('ops-mail'))
    assert.ok(rendered[0].text.includes('min severity warning'))
    assert.equal(rendered[0].text.includes(SECRET), false)
  })

  const emptyRender = channelsTool.output.render({}, { items: [] })
  assert.match(emptyRender[0].text, /No enabled notify-hub channels/)
}

// ---------------------------------------------------------------------------
// Host: tool argument errors, config errors, upstream error mapping
// ---------------------------------------------------------------------------
{
  const config = { baseUrl: BASE_URL, sendKey: SECRET, timeoutSeconds: 30, maxRetries: 0 }
  const { tools } = mountPlugin(config)
  const sendTool = tools.get('notify_hub_send')
  const channelsTool = tools.get('notify_hub_channels')

  let fetchCalls = 0
  await withGlobalFetch(async () => {
    fetchCalls += 1
    return jsonResponse(500, { error: { code: 'should_not_run', message: 'unexpected' } })
  }, async () => {
    const invalidArgs = [
      { title: '   ', content: 'c', severity: 'info' },
      { title: 't', content: '   ', severity: 'info' },
      { title: 't', content: 'c', severity: 'fatal' },
      { title: 't', content: 'c' },
      { content: 'c', severity: 'info' },
      { title: 't'.repeat(MAX_TITLE_RUNES + 1), content: 'c', severity: 'info' },
      { title: 't', content: 'x'.repeat(MAX_CONTENT_RUNES + 1), severity: 'info' },
      { title: 't', content: 'c', severity: 'info', metadata: { blob: 'x'.repeat(MAX_METADATA_BYTES) } },
      { title: 't', content: 'c', severity: 'info', metadata: ['x'] },
      { title: 't', content: 'c', severity: 'info', idempotencyKey: 'bad\nkey' },
      { title: 't', content: 'c', severity: 'info', idempotencyKey: 'k'.repeat(MAX_IDEMPOTENCY_KEY_RUNES + 1) },
      { title: 't', content: 'c', severity: 'info', channels: ['ch-1'] },
      { title: 't', content: 'c', severity: 'info', channels: null },
      { title: 't', content: 'c', severity: 42 },
    ]
    for (const args of invalidArgs) {
      const error = await rejectionOf(sendTool.execute(args, execContext()))
      assert.ok(error instanceof ToolArgsError, `args ${JSON.stringify(args).slice(0, 80)}`)
      assert.equal(error.code, 'INVALID_ARGS')
      assert.equal(error.message.includes(SECRET), false)
    }
    const badChannelsArgs = await rejectionOf(channelsTool.execute({ extra: true }, execContext()))
    // notify_hub_channels declares no parameters; its implicit root is open, so extra fields are ignored.
    assert.equal(badChannelsArgs.code, 'NOTIFY_HUB_UNAVAILABLE')
    assert.equal(fetchCalls, 1)
  })

  const badBase = mountPlugin({ baseUrl: 'http://notify.example.com', sendKey: SECRET, timeoutSeconds: 30, maxRetries: 0 })
  const badBaseTool = badBase.tools.get('notify_hub_send')
  const badBaseError = await rejectionOf(badBaseTool.execute({ title: 't', content: 'c', severity: 'info' }, execContext()))
  assert.ok(badBaseError instanceof HarnessError)
  assert.equal(badBaseError.code, 'NOTIFY_HUB_CONFIG')
  assert.equal(badBaseError.message.includes(SECRET), false)

  const missing = mountPlugin({})
  for (const toolName of ['notify_hub_send', 'notify_hub_channels']) {
    const tool = missing.tools.get(toolName)
    const args = toolName === 'notify_hub_send' ? { title: 't', content: 'c', severity: 'info' } : {}
    const error = await rejectionOf(tool.execute(args, execContext()))
    assert.ok(error instanceof HarnessError)
    assert.equal(error.code, 'NOTIFY_HUB_NOT_CONFIGURED')
  }

  const statusCases = [
    [400, 'NOTIFY_HUB_BAD_REQUEST'],
    [401, 'NOTIFY_HUB_UNAUTHORIZED'],
    [403, 'NOTIFY_HUB_FORBIDDEN'],
    [404, 'NOTIFY_HUB_NOT_FOUND'],
    [408, 'NOTIFY_HUB_TIMEOUT'],
    [409, 'NOTIFY_HUB_CONFLICT'],
    [413, 'NOTIFY_HUB_BAD_REQUEST'],
    [429, 'NOTIFY_HUB_RATE_LIMITED'],
    [500, 'NOTIFY_HUB_UNAVAILABLE'],
    [503, 'NOTIFY_HUB_UNAVAILABLE'],
  ]
  for (const [status, expectedCode] of statusCases) {
    await withGlobalFetch(async () => jsonResponse(status, {
      error: { code: 'upstream_code', message: `failure with ${SECRET}` },
    }), async () => {
      const error = await rejectionOf(sendTool.execute({
        title: 't',
        content: 'c',
        severity: 'info',
        idempotencyKey: `status-${status}`,
      }, execContext()))
      assert.ok(error instanceof HarnessError, `HTTP ${status}`)
      assert.equal(error.name, 'NotifyHubError')
      assert.equal(error.code, expectedCode, `HTTP ${status}`)
      assert.equal(error.upstreamStatus, status)
      assert.equal(error.upstreamCode, 'upstream_code')
      assert.equal(error.message.includes(SECRET), false)
      assert.match(error.message, /\*\*\*/)
      assert.equal(error.cause instanceof NotifyHubClientError, true)
      assert.equal(error.cause.message.includes(SECRET), false)
      assert.equal(errorChainText(error).includes(SECRET), false)
    })
  }

  {
    const failing = mountPlugin({
      baseUrl: { get() { throw new Error(`config exploded with ${SECRET}`) } },
      sendKey: { get() { return SECRET } },
      timeoutSeconds: 30,
      maxRetries: 0,
    })
    for (const [toolName, args] of [
      ['notify_hub_send', { title: 't', content: 'c', severity: 'info' }],
      ['notify_hub_channels', {}],
    ]) {
      const error = await rejectionOf(failing.tools.get(toolName).execute(args, execContext()))
      assert.ok(error instanceof HarnessError)
      assert.equal(error.name, 'NotifyHubError')
      assert.equal(error.code, 'NOTIFY_HUB_INTERNAL')
      assert.equal(error.message.includes(SECRET), false)
      assert.match(error.message, /\*\*\*/)
      assert.equal(errorChainText(error).includes(SECRET), false)
      assert.ok(error.cause instanceof Error)
    }
  }

  await withGlobalFetch(async () => jsonResponse(302, '', { location: 'https://evil.example.com' }), async () => {
    const error = await rejectionOf(sendTool.execute({ title: 't', content: 'c', severity: 'info' }, execContext()))
    assert.equal(error.code, 'NOTIFY_HUB_REDIRECT_BLOCKED')
  })
  await withGlobalFetch(async () => jsonResponse(200, sendResult()), async () => {
    const error = await rejectionOf(sendTool.execute({ title: 't', content: 'c', severity: 'info' }, execContext()))
    assert.equal(error.code, 'NOTIFY_HUB_INVALID_RESPONSE')
  })
  await withGlobalFetch(async () => jsonResponse(201, 'not-json'), async () => {
    const error = await rejectionOf(sendTool.execute({ title: 't', content: 'c', severity: 'info' }, execContext()))
    assert.equal(error.code, 'NOTIFY_HUB_INVALID_RESPONSE')
  })
  await withGlobalFetch(async () => jsonResponse(401, { error: { code: 'unauthorized', message: `bad key ${SECRET}` } }), async () => {
    const error = await rejectionOf(channelsTool.execute({}, execContext()))
    assert.ok(error instanceof HarnessError)
    assert.equal(error.code, 'NOTIFY_HUB_UNAUTHORIZED')
    assert.equal(error.message.includes(SECRET), false)
  })
}

// ---------------------------------------------------------------------------
// Host: abort signal propagation through tools
// ---------------------------------------------------------------------------
{
  const config = { baseUrl: BASE_URL, sendKey: SECRET, timeoutSeconds: 30, maxRetries: 2 }
  const { tools } = mountPlugin(config)
  const sendTool = tools.get('notify_hub_send')

  let fetchCalls = 0
  await withGlobalFetch(async () => {
    fetchCalls += 1
    return jsonResponse(201, {})
  }, async () => {
    const controller = new AbortController()
    const reason = new Error('cancelled by test')
    controller.abort(reason)
    const error = await rejectionOf(sendTool.execute({
      title: 't',
      content: 'c',
      severity: 'info',
    }, { signal: controller.signal }))
    assert.equal(error, reason)
    assert.equal(error instanceof HarnessError, false)
    assert.equal(fetchCalls, 0)
  })

  await withGlobalFetch(async (_url, init) => await new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
  }), async () => {
    const controller = new AbortController()
    const reason = new Error('abort during request')
    const pending = sendTool.execute({ title: 't', content: 'c', severity: 'info' }, { signal: controller.signal })
    queueMicrotask(() => controller.abort(reason))
    const error = await rejectionOf(pending)
    assert.equal(error, reason)
    assert.equal(error instanceof HarnessError, false)
  })

  await withGlobalFetch(async () => jsonResponse(200, {}), async () => {
    const controller = new AbortController()
    controller.abort()
    const error = await rejectionOf(sendTool.execute({
      title: 't',
      content: 'c',
      severity: 'info',
    }, { signal: controller.signal }))
    assert.equal(error.name, 'AbortError')
  })
}

// ---------------------------------------------------------------------------
// Host: optional authenticated channels check route
// ---------------------------------------------------------------------------
{
  const goodConfig = { baseUrl: BASE_URL, sendKey: SECRET, timeoutSeconds: 30, maxRetries: 0 }

  {
    const { routes } = mountPlugin(goodConfig, { withWebServer: true })
    const route = routes.get('/api/dsh-notify-hub/channels')

    const wrongMethod = routeResponse()
    await route.handler(routeRequest('POST'), wrongMethod)
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.allow, 'GET')
    assert.equal(wrongMethod.headers['cache-control'], 'no-store')
    assert.equal(wrongMethod.body.error.code, 'method_not_allowed')

    const calls = []
    await withGlobalFetch(async (url, init) => {
      calls.push({ url, init })
      return jsonResponse(200, {
        items: [
          { id: 'ch-1', name: 'ops-mail', type: 'email', min_severity: 'warning' },
          { id: `ch-${SECRET}`, name: `chan-${SECRET}`, type: 'webhook', min_severity: 'info' },
        ],
      })
    }, async () => {
      const res = routeResponse()
      await route.handler(routeRequest('GET'), res)
      assert.equal(res.status, 200)
      assert.equal(res.headers['content-type'], 'application/json; charset=utf-8')
      assert.equal(res.headers['cache-control'], 'no-store')
      assert.equal(calls.length, 1)
      assert.equal(calls[0].url, `${BASE_URL}/send/channels`)
      assert.equal(calls[0].init.headers['X-API-Key'], SECRET)
      assert.equal(res.raw.includes(SECRET), false)
      assert.equal(res.body.items.length, 2)
      assert.deepEqual(res.body.items[0], { id: 'ch-1', name: 'ops-mail', type: 'email', minSeverity: 'warning' })
      assert.equal(res.body.items[1].name, 'chan-***')
    })
  }

  {
    const { routes } = mountPlugin({}, { withWebServer: true })
    const route = routes.get('/api/dsh-notify-hub/channels')
    let calls = 0
    await withGlobalFetch(async () => {
      calls += 1
      return jsonResponse(200, { items: [] })
    }, async () => {
      const res = routeResponse()
      await route.handler(routeRequest('GET'), res)
      assert.equal(res.status, 400)
      assert.equal(res.body.error.code, 'NOTIFY_HUB_NOT_CONFIGURED')
      assert.equal(calls, 0)
    })
  }

  {
    const { routes } = mountPlugin({
      baseUrl: 'http://notify.example.com',
      sendKey: SECRET,
      timeoutSeconds: 30,
      maxRetries: 0,
    }, { withWebServer: true })
    const route = routes.get('/api/dsh-notify-hub/channels')
    const res = routeResponse()
    await route.handler(routeRequest('GET'), res)
    assert.equal(res.status, 400)
    assert.equal(res.body.error.code, 'NOTIFY_HUB_CONFIG')
    assert.equal(res.raw.includes(SECRET), false)
  }

  {
    const { routes } = mountPlugin(goodConfig, { withWebServer: true })
    const route = routes.get('/api/dsh-notify-hub/channels')
    await withGlobalFetch(async () => jsonResponse(401, {
      error: { code: 'unauthorized', message: `bad key ${SECRET}` },
    }), async () => {
      const res = routeResponse()
      await route.handler(routeRequest('GET'), res)
      assert.equal(res.status, 502)
      assert.equal(res.body.error.code, 'NOTIFY_HUB_UNAUTHORIZED')
      assert.equal(res.raw.includes(SECRET), false)
      assert.match(res.body.error.message, /\*\*\*/)
    })
  }
}

// ---------------------------------------------------------------------------
// Browser client and package metadata
// ---------------------------------------------------------------------------
{
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(packageJson.name, '@fei-ai-hub/dsh-notify-hub')
  assert.equal(packageJson.type, 'module')
  assert.equal(packageJson.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(packageJson.dsh.client.platform, 'web')
  assert.equal(packageJson.dsh.client.immediately, true)
  assert.deepEqual(packageJson.dsh.client.inject, [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-plugin-manager',
    '@deepseek-ai/dsh-client-ui-slots',
  ])
  assert.equal(packageJson.dependencies['@deepseek-ai/schemastery'], '~3.20.1')
  assert.equal(packageJson.peerDependencies['@deepseek-ai/dsh-tools'], '^0.3.0-rc.4')
  assert.equal(packageJson.peerDependencies['@deepseek-ai/dsh-error'], '^0.3.0-rc.4')
  assert.equal(packageJson.devDependencies['@deepseek-ai/dsh-tools'], '0.3.0-rc.4')
  assert.equal(packageJson.devDependencies['@deepseek-ai/dsh-error'], '0.3.0-rc.4')
  assert.equal(packageJson.engines.dsh, '^0.3.0-rc.4')

  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /id:\s*notify-hub/)
  assert.match(patch, /name:\s*'@fei-ai-hub\/dsh-notify-hub'/)
  for (const field of ['baseUrl', 'sendKey', 'timeoutSeconds', 'maxRetries']) {
    assert.match(patch, new RegExp(`${field}:`))
  }

  const zhMeta = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const enMeta = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.equal(zhMeta.meta.detail, 'docs/DETAIL.md')
  assert.equal(enMeta.meta.detail, 'docs/DETAIL.md')
  assert.ok(zhMeta.meta.title && enMeta.meta.title)
  assert.ok(zhMeta.meta.description && enMeta.meta.description)
  assert.ok(readFileSync(new URL('../icon.svg', import.meta.url), 'utf8').includes('<svg'))
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes('notify_hub_send'))
  assert.ok(readFileSync(new URL('../docs/DETAIL.md', import.meta.url), 'utf8').includes('NOTIFY_HUB_UNAUTHORIZED'))
}

{
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let loaded
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(definition) {
          loaded = definition
        },
      },
    },
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(loaded.id, '@fei-ai-hub/dsh-notify-hub')

  const ReactStub = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
  }
  const plugin = loaded.factory(id => {
    assert.equal(id, 'react')
    return ReactStub
  })
  assert.deepEqual([...plugin.inject], ['slots', 'locale'])

  const dictionaries = []
  let boundEn
  let slotRegistration
  const clientCtx = {
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    locale: {
      register(ns, lang, dict) {
        dictionaries.push({ ns, lang, dict })
        return () => {}
      },
      bind() {
        return key => boundEn?.[key] ?? key
      },
    },
    slots: {
      inject(name, callback) {
        assert.equal(name, 'plugins.row.config')
        callback()
        return () => {}
      },
      register(spec, render) {
        slotRegistration = { spec, render }
        return () => {}
      },
    },
  }
  plugin.apply(clientCtx)
  assert.equal(dictionaries.length, 2)
  assert.equal(new Set(dictionaries.map(item => item.ns)).size, 1)
  assert.equal(dictionaries[0].ns, 'notifyHub')
  const en = dictionaries.find(item => item.lang === 'en').dict
  const zh = dictionaries.find(item => item.lang === 'zh').dict
  boundEn = en
  for (const key of ['summary', 'baseUrl', 'sendKey', 'sendKeyHint', 'clearKey', 'save', 'check', 'urlEndpoint']) {
    assert.equal(typeof en[key], 'string', `en.${key}`)
    assert.equal(typeof zh[key], 'string', `zh.${key}`)
  }
  assert.equal(slotRegistration.spec.name, 'plugins.row.config')
  assert.equal(slotRegistration.spec.key, '@fei-ai-hub/dsh-notify-hub#notify-hub')
  assert.equal(typeof slotRegistration.render, 'function')

  const t = key => en[key] ?? key
  function renderSlot(props) {
    let element = slotRegistration.render(props)
    while (element && typeof element.type === 'function') element = element.type(element.props)
    return element
  }
  const summary = renderSlot({ view: 'summary', form: undefined, t })
  assert.equal(summary.type, 'span')
  assert.deepEqual([...summary.children], [en.summary])

  const loading = renderSlot({
    view: 'page',
    form: { state: { status: 'loading', revision: undefined, writable: false, value: undefined }, mutate: async () => true },
    t,
  })
  assert.equal(loading.type, 'p')
  assert.deepEqual([...loading.children], [en.loading])

  const page = renderSlot({
    view: 'page',
    form: {
      state: {
        status: 'ready',
        revision: 3,
        writable: true,
        value: { baseUrl: 'https://notify.example.com', timeoutSeconds: 25, maxRetries: 2 },
      },
      mutate: async () => true,
    },
    t,
  })
  function collect(node, found = []) {
    if (node === null || node === undefined) return found
    if (Array.isArray(node)) {
      for (const child of node) collect(child, found)
      return found
    }
    if (typeof node !== 'object') return found
    found.push(node)
    if (node.children !== undefined) collect(node.children, found)
    return found
  }
  const nodes = collect(page)
  const password = nodes.find(node => node.type === 'input' && node.props.type === 'password')
  assert.ok(password)
  assert.equal(password.props.value, '')
  assert.equal(password.props.autoComplete, 'new-password')
  assert.equal(JSON.stringify(page).includes(SECRET), false)
  const urlInput = nodes.find(node => node.type === 'input' && node.props.id === 'dsh-notify-hub-base-url')
  assert.ok(urlInput)
  assert.equal(urlInput.props.type, 'url')
  const buttons = nodes.filter(node => node.type === 'button')
  assert.ok(buttons.some(button => button.props.children === en.save))
  assert.ok(buttons.some(button => button.props.children === en.clearKey))
  assert.ok(buttons.some(button => button.props.children === en.check))
}

console.log('smoke: all assertions passed')
