---
name: acetal-quickstart
description: Bootstrap, start, and health-check a local Acetal development environment and report local endpoints.
---

# Acetal Local Quick Start

Use this skill when asked to start, reset, or verify a local Acetal instance (analogous to a one-prompt agent bootstrap).

## Prerequisites

- Node.js `>=26.15.1 <27`, `pnpm@10.33.0`, JDK `25`, Maven, PostgreSQL `18`.

## Standard Commands

1. **Fast restart (artifacts already built, preserves data)**:
   ```bash
   bash dev.sh restart --no-office-worker
   ```
2. **Data-preserving rebuild (rebuilds backend, web, and installed plugins)**:
   ```bash
   bash dev.sh refresh --installed-only --no-office-worker
   ```
3. **Clean-slate reset (wipes local DB & caches, initializes fresh `acetal` DB)**:
   ```bash
   bash dev.sh rebuild --no-office-worker
   ```
4. **Verify health (must return HTTP 200 for both backend and web)**:
   ```bash
   pnpm status
   ```

## Default Local Endpoints

- **Web UI**: `127.0.0.1:8010`
- **Backend API**: `127.0.0.1:8090`
- **PostgreSQL**: `127.0.0.1:5432/acetal`

## Safety Rules

- Never run `dev.sh rebuild` without explicit user confirmation if local business data must be preserved; default to `restart` or `refresh`.
- Never commit `.runtime/local.json`, credentials, or database backups.
