<p align="center"><strong><a href="./README.md">简体中文</a> · English</strong></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-en-dark.svg">
  <img src="assets/brand/logo-en.svg" alt="auto-ship — Give AI the task. Let the protocol handle delivery." width="680">
</picture>

[![CI](https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml/badge.svg)](https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20.11-339933.svg)](./package.json)
[![npm](https://img.shields.io/npm/v/@dmiyding/auto-ship.svg)](https://www.npmjs.com/package/@dmiyding/auto-ship)

Website: [autoship.dingdada.dev](https://autoship.dingdada.dev/) · [SkillPay full edition (¥9.9 one-time purchase)](https://skillpay.alipay.com/shelf/product?productId=P0806000215876740&merchantId=2088412467029038)

## Understand it in 30 seconds

The frustrating part of AI coding is often scope drift, repeated reviews that burn your quota, and having to explain everything again in a new window. **auto-ship is a delivery assistant installed in your AI coding tool**, helping you manage three things:

1. **Keep requirements on track:** record the goal and acceptance criteria first; ask only 1–2 key questions when requirements are unclear.
2. **Avoid review whack-a-mole:** use light reviews for small changes, reuse valid test receipts, and block delivery only for real functional, security, or delivery defects.
3. **Continue across windows and AI tools:** preserve the task, changes, test evidence, and remaining budget so the next agent can verify the candidate and continue.

Requires only **Node.js >=20.11 + Git**, with zero runtime dependencies. Currently **v0.2.0-beta.3, public preview**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/overview-en-dark.svg">
  <img src="assets/brand/overview-en.svg" alt="auto-ship: requirements, snapshot-bound verification, and cross-AI handoff" width="100%">
</picture>

## Copy this installation prompt to your AI

Send this entire block to Claude Code, Codex, Grok Build (Cursor), or Antigravity:

```text
Please install auto-ship: https://github.com/DmiyDing/auto-ship
Identify your current host and check Node.js >=20.11 and Git first.
Use npx @dmiyding/auto-ship install <host>, choosing codex, claude-code,
cursor, grok-build, or antigravity. Add --with-hooks for Claude Code.
For Cursor / Grok Build, use the current project as --target and choose
--mode both if needed. Run --dry-run first, then install; preserve other
skills and unrelated configuration. Use --force only to refresh auto-ship.
If this version is not yet on npm, clone the GitHub repository above and
run node adapters/<host>/install.mjs; grok-build uses the cursor installer.
Verify installation using runtime/core/bin/auto-ship.mjs --help from the
installed directory, then startup --cwd <my-project> --request "Verify
installation" --skip-shell-timing. For Claude Code, remind me to restart
and confirm loading in /hooks. Report the install location and usage.
```

The npm badge shows the published version. If beta.3 is not available, use the GitHub fallback in the prompt. See [SETUP.md](./SETUP.md) for full steps, installation paths, and uninstall instructions.

## Developers: install with npx

```sh
npx @dmiyding/auto-ship install claude-code --with-hooks
npx @dmiyding/auto-ship install codex
npx @dmiyding/auto-ship install cursor --target . --mode both
npx @dmiyding/auto-ship install antigravity
```

For Grok Build, use `npx @dmiyding/auto-ship install grok-build --target .` (defaults to `--mode grok-build`). Every installer supports `--dry-run`; use `--force` to update an existing installation. For Cursor / Grok Build, `--target` is the project directory; for other hosts, it is the destination skill directory.

| Host | Install location / assurance boundary |
| --- | --- |
| Codex | `~/.agents/skills/auto-ship`; L2 state CLI, telemetry, and handoff |
| Claude Code | `~/.claude/skills/auto-ship`; L3 with optional hooks loaded, otherwise L1 |
| Cursor / Grok Build | Project `.agents/skills/auto-ship` and Desktop / TUI rules; L1 |
| Antigravity | `~/.gemini/config/skills/auto-ship`; L1 instructions + CLI validation |

## Three everyday usage prompts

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
6. [050 Open Core and Extensions](./docs/050-open-core-and-extensions.md) — Open-Core / Pro boundaries and extension contracts (Cloud Relay / L3 Hook / Template Pack)

More: [SETUP.md](./SETUP.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [CHANGELOG.md](./CHANGELOG.md)

## Open-Core vs full edition (SkillPay)

The core engine, basic adapters for four host families, and the `pack-policy apply` contract remain MIT open source.

| Capability | Open-Core (this repository) | Full edition (SkillPay) |
| --- | --- | --- |
| Core engine and open contracts | Complete state machine, CLI, and `pack-policy apply` contract under MIT | Extends the same open core |
| Host adapters | Basic Codex, Claude Code, Grok Build / Cursor, and Antigravity adapters | Single multi-host package, including Qoder / WorkBuddy / OpenClaw |
| Stack policies | Open policy contract and basic examples | Six production-oriented technology-stack policy packs |
| Hooks and guides | Open reference implementations and basic documentation | Production-oriented L3 hook suite, practical engineering playbooks, Chinese quickstart |

[Buy the full edition on SkillPay](https://skillpay.alipay.com/shelf/product?productId=P0806000215876740&merchantId=2088412467029038): **early-bird ¥9.9, one-time purchase**. The MIT core is available to inspect before buying. L3 interception depends on host support and loaded hooks.
