# 010 Brief Compiler

*Builds on [000 Philosophy](./000-philosophy.md).*

Humans speak in plain language; engineering delivery requires crisp boundaries. The Brief Compiler bridges the two without interrogating the user.

## Two Entry Modes

1. **`direct` (Clear, Bounded, Low-Risk):**
   - The request names a concrete target or behavior, has bounded local scope, and triggers no high-risk/external side effects.
   - `auto-ship brief assess` produces a ready brief with `status: "auto-clear"` so execution begins immediately.
2. **`confirm-brief` (Vague or High-Risk):**
   - Triggered when the request is underspecified (e.g., "optimize performance", "clean up the code", "refactor this module") or involves high-risk / external actions (e.g., destructive deletes, migrations, force pushes, releases, publishing, production deploys, merges).
   - `auto-ship brief assess` emits **at most 2 concise multiple-choice questions** and a structured draft Task Brief.
   - Initializing state with an unconfirmed brief places the task in phase `brief-pending`, blocking execution until `state confirm-brief` records explicit confirmation.

## Task Brief Contract

Every task state stores one canonical `brief` object:

| Field | Purpose |
| --- | --- |
| `goal` | Exact single-sentence objective used for task identity and acceptance |
| `scope` | Allowed modules/files or explicit boundary |
| `acceptance` | Non-empty list of verifiable pass criteria |
| `prohibitions` | Explicit non-goals and forbidden actions |
| `deliveryGate` | Legal completion target: `local-candidate`, `patch`, `pr`, or `merge` |
| `stopPoints` | Explicit conditions requiring human input before proceeding |
| `status` | `draft` (blocks execution), `auto-clear` (direct small task), or `confirmed` (user-approved) |
| `confirmationEvidence` | Required when `status === "confirmed"` |

Once confirmed, every implementation step, independent review, and cross-session relay evaluates against this Task Brief rather than re-interpreting the original chat.
