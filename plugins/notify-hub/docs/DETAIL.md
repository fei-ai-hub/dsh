# notify-hub 通知（notify-hub）

把 notify-hub 的外部发送 API 接入 DSH：在 Host 侧注册模型工具，在 Plugins 页提供实时配置表单。插件只使用**发送密钥**，通知目标由 notify-hub 中该密钥绑定的任务路由决定，插件不保存也不发送 `channels` 字段。

## 功能与范围

- 模型工具 `notify_hub_send`：发送一条通知，返回通知 ID、整体状态、各渠道投递结果与幂等键。
- 模型工具 `notify_hub_channels`：列出当前发送密钥可用的已启用渠道及其 `min_severity`，可用于检查连通性与路由范围。
- Plugins 页实时配置：服务地址、发送密钥（只写）、单次请求超时、最大重试次数。
- 可选认证路由 `GET /api/dsh-notify-hub/channels`：供配置页“检查连接”按钮调用，复用同一套客户端与脱敏逻辑。

不包含：管理员密钥操作、渠道/路由管理、自动事件推送、通知记录持久化或定时任务。这些由 notify-hub 管理台和 DSH 其他能力负责。

## 依赖与兼容

- 目标运行环境：`@deepseek-ai/dsh@0.3.0-rc.4`（`engines.dsh` 声明 `^0.3.0-rc.4`）。
- 共享 DSH 包声明在 `peerDependencies` 与 `devDependencies`：
  - `@deepseek-ai/dsh-tools`（`defineTool`、`ToolArgsError`）
  - `@deepseek-ai/dsh-error`（`HarnessError`）
- 无状态工具库 `@deepseek-ai/schemastery` 声明在 `dependencies`（`~3.20.1`）。
- Host 入口只强依赖 `tools` 服务；Web 检查路由通过 `ctx.inject(['webServer'], ...)` 可选挂载，因此没有 WebServer 的宿主仍可使用两个工具。
- 发送密钥必须由 notify-hub 管理员在创建应用、任务路由后生成并绑定到路由。

## 配置

配置位于插件行 `notify-hub`（`@fei-ai-hub/dsh-notify-hub`）。四个字段均为顶层 `.volatile()` 字段，在 Plugins 页保存后立即生效，无需重启插件。

| 字段 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `baseUrl` | string | `''` | notify-hub 服务根地址或带路径前缀的 `/api/v1` 地址。也可在配置文件中写 `!!js` 等表达式，但 UI 表单编辑的是实时值。 |
| `sendKey` | string（`role('secret')`） | `''` | notify-hub 发送密钥。只写字段：页面永远收不到已保存值；留空保存表示保持原值；“清除发送密钥”按钮执行 `unset` 删除。 |
| `timeoutSeconds` | integer | `25` | 每次 HTTP 请求的超时秒数，范围 5-300。notify-hub 会等待渠道投递完成，建议不少于 25 秒。 |
| `maxRetries` | integer | `2` | 首次请求之后的最大重试次数，范围 0-5。仅对可重试错误生效。 |

`baseUrl` 规则：

- 接受 `https://notify.example.com`、`https://notify.example.com/`、`https://notify.example.com/api/v1`，以及带路径前缀的 `https://example.com/notify/api/v1`；最终统一规范化为 `<origin><prefix>/api/v1`。
- 除回环开发地址（`localhost`、`127.0.0.0/8`、`::1`、IPv4 映射回环）外必须使用 `https://`。
- 不允许在 URL 中包含账号密码、查询字符串或片段；也不接受直接填写 `/notifications` 或 `/send/channels` 端点。
- 未配置或配置不完整时，工具与检查路由返回 `NOTIFY_HUB_NOT_CONFIGURED` / `NOTIFY_HUB_CONFIG` 类错误，不会尝试请求。

配置页的“检查连接”按钮调用 `GET /api/dsh-notify-hub/channels`，使用**已保存**的设置；修改地址或密钥后需要先保存再检查。检查结果只展示渠道名称、类型和 `min_severity`，不会返回发送密钥。

## 模型工具

### `notify_hub_send`

发送一条通知。工具声明 `host: 'independent'`，每次执行都会按当前 volatile 配置解析服务地址与发送密钥。

入参：

| 参数 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 标题，去除首尾空白后 1-200 字符（按 Unicode 码点计数）。 |
| `content` | 是 | 正文，非空白且最多 100000 字符；不会自动截断。 |
| `severity` | 是 | `info`、`warning` 或 `critical`，必须显式提供。 |
| `metadata` | 否 | JSON 对象，序列化后最大 64 KiB；不能是数组、字符串或 null。 |
| `idempotencyKey` | 否 | 幂等键，去除首尾空白后 1-200 字符，不能包含控制字符。 |

工具不暴露也不发送 `channels` 字段；若调用参数中出现 `channels`，会以 `INVALID_ARGS` 拒绝。通知目标完全由 notify-hub 中发送密钥绑定的任务路由决定。

