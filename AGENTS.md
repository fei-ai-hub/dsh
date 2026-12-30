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
  - `plugins/im-push-bridge/`：DSH 插件 `@fei-ai-hub/dsh-im-push-bridge`，在 DSH WebServer 注册 `/api/dsh-im-push/send`、`/api/dsh-im-push/chats`、`/api/dsh-im-push/test`（Plugins 页“测试发送”按钮），并注册模型工具 `im_push_bridge_send`；配置页按渠道分类回显所有已接入机器人和目标并保留别名编辑，依赖 `@xmanrui/dsh-im` 提供的 `dshIm` 投递服务；文档见 `plugins/im-push-bridge/README.md`、`docs/DETAIL.md`。
  - `plugins/notify-hub/`：DSH 插件 `@fei-ai-hub/dsh-notify-hub`，适配 notify-hub v0.15.0+ `GET /api/v1/send/context`，提供 `notify_hub_send`、`notify_hub_channels` 模型工具（支持 `alias` 选择密钥）、多发送密钥及其别名的 Plugins 配置页、保存后自动回显应用/路由、可选上下文路由 `GET /api/dsh-notify-hub/context`，以及基于独立 `localSecret` 且默认仅回环来源的可选本地 HTTP 发送路由 `POST /api/dsh-notify-hub/send`；文档见 `plugins/notify-hub/README.md`、`docs/DETAIL.md`。
  - `dsh-native-deploy/`：原生 DSH（非 Docker）部署操作手册、`native-helper/` 代理与自动登录 helper、systemd/Caddy 示例。
  - `scripts/`：插件版本与 npm 元数据校验、版本号更新、发布 PR 校验、release notes 生成、`npm pack` 内容检查与 release CI 门禁脚本。
- 目标运行环境：`@deepseek-ai/dsh@0.3.0-rc.4`；已验证 Node `v26.15.1`、pnpm `12.30.1`。插件 Node 版本范围与 DSH 一致（`^24.22.3 || >=26.13.1`）；CI 固定使用 Node `26.15.1`。两个插件与 `dsh-native-deploy/native-helper/` 均提交 `package-lock.json`，升级依赖或 DSH 版本时需固定版本并同步文档。

## 开发命令

```bash
cd plugins/im-push-bridge && npm ci && npm test   # im-push-bridge 冒烟测试
cd plugins/notify-hub && npm ci && npm test       # notify-hub 冒烟测试
python3 -m unittest discover -s scripts -p 'test_*.py'  # 发布脚本单元测试
```

- npm 包内容校验：在插件目录执行 `npm pack --dry-run --json > /tmp/npm-pack.json`，再执行 `python3 ../../scripts/check_npm_pack.py --plugin <plugin> --pack-json /tmp/npm-pack.json`。
- `dsh-native-deploy/native-helper/` 依赖安装：`cd dsh-native-deploy/native-helper && npm ci --omit=dev`。
- 修复 bug 时先补能复现问题的测试。
- 不提交 `node_modules/`、日志、`.env`、凭据文件、备份文件或测试生成的临时产物。

## 安全约定

- 插件配置中的 `secret`、`keys[].key`、`localSecret` 为只写敏感字段（`role('secret')` / `.volatile()`），页面不得回显已保存值，日志、错误信息和测试输出不得包含真实密钥或密钥原文。
- `im-push-bridge` 默认仅接受回环来源（`allowRemote: false`），请求体上限默认 64 KiB，密钥至少 16 字符；鉴权使用常量时间比较；不要把密钥写入公开配置文件或仓库。
- `notify-hub` 插件只使用发送密钥（支持多别名，密钥为 `keys[].key` 只写 `.role('secret')` 字段，整个 `keys` 数组 volatile），不接触管理员密钥或渠道配置；`notify_hub_send` 不暴露、不发送 `channels` 字段；旧单 `sendKey` 配置和旧 `/send/channels` 接口不再兼容。本地 HTTP 发送路由 `POST /api/dsh-notify-hub/send` 使用独立的只写 `localSecret`（至少 16 字符）鉴权，默认 `allowRemote: false` 仅允许回环来源，请求体上限 1 MiB；不得复用 notify-hub 发送密钥作为本地调用密钥，也不得把本地调用密钥写入文档或仓库。
- 文档与示例保持脱敏：只使用保留域名（`example.com` 等）、文档专用 IP（`192.0.2.0/24`、`198.51.100.0/24`、`203.0.113.0/24`）、`127.0.0.1`/`localhost` 或明确占位符；不得包含真实密钥、Token、密码、账号、真实域名/IP/主机名或生产数据。
- 原生部署只监听 `127.0.0.1`；systemd unit 不保存 API Key 等敏感值；`DSH_HOME/.credentials.yaml`、状态日志和备份保持受限权限且不提交仓库。
- npm 发布只使用 Trusted Publishing（GitHub Actions OIDC，`id-token: write`），不在仓库、workflow、日志或聊天中保存或输出 `NPM_TOKEN`、npm passkey/security key、TOTP 或 recovery code；不得在 workflow 中使用 `--otp` 或长期 npm token。

