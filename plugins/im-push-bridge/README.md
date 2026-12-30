# IM 推送桥（im-push-bridge）

当前版本：`v0.4.0`。

把其他进程的消息和模型调用推进已接入 DSH-IM 的聊天（支持微信、飞书、钉钉、企业微信、QQ、Slack、Telegram、Discord、WhatsApp、iMessage、邮箱、Matrix、AI Office 等渠道）的本地 HTTP 桥与模型工具。

- **包名**：`@fei-ai-hub/dsh-im-push-bridge`
- **强依赖**：`@xmanrui/dsh-im`（提供 Host 的 `dshIm` 投递服务）
- **接口**：`POST /api/dsh-im-push/send`、`GET /api/dsh-im-push/chats`、`POST /api/dsh-im-push/test`（Plugins 页“测试发送”按钮使用）
- **模型工具**：`im_push_bridge_send`（模型用 `text` + `alias` 或 `bot`/`target` 直接发送，不需要 HTTP `secret`）
- **HTTP 鉴权**：`x-push-secret: <secret>` 或 `Authorization: Bearer <secret>`
- **推荐用法**：在 Plugins 页按渠道分类查看所有已接入机器人和目标，给目标填写别名后保存，发送时用 `{"text":"...","alias":"wechat-pf"}`

## 安装

```bash
dsh plugin --profile web add @fei-ai-hub/dsh-im-push-bridge
```

```bash
curl -X POST http://127.0.0.1:3179/api/dsh-im-push/send \
  -H 'x-push-secret: <secret>' \
  -H 'Content-Type: application/json' \
  -d '{"text":"构建完成","alias":"wechat-pf"}'
```

模型工具名称为 `im_push_bridge_send`，参数与 HTTP 发送字段一致：`text` 必填；`alias` 推荐；`target`/`bot` 可选用于指定或消歧。它直接使用 Host 的 `dshIm` 投递服务和当前 volatile 别名配置，因此未设置 HTTP `secret` 时也可用。

配置项、模型工具、别名管理、安全边界与限制见 [docs/DETAIL.md](docs/DETAIL.md)。
