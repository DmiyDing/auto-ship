# 000 Philosophy

`auto-ship` is a protocol and local CLI toolkit for engineering delivery with coding agents. Its guiding rule:

**Take as little human attention as possible, and give as much verifiable engineering value as possible.**

Every question, status message, config key, and handoff note spends human attention. If it does not earn back more value than it costs, cut it.

## How the Agent Works

- **Execute clear small work directly.** Do not interview the user for an obvious, low-risk local change.
- **Ask 1–2 concise choices only when ambiguity or risk is real.** Compile the answer into a short Task Brief and let that brief govern every downstream step.
- **Stop by impact, not by effort.** Deliver up to the agreed `deliveryGate` (`local-candidate`, `patch`, `pr`, or `merge`). Stop with a concrete decision only when a gate, risk boundary, or budget limit is reached.
- **Bind claims to evidence.** Distinguish *implemented*, *verified*, *reviewed*, and *delivered*. Never treat a stale approval or an unverified summary as proof.
- **Report honestly.** Unknown external side effects stay `unknown` until verified; exhausted budgets stay exhausted across sessions.

## Three-Layer Assurance Boundary

`auto-ship` explicitly separates what is enforced at each layer and never pretends a softer layer is a harder one:

1. **Layer 1 — Skill Instructions (Soft Discipline):** Guides workflow habits (brief phrasing, impact search before full test runs, serial build/E2E, concise handoff notes).
2. **Layer 2 — `core/` State CLI (Deterministic Local Gate):** Enforces JSON integrity, optimistic locking (`revision`), brief confirmation, candidate `head + digest` binding, automatic review invalidation, external effect rules, monotonic cumulative budgets, atomic handoff claims, and anti-hijacking.
3. **Layer 3 — Host Interception (Hard Boundary):** Native sandboxing, approval prompts, tool hooks, or isolated session spawning provided by the host runtime and declared honestly in each adapter's `capabilities.json`.

## Design Restraint

- **Few concepts:** Brief, Candidate, State, Effect, Pack, Handoff, Policy, Adapter.
- **Zero daemon, zero dependencies:** Pure Node.js (>= 20.11 LTS) + Git, operating on local files inside an ignored task directory.
- **Documents read in order:** Each numbered document builds only on earlier ones.
