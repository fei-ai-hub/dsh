# dsh

DSH（DeepSeek Harness）插件与原生部署资料仓库。项目级 AI 协作约定见 [AGENTS.md](AGENTS.md)。

## 目录

| 路径 | 说明 |
| --- | --- |
| `plugins/im-push-bridge/` | DSH 插件 `@fei-ai-hub/dsh-im-push-bridge`：把文本推送到已接入 DSH-IM 的聊天，提供 `/api/dsh-im-push/send`、`/api/dsh-im-push/chats`、模型工具 `im_push_bridge_send`，配置页按渠道分类回显所有已接入机器人和目标并保留别名编辑 |
| `plugins/notify-hub/` | DSH 插件 `@fei-ai-hub/dsh-notify-hub`：提供 `notify_hub_send`、`notify_hub_channels` 模型工具（支持 `alias`）、多发送密钥配置页与自动回显应用/路由、可选本地 HTTP 发送路由 `POST /api/dsh-notify-hub/send` |
| `dsh-native-deploy/` | 原生 DSH（systemd + Caddy，非 Docker）部署手册、代理 helper、systemd/Caddy/DNS 示例 |
| `scripts/` | 插件版本校验/更新、发布 PR 校验、release notes、npm 包检查与 release CI 门禁脚本 |

## 文档

- [plugins/im-push-bridge/README.md](plugins/im-push-bridge/README.md) / [docs/DETAIL.md](plugins/im-push-bridge/docs/DETAIL.md)
- [plugins/notify-hub/README.md](plugins/notify-hub/README.md) / [docs/DETAIL.md](plugins/notify-hub/docs/DETAIL.md)
- [dsh-native-deploy/README.md](dsh-native-deploy/README.md)

## 安装插件

```bash
dsh plugin --profile web add @fei-ai-hub/dsh-im-push-bridge
dsh plugin --profile web add @fei-ai-hub/dsh-notify-hub
```

## 开发与测试

目标运行环境为 `@deepseek-ai/dsh@0.3.0-rc.4`；插件 Node 版本范围与 DSH 一致（`^24.22.3 || >=26.13.1`），CI 固定使用 Node `26.15.1`（当前已验证组合包含 pnpm `12.30.1`）。

```bash
cd plugins/im-push-bridge && npm ci && npm test
cd plugins/notify-hub && npm ci && npm test
python3 -m unittest discover -s scripts -p 'test_*.py'
```

`im-push-bridge` 强依赖 `@xmanrui/dsh-im` 提供的 `dshIm` 服务；`notify-hub` 只使用 notify-hub 发送密钥（`X-API-Key`），不接触管理员密钥或渠道配置；其可选本地 HTTP 发送路由使用独立的本地调用密钥鉴权并默认仅允许回环来源。配置项与安全边界见各插件文档。

## CI

每个插件有独立 CI workflow，必需检查名分别为 `im-push-bridge`、`notify-hub`：

- `.github/workflows/im-push-bridge-ci.yml`
- `.github/workflows/notify-hub-ci.yml`

`main` push 仅在对应插件目录、共享发布脚本或自身 workflow 变更时触发；PR 时两个 workflow 都会启动，但只有本插件目录/共享脚本/自身 workflow 变更时才执行 `npm ci`、`npm audit --audit-level=high`、`npm test`、`npm pack --dry-run` 包内容校验与发布脚本测试，未变更时检查直接通过，保证分支保护必需检查始终上报。

## 插件版本发布

每个插件独立发布为 npm 公共包和 GitHub Release，不发布容器镜像：

| 插件 | npm 包名 | 版本来源 | Tag | Release PR 分支/标题 |
| --- | --- | --- | --- | --- |
| `im-push-bridge` | `@fei-ai-hub/dsh-im-push-bridge` | `plugins/im-push-bridge/package.json` | `im-push-bridge-vX.Y.Z` | `release/im-push-bridge/vX.Y.Z` / `chore(release): im-push-bridge vX.Y.Z` |
| `notify-hub` | `@fei-ai-hub/dsh-notify-hub` | `plugins/notify-hub/package.json` | `notify-hub-vX.Y.Z` | `release/notify-hub/vX.Y.Z` / `chore(release): notify-hub vX.Y.Z` |

发布流程（必须收到用户/维护者明确发布指令后才能执行）：

