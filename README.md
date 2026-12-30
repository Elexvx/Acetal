<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/acetal-logo-white.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/acetal-logo-black.png" />
    <img alt="Acetal Logo" src="docs/assets/acetal-logo-black.png" width="96" />
  </picture>
</p>

<h1 align="center">Acetal</h1>

<p align="center">
  面向企业级应用与内部平台的可扩展微内核底座<br />
  <code>Umi Max 4.7</code> · <code>React 19</code> · <code>Ant Design 6</code> · <code>Java 25 LTS</code> · <code>Spring Boot 4.1</code> · <code>PostgreSQL 18</code> · <code>MIT</code>
</p>

<p align="center">
  <a href="#核心能力">核心能力</a> ·
  <a href="#技术基线">技术基线</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#验证与质量门禁">验证与质量门禁</a> ·
  <a href="#文档导航">文档导航</a> ·
  <a href="https://github.com/Elexvx/Acetal-Plugins">插件市场</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a>
</p>

Acetal 采用**微内核 + 可选签名插件市场**架构：宿主内仅保留稳定核心能力，其余 29 个扩展插件（AI、支付、对象存储、MFA、Passkey、微信登录、敏感词、本地化、反馈、集群协调等）独立托管于 [`Elexvx/Acetal-Plugins`](https://github.com/Elexvx/Acetal-Plugins)，支持 **Ed25519 目录验签 + SHA-256 包校验**与在线热插拔安装。

默认本地端口：前端 `8010`、后端 `8090`、独立数据库 `acetal`。

## 核心能力

- **权限与导航治理**：基于角色的权限模型（RBAC）与数据范围隔离；服务端版本化菜单树驱动 ProLayout 侧栏，内置菜单受保护，自定义页面通过前端代码注册表解析。
- **认证与安全策略**：集中维护密码规则、限流与验证码策略（PostgreSQL 权威持久化，无进程本地策略缓存）；支持 CAPTCHA、MFA/TOTP、Passkey、邮箱/手机/微信登录插件热插拔接入。
- **可靠事件与审计**：事务性 Outbox 配合虚拟线程租约 worker，支持死信人工重放审批与可配置保留期清理（默认 `ACETAL_AUDIT_RETENTION` 为 365 天）。
- **文件、预览与隔离解析**：统一 BlobStore 流式传输与在线预览；`DOC / DOCX / XLS / XLSX` 解析强制运行于独立隔离网络的 Docker Office Worker，杜绝宿主 JVM 解析风险。
- **八语言国际化**：原生支持简体中文、繁体中文、英语、日语、韩语、法语、西班牙语和德语，支持账号级语言偏好持久化与运行时本地化插件动态覆盖。
- **单文件数据库基线**：全局仅维护 `backend/src/main/resources/db/migration/main.sql` 一份基线脚本，Flyway 自动校验与初始化；插件各自拥有独立的迁移历史表。

## 技术基线

| 层级 | 技术栈 |
| --- | --- |
| 前端 | Umi Max `4.7.20` · Mako · React `19.2.8` · Ant Design `6.6.3` · TypeScript `7.0.2` · pnpm `10.33.0` |
| 后端 | Java `25 LTS` · Spring Boot `4.1.1` · Spotless · PF4J 插件容器 |
| 数据与基础设施 | PostgreSQL `18.6` · Flyway · Docker / Docker Compose v2 · Kubernetes 模板 |
| 运行时要求 | Node.js `>=26.15.1 <27`（含 CVE-2026-143945 与 CVE-2026-111497 修复） |

## 快速开始

### 1. 安装前置运行时（macOS Homebrew）

```sh
brew install node openjdk@25 postgresql@18
export JAVA_HOME="$(brew --prefix openjdk@25)/libexec/openjdk.jdk/Contents/Home"
```

启动前请确保 Docker Engine 与 Docker Compose v2 正在运行（Office Worker 依赖隔离网络容器）。云端 Ubuntu/Debian 开发环境可使用 `ACETAL_CLOUD_DEV=1 bash scripts/cloud-install.sh` 与 `bash scripts/cloud-start.sh`，详见 [云端开发说明](docs/cloud-development.md)。

### 2. 构建并初始化本地环境

```sh
pnpm install
pnpm typecheck
pnpm build
pnpm plugins:build
pnpm test:java

# 首次初始化独立 PostgreSQL 角色/数据库（生成 .runtime/local.json）
PSQL_BIN=/opt/homebrew/opt/postgresql@18/bin/psql node scripts/init-local.mjs

# 首次登录前生成会话密钥（缺少时登录返回 503 secretKeyUnavailable）
node scripts/init-secret-key.mjs
```

### 3. 启动、查看状态与停止

```sh
node scripts/start.mjs
node scripts/status.mjs
node scripts/stop.mjs
```

> 生产构建预览可使用 `ACETAL_WEB_MODE=production node scripts/start.mjs` 验证 `apps/web/dist`。

<details>
<summary><b>引导账号与数据库说明</b></summary>

- 服务首次启动时只创建 `admin` 引导账号，并绑定“管理员”角色；“普通用户”角色为 `SELF` 数据范围且默认关闭注册。
- 随机引导密码保存在本机 `.runtime/local.json` 的 `ACETAL_BOOTSTRAP_PASSWORD`（文件权限 `0600`），**仅限本机查看，严禁提交或发布**。
- 管理员首次登录必须先修改密码；重启不会重设已有账号密码。
- 重建本地开发数据库：`ACETAL_ALLOW_LOCAL_DB_RESET=1 pnpm db:reinitialize`（执行前会先生成 `.runtime/backups/*.dump` 备份，仅操作配置中的 `acetal` 数据库）。
- 完整流程见 [数据库初始化说明](docs/database-initialization.md) 与 [数据库部署角色](docs/database-deployment-roles.md)。

</details>

## 验证与质量门禁

```sh
pnpm check:java-format   # Spotless Java 代码格式检查（宿主 + 插件）
pnpm check:quality       # 命名规范与重复代码检查
pnpm test                # 前端与工具测试
pnpm test:java           # 后端单元测试
pnpm db:schema-smoke     # 只读数据库结构与种子校验
```

> 会改动 fixture 数据的测试（如 `pnpm test:module-packages`、`pnpm test:plugin-data`、`pnpm test:browser`、`scripts/smoke.py`）必须使用显式私有配置与带 QA 标记的专用数据库，见 [QA fixture guard 说明](docs/qa-fixture-guard.md)。

## 文档导航

| 主题 | 文档 |
| --- | --- |
| 框架与目录约束 | [docs/framework-development.md](docs/framework-development.md) · [docs/code-conventions.md](docs/code-conventions.md) |
| 编码规范 | [后端规范](docs/reference/backend-standard.md) · [前端规范](docs/reference/frontend-standard.md) |
| 插件开发与运行 | [docs/plugins.md](docs/plugins.md) · [docs/plugin-initialization.md](docs/plugin-initialization.md) |
| 架构与演进路线 | [docs/architecture.md](docs/architecture.md) · [docs/evolution-plan.md](docs/evolution-plan.md) · [docs/algorithm-baseline.md](docs/algorithm-baseline.md) |
| 生产交付与运维 | [docs/production-readiness.md](docs/production-readiness.md) · [docs/deployment-preflight.md](docs/deployment-preflight.md) · [docs/operations.md](docs/operations.md) · [docs/kubernetes.md](docs/kubernetes.md) |
| 功能专题 | [文件预览](docs/file-preview.md) · [模板中心](docs/template-center.md) · [二次认证](docs/mfa.md) · [敏感词管控](docs/content-policy.md) · [短信投递](docs/sms-delivery.md) · [导航组织](docs/navigation-organization.md) · [账号语言偏好](docs/account-locale.md) |

## 插件生态

可选扩展插件统一维护在 [`Elexvx/Acetal-Plugins`](https://github.com/Elexvx/Acetal-Plugins)，包含安全认证、AI、支付、对象存储、文件网盘、消息通知、运维观测与组织协作 8 大分类共 29 个插件。单机模式下自动发现默认跳过 `cluster-runtime`，仅在启用 `acetal.plugins.cluster-enabled=true` 的多节点部署中使用。

## 参与贡献与社区

- 欢迎通过 [CONTRIBUTING.md](CONTRIBUTING.md) 了解分支、校验与 PR 规范。
- 发现问题或有想法请使用预设的 Issue 模板（Bug 报告 / 功能建议 / 使用提问）。
- 安全漏洞请遵循 [SECURITY.md](SECURITY.md) 私密上报，请勿公开披露。
- 社区行为准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
