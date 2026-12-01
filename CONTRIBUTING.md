# Contributing to `auto-ship`

Thank you for your interest in `auto-ship`. Read [docs/000-philosophy.md](./docs/000-philosophy.md) first — every addition is judged by whether it delivers more verifiable engineering value than the complexity and attention it costs.

## Core Development Principles

1. **Pure Node.js 20 / 22 / 24 LTS (`>= 20.11.0`), zero runtime dependencies:** `core/` and all built-in adapters must use only Node.js built-in modules (`node:*`) and `git`. Do not add third-party packages to `dependencies`.
2. **Strict three-layer isolation:**
   - `core/` holds host-agnostic protocol logic and CLI enforcement. Never read host-specific directories (such as `~/.codex` or `~/.gemini`) or hardcode repository-specific commands/paths inside `core/`.
   - `adapters/<host>/` is a thin bridge that maps host identity, telemetry, UI, or hooks onto `core/`. Never duplicate or bypass `core/` state-machine rules.
   - `repo-policy` (`.auto-ship.json`) owns repository-specific check commands, `stateDir`, gates, and budget overrides.
3. **Honest assurance boundaries:** Never claim Layer 3 host interception when an adapter only enforces Layer 1 instructions or Layer 2 CLI gates.
4. **Zero leakage:** Never commit private project names, credentials, machine-local absolute paths, or proprietary prompts. `tests/hygiene.test.mjs` enforces this automatically.

## Adding a New Host Adapter

Create `adapters/<host>/` with:

1. `capabilities.json` conforming to [adapters/capabilities.schema.md](./adapters/capabilities.schema.md) with an honest `degradationLevel` (`L0`–`L3`) and a unique `sessionIdPrefix`.
2. `skills/auto-ship/SKILL.md` (plus concise `references/` / `resources/` as needed) invoking `auto-ship` CLI.
3. `install.mjs` that:
   - Supports `--dry-run`, `--force`, and isolated `--skills-root` / `--target` overrides.
   - Produces a self-contained skill directory with zero hardcoded source paths.
   - Never overwrites or modifies unrelated sibling skills.
4. Automated tests under `tests/adapters/<host>.test.mjs` verifying `capabilities.json`, skill metadata, dry-run, isolated install, and sibling isolation.

## Local Testing & Verification

```sh
# Run the full suite (core invariants, integration, cross-host relay, adapters, hygiene)
npm test

# Targeted suites
npm run test:core
npm run test:integration
npm run test:adapters

# Installer dry-run smoke checks (read-only)
node adapters/codex/install.mjs --dry-run
node adapters/antigravity/install.mjs --dry-run
```

## Commit Style

Use Conventional Commits (e.g., `feat(core): ...`, `feat(antigravity): ...`, `fix(handoff): ...`, `docs: ...`, `test: ...`) and keep pull requests focused and verifiable.
