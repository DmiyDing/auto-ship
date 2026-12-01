# 040 Adapters and Policy

*Builds on [030 Relay Handoff](./030-relay-handoff.md).*

## Repository Policy (`repo-policy`)

Every repository owns its own engineering rules via `.auto-ship.json` (optional; safe defaults apply when omitted). `core/` never hardcodes project-specific paths, build commands, or review rules.

Key fields in `.auto-ship.json`:

- `stateDir`: Relative path inside the repo for private task state (default: `.auto-ship/tasks`). Excluded automatically from candidate digests.
- `delivery.defaultGate`: Default `deliveryGate` (`local-candidate` | `patch` | `pr` | `merge`).
- `delivery.allowedExternalActions`: Explicit list of permitted external actions (e.g., `["patch"]`, `["push", "pr"]`).
- `review.requireForTier1`: Whether behavioral code changes require an approved review before `complete` (default: `true`).
- `checks`: Named verification commands (`quick`, `full`, `e2e`) and `serialGroups` (e.g., `["build", "e2e"]`) so shared build outputs/ports never race.
- `budgets`: Repo overrides for `maxRequests`, `maxSteps`, `maxAutoHops`, `maxReviewAttempts`, `maxMicroFixAttempts`, `softContextTokens`, `hardContextTokens`.
- `notifications`: Optional `{ "enabled": true, "events": ["handoff-claim", "review", "paused", "completed"] }`. All four events default on. CLI mutations send best-effort macOS desktop notifications after commit; `--no-notify`, `AUTO_SHIP_NO_NOTIFY=1`, CI, non-macOS, and headless sessions skip them. Receipts expose `notified` and per-event `notifications`; success confirms only that `osascript` returned successfully, not that the OS displayed the alert. Notification failures never fail the command. Synchronous library mutations do not send notifications; integrations may call async `notifyMilestone` after commit.
- `prohibitions`: Repo-level default forbidden actions/paths.

## Adapter Contract and Degradation Levels

Adapters are thin bridges under `adapters/<host>/`. Every adapter ships a `capabilities.json` declaring what its host genuinely supports (see `adapters/capabilities.schema.md`):

| Level | Guarantee | Typical Host |
| --- | --- | --- |
| `L3-full-interception` | Native tool hooks/interception + native approvals + telemetry + automated handoff | Hosts with PreToolUse/Stop hooks |
| `L2-telemetry-and-handoff` | Native session ID + usage/quota telemetry + native approvals + CLI gate | Codex (`adapters/codex`, Milestone 1) |
| `L1-cli-enforced` | CLI state/handoff gate + manual continuation prompt | Generic terminal / IDE agent |
| `L0-instruction-only` | Skill prompt discipline only (no shell/CLI access) | Chat-only assistants |

## Side-by-Side Installation (Codex)

`node adapters/codex/install.mjs` installs the skill exclusively under `~/.agents/skills/auto-ship` (or a custom `--target` directory). It validates target isolation and never reads, modifies, or deletes `codex-dev`, `codex-relay`, or any sibling skill directory.
