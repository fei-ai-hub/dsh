# notify-hub 通知（notify-hub）

把 notify-hub 的外部发送 API 接入 DSH：在 Host 侧注册模型工具，在 Plugins 页提供实时配置表单。插件只使用**发送密钥**，通知目标由 notify-hub 中密钥绑定的任务路由决定，插件不保存也不发送 `channels` 字段。

## 功能与范围

- 模型工具 `notify_hub_send`：按发送密钥别名（`alias`）发送一条通知，返回通知 ID、整体状态、各渠道投递结果与幂等键。
- 模型工具 `notify_hub_channels`：调用新版本 `GET /api/v1/send/context`，查看当前密钥的元数据、所属应用、绑定任务路由（含启用状态）及路由可用渠道与 `min_severity`。
- Plugins 页实时配置：服务地址、多个发送密钥及其别名、本地调用密钥、是否允许非回环来源、单次请求超时、最大重试次数。
- 可选认证路由 `GET /api/dsh-notify-hub/context`：为已保存的每个发送密钥查询并返回应用、路由、密钥元数据和渠道信息，供配置页自动回显应用和路由。
- 可选本地 HTTP 发送路由 `POST /api/dsh-notify-hub/send`：使用独立的 `localSecret` 鉴权，默认仅接受回环来源，供本机脚本、cron 或其他本地进程直接发送通知；复用与 `notify_hub_send` 相同的参数校验、别名解析、重试、幂等和错误码。
- 配置页保存密钥后自动回显每个密钥的所属应用和任务路由；路由禁用或密钥无效时在对应行显示错误。

不包含：管理员密钥操作、应用/路由/渠道管理、自动事件推送、通知记录持久化或定时任务。这些由 notify-hub 管理台和 DSH 其他能力负责。

## 依赖与兼容

- 目标运行环境：`@deepseek-ai/dsh@0.3.0-rc.4`（`engines.dsh` 声明 `^0.3.0-rc.4`）。
- 目标 notify-hub：需要支持 `GET /api/v1/send/context` 的版本（v0.15.0+）；旧 `GET /api/v1/send/channels` 已移除，本插件不再兼容旧单 `sendKey` 配置和旧渠道接口。
- 共享 DSH 包声明在 `peerDependencies` 与 `devDependencies`：
  - `@deepseek-ai/dsh-tools`（`defineTool`、`ToolArgsError`）
  - `@deepseek-ai/dsh-error`（`HarnessError`）
- 无状态工具库 `@deepseek-ai/schemastery` 声明在 `dependencies`（`~3.20.1`）。
- Host 入口只强依赖 `tools` 服务；Web 上下文路由与本地 HTTP 发送路由均通过 `ctx.inject(['webServer'], ...)` 可选挂载，因此没有 WebServer 的宿主仍可使用两个工具。
- 发送密钥必须由 notify-hub 管理员在创建应用、任务路由后生成并绑定到路由。

## 配置

配置位于插件行 `notify-hub`（`@fei-ai-hub/dsh-notify-hub`）。所有可编辑字段均为 `.volatile()` 字段（`keys` 为整个数组声明 volatile），在 Plugins 页保存后立即生效，无需重启插件。

| 字段 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `baseUrl` | string | `''` | notify-hub 服务根地址或带路径前缀的 `/api/v1` 地址。也可在配置文件中写 `!!js` 等表达式，但 UI 表单编辑的是实时值。 |
| `keys` | array<{ alias, key }> | `[]` | 发送密钥列表，最多 50 项。`alias` 为 1-64 字符的唯一别名（不能含控制字符）；`key` 为 `.role('secret')` 只写发送密钥，最长 4096 字符，不能含控制字符。整个数组为 `.volatile()`。 |
| `localSecret` | string | `''` | 本地 HTTP 发送路由的独立调用密钥，`.role('secret')` 只写字段，长度 16-4096 字符且不能含控制字符；与 `keys[].key`（notify-hub 发送密钥）相互独立。未配置或长度不足时本地发送路由返回 `503 local_route_not_configured`。 |
| `allowRemote` | boolean | `false` | 是否允许非回环来源调用本地 HTTP 发送路由。默认 `false` 仅允许 `127.0.0.0/8`、`::1` 和 IPv4 映射回环地址；即使启用也必须提供 `localSecret`。 |
| `timeoutSeconds` | integer | `25` | 每次 HTTP 请求的超时秒数，范围 5-300。notify-hub 会等待渠道投递完成，建议不少于 25 秒。 |
| `maxRetries` | integer | `2` | 首次请求之后的最大重试次数，范围 0-5。仅对可重试错误生效。 |

