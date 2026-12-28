# dsh

DSH（DeepSeek Harness）插件与原生部署资料仓库。项目级 AI 协作约定见 [AGENTS.md](AGENTS.md)。

## 目录

| 路径 | 说明 |
| --- | --- |
| `plugins/im-push-bridge/` | DSH 插件 `@local/im-push-bridge`：把文本推送到已接入 DSH-IM 的聊天，提供 `/api/dsh-im-push/send` 与 `/api/dsh-im-push/chats` |
| `plugins/notify-hub/` | DSH 插件 `@local/notify-hub`：提供 `notify_hub_send`、`notify_hub_channels` 模型工具与配置页 |
| `dsh-native-deploy/` | 原生 DSH（systemd + Caddy，非 Docker）部署手册、代理 helper、systemd/Caddy/DNS 示例 |

## 文档

- [plugins/im-push-bridge/README.md](plugins/im-push-bridge/README.md) / [docs/DETAIL.md](plugins/im-push-bridge/docs/DETAIL.md)
- [plugins/notify-hub/README.md](plugins/notify-hub/README.md) / [docs/DETAIL.md](plugins/notify-hub/docs/DETAIL.md)
- [dsh-native-deploy/README.md](dsh-native-deploy/README.md)

## 开发与测试

目标运行环境为 `@deepseek-ai/dsh@0.3.0-rc.4`；原生部署已验证 Node `v26.15.1`、pnpm `12.30.1`。

```bash
node plugins/im-push-bridge/test/smoke.mjs
cd plugins/notify-hub && npm test
```

`im-push-bridge` 强依赖 `@xmanrui/dsh-im` 提供的 `dshIm` 服务；`notify-hub` 只使用 notify-hub 发送密钥（`X-API-Key`），不接触管理员密钥或渠道配置。配置项与安全边界见各插件文档。

原生部署的目录、端口、systemd/Caddy 配置、升级、回滚与排障步骤见 [dsh-native-deploy/README.md](dsh-native-deploy/README.md)。示例中的域名、IP、用户名、密码哈希与密钥均为占位符，实际部署参数只保存在部署机本地运维资料或密钥管理中，不得提交到仓库。

## 约定

- 仓库为组织 public 仓库，默认分支 `main` 受保护，所有改动通过特性分支 PR 合入；不得直接 push 默认分支，不得自行 Approve/合并或自动发布 Release。
- 本仓库当前不包含 Docker 服务或发布镜像；若后续新增 Docker 服务，必须遵守组织 `deployment-conventions.md`（`compose.yaml`、固定 GHCR 镜像 tag、部署只拉取不构建、数据 bind mount、禁止命名卷）并使用组织 GHCR 发布 reusable workflow。
- 组织级规则以 `fei-ai-hub/ai-develop` 为准；同步与合规检查流程见 [AGENTS.md](AGENTS.md)。
