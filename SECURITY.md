# Security Policy

## Assurance Boundaries

`auto-ship` explicitly distinguishes three enforcement layers so operators know what the tool can and cannot guarantee:

- **Layer 1 (Skill instructions):** Soft workflow guidance for the agent. Cannot stop a misbehaving model on its own.
- **Layer 2 (`core/` State CLI):** Deterministic local validation of JSON integrity (rejecting duplicate and Unicode-escaped duplicate keys), optimistic concurrency (`revision`), brief confirmation, candidate `HEAD + dirty SHA-256` binding, review invalidation, external effect rules, monotonic budgets, and atomic hard-link handoff claims. It does **not** sandbox arbitrary shell commands executed outside the CLI.
- **Layer 3 (Host runtime):** Sandboxing, approval gates, network isolation, and tool hooks are enforced by the host platform (declared per adapter in `adapters/<host>/capabilities.json`).

## External Side Effects (`pending` / `done` / `unknown`)

- Any side-effecting external action (`push`, `pr`, `merge`, `publish`, `deploy`) should be recorded as `pending` before invocation and finalized to `done` with receipt evidence.
- When an action times out or its receipt is lost, record it as `unknown`. `auto-ship` rejects direct `unknown → pending` blind retries and blocks completion until the real external state is verified and reconciled (`done` or `cancelled`).

## Privacy & Secret Hygiene

- `auto-ship` runs 100% locally with zero telemetry servers, zero cloud uploads, and zero third-party runtime dependencies.
- Checkpoints (`state.json`, `resume-pack.md`) must live inside a private, gitignored `stateDir` (default `.auto-ship/tasks`).
- Never store API keys, tokens, credentials, full conversation transcripts, or raw secret-bearing logs in `state.json`, `resume-pack.md`, or evidence receipts.
- All state files and temporary staging artifacts are written with restrictive owner-only permissions (`0600`) and atomic rename/hard-link semantics.

## Reporting a Vulnerability

If you discover a security bug (such as path traversal, symlink escape, lock/claim race bypass, or state-validation bypass):

1. Do **not** open a public issue containing exploit details before a fix is available.
2. Report privately via GitHub Security Advisories on this repository (or directly to the repository maintainers) with reproduction steps and affected commit/version.
3. We aim to acknowledge reports promptly and publish a verified fix with a regression test.
