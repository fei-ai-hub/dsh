# IM 推送桥（im-push-bridge）

当前版本：`v0.3.0`。

把其他进程的消息推进已接入 DSH-IM 的聊天（支持微信、飞书、钉钉、企业微信、QQ、Slack、Telegram、Discord、WhatsApp、iMessage、邮箱、Matrix、AI Office 等渠道）的本地 HTTP 桥。

- **包名**：`@fei-ai-hub/dsh-im-push-bridge`
- **强依赖**：`@xmanrui/dsh-im`（提供 Host 的 `dshIm` 投递服务）
- **接口**：`POST /api/dsh-im-push/send`、`GET /api/dsh-im-push/chats`、`POST /api/dsh-im-push/test`（Plugins 页“测试发送”按钮使用）
- **鉴权**：`x-push-secret: <secret>` 或 `Authorization: Bearer <secret>`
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

配置项、别名管理、安全边界与限制见 [docs/DETAIL.md](docs/DETAIL.md)。
