# Acetal Agent Guide

Acetal is an open-source, Agent-Ready enterprise application foundation. High-risk platform capabilities (authentication, RBAC/scoped permissions, users/roles, navigation, audit, dictionaries, files, site branding, and PF4J plugin runtime) are built in and verified; coding agents should build business logic on top of this foundation without rebuilding core infrastructure or drifting from repo conventions.

## Toolchain (Canonical)

- **Node.js**: `>=26.15.1 <27` (`pnpm@10.33.0`)
- **Java / Backend**: JDK `25`, Spring Boot `4.1.1`, PF4J `3.16.0` (default `127.0.0.1:8090`)
- **Frontend**: Umi Max `4.7.20`, Mako, React `19.2.8`, Ant Design `6.6.3`, TypeScript `7.0.2` (default `127.0.0.1:8010`)
- **Database**: PostgreSQL `18` (`127.0.0.1:5432/acetal`)

## Repository Map

- `framework/` — Public Java SDK & platform contracts (`platform-contracts`, `plugin-sdk`, `plugin-build`, `payment-sdk`, `storage-sdk`). Read `framework/AGENTS.md`.
- `backend/` — Spring Boot host + 5 statically compiled core modules (`authenticationconsole`, `directory`, `navigationconsole`, `profileconsole`, `siteconsole` under `com.acetal.plugins.*`) + business modules (`com.acetal.platform.<domain>`, reference: `ledger`). Read `backend/AGENTS.md`.
- `apps/web/` — Umi Max + React 19 frontend; features live in `apps/web/src/features/<domain>/` and register via `apps/web/src/app/dashboard-modules.tsx` and `apps/web/src/platform/modules/catalog.ts`. Read `apps/web/AGENTS.md`.
- `plugins/` — External optional PF4J extension plugins (`captcha/`) and plugin SDK (`sdk/`). Core modules are **never** packaged as PF4J zips. Read `plugins/AGENTS.md`.
- `docs/` — Architecture & contracts. Start at `docs/AGENT_INDEX.md` instead of scanning all docs.

## Load Rules & Skills First

Before writing code, load the relevant rule or workflow skill:

- **Domain rules**:
  - `.agents/rules/backend-architecture.md`
  - `.agents/rules/frontend-design-system.md`
  - `.agents/rules/plugin-isolation.md`
- **Task skills**:
  - `.agents/skills/acetal-new-business-module/SKILL.md` — Build a new business CRUD module on Acetal
  - `.agents/skills/acetal-new-plugin/SKILL.md` — Build & package an external PF4J extension plugin
  - `.agents/skills/acetal-verify-and-accept/SKILL.md` — Run tiered verification (L1/L2/L3) & acceptance
  - `.agents/skills/acetal-quickstart/SKILL.md` — Bootstrap & verify a local Acetal instance

## Local & Cloud Workflows

- **Local fast restart** (pre-built artifacts): `bash dev.sh restart --no-office-worker`
- **Local data-preserving rebuild**: `bash dev.sh refresh --installed-only --no-office-worker`
- **Local clean-slate reset**: `bash dev.sh rebuild --no-office-worker`
- **Health check**: `pnpm status` (requires HTTP 200 from backend and web)
- **Cloud VM (disposable Ubuntu/Debian only)**: `ACETAL_CLOUD_DEV=1 bash scripts/cloud-install.sh`, `bash scripts/cloud-start.sh`, `bash scripts/cloud-check.sh`, `bash scripts/cloud-stop.sh` (`source scripts/cloud-env.sh` before manual commands).

## Tiered Verification Commands

- **L1 (fast static, boundaries, types, React & comment gates)**: `pnpm agent:l1`
- **L2 (L1 + all unit tests + Java format)**: `pnpm agent:l2`
- **L3 (runtime status + schema smoke + plugin packages + web build)**: `pnpm agent:l3`

## Non-Negotiable Red Lines

1. **Single global schema**: Global DB schema lives solely in `backend/src/main/resources/db/migration/main.sql`. Never add historical global migrations or `db/upgrade/`. Preserve applied Flyway/plugin SQL checksums.
2. **Core vs plugin boundary**: Keep public contracts in `framework/`; plugin builds must never depend on `backend/target/classes`.
3. **Bilingual core comments**: Every file in `docs/core-file-inventory.json` requires matching concise Chinese and English responsibility comments (`pnpm check:core-comments`).
4. **Runtime & fixture hygiene**: Put temporary reports/logs/screenshots in `.runtime/`, never in `docs/` or repo root. Do not commit `.runtime/` or secrets. Preserve `.runtime/local.json`, DB backups, active uploads, the 20-row sensitive-word baseline, and retained test files (`preview-source.doc`, `preview-source.docx`, `preview-test.txt`, `preview-test.md`, `preview-long.txt`, `lumira-quota-chunk-boundary-20260929.txt`, `lumira-quota-ui-20260928-181851.txt`).
5. **Honest acceptance**: Build/HTTP checks are not UI acceptance; never report skipped Office or browser checks as passed.
