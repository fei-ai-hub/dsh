import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { apply, inject } from '../index.js'

assert.deepEqual(inject, ['webServer', 'dshIm'], 'the routes need the web server and the dshIm delivery service')

const SECRET = 'test-secret-0123456789'
const originalFetch = globalThis.fetch

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

async function withGlobalFetch(impl, fn) {
  globalThis.fetch = impl
  try {
    return await fn()
  } finally {
    globalThis.fetch = originalFetch
  }
}

function contextWith(services) {
  const routes = new Map()
  const ctx = {
    get: name => services[name],
    effect: fn => {
      const dispose = fn()
      return () => dispose()
    },
    webServer: {
      register: route => {
        assert.equal(routes.has(route.path), false, `duplicate route ${route.path}`)
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
  }
  return { ctx, routes }
}

function harness(config = { secret: SECRET }, dshImOverrides = {}) {
  const sent = []
  const dshIm = {
    listBots: async () => [{ botId: 'wx_test', channel: 'weixin' }],
    listTargets: async () => [{
      targetId: 'p2p:test',
      name: 'Test',
      kind: 'user',
      route: { toUserId: 'test@im.wechat' },
    }],
    send: async (botId, targetId, text) => {
      sent.push({ botId, targetId, text })
      return { sent: true }
    },
    ...dshImOverrides,
  }
  const { ctx, routes } = contextWith({ dshIm })
  apply(ctx, config)
  return { routes, sent, dshIm }
}

function request(method, body, headers = {}) {
  const buffer = Buffer.from(body ?? '')
  return {
    method,
    headers: { 'content-type': 'application/json', 'content-length': String(buffer.length), ...headers },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() { yield buffer },
  }
}

function response() {
  return {
    destroyed: false,
    writableEnded: false,
    writeHead(status) { this.status = status },
    end(body) { this.body = JSON.parse(body); this.writableEnded = true },
  }
}

// 1. routes and auth
{
  const { routes } = harness()
  assert.ok(routes.has('/api/dsh-im-push/send'))
  assert.ok(routes.has('/api/dsh-im-push/chats'))
  const sendRoute = routes.get('/api/dsh-im-push/send')
  assert.equal(sendRoute.auth({ headers: { 'x-push-secret': SECRET } }), 'anonymous')
  assert.equal(sendRoute.auth({ headers: { 'x-push-secret': 'wrong' } }), 'deny')
  assert.equal(sendRoute.auth({ headers: { authorization: `Bearer ${SECRET}` } }), 'anonymous')
  assert.equal(sendRoute.auth({ headers: {} }), 'deny')
  const chatsRoute = routes.get('/api/dsh-im-push/chats')
  assert.equal(chatsRoute.auth({ headers: { 'x-push-secret': SECRET } }), 'anonymous')
  assert.equal(chatsRoute.auth({ headers: { 'x-push-secret': 'wrong' } }), 'required')
  assert.equal(chatsRoute.auth({ headers: {} }), 'required')
}

// 2. successful send resolves the single target
{
  const { routes, sent } = harness()
  const res = response()
  await routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello' })), res)
  assert.equal(res.status, 200)
  assert.equal(res.body.sent, true)
  assert.deepEqual(sent.at(-1), { botId: 'wx_test', targetId: 'p2p:test', text: 'hello' })
}

// 3. the request target selects one of several targets
{
  const { routes, sent } = harness({ secret: SECRET }, {
    listTargets: async () => [
      { targetId: 'p2p:test', kind: 'user', route: {} },
      { targetId: 'p2p:fixed', kind: 'user', route: {} },
    ],
  })
  const route = routes.get('/api/dsh-im-push/send')
  const res = response()
  await route.handler(request('POST', JSON.stringify({ text: 'hi', target: 'p2p:fixed' })), res)
  assert.equal(res.status, 200)
  assert.equal(sent.at(-1).targetId, 'p2p:fixed')

  const qualified = response()
  await route.handler(request('POST', JSON.stringify({ text: 'hi', target: 'wx_test/p2p:test' })), qualified)
  assert.equal(qualified.status, 200)
  assert.equal(sent.at(-1).targetId, 'p2p:test')
}

// 4. invalid input
{
  const { routes } = harness()
  const route = routes.get('/api/dsh-im-push/send')
  for (const [payload, status] of [
    [JSON.stringify({ text: '' }), 400],
    [JSON.stringify({ text: 'x'.repeat(4001) }), 400],
    ['not-json', 400],
    [JSON.stringify({ noText: true }), 400],
  ]) {
    const res = response()
    await route.handler(request('POST', payload), res)
    assert.equal(res.status, status, `payload ${payload.slice(0, 20)}`)
  }
}

// 5. method and content limits
{
  const { routes } = harness({ secret: SECRET, maxBodyBytes: 16 })
  const route = routes.get('/api/dsh-im-push/send')
  const wrongMethod = response()
  await route.handler(request('GET'), wrongMethod)
  assert.equal(wrongMethod.status, 405)
  const tooLarge = response()
  await route.handler(request('POST', JSON.stringify({ text: 'x'.repeat(100) })), tooLarge)
  assert.equal(tooLarge.status, 413)
}

// 6. remote caller refused by default
{
  const { routes } = harness()
  const req = request('POST', JSON.stringify({ text: 'hello' }))
  req.socket.remoteAddress = '203.0.113.9'
  const res = response()
  await routes.get('/api/dsh-im-push/send').handler(req, res)
  assert.equal(res.status, 403)
}

// 7. not configured: routes exist but answer 503
{
  const { routes } = harness({ secret: '' })
  for (const path of ['/api/dsh-im-push/send', '/api/dsh-im-push/chats']) {
    const res = response()
    await routes.get(path).handler(request(path.endsWith('send') ? 'POST' : 'GET', JSON.stringify({ text: 'x' })), res)
    assert.equal(res.status, 503)
    assert.equal(res.body.error.code, 'not-configured')
  }
}

// 8. ambiguous targets are refused and the request target selects one
{
  const targets = [
    { targetId: 'p2p:a', kind: 'user', route: {} },
    { targetId: 'p2p:b', kind: 'user', route: {} },
  ]
  const ambiguous = harness({ secret: SECRET }, { listTargets: async () => targets })
  const refused = response()
  await ambiguous.routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello' })), refused)
  assert.equal(refused.status, 409)
  assert.equal(refused.body.error.code, 'chat-ambiguous')
  assert.deepEqual(refused.body.error.candidates.sort(), ['wx_test/p2p:a', 'wx_test/p2p:b'])

  const narrowed = harness({ secret: SECRET }, { listTargets: async () => targets })
  const res = response()
  await narrowed.routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello', target: 'p2p:b' })), res)
  assert.equal(res.status, 200)
  assert.equal(narrowed.sent.at(-1).targetId, 'p2p:b')

  const unknown = response()
  await narrowed.routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello', target: 'p2p:missing' })), unknown)
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'chat-unresolved')
  assert.deepEqual(unknown.body.error.candidates.sort(), ['wx_test/p2p:a', 'wx_test/p2p:b'])
}

// 9. the delivery error code becomes the HTTP status
{
  const { routes } = harness({ secret: SECRET }, {
    send: async () => {
      throw Object.assign(new Error('Unknown target'), { code: 'unknown-target' })
    },
  })
  const res = response()
  await routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello' })), res)
  assert.equal(res.status, 404)
  assert.equal(res.body.error.code, 'unknown-target')
}

// 10. dshIm missing
{
  const { ctx, routes } = contextWith({})
  apply(ctx, { secret: SECRET })
  const res = response()
  await routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello' })), res)
  assert.equal(res.status, 503)
  assert.equal(res.body.error.code, 'im-unavailable')
}

// 11. target discovery reports every channel, target, and per-bot failure
{
  const { routes } = harness({ secret: SECRET }, {
    listBots: async () => [
      { botId: 'wx_test', channel: 'weixin' },
      { botId: 'fs_test', channel: 'feishu' },
      { botId: 'mx_broken', channel: 'matrix' },
    ],
    listTargets: async botId => {
      if (botId === 'wx_test') return [{ targetId: 'p2p:test', name: 'WeChat P2P', kind: 'user', route: {} }]
      if (botId === 'fs_test') return [{ targetId: 'grp:test', name: 'Feishu Group', kind: 'group', route: {} }]
      throw Object.assign(new Error('matrix offline'), { code: 'provider-unavailable' })
    },
  })
  const res = response()
  await routes.get('/api/dsh-im-push/chats').handler(request('GET'), res)
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.targets.map(target => ({ botId: target.botId, channel: target.channel, targetId: target.targetId })), [
    { botId: 'wx_test', channel: 'weixin', targetId: 'p2p:test' },
    { botId: 'fs_test', channel: 'feishu', targetId: 'grp:test' },
  ])
  assert.deepEqual(res.body.bots, [
    { botId: 'wx_test', channel: 'weixin' },
    { botId: 'fs_test', channel: 'feishu' },
    { botId: 'mx_broken', channel: 'matrix' },
  ])
  assert.deepEqual(res.body.failures, [{
    botId: 'mx_broken',
    channel: 'matrix',
    code: 'provider-unavailable',
    message: 'matrix offline',
  }])
}