`Idempotency-Key` 行为：

- 调用方提供时，按提供值使用（去除首尾空白）。
- 调用方省略时，插件为本次工具调用生成 `dsh-<uuid>` 作为幂等键。
- 同一次工具调用内所有网络重试复用同一个幂等键和完全相同的请求体。
- 工具返回值始终包含实际使用的 `idempotencyKey`；若调用失败后需要人工安全重试同一业务事件，可在新的调用中显式传入返回的键。相同键但内容不同会返回 `409 NOTIFY_HUB_CONFLICT`。

返回的规范输出（canonical value）字段：

| 字段 | 说明 |
|---|---|
| `id` | notify-hub 通知 ID。 |
| `status` | 通知整体状态：`success`、`partial`、`failed`、`skipped`、`processing`。 |
| `severity` | 实际写入的严重级别。 |
| `deliveries` | 每个目标渠道一项：`channelId`、`channelName`、`channelType`、`status`（`pending`/`success`/`failed`/`skipped`），失败时含 `error`，跳过时含 `skipReason`（如 `severity_below_minimum`、`channel_disabled`、`channel_unavailable`）。 |
| `counts` | 投递计数：`success`、`failed`、`skipped`、`pending`。 |
| `routeId` / `routeName` | 发送密钥所属任务路由信息（服务端返回时包含）。 |
| `idempotencyKey` | 本次请求使用的幂等键。 |

**重要**：notify-hub 返回 HTTP `201` 只表示通知已创建，不代表所有渠道投递成功。`status` 为 `failed`、`partial`，或 `skipped`（例如严重级别低于渠道 `min_severity`）都是成功的工具调用结果，会原样返回 canonical value，不抛错。Agent 应根据 `status`、`counts` 和 `deliveries` 判断实际投递结果。只有配置错误、请求/鉴权/服务端错误、响应非法或取消才作为工具错误抛出。

### `notify_hub_channels`

无入参，调用 `GET /api/v1/send/channels`。返回：

```json
{
  "items": [
    { "id": "…", "name": "ops-mail", "type": "email", "minSeverity": "warning" }
  ]
}
```

只接受带 `min_severity` 的发送密钥响应；管理员密钥返回的渠道列表不包含该字段，因此不适用于本插件。

## notify-hub API 契约

- 鉴权：仅发送密钥，通过 `X-API-Key: <sendKey>` 请求头发送；不放在查询参数中，也不使用管理员密钥。
- `POST /api/v1/notifications`：请求体仅包含 `title`、`content`、`severity`，可选 `metadata`；从不包含 `channels`。可选请求头 `Idempotency-Key`。成功返回 `201`，响应体包含整体 `status` 与 `deliveries`（包括 `skipped` 与 `skip_reason`）。
- `GET /api/v1/send/channels`：成功返回 `200` 与 `{ items: [{ id, name, type, min_severity }] }`。
- 错误响应按 `{ error: { code, message } }` 解析；`400`、`401`、`403`、`404`、`409`、`413`、`429`、`5xx` 均映射为固定工具错误码（见下表）。
- 不跟随重定向：请求显式设置 `redirect: 'manual'`，任何 `3xx` 都按 `NOTIFY_HUB_REDIRECT_BLOCKED` 失败，防止把发送密钥带到其他地址。
- 响应体读取上限 2 MiB；超出或不是合法 JSON/不符合响应结构时按 `NOTIFY_HUB_INVALID_RESPONSE` 失败。

## 超时、重试与取消

- 每次 HTTP 尝试独立超时（默认 25 秒），由 `AbortController` 中止。
- 最多重试 `maxRetries` 次（默认 2，范围 0-5），因此最多 `1 + maxRetries` 次尝试。
- 重试条件：
  - HTTP `408`、`429`、`5xx`
  - 网络错误（连接失败、连接中断等）
  - 单次请求超时
- 不重试：`400`、`401`、`403`、`404`、`409`、`413`、其他 `4xx`、`3xx`、非法响应、参数/配置错误。
- 退避：优先遵守 `Retry-After`（支持秒数和 HTTP 日期，上限 30 秒）；否则指数退避 `1s`、`2s`、`4s`……并加入 0-250ms 随机抖动，同样封顶 30 秒。
- `notify_hub_send` 的所有尝试复用同一 `Idempotency-Key` 与请求体，避免“服务端已落库但响应丢失”时重复通知。
- 工具转发 `exec.signal`：调用取消时立即中止当前请求与等待中的退避，不吞掉 `AbortError` / 取消原因，DSH 会将其记为 `ABORTED`。

## 错误码

共享的预期工具失败由 `NotifyHubError extends HarnessError` 抛出，保留稳定 `code`；工具参数约束错误使用 `ToolArgsError`（`INVALID_ARGS`）。

