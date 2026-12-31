# Acetal Backend (`backend/`)

Read `.agents/rules/backend-architecture.md` and `docs/reference/backend-standard.md` before editing Java code.

## Stack & Layout

- **Runtime**: JDK 25, Spring Boot `4.1.1`, PF4J `3.16.0`, PostgreSQL 18.
- **Built-in core modules** (statically compiled, never packaged as PF4J zips):
  `backend/src/main/java/com/acetal/plugins/{authenticationconsole,directory,navigationconsole,profileconsole,siteconsole}`
- **Platform & business modules**:
  `backend/src/main/java/com/acetal/platform/<domain>/` (reference CRUD module: `platform/ledger/`).
- **Schema**: Single global baseline `backend/src/main/resources/db/migration/main.sql`.

## Hard Rules

1. **Controller contract**: Every REST controller must declare `@ModuleEndpoint("<moduleId>")` (validated at startup by `ModuleEndpointValidator`) and bound request payloads with `@BoundedBody(maxBytes = ..., errorCode = "...")`.
2. **Server-side timestamps**: Never trust client-supplied `createdAt`/`updatedAt`; always generate timestamps server-side.
3. **Permissions**:
   - The 53 permanent core permissions live in `PlatformPageId` (9 pages) and `PlatformOperation` (44 ops) under `framework/platform-contracts`. Do not pollute core enums with optional external plugin permissions.
   - HTTP path rules live in `PlatformHttpPermissionPolicy`; UI catalog groups live in `PlatformPermissionCatalog`.
4. **Database**: Edit only `main.sql` for global schema changes. Never restore historical migrations or `db/upgrade/`. Update `backend/src/main/resources/db/module-ownership.json` when adding module tables.
5. **Naming & comments**: PascalCase Java classes matching file names; lowercase package names matching directory paths (`pnpm check:naming`). Files in `docs/core-file-inventory.json` require bilingual Chinese + English responsibility comments (`pnpm check:core-comments`).

## Verification

- Format check: `pnpm check:java-format`
- Compile/test: `mvn -f backend/pom.xml test-compile` (or `pnpm test:java`)
- Full L1/L2 gate: `pnpm agent:l1` / `pnpm agent:l2`
