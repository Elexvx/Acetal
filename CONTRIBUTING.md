# Contributing to Acetal

感谢参与 **Acetal** 的开发与维护。提交 Pull Request 或 Issue 前，请先阅读以下规范。

## 提交 Issue

- **缺陷报告**：使用 [Bug 报告模板](.github/ISSUE_TEMPLATE/bug_report.yml)，附上复现步骤、环境版本（Node / JDK / PostgreSQL / Docker）以及脱敏后的日志片段。
- **功能建议**：使用 [功能建议模板](.github/ISSUE_TEMPLATE/feature_request.yml)，说明真实业务场景、预期收益和影响范围。
- **使用提问**：使用 [提问模板](.github/ISSUE_TEMPLATE/question.yml)。
- **安全漏洞**：请勿在公开 Issue 中披露漏洞细节，参见 [SECURITY.md](SECURITY.md)。

## 本地开发环境

前置依赖与 [README.md](README.md) 保持一致：

- Node.js `>=26.15.1 <27`
- JDK 25 LTS
- PostgreSQL 18
- pnpm `10.33.0`
- Docker Engine & Docker Compose v2（DOC/DOCX/XLS/XLSX 解析需在隔离的 Office worker 中运行）

## 提交 Pull Request 流程

1. 从 `main` 分支切出特性或修复分支（如 `feat/xxx`、`fix/xxx`、`docs/xxx`、`chore/xxx`）。
2. 保持改动范围聚焦，不混入与本次目标无关的重构或本地缓存文件（`.runtime/`、`target/`、`dist/`、`node_modules/`）。
3. 参考项目编码规范：
   - [后端规范](docs/reference/backend-standard.md)
   - [前端规范](docs/reference/frontend-standard.md)
   - [源码约定](docs/code-conventions.md)
4. 提交前在本地执行相关校验：

```sh
pnpm check:java-format
pnpm check:quality
pnpm typecheck
pnpm test
pnpm test:java
```

5. 使用清晰的 [Conventional Commits](https://www.conventionalcommits.org/) 提交信息，例如：
   - `feat(plugins): support fallback route replacement`
   - `fix(auth): handle expired captcha token cleanly`
   - `docs: add GitHub issue and PR templates`

## 测试与数据安全提醒

- 涉及改动 fixture 数据的测试（如 `pnpm test:module-packages`、`pnpm test:plugin-data`、`pnpm test:browser`、`scripts/smoke.py`）必须使用显式私有配置与带 QA 标记的专用数据库，切勿指向生产库。
- 严禁提交任何密码、Token、私钥、`.env`、`.runtime/`、真实用户数据或本机绝对路径。

## 代码审查与合并

- PR 需通过 CI 检查且无明显隐私/安全风险。
- 涉及数据库基线（`backend/src/main/resources/db/migration/main.sql`）、权限模型或插件契约的改动，请在 PR 描述中重点说明影响与验证方式。
