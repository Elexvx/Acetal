# Acetal Documentation Index (For Coding Agents)

Do not read all files in `docs/`. Locate your task below and read only the 1–3 authoritative documents listed.

## Task-to-Doc Routing

| Task | Read First | Secondary / Contract Ref |
| --- | --- | --- |
| **System architecture & layers** | `docs/architecture.md`, `docs/modular-architecture.md` | `docs/architecture/ADR-002-platform-core-and-independent-subsystems.md` |
| **Build a new business module** | `.agents/skills/acetal-new-business-module/SKILL.md` | `docs/adr/ADR-004-api-naming-and-namespace-standard.md`, `docs/api-docs.md` |
| **Permissions, roles & authorization** | `docs/permission-architecture.md`, `docs/platform-authorization.md` | `docs/role-permission-delegation.md`, `docs/role-preview-contracts.md` |
| **Authentication, MFA, captcha & registration** | `docs/role-authentication.md`, `docs/registration-auth-contracts.md` | `docs/mfa-recovery-contracts.md`, `docs/captcha-contracts.md`, `docs/authentication-reliability.md` |
| **Database schema & plugin migrations** | `docs/database-initialization.md`, `docs/adr/ADR-003-database-baseline-and-plugin-isolation.md` | `docs/database-deployment-roles.md`, `docs/plugin-initialization.md` |
| **External PF4J plugin development** | `.agents/skills/acetal-new-plugin/SKILL.md`, `docs/plugins.md` | `docs/framework-development.md`, `docs/module-lifecycle.md` |
| **Frontend UI, layout & design system** | `DESIGN.md`, `docs/reference/frontend-standard.md` | `docs/frontend-components.md`, `docs/navigation-organization.md`, `docs/tab-navigation.md` |
| **Backend Java coding standards** | `docs/reference/backend-standard.md`, `docs/code-conventions.md` | `docs/data-validation.md`, `docs/secret-storage.md` |
| **Files, uploads & Office preview** | `docs/file-preview.md`, `docs/file-deletion-lifecycle.md` | `docs/content-policy.md`, `docs/template-center.md` |
| **Async events, mail & SMS** | `docs/event-outbox.md` | `docs/mail-delivery.md`, `docs/sms-delivery.md` |
| **Account profile, email/phone & custom fields** | `docs/account-settings.md`, `docs/custom-field-placement.md` | `docs/account-email.md`, `docs/account-phone.md`, `docs/account-locale.md` |
| **Cloud dev, Kubernetes, recovery & readiness** | `docs/cloud-development.md`, `docs/operations.md` | `docs/kubernetes.md`, `docs/production-readiness.md`, `docs/platform-recovery-verification.md` |

## Governance & Quality Files

- `docs/core-file-inventory.json` — 180 core files requiring bilingual Chinese + English responsibility comments (`pnpm check:core-comments`).
- `docs/qa-fixture-guard.md` — Protected QA fixtures and baseline data rules.
- `docs/evolution-plan.md` — Structural evolution roadmap.
