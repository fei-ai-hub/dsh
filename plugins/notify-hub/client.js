window.__ModuleLoader__.load({
  id: '@fei-ai-hub/dsh-notify-hub',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'notifyHub'
    const SLOT = 'plugins.row.config'
    const ROW_KEY = '@fei-ai-hub/dsh-notify-hub#notify-hub'

    const en = {
      summary: 'notify-hub configuration',
      hint: 'Configure the notify-hub server and send key used by the notify_hub_send and notify_hub_channels tools. Changes apply immediately after saving.',
      server: 'Server',
      baseUrl: 'Base URL',
      baseUrlPlaceholder: 'https://notify.example.com',
      baseUrlHint: 'Server origin or URL ending in /api/v1. HTTPS is required except for loopback development hosts.',
      urlInvalid: 'Enter a valid absolute URL without credentials, query string, or fragment.',
      urlHttpsOnly: 'Use https:// (http:// is allowed only for localhost or loopback addresses).',
      urlEndpoint: 'Enter the server address without /notifications or /send/channels.',
      sendKey: 'Send key',
      sendKeyPlaceholder: 'Paste the send key',
      sendKeyHint: 'Write-only: the page never receives the stored key. Leave blank and save to keep it. Use “Clear send key” to remove it.',
      sendKeyInvalid: 'The send key must be at most 4096 characters and must not contain control characters.',
      clearKey: 'Clear send key',
      keyCleared: 'Send key cleared',
      limits: 'Request behavior',
      timeoutSeconds: 'Timeout (seconds)',
      timeoutHint: '5-300 seconds per attempt; 25 or more is recommended because notify-hub waits for channel delivery.',
      maxRetries: 'Max retries',
      maxRetriesHint: '0-5 retries after the first attempt for HTTP 408, 429, 5xx, timeout, and network errors.',
      save: 'Save settings',
      saving: 'Saving…',
      saved: 'Saved',
      refused: 'The Host refused the change',
      failed: 'Save failed',
      loading: 'Loading configuration…',
      unavailable: 'This configuration is not available in this Web page.',
      readOnly: 'The configuration document is read-only.',
      check: 'Check connection',
      checking: 'Checking…',
      checkOk: 'Connected. Available channels:',
      checkFailed: 'Connection check failed',
      checkHint: 'Uses the saved settings. Save first if you changed the server or send key.',
      noChannels: 'The send key has no enabled channels.',
      timeoutInvalid: 'Enter a whole number from 5 to 300.',
      retriesInvalid: 'Enter a whole number from 0 to 5.',
      validationFailed: 'Fix the highlighted fields before saving.',
    }

    const zh = {
      summary: 'notify-hub 配置',
      hint: '配置 notify_hub_send 和 notify_hub_channels 工具使用的 notify-hub 服务地址与发送密钥，保存后立即生效。',
      server: '服务地址',
      baseUrl: '基础地址',
      baseUrlPlaceholder: 'https://notify.example.com',
      baseUrlHint: '填写服务根地址或以 /api/v1 结尾的地址；除本机回环地址外必须使用 HTTPS。',
      urlInvalid: '请输入合法的绝对 URL，不要包含账号密码、查询参数或片段。',
      urlHttpsOnly: '请使用 https://（仅 localhost 或回环地址允许 http://）。',
      urlEndpoint: '请填写服务地址，不要包含 /notifications 或 /send/channels。',
      sendKey: '发送密钥',
      sendKeyPlaceholder: '粘贴发送密钥',
      sendKeyHint: '只写字段：页面不会收到已保存的密钥。留空保存表示保持原值；点“清除发送密钥”才会删除。',
      sendKeyInvalid: '发送密钥最长 4096 个字符，且不能包含控制字符。',
      clearKey: '清除发送密钥',
      keyCleared: '发送密钥已清除',
      limits: '请求行为',
      timeoutSeconds: '超时（秒）',
      timeoutHint: '每次请求 5-300 秒；notify-hub 会等待渠道投递完成，建议不少于 25 秒。',
      maxRetries: '最大重试次数',
      maxRetriesHint: '首次请求之后对 HTTP 408、429、5xx、超时和网络错误最多重试 0-5 次。',
      save: '保存设置',
      saving: '保存中…',
      saved: '已保存',
      refused: 'Host 拒绝了这次修改',
      failed: '保存失败',
      loading: '正在读取配置…',
      unavailable: '此配置在当前 Web 页面不可用。',
      readOnly: '配置文件只读。',
      check: '检查连接',
      checking: '检查中…',
      checkOk: '连接成功，可用渠道：',
      checkFailed: '连接检查失败',
      checkHint: '使用已保存的配置检查；如果修改了服务地址或发送密钥，请先保存。',
      noChannels: '该发送密钥没有可用的已启用渠道。',
      timeoutInvalid: '请输入 5 到 300 之间的整数。',
      retriesInvalid: '请输入 0 到 5 之间的整数。',
      validationFailed: '请先修正标注的字段再保存。',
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
    const labelStyle = { fontSize: 13, fontWeight: 600 }
    const hintStyle = { fontSize: 12, opacity: 0.65, lineHeight: 1.5 }
    const errorStyle = { fontSize: 12, color: 'var(--dsw-alias-color-danger, #d64545)' }
    const sectionStyle = { display: 'grid', gap: 10 }
    const sectionTitleStyle = { fontSize: 14, fontWeight: 600 }

    function isLoopbackHostname(hostname) {
      let host = String(hostname).toLowerCase()
      if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
      if (host === 'localhost' || host === '::1' || host === '::ffff:7f00:1') return true
      if (/^127(?:\.\d{1,3}){3}$/.test(host)) return true
      return /^::ffff:127(?:\.\d{1,3}){3}$/.test(host)
    }

    function baseUrlProblem(value, t) {
      if (value === '') return null
      let url
      try {
        url = new URL(value)
      } catch {
        return t('urlInvalid')
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return t('urlInvalid')
      if (url.protocol === 'http:' && !isLoopbackHostname(url.hostname)) return t('urlHttpsOnly')
      if (url.username !== '' || url.password !== '') return t('urlInvalid')
      if (url.search !== '' || url.hash !== '') return t('urlInvalid')
      const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
      if (path.endsWith('/notifications') || path.endsWith('/send/channels')) return t('urlEndpoint')
      return null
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

    function NotifyHubConfig(props) {
      const { view, form, t } = props
      const state = form === undefined ? undefined : form.state
      const revision = state?.revision
      const value = state?.value

      const [baseUrl, setBaseUrl] = React.useState('')
      const [sendKey, setSendKey] = React.useState('')
      const [timeoutSeconds, setTimeoutSeconds] = React.useState('25')
      const [maxRetries, setMaxRetries] = React.useState('2')
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [checking, setChecking] = React.useState(false)
      const [checkNotice, setCheckNotice] = React.useState(null)
      const [channels, setChannels] = React.useState(null)

      React.useEffect(() => {
        if (state?.status !== 'ready' || value === null || typeof value !== 'object') return
        if (typeof value.baseUrl === 'string') setBaseUrl(value.baseUrl)
        if (typeof value.timeoutSeconds === 'number') setTimeoutSeconds(String(value.timeoutSeconds))
        if (typeof value.maxRetries === 'number') setMaxRetries(String(value.maxRetries))
      }, [revision])

      if (view === 'summary') return h('span', null, t('summary'))
      if (form === undefined) return h('p', { style: { margin: 0, opacity: 0.75 } }, t('unavailable'))
      if (state.status === 'loading') return h('p', { style: { margin: 0, opacity: 0.75 } }, t('loading'))
      if (state.status === 'unavailable') return h('p', { style: { margin: 0, opacity: 0.75 } }, t('unavailable'))

      const trimmedUrl = baseUrl.trim()
      const trimmedKey = sendKey.trim()
      const timeoutText = timeoutSeconds.trim()
      const retriesText = maxRetries.trim()
      const timeoutValue = Number(timeoutText)
      const retryValue = Number(retriesText)
      const timeoutValid = /^\d+$/.test(timeoutText) && timeoutValue >= 5 && timeoutValue <= 300
      const retriesValid = /^\d+$/.test(retriesText) && retryValue >= 0 && retryValue <= 5
      const urlError = baseUrlProblem(trimmedUrl, t)
      const keyInvalid = trimmedKey.length > 4096 || /[\u0000-\u001f\u007f]/.test(trimmedKey)
      const invalid = urlError !== null || !timeoutValid || !retriesValid || keyInvalid
      const readOnly = state.writable === false
      const disabled = busy || readOnly

      const run = async (ops, onOk, okText) => {
        setBusy(true)
        setNotice(null)
        try {
          const ok = await form.mutate(ops, state.revision)
          if (ok) {
            if (onOk) onOk()
            setNotice(okText)
          } else {
            setNotice(t('refused'))
          }
        } catch (error) {
          setNotice(`${t('failed')}: ${String(error?.message ?? error)}`)
        } finally {
          setBusy(false)
        }
      }

      const save = () => {
        if (invalid) {
          setNotice(t('validationFailed'))
          return
        }
        const ops = [
          { op: 'set', path: ['baseUrl'], value: trimmedUrl },
          { op: 'set', path: ['timeoutSeconds'], value: timeoutValue },
          { op: 'set', path: ['maxRetries'], value: retryValue },
        ]
        if (trimmedKey !== '') ops.push({ op: 'set', path: ['sendKey'], value: trimmedKey })
        return run(ops, () => setSendKey(''), t('saved'))
      }

      const clearKey = () => run(
        [{ op: 'unset', path: ['sendKey'] }],
        () => setSendKey(''),
        t('keyCleared'),
      )

      const checkConnection = async () => {
        setChecking(true)
        setCheckNotice(null)
        setChannels(null)
        try {
          const response = await fetch('/api/dsh-notify-hub/channels', { credentials: 'same-origin' })
          const body = await response.json().catch(() => ({}))
          if (!response.ok) {
            const message = body?.error?.message || body?.error?.code || `HTTP ${response.status}`
            throw new Error(message)
          }
          setChannels(Array.isArray(body?.items) ? body.items : [])
          setCheckNotice(t('checkOk'))
        } catch (error) {
          setCheckNotice(`${t('checkFailed')}: ${String(error?.message ?? error)}`)
        } finally {
          setChecking(false)
        }
      }

      return h('div', { style: { display: 'grid', gap: 18, maxWidth: 920 } },
        h('p', { style: { margin: 0, fontSize: 13, opacity: 0.75, lineHeight: 1.55 } }, t('hint')),

        h('div', { style: sectionStyle },
          h('div', { style: sectionTitleStyle }, t('server')),
          h('div', { style: { display: 'grid', gap: 4, maxWidth: 640 } },
            h('label', { style: labelStyle, htmlFor: 'dsh-notify-hub-base-url' }, t('baseUrl')),
            h('input', {
              id: 'dsh-notify-hub-base-url',
              type: 'url',
              value: baseUrl,
              placeholder: t('baseUrlPlaceholder'),
              disabled,
              autoComplete: 'off',
              spellCheck: false,
              onChange: event => setBaseUrl(event.target.value),
              style: inputStyle,
            }),
            urlError === null ? null : h('span', { role: 'alert', style: errorStyle }, urlError),
            h('span', { style: hintStyle }, t('baseUrlHint')),
          ),

          h('div', { style: { display: 'grid', gap: 4, maxWidth: 640 } },
            h('label', { style: labelStyle, htmlFor: 'dsh-notify-hub-send-key' }, t('sendKey')),
            h('input', {
              id: 'dsh-notify-hub-send-key',
              type: 'password',
              value: sendKey,
              placeholder: t('sendKeyPlaceholder'),
              disabled,
              autoComplete: 'new-password',
              spellCheck: false,
              onChange: event => setSendKey(event.target.value),
              style: inputStyle,
            }),
            keyInvalid ? h('span', { role: 'alert', style: errorStyle }, t('sendKeyInvalid')) : null,
            h('span', { style: hintStyle }, t('sendKeyHint')),
          ),
        ),

        h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l2, rgba(128,128,128,0.25))' } }),

        h('div', { style: sectionStyle },
          h('div', { style: sectionTitleStyle }, t('limits')),
          h('div', { style: { display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', maxWidth: 640 } },
            h('div', { style: { display: 'grid', gap: 4 } },
              h('label', { style: labelStyle, htmlFor: 'dsh-notify-hub-timeout' }, t('timeoutSeconds')),
              h('input', {
                id: 'dsh-notify-hub-timeout',
                type: 'number',
                min: 5,
                max: 300,
                step: 1,
                value: timeoutSeconds,
                disabled,
                onChange: event => setTimeoutSeconds(event.target.value),
                style: inputStyle,
              }),
              !timeoutValid ? h('span', { role: 'alert', style: errorStyle }, t('timeoutInvalid')) : null,
              h('span', { style: hintStyle }, t('timeoutHint')),
            ),
            h('div', { style: { display: 'grid', gap: 4 } },
              h('label', { style: labelStyle, htmlFor: 'dsh-notify-hub-retries' }, t('maxRetries')),
              h('input', {
                id: 'dsh-notify-hub-retries',
                type: 'number',
                min: 0,
                max: 5,
                step: 1,
                value: maxRetries,
                disabled,
                onChange: event => setMaxRetries(event.target.value),
                style: inputStyle,
              }),
              !retriesValid ? h('span', { role: 'alert', style: errorStyle }, t('retriesInvalid')) : null,
              h('span', { style: hintStyle }, t('maxRetriesHint')),
            ),
          ),
        ),

        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          button({ disabled: disabled || invalid, onClick: save, children: busy ? t('saving') : t('save') }),
          button({ disabled, onClick: clearKey, children: t('clearKey') }),
          button({ disabled: checking || readOnly, onClick: checkConnection, children: checking ? t('checking') : t('check') }),
          notice === null ? null : h('span', { role: 'status', style: { fontSize: 12, opacity: 0.8 } }, notice),
        ),

        h('div', { style: { display: 'grid', gap: 6, maxWidth: 640 } },
          h('span', { style: hintStyle }, t('checkHint')),
          checkNotice === null ? null : h('div', {
            role: checkNotice === t('checkOk') ? 'status' : 'alert',
            style: { fontSize: 13, whiteSpace: 'pre-wrap' },
          },
            checkNotice,
            channels !== null && channels.length === 0 ? `\n${t('noChannels')}` : '',
            ...(channels !== null ? channels.slice(0, 20).map(channel => `\n- ${String(channel?.name ?? '')} (${String(channel?.type ?? '')}, min ${String(channel?.minSeverity ?? '')})`) : []),
          ),
        ),

        readOnly ? h('p', { style: { margin: 0, fontSize: 12, opacity: 0.75 } }, t('readOnly')) : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'notify-hub: zh dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'en', en), 'notify-hub: en dictionary')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          key: ROW_KEY,
        }, props => h(NotifyHubConfig, { ...props, t })))
      },
    }
  },
})
