# notify-hub 通知（notify-hub）

当前版本：`v0.2.0`。

通过 [notify-hub](https://github.com/fei-ai-hub/notify-hub) 外发 API 发送通知的 DSH 插件。支持在 Plugins 页配置多个发送密钥及其别名，保存后自动回显每个密钥所属的应用和任务路由；只使用发送密钥（`X-API-Key`），不接触管理员密钥或渠道配置。

- **包名**：`@fei-ai-hub/dsh-notify-hub`
- **兼容**：`@deepseek-ai/dsh@^0.3.0-rc.4`；需要支持 `GET /api/v1/send/context` 的 notify-hub（v0.15.0+）
- **工具**：`notify_hub_send`、`notify_hub_channels`（均支持可选 `alias` 参数）
- **配置页**：Plugins → `notify-hub` 行 → 配置，可管理多个发送密钥及别名
- **可选 Web 上下文路由**：`GET /api/dsh-notify-hub/context`（要求 DSH Web 登录态）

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

配置项、工具入参/返回值、重试策略、错误码与安全边界见 [docs/DETAIL.md](docs/DETAIL.md)。
