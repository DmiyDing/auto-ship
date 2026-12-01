# 030 Relay Handoff

*Builds on [020 State and Delivery](./020-state-and-delivery.md).*

Relay transfers ownership from Session A to Session B (same host or a different AI host) without losing verified evidence, brief constraints, or budget caps.

## Anti-Hijacking Identity Gate

Before reading any historical state:

- If the user starts a **new task** (`--new-task`) or mentions a checkpoint path merely as background/example/reference (`--reference-only`), `state check-resume` denies recovery **before opening any file**.
- Implicit recovery succeeds only when `phase` is in-progress (`active` or `review`), `goal` matches exactly, and canonical `checkout` realpath matches.
- Explicit resume (`--explicit-resume`) authorizes inspecting and reconciling a specific checkpoint; it never resets budgets, overrides terminal phases, or grants new permissions.

## Resume Pack (`≤ 3,000 UTF-8 bytes`)

Before handoff, write `resume-pack.md` via `auto-ship pack write <abs-state.json>` (atomic temp-file rename). Keeping it under 3,000 UTF-8 bytes bounds context cost across all tokenizers without external dependencies. `state.json` remains the machine-verified source of truth over a stale pack.

## Handoff Protocol (`prepare` → `claim` → `status`)

1. **Quiesce writer:** Session A finishes active edits/effects, marks `writerState: "stopped"` (or `"idle"`), syncs the live candidate `(head, digest)`, and writes `resume-pack.md`.
2. **Prepare offer (`handoff prepare`):**
   - Acquires a local prepare lock and verifies `writerState !== "writing"`, live Git `HEAD`, and live candidate `digest`.
   - Reserves an automatic hop in `state.json` (blocking if `autoHops >= maxAutoHops` and pausing with `pendingDecision`).
   - Computes the handoff ID (`SHA-256` over canonical `statePath`, `state.json` bytes, `resume-pack.md` bytes, and candidate `digest`) and atomically publishes `handoff-<id>.offer.json` via hard link.
   - Returns `mayDispatch: true` only to the first creator. Retrying an existing offer never double-charges a hop.
3. **Claim takeover (`handoff claim`):**
   - Session B uses a distinct host-prefixed session ID (e.g., `codex:<thread>` or `antigravity:<conv>`).
   - Verifies live `(head, digest)` and `state.json` + `resume-pack.md` still match the offer ID.
   - Atomically publishes `handoff-<id>.claim.json` via hard link (`EEXIST` guarantees a single winner under concurrent race conditions).
   - Updates `owner` to the winning successor session without resetting any budget counter.
4. **Manual Continuation (Fallback):** When a host cannot auto-spawn a successor, emit a copyable ≤6-line continuation block containing the exact checkout path, candidate summary, checkpoint path, remaining steps, inherited prohibitions/stop points, and any unknown effects.
