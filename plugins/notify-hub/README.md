# notify-hub 通知（notify-hub）

当前版本：`v0.3.0`。

通过 [notify-hub](https://github.com/fei-ai-hub/notify-hub) 外发 API 发送通知的 DSH 插件。支持在 Plugins 页配置多个发送密钥及其别名，保存后自动回显每个密钥所属的应用和任务路由；只使用发送密钥（`X-API-Key`），不接触管理员密钥或渠道配置。

- **包名**：`@fei-ai-hub/dsh-notify-hub`
- **兼容**：`@deepseek-ai/dsh@^0.3.0-rc.4`；需要支持 `GET /api/v1/send/context` 的 notify-hub（v0.15.0+）
- **工具**：`notify_hub_send`、`notify_hub_channels`（均支持可选 `alias` 参数）
- **配置页**：Plugins → `notify-hub` 行 → 配置，可管理多个发送密钥及别名、本地调用密钥
- **可选 Web 上下文路由**：`GET /api/dsh-notify-hub/context`（要求 DSH Web 登录态）
- **可选本地 HTTP 发送路由**：`POST /api/dsh-notify-hub/send`（独立 `localSecret` 鉴权，默认仅允许回环来源）

## 安装

```bash
dsh plugin --profile web add @fei-ai-hub/dsh-notify-hub
```

## 快速开始

1. 在 notify-hub 管理台创建应用、任务路由和发送密钥，确认任务路由绑定了需要的渠道。
2. 在 DSH Plugins 页打开 `notify-hub` 配置，填写服务地址，在发送密钥列表中添加一个或多个 `alias` / `key` 并保存；保存后会自动查询并显示每个密钥对应的应用和路由。
3. 发送通知时用 `alias` 选择密钥；只配置一个密钥时可省略 `alias`。

```json
{
  "title": "支付回调失败",
  "content": "订单 12345 连续重试 3 次仍失败",
  "severity": "critical",
  "alias": "primary",
  "metadata": { "service": "payment", "env": "prod", "order_id": "12345" }
}
```

## 本地 HTTP 调用（可选）

如果希望本机脚本、cron 或其他进程直接调用，而不是通过 Agent 工具，可在 Plugins 页的 **本地 HTTP 调用** 区域设置独立的 **本地调用密钥**（至少 16 个字符），然后调用：

```bash
curl -X POST http://127.0.0.1:3179/api/dsh-notify-hub/send \
  -H 'x-notify-hub-secret: <local-secret>' \
  -H 'Content-Type: application/json' \
  -d '{"alias":"primary","title":"构建完成","content":"服务已部署","severity":"info"}'
```

- 也可使用 `Authorization: Bearer <local-secret>`。
- 请求体字段与 `notify_hub_send` 相同：`title`、`content`、`severity` 必填；`alias`、`metadata`、`idempotencyKey` 可选；不接受 `channels`。
- 只配置一个发送密钥时可省略 `alias`；多密钥未指定返回 `400 NOTIFY_HUB_ALIAS_REQUIRED`。
- 成功返回 `201` 和与工具相同的通知结果（含 `idempotencyKey` 与各渠道投递结果）。
- 未设置或少于 16 个字符的 `localSecret` 会让路由返回 `503 local_route_not_configured`。
- 默认只接受回环来源；仅当你明确了解反向代理和网络暴露风险时才启用 `allowRemote`，且启用后仍必须提供本地调用密钥。
- 本地调用密钥与 notify-hub 发送密钥相互独立，页面上只写不回显；留空保存保留原值，点击“清除本地调用密钥”才会删除。

配置项、工具入参/返回值、本地路由完整协议、重试策略、错误码与安全边界见 [docs/DETAIL.md](docs/DETAIL.md)。
