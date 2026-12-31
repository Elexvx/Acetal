# Acetal Web (`apps/web/`)

Read `.agents/rules/frontend-design-system.md`, `DESIGN.md`, and `docs/reference/frontend-standard.md` before editing UI code.

## Stack & Architecture

- **Stack**: Umi Max `4.7.20`, Mako bundler, React `19.2.8`, Ant Design `6.6.3`, Ant Design X `2.7.0`, TypeScript `7.0.2`.
- **Routing**: Keep top-level browser routes in `apps/web/.umirc.ts`. Dashboard business pages must be lazy-loaded via the feature registry (`apps/web/src/app/dashboard-modules.tsx` and `apps/web/src/platform/modules/catalog.ts`).
- **Feature layout**: Business & built-in modules live in `apps/web/src/features/<domain>/` with `manifest.ts`, `module.tsx`, and `<domain>-page.tsx` (reference: `apps/web/src/features/ledger/`).
- **Platform layer**: Shared API client, auth, i18n, files, and shell live in `apps/web/src/platform/`.

## Hard Rules

1. **API & auth contract**: Preserve Spring Boot `/api` contracts, cookie authentication, CSRF headers, and existing route URLs. Never introduce Next.js APIs or production Node SSR.
2. **File naming**: All `.ts`/`.tsx` files must use lowercase `kebab-case` (`pnpm check:naming`).
3. **Single-column settings standard**: Every settings page must use `.settings-form` (`max-width: 720px`, QHD `840px`, 4K `920px`, single column), flat vertical sections with `1px solid var(--ant-color-border-secondary)` dividers, and standard vertical `Form.Item` controls. Never add two-column splits, `max-width: none` overrides, or nested bordered sub-cards inside `.platform-settings-card`.
4. **Dark mode palette**: Follow Apple HIG neutral gray surfaces (`#1C1C1E` layout, `#242426` container/panel, `#2C2C2E` elevated controls, `#323234` hairline dividers, `#3A3A3C` borders); keep canvas flat (no gradients).
5. **React gate**: Zero errors under `pnpm check:react` (hooks rules, `jsx-key`, no deprecated APIs, no duplicate props).

## Verification

- `pnpm typecheck`
- `pnpm check:react`
- `pnpm build && pnpm verify:web-output`
- `pnpm agent:l1` / `pnpm agent:l2`