## CI 与版本发布

- CI 按插件独立：`.github/workflows/im-push-bridge-ci.yml` 与 `.github/workflows/notify-hub-ci.yml`，必需检查名分别为 `im-push-bridge`、`notify-hub`。`main` push 仅在对应插件目录（或共享发布脚本/自身 workflow）变更时触发；PR 时两个 workflow 都会启动做内部路径检测，仅本插件目录（或共享脚本/workflow）变更时执行依赖安装、`npm audit --audit-level=high`、`npm pack` 内容校验、`npm test` 和发布脚本测试，未变更时检查仍返回成功以配合分支保护必需检查。
- npm 包名与元数据：两个插件分别发布为 `@fei-ai-hub/dsh-im-push-bridge`、`@fei-ai-hub/dsh-notify-hub`（组织 scope，MIT 协议，`publishConfig.access: "public"`，`repository.url` 为 `git+https://github.com/fei-ai-hub/dsh.git` 且 `repository.directory` 指向 `plugins/<plugin>`，`keywords` 包含 `dsh-plugin`、`deepseek-harness`）。不得改回 `@local/...` 或设置 `private: true`。
- 插件版本来源为 `plugins/<plugin>/package.json` 的 `version`，插件 `README.md` 必须保留唯一一行 ``当前版本：`vX.Y.Z`。``，`package-lock.json` 根包 `name`/`version` 必须一致。`scripts/check_plugin_version.py --plugin <plugin> --version vX.Y.Z` 校验 npm 元数据、package.json、README.md、package-lock.json；`scripts/bump_plugin_version.py` 原子更新这三个文件并校验，失败回滚。
- 每个插件独立发布，采用 **特殊发布 PR + tag 驱动** 流程：
  - 手动触发 `bump-version` workflow（`gh workflow run bump-version.yml --ref main -f plugin=<plugin> -f version=vX.Y.Z`）由组织级 `fei-ai-hub-release-bot` 更新版本声明并创建 `release/<plugin>/vX.Y.Z` 分支、带 `release` 标签、标题为 `chore(release): <plugin> vX.Y.Z` 的发布 PR；workflow 不 Approve、不合并、不打 tag。
  - 发布 PR 经人工审查/Approve 并以 Rebase and merge 合并且 `main` CI 全部通过后，`auto-tag-<plugin>.yml` 校验合并 PR 元数据、版本声明和该提交的插件 CI 必需 job，创建 annotated tag `<plugin>-vX.Y.Z` 并显式 `workflow_dispatch --ref <plugin>-vX.Y.Z` 触发 `<plugin>-release.yml`。
  - `<plugin>-release.yml` 校验 annotated tag 存在于远端、稳定 semver、指向 `main` 提交、版本声明一致、该提交插件 CI 必需 job 成功（未完成时有界等待、失败停止），通过后幂等确保非 draft、非 prerelease 的 GitHub Release 存在，标题为 `<plugin> vX.Y.Z`，notes 首行为 `## <plugin> vX.Y.Z`。
  - `publish` job 依赖 `verify` 与 `release`，运行在 `release` environment，仅授予 `contents: read` + `id-token: write`，使用 npm Trusted Publishing（OIDC）执行 `npm publish --access public`；发布前执行 `check_plugin_version.py` 与 `check_npm_pack.py`，发布后查询 npm registry 确认版本上线；若版本已存在则幂等跳过。不发布容器镜像，不使用 `NPM_TOKEN` 或 `--otp`。
  - 已发布 tag 不可移动、删除或重打；发布错误用下一个 PATCH 版本修正。
- **禁止自动发布 Release 或 npm 包**：未收到用户/维护者明确发布指令前，不得触发 `bump-version` workflow、不得创建发布 PR、不得创建或推送 `<plugin>-vX.Y.Z` tag，也不得创建或发布 GitHub Release、不得执行 `npm publish` 或自动执行版本号升级提交；完成开发/修复后应停在 PR/默认分支并等待指令。普通 PR/push 不得触发 tag、Release 或 npm 包发布；非发布 PR 修改 `package.json` 触发 auto-tag 时必须失败且不创建 tag。
- npm 端发布准备（已选方案 A）：Trusted Publishing 要求 npm 包已存在，首次发布前需由有 `@fei-ai-hub` 发布权限的账号手动完成一次 npm 发布（使用 passkey/security key 或临时最小权限凭据），然后在 npmjs.com 为每个包配置 Trusted Publisher（GitHub Actions / `fei-ai-hub` / `dsh` / workflow `im-push-bridge-release.yml` 或 `notify-hub-release.yml` / environment `release` / 允许直接 `npm publish`）；新建 Trusted Publisher 配置需在 2 天内完成一次成功的 OIDC 发布验证。当前插件版本 `v0.1.0`，首个自动发布 PR 使用 `v0.2.0`。
- `.github/workflows/**` 是敏感路径：按组织例外由有 `Workflows` 权限的维护者提交/推送，可由 coding-bot 创建 PR，强制人工审批且不自动合并；不得为 coding-bot 增加 `Workflows` 权限。

