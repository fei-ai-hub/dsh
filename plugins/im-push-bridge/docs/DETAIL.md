# IM 推送桥（IM push bridge）

在 DSH 现有的 WebServer 上注册本地 HTTP 路由，并注册模型工具 `im_push_bridge_send`，让其他进程或模型把文本推到已接入 DSH-IM 的聊天（支持微信、飞书、钉钉、企业微信、企业微信应用、QQ、Slack、Telegram、Discord、WhatsApp、iMessage、邮箱、Matrix、AI Office 等渠道）。

## 依赖

- **强依赖 DSH 工具服务与 DSH IM 插件**：本插件声明 `inject: ['tools', 'webServer', 'dshIm']`；模型工具注册到 `tools` 服务，IM 插件提供 Host 的 `dshIm` 投递服务（`listBots` / `listTargets` / `send`）。
- 本插件不负责连接 IM 平台，也不管理机器人凭据；这些由 IM 插件完成。
- IM 插件缺失或未启用时，本插件会等待 `dshIm` 服务而不会激活；若服务在运行中消失，模型工具返回 `IM_PUSH_BRIDGE_IM_UNAVAILABLE`，HTTP 接口返回 `503 im-unavailable`。

## 配置

在 Plugins 页（IM 推送桥 → `im-push-bridge` 行 → 配置）里配置 `secret` 和 `aliases`；表单由本包的客户端半侧提供。配置页会读取 `/chats`，把所有已接入 DSH-IM 的机器人和投递目标**按渠道分类**显示（按微信、飞书、钉钉、企业微信、企业微信应用、QQ、Slack、Telegram、Discord、WhatsApp、iMessage、邮箱、Matrix、AI Office 的固定顺序排列，未知渠道排在最后并按名称排序）；暂无投递目标的机器人也会显示并提示先在 DSH-IM 机器人设置中保存目标，读取失败的机器人会显示错误信息。每个目标保留可编辑的别名输入框，已有别名会自动回显，修改后点击“保存别名”；“刷新目标”会重新读取最新已接入列表。**发送时优先用 `alias` 指定目标**（不需要记 botId/targetId）。每行别名旁有“测试发送”按钮，会发送一条默认测试消息，用于验证目标可达。

| 配置项 | 位置 | 说明 |
|---|---|---|
| `secret` | Plugins 页表单 | 调用密钥，至少 16 个字符；为空时接口返回 `503 not-configured` |
| `aliases` | Plugins 页表单 | 别名列表（name/bot/target），自动从所有渠道的已接入 target 生成行，按渠道分类展示，别名可编辑并保留已有配置；**发送时推荐用 `alias`** |
| `path` | 配置文件 | 路由前缀，默认 `/api/dsh-im-push` |
| `allowRemote` | 配置文件 | 是否允许非回环来源，默认 `false` |
| `maxBodyBytes` | 配置文件 | 请求体上限，默认 64 KiB |

## 模型工具 `im_push_bridge_send`

插件向 DSH `tools` 服务注册模型工具 `im_push_bridge_send`（`host: 'independent'`），供模型直接发送 IM 消息，与 HTTP 接口共用别名解析、目标解析和 `dshIm` 投递逻辑。该工具**不依赖 HTTP `secret`**，也不经过 Web 路由；即使 `secret` 为空也可使用。

参数：

| 字段 | 必填 | 说明 |
|---|---|---|
| `text` | 是 | 纯文本，1-4000 字符且不能全为空白；按原文发送，不自动裁剪首尾空白 |
| `alias` | 推荐 | Plugins 页配置的别名；不传时仅在恰好一个投递目标存在时自动解析 |
| `target` | 否 | `targetId`，也可写成 `botId/targetId`；可覆盖别名里的 target |
| `bot` | 否 | botId，用于去歧义；可覆盖别名里的 bot |

解析规则与 HTTP 发送一致：优先使用 `bot`/`target`，缺失部分从 `alias` 补齐；都不填时只在恰好一个 target 时自动使用。执行时读取当前 volatile `aliases` 与 `dshIm` 服务；成功返回 `{ "status": "confirmed", "sent": true, "botId": "...", "targetId": "..." }`，`sent=true` 仅表示平台接受请求，不代表对方已读；`sent=false` 也会作为结果返回，由调用方/模型检查。

错误码（`HarnessError`，参数错误为 `ToolArgsError` / `INVALID_ARGS`）：

