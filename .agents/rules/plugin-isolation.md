# Plugin Isolation Rules

1. **Core vs Extension Boundary**:
   - Permanent L0 core modules are statically compiled in `backend/` and `apps/web/`. `plugins/module-tiers.json` keeps `"platformCore": []` and `plugins/approved-graph.json` locks `"plugins": []`.
   - `plugins/` contains only `sdk/` and optional external extensions (e.g., `captcha/`) distributed as `.acetal-plugin.zip`.

2. **Compile & Dependency Isolation (`scripts/plugin_boundaries.py`)**:
   - Plugins must **never** compile against `backend/target/classes` or import private host classes (e.g., `SecretKeys`, `SecretCipher`, `ModuleRegistry`, `SecretStore`).
   - Plugins may depend only on `framework/` public contracts and designated public host APIs (`com.acetal.platform.{identity,dictionaries,notifications}.api.*`).
   - Any usage of those public host APIs must be explicitly declared in `plugin.json` `dependencies`.
   - No private cross-plugin imports; package names must not overlap host or other plugin packages.

3. **Controller & Permission Rules**:
   - Every plugin `@RestController` must declare `@ModuleEndpoint("<pluginId>")` matching `plugin.json` `id`.
   - Declare all plugin permissions in `plugin.json` (never add external plugin enums to `PlatformPageId` or `PlatformOperation`). Security subpages use `securitySubpageRule` gated on `platform:security:access`.

4. **Independent Database Migrations**:
   - Keep plugin SQL in `plugins/<id>/migrations/` using Flyway naming (`V1__<desc>.sql`, lowercase snake_case).
   - Preserve published checksums in `initialization.json`; never rewrite applied migration history.
