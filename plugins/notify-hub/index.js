import { randomUUID } from 'node:crypto'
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
  listChannels,
  prepareSendInput,
  readConfiguredSendKey,
  redactSecret,
  resolveClientConfig,
  sendNotification,
} from './notify-hub-client.js'

let Config
try {
  const { default: z } = await import('@deepseek-ai/schemastery')
  Config = z.object({
    baseUrl: z.string().default(DEFAULTS.baseUrl).volatile(),
    sendKey: z.string().default(DEFAULTS.sendKey).role('secret').volatile(),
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

const ROUTE_PATH = '/api/dsh-notify-hub/channels'
const GENERATED_IDEMPOTENCY_PREFIX = 'dsh-'

/** Expected notify-hub tool failure carrying a stable machine-routable code. */
class NotifyHubError extends HarnessError {
  constructor(code, message, options = {}) {
    super(message, code, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'NotifyHubError'
    this.upstreamStatus = options.upstreamStatus
    this.upstreamCode = options.upstreamCode
  }
}

function throwToolError(error, signal, secret) {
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
  const detail = redactSecret(String(error?.message ?? error), secret).slice(0, 500)
  const safeCause = new Error(detail)
  if (error && typeof error === 'object') {
    if (typeof error.name === 'string' && error.name !== '') safeCause.name = error.name
    if (typeof error.stack === 'string') safeCause.stack = redactSecret(error.stack, secret)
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
        },
      }
    },
    async execute(args, exec) {
      let secret = ''
      try {
        const rawConfig = readConfig()
        secret = readConfiguredSendKey(rawConfig)
        const resolved = resolveClientConfig(rawConfig)
        const prepared = prepareSendInput({
          ...args,
          idempotencyKey: args.idempotencyKey === undefined
            ? `${GENERATED_IDEMPOTENCY_PREFIX}${randomUUID()}`
            : args.idempotencyKey,
        })
        return await sendNotification(resolved, prepared, { signal: exec.signal })
      } catch (error) {
        throwToolError(error, exec.signal, secret)
      }
    },
  })
}

function createChannelsTool(readConfig) {
  return defineTool({
    name: 'notify_hub_channels',
    host: 'independent',
    description: 'List the enabled notify-hub channels available to the configured send key, including each channel\'s id, name, type, and min_severity. Use it to check connectivity and routing context; it does not send a notification.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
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
        if (value.items.length === 0) {
          return [{ type: 'text', text: 'No enabled notify-hub channels are available to this send key.' }]
        }
        const lines = [`notify-hub channels (${value.items.length}):`]
        for (const channel of value.items) {
          lines.push(`- ${channel.name} (${channel.type}, ${channel.id}): min severity ${channel.minSeverity}`)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    presentCall() {
      return { card: 'generic', title: 'List notify-hub channels', kind: 'other' }
    },
    async execute(_args, exec) {
      let secret = ''
      try {
        const rawConfig = readConfig()
        secret = readConfiguredSendKey(rawConfig)
        const resolved = resolveClientConfig(rawConfig)
        return await listChannels(resolved, { signal: exec.signal })
      } catch (error) {
        throwToolError(error, exec.signal, secret)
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

async function handleChannelsRequest(request, response, readConfig) {
  if (request.method !== 'GET') {
    jsonResponse(response, 405, {
      error: { code: 'method_not_allowed', message: 'Use GET.' },
    }, { allow: 'GET' })
    return
  }
  try {
    const resolved = resolveClientConfig(readConfig())
    const result = await listChannels(resolved)
    jsonResponse(response, 200, result)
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

  // The Web test route is optional so the tools also work in non-Web hosts.
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: ROUTE_PATH,
      auth: 'required',
      handler: (request, response) => handleChannelsRequest(request, response, readConfig),
    }), 'notify-hub: channels route')
  })
}