说明：

- 不再提供旧的单 `sendKey` 配置字段，也不做旧配置迁移。
- `keys[].alias` 在配置内必须唯一（去除首尾空白后比较）；`keys[].key`、`localSecret` 均为只写字段，且 `localSecret` 不能与 `keys[].key` 混用。
- DSH Settings 在把配置发给浏览器前会递归移除 `role('secret')` 字段（包括数组元素中的 `key` 和 `localSecret`）；页面只收到别名列表和空白的密钥输入框，保存时通过 `mutate` 的 path op 更新单个 `alias` / `key` / `localSecret` 或追加/删除列表项，不会覆盖未被页面收到的旧密钥。
- `baseUrl` 规则：
  - 接受 `https://notify.example.com`、`https://notify.example.com/`、`https://notify.example.com/api/v1`，以及带路径前缀的 `https://example.com/notify/api/v1`；最终统一规范化为 `<origin><prefix>/api/v1`。
  - 除回环开发地址（`localhost`、`127.0.0.0/8`、`::1`、IPv4 映射回环）外必须使用 `https://`。
  - 不允许在 URL 中包含账号密码、查询字符串或片段；也不接受直接填写 `/notifications`、`/send/context` 或旧 `/send/channels` 端点。
  - 未配置或配置不完整时，工具与上下文路由返回 `NOTIFY_HUB_NOT_CONFIGURED` / `NOTIFY_HUB_CONFIG` 类错误，不会尝试请求。

配置页行为：

- 可添加多个发送密钥行，每行包含 `alias` 输入框、只写 `key` 密码输入框和删除按钮；已有密钥留空保存表示保持原值，填写则替换。
- 保存时先校验所有别名和密钥，再通过路径操作原子提交：已有行修改 `keys/<index>/alias` 或 `keys/<index>/key`，删除行按倒序 `unset keys/<index>`，新增行追加到末尾。
- 页面加载、保存成功或点击“刷新应用/路由”时，自动调用 `GET /api/dsh-notify-hub/context` 获取已保存密钥的应用、路由与密钥信息，并在每个已保存密钥行下显示所属应用和任务路由；路由禁用时标注“已禁用”，单个密钥失败时显示错误信息，不影响其他行。
- 页面不会收到或回显任何已保存的完整发送密钥或本地调用密钥。
- 本地 HTTP 调用区域提供只写的 `localSecret` 密码输入框与 `allowRemote` 复选框；填写新值后保存才发送 `localSecret` 的 `set` path op，留空保存保持原值，点击“清除本地调用密钥”才通过 `unset` 删除。

## 模型工具

### `notify_hub_send`

发送一条通知。工具声明 `host: 'independent'`，每次执行都会按当前 volatile 配置解析服务地址并选择发送密钥。

入参：

| 参数 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 标题，去除首尾空白后 1-200 字符（按 Unicode 码点计数）。 |
| `content` | 是 | 正文，非空白且最多 100000 字符；不会自动截断。 |
| `severity` | 是 | `info`、`warning` 或 `critical`，必须显式提供。 |
| `alias` | 否 | 发送密钥别名。只配置 1 个密钥时可省略；配置多个密钥时必须显式提供；未知别名返回 `NOTIFY_HUB_ALIAS_NOT_FOUND`，多个密钥未指定返回 `NOTIFY_HUB_ALIAS_REQUIRED`。 |
| `metadata` | 否 | JSON 对象，序列化后最大 64 KiB；不能是数组、字符串或 null。 |
| `idempotencyKey` | 否 | 幂等键，去除首尾空白后 1-200 字符，不能包含控制字符。 |

工具不暴露也不发送 `channels` 字段；若调用参数中出现 `channels`，会以 `INVALID_ARGS` 拒绝。通知目标完全由所选发送密钥绑定的任务路由决定。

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

入参：

| 参数 | 必填 | 说明 |
|---|---|---|
| `alias` | 否 | 发送密钥别名。只配置 1 个密钥时可省略；配置多个密钥时必须显式提供。 |

调用 `GET /api/v1/send/context`，返回当前发送密钥的上下文：

