# Acetal Plugins (`plugins/`)

Read `.agents/rules/plugin-isolation.md` and `.agents/skills/acetal-new-plugin/SKILL.md` before creating or modifying plugins.

## Current Scope

All permanent L0 core modules are statically compiled into `backend/` and `apps/web/` (`plugins/module-tiers.json` has `"platformCore": []` and `plugins/approved-graph.json` locks `"plugins": []`).

This directory contains only:
- `plugins/sdk/` — External plugin SDK, frontend helpers, and reference examples (`runtime-observer`, `verification-debugger`).
- `plugins/<id>/` — Optional external extension plugins (currently `captcha/`), packaged as `.acetal-plugin.zip` and managed via the Marketplace ("平台模块").

## Hard Rules

1. **Strict isolation**: Plugins must compile only against `framework/` public contracts and declared public host APIs—**never** against `backend/target/classes` or private host/plugin packages (enforced by `scripts/plugin_boundaries.py`).
2. **Declared dependencies**: Any use of `com.acetal.platform.{identity,dictionaries,notifications}.api.*` must be declared in `plugin.json` `dependencies`.
3. **Endpoint ownership**: Every plugin controller must carry `@ModuleEndpoint("<pluginId>")` matching its `plugin.json` `id`.
4. **Independent migrations**: Plugin SQL files live in `plugins/<id>/migrations/` using Flyway naming (`V1__init.sql`), with checksums preserved in `initialization.json`. Never rewrite applied migration history.
5. **Permissions**: Declare plugin permissions strictly in `plugin.json` (use `securitySubpageRule` for security subpages gated on `platform:security:access`).

## Verification

- `pnpm test:module-boundaries`
- `pnpm plugins:typecheck`
- `pnpm plugins:build`
- `pnpm test:module-packages`
