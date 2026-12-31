# Backend Architecture Rules

1. **Module Placement**:
   - Permanent core modules live in `backend/src/main/java/com/acetal/plugins/{authenticationconsole,directory,navigationconsole,profileconsole,siteconsole}` and are Spring `@Configuration` beans (`PlatformModule(..., true)`).
   - Business/domain modules live in `backend/src/main/java/com/acetal/platform/<domain>/` (reference: `platform/ledger/`).
   - Public contracts shared with plugins live in `framework/platform-contracts/` or `framework/*-sdk/`.

2. **HTTP & Security Contracts**:
   - Annotate every `@RestController` with `@ModuleEndpoint("<moduleId>")`. Startup `ModuleEndpointValidator` rejects undeclared or mismatched controllers.
   - Annotate every JSON `@RequestBody` with `@BoundedBody(maxBytes = ..., errorCode = "...")` to enforce payload bounds.
   - Derive actor identity from `Principal` / authenticated session—never from client-supplied user IDs.
   - Generate all `createdAt` / `updatedAt` timestamps on the server—never trust client-supplied timestamps.

3. **Permission Architecture**:
   - Permanent core permissions are frozen in `PlatformPageId` (9 pages) and `PlatformOperation` (44 operations).
   - Register HTTP path-to-permission rules in `PlatformHttpPermissionPolicy` and permission UI groups in `PlatformPermissionCatalog`.
   - External plugin permissions belong strictly in `plugin.json`, never in host core enums.

4. **Database & Transactions**:
   - All host schema lives in one file: `backend/src/main/resources/db/migration/main.sql`.
   - Never add versioned global migrations (`V*__*.sql`) or `db/upgrade/` in `backend/`.
   - Register new module tables in `backend/src/main/resources/db/module-ownership.json`.
   - Keep external HTTP calls outside DB transactions (`REPEATABLE_READ` snapshots must release before network I/O).

5. **Code Hygiene Gates**:
   - Naming: PascalCase Java files matching public types; lowercase packages matching directory paths (`pnpm check:naming`).
   - Core comments: Files in `docs/core-file-inventory.json` must have concise bilingual (Chinese + English) responsibility headers (`pnpm check:core-comments`).
   - Formatting: Pass `pnpm check:java-format`.