```json
{
  "key": {
    "id": "0199c0b0-…",
    "name": "production-sender",
    "hint": "nh_send_…a1b2",
    "expiresAt": "2027-01-01T00:00:00Z"
  },
  "application": {
    "id": "0199c0b5-…",
    "name": "告警系统"
  },
  "route": {
    "id": "0199c0d0-…",
    "name": "生产告警",
    "enabled": true
  },
  "items": [
    { "id": "…", "name": "ops-mail", "type": "email", "minSeverity": "warning" }
  ]
}
```

- `key.expiresAt` 仅在服务端返回非空 `expires_at` 时出现；`key.hint` 为服务端返回的密钥提示，不含完整密钥。
- `route.id` / `route.name` 在未绑定或不可用时为空字符串，`route.enabled` 为 `false`；此时 `items` 为空数组。
- `items` 为绑定路由中已启用的渠道，包含 `id`、`name`、`type`、`minSeverity`；不包含渠道配置。

## notify-hub API 契约

- 鉴权：仅发送密钥，通过 `X-API-Key: <sendKey>` 请求头发送；不放在查询参数中，也不使用管理员密钥。
- `POST /api/v1/notifications`：请求体仅包含 `title`、`content`、`severity`，可选 `metadata`；从不包含 `channels`。可选请求头 `Idempotency-Key`。成功返回 `201`，响应体包含整体 `status` 与 `deliveries`（包括 `skipped` 与 `skip_reason`）。
- `GET /api/v1/send/context`：仅发送密钥可用，成功返回 `200`，字段为 `key_id`、`key_name`、`key_hint`、`expires_at`、`application_id`、`application_name`、`route_id`、`route_name`、`route_enabled`、`channels`（`id`/`name`/`type`/`min_severity`）。路由未绑定/不可用/禁用时仍返回 `200`，其中 `route_enabled=false`、`channels=[]`；管理员密钥或 Web 会话调用返回 `403 forbidden`。
- 旧 `GET /api/v1/send/channels` 已在新版 notify-hub 移除，访问返回 `404`；本插件不再调用旧接口。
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
- `notify_hub_send` 的所有尝试复用同一 `Idempotency-Key` 与请求体，避免“服务端已落库但响应丢失”时重复通知；不同密钥之间互不影响。
- 工具转发 `exec.signal`：调用取消时立即中止当前请求与等待中的退避，不吞掉 `AbortError` / 取消原因，DSH 会将其记为 `ABORTED`。

## 错误码

共享的预期工具失败由 `NotifyHubError extends HarnessError` 抛出，保留稳定 `code`；工具参数约束错误使用 `ToolArgsError`（`INVALID_ARGS`）。

| 错误码 | 触发条件 | 可重试 |
|---|---|---|
| `NOTIFY_HUB_NOT_CONFIGURED` | `baseUrl` 未配置或 `keys` 中没有配置密钥 | 否 |
| `NOTIFY_HUB_CONFIG` | 配置格式非法：URL 不符合规则、超时/重试次数越界、`keys` 格式/别名/密钥非法、密钥重复别名或含控制字符 | 否 |
| `NOTIFY_HUB_ALIAS_REQUIRED` | 配置了多个发送密钥但调用未提供 `alias`（错误消息列出可用别名） | 否 |
| `NOTIFY_HUB_ALIAS_NOT_FOUND` | 调用提供了不存在的 `alias`（错误消息列出可用别名） | 否 |
| `NOTIFY_HUB_BAD_REQUEST` | HTTP 400/405/413/其他非重试 4xx（上游 `code`/`message` 附在消息中） | 否 |
| `NOTIFY_HUB_UNAUTHORIZED` | HTTP 401（密钥缺失、错误、过期、被删除或应用停用） | 否 |
| `NOTIFY_HUB_FORBIDDEN` | HTTP 403（路由未配置/不可用/已禁用，或访问了管理员接口） | 否 |
| `NOTIFY_HUB_NOT_FOUND` | HTTP 404（接口不存在或 notify-hub 版本不支持 `/send/context`） | 否 |
| `NOTIFY_HUB_CONFLICT` | HTTP 409（幂等键复用但请求内容不同） | 否 |
| `NOTIFY_HUB_RATE_LIMITED` | HTTP 429（超过限流或鉴权失败限流） | 是 |
| `NOTIFY_HUB_UNAVAILABLE` | HTTP 5xx | 是 |
| `NOTIFY_HUB_TIMEOUT` | 单次请求超时或 HTTP 408 | 是 |
| `NOTIFY_HUB_NETWORK` | 无法建立连接或响应读取中断 | 是 |
| `NOTIFY_HUB_REDIRECT_BLOCKED` | 收到 HTTP 3xx | 否 |
| `NOTIFY_HUB_INVALID_RESPONSE` | 响应过大、非 JSON、缺少必要字段、未知状态/级别，或成功状态码不是 201/200 | 否 |
| `NOTIFY_HUB_INTERNAL` | 非预期内部错误（保留脱敏后的 `cause`） | 否 |
| `INVALID_ARGS` | 工具参数校验失败（空标题/正文、超限、非法 severity、metadata 非对象/超 64 KiB、非法幂等键、出现 `channels` 等） | 否 |