1. 触发版本 PR workflow：
   ```bash
   gh workflow run bump-version.yml --ref main \
     -f plugin=im-push-bridge -f version=v0.2.0
   ```
   该 workflow 使用组织级 `fei-ai-hub-release-bot` 更新插件 `package.json`、`README.md` 与 `package-lock.json` 版本声明，创建带 `release` 标签的发布 PR；不会自动 Approve、合并或打 tag。
2. 发布 PR 经人工审查、Approve 并以 Rebase and merge 合并，且 `main` CI 必需检查通过。
3. `auto-tag-<plugin>.yml` 校验合并 PR 元数据、版本声明和插件 CI，创建 annotated tag `<plugin>-vX.Y.Z`，并触发 `<plugin>-release.yml`。
4. `<plugin>-release.yml` 校验 tag 为远端稳定 annotated tag、指向 `main` 提交、版本声明一致、该提交 CI 通过后，幂等创建非 draft、非 prerelease 的 GitHub Release，notes 按 `<plugin> vX.Y.Z` 格式生成。
5. 同一 release workflow 的 `publish` job 在 GitHub Release 创建后使用 npm Trusted Publishing（OIDC，`id-token: write`）执行 `npm publish --access public`，不使用 `NPM_TOKEN` 或 `--otp`；发布前校验版本声明与 `npm pack` 内容，发布后查询 npm registry 确认 `name@version` 已上线；若该版本已存在则幂等跳过。

### npm 首次发布准备

- `package.json` 使用组织 scope `@fei-ai-hub`，设置 `publishConfig.access: "public"`，`license` 为 MIT，`repository.url` 必须与 `https://github.com/fei-ai-hub/dsh.git` 精确匹配，供 Trusted Publishing 校验。
- npm 当前新 2FA 设置使用 passkey/security key，不再提供 TOTP 二维码扫码；执行首次发布或管理 npm 账号需使用 passkey/security key。
- Trusted Publishing 要求 npm 包已存在，因此首次发布采用一次性人工引导：用有 `@fei-ai-hub` 发布权限的账号手动发布一次（方案 A），然后为每个包在 npmjs.com 配置 Trusted Publisher：
  - Provider：GitHub Actions
  - Organization：`fei-ai-hub`
  - Repository：`dsh`
  - Workflow：`im-push-bridge-release.yml` / `notify-hub-release.yml`
  - Environment：`release`
  - Allowed actions：允许直接 `npm publish`
- 新建的 Trusted Publisher 配置需在 2 天内完成一次成功的 OIDC 发布验证；之后由 release workflow 发布后续版本，并建议在 npm 包设置中关闭传统 token 发布。
- 当前插件版本为 `v0.1.0`，首个自动发布 PR 使用 `v0.2.0`。

禁止自动发布 Release 或 npm 包；普通 PR 或普通 push 不会创建 tag、GitHub Release 或 npm 发布；已发布 tag 不得移动、删除或重打，发布错误时使用下一个 PATCH 版本。

## 安全与约定

- 项目使用 MIT 协议，见根目录 `LICENSE` 与各插件目录内 `LICENSE`。
- 原生部署参数、示例域名/IP/用户名/密码哈希与密钥均为占位符，实际部署参数只保存在部署机本地运维资料或密钥管理中，不得提交到仓库；详细步骤见 [dsh-native-deploy/README.md](dsh-native-deploy/README.md)。
- 仓库为组织 public 仓库，`main` 启用分支保护：禁止直接 push/force push/删除，管理员同样受限；PR 必须基于最新 `main`、解决会话、通过必需检查 `im-push-bridge` 与 `notify-hub` 并取得 1 次人工 Approve，只允许 Rebase and merge；插件 tag 规则集禁止删除/移动 `<plugin>-v*` 标签。
- 不得直接操作 `main`，不得自行 Approve/合并或自动发布 Release/npm 包；普通提交/PR 使用组织 coding-bot 身份，`.github/workflows/**` 敏感路径由有 `Workflows` 权限的维护者提交/推送、coding-bot 创建 PR 并强制人工审批。
- 本仓库当前不包含 Docker 服务或发布镜像；若后续新增 Docker 服务，必须遵守组织 `deployment-conventions.md`（`compose.yaml`、固定 GHCR 镜像 tag、部署只拉取不构建、数据 bind mount、禁止命名卷）并使用组织 GHCR 发布 reusable workflow。
- 组织级规则以 `fei-ai-hub/ai-develop` 为准；同步与合规检查流程及已确认例外见 [AGENTS.md](AGENTS.md)。
