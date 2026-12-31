---
name: acetal-verify-and-accept
description: Run deterministic tiered verification (L1/L2/L3) and honest runtime/browser acceptance for Acetal changes.
---

# Verify and Accept Acetal Changes

Use this skill after any code, config, schema, or documentation change before reporting completion.

## Tiered Verification Matrix

| Tier | Command | When to Run | What It Checks |
| --- | --- | --- | --- |
| **L1 (Fast Gate)** | `pnpm agent:l1` | After every edit | React standard, source naming, bilingual core comments, duplicate clone baseline, module/plugin boundaries, web & plugin TypeScript checks |
| **L2 (Logic & Format)** | `pnpm agent:l2` | After logic, API, permission, or test edits | Everything in L1 + all Node unit tests (`pnpm test`) + Java formatting (`pnpm check:java-format`) |
| **L3 (Full Build & Runtime)** | `pnpm agent:l3` | Before release / major feature handoff | Runtime health (`pnpm status`), DB schema smoke, plugin package smoke, web production build & output verification |

## Backend Java Compile/Test

When modifying `backend/` or `framework/`:
- `mvn -f framework/pom.xml test-compile`
- `mvn -f backend/pom.xml test-compile`
- `pnpm test:java` (for full database-backed Java tests)

## Acceptance Discipline

- Never claim UI or browser acceptance from build or HTTP 200 checks alone.
- For UI changes, verify the real route in a browser across light & dark themes and desktop/narrow viewports (`pnpm test:design`, `pnpm test:crud`, or targeted `scripts/*-browser-smoke.mjs`).
- Save temporary logs/screenshots strictly in `.runtime/`, never in `docs/` or repo root.
- Report exact commands run and any skipped/blocked checks explicitly.