## 可选 Web 上下文路由

仅在宿主存在 `webServer` 服务时注册：

- `GET /api/dsh-notify-hub/context`
- `auth: 'required'`：只允许已通过 DSH Web 认证的会话访问，不是匿名公网接口。
- 服务端读取当前 `keys` 列表，对每个已保存密钥分别调用 `GET /api/v1/send/context`，返回 `200 { contexts: [...] }`：
  - 成功项：`{ alias, ok: true, key: { id, name, hint, expiresAt? }, application: { id, name }, route: { id, name, enabled }, items: [...] }`；
  - 单项失败：`{ alias, ok: false, error: { code, message } }`，不因单个密钥失败影响其他密钥；
  - 配置错误（baseUrl/keys 非法或未配置）：返回 `400 { error: { code, message } }`；意外内部错误返回 `500`；非 GET 返回 `405`。
- 响应中不包含完整发送密钥、密钥摘要或渠道配置；上游错误消息会先按对应密钥做脱敏替换并截断；每个密钥单独应用超时、重试和取消策略。

## 本地 HTTP 发送路由

仅在宿主存在 `webServer` 服务时注册：

- `POST /api/dsh-notify-hub/send`
- 鉴权：使用独立的 `localSecret`（不是 DSH Web 登录态，也不是 notify-hub 发送密钥），请求需携带 `x-notify-hub-secret: <localSecret>` 或 `Authorization: Bearer <localSecret>`；比较使用常量时间。`localSecret` 未配置、长度不在 16-4096 或含控制字符时返回 `503 local_route_not_configured`。
- 来源限制：默认 `allowRemote: false`，仅允许回环来源；其他来源返回 `403 forbidden`。启用 `allowRemote: true` 后仍必须通过 `localSecret` 鉴权。反向代理会把外部请求变成回环来源，因此不要把“回环来源”当作鉴权替代。
- 请求体：JSON，最大 1 MiB；超过返回 `413 payload_too_large`，非法 JSON 返回 `400 invalid_json`。字段与 `notify_hub_send` 相同：
  - `title`、`content`、`severity` 必填，规则同工具；
  - `alias` 可选，规则同工具：只配置一个发送密钥时可省略，多密钥未指定返回 `400 NOTIFY_HUB_ALIAS_REQUIRED`，未知别名返回 `400 NOTIFY_HUB_ALIAS_NOT_FOUND`；
  - `metadata`、`idempotencyKey` 可选；省略 `idempotencyKey` 时生成 `dsh-<uuid>` 并在结果中返回；
  - 不接受 `channels`；出现时返回 `400 INVALID_ARGS`。
- 成功：返回 `201`，响应体为与 `notify_hub_send` 相同的规范结果（`id`、`status`、`severity`、`deliveries`、`counts`、可选 `routeId`/`routeName`、`idempotencyKey`）。HTTP `201` 只表示通知已创建，仍须检查 `status` 和 `deliveries`。
- 失败：除上述输入/配置/来源错误外，上游错误映射为：
  - `NOTIFY_HUB_BAD_REQUEST` → `400`，`NOTIFY_HUB_CONFLICT` → `409`，`NOTIFY_HUB_RATE_LIMITED` → `429`，`NOTIFY_HUB_TIMEOUT` → `504`，`NOTIFY_HUB_NOT_CONFIGURED` → `503`；
  - `NOTIFY_HUB_UNAUTHORIZED`、`NOTIFY_HUB_FORBIDDEN`、`NOTIFY_HUB_NOT_FOUND`、`NOTIFY_HUB_UNAVAILABLE`、`NOTIFY_HUB_NETWORK`、`NOTIFY_HUB_REDIRECT_BLOCKED`、`NOTIFY_HUB_INVALID_RESPONSE` → `502`；
  - 非 POST 方法返回 `405 method_not_allowed`（`Allow: POST`）；非预期内部错误返回 `500 NOTIFY_HUB_INTERNAL`。
