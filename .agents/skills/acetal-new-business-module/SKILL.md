---
name: acetal-new-business-module
description: Build a new business CRUD module on top of the Acetal foundation with consistent backend, database, permissions, frontend, and verification.
---

# Build a New Business Module on Acetal

Use this skill whenever adding a new domain/business module (e.g., CRM, inventory, ledger, ticketing, approvals, finance) directly inside an Acetal application. Follow the verified reference implementation in `ledger`.

## Reference Files (Read Before Writing)

- Backend: `backend/src/main/java/com/acetal/platform/ledger/LedgerController.java`, `LedgerService.java`
- Frontend: `apps/web/src/features/ledger/manifest.ts`, `module.tsx`, `ledger-page.tsx`
- Registration: `apps/web/src/app/dashboard-modules.tsx`, `apps/web/src/platform/modules/catalog.ts`
- Permissions: `backend/src/main/java/com/acetal/platform/identity/PlatformHttpPermissionPolicy.java`, `backend/src/main/java/com/acetal/plugins/directory/roles/PlatformPermissionCatalog.java`

## Step-by-Step Checklist

1. **Database Schema (`backend/src/main/resources/db/migration/main.sql`)**:
   - Add the new table(s) and indexes directly to `main.sql` (never create a separate `V*__*.sql` file in `backend/`).
   - Use server-managed `created_at` / `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`).
   - Register table ownership in `backend/src/main/resources/db/module-ownership.json`.

2. **Backend Domain (`backend/src/main/java/com/acetal/platform/<domain>/`)**:
   - Create `<Domain>ModuleConfiguration.java` (`@Configuration(proxyBeanMethods = false)` returning a `PlatformModule("<domain>", ...)` Bean matching the frontend `manifest.ts` `id`, `version`, `required`, and `dependencies`).
   - Create `<Domain>Controller.java` and `<Domain>Service.java`.
   - Annotate the controller with `@RestController`, `@RequestMapping("/api/platform/<domain>")`, and `@ModuleEndpoint("<domain>")`, and register `"<domain>": "<domain>"` in `scripts/module-boundaries-smoke.py`.
   - Guard all write payloads with `@BoundedBody(maxBytes = ..., errorCode = "...")`.
   - Enforce actor ownership / scoped data access from `Principal`, generate timestamps server-side, and return `201 Created` with `Location` on `POST` and `204 No Content` on `DELETE`.

3. **Permissions & Authorization**:
   - Add HTTP route-to-permission rules (`platform:<domain>:access`, `create`, `update`, `delete`) in `PlatformHttpPermissionPolicy`.
   - Expose the permission group in `PlatformPermissionCatalog` so roles can grant/revoke them in the UI.

4. **Frontend Feature (`apps/web/src/features/<domain>/`)**:
   - Use lowercase `kebab-case` filenames (`manifest.ts`, `module.tsx`, `<domain>-page.tsx`).
   - Define `manifest.ts` (`as const satisfies FrontendModuleManifest`) with `id`, `version`, `dependencies`, `routes`, `permission`, `operations`, `scopedOperations`, `group`, `order`.
   - Define `module.tsx` (`satisfies FrontendModule`) using `React.lazy(...)` and passing `canCreate`, `canUpdate`, `canDelete` gated by `!readOnlyPreview && hasRouteOperation(...)`.
   - Build `<domain>-page.tsx` using Ant Design 6 / ProComponents (`ProTable` / `ProCard` + `QueryFilter`, `.settings-form` single-column standard for any settings view, Apple HIG dark palette compliance).
   - Wire the module into `apps/web/src/app/dashboard-modules.tsx` and `apps/web/src/platform/modules/catalog.ts`, and add i18n keys.

5. **Tests & Verification**:
   - Add unit tests for domain logic/permissions.
   - Run `pnpm agent:l1`, then `pnpm agent:l2`, then restart/verify via `bash dev.sh restart --no-office-worker` and `pnpm status`.
   - Verify real UI behavior (create/edit/delete, permission gating, light & dark themes) before reporting done.
