window.__ModuleLoader__.load({
  id: '@fei-ai-hub/dsh-im-push-bridge',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'imPushBridge'
    const SLOT = 'plugins.row.config'
    const ROW_KEY = '@fei-ai-hub/dsh-im-push-bridge#im-push-bridge'

    const CHANNEL_ORDER = Object.freeze([
      'weixin',
      'feishu',
      'dingtalk',
      'wecom',
      'wecom-app',
      'qq',
      'slack',
      'telegram',
      'discord',
      'whatsapp',
      'imessage',
      'email',
      'matrix',
      'office',
    ])

    const CHANNEL_KEYS = Object.freeze({
      weixin: 'channelWeixin',
      feishu: 'channelFeishu',
      dingtalk: 'channelDingtalk',
      wecom: 'channelWecom',
      'wecom-app': 'channelWecomApp',
      qq: 'channelQq',
      slack: 'channelSlack',
      telegram: 'channelTelegram',
      discord: 'channelDiscord',
      whatsapp: 'channelWhatsapp',
      imessage: 'channelImessage',
      email: 'channelEmail',
      matrix: 'channelMatrix',
      office: 'channelOffice',
    })

    const en = {
      summary: 'IM push bridge configuration',
      hint: 'The HTTP endpoints answer 503 until a shared secret of at least 16 characters is set.',
      secret: 'Shared secret',
      secretPlaceholder: 'At least 16 characters',
      secretHint: 'Write-only: the page never receives the stored secret. Leave blank and save to keep it.',
      secretClear: 'Clear secret',
      save: 'Save secret',
      saving: 'Saving…',
      saved: 'Saved',
      refused: 'The Host refused the change',
      failed: 'Save failed',
      loading: 'Loading configuration…',
      unavailable: 'This configuration is not available in this Web page.',
      readOnly: 'The configuration document is read-only.',
      aliases: 'Aliases',
      aliasesHint: 'All connected IM bots and targets are grouped by channel. Edit the alias name, then save. Send with {"alias":"name","text":"..."}. Each test button sends a default test message.',
      aliasName: 'Alias (editable)',
      aliasBot: 'botId',
      aliasTarget: 'targetId',
      aliasTargetName: 'Target',
      refresh: 'Refresh targets',
      refreshing: 'Refreshing…',
      saveAliases: 'Save aliases',
      testSend: 'Test send',
      testSending: 'Sending…',
      testOk: 'Sent',
      testFail: 'Failed',
      noTargets: 'No connected IM bots or targets found. Make sure DSH-IM has a connected bot and an active conversation, then refresh.',
      noBotTargets: 'No delivery targets for this bot yet. Save a target in the DSH-IM bot settings first.',
      loadFailed: 'Failed to load targets',
      channelWeixin: 'WeChat',
      channelFeishu: 'Feishu',
      channelDingtalk: 'DingTalk',
      channelWecom: 'WeCom',
      channelWecomApp: 'WeCom App',
      channelQq: 'QQ',
      channelSlack: 'Slack',
      channelTelegram: 'Telegram',
      channelDiscord: 'Discord',
      channelWhatsapp: 'WhatsApp',
      channelImessage: 'iMessage',
      channelEmail: 'Email',
      channelMatrix: 'Matrix',
      channelOffice: 'AI Office',
      channelOther: 'Other channels',
      botCount: '{count} bots',
      targetCount: '{count} targets',
    }

    const zh = {
      summary: 'IM 推送桥配置',
      hint: '设置至少 16 个字符的共享密钥后，HTTP 接口才可用；否则返回 503。',
      secret: '共享密钥',
      secretPlaceholder: '至少 16 个字符',
      secretHint: '只写字段：页面不会收到已保存的密钥。留空保存表示保持原值。',
      secretClear: '清除密钥',
      save: '保存密钥',
      saving: '保存中…',
      saved: '已保存',
      refused: 'Host 拒绝了这次修改',
      failed: '保存失败',
      loading: '正在读取配置…',
      unavailable: '此配置在当前 Web 页面不可用。',
      readOnly: '配置文件只读。',
      aliases: '别名',
      aliasesHint: '这里会按渠道分类显示所有已接入的 IM 机器人和目标；你只需要修改别名名称，然后保存。发送时用 {"alias":"名字","text":"..."}。每行的测试按钮可发送一条默认测试消息。',
      aliasName: '别名（可修改）',
      aliasBot: 'botId',
      aliasTarget: 'targetId',
      aliasTargetName: '目标',
      refresh: '刷新目标',
      refreshing: '刷新中…',
      saveAliases: '保存别名',
      testSend: '测试发送',
      testSending: '发送中…',
      testOk: '已发送',
      testFail: '发送失败',
      noTargets: '没有找到已接入的 IM 机器人或目标。请确认 DSH-IM 已有可用机器人及会话，然后刷新。',
      noBotTargets: '该机器人暂无投递目标；请先在 DSH-IM 的机器人设置中保存投递目标。',
      loadFailed: '加载目标失败',
      channelWeixin: '微信',
      channelFeishu: '飞书',
      channelDingtalk: '钉钉',
      channelWecom: '企业微信',
      channelWecomApp: '企业微信应用',
      channelQq: 'QQ',
      channelSlack: 'Slack',
      channelTelegram: 'Telegram',
      channelDiscord: 'Discord',
      channelWhatsapp: 'WhatsApp',
      channelImessage: 'iMessage',
      channelEmail: '邮箱',
      channelMatrix: 'Matrix',
      channelOffice: 'AI Office',
      channelOther: '其他渠道',
      botCount: '{count} 个机器人',
      targetCount: '{count} 个目标',
    }

    const inputStyle = {
      width: '100%',
      boxSizing: 'border-box',
      font: 'inherit',
      fontSize: 13,
      color: 'inherit',
      background: 'var(--dsw-alias-bg-layer-2, transparent)',
      border: '1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.4))',
      borderRadius: 8,
      padding: '6px 8px',
      minWidth: 0,
    }
    const readonlyStyle = {
      ...inputStyle,
      opacity: 0.78,
      background: 'var(--dsw-alias-bg-layer-1, transparent)',
      cursor: 'default',
    }
    const channelCardStyle = {
      display: 'grid',
      gap: 10,
      padding: 12,
      border: '1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25))',
      borderRadius: 10,
    }
    const botBlockStyle = { display: 'grid', gap: 6 }
    const rowGridStyle = {
      display: 'grid',
      gridTemplateColumns: 'minmax(120px,0.9fr) minmax(140px,1.1fr) minmax(160px,1.2fr) auto',
      gap: 8,
      alignItems: 'center',
    }

    function button(props) {
      const { style, ...rest } = props
      return h('button', {
        type: 'button',
        ...rest,
        style: {
          font: 'inherit',
          fontSize: 13,
          color: 'inherit',
          background: 'var(--dsw-alias-bg-layer-2, transparent)',
          border: '1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.4))',
          borderRadius: 8,
          padding: '6px 12px',
          cursor: rest.disabled ? 'default' : 'pointer',
          opacity: rest.disabled ? 0.6 : 1,
          ...style,
        },
      })
    }

    function normalizeAliases(value) {
      if (!Array.isArray(value)) return []
      return value.map(item => ({
        name: typeof item?.name === 'string' ? item.name : '',
        bot: typeof item?.bot === 'string' ? item.bot : '',
        target: typeof item?.target === 'string' ? item.target : '',
      })).filter(item => item.name || item.bot || item.target)
    }

    function normalizeBots(value) {
      if (!Array.isArray(value)) return []
      const out = []
      const seen = new Set()
      for (const item of value) {
        const botId = typeof item?.botId === 'string' ? item.botId : ''
        if (!botId) continue
        const channel = typeof item?.channel === 'string' ? item.channel : ''
        const key = `${channel}\u0000${botId}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ botId, channel })
      }
      return out
    }

    function normalizeFailures(value) {
      if (!Array.isArray(value)) return []
      return value.map(item => ({
        botId: typeof item?.botId === 'string' ? item.botId : '',
        channel: typeof item?.channel === 'string' ? item.channel : '',
        code: typeof item?.code === 'string' ? item.code : '',
        message: typeof item?.message === 'string' ? item.message : '',
      })).filter(item => item.botId || item.message)
    }

    function defaultAlias(target, index) {
      const tid = typeof target?.targetId === 'string' ? target.targetId : ''
      const suffix = tid.replace(/^tgt_/, '').slice(-6) || String(index + 1)
      return `target-${suffix}`
    }

    function mergeRows(bots, targets, saved) {
      const used = new Set()
      const botChannels = new Map(bots.map(bot => [bot.botId, bot.channel]))
      return (Array.isArray(targets) ? targets : []).map((target, index) => {
        const bot = typeof target?.botId === 'string' ? target.botId : ''
        const tid = typeof target?.targetId === 'string' ? target.targetId : ''
        const found = saved.find(a => a.bot === bot && a.target === tid)
        let name = found?.name || defaultAlias(target, index)
        while (used.has(name)) name = `${name}-${index + 1}`
        used.add(name)
        const channel = typeof target?.channel === 'string' && target.channel !== ''
          ? target.channel
          : (botChannels.get(bot) || '')
        return {
          name,
          bot,
          target: tid,
          targetName: typeof target?.name === 'string' ? target.name : '',
          kind: typeof target?.kind === 'string' ? target.kind : '',
          channel,
        }
      })
    }

    function channelLabel(channel, t) {
      const key = CHANNEL_KEYS[channel]
      if (key) {
        const label = t(key)
        if (typeof label === 'string' && label !== '' && label !== key) return label
      }
      return channel || t('channelOther')
    }

    function formatCount(template, count, t) {
      const text = t(template)
      return typeof text === 'string' ? text.replace('{count}', String(count)) : String(count)
    }

    function channelRank(channel) {
      if (channel === '') return CHANNEL_ORDER.length + 1
      const index = CHANNEL_ORDER.indexOf(channel)
      return index === -1 ? CHANNEL_ORDER.length : index
    }

    function buildSections(bots, rows, failures, t) {
      const byChannel = new Map()
      const ensureChannel = channel => {
        if (!byChannel.has(channel)) byChannel.set(channel, { channel, bots: new Map() })
        return byChannel.get(channel)
      }
      const ensureBot = (channel, botId) => {
        const section = ensureChannel(channel)
        if (!section.bots.has(botId)) section.bots.set(botId, { botId, channel, rows: [], failures: [] })
        return section.bots.get(botId)
      }

      for (const bot of bots) ensureBot(bot.channel || '', bot.botId)
      for (const row of rows) {
        const bot = ensureBot(row.channel || '', row.bot)
        bot.rows.push(row)
      }
      for (const failure of failures) {
        const botId = failure.botId
        if (!botId) continue
        let bot
        if (failure.channel) {
          bot = ensureBot(failure.channel, botId)
        } else {
          bot = [...byChannel.values()]
            .map(section => section.bots.get(botId))
            .find(Boolean)
            || ensureBot('', botId)
        }
        bot.failures.push(failure)
      }

      const compareText = (a, b) => String(a).localeCompare(String(b))
      const sections = [...byChannel.values()].map(section => ({
        channel: section.channel,
        bots: [...section.bots.values()].map(bot => ({
          ...bot,
          rows: [...bot.rows].sort((a, b) =>
            compareText(a.targetName || a.target, b.targetName || b.target)
            || compareText(a.target, b.target)),
        })).sort((a, b) => compareText(a.botId, b.botId)),
      }))
      sections.sort((a, b) =>
        channelRank(a.channel) - channelRank(b.channel)
        || String(a.channel).localeCompare(String(b.channel)))
      return sections.map(section => ({
        ...section,
        label: channelLabel(section.channel, t),
        targetCount: section.bots.reduce((sum, bot) => sum + bot.rows.length, 0),
      }))
    }

    async function loadCatalog() {
      const res = await fetch('/api/dsh-im-push/chats', { credentials: 'same-origin' })
      const text = await res.text()
      let body
      try { body = text ? JSON.parse(text) : {} } catch { body = { raw: text } }
      if (!res.ok) {
        const msg = body?.error?.message || body?.error?.code || `HTTP ${res.status}`
        throw new Error(msg)
      }
      return {
        bots: normalizeBots(body.bots),
        targets: Array.isArray(body.targets) ? body.targets : [],
        failures: normalizeFailures(body.failures),
      }
    }

    function ImPushBridgeConfig(props) {
      const { view, form, t } = props
      const state = form === undefined ? undefined : form.state
      const [secret, setSecret] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [rows, setRows] = React.useState([])
      const [catalog, setCatalog] = React.useState({ bots: [], failures: [] })
      const [targetsLoaded, setTargetsLoaded] = React.useState(false)
      const [aliasNotice, setAliasNotice] = React.useState(null)
      const [aliasBusy, setAliasBusy] = React.useState(false)
      const [refreshing, setRefreshing] = React.useState(false)
      const [testState, setTestState] = React.useState({})

      const revision = state?.revision
      const savedAliases = React.useMemo(() => normalizeAliases(state?.value?.aliases), [revision])

      const refresh = React.useCallback(async (aliases) => {
        setRefreshing(true)
        setAliasNotice(null)
        try {
          const loaded = await loadCatalog()
          setCatalog({ bots: loaded.bots, failures: loaded.failures })
          setRows(mergeRows(loaded.bots, loaded.targets, aliases))
          setTargetsLoaded(true)
        } catch (error) {
          setAliasNotice(`${t('loadFailed')}: ${String(error?.message ?? error)}`)
          setCatalog({ bots: [], failures: [] })
          // Fall back to saved aliases so they remain editable.
          setRows(prev => prev.length ? prev : normalizeAliases(aliases).map((a, index) => ({
            name: a.name || `alias-${index + 1}`,
            bot: a.bot,
            target: a.target,
            targetName: '',
            kind: '',
            channel: '',
          })))
          setTargetsLoaded(true)
        } finally {
          setRefreshing(false)
        }
      }, [t])

      React.useEffect(() => {
        refresh(savedAliases)
      }, [revision])

      if (view === 'summary') return h('span', null, t('summary'))
      if (form === undefined) return h('p', { style: { margin: 0, opacity: 0.75 } }, t('unavailable'))
      if (state.status === 'loading') return h('p', { style: { margin: 0, opacity: 0.75 } }, t('loading'))
      if (state.status === 'unavailable') return h('p', { style: { margin: 0, opacity: 0.75 } }, t('unavailable'))

      const invalid = secret.length < 16
      const disabled = busy || state.writable === false
      const aliasDisabled = aliasBusy || refreshing || state.writable === false
      const sections = buildSections(catalog.bots, rows, catalog.failures, t)

      const run = async (ops, onOk) => {
        setBusy(true)
        setNotice(null)
        try {
          const ok = await form.mutate(ops, state.revision)
          setNotice(ok ? t('saved') : t('refused'))
          if (ok && onOk) onOk()
        } catch (error) {
          setNotice(`${t('failed')}: ${String(error?.message ?? error)}`)
        } finally {
          setBusy(false)
        }
      }

      const updateRowName = (channel, botId, targetId, name) => {
        setRows(list => list.map(row => (
          row.channel === channel && row.bot === botId && row.target === targetId
            ? { ...row, name }
            : row
        )))
      }

      const saveAliases = async () => {
        setAliasBusy(true)
        setAliasNotice(null)
        try {
          const value = rows
            .map(r => ({ name: r.name.trim(), bot: r.bot, target: r.target }))
            .filter(r => r.name && r.bot && r.target)
          const ok = await form.mutate([{ op: 'set', path: ['aliases'], value }], state.revision)
          setAliasNotice(ok ? t('saved') : t('refused'))
        } catch (error) {
          setAliasNotice(`${t('failed')}: ${String(error?.message ?? error)}`)
        } finally {
          setAliasBusy(false)
        }
      }

      const testSend = async (aliasName) => {
        setTestState(s => ({ ...s, [aliasName]: 'sending' }))
        try {
          const res = await fetch('/api/dsh-im-push/test', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ alias: aliasName }),
          })
          const body = await res.json().catch(() => ({}))
          if (res.ok && body?.sent) {
            setTestState(s => ({ ...s, [aliasName]: 'ok' }))
          } else {
            setTestState(s => ({ ...s, [aliasName]: 'fail' }))
          }
        } catch {
          setTestState(s => ({ ...s, [aliasName]: 'fail' }))
        }
        setTimeout(() => setTestState(s => {
          const next = { ...s }
          delete next[aliasName]
          return next
        }), 3000)
      }

      const renderRow = (item, index) => h('div', {
        key: `${item.channel}/${item.bot}/${item.target}`,
        'data-target-id': item.target,
        style: rowGridStyle,
      },
        h('input', {
          value: item.name,
          'data-alias-for': item.target,
          'aria-label': t('aliasName'),
          disabled: aliasDisabled,
          placeholder: `alias-${index + 1}`,
          onChange: e => updateRowName(item.channel, item.bot, item.target, e.target.value),
          style: inputStyle,
        }),
        h('input', { value: item.target, readOnly: true, disabled: aliasDisabled, style: readonlyStyle }),
        h('input', {
          value: item.targetName || item.kind || item.channel || '',
          title: item.kind || undefined,
          readOnly: true,
          disabled: aliasDisabled,
          style: readonlyStyle,
        }),
        button({
          disabled: aliasDisabled,
          onClick: () => testSend(item.name.trim()),
          children: testState[item.name.trim()] === 'sending'
            ? t('testSending')
            : testState[item.name.trim()] === 'ok'
              ? t('testOk')
              : testState[item.name.trim()] === 'fail'
                ? t('testFail')
                : t('testSend'),
        }),
      )

      const renderBot = (bot) => h('div', {
        key: `${bot.channel}/${bot.botId}`,
        'data-bot-id': bot.botId,
        style: botBlockStyle,
      },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', fontSize: 12 } },
          h('span', { style: { fontWeight: 600, fontSize: 13 } }, bot.botId),
          h('span', { style: { opacity: 0.62 } }, formatCount('targetCount', bot.rows.length, t)),
        ),
        ...bot.failures.map((failure, failureIndex) => h('div', {
          key: `${failure.code || 'failure'}-${failureIndex}`,
          role: 'alert',
          style: { fontSize: 12, color: 'var(--dsw-alias-label-danger, #d9534f)', overflowWrap: 'anywhere' },
        }, `${t('loadFailed')}: ${failure.botId}${failure.code ? ` (${failure.code})` : ''}${failure.message ? `: ${failure.message}` : ''}`)),
        bot.rows.length === 0
          ? h('div', { style: { fontSize: 12, opacity: 0.62, lineHeight: 1.5 } }, t('noBotTargets'))
          : h('div', { style: { display: 'grid', gap: 6 } },
              h('div', { style: { ...rowGridStyle, fontSize: 12, opacity: 0.7, padding: '0 2px' } },
                h('span', null, t('aliasName')),
                h('span', null, t('aliasTarget')),
                h('span', null, t('aliasTargetName')),
                h('span', null, ''),
              ),
              ...bot.rows.map((item, index) => renderRow(item, index)),
            ),
      )

      const renderSection = section => h('section', {
        key: section.channel || '__other__',
        'data-channel': section.channel,
        style: channelCardStyle,
      },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
          h('strong', { style: { fontSize: 13 } }, section.label),
          section.channel && section.channel !== section.label
            ? h('code', { style: { fontSize: 11, opacity: 0.6 } }, section.channel)
            : null,
          h('span', { style: { fontSize: 12, opacity: 0.65 } },
            `${formatCount('botCount', section.bots.length, t)} · ${formatCount('targetCount', section.targetCount, t)}`),
        ),
        ...section.bots.map(renderBot),
      )

      return h('div', { style: { display: 'grid', gap: 18, maxWidth: 920 } },
        h('p', { style: { margin: 0, fontSize: 13, opacity: 0.75 } }, t('hint')),

        h('div', { style: { display: 'grid', gap: 10 } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, t('secret')),
          h('div', { style: { display: 'grid', gap: 4, maxWidth: 560 } },
            h('input', {
              type: 'password',
              autoComplete: 'new-password',
              value: secret,
              placeholder: t('secretPlaceholder'),
              disabled,
              onChange: event => setSecret(event.target.value),
              style: inputStyle,
            }),
            h('span', { style: { fontSize: 12, opacity: 0.65 } }, t('secretHint')),
          ),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            button({
              onClick: () => run([{ op: 'set', path: ['secret'], value: secret }], () => setSecret('')),
              disabled: disabled || invalid,
              children: busy ? t('saving') : t('save'),
            }),
            button({
              onClick: () => run([{ op: 'unset', path: ['secret'] }], () => setSecret('')),
              disabled,
              children: t('secretClear'),
            }),
            notice === null ? null : h('span', { role: 'status', style: { fontSize: 12, opacity: 0.8 } }, notice),
          ),
        ),

        h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l2, rgba(128,128,128,0.25))' } }),

        h('div', { style: { display: 'grid', gap: 10 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 14, fontWeight: 600 } }, t('aliases')),
            button({ disabled: refreshing || state.writable === false, onClick: () => refresh(savedAliases), children: refreshing ? t('refreshing') : t('refresh') }),
          ),
          h('p', { style: { margin: 0, fontSize: 12, opacity: 0.72, lineHeight: 1.5 } }, t('aliasesHint')),
          !targetsLoaded && sections.length === 0
            ? h('div', { style: { fontSize: 13, opacity: 0.65 } }, t('loading'))
            : sections.length === 0
              ? h('div', { style: { fontSize: 13, opacity: 0.65 } }, t('noTargets'))
              : h('div', { style: { display: 'grid', gap: 12 } },
                  ...sections.map(renderSection),
                ),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            button({ disabled: aliasDisabled || rows.length === 0, onClick: saveAliases, children: aliasBusy ? t('saving') : t('saveAliases') }),
            aliasNotice === null ? null : h('span', { role: 'status', style: { fontSize: 12, opacity: 0.8 } }, aliasNotice),
          ),
        ),

        state.writable === false ? h('p', { style: { margin: 0, fontSize: 12, opacity: 0.75 } }, t('readOnly')) : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'im-push-bridge: zh dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'en', en), 'im-push-bridge: en dictionary')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          key: ROW_KEY,
        }, props => h(ImPushBridgeConfig, { ...props, t })))
      },
    }
  },
})
