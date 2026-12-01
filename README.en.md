<div align="center">

<p><strong><a href="./README.md">简体中文</a> · English</strong></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-en-dark.svg">
  <img src="assets/brand/logo-en.svg" alt="auto-ship — Give AI the task. Let the protocol handle delivery." width="520">
</picture>

<h3>Stop fighting scope drift, review whack-a-mole, and context amnesia</h3>

<p>
  <a href="https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml"><img src="https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node-%3E%3D20.11-339933.svg" alt="Node >= 20.11"></a>
  <a href="https://www.npmjs.com/package/@dmiyding/auto-ship"><img src="https://img.shields.io/npm/v/@dmiyding/auto-ship.svg" alt="npm version"></a>
</p>

<p>
  <strong><a href="https://autoship.dingdada.dev/en/">🌐 Website</a></strong> &nbsp;·&nbsp;
  <strong><a href="#-10-second-install-copy-this-prompt-to-your-ai">⚡ 10-Second Install</a></strong> &nbsp;·&nbsp;
  <strong><a href="#-how-to-use-3-everyday-prompts">💬 Everyday Prompts</a></strong> &nbsp;·&nbsp;
  <strong><a href="https://www.npmjs.com/package/@dmiyding/auto-ship">📦 npm</a></strong>
</p>

<p><sub>Forever free · MIT open source · Zero runtime dependencies · Built for <strong>Claude Code · Codex · Grok Build (Cursor) · Antigravity</strong></sub></p>

</div>

---

## 💡 Understand it in 30 seconds

The most frustrating parts of AI coding aren't writing code—they're **unintended edits from vague prompts, endless review loops burning your quota, and starting over when context fills up**.

**`auto-ship` is a zero-dependency local delivery protocol** (Node.js >=20.11 + Git) installed directly into your AI coding tool:

1. **Agree before building:** clear small tasks run immediately; vague or high-risk requests ask 1–2 concise questions and compile a confirmed task card first.
2. **Quota-lean, evidence-bound reviews:** checks bind to `HEAD + dirty-tree SHA-256` (editing a single line invalidates stale approval); small edits use `light` review, reusing valid test receipts and blocking only real P1/P2 defects.
3. **Lossless cross-session & cross-AI handoff:** task scope, candidate digest, verified evidence, and cumulative budgets live in local state so a fresh window or another AI can claim and continue seamlessly.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/overview-en-dark.svg">
    <img src="assets/brand/overview-en.svg" alt="auto-ship: requirements, snapshot-bound verification, and cross-AI handoff" width="96%">
  </picture>
</p>

---

## ⚡ 10-second install: copy this prompt to your AI

No terminal memorization needed—send this block directly to **Claude Code, Codex, Grok Build (Cursor), or Antigravity**:

```text
Please install auto-ship: https://github.com/DmiyDing/auto-ship
Identify your current host and check Node.js >=20.11 and Git first.
Use npx @dmiyding/auto-ship install <host>, choosing codex, claude-code,
cursor, grok-build, or antigravity. Add --with-hooks for Claude Code.
For Cursor / Grok Build, use the current project as --target and choose
--mode both if needed. Run --dry-run first, then install; preserve other
skills and unrelated configuration. Use --force only to refresh auto-ship.
Verify installation using runtime/core/bin/auto-ship.mjs --help from the
installed directory, then startup --cwd <my-project> --request "Verify
installation" --skip-shell-timing. For Claude Code, remind me to restart
and confirm loading in /hooks. Report the install location and usage.
```

See [SETUP.md](./SETUP.md) for full paths, verification, and uninstall instructions.

## 🛠️ Developers: one-line npx install

```sh
npx @dmiyding/auto-ship install claude-code --with-hooks
npx @dmiyding/auto-ship install codex
npx @dmiyding/auto-ship install cursor --target . --mode both
npx @dmiyding/auto-ship install grok-build --target .
npx @dmiyding/auto-ship install antigravity
```

Every installer supports `--dry-run`; pass `--force` to refresh only `auto-ship` without touching sibling skills. For Cursor / Grok Build, `--target` is the project directory; for other hosts, it is the destination skill directory.

| Host | Default location | Assurance boundary |
| --- | --- | --- |
| **Codex** | `~/.agents/skills/auto-ship` | **L2** state CLI, telemetry, and lossless handoff |
| **Claude Code** | `~/.claude/skills/auto-ship` | **L3** task gates when optional hooks are loaded, otherwise **L1** |
| **Grok Build / Cursor** | Project `.agents/skills/auto-ship` + rules | **L1** project rules + state CLI validation |
| **Antigravity** | `~/.gemini/config/skills/auto-ship` | **L1** skill instructions + state CLI validation |

## 💬 How to use: 3 everyday prompts

**Small change, quota-conscious review:**

```text
Use auto-ship to change this button label to "Save". If assessed as a
small, low-risk change, use light review, reuse valid test receipts, and
perform one small-context diff review. Only real P1/P2 defects block.
```

