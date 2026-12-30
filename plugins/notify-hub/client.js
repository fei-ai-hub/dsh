window.__ModuleLoader__.load({
  id: '@fei-ai-hub/dsh-notify-hub',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'notifyHub'
    const SLOT = 'plugins.row.config'
    const ROW_KEY = '@fei-ai-hub/dsh-notify-hub#notify-hub'
    const MAX_ALIAS_RUNES = 64
    const MAX_SECRET_CHARS = 4096
    const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/
    let nextRowId = 0

    const en = {
      summary: 'notify-hub configuration',
      hint: 'Configure the notify-hub server and one or more send keys. Each key has an alias; the application and route are shown automatically after saving.',
      server: 'Server',
      baseUrl: 'Base URL',
      baseUrlPlaceholder: 'https://notify.example.com',
      baseUrlHint: 'Server origin or URL ending in /api/v1. HTTPS is required except for loopback development hosts.',
      urlInvalid: 'Enter a valid absolute URL without credentials, query string, or fragment.',
      urlHttpsOnly: 'Use https:// (http:// is allowed only for localhost or loopback addresses).',
      urlEndpoint: 'Enter the server address without /notifications or /send/context.',
      keys: 'Send keys',
      keysHint: 'Send keys are write-only. Use an alias when sending, for example {"alias":"wechat","...": "..."}; leave an existing key blank to keep it.',
      keyAlias: 'Alias',
      keyAliasPlaceholder: 'alias-1',
      keySecret: 'Send key',
      keySecretPlaceholder: 'Paste the send key',
      keySecretSavedPlaceholder: 'Leave blank to keep the saved key',
      keySecretHint: 'Write-only: the page never receives stored keys. Existing keys are kept unless replaced.',
      addKey: 'Add key',
      removeKey: 'Remove',
      save: 'Save settings',
      saving: 'Saving…',
      saved: 'Saved',
      refused: 'The Host refused the change',
      failed: 'Save failed',
      loading: 'Loading configuration…',
      unavailable: 'This configuration is not available in this Web page.',
      readOnly: 'The configuration document is read-only.',
      refresh: 'Refresh application/route',
      refreshing: 'Refreshing…',
      contextFailed: 'Context lookup failed',
      applicationLabel: 'Application',
      routeLabel: 'Route',
      routeDisabled: 'disabled',
      unboundRoute: '(unbound)',
      keyHintLabel: 'Key',
      noKeys: 'No send keys configured yet.',
      keyAliasRequired: 'Alias is required.',
      keyAliasTooLong: 'Alias must be at most 64 characters.',
      keyAliasInvalid: 'Alias must not contain control characters.',
      keyAliasDuplicate: 'Alias must be unique.',
      keySecretRequired: 'Send key is required.',
      keySecretInvalid: 'Send key must be at most 4096 characters and must not contain control characters.',
      limits: 'Request behavior',
      timeoutSeconds: 'Timeout (seconds)',
      timeoutHint: '5-300 seconds per attempt; 25 or more is recommended because notify-hub waits for channel delivery.',
      maxRetries: 'Max retries',
      maxRetriesHint: '0-5 retries after the first attempt for HTTP 408, 429, 5xx, timeout, and network errors.',
      timeoutInvalid: 'Enter a whole number from 5 to 300.',
      retriesInvalid: 'Enter a whole number from 0 to 5.',
      validationFailed: 'Fix the highlighted fields before saving.',
      localRoute: 'Local HTTP send route',
      localRouteHint: 'Expose POST /api/dsh-notify-hub/send on the DSH WebServer for local scripts. Set a local secret to enable it; the secret is independent from notify-hub send keys.',
      localSecret: 'Local route secret',
      localSecretSavedPlaceholder: 'Leave blank to keep the saved secret',
      localSecretHint: 'Write-only. Local callers send x-notify-hub-secret or Authorization: Bearer <secret>. Minimum 16 characters.',
      localSecretClear: 'Clear local secret',
      localSecretInvalid: 'Secret must be 16-4096 characters and must not contain control characters.',
      allowRemote: 'Allow non-loopback callers',
      allowRemoteHint: 'Disabled by default. Enable only when you understand network/proxy exposure; the local secret is still required.',
    }

    const zh = {
      summary: 'notify-hub 配置',
      hint: '配置 notify-hub 服务地址和一个或多个发送密钥。每个密钥可设置别名；保存后会自动回显所属应用和任务路由。',
      server: '服务地址',
      baseUrl: '基础地址',
      baseUrlPlaceholder: 'https://notify.example.com',
      baseUrlHint: '填写服务根地址或以 /api/v1 结尾的地址；除本机回环地址外必须使用 HTTPS。',
      urlInvalid: '请输入合法的绝对 URL，不要包含账号密码、查询参数或片段。',
      urlHttpsOnly: '请使用 https://（仅 localhost 或回环地址允许 http://）。',
      urlEndpoint: '请填写服务地址，不要包含 /notifications 或 /send/context。',
      keys: '发送密钥',
      keysHint: '发送密钥为只写字段。发送时用别名指定密钥，例如 {"alias":"告警","...": "..."}；已有密钥留空表示保持原值。',
      keyAlias: '别名',
      keyAliasPlaceholder: '别名-1',
      keySecret: '发送密钥',
      keySecretPlaceholder: '粘贴发送密钥',
      keySecretSavedPlaceholder: '留空保留已保存的密钥',
      keySecretHint: '只写字段：页面不会收到已保存的密钥；留空保存表示保持原值，填写则替换。',
      addKey: '添加密钥',
      removeKey: '删除',
      save: '保存设置',
      saving: '保存中…',
      saved: '已保存',
      refused: 'Host 拒绝了这次修改',
      failed: '保存失败',
      loading: '正在读取配置…',
      unavailable: '此配置在当前 Web 页面不可用。',
      readOnly: '配置文件只读。',
      refresh: '刷新应用/路由',
      refreshing: '刷新中…',
      contextFailed: '应用/路由查询失败',
      applicationLabel: '应用',
      routeLabel: '路由',
      routeDisabled: '已禁用',
      unboundRoute: '（未绑定）',
      keyHintLabel: '密钥',
      noKeys: '尚未配置发送密钥。',
      keyAliasRequired: '请填写别名。',
      keyAliasTooLong: '别名最长 64 个字符。',
      keyAliasInvalid: '别名不能包含控制字符。',
      keyAliasDuplicate: '别名不能重复。',
      keySecretRequired: '请填写发送密钥。',
      keySecretInvalid: '发送密钥最长 4096 个字符，且不能包含控制字符。',
      limits: '请求行为',
      timeoutSeconds: '超时（秒）',
      timeoutHint: '每次请求 5-300 秒；notify-hub 会等待渠道投递完成，建议不少于 25 秒。',
      maxRetries: '最大重试次数',
      maxRetriesHint: '首次请求之后对 HTTP 408、429、5xx、超时和网络错误最多重试 0-5 次。',
      timeoutInvalid: '请输入 5 到 300 之间的整数。',
      retriesInvalid: '请输入 0 到 5 之间的整数。',
      validationFailed: '请先修正标注的字段再保存。',
      localRoute: '本地 HTTP 调用',
      localRouteHint: '在 DSH WebServer 上提供 POST /api/dsh-notify-hub/send，供本地脚本直接调用。设置本地调用密钥后启用；该密钥与 notify-hub 发送密钥相互独立。',
      localSecret: '本地调用密钥',
      localSecretSavedPlaceholder: '留空保留已保存的密钥',
      localSecretHint: '只写字段。本地调用时通过 x-notify-hub-secret 或 Authorization: Bearer <secret> 传递，最少 16 个字符。',
      localSecretClear: '清除本地调用密钥',
      localSecretInvalid: '密钥长度需为 16-4096 个字符，且不能包含控制字符。',
      allowRemote: '允许非回环来源调用',
      allowRemoteHint: '默认关闭。仅在明确了解网络/反向代理暴露风险时启用；启用后仍必须提供本地调用密钥。',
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
    const contextStyle = { fontSize: 12, opacity: 0.8, lineHeight: 1.5 }
    const contextErrorStyle = { fontSize: 12, color: 'var(--dsw-alias-color-danger, #d64545)', lineHeight: 1.5 }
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
      if (path.endsWith('/notifications') || path.endsWith('/send/context') || path.endsWith('/send/channels')) return t('urlEndpoint')
      return null
    }

    function runeCount(value) {
      return [...value].length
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

    function savedRowsFrom(value) {
      const saved = Array.isArray(value?.keys) ? value.keys : []
      return saved.map((item, index) => {
        const alias = typeof item?.alias === 'string' ? item.alias : ''
        return {
          id: `saved-${index}`,
          alias,
          key: '',
          saved: true,
          originalAlias: alias,
          originalIndex: index,
        }
      })
    }

    function NotifyHubConfig(props) {
      const { view, form, t } = props
      const state = form === undefined ? undefined : form.state
      const revision = state?.revision
      const value = state?.value

      const [baseUrl, setBaseUrl] = React.useState(() => typeof value?.baseUrl === 'string' ? value.baseUrl : '')
      const [rows, setRows] = React.useState(() => savedRowsFrom(value))
      const [localSecret, setLocalSecret] = React.useState('')
      const [allowRemote, setAllowRemote] = React.useState(() => value?.allowRemote === true)
      const [timeoutSeconds, setTimeoutSeconds] = React.useState(() => typeof value?.timeoutSeconds === 'number' ? String(value.timeoutSeconds) : '25')
      const [maxRetries, setMaxRetries] = React.useState(() => typeof value?.maxRetries === 'number' ? String(value.maxRetries) : '2')
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [attempted, setAttempted] = React.useState(false)
      const [contexts, setContexts] = React.useState({})
      const [contextNotice, setContextNotice] = React.useState(null)
      const [contextLoading, setContextLoading] = React.useState(false)

      async function loadContexts() {
        if (state?.status !== 'ready') return
        setContextLoading(true)
        setContextNotice(null)
        try {
          const response = await fetch('/api/dsh-notify-hub/context', { credentials: 'same-origin' })
          const body = await response.json().catch(() => ({}))
          if (!response.ok) {
            const message = body?.error?.message || body?.error?.code || `HTTP ${response.status}`
            throw new Error(message)
          }
          const map = {}
          for (const item of Array.isArray(body?.contexts) ? body.contexts : []) {
            if (item && typeof item.alias === 'string') map[item.alias] = item
          }
          setContexts(map)
        } catch (error) {
          setContexts({})
          setContextNotice(`${t('contextFailed')}: ${String(error?.message ?? error)}`)
        } finally {
          setContextLoading(false)
        }
      }

      React.useEffect(() => {
        if (state?.status !== 'ready' || value === null || typeof value !== 'object') return
        if (typeof value.baseUrl === 'string') setBaseUrl(value.baseUrl)
        if (typeof value.timeoutSeconds === 'number') setTimeoutSeconds(String(value.timeoutSeconds))
        if (typeof value.maxRetries === 'number') setMaxRetries(String(value.maxRetries))
        setLocalSecret('')
        setAllowRemote(value.allowRemote === true)
        setRows(savedRowsFrom(value))
        setAttempted(false)
      }, [revision])

      React.useEffect(() => {
        if (state?.status === 'ready') loadContexts()
      }, [revision])

      if (view === 'summary') return h('span', null, t('summary'))
      if (form === undefined) return h('p', { style: { margin: 0, opacity: 0.75 } }, t('unavailable'))
      if (state.status === 'loading') return h('p', { style: { margin: 0, opacity: 0.75 } }, t('loading'))
      if (state.status === 'unavailable') return h('p', { style: { margin: 0, opacity: 0.75 } }, t('unavailable'))

      const trimmedUrl = baseUrl.trim()
      const timeoutText = timeoutSeconds.trim()
      const retriesText = maxRetries.trim()
      const timeoutValue = Number(timeoutText)
      const retryValue = Number(retriesText)
      const timeoutValid = /^\d+$/.test(timeoutText) && timeoutValue >= 5 && timeoutValue <= 300
      const retriesValid = /^\d+$/.test(retriesText) && retryValue >= 0 && retryValue <= 5
      const localSecretText = localSecret.trim()
      const localSecretError = localSecretText !== ''
        && (localSecretText.length < 16 || localSecretText.length > MAX_SECRET_CHARS || CONTROL_CHARACTERS.test(localSecretText))
        ? t('localSecretInvalid')
        : null
      const urlError = baseUrlProblem(trimmedUrl, t)
      const readOnly = state.writable === false
      const disabled = busy || readOnly
      const savedEntries = Array.isArray(value?.keys) ? value.keys : []

      const aliasCounts = new Map()
      for (const row of rows) {
        const alias = row.alias.trim()
        if (alias !== '') aliasCounts.set(alias, (aliasCounts.get(alias) ?? 0) + 1)
      }
      const rowErrors = rows.map(row => {
        const alias = row.alias.trim()
        const key = row.key.trim()
        const errors = {}
        if (alias === '') errors.alias = t('keyAliasRequired')
        else if (runeCount(alias) > MAX_ALIAS_RUNES) errors.alias = t('keyAliasTooLong')
        else if (CONTROL_CHARACTERS.test(alias)) errors.alias = t('keyAliasInvalid')
        else if ((aliasCounts.get(alias) ?? 0) > 1) errors.alias = t('keyAliasDuplicate')
        if (!row.saved && key === '') errors.key = t('keySecretRequired')
        else if (key !== '' && (key.length > MAX_SECRET_CHARS || CONTROL_CHARACTERS.test(key))) {
          errors.key = t('keySecretInvalid')
        }
        return errors
      })
      const rowsInvalid = rowErrors.some(errors => Object.keys(errors).length > 0)
      const invalid = urlError !== null || !timeoutValid || !retriesValid || localSecretError !== null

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
        setAttempted(true)
        if (invalid || rowsInvalid) {
          setNotice(t('validationFailed'))
          return
        }
        const ops = [
          { op: 'set', path: ['baseUrl'], value: trimmedUrl },
          { op: 'set', path: ['timeoutSeconds'], value: timeoutValue },
          { op: 'set', path: ['maxRetries'], value: retryValue },
          { op: 'set', path: ['allowRemote'], value: allowRemote },
        ]
        if (localSecretText !== '') {
          ops.push({ op: 'set', path: ['localSecret'], value: localSecretText })
        }
        const remainingSaved = rows.filter(row => row.saved)
        const remainingIndices = new Set(remainingSaved.map(row => row.originalIndex))
        const removed = savedEntries
          .map((_, index) => index)
          .filter(index => !remainingIndices.has(index))
          .sort((a, b) => b - a)
        for (const row of remainingSaved) {
          const alias = row.alias.trim()
          const key = row.key.trim()
          if (alias !== row.originalAlias) {
            ops.push({ op: 'set', path: ['keys', String(row.originalIndex), 'alias'], value: alias })
          }
          if (key !== '') {
            ops.push({ op: 'set', path: ['keys', String(row.originalIndex), 'key'], value: key })
          }
        }
        for (const index of removed) {
          ops.push({ op: 'unset', path: ['keys', String(index)] })
        }
        let appendIndex = savedEntries.length - removed.length
        for (const row of rows.filter(item => !item.saved)) {
          ops.push({
            op: 'set',
            path: ['keys', String(appendIndex)],
            value: { alias: row.alias.trim(), key: row.key.trim() },
          })
          appendIndex += 1
        }
        return run(
          ops,
          () => {
            setAttempted(false)
            setLocalSecret('')
            setRows(list => list.map(row => ({ ...row, key: '' })))
            loadContexts()
          },
          t('saved'),
        )
      }

      const addRow = () => {
        nextRowId += 1
        setRows(list => [...list, {
          id: `new-${nextRowId}`,
          alias: '',
          key: '',
          saved: false,
          originalAlias: null,
          originalIndex: null,
        }])
        setAttempted(false)
      }

      const removeRow = id => {
        setRows(list => list.filter(row => row.id !== id))
      }

      const contextLine = row => {
        if (!row.saved) return null
        const context = contexts[row.originalAlias]
        if (context === undefined) return null
        if (!context.ok) {
          const code = context.error?.code ? `${context.error.code}: ` : ''
          return h('div', { style: contextErrorStyle }, `${code}${String(context.error?.message ?? '')}`)
        }
        const application = context.application?.name || context.application?.id || '-'
        const route = context.route?.name || t('unboundRoute')
        const routeSuffix = context.route?.enabled === false ? ` (${t('routeDisabled')})` : ''
        const hint = context.key?.hint ? ` · ${t('keyHintLabel')} ${context.key.hint}` : ''
        return h('div', { style: contextStyle },
          `${t('applicationLabel')}: ${application} · ${t('routeLabel')}: ${route}${routeSuffix}${hint}`,
        )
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
        ),

        h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l2, rgba(128,128,128,0.25))' } }),

        h('div', { style: sectionStyle },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: sectionTitleStyle }, t('keys')),
            button({
              disabled: contextLoading || readOnly || state.status !== 'ready',
              onClick: () => loadContexts(),
              children: contextLoading ? t('refreshing') : t('refresh'),
            }),
            contextNotice === null ? null : h('span', { role: 'alert', style: errorStyle }, contextNotice),
          ),
          h('p', { style: { margin: 0, ...hintStyle } }, t('keysHint')),
          rows.length === 0
            ? h('div', { style: { fontSize: 13, opacity: 0.65 } }, t('noKeys'))
            : h('div', { style: { display: 'grid', gap: 10 } },
                ...rows.map((row, index) => {
                  const errors = rowErrors[index]
                  return h('div', {
                    key: row.id,
                    style: {
                      display: 'grid',
                      gap: 8,
                      padding: 10,
                      border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))',
                      borderRadius: 10,
                    },
                  },
                  h('div', {
                    style: {
                      display: 'grid',
                      gap: 8,
                      gridTemplateColumns: 'minmax(140px, 0.8fr) minmax(220px, 1.4fr) auto',
                      alignItems: 'start',
                    },
                  },
                    h('div', { style: { display: 'grid', gap: 4 } },
                      h('label', { style: labelStyle, htmlFor: `dsh-notify-hub-key-alias-${index}` }, t('keyAlias')),
                      h('input', {
                        id: `dsh-notify-hub-key-alias-${index}`,
                        value: row.alias,
                        placeholder: t('keyAliasPlaceholder'),
                        disabled,
                        autoComplete: 'off',
                        spellCheck: false,
                        onChange: event => setRows(list => list.map(item => item.id === row.id ? { ...item, alias: event.target.value } : item)),
                        style: inputStyle,
                      }),
                      attempted && errors.alias ? h('span', { role: 'alert', style: errorStyle }, errors.alias) : null,
                    ),
                    h('div', { style: { display: 'grid', gap: 4 } },
                      h('label', { style: labelStyle, htmlFor: `dsh-notify-hub-key-secret-${index}` }, t('keySecret')),
                      h('input', {
                        id: `dsh-notify-hub-key-secret-${index}`,
                        type: 'password',
                        value: row.key,
                        placeholder: row.saved ? t('keySecretSavedPlaceholder') : t('keySecretPlaceholder'),
                        disabled,
                        autoComplete: 'new-password',
                        spellCheck: false,
                        onChange: event => setRows(list => list.map(item => item.id === row.id ? { ...item, key: event.target.value } : item)),
                        style: inputStyle,
                      }),
                      attempted && errors.key ? h('span', { role: 'alert', style: errorStyle }, errors.key) : null,
                    ),
                    h('div', { style: { paddingTop: 22 } },
                      button({
                        disabled,
                        onClick: () => removeRow(row.id),
                        children: t('removeKey'),
                      }),
                    ),
                  ),
                  h('span', { style: hintStyle }, t('keySecretHint')),
                  contextLine(row),
                  )
                }),
              ),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            button({ disabled, onClick: addRow, children: t('addKey') }),
          ),
        ),

        h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l2, rgba(128,128,128,0.25))' } }),

        h('div', { style: sectionStyle },
          h('div', { style: sectionTitleStyle }, t('localRoute')),
          h('p', { style: { margin: 0, ...hintStyle } }, t('localRouteHint')),
          h('div', { style: { display: 'grid', gap: 4, maxWidth: 640 } },
            h('label', { style: labelStyle, htmlFor: 'dsh-notify-hub-local-secret' }, t('localSecret')),
            h('input', {
              id: 'dsh-notify-hub-local-secret',
              type: 'password',
              value: localSecret,
              placeholder: t('localSecretSavedPlaceholder'),
              disabled,
              autoComplete: 'new-password',
              spellCheck: false,
              onChange: event => setLocalSecret(event.target.value),
              style: inputStyle,
            }),
            localSecretError === null ? null : h('span', { role: 'alert', style: errorStyle }, localSecretError),
            h('span', { style: hintStyle }, t('localSecretHint')),
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
              button({
                disabled,
                onClick: () => run(
                  [{ op: 'unset', path: ['localSecret'] }],
                  () => setLocalSecret(''),
                  t('saved'),
                ),
                children: t('localSecretClear'),
              }),
            ),
          ),
          h('div', { style: { display: 'grid', gap: 4, maxWidth: 640 } },
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 } },
              h('input', {
                id: 'dsh-notify-hub-allow-remote',
                type: 'checkbox',
                checked: allowRemote,
                disabled,
                onChange: event => setAllowRemote(event.target.checked),
              }),
              t('allowRemote'),
            ),
            h('span', { style: hintStyle }, t('allowRemoteHint')),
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
          notice === null ? null : h('span', { role: 'status', style: { fontSize: 12, opacity: 0.8 } }, notice),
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
