import { timingSafeEqual } from 'node:crypto'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { HarnessError } from '@deepseek-ai/dsh-error'

let Config
try {
  const { default: z } = await import('@deepseek-ai/schemastery')
  Config = z.object({
    path: z.string().default('/api/dsh-im-push'),
    secret: z.string().default('').role('secret').volatile(),
    aliases: z.array(z.object({
      name: z.string().default(''),
      bot: z.string().default(''),
      target: z.string().default(''),
    })).default([]).volatile(),
    allowRemote: z.boolean().default(false),
    maxBodyBytes: z.number().default(64 * 1024),
  })
} catch {
  // Without schemastery the row config still works as plain data; only the UI form is missing.
}
export { Config }

export const inject = ['tools', 'webServer', 'dshIm']

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const MAX_TEXT_CHARS = 4000
const TOOL_NAME = 'im_push_bridge_send'
const TOOL_DELIVERY_ERROR_CODES = Object.freeze({
  'bad-request': 'IM_PUSH_BRIDGE_BAD_REQUEST',
  'unknown-bot': 'IM_PUSH_BRIDGE_UNKNOWN_BOT',
  'unknown-target': 'IM_PUSH_BRIDGE_UNKNOWN_TARGET',
  'target-conflict': 'IM_PUSH_BRIDGE_TARGET_CONFLICT',
  'invalid-target': 'IM_PUSH_BRIDGE_INVALID_TARGET',
  'bot-not-connected': 'IM_PUSH_BRIDGE_BOT_NOT_CONNECTED',
  'target-rejected': 'IM_PUSH_BRIDGE_TARGET_REJECTED',
  'delivery-failed': 'IM_PUSH_BRIDGE_DELIVERY_FAILED',
  cancelled: 'IM_PUSH_BRIDGE_CANCELLED',
})

const DEFAULTS = Object.freeze({
  path: '/api/dsh-im-push',
  secret: '',
  aliases: [],
  allowRemote: false,
  maxBodyBytes: 64 * 1024,
})

class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

class ImPushBridgeError extends HarnessError {
  constructor(code, message, options = {}) {
    super(message, code, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'ImPushBridgeError'
    this.deliveryCode = options.deliveryCode
  }
}

function errorDetail(error) {
  try {
    return String(error?.message ?? error).slice(0, 500)
  } catch {
    return 'unknown error'
  }
}

function safeToolCause(error) {
  const cause = new Error(errorDetail(error))
  if (error && typeof error === 'object') {
    if (typeof error.name === 'string' && error.name !== '') cause.name = error.name
    if (typeof error.code === 'string') cause.code = error.code
  }
  return cause
}

function candidateSuffix(candidates) {
  return Array.isArray(candidates) && candidates.length > 0
    ? ` Candidates: ${candidates.join(', ')}.`
    : ''
}

function json(response, status, value, headers = {}) {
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
  if (typeof provided !== 'string' || provided === '') return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function readJson(request, limit) {
  const declared = Number(request.headers['content-length'])
  if (Number.isFinite(declared) && declared > limit) throw new RequestError(413, 'payload-too-large')

  const chunks = []
  let length = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    length += buffer.length
    if (length > limit) throw new RequestError(413, 'payload-too-large')
    chunks.push(buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks, length).toString('utf8'))
  } catch {
    throw new RequestError(400, 'invalid-json')
  }
}

function remoteAllowed(request, config) {
  if (config.allowRemote) return true
  const address = request.socket?.remoteAddress
  return typeof address === 'string' && LOOPBACK.has(address)
}

// HTTP status of one @xmanrui/dsh-im delivery error code.
const DELIVERY_STATUS = Object.freeze({
  'bad-request': 400,
  'unknown-bot': 404,
  'unknown-target': 404,
  'target-conflict': 409,
  'invalid-target': 422,
  'bot-not-connected': 503,
  'target-rejected': 422,
  'delivery-failed': 502,
  cancelled: 408,
})

function targetLabel(botId, target) {
  return `${botId}/${String(target?.targetId ?? '')}`
}

