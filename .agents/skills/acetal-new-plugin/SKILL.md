---
name: acetal-new-plugin
description: Build, isolate, package, and verify an optional external PF4J extension plugin (.acetal-plugin.zip) under plugins/.
---

# Build an External PF4J Plugin on Acetal

Use this skill when creating or modifying an optional extension plugin (installable via Marketplace / `.acetal-plugin.zip`) rather than a statically built-in business module.

## Reference Implementation

- Reference plugin: `plugins/captcha/`
- SDK & examples: `plugins/sdk/` (`examples/runtime-observer`, `examples/verification-debugger`)
- Contract docs: `docs/plugins.md`, `docs/plugin-initialization.md`, `docs/framework-development.md`

## Step-by-Step Checklist

1. **Scaffold Structure (`plugins/<id>/`)**:
   - `plugin.json` — declare `id`, `version`, `dependencies`, `permissions` (plus `securitySubpageRule` if adding a security subpage), and frontend/backend entry metadata.
   - `backend/pom.xml` + `backend/src/main/java/com/acetal/plugin/<id>/...` — depend only on `framework/` contracts, **never** `backend/target/classes`.
   - `frontend/` — kebab-case `.ts`/`.tsx` files using `@acetal/plugin-sdk`.
   - `migrations/` (optional) — single final initialization SQL (`V1__<id>_init.sql`) + `initialization.json` checksums.

2. **Enforce Isolation**:
   - Every controller carries `@ModuleEndpoint("<id>")` matching `plugin.json`.
   - Any reference to `com.acetal.platform.{identity,dictionaries,notifications}.api.*` is listed in `plugin.json` `dependencies`.
   - Package names do not collide with host or other plugins.

3. **Build & Verify**:
   - `pnpm test:module-boundaries` (runs `scripts/plugin_boundaries.py` & `module-boundaries-smoke.py`)
   - `pnpm plugins:typecheck`
   - `pnpm plugins:build`
   - `pnpm test:module-packages`
   - `pnpm agent:l1`
