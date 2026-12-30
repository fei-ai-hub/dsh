import { randomUUID, timingSafeEqual } from 'node:crypto'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { HarnessError } from '@deepseek-ai/dsh-error'
import {
  DELIVERY_STATUSES,
  DEFAULTS,
  MAX_RETRIES,
  NOTIFICATION_STATUSES,
  NotifyHubClientError,
  NotifyHubInputError,
  SEVERITIES,
  TIMEOUT_SECONDS,
  getSendContext,
  listConfiguredKeys,
  prepareSendInput,
  readConfiguredSendKeys,
  redactSecret,
  resolveBaseConfig,
  resolveClientConfig,
  sendNotification,
} from './notify-hub-client.js'

let Config
try {
  const { default: z } = await import('@deepseek-ai/schemastery')
  Config = z.object({
    baseUrl: z.string().default(DEFAULTS.baseUrl).volatile(),
    keys: z.array(z.object({
      alias: z.string().default(''),
      key: z.string().default('').role('secret'),
    })).default([]).volatile(),
    localSecret: z.string().default('').role('secret').volatile(),
    allowRemote: z.boolean().default(false).volatile(),
    timeoutSeconds: z.number()
      .step(1)
      .min(TIMEOUT_SECONDS.min)
      .max(TIMEOUT_SECONDS.max)
      .default(TIMEOUT_SECONDS.default)
      .volatile(),
    maxRetries: z.number()
      .step(1)
      .min(MAX_RETRIES.min)
      .max(MAX_RETRIES.max)
      .default(MAX_RETRIES.default)
      .volatile(),
  })
} catch {
  // Without schemastery the row config still works as plain data; only the UI form is missing.
}
export { Config }

export const name = 'notify-hub'
export const inject = ['tools']

const ROUTE_PATH = '/api/dsh-notify-hub/context'
const LOCAL_SEND_ROUTE_PATH = '/api/dsh-notify-hub/send'
const GENERATED_IDEMPOTENCY_PREFIX = 'dsh-'
const ALIAS_PARAMETER_DESCRIPTION = 'Optional configured send key alias. Required when multiple send keys are configured; may be omitted when only one key is configured.'
const LOCAL_SECRET_MIN_CHARS = 16
const LOCAL_SECRET_MAX_CHARS = 4096
const LOCAL_MAX_BODY_BYTES = 1024 * 1024
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

