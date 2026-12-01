# Antigravity Adapter (Milestone 2)

Self-contained Antigravity skill adapter (`L1-cli-enforced`) supporting:

- Honest capability declaration ([capabilities.json](./capabilities.json)): `antigravity:<conversation-id>` session namespace, native choice UI (`ask_question`), native sandbox/approvals, and subagent/manual relay without claiming unexposed token telemetry or bundled `PreToolUse` hooks.
- Side-by-side installation via `node adapters/antigravity/install.mjs` (default `~/.gemini/config/skills/auto-ship`, or `--scope workspace` for `<repo>/.agents/skills/auto-ship`). Never touches existing skills.
- Verified bidirectional cross-host relay with `adapters/codex` (`codex:<id>` ↔ `antigravity:<id>`).