/** Every delivery target of every mounted bot, as `{ botId, channel, ...target }`. */
async function dshImTargets(host) {
  const bots = await host.listBots()
  const targets = []
  const failures = []
  for (const bot of bots ?? []) {
    try {
      const list = await host.listTargets(bot.botId)
      for (const target of list ?? []) targets.push({ botId: bot.botId, channel: bot.channel, ...target })
    } catch (error) {
      failures.push({
        botId: bot.botId,
        channel: bot.channel,
        code: error?.code ?? 'list-failed',
        message: String(error?.message ?? error),
      })
    }
  }
  return { bots: bots ?? [], targets, failures }
}

function normalizeAliases(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    const bot = typeof item.bot === 'string' ? item.bot.trim() : ''
    const target = typeof item.target === 'string' ? item.target.trim() : ''
    if (!name) continue
    out.push({ name, bot, target })
  }
  return out
}

/** Read the requested destination from one send payload: `alias`, or `target` (optionally `botId/targetId`) and `bot`. */
function requestedTarget(payload, settings) {
  const aliasName = typeof payload?.alias === 'string' ? payload.alias.trim() : ''
  const aliases = normalizeAliases(settings.aliases)
  const alias = aliasName ? aliases.find(item => item.name === aliasName) : undefined
  if (aliasName && !alias) {
    const error = new Error(`Unknown alias: ${aliasName}`)
    error.code = 'alias-not-found'
    error.status = 404
    error.candidates = aliases.map(item => item.name)
    throw error
  }

  const bot = typeof payload?.bot === 'string' && payload.bot.trim() !== ''
    ? payload.bot.trim()
    : (alias?.bot || '')
  let target = typeof payload?.target === 'string' && payload.target.trim() !== ''
    ? payload.target.trim()
    : (alias?.target || '')
  let botId = bot
  if (botId === '' && target.includes('/')) {
    const [head, ...rest] = target.split('/')
    botId = head
    target = rest.join('/')
  }
  return {
    bot: botId === '' ? undefined : botId,
    target: target === '' ? undefined : target,
    alias: aliasName || undefined,
  }
}

/** Resolve the one delivery target the request asks for; without an explicit target only a unique one is used. */
async function resolveDshImTarget(host, wanted) {
  const { targets } = await dshImTargets(host)
  let candidates = targets
  if (wanted.bot) candidates = candidates.filter(target => target.botId === wanted.bot)
  if (wanted.target) candidates = candidates.filter(target => target.targetId === wanted.target)
  if (candidates.length === 1) return candidates[0]

  const error = new Error(candidates.length
    ? 'Multiple targets match; pass bot and target explicitly.'
    : 'No target found; call GET /chats for the available targets.')
  error.code = candidates.length ? 'chat-ambiguous' : 'chat-unresolved'
  error.status = wanted.target !== undefined && candidates.length === 0 ? 404 : 409
  error.candidates = (candidates.length ? candidates : targets).map(target => targetLabel(target.botId, target))
  throw error
}

/** Read one Config field: a volatile field is a live reference, an ordinary field its value. */
function fieldValue(field, fallback) {
  if (field === undefined || field === null) return fallback
  if (typeof field === 'object' && typeof field.get === 'function') return field.get() ?? fallback
  return field
}