## 分支与合并约定

- 默认分支 `main` 启用分支保护：禁止直接 push、force push 和删除，管理员同样受限；PR 必须基于最新 `main`、解决所有会话、通过必需检查 `im-push-bridge` 与 `notify-hub` 并取得至少 1 次人工 Approve；只允许 Rebase and merge。插件标签 `<plugin>-v*` 配置 tag 规则集禁止删除和移动。
- Agent 不得自行 Approve 或合并 PR，除非用户明确授权并符合分支保护规则。
- 提交信息使用 Conventional Commits（如 `feat:`、`fix:`、`docs:`、`ci:`、`chore:`）。
- public 仓库普通提交与 PR 使用组织代码提交 Bot `fei-ai-hub-coding-bot` 的本地封装脚本（`with-coding-bot`）；默认提交身份为 `opencode[bot]` + Bot noreply 邮箱，PR 内所有 commit 的 author/committer 必须与 PR 创建者一致。`.github/workflows/**` 等敏感路径按上文例外处理。不得使用个人或其他 `gh` 账号/凭据，除非取得用户当次明确审批。
- 不得使用 `latest` 或省略 tag 的容器/工作流发布逻辑；当前仅发布插件 GitHub Release 与 npm 公共包，不发布镜像。

## 部署与合规说明

- 当前仓库不包含 Docker 服务，因此组织 Docker Compose / 固定镜像 tag / GHCR 拉取部署 / 禁止命名卷等规约暂不直接适用于现有目录内容。`dsh-native-deploy/` 是按设计保留的 systemd + Caddy 原生部署方案（非容器）；手册中提到的旧 Docker 部署是外部遗留实例，不在本仓库管理，不迁移、不修改、不停止。
- 若后续新增 Docker 服务或镜像发布，必须遵守 `deployment-conventions.md`：只用 `compose.yaml`、镜像固定稳定版本 tag（禁止 `latest` 或省略 tag）、部署节点只从 GHCR 拉取且禁止源码构建、持久化数据 bind mount 到宿主机固定目录（禁止命名卷）、发布使用组织 reusable workflow `fei-ai-hub/.github/.github/workflows/ghcr-publish.yml@main`。
- 原生部署只从手册规定的固定版本安装：升级时显式修改 `@deepseek-ai/dsh@<version>` 和 `DSH_VERSION`，核对 Node 版本要求，按 `dsh-native-deploy/README.md` 备份、重启、验证与回滚；升级/回滚后更新部署手册。
- 已确认/记录的项目级规约例外与适配：
  - npm 发布采用组织 scope 包名 `@fei-ai-hub/dsh-im-push-bridge`、`@fei-ai-hub/dsh-notify-hub`（简化名称，不带 `-plugin` 后缀），MIT 协议；通过 Trusted Publishing（OIDC）发布，不保存 `NPM_TOKEN`，不使用 OTP。
  - 首次 npm 发布采用人工引导方案 A（npm 要求包已存在后才能配置 Trusted Publisher），随后由 tag 驱动的 release workflow 的 `publish` job 发布后续版本；当前无已发布 npm 版本，首个自动发布版本为 `v0.2.0`。
  - Node 版本使用 `26.15.1` 而非组织新项目建议的 Node 22 LTS：`@deepseek-ai/dsh@0.3.0-rc.4` 的 npm `engines` 要求 `^24.22.3 || >=26.13.1`，Node 22 不兼容；`26.15.1` 为当前验证组合。
  - 多插件发布适配：tag 为 `<plugin>-vX.Y.Z`，发布 PR 分支/标题为 `release/<plugin>/vX.Y.Z` / `chore(release): <plugin> vX.Y.Z`，release workflow 按插件独立触发；Release notes 保留完整 commit 列表与 compare 链接，因不发布镜像，末行提供 npm 包名与 `dsh plugin --profile web add ...` 安装命令。
  - 当前尚未建立根目录 `Makefile`；插件构建/依赖管理使用各自 `package.json` + `package-lock.json`，测试与 CI 命令见上。后续变更 CI/发布流程需同步更新本文件与 `README.md`。
