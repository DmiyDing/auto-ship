# Cross-Host Relay Protocol (Codex ↔ Antigravity)

Both adapters share the exact `core/` checkpoint files (`state.json`, `resume-pack.md`, `handoff-<id>.offer.json`, `handoff-<id>.claim.json`) inside the repository's configured private `stateDir`.

## Handing Off From Antigravity (Outgoing)

1. Finish active edits/effects and quiesce the writer:
   ```sh
   node <skill-dir>/runtime/core/bin/auto-ship.mjs state set-writer <abs-state.json> --expected-revision <N> --data '{"writerState":"stopped"}'
   ```
2. Sync live candidate (`head + digest`) and record cumulative progress (`state record-progress`).
3. Write `resume-pack.md` (≤3,000 UTF-8 bytes):
   ```sh
   node <skill-dir>/runtime/core/bin/auto-ship.mjs pack write <abs-state.json> < resume-pack.md
   ```
4. Prepare an exclusive handoff offer:
   ```sh
   node <skill-dir>/runtime/core/bin/auto-ship.mjs handoff prepare <abs-state.json> --session antigravity:<conversation-id>
   ```
5. If `mayDispatch: true`, pass the offer ID, `<abs-state.json>`, and a copyable ≤6-line continuation block to the successor (another Antigravity conversation or Codex session). Never reset budgets or hop counts.

## Taking Over Into Antigravity (Incoming from Codex or Antigravity)

1. Verify `state show <abs-state.json>` and `workspace candidate --cwd <repo>` agree on `(head, digest)` and dirty files.
2. Claim the offer atomically before the first write:
   ```sh
   node <skill-dir>/runtime/core/bin/auto-ship.mjs handoff claim <abs-state.json> --id <handoff-id> --session antigravity:<conversation-id>
   ```
3. Read the inherited `brief`, `evidence`, `effects`, and cumulative `budget` (`requests`, `steps`, `autoHops`, `reviewAttempts`). Reconcile any `unknown` external effects before continuing.
4. Proceed to the declared `deliveryGate` and finish via `state complete`.