**Build a feature and open a PR:**

```text
Use auto-ship to implement this feature: [requirements]. Define scope and
acceptance criteria first, implement it, run project checks, review by
risk tier, and reuse valid receipts. Open a PR after the checks pass.
Do not merge or deploy automatically. Return the PR URL and status banner.
```

**Save progress and hand off when quota runs low:**

```text
Use auto-ship to save progress and stop writing. Record the task,
candidate, verification evidence, unfinished actions, and cumulative
budget. Generate a handoff pack and a continuation prompt of at most
six lines for a new window or another AI to verify and claim.
Do not reset request counts or review attempts.
```

Actual CLI `displayBanner` format (counts vary by task):

```text
[auto-ship · Hop 0/2 · Rev 8 · completed · req 14/60 · review 1/3 · subrev 3req]
```

## Three assurance layers

| Layer | Implementation | What it provides |
| --- | --- | --- |
| L1 skill instructions | `SKILL.md` in `adapters/<host>/` | Fewer questions, impact searches, serial build/E2E, concise handoff; depends on agent compliance |
| L2 deterministic core | Zero-dependency state CLI in `core/` | Strict JSON, CAS revision, brief confirmation, candidate `HEAD + digest`, review invalidation, cumulative budgets, handoff locks |
| L3 host capabilities | Host permissions / optional Claude Code hooks | Tool interception only when actually supported and loaded; instructions alone do not enforce interception |

Use `.auto-ship.json` to configure `checks`, `serialGroups`, `stateDir`, delivery gates, and budgets. Adapters truthfully declare capabilities in `capabilities.json` and stay thin. The default `.auto-ship/` directory contains private task state; add it to the target project's `.gitignore`.

## Common problems and protocol responses

| Common problem | auto-ship response |
| --- | --- |
| Start coding from vague requirements, then redo the work | Brief Compiler creates a task card; clear small tasks proceed, unclear or high-risk tasks ask key questions |
| Claim tests passed after changing the code | Evidence binds to `HEAD + dirty-tree SHA-256`; edits invalidate old approvals |
| Repeat full tests or re-review wording endlessly | light / standard tiers, candidate-bound receipt reuse, only P1/P2 blockers |
| Reset request and review counts in a new window | Monotonic cumulative budgets; starting a new round requires explicit authorization |
| Blindly retry a timed-out push or PR | Reconcile `unknown` external effects before completion |
| Accidentally resume an old checkpoint | Reject historical recovery for a new task; handoff must match the goal and canonical checkout |

## Development and CLI reference

```sh
git clone https://github.com/DmiyDing/auto-ship.git
cd auto-ship
npm test
npm run test:hygiene
node core/bin/auto-ship.mjs --help
```

No `npm install` needed. CI runs Node 20 / 22 / 24 on macOS, Ubuntu, and Windows. Run `npm run test:core`, `npm run test:integration`, or `npm run test:adapters` for individual groups.

| Command | Purpose |
| --- | --- |
| `install <host> [flags]` | Dispatch to the host installer |
| `startup --cwd <repo> --request <text>` | Read doctor, workspace, policy, and brief assessment in one call |
| `status <abs-state.json> [--tail <N>]` | Status banner, timeline, budgets, and review cost |
| `workspace inspect` / `workspace candidate` | Read-only repository inspection / candidate digest |
| `brief assess --request <text>` | Task routing and acceptance-path preflight |
| `checkpoint <abs-state.json> --rev <N> --data <JSON>` | Batch state, evidence, review, and handoff updates |
| `pack-policy apply <pack.json> --cwd <repo>` | Validate and merge a policy template |
| `handoff prepare\|claim\|status` | Atomic same-machine handoff with cumulative budgets |
| `relay export\|import` | Compact cross-machine handoff bundle without source code or local paths |

See `--help` for all commands and flags, and the protocol documentation below.

## Documentation (read in order)

Each numbered document builds on concepts introduced earlier:

1. [000 Philosophy](./docs/000-philosophy.md) — attention minimization and three assurance layers
2. [010 Brief Compiler](./docs/010-brief-compiler.md) — routing, 1–2 confirmation questions, task-card contract
3. [020 State and Delivery](./docs/020-state-and-delivery.md) — state machine, CAS/`revision`, candidate digest, delivery gates, external effects
4. [030 Relay Handoff](./docs/030-relay-handoff.md) — cross-session / cross-AI handoff, hard-link locks, budget inheritance, anti-hijacking
5. [040 Adapters and Policy](./docs/040-adapters-and-policy.md) — repository policy, capability declarations, assurance levels, coexistence
6. [050 Extension Contracts](./docs/050-open-core-and-extensions.md) — Extension contracts (RelayTransport / L3 Hook / Template Pack)

More: [SETUP.md](./SETUP.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [CHANGELOG.md](./CHANGELOG.md)

Free and open source under the [MIT license](./LICENSE).
