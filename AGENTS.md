# dsh 项目 AI 协作约定

本文件补充组织规约，优先级低于 `fei-ai-hub/ai-develop` 中的组织级约定。

## 会话启动

- 每次新会话或新任务开始时执行 `~/.config/opencode/sync-skills.sh`，同步组织技能和文档；同步失败必须报告，不得静默跳过。
- 同步后对照同步下来的组织规约（`docs/*.md`）检查本项目是否满足；发现不符合项必须明确报告并按规约修正/对齐，或在 `README.md` / `AGENTS.md` 中记录经确认的例外，不得静默忽略。
- 修改共享技能仓库 `fei-ai-hub/ai-develop` 前必须取得用户明确确认。

## 项目概览

- 仓库：`fei-ai-hub/dsh`，默认分支 `main`（public 仓库）。
- 本项目是 DSH（DeepSeek Harness）插件集合与原生部署资料仓库，不是独立 HTTP 服务，当前没有 `Dockerfile`、`compose.yaml` 或 GHCR 镜像。
- 目录：
  - `plugins/im-push-bridge/`：DSH 插件 `@local/im-push-bridge`，在 DSH WebServer 注册 `/api/dsh-im-push/send`、`/api/dsh-im-push/chats`，依赖 `@xmanrui/dsh-im` 提供的 `dshIm` 投递服务；文档见 `plugins/im-push-bridge/README.md`、`docs/DETAIL.md`。
  - `plugins/notify-hub/`：DSH 插件 `@local/notify-hub`，提供 `notify_hub_send`、`notify_hub_channels` 模型工具、Plugins 配置页与可选检查路由 `GET /api/dsh-notify-hub/channels`；文档见 `plugins/notify-hub/README.md`、`docs/DETAIL.md`。
  - `dsh-native-deploy/`：原生 DSH（非 Docker）部署操作手册、`native-helper/` 代理与自动登录 helper、systemd/Caddy 示例。
- 目标运行环境：`@deepseek-ai/dsh@0.3.0-rc.4`；已验证 Node `v26.15.1`、pnpm `12.30.1`。`dsh-native-deploy/native-helper/package-lock.json` 已提交，升级依赖或 DSH 版本时需固定版本并同步文档。

## 开发命令

```bash
node plugins/im-push-bridge/test/smoke.mjs          # im-push-bridge 冒烟测试
cd plugins/notify-hub && npm test                   # notify-hub 冒烟测试
```

- `dsh-native-deploy/native-helper/` 依赖安装：`cd dsh-native-deploy/native-helper && npm ci --omit=dev`。
- 修复 bug 时先补能复现问题的测试。
- 不提交 `node_modules/`、日志、`.env`、凭据文件、备份文件或测试生成的临时产物。

## 安全约定

- 插件配置中的 `secret`、`sendKey` 为只写敏感字段（`role('secret')` / `.volatile()`），页面不得回显已保存值，日志、错误信息和测试输出不得包含真实密钥或密钥原文。
- `im-push-bridge` 默认仅接受回环来源（`allowRemote: false`），请求体上限默认 64 KiB，密钥至少 16 字符；鉴权使用常量时间比较；不要把密钥写入公开配置文件或仓库。
- `notify-hub` 插件只使用发送密钥，不接触管理员密钥或渠道配置；`notify_hub_send` 不暴露、不发送 `channels` 字段。
- 文档与示例保持脱敏：只使用保留域名（`example.com` 等）、文档专用 IP（`192.0.2.0/24`、`198.51.100.0/24`、`203.0.113.0/24`）、`127.0.0.1`/`localhost` 或明确占位符；不得包含真实密钥、Token、密码、账号、真实域名/IP/主机名或生产数据。
- 原生部署只监听 `127.0.0.1`；systemd unit 不保存 API Key 等敏感值；`DSH_HOME/.credentials.yaml`、状态日志和备份保持受限权限且不提交仓库。

## 分支与合并约定

- 默认分支 `main` 受保护：不得直接 push、force push 或删除；所有改动从默认分支切出 `feat/...`、`fix/...`、`docs/...` 等分支并通过 PR 合入。
- PR 必须保持基于最新 `main` 并通过仓库必需 CI 检查（如已配置），由维护者或授权流程合并；Agent 不得自行 Approve 或合并，除非用户明确授权并符合组织规则。
- 提交信息使用 Conventional Commits（如 `feat:`、`fix:`、`docs:`、`ci:`、`chore:`）。
- public 仓库提交与 PR 使用组织代码提交 Bot `fei-ai-hub-coding-bot` 的本地封装脚本（`with-coding-bot`）；默认提交身份为 `opencode[bot]` + Bot noreply 邮箱，PR 内所有 commit 的 author/committer 必须与 PR 创建者一致。不得使用个人或其他 `gh` 账号/凭据，除非取得用户当次明确审批。
- 不得自动创建或推送版本 tag、GitHub Release、发布版本号升级提交；当前仓库尚未配置发布流程，收到明确发布指令并补齐流程后再按 `release-conventions.md` 执行。

## 部署与合规说明

- 当前仓库不包含 Docker 服务，因此组织 Docker Compose / 固定镜像 tag / GHCR 拉取部署 / 禁止命名卷等规约暂不直接适用于现有目录内容。`dsh-native-deploy/` 是按设计保留的 systemd + Caddy 原生部署方案（非容器）；手册中提到的旧 Docker 部署是外部遗留实例，不在本仓库管理，不迁移、不修改、不停止。
- 若后续新增 Docker 服务或镜像发布，必须遵守 `deployment-conventions.md`：只用 `compose.yaml`、镜像固定稳定版本 tag（禁止 `latest` 或省略 tag）、部署节点只从 GHCR 拉取且禁止源码构建、持久化数据 bind mount 到宿主机固定目录（禁止命名卷）、发布使用组织 reusable workflow `fei-ai-hub/.github/.github/workflows/ghcr-publish.yml@main`。
- 原生部署只从手册规定的固定版本安装：升级时显式修改 `@deepseek-ai/dsh@<version>` 和 `DSH_VERSION`，核对 Node 版本要求，按 `dsh-native-deploy/README.md` 备份、重启、验证与回滚；升级/回滚后更新部署手册。
- 当前已知尚未对齐项：根目录暂无 `Makefile`、`.github/workflows/ci.yml` 与插件 lockfile；插件运行环境文档已验证 Node `v26.15.1`（高于组织新项目建议的 Node 22 LTS），升级前需确认兼容性。后续补齐 CI 或构建脚本时需同步更新本文件与 `README.md`。