function createSendTool(read, getHost) {
  return defineTool({
    name: TOOL_NAME,
    host: 'independent',
    description: 'Send a plain-text message to a connected IM chat through the configured DSH-IM push bridge. Resolve the destination from a configured alias, explicit bot/target, or omit both only when exactly one delivery target exists. The HTTP x-push-secret is not required for this model tool; it uses the configured dshIm service directly. A sent=true result means the platform accepted the request, not that the recipient read it.',
    parameters: {
      text: {
        type: 'string',
        required: true,
        description: 'Plain-text message to send (1-4000 characters; must not be blank).',
      },
      alias: {
        type: 'string',
        description: 'Configured alias name from the Plugins page (recommended). Required to choose among multiple targets when bot/target are omitted; may be omitted when only one delivery target exists.',
      },
      target: {
        type: 'string',
        description: 'Optional targetId, or botId/targetId. Overrides the alias target when provided.',
      },
      bot: {
        type: 'string',
        description: 'Optional botId used to disambiguate or override the alias bot.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', required: true, enum: ['confirmed'] },
          sent: { type: 'boolean', required: true },
          botId: { type: 'string', required: true },
          targetId: { type: 'string', required: true },
        },
      },
      render(_args, value) {
        return [{
          type: 'text',
          text: `IM push ${value.sent ? 'confirmed' : 'not confirmed'} via ${value.botId}/${value.targetId} (status: ${value.status}).`,
        }]
      },
    },
    presentCall(args) {
      const alias = typeof args?.alias === 'string' ? args.alias.trim() : ''
      const preview = typeof args?.text === 'string'
        ? args.text.trim().replace(/\s+/g, ' ').slice(0, 80)
        : ''
      return {
        card: 'generic',
        title: `Send IM message${alias === '' ? '' : ` via ${alias}`}${preview === '' ? '' : `: ${preview}`}`,
        kind: 'other',
        rawInput: {
          ...(alias === '' ? {} : { alias }),
          ...(typeof args?.bot === 'string' && args.bot.trim() !== '' ? { bot: args.bot.trim() } : {}),
          ...(typeof args?.target === 'string' && args.target.trim() !== '' ? { target: args.target.trim() } : {}),
        },
      }
    },
    async execute(args, exec) {
      const violations = []
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        violations.push('arguments must be an object')
      } else {
        if (typeof args.text !== 'string' || args.text.trim() === '') {
          violations.push('text must be a non-empty string')
        } else if (args.text.length > MAX_TEXT_CHARS) {
          violations.push(`text must be at most ${MAX_TEXT_CHARS} characters`)
        }
        for (const field of ['alias', 'bot', 'target']) {
          if (args[field] !== undefined && typeof args[field] !== 'string') {
            violations.push(`${field} must be a string`)
          }
        }
      }
      if (violations.length > 0) throw new ToolArgsError(violations)

      try {
        const settings = read()
        const payload = {
          alias: args.alias === undefined ? '' : args.alias,
          bot: args.bot === undefined ? '' : args.bot,
          target: args.target === undefined ? '' : args.target,
        }

        let wanted
        try {
          wanted = requestedTarget(payload, settings)
        } catch (error) {
          if (error?.code === 'alias-not-found') {
            const configured = Array.isArray(error.candidates) && error.candidates.length > 0
              ? ` Configured aliases: ${error.candidates.join(', ')}.`
              : ' No aliases are configured in the Plugins page.'
            throw new ImPushBridgeError(
              'IM_PUSH_BRIDGE_ALIAS_NOT_FOUND',
              `${errorDetail(error)}.${configured}`,
              { cause: safeToolCause(error) },
            )
          }
          throw error
        }

        const host = getHost()
        if (!host) {
          throw new ImPushBridgeError(
            'IM_PUSH_BRIDGE_IM_UNAVAILABLE',
            'The dshIm delivery service is not available.',
          )
        }

        let target
        try {
          target = await resolveDshImTarget(host, wanted)
        } catch (error) {
          if (error?.code === 'chat-ambiguous') {
            throw new ImPushBridgeError(
              'IM_PUSH_BRIDGE_CHAT_AMBIGUOUS',
              `Multiple delivery targets match; pass bot and target explicitly.${candidateSuffix(error.candidates)}`,
              { cause: safeToolCause(error) },
            )
          }
          if (error?.code === 'chat-unresolved') {
            throw new ImPushBridgeError(
              'IM_PUSH_BRIDGE_CHAT_UNRESOLVED',
              `No delivery target matched the request.${candidateSuffix(error.candidates)}`,
              { cause: safeToolCause(error) },
            )
          }
          throw error
        }

        try {
          const options = exec?.signal === undefined ? {} : { signal: exec.signal }
          const result = await host.send(target.botId, target.targetId, args.text, options)
          return {
            status: 'confirmed',
            sent: result?.sent === true,
            botId: target.botId,
            targetId: target.targetId,
          }
        } catch (error) {
          if (error?.name === 'AbortError' || exec?.signal?.aborted) throw error
          const deliveryCode = typeof error?.code === 'string' ? error.code : ''
          const code = TOOL_DELIVERY_ERROR_CODES[deliveryCode] ?? 'IM_PUSH_BRIDGE_DELIVERY_FAILED'
          throw new ImPushBridgeError(code, errorDetail(error), {
            cause: safeToolCause(error),
            deliveryCode: deliveryCode === '' ? undefined : deliveryCode,
          })
        }
      } catch (error) {
        if (error instanceof ToolArgsError || error instanceof ImPushBridgeError) throw error
        if (error?.name === 'AbortError' || exec?.signal?.aborted) throw error
        throw new ImPushBridgeError(
          'IM_PUSH_BRIDGE_INTERNAL',
          `IM push bridge tool failed: ${errorDetail(error)}`,
          { cause: safeToolCause(error) },
        )
      }
    },
  })
}