// 12. volatile config references are read per request
{
  let secret = ''
  const { routes } = harness({ secret: { get: () => secret } })
  const route = routes.get('/api/dsh-im-push/send')
  const unconfigured = response()
  await route.handler(request('POST', JSON.stringify({ text: 'hello' })), unconfigured)
  assert.equal(unconfigured.status, 503)
  assert.equal(unconfigured.body.error.code, 'not-configured')

  secret = SECRET
  assert.equal(route.auth({ headers: { 'x-push-secret': 'wrong' } }), 'deny')
  assert.equal(route.auth({ headers: { 'x-push-secret': SECRET } }), 'anonymous')
  const sent = response()
  await route.handler(request('POST', JSON.stringify({ text: 'hello' })), sent)
  assert.equal(sent.status, 200)
  assert.equal(sent.body.sent, true)
}

// 13. a too-short secret leaves the bridge unconfigured
{
  const { routes } = harness({ secret: 'short' })
  const res = response()
  await routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hello' })), res)
  assert.equal(res.status, 503)
  assert.equal(res.body.error.code, 'not-configured')
}

// 14. alias resolves to a configured target
{
  const { routes, sent } = harness({
    secret: SECRET,
    aliases: [{ name: 'wechat-pf', bot: 'wx_test', target: 'p2p:test' }],
  }, {
    listTargets: async () => [
      { targetId: 'p2p:test', kind: 'user', route: {} },
      { targetId: 'p2p:other', kind: 'user', route: {} },
    ],
  })
  const res = response()
  await routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hi', alias: 'wechat-pf' })), res)
  assert.equal(res.status, 200)
  assert.deepEqual(sent.at(-1), { botId: 'wx_test', targetId: 'p2p:test', text: 'hi' })

  const missing = response()
  await routes.get('/api/dsh-im-push/send').handler(request('POST', JSON.stringify({ text: 'hi', alias: 'nope' })), missing)
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, 'alias-not-found')

  const chats = response()
  await routes.get('/api/dsh-im-push/chats').handler(request('GET'), chats)
  assert.deepEqual(chats.body.aliases, [{ name: 'wechat-pf', bot: 'wx_test', target: 'p2p:test' }])
}