/** Expected notify-hub tool failure carrying a stable machine-routable code. */
class NotifyHubError extends HarnessError {
  constructor(code, message, options = {}) {
    super(message, code, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'NotifyHubError'
    this.upstreamStatus = options.upstreamStatus
    this.upstreamCode = options.upstreamCode
  }
}

function throwToolError(error, signal, secrets) {
  const domainError = error instanceof NotifyHubInputError || error instanceof NotifyHubClientError
  if (!domainError && (error?.name === 'AbortError' || signal?.aborted)) throw error
  if (error instanceof NotifyHubInputError) {
    throw new ToolArgsError(error.violations)
  }
  if (error instanceof NotifyHubClientError) {
    throw new NotifyHubError(error.code, error.message, {
      cause: error,
      upstreamStatus: error.upstreamStatus,
      upstreamCode: error.upstreamCode,
    })
  }
  if (error instanceof HarnessError) throw error
  const detail = redactSecret(String(error?.message ?? error), secrets).slice(0, 500)
  const safeCause = new Error(detail)
  if (error && typeof error === 'object') {
    if (typeof error.name === 'string' && error.name !== '') safeCause.name = error.name
    if (typeof error.stack === 'string') safeCause.stack = redactSecret(error.stack, secrets)
  }
  throw new NotifyHubError(
    'NOTIFY_HUB_INTERNAL',
    `notify-hub operation failed: ${detail}`,
    { cause: safeCause },
  )
}

function createSendTool(readConfig) {
  return defineTool({
    name: 'notify_hub_send',
    host: 'independent',
    description: 'Send a notification through the configured notify-hub service. notify-hub routes every notification to the channels bound to the send key\'s task route; do not specify channels. Returns the notification id, overall status, per-channel delivery outcomes, and the idempotency key. HTTP 201 can still report failed, partial, or skipped deliveries, so inspect deliveries instead of assuming success.',
    parameters: {
      title: {
        type: 'string',
        required: true,
        description: 'Notification title (1-200 characters; leading and trailing whitespace is trimmed).',
      },
      content: {
        type: 'string',
        required: true,
        description: 'Notification body (non-blank, at most 100000 characters).',
      },
      severity: {
        type: 'string',
        required: true,
        enum: [...SEVERITIES],
        description: 'info, warning, or critical. Required; route channels may skip notifications below their min_severity.',
      },
      metadata: {
        type: 'object',
        additionalProperties: true,
        description: 'Optional JSON object (at most 64 KiB) with structured context such as service, env, or order id.',
      },
      idempotencyKey: {
        type: 'string',
        description: 'Optional stable idempotency key (at most 200 characters) for the business event. All retries of this call reuse it; when omitted, the plugin generates one for this call and returns it.',
      },
      alias: {
        type: 'string',
        description: ALIAS_PARAMETER_DESCRIPTION,
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          status: { type: 'string', required: true, enum: [...NOTIFICATION_STATUSES] },
          severity: { type: 'string', required: true, enum: [...SEVERITIES] },
          deliveries: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                channelId: { type: 'string', required: true },
                channelName: { type: 'string', required: true },
                channelType: { type: 'string', required: true },
                status: { type: 'string', required: true, enum: [...DELIVERY_STATUSES] },
                skipReason: { type: 'string' },
                error: { type: 'string' },
              },
            },
          },
          counts: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              success: { type: 'integer', required: true },
              failed: { type: 'integer', required: true },
              skipped: { type: 'integer', required: true },
              pending: { type: 'integer', required: true },
            },
          },
          routeId: { type: 'string' },
          routeName: { type: 'string' },
          idempotencyKey: { type: 'string', required: true },
        },
      },
      render(_args, value) {
        const lines = []
        const route = value.routeName ?? value.routeId
        lines.push(`notify-hub notification ${value.id} (${value.severity}): overall status ${value.status}${route === undefined ? '' : ` via route ${route}`}.`)
        lines.push(`Deliveries: ${value.counts.success} success, ${value.counts.failed} failed, ${value.counts.skipped} skipped, ${value.counts.pending} pending.`)
        for (const delivery of value.deliveries) {
          let line = `- ${delivery.channelName} (${delivery.channelType}, ${delivery.channelId}): ${delivery.status}`
          if (delivery.skipReason !== undefined) line += ` — skip reason: ${delivery.skipReason}`
          if (delivery.error !== undefined) line += ` — error: ${delivery.error}`
          lines.push(line)
        }
        lines.push(`Idempotency-Key: ${value.idempotencyKey}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    presentCall(args) {
      return {
        card: 'generic',
        title: `Send ${args.severity} notification: ${args.title}`,
        kind: 'other',
        rawInput: {
          title: args.title,
          severity: args.severity,
          ...(args.idempotencyKey === undefined ? {} : { idempotencyKey: args.idempotencyKey }),
          ...(args.alias === undefined ? {} : { alias: args.alias }),
        },
      }
    },
    async execute(args, exec) {
      let secrets = []
      try {
        const rawConfig = readConfig()
        secrets = readConfiguredSendKeys(rawConfig)
        const resolved = resolveClientConfig(rawConfig, args.alias)
        const prepared = prepareSendInput({
          ...args,
          idempotencyKey: args.idempotencyKey === undefined
            ? `${GENERATED_IDEMPOTENCY_PREFIX}${randomUUID()}`
            : args.idempotencyKey,
        })
        return await sendNotification(resolved, prepared, { signal: exec.signal })
      } catch (error) {
        throwToolError(error, exec.signal, secrets)
      }
    },
  })
}

function createChannelsTool(readConfig) {
  return defineTool({
    name: 'notify_hub_channels',
    host: 'independent',
    description: 'Inspect the configured notify-hub send key context: its key metadata, application, bound task route (including enabled state), and enabled route channels with min_severity. Use it to check connectivity and routing context; it does not send a notification.',
    parameters: {
      alias: {
        type: 'string',
        description: ALIAS_PARAMETER_DESCRIPTION,
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          key: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              id: { type: 'string', required: true },
              name: { type: 'string', required: true },
              hint: { type: 'string', required: true },
              expiresAt: { type: 'string' },
            },
          },
          application: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              id: { type: 'string', required: true },
              name: { type: 'string', required: true },
            },
          },
          route: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              id: { type: 'string', required: true },
              name: { type: 'string', required: true },
              enabled: { type: 'boolean', required: true },
            },
          },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                name: { type: 'string', required: true },
                type: { type: 'string', required: true },
                minSeverity: { type: 'string', required: true, enum: [...SEVERITIES] },
              },
            },
          },
        },
      },
      render(_args, value) {
        const lines = [
          `Application: ${value.application.name || '(unknown)'} (${value.application.id})`,
          `Route: ${value.route.name || '(unbound)'} (${value.route.id || 'none'})${value.route.enabled ? '' : ' [disabled]'}`,
          `Key: ${value.key.name || '(unnamed)'} (${value.key.hint})${value.key.expiresAt === undefined ? '' : `, expires ${value.key.expiresAt}`}`,
        ]
        if (value.items.length === 0) {
          lines.push('No enabled notify-hub channels are available to this send key.')
        } else {
          lines.push(`notify-hub channels (${value.items.length}):`)
          for (const channel of value.items) {
            lines.push(`- ${channel.name} (${channel.type}, ${channel.id}): min severity ${channel.minSeverity}`)
          }
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    presentCall(args) {
      return {
        card: 'generic',
        title: args?.alias === undefined ? 'Inspect notify-hub context' : `Inspect notify-hub context (${args.alias})`,
        kind: 'other',
      }
    },
    async execute(args, exec) {
      let secrets = []
      try {
        const rawConfig = readConfig()
        secrets = readConfiguredSendKeys(rawConfig)
        const resolved = resolveClientConfig(rawConfig, args?.alias)
        return await getSendContext(resolved, { signal: exec.signal })
      } catch (error) {
        throwToolError(error, exec.signal, secrets)
      }
    },
  })
}

function jsonResponse(response, status, value, headers = {}) {
  if (response.destroyed || response.writableEnded) return
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
    ...headers,
  })
  response.end(body)
}

function fieldValue(field, fallback) {
  if (field === undefined || field === null) return fallback
  if (typeof field === 'object' && typeof field.get === 'function') return field.get() ?? fallback
  return field
}

function readLocalRouteConfig(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const rawSecret = fieldValue(source.localSecret, '')
  return {
    secret: typeof rawSecret === 'string' ? rawSecret : '',
    allowRemote: fieldValue(source.allowRemote, false) === true,
  }
}

function usableLocalSecret(secret) {
  if (typeof secret !== 'string') return ''
  if (secret.length < LOCAL_SECRET_MIN_CHARS || secret.length > LOCAL_SECRET_MAX_CHARS) return ''
  if (CONTROL_CHARACTERS.test(secret)) return ''
  return secret
}

function headerValue(headers, name) {
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get(name) ?? undefined
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return Array.isArray(value) ? value[0] : value
  }
  return undefined
}

function bearer(headers) {
  const value = headerValue(headers, 'authorization')
  if (typeof value !== 'string') return undefined
  const match = /^Bearer\s+(.+)$/i.exec(value.trim())
  return match?.[1]
}

function safeEqual(provided, expected) {
  if (typeof provided !== 'string' || provided === '' || typeof expected !== 'string' || expected === '') return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false
  if (address === '::1') return true
  const ipv4 = address.startsWith('::ffff:') ? address.slice(7) : address
  return /^127(?:\.\d{1,3}){3}$/.test(ipv4)
}

function remoteAllowed(request, settings) {
  if (settings.allowRemote) return true
  return isLoopbackAddress(request.socket?.remoteAddress)
}

class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

async function readLocalJson(request, limit) {
  const declared = Number(headerValue(request.headers, 'content-length'))
  if (Number.isFinite(declared) && declared > limit) throw new RequestError(413, 'payload_too_large')

  const chunks = []
  let length = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    length += buffer.length
    if (length > limit) throw new RequestError(413, 'payload_too_large')
    chunks.push(buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks, length).toString('utf8'))
  } catch {
    throw new RequestError(400, 'invalid_json')
  }
}

const LOCAL_SEND_STATUS = Object.freeze({
  INVALID_ARGS: 400,
  NOTIFY_HUB_CONFIG: 400,
  NOTIFY_HUB_ALIAS_REQUIRED: 400,
  NOTIFY_HUB_ALIAS_NOT_FOUND: 400,
  NOTIFY_HUB_BAD_REQUEST: 400,
  NOTIFY_HUB_CONFLICT: 409,
  NOTIFY_HUB_RATE_LIMITED: 429,
  NOTIFY_HUB_TIMEOUT: 504,
  NOTIFY_HUB_NOT_CONFIGURED: 503,
  NOTIFY_HUB_UNAUTHORIZED: 502,
  NOTIFY_HUB_FORBIDDEN: 502,
  NOTIFY_HUB_NOT_FOUND: 502,
  NOTIFY_HUB_UNAVAILABLE: 502,
  NOTIFY_HUB_NETWORK: 502,
  NOTIFY_HUB_REDIRECT_BLOCKED: 502,
  NOTIFY_HUB_INVALID_RESPONSE: 502,
})

function authorizeLocalSend(request, readConfig) {
  const secret = usableLocalSecret(readLocalRouteConfig(readConfig()).secret)
  if (!secret) return 'anonymous'
  const provided = headerValue(request.headers, 'x-notify-hub-secret') ?? bearer(request.headers)
  return safeEqual(provided, secret) ? 'anonymous' : 'deny'
}

async function handleLocalSendRequest(request, response, readConfig) {
  const settings = readLocalRouteConfig(readConfig())
  if (!remoteAllowed(request, settings)) {
    jsonResponse(response, 403, { error: { code: 'forbidden', message: 'Remote callers are disabled.' } })
    return
  }
  const localSecret = usableLocalSecret(settings.secret)
  if (!localSecret) {
    jsonResponse(response, 503, {
      error: {
        code: 'local_route_not_configured',
        message: `Set localSecret (${LOCAL_SECRET_MIN_CHARS}-${LOCAL_SECRET_MAX_CHARS} characters) in the notify-hub plugin configuration first.`,
      },
    })
    return
  }
  if (request.method !== 'POST') {
    jsonResponse(response, 405, {
      error: { code: 'method_not_allowed', message: 'Use POST.' },
    }, { allow: 'POST' })
    return
  }

  let payload
  try {
    payload = await readLocalJson(request, LOCAL_MAX_BODY_BYTES)
  } catch (error) {
    if (error instanceof RequestError) {
      jsonResponse(response, error.status, {
        error: { code: error.code, message: error.code === 'payload_too_large' ? `Request body exceeds ${LOCAL_MAX_BODY_BYTES} bytes.` : 'Request body must be valid JSON.' },
      })
      return
    }
    jsonResponse(response, 500, {
      error: { code: 'NOTIFY_HUB_INTERNAL', message: 'Unexpected notify-hub error.' },
    })
    return
  }

  const rawConfig = readConfig()
  const secrets = [...readConfiguredSendKeys(rawConfig), localSecret]
  try {
    const body = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
    const resolved = resolveClientConfig(rawConfig, body.alias)
    const prepared = prepareSendInput({
      ...body,
      idempotencyKey: body.idempotencyKey === undefined
        ? `${GENERATED_IDEMPOTENCY_PREFIX}${randomUUID()}`
        : body.idempotencyKey,
    })
    const result = await sendNotification(resolved, prepared)
    jsonResponse(response, 201, result)
  } catch (error) {
    if (error instanceof NotifyHubInputError) {
      jsonResponse(response, 400, {
        error: {
          code: 'INVALID_ARGS',
          message: redactSecret(error.message, secrets),
          violations: error.violations.map(item => redactSecret(item, secrets)),
        },
      })
      return
    }
    if (error instanceof NotifyHubClientError) {
      jsonResponse(response, LOCAL_SEND_STATUS[error.code] ?? 500, {
        error: { code: error.code, message: redactSecret(error.message, secrets) },
      })
      return
    }
    jsonResponse(response, 500, {
      error: { code: 'NOTIFY_HUB_INTERNAL', message: 'Unexpected notify-hub error.' },
    })
  }
}

async function handleContextRequest(request, response, readConfig) {
  if (request.method !== 'GET') {
    jsonResponse(response, 405, {
      error: { code: 'method_not_allowed', message: 'Use GET.' },
    }, { allow: 'GET' })
    return
  }
  try {
    const config = readConfig()
    const base = resolveBaseConfig(config)
    const entries = listConfiguredKeys(config)
    if (entries.length === 0) {
      throw new NotifyHubClientError(
        'NOTIFY_HUB_NOT_CONFIGURED',
        'notify-hub send key is not configured. Add a send key in the DSH Plugins page.',
      )
    }
    const contexts = await Promise.all(entries.map(async entry => {
      try {
        const context = await getSendContext({
          ...base,
          alias: entry.alias,
          sendKey: entry.key,
        })
        return { alias: entry.alias, ok: true, ...context }
      } catch (error) {
        if (error instanceof NotifyHubClientError) {
          return {
            alias: entry.alias,
            ok: false,
            error: { code: error.code, message: error.message },
          }
        }
        return {
          alias: entry.alias,
          ok: false,
          error: { code: 'NOTIFY_HUB_INTERNAL', message: 'Unexpected notify-hub error.' },
        }
      }
    }))
    jsonResponse(response, 200, { contexts })
  } catch (error) {
    if (error instanceof NotifyHubClientError) {
      const status = error.code === 'NOTIFY_HUB_NOT_CONFIGURED' || error.code === 'NOTIFY_HUB_CONFIG' ? 400 : 502
      jsonResponse(response, status, {
        error: { code: error.code, message: error.message },
      })
      return
    }
    jsonResponse(response, 500, {
      error: { code: 'NOTIFY_HUB_INTERNAL', message: 'Unexpected notify-hub error.' },
    })
  }
}

export function apply(ctx, config = {}) {
  const readConfig = () => config
  ctx.tools.register(createSendTool(readConfig))
  ctx.tools.register(createChannelsTool(readConfig))

  // Web routes are optional so the tools also work in non-Web hosts.
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: ROUTE_PATH,
      auth: 'required',
      handler: (request, response) => handleContextRequest(request, response, readConfig),
    }), 'notify-hub: context route')
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: LOCAL_SEND_ROUTE_PATH,
      auth: request => authorizeLocalSend(request, readConfig),
      handler: (request, response) => handleLocalSendRequest(request, response, readConfig),
    }), 'notify-hub: local send route')
  })
}
