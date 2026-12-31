# Acetal Framework (`framework/`)

`framework/` holds the public, versioned Java contracts shared between the Acetal host and external plugins.

## Modules

- `framework/platform-contracts/` — Public core enums & platform contract types (e.g., `PlatformPageId`, `PlatformOperation`, `BoundedBody`).
- `framework/plugin-sdk/` — Extension points, SPI interfaces, and plugin lifecycle contracts.
- `framework/plugin-build/` — Build/packaging conventions for plugins.
- `framework/payment-sdk/` — Payment provider SPI contracts.
- `framework/storage-sdk/` — Storage provider SPI contracts.

## Hard Rules

1. **Contract-only**: Never place host implementation classes, Spring `@RestController`s, or private persistence details in `framework/`.
2. **Binary & FQN stability**: Preserve public FQNs and method signatures; breaking changes require updating `backend/`, `plugins/`, and `docs/framework-development.md`.
3. **Bilingual Javadoc**: Public interface methods must have concise Chinese + English Javadoc covering meaningful parameters, return values, and failure/caller constraints (no fabricated authors or dates).
4. **Core comments**: Keep bilingual responsibility comments aligned with `docs/core-file-inventory.json` (`pnpm check:core-comments`).

## Verification

- `mvn -f framework/pom.xml test-compile`
- `pnpm check:java-format`
- `pnpm test:module-boundaries`
