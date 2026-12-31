# CLAUDE.md

This repository uses `AGENTS.md` as the single source of truth for all coding agents.

1. Read `AGENTS.md` at the repository root first.
2. Read the scoped `AGENTS.md` in any directory you modify (`backend/AGENTS.md`, `framework/AGENTS.md`, `apps/web/AGENTS.md`, `plugins/AGENTS.md`).
3. Follow domain rules in `.agents/rules/` and task workflows in `.agents/skills/`.
4. Use `docs/AGENT_INDEX.md` to locate authoritative design and contract docs.
5. Run `pnpm agent:l1` (and `pnpm agent:l2` for logic/test changes) before concluding.