export function apply(ctx, config = {}) {
  const read = () => ({
    path: fieldValue(config.path, DEFAULTS.path),
    secret: fieldValue(config.secret, DEFAULTS.secret),
    aliases: normalizeAliases(fieldValue(config.aliases, DEFAULTS.aliases)),
    allowRemote: fieldValue(config.allowRemote, DEFAULTS.allowRemote),
    maxBodyBytes: fieldValue(config.maxBodyBytes, DEFAULTS.maxBodyBytes),
  })

  const initial = read()
  if (typeof initial.path !== 'string' || !initial.path.startsWith('/')) {
    throw new Error('im-push-bridge: config.path must start with "/"')
  }

  const base = initial.path.replace(/\/+$/, '')
  ctx.tools.register(createSendTool(read, () => ctx.get('dshIm')))
  const usableSecret = settings => (typeof settings.secret === 'string' && settings.secret.length >= 16 ? settings.secret : '')
  const authorizeSend = (request) => {
    const secret = usableSecret(read())
    if (!secret) return 'anonymous'
    const provided = headerValue(request.headers, 'x-push-secret') ?? bearer(request.headers)
    return safeEqual(provided, secret) ? 'anonymous' : 'deny'
  }
  // /chats is read-only: allow secret holders (external scripts) or DSH-authenticated web users (UI).
  const authorizeChats = (request) => {
    const secret = usableSecret(read())
    const provided = headerValue(request.headers, 'x-push-secret') ?? bearer(request.headers)
    if (secret && safeEqual(provided, secret)) return 'anonymous'
    return 'required'
  }

  const notConfigured = (response) => json(response, 503, {
    error: { code: 'not-configured', message: 'Set config.secret (at least 16 characters) in the plugin configuration first.' },
  })

  const send = async (request, response) => {
    const settings = read()
    if (!remoteAllowed(request, settings)) {
      json(response, 403, { error: { code: 'forbidden', message: 'Remote callers are disabled.' } })
      return
    }
    if (!usableSecret(settings)) {
      notConfigured(response)
      return
    }
    if (request.method !== 'POST') {
      json(response, 405, { error: { code: 'method-not-allowed', message: 'Use POST.' } }, { allow: 'POST' })
      return
    }

    const host = ctx.get('dshIm')
    if (!host) {
      json(response, 503, { error: { code: 'im-unavailable', message: 'The dshIm delivery service is not available.' } })
      return
    }

    let payload
    try {
      payload = await readJson(request, settings.maxBodyBytes)
    } catch (error) {
      if (error instanceof RequestError) {
        json(response, error.status, { error: { code: error.code, message: error.code } })
        return
      }
      throw error
    }

    const text = payload?.text
    if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_TEXT_CHARS) {
      json(response, 400, {
        error: { code: 'invalid-text', message: `text must be a non-empty string of at most ${MAX_TEXT_CHARS} characters` },
      })
      return
    }

    let target
    try {
      target = await resolveDshImTarget(host, requestedTarget(payload, settings))
    } catch (error) {
      json(response, error.status ?? 409, {
        error: { code: error.code, message: error.message, candidates: error.candidates ?? [] },
      })
      return
    }

    try {
      const result = await host.send(target.botId, target.targetId, text, {})
      json(response, 200, {
        status: 'confirmed',
        sent: result?.sent === true,
        botId: target.botId,
        targetId: target.targetId,
      })
    } catch (error) {
      json(response, DELIVERY_STATUS[error?.code] ?? 502, {
        error: { code: error?.code ?? 'send-failed', message: String(error?.message ?? error) },
      })
    }
  }

  const chats = async (request, response) => {
    const settings = read()
    if (!remoteAllowed(request, settings)) {
      json(response, 403, { error: { code: 'forbidden', message: 'Remote callers are disabled.' } })
      return
    }
    if (!usableSecret(settings)) {
      notConfigured(response)
      return
    }
    if (request.method !== 'GET') {
      json(response, 405, { error: { code: 'method-not-allowed', message: 'Use GET.' } }, { allow: 'GET' })
      return
    }

    const host = ctx.get('dshIm')
    if (!host) {
      json(response, 503, { error: { code: 'im-unavailable', message: 'The dshIm delivery service is not available.' } })
      return
    }

    let listed
    try {
      listed = await dshImTargets(host)
    } catch (error) {
      json(response, DELIVERY_STATUS[error?.code] ?? 502, {
        error: { code: error?.code ?? 'list-failed', message: String(error?.message ?? error) },
      })
      return
    }
    json(response, 200, {
      bots: listed.bots,
      aliases: normalizeAliases(settings.aliases),
      targets: listed.targets.map(target => ({
        botId: target.botId,
        channel: target.channel,
        targetId: target.targetId,
        name: target.name,
        kind: target.kind,
        route: target.route,
        sessionSync: target.sessionSync,
      })),
      failures: listed.failures,
    })
  }

  const test = async (request, response) => {
    const settings = read()
    if (!remoteAllowed(request, settings)) {
      json(response, 403, { error: { code: 'forbidden', message: 'Remote callers are disabled.' } })
      return
    }
    if (!usableSecret(settings)) {
      notConfigured(response)
      return
    }
    if (request.method !== 'POST') {
      json(response, 405, { error: { code: 'method-not-allowed', message: 'Use POST.' } }, { allow: 'POST' })
      return
    }

    const host = ctx.get('dshIm')
    if (!host) {
      json(response, 503, { error: { code: 'im-unavailable', message: 'The dshIm delivery service is not available.' } })
      return
    }

    let payload
    try {
      payload = await readJson(request, settings.maxBodyBytes)
    } catch (error) {
      if (error instanceof RequestError) {
        json(response, error.status, { error: { code: error.code, message: error.code } })
        return
      }
      throw error
    }

    const aliasName = typeof payload?.alias === 'string' ? payload.alias.trim() : ''
    if (!aliasName) {
      json(response, 400, { error: { code: 'missing-alias', message: 'alias is required for test sends' } })
      return
    }
    const aliases = normalizeAliases(settings.aliases)
    const alias = aliases.find(item => item.name === aliasName)
    if (!alias) {
      json(response, 404, { error: { code: 'alias-not-found', message: `Unknown alias: ${aliasName}`, candidates: aliases.map(item => item.name) } })
      return
    }

    let target
    try {
      target = await resolveDshImTarget(host, { bot: alias.bot, target: alias.target })
    } catch (error) {
      json(response, error.status ?? 409, {
        error: { code: error.code, message: error.message, candidates: error.candidates ?? [] },
      })
      return
    }

    try {
      const result = await host.send(target.botId, target.targetId, 'DSH push-bridge 测试消息 ✅', {})
      json(response, 200, {
        status: 'confirmed',
        sent: result?.sent === true,
        botId: target.botId,
        targetId: target.targetId,
        alias: aliasName,
      })
    } catch (error) {
      json(response, DELIVERY_STATUS[error?.code] ?? 502, {
        error: { code: error?.code ?? 'send-failed', message: String(error?.message ?? error) },
      })
    }
  }

  return ctx.effect(() => {
    const disposers = [
      ctx.webServer.register({ kind: 'exact', path: `${base}/send`, auth: authorizeSend, handler: send }),
      ctx.webServer.register({ kind: 'exact', path: `${base}/test`, auth: authorizeChats, handler: test }),
      ctx.webServer.register({ kind: 'exact', path: `${base}/chats`, auth: authorizeChats, handler: chats }),
    ]
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'im-push-bridge: http routes')
}