| 错误码 | 触发条件 | 可重试 |
|---|---|---|
| `NOTIFY_HUB_NOT_CONFIGURED` | `baseUrl` 或 `sendKey` 未配置 | 否 |
| `NOTIFY_HUB_CONFIG` | 配置格式非法：URL 不符合规则、超时/重试次数越界、密钥含控制字符或过长 | 否 |
| `NOTIFY_HUB_BAD_REQUEST` | HTTP 400/405/413/其他非重试 4xx（上游 `code`/`message` 附在消息中） | 否 |
| `NOTIFY_HUB_UNAUTHORIZED` | HTTP 401（密钥缺失、错误、过期、被删除或应用停用） | 否 |
| `NOTIFY_HUB_FORBIDDEN` | HTTP 403（路由未配置/不可用/已禁用，或访问了管理员接口） | 否 |
| `NOTIFY_HUB_NOT_FOUND` | HTTP 404（接口不存在或版本较旧） | 否 |
| `NOTIFY_HUB_CONFLICT` | HTTP 409（幂等键复用但请求内容不同） | 否 |
| `NOTIFY_HUB_RATE_LIMITED` | HTTP 429（超过限流或鉴权失败限流） | 是 |
| `NOTIFY_HUB_UNAVAILABLE` | HTTP 5xx | 是 |
| `NOTIFY_HUB_TIMEOUT` | 单次请求超时或 HTTP 408 | 是 |
| `NOTIFY_HUB_NETWORK` | 无法建立连接或响应读取中断 | 是 |
| `NOTIFY_HUB_REDIRECT_BLOCKED` | 收到 HTTP 3xx | 否 |
| `NOTIFY_HUB_INVALID_RESPONSE` | 响应过大、非 JSON、缺少必要字段、未知状态/级别，或成功状态码不是 201/200 | 否 |
| `NOTIFY_HUB_INTERNAL` | 非预期内部错误（保留脱敏后的 `cause`） | 否 |
| `INVALID_ARGS` | 工具参数校验失败（空标题/正文、超限、非法 severity、metadata 非对象/超 64 KiB、非法幂等键、出现 `channels` 等） | 否 |

## 可选 Web 检查路由

仅在宿主存在 `webServer` 服务时注册：

- `GET /api/dsh-notify-hub/channels`
- `auth: 'required'`：只允许已通过 DSH Web 认证的会话访问，不是匿名公网接口。
- 成功返回 `200 { items: [...] }`；配置错误返回 `400 { error: { code, message } }`；上游失败返回 `502 { error: { code, message } }`；非 GET 返回 `405`。
- 路由直接复用 `listChannels`，不会把 `sendKey` 写入响应或错误消息。

## 安全边界

- `sendKey` 字段声明为 `.role('secret')` + `.volatile()`：DSH Settings 在把配置发给浏览器前结构化移除该字段；页面只显示空白密码框，留空保存不修改原值，只有显式“清除发送密钥”才删除。
- 插件不记录、不回显发送密钥；密钥只出现在发往 notify-hub 的 `X-API-Key` 请求头中。
- 所有上游错误消息、网络错误消息、响应字段（ID、渠道名、类型、错误、原因、路由名等）以及错误的 `cause` 链和堆栈都会在返回前做密钥替换脱敏并截断；上游错误消息最长保留 500 字符。
- 只允许 HTTPS 目标（回环开发地址例外）；拒绝带凭据/查询/片段的 URL；禁止重定向，避免密钥泄露到其他主机。
- 工具输出不包含请求头或原始配置；发送密钥不会出现在工具结果、错误文本或 Web 检查响应中。

## 限制与注意事项

- 只支持 notify-hub 发送密钥（`X-API-Key`），不支持管理员会话、Cookie 或管理员密钥。
- 每条通知的正文不会自动截断；超长内容由插件或 notify-hub 拒绝。对 `im_push_bridge` 渠道，notify-hub 还会按 `title + 换行 + content` 的 UTF-16 长度检查 4000 字符上限，超出时只有该渠道投递失败。
- 幂等键作用域由 notify-hub 按「任务路由」隔离；同一幂等键重放返回首次结果，不会重新投递失败或跳过的渠道。
- 配置保存在 DSH 配置层（与 Plugins 页其他插件相同），不额外落盘；清除密钥后需重新填入。
- 本插件不自动监听 DSH 事件或定时发送通知。

## 测试

测试使用 Node 内置 `assert` 与注入的 fetch/时钟模拟，不访问真实网络：

```sh
npm install
npm test
```

覆盖：URL 规范化与 HTTPS 策略、volatile 配置解析、输入校验、请求头与 `channels` 禁止、201 成功/部分失败/跳过结果解析、错误码映射、密钥脱敏、重试与 `Retry-After`、禁止重定向、超时/网络错误重试、取消信号、工具注册与输出结构校验，以及配置页检查路由。