- 所有错误消息都会按全部已配置发送密钥和 `localSecret` 做脱敏，不返回完整密钥或请求头。

## 安全边界

- `keys[].key`、`localSecret` 声明为 `.role('secret')`，整个 `keys` 数组及 `localSecret`、`allowRemote` 等配置字段声明为 `.volatile()`：DSH Settings 在把配置发给浏览器前递归移除所有密钥值；页面只显示空白密码框，已有密钥留空保存表示保持原值，只有显式删除该别名或清除本地调用密钥才会删除；保存使用 path op 保留客户端未收到的旧密钥。
- 插件不记录、不回显任何完整发送密钥或本地调用密钥；notify-hub 发送密钥只出现在发往 notify-hub 的 `X-API-Key` 请求头中，`localSecret` 只用于本地路由请求鉴权，不会转发给上游。
- 所有上游错误消息、网络错误消息、响应字段（ID、应用名、路由名、密钥提示、渠道名、类型、错误、原因等）以及错误的 `cause` 链和堆栈都会在返回前按所有已配置密钥和 `localSecret` 做替换脱敏并截断；上游错误消息最长保留 500 字符。
- 本地 HTTP 发送路由默认只接受回环来源，使用常量时间比较校验独立 `localSecret`；它产生发送副作用，不能仅依赖“请求来自本机”作为鉴权。若 DSH WebServer 通过反向代理暴露，必须保持 `localSecret` 为强随机值并限制代理访问。
- 只允许 HTTPS 目标（回环开发地址例外）；拒绝带凭据/查询/片段的 URL；禁止重定向，避免密钥泄露到其他主机。
- 工具输出不包含请求头或原始配置；发送密钥、`localSecret` 不会出现在工具结果、错误文本、本地发送路由响应或 Web 上下文响应中。
- 上下文路由返回的 `key.hint` 等字段来自 notify-hub 的脱敏上下文，不包含完整密钥。

## 限制与注意事项

- 只支持 notify-hub 发送密钥（`X-API-Key`），不支持管理员会话、Cookie 或管理员密钥。
- 本地 HTTP 发送路由依赖运行中的 DSH Host/WebServer；DSH 停止时接口不可用。每次请求都会读取最新 volatile 配置。
- 最多配置 50 个发送密钥；别名去除首尾空白后 1-64 个 Unicode 字符且不能重复；密钥去除首尾空白后最长 4096 字符。
- 本地 HTTP 发送路由请求体上限固定为 1 MiB；本地调用密钥长度 16-4096 字符且不能含控制字符。
- 不支持旧单 `sendKey` 配置：升级到本版本后需要重新在 Plugins 页添加 `keys` 别名和密钥；不会自动迁移旧字段。
- 每条通知的正文不会自动截断；超长内容由插件或 notify-hub 拒绝。对 `im_push_bridge` 渠道，notify-hub 还会按 `title + 换行 + content` 的 UTF-16 长度检查 4000 字符上限，超出时只有该渠道投递失败。
- 幂等键作用域由 notify-hub 按「任务路由」隔离；同一幂等键重放返回首次结果，不会重新投递失败或跳过的渠道。
- 配置保存在 DSH 配置层（与 Plugins 页其他插件相同），不额外落盘；删除密钥别名后需重新添加。
- 本插件不自动监听 DSH 事件或定时发送通知。

## 测试

测试使用 Node 内置 `assert` 与注入的 fetch/时钟模拟，不访问真实网络：

```sh
npm install
npm test
```

覆盖：URL 规范化与 HTTPS 策略、多密钥配置解析/别名选择/重复校验、volatile 配置解析、输入校验、请求头与 `channels` 禁止、201 成功/部分失败/跳过结果解析、`/send/context` 上下文解析与脱敏、工具错误码映射、多密钥错误脱敏、重试与 `Retry-After`、禁止重定向、超时/网络错误重试、取消信号、工具注册与输出结构校验、可选上下文路由与本地 HTTP 发送路由（鉴权、来源限制、请求体校验、别名选择、成功/错误映射、脱敏、volatile 配置），以及配置页上下文自动查询、多密钥编辑和本地调用密钥保存行为。