// 15. the Web test endpoint sends the default message for a saved alias
{
  const { routes, sent } = harness({
    secret: SECRET,
    aliases: [{ name: 'wechat-pf', bot: 'wx_test', target: 'p2p:test' }],
  }, {
    listTargets: async () => [
      { targetId: 'p2p:test', kind: 'user', route: {} },
      { targetId: 'p2p:other', kind: 'user', route: {} },
    ],
  })

  const route = routes.get('/api/dsh-im-push/test')
  assert.ok(route, 'test route is registered')
  assert.equal(route.auth({ headers: { 'x-push-secret': SECRET } }), 'anonymous')
  assert.equal(route.auth({ headers: {} }), 'required')
  assert.equal(route.auth({ headers: { 'x-push-secret': 'wrong' } }), 'required')

  const res = response()
  await route.handler(request('POST', JSON.stringify({ alias: 'wechat-pf' })), res)
  assert.equal(res.status, 200)
  assert.equal(res.body.sent, true)
  assert.equal(res.body.alias, 'wechat-pf')
  assert.equal(sent.at(-1).targetId, 'p2p:test')
  assert.equal(sent.at(-1).text, 'DSH push-bridge 测试消息 ✅')

  const missing = response()
  await route.handler(request('POST', JSON.stringify({})), missing)
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'missing-alias')

  const unknown = response()
  await route.handler(request('POST', JSON.stringify({ alias: 'nope' })), unknown)
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'alias-not-found')

  const wrongMethod = response()
  await route.handler(request('GET'), wrongMethod)
  assert.equal(wrongMethod.status, 405)
}