| 错误码 | 说明 |
|---|---|
| `IM_PUSH_BRIDGE_ALIAS_NOT_FOUND` | `alias` 不存在；消息附带已配置别名候选 |
| `IM_PUSH_BRIDGE_CHAT_AMBIGUOUS` | 匹配到多个目标；消息附带 `botId/targetId` 候选 |
| `IM_PUSH_BRIDGE_CHAT_UNRESOLVED` | 显式目标未匹配到任何目标；消息附带可用候选 |
| `IM_PUSH_BRIDGE_IM_UNAVAILABLE` | `dshIm` 投递服务不存在 |
| `IM_PUSH_BRIDGE_BAD_REQUEST` / `IM_PUSH_BRIDGE_UNKNOWN_BOT` / `IM_PUSH_BRIDGE_UNKNOWN_TARGET` / `IM_PUSH_BRIDGE_TARGET_CONFLICT` / `IM_PUSH_BRIDGE_INVALID_TARGET` / `IM_PUSH_BRIDGE_BOT_NOT_CONNECTED` / `IM_PUSH_BRIDGE_TARGET_REJECTED` / `IM_PUSH_BRIDGE_DELIVERY_FAILED` / `IM_PUSH_BRIDGE_CANCELLED` | `dshIm` 投递错误码映射；未知投递错误统一为 `IM_PUSH_BRIDGE_DELIVERY_FAILED` |
| `IM_PUSH_BRIDGE_INTERNAL` | 非预期内部错误 |

## 接口

HTTP 鉴权：`x-push-secret: <secret>` 或 `Authorization: Bearer <secret>`。

`secret`、`aliases` 是 `.volatile()` 字段：保存后立即生效，无需重启插件。`secret` 是只写字段，页面永远不会回显已保存的值；留空保存表示保留原值，点“清除密钥”才会删除。未配置（或不足 16 字符）时接口都返回 `503 not-configured`。`path`、`allowRemote`、`maxBodyBytes` 是普通字段，修改后需要重启插件。

### `POST /api/dsh-im-push/send`

**推荐：按别名发送**（别名在 Plugins 页配置，可读、稳定，不用记 id）：

```bash
curl -X POST http://127.0.0.1:3179/api/dsh-im-push/send \
  -H 'x-push-secret: <secret>' \
  -H 'Content-Type: application/json' \
  -d '{"text":"构建完成","alias":"wechat-pf"}'
```

请求体：

| 字段 | 必填 | 说明 |
|---|---|---|
| `text` | 是 | 纯文本，最长 4000 字符 |
| `alias` | 推荐 | Plugins 页配置的别名；不存在返回 `404 alias-not-found` |
| `target` | 否 | `targetId`，也可写成 `botId/targetId`；可覆盖别名里的 target |
| `bot` | 否 | botId，用于去歧义；可覆盖别名里的 bot |

解析规则：优先使用请求里的 `bot/target`，缺失部分从 `alias` 补齐；都不填时，只有恰好一个 target 才会自动使用，否则返回 `409 chat-ambiguous` 并在 `candidates` 里列出全部 `botId/targetId`。

返回 `{ "status": "confirmed", "sent": true, "botId": "...", "targetId": "..." }` 表示平台已接受。投递错误码会映射为 HTTP 状态：`bad-request` 400、`unknown-bot` / `unknown-target` 404、`target-conflict` 409、`invalid-target` / `target-rejected` 422、`bot-not-connected` 503、`delivery-failed` 502、`cancelled` 408。成功只代表发送接口接受请求，不代表对方已读。

### `GET /api/dsh-im-push/chats`

列出当前所有渠道的 target 候选、机器人和已配置别名，用于配置页分类回显以及确定 `alias` / `target` / `bot` 的值。返回 `bots`（含 `botId`、`channel`）、`aliases`、`targets`（含 `botId`、`channel`、`targetId`、`name`、`kind`、`route`）和每个 bot 的读取失败信息 `failures`（含 `botId`、`channel`、`code`、`message`）。

### `POST /api/dsh-im-push/test`

Plugins 页别名行的“测试发送”按钮使用，发送固定测试消息（`DSH push-bridge 测试消息 ✅`）。浏览器侧以 DSH 已登录 Web 会话调用（带有效 `x-push-secret` 也可），请求体只需 `{"alias":"wechat-pf"}`；别名缺失返回 `400 missing-alias`，不存在返回 `404 alias-not-found`。该接口不接受自定义文本，专用于验证目标可达。

## 安全

- 路由挂在 DSH WebServer 上，而该服务可能被反向代理暴露到公网；`/send` 以密钥为门禁，`/chats` 与 `/test` 还允许 DSH 已登录 Web 会话访问（有效密钥也可），请使用足够长的随机值。
- 模型工具 `im_push_bridge_send` 通过 DSH `tools` 服务暴露给模型，只返回投递结果与目标标识，不返回 `secret` 或配置原文；其能力等同于已登录的模型调用方，请按 DSH 工具权限配置控制可用范围。
- 默认拒绝非回环来源，但这不能替代密钥：反向代理的请求本身来自回环地址。
- 不要把 `secret` 写进公开的配置文件或提交到仓库。

## 限制

- 只发送纯文本，最长 4000 字符。
- 依赖运行中的 DSH Host、`tools` 服务、IM 插件与 `dshIm` 投递服务；任一停止时对应能力不可用。
- `targetId` 的具体格式由 IM 插件决定，建议通过 `/chats` 获取而不是手写。
