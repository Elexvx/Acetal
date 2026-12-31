# Frontend & Design System Rules

1. **Framework & Routing**:
   - Use Umi Max `4.7.20` + Mako + React `19.2.8` + Ant Design `6.6.3`.
   - Top-level routes live in `apps/web/.umirc.ts`.
   - Every dashboard business module lives in `apps/web/src/features/<domain>/` (`manifest.ts`, `module.tsx`, `<domain>-page.tsx`) and is lazy-loaded via `apps/web/src/app/dashboard-modules.tsx` and registered in `apps/web/src/platform/modules/catalog.ts`.
   - Never introduce Next.js runtime APIs or production Node SSR.

2. **Component & Layout Standards (`DESIGN.md`)**:
   - Use official Ant Design 6 / ProComponents (`ProLayout` mix mode, `ProTable`, `ProCard` + `QueryFilter`, `Form`, `Modal`, `Drawer`). Do not build custom clones of standard components.
   - Keep canvas flat (`bgLayout: null`, zero gradients).
   - **Global Single-Column Settings Form Standard**: All settings pages (host and plugins) must use `.settings-form` (`max-width: 720px`, QHD `840px`, 4K `920px`, `grid-template-columns: minmax(0, 1fr)`), flat vertical sections separated by `1px solid var(--ant-color-border-secondary)`, and vertical `Form.Item` controls. Never add two-column splits, `max-width: none`, or nested bordered sub-cards inside `.platform-settings-card`.

3. **Dark Mode Palette (Apple HIG Neutral Gray)**:
   - Layout surface (`--surface` / `colorBgLayout`): `#1C1C1E`
   - Container / panel (`--panel` / `colorBgContainer`): `#242426`
   - Elevated controls / table header / popups (`colorBgElevated`): `#2C2C2E` (hover `#323234`, active `#28282A`, row hover `#2A2A2C`)
   - Dividers (`--line` / `colorBorderSecondary`): `#323234`; control border (`colorBorder`): `#3A3A3C`
   - Text hierarchy: `rgba(255,255,255,0.82)` / `0.80` / `0.45`.

4. **Static Gates**:
   - All `.ts`/`.tsx` filenames must be lowercase `kebab-case` (`pnpm check:naming`).
   - Zero errors under `pnpm check:react` (`rules-of-hooks`, `jsx-key`, `no-deprecated`, `jsx-no-duplicate-props`, `no-children-prop`, `jsx-no-target-blank`).
   - Zero TypeScript errors under `pnpm typecheck`.