// 16. Plugins UI groups all connected channels by category and keeps aliases editable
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
    fetch: (...args) => globalThis.fetch(...args),
    setTimeout: () => 0,
    URL,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(loaded.id, '@fei-ai-hub/dsh-im-push-bridge')

  const stateSlots = []
  const effectSlots = new Map()
  let cursor = 0
  let effectCursor = 0
  let pendingEffects = []
  let dirty = false
  const ReactHarness = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      const index = cursor++
      if (index >= stateSlots.length) {
        stateSlots[index] = typeof initial === 'function' ? initial() : initial
      }
      const set = value => {
        const previous = stateSlots[index]
        const next = typeof value === 'function' ? value(previous) : value
        if (!Object.is(previous, next)) {
          stateSlots[index] = next
          dirty = true
        }
      }
      return [stateSlots[index], set]
    },
    useEffect(fn, deps) {
      const index = effectCursor++
      const previous = effectSlots.get(index)
      const changed = !previous
        || !deps
        || deps.length !== previous.deps.length
        || deps.some((dep, i) => !Object.is(dep, previous.deps[i]))
      if (changed) {
        effectSlots.set(index, { deps })
        pendingEffects.push(fn)
      }
    },
    useCallback(fn) {
      return fn
    },
    useMemo(factory) {
      return factory()
    },
  }
  const plugin = loaded.factory(id => {
    assert.equal(id, 'react')
    return ReactHarness
  })
  assert.deepEqual([...plugin.inject], ['slots', 'locale'])

  const dictionaries = []
  let boundEn
  let slotRegistration
  const context = {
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
  plugin.apply(context)
  const en = dictionaries.find(item => item.lang === 'en').dict
  const zh = dictionaries.find(item => item.lang === 'zh').dict
  boundEn = en
  for (const key of [
    'summary', 'hint', 'secret', 'aliases', 'aliasesHint', 'aliasName', 'aliasBot',
    'aliasTarget', 'aliasTargetName', 'refresh', 'saveAliases', 'testSend', 'noTargets',
    'noBotTargets', 'loadFailed', 'channelWeixin', 'channelFeishu', 'channelTelegram',
    'channelDiscord', 'channelMatrix', 'channelOther', 'botCount', 'targetCount',
  ]) {
    assert.equal(typeof en[key], 'string', `en.${key}`)
    assert.equal(typeof zh[key], 'string', `zh.${key}`)
  }
  assert.equal(slotRegistration.spec.name, 'plugins.row.config')
  assert.equal(slotRegistration.spec.key, '@fei-ai-hub/dsh-im-push-bridge#im-push-bridge')
  assert.equal(typeof slotRegistration.render, 'function')

  const t = key => boundEn?.[key] ?? key
  let currentProps
  function renderTree() {
    cursor = 0
    effectCursor = 0
    pendingEffects = []
    let node = slotRegistration.render(currentProps)
    while (node && typeof node.type === 'function') node = node.type(node.props)
    const effects = pendingEffects
    pendingEffects = []
    for (const effect of effects) effect()
    return node
  }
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
  async function settle(predicate) {
    let tree = renderTree()
    for (let i = 0; i < 40; i++) {
      if (dirty) {
        dirty = false
        tree = renderTree()
      }
      if (predicate(tree)) return tree
      await new Promise(resolve => setImmediate(resolve))
    }
    return tree
  }

  const mutateCalls = []
  const fetchCalls = []
  const chatPayload = {
    bots: [
      { botId: 'tg_ops', channel: 'telegram' },
      { botId: 'wx_main', channel: 'weixin' },
      { botId: 'dc_quiet', channel: 'discord' },
      { botId: 'fs_alert', channel: 'feishu' },
      { botId: 'mx_broken', channel: 'matrix' },
      { botId: 'line_custom', channel: 'line' },
    ],
    aliases: [],
    targets: [
      { botId: 'tg_ops', channel: 'telegram', targetId: 'tg_ops', name: 'Telegram Ops', kind: 'chat', route: {} },
      { botId: 'wx_main', channel: 'weixin', targetId: 'wx_pf', name: 'WeChat PF', kind: 'user', route: {} },
      { botId: 'fs_alert', channel: 'feishu', targetId: 'fs_grp', name: 'Feishu Group', kind: 'group', route: {} },
    ],
    failures: [
      { botId: 'mx_broken', channel: 'matrix', code: 'provider-unavailable', message: 'matrix offline' },
    ],
  }
  currentProps = {
    view: 'page',
    form: {
      state: {
        status: 'ready',
        revision: 7,
        writable: true,
        value: {
          secret: '',
          aliases: [{ name: 'wechat-pf', bot: 'wx_main', target: 'wx_pf' }],
        },
      },
      async mutate(ops, revision) {
        mutateCalls.push({ ops, revision })
        return true
      },
    },
    t,
  }

  await withGlobalFetch(async (url, init = {}) => {
    fetchCalls.push({ url, init })
    if (url === '/api/dsh-im-push/chats') return jsonResponse(200, chatPayload)
    if (url === '/api/dsh-im-push/test') {
      return jsonResponse(200, {
        status: 'confirmed',
        sent: true,
        botId: 'wx_main',
        targetId: 'wx_pf',
        alias: 'wechat-pf',
      })
    }
    throw new Error(`unexpected fetch ${url}`)
  }, async () => {
    const tree = await settle(node => {
      const text = JSON.stringify(node)
      return text.includes('mx_broken') && text.includes(t('noBotTargets'))
    })
    const text = JSON.stringify(tree)
    assert.equal(fetchCalls[0].url, '/api/dsh-im-push/chats')
    assert.equal(fetchCalls[0].init.credentials, 'same-origin')

    const sections = collect(tree).filter(node => node.type === 'section')
    // Known channels use the canonical category order; unknown channels go last.
    assert.deepEqual(sections.map(section => section.props['data-channel']), [
      'weixin', 'feishu', 'telegram', 'discord', 'matrix', 'line',
    ])
    const sectionLabels = sections.map(section =>
      collect(section).find(node => node.type === 'strong').children[0])
    assert.deepEqual(sectionLabels, ['WeChat', 'Feishu', 'Telegram', 'Discord', 'Matrix', 'line'])
    for (const botId of ['wx_main', 'fs_alert', 'tg_ops', 'dc_quiet', 'mx_broken', 'line_custom']) {
      assert.ok(text.includes(botId), botId)
    }
    assert.ok(text.includes(t('noBotTargets')))
    assert.ok(text.includes('matrix offline'))

    // All targets receive editable alias inputs; saved aliases are restored.
    let nodes = collect(tree)
    const aliasInputs = nodes.filter(node => node.type === 'input' && node.props['data-alias-for'])
    assert.equal(aliasInputs.length, 3)
    assert.equal(aliasInputs.find(input => input.props['data-alias-for'] === 'wx_pf').props.value, 'wechat-pf')
    assert.equal(aliasInputs.find(input => input.props['data-alias-for'] === 'fs_grp').props.value, 'target-fs_grp')
    assert.equal(aliasInputs.find(input => input.props['data-alias-for'] === 'tg_ops').props.value, 'target-tg_ops')

    // Editing and saving writes all aliases across channels.
    aliasInputs.find(input => input.props['data-alias-for'] === 'fs_grp')
      .props.onChange({ target: { value: 'feishu-ops' } })
    nodes = collect(renderTree())
    nodes.find(node => node.type === 'button' && node.props.children === en.saveAliases).props.onClick()
    await settle(() => mutateCalls.length > 0)
    assert.equal(mutateCalls.length, 1)
    assert.equal(mutateCalls[0].revision, 7)
    assert.equal(mutateCalls[0].ops.length, 1)
    assert.equal(mutateCalls[0].ops[0].op, 'set')
    assert.equal(mutateCalls[0].ops[0].path.join('/'), 'aliases')
    const saved = mutateCalls[0].ops[0].value
    assert.equal(saved.length, 3)
    assert.ok(saved.some(item => item.name === 'wechat-pf' && item.bot === 'wx_main' && item.target === 'wx_pf'))
    assert.ok(saved.some(item => item.name === 'feishu-ops' && item.bot === 'fs_alert' && item.target === 'fs_grp'))
    assert.ok(saved.some(item => item.name === 'target-tg_ops' && item.bot === 'tg_ops' && item.target === 'tg_ops'))

    // Per-row test button keeps using the saved alias flow.
    nodes = collect(renderTree())
    const wxRow = nodes.find(node => node.type === 'div' && node.props['data-target-id'] === 'wx_pf')
    assert.ok(wxRow)
    const testButton = collect(wxRow).find(node => node.type === 'button')
    testButton.props.onClick()
    await settle(() => fetchCalls.some(call => call.url === '/api/dsh-im-push/test'))
    const testCall = fetchCalls.find(call => call.url === '/api/dsh-im-push/test')
    assert.equal(testCall.init.method, 'POST')
    assert.equal(testCall.init.credentials, 'same-origin')
    assert.deepEqual(JSON.parse(testCall.init.body), { alias: 'wechat-pf' })
  })
}

console.log('smoke: all assertions passed')
