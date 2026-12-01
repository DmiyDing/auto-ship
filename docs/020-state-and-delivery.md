# 020 State and Delivery

*Builds on [000 Philosophy](./000-philosophy.md) and [010 Brief Compiler](./010-brief-compiler.md).*

One dispatcher owns `state.json` inside the repository's configured private, gitignored state directory. Never hand-edit `state.json`; every mutation goes through `auto-ship state`.

## Core Integrity Rules

- **Strict JSON:** Duplicate object keys (including Unicode-escaped equivalents) and unknown schema fields fail closed without writing.
- **Optimistic Concurrency (CAS `revision`):** Every mutation except `init` requires `--expected-revision N`. Stale revisions fail without touching the file. Writes use a local lock file + `fsync` + atomic rename.
- **Candidate Identity (`head + digest`):**
  - A candidate is `{ head, dirty, digest }`, where `digest` is a deterministic SHA-256 fingerprint of Git `HEAD` plus all staged, unstaged, and untracked file contents outside the task's `stateDir`.
  - Writing `state.json` or `resume-pack.md` inside `stateDir` never perturbs the code candidate.
  - Editing any code file—even without creating a new commit—immediately changes `digest`.

## Phases and Transitions

`brief-pending` → `active` ⇄ `review` → `completed` / `merged` / `stopped` (with `paused` reachable from non-terminal phases).

- **`brief-pending`:** Blocks code delivery mutations until `confirm-brief` transitions to `active`.
- **Automatic Review Invalidation:** Each review record binds to `(head, digest)`. Whenever `sync-candidate` or `set-phase` detects a new `head` or `digest`, every unmerged `approved` review automatically downgrades to `stale` and blocks completion until re-reviewed against the current candidate.
- **Delivery Gate Binding (`complete`):**
  - `local-candidate`: Live candidate matches `state.candidate`, required review(s) (if enabled by policy/task) are `approved` for the exact `(head, digest)`, and all recorded effects are `done` → transitions to `completed` without requiring a merge.
  - `patch`: Same as `local-candidate`, plus a `done` effect of kind `patch`.
  - `pr`: Same as `local-candidate`, plus a `done` effect of kind `pr`.
  - `merge`: Every reviewed module is `approved` and recorded in `merged` for the exact `(head, digest)`, and all effects are `done` → transitions to `merged` (or `completed`).

## External Effects (`pending` / `done` / `unknown`)

- Record an external side effect (`push`, `pr`, `merge`, `patch`, `publish`, etc.) as `pending` before invoking it, then update to `done` with receipt evidence.
- If a receipt is lost or the call times out, mark it `unknown`.
- **No blind retry:** Transitioning directly from `unknown` → `pending` is rejected; the agent must verify external state first and reconcile to `done` (or explicitly cancel/supersede with evidence) before completing.
- Unresolved (`pending` or `unknown`) effects block `completed` / `merged`.

## Cumulative Budgets and Pause Recovery

`budget` tracks `requests`, `steps`, `autoHops`, `reviewAttempts`, and `microFixAttempts` against configurable limits (`maxRequests`, `maxSteps`, `maxAutoHops`, `maxReviewAttempts`, `maxMicroFixAttempts`).

- Counters are monotonic round totals across all sessions. Reaching a request/step/hop cap automatically persists `phase: "paused"` with a `pendingDecision`.
- **`resume-paused`:** When `phase === "paused"` and request/step/review totals are still below their limits (e.g., after a temporary blocker or user decision), returns to `active` **without resetting any counters or hop reservations**.
- **`authorize-round`:** When a round budget is exhausted and the user explicitly authorizes continuing, archives prior totals into `decisionHistory`, records user evidence, and starts a new budget round.

## Visible Milestones and Reserve Warnings

`state init`, `checkpoint`, `handoff prepare`, `handoff claim`, and `authorize-round` append compact timestamped lines to local `timeline.md` beside `state.json`. Lines contain event names, phase, revision, hop/review counts, and request/step totals; free-form task text, evidence, and code are omitted. Keep the configured state directory gitignored. The timeline is a human-readable log, not a replacement for CAS-protected state or an atomic multi-file transaction.

`compactStateSummary` and checkpoint receipts include a one-line `displayBanner`. Checkpoint and handoff receipts return `timelinePath`. Claim receipts also include `handoverBanner` with `sourceSessionId`, `successorSessionId`, exact `head` and `digest`, `approvedModules` for that candidate, and `nextAction`.

Partial progress payloads inherit omitted totals (`{"steps":4}` preserves requests); supplied totals cannot decrease. Checkpoint aggregates basic parameter errors before reading state or touching locks, rehearses transitions, and revalidates under CAS when writing.

Non-terminal compact/checkpoint receipts include `budgetWarning` when remaining requests are at most `max(8, ceil(maxRequests * 0.15))` or remaining steps are at most two. It reports both remaining totals and recommends a clean paused checkpoint before long tests or another independent review. This soft warning does not change counters or pause the task automatically.
