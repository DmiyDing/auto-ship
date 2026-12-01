# Changelog

All notable changes to `auto-ship` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0-beta.3] - 2026-12-01

### Changed

- Rename the npm package to `@dmiyding/auto-ship` and update the [npm badge](https://img.shields.io/npm/v/@dmiyding/auto-ship.svg) and installation commands to `npx @dmiyding/auto-ship install <host>`.
- Normalize npm repository and executable metadata.
- Document the live [SkillPay complete package](https://skillpay.alipay.com/shelf/product?productId=P0806000215876740&merchantId=2088412467029038): early-bird ¥9.9 one-time purchase, no trial; the MIT open-source core can be inspected first.

## [0.2.0-beta.2] - 2026-12-01

### Added

- Official audited brand assets: nine light/dark Chinese/English SVG logos and overviews.
- `auto-ship install <codex|claude-code|cursor|grok-build|antigravity>` forwards adapter flags and supports installation directly through npx.
- Installation, CRLF, canonical path and Windows short-path regression tests.

### Changed

- Rebuild README around a plain-language introduction, copyable AI installation and daily-use prompts, with architecture and developer reference below.
- Include official brand assets in the npm package.

### Fixed

- Resolve Git checkout identities through native real paths, normalize CRLF output, and compare Windows paths case-insensitively across workspace, candidate, policy, state, handoff and Claude hooks.
- Accept CRLF skill frontmatter and public attribution in hygiene tests.
- Open atomic-write staging files with writable handles before fsync so Windows preserves the same flush guarantees.

## [0.2.0-beta.1] - 2026-12-01

### Changed

- Prepare the public preview with package version `0.2.0-beta.1`, public GitHub repository metadata, homepage and issue tracker.
- Refine README and setup guidance around the zero-dependency Node.js state machine, quota-lean tiered review, and lossless cross-session / cross-host handoff.
- Document one-line installation for Codex (L2), Claude Code (L3 with loaded hooks), Grok Build / Cursor (L1), and Antigravity (L1), plus a CLI status banner example.
- Default startup/doctor diagnostics to repository-only read-only checks; host configuration, wrappers, architecture probes and interactive shell timing require `doctor --deep`.
- Replace unrestricted sandbox recommendations with workspace permissions and interactive approval guidance.
- Support `AUTO_SHIP_DISABLE_OSASCRIPT=1` with an honest disabled notification receipt.
- Add Open Core `pack-policy apply` with validated policy merges, explicit conflict override, symlink/output boundaries, and preservation of toolchain/notification settings.

## [0.2.0-alpha.7] - 2026-12-01

### Added

- Claude Code adapter with self-contained CLI, alpha.6 startup/checkpoint/review discipline, and optional zero-dependency PreToolUse / Stop hooks. Hooks enforce unconfirmed brief and unknown-effect gates for the exact checkout/session; registered hooks declare `L3-hook-enforced`, while skill-only installs declare `L1-cli-enforced`.
- Cursor / Grok Build (formerly Cursor) L1 adapter with project installer modes `cursor`, `grok-build`, and `both`. Desktop rules use `.cursor/rules/auto-ship.mdc`; TUI rules use `.grok/rules/auto-ship.md`.
- Both installers support dry-run and explicit force, preserve sibling skills and unrelated rules/hooks, reject symlink destinations, and bundle a standalone Node.js runtime with no external dependencies. Adapter regression coverage includes hook allow/block behavior, settings merge, native rule generation and isolated installation.

## [0.2.0-alpha.6] - 2026-11-30

### Added

- **Tiered quota-lean review policy (`reviewPolicy`):** `brief assess` and `startup` now emit a deterministic `reviewPolicy` (`tier: "light" | "standard"`, `reuseVerifiedEvidence: true`, and P1/P2 blocking criteria). Test-only, docs-only, and low-risk copy changes default to `light` single-pass diff review, while production logic, security/auth, and high-risk requests stay on `standard` independent review.
- **Sub-review cost visibility in `displayBanner`:** `displayBanner()` stays backward-compatible when no sub-reviewer usage is recorded and appends `· subrev <req>req/<tok>k` whenever `reviewerRequests` or `reviewerTokens` are recorded on `state.reviewed`.
- **Quota-lean review discipline in both host skills:** Both Codex and Antigravity `SKILL.md` adapters now enforce receipt reuse (forbidding independent reviewers from re-running already-passed full test/E2E suites when digest-bound receipts exist), explicit P1/P2 blocking criteria (marking pure style/wording preferences as non-blocking P3), skipping `auto-ship` for purely mechanical release/packaging scripts, and showing `displayBanner` on final delivery replies.

## [0.2.0-alpha.5] - 2026-11-29

### Added

- **Best-effort desktop notifications:** Async, zero-dependency macOS `osascript` notifications after CLI handoff claims, approved/blocked reviews, budget warnings/pauses, and completion/merge. A 1.5-second kill timeout bounds the child process; failures stay silent with `notified: false` receipts. Optional `policy.notifications` defaults to all four events; headless/non-macOS/CI sessions, `AUTO_SHIP_NO_NOTIFY=1`, and `--no-notify` skip delivery. Synchronous core state/checkpoint APIs remain unchanged.
- **Read-only progress snapshot:** `auto-ship status <abs-state.json> [--tail <N>]` (default 8) returns the display banner, latest handover banner when available, timeline tail, budgets, sub-review usage, and budget warning. New claim records retain their handover snapshot; older checkpoints remain readable.
- **Visible takeover and micro-fix discipline:** Both host skills require a banner on the first visible reply after claim/round authorization, timeline/status entry points, and a same-batch audit of adjacent P2 edge cases with targeted tests/typecheck before expensive E2E.

## [0.2.0-alpha.4] - 2026-11-29

### Added

- **Explicit local timeline and handover:** `timeline.md` beside `state.json` appends timestamped init, checkpoint, handoff prepare/claim, and authorize-round events using only statuses and counters. Compact summaries and checkpoint/claim receipts expose `displayBanner`; claim receipts include structured `handoverBanner` with both sessions, exact candidate, approved modules, and next action.
- **Budget reserve warning:** Non-terminal compact/checkpoint receipts expose `budgetWarning` when requests remaining are at most `max(8, ceil(maxRequests * 0.15))` or steps remaining are at most two. Both host skills require visible milestone/handover banners, the timeline path, and a clean paused checkpoint before heavy verification when warned.

### Fixed

- Partial `record-progress` / `checkpoint.progress` totals inherit omitted requests/steps while enforcing monotonic supplied totals.
- Invalid writer, phase, review/effect status, and delivery gate errors list allowed values. Checkpoint aggregates basic payload errors before reading state or acquiring locks, then rehearses state transitions before committing under CAS.
- Compact receipt size coverage allows the added banner and local timeline paths while retaining a bounded receipt.

## [0.2.0-alpha.3] - 2026-11-28

### Added — 1-Call Startup, Child Toolchain Guard & Sub-Review Accounting

- **One-Shot Startup (`auto-ship startup`):** Combines `doctor`, `workspace inspect`, `policy resolve`, and optional `brief assess` into a single CLI invocation, cutting startup bookkeeping from 3–4 calls down to 1.
- **Child Toolchain Guard & Symlink Audit (`doctor.envHint`, `node-modules-symlink`, `policy.toolchain`):** `doctor` now emits a ready-to-propagate `envHint.childCommandPrefix` (pinning the active Node bin dir and isolated `ZDOTDIR` when zsh startup is slow) so spawned reviewers/child agents never drift back to Rosetta x64 Node, and warns when `node_modules` is a symlink in isolated checkouts.
- **Sub-Review Overhead Accounting (`reviewerRequests` / `reviewerTokens`):** `record-review` and `checkpoint.review` accept optional `reviewerRequests` and `reviewerTokens`, surfaced as aggregated `subReviewUsage` in compact receipts so independent review costs are tracked alongside main-session budgets.
- **Ergonomic CLI Flags & Checkpoint Coverage:** Added `--rev` alias for `--expected-revision`, accepted no-op `--compact` on `checkpoint` and `workspace candidate` to avoid retry traps, printed inline usage hints on unknown options, and supported `confirmBrief` and `resumePaused` inside `checkpoint`.

## [0.2.0-alpha.2] - 2026-11-27

### Added — Token-Lean Batching, One-Shot Checkpoints & Worktree Doctor

- **Atomic Batch & One-Shot Checkpoint (`auto-ship batch`, `auto-ship checkpoint`, `--compact`):** Collapses multi-step bookkeeping (`sync-candidate`, `set-writer`, `record-evidence`, `record-review`, `record-effect`, `record-progress`, `set-phase`, `pause`, `complete`, `pack write`, and `handoff prepare`) into a single CLI call returning a compact summary receipt. State transitions commit atomically under one CAS lock, while `pack` size bounds, `prepareHandoff` preconditions, incompatible combinations (`complete + prepareHandoff`), and entry CAS revision (including pack-only / handoff-only calls) are validated before any write.
- **Linked Git Worktree Sandbox Check (`doctor` `worktree-git-dir`):** Detects linked Git worktrees whose shared `.git` common directory resides outside the checkout and emits exact `--add-dir` guidance to avoid sandbox `index.lock` / `FETCH_HEAD` permission failures.
- **Zero-Polling & Quota-Aware Skill Discipline:** Updated Codex and Antigravity `SKILL.md` adapters to mandate 1-call `checkpoint`/`batch` bookkeeping, ban high-context foreground `sleep`/`wait` polling loops, forbid terminal `stopped` on recoverable env/sandbox blocks, enforce `<5%` short-window graceful pause, and label Local vs Cross-Machine continuation blocks clearly.

### Fixed

- **Policy Budget Inheritance at `state init`:** `initialState()` now inherits repository `.auto-ship.json` / `.auto-ship/policy.json` `budgets` as the baseline before applying per-task `budgets` overrides (fixing silent fallback to default `maxRequests: 60`).
- **Candidate Sync While Paused (`round-budget-limit`):** `sync-candidate` on a `paused` task now rebinds `pendingDecision.head`/`digest` to the refreshed snapshot while still invalidating stale unmerged reviews, instead of stripping `pendingDecision` and failing state validation.

## [0.2.0-alpha.1] - 2026-11-25

### Added — Cross-Machine Engineering Enhancements & Open Core Contracts

- **Node.js 20 / 22 / 24 LTS Support (`>= 20.11.0`):** Cross-version test runner (`tests/run.mjs`), `Dirent.parentPath ?? entry.path` compatibility in Codex telemetry, and 3×3 CI matrix (`Node 20 / 22 / 24` × `Ubuntu / macOS / Windows`).
- **1-Second Environment Health Check (`auto-ship doctor`):** Detects Apple Silicon Rosetta x64 Node mismatches, slow interactive shell startups (>1s with isolated `ZDOTDIR` guidance), shadowing legacy skills (`codex-dev`, `codex-relay`, `clarify-first`), stale hardcoded Node paths in `PATH` and `~/.local/bin/*` CLI wrappers (with exact replacement commands), and host approval deadlocks.
- **50ms Acceptance Path Preflight (`core/src/preflight.mjs`):** Validates file and test paths referenced in `brief assess` and `state init` before expensive test runs, returning Top-3 fuzzy match candidates on typos while supporting explicit `allowNewPaths` for brand-new files.
- **Canonical State Directory & Cross-Machine Zero-Source Relay (`relay export` / `relay import`):** Enforces `<checkout>/<policy.stateDir>/<task-id>/state.json`, exports ≤3KB zero-source integrity-checked (`bundleDigest`) bundles stripped of source checkout paths, verifies live target `(head, digest)` + single-winner hard-link claim on import, and detects residual legacy `state.json` files outside `stateDir` instead of silently mixing them.
- **Host Execution Capability Probe (`core/src/probe.mjs`):** Integrated into `workspace inspect` and `doctor` to flag `AskForApproval=never` + restricted sandbox deadlock risks on turn 1 with recommended CLI startup flags.
- **Open Core / Pro Extension Contracts (`core/src/extensions.mjs`, `docs/050-open-core-and-extensions.md`):** Defined zero-dependency interfaces for `RelayTransport` (with built-in `LocalFileRelayTransport`), L3 `HookAdapter`, and `TemplatePack` without introducing payment SDKs or network calls into `core/`.

## [0.1.0-alpha.1] - 2026-11-24

### Added — Milestone 1 (Core Protocol, Repo Policy, Codex Adapter)

- **Core Protocol & Unified CLI (`core/`):**
  - Pure Node.js 24, zero-dependency CLI (`core/bin/auto-ship.mjs`) with subcommands `workspace`, `policy`, `brief`, `state`, `pack`, and `handoff`.
  - **Brief Compiler (`core/src/brief.mjs`):** Deterministic colloquial triage (`direct` for clear small tasks vs `confirm-brief` with 1–2 concise choices for vague/high-risk tasks) and `brief-pending` execution gate.
  - **Candidate Digest (`core/src/candidate.mjs`):** Deterministic SHA-256 fingerprint binding Git `HEAD`, staged index diff, and working-tree file contents while excluding private `stateDir`.
  - **State Machine (`core/src/state.mjs`):** Strict duplicate-key-rejecting JSON parser, CAS `revision` optimistic lock, atomic `fsync` writes, automatic review invalidation (`approved` → `stale`) on any code edit, decoupled `deliveryGate` (`local-candidate` / `patch` / `pr` / `merge`), `pending/done/unknown/cancelled` external effect guard, monotonic cross-session budgets (`requests`, `steps`, `autoHops`, `reviewAttempts`, `microFixAttempts`), `resume-paused` (preserving counters within budget), `authorize-round` (archiving old totals), and pre-read anti-hijacking (`--new-task` / `--reference-only`).
  - **Resume Pack & Handoff (`core/src/pack.mjs`, `core/src/handoff.mjs`):** ≤3,000 UTF-8 byte `resume-pack.md`, writer quiescence check, hop reservation, and atomic hard-link `offer/claim` single-winner locking.
- **Repository Policy (`core/src/policy.mjs`, `examples/repo-policy/`):** `.auto-ship.json` schema validation with safe defaults and `minimal.json` / `strict-pr.json` examples.
- **Codex Adapter (`adapters/codex/`):** Honest `L2-telemetry-and-handoff` `capabilities.json`, dual-format rollout telemetry parser with policy-configurable thresholds, Codex `SKILL.md`, and self-contained side-by-side `install.mjs` that never modifies `codex-dev` or `codex-relay`.
- **Numbered Documentation & Verification:** `docs/000–040`, `SETUP.md`, 8 core invariant unit tests, end-to-end same-host relay test, Codex adapter tests, and repository hygiene checks.

### Added — Milestone 2 (Antigravity Adapter, Cross-Host Relay, OSS Standards)

- **Antigravity Adapter (`adapters/antigravity/`):**
  - Honest `L1-cli-enforced` `capabilities.json` declaring conversation-context identity (`antigravity:<id>`), native choice UI, and explicit non-claim of local token telemetry or bundled `PreToolUse` hooks.
  - Antigravity-compliant `skills/auto-ship/SKILL.md` with progressive-disclosure `references/cross-host-relay.md` and `resources/handoff-template.md`.
  - Self-contained side-by-side `install.mjs` supporting `--scope global|workspace`, `--dry-run`, `--force`, and sibling skill protection.
- **Cross-Host Relay & Adapter Tests:**
  - `tests/adapters/antigravity.test.mjs` validating capability manifest, `SKILL.md` frontmatter, dry-run, and isolated install.
  - `tests/integration/cross-host-relay.test.mjs` verifying bidirectional `Codex → Antigravity` and `Antigravity → Codex` real-Git relay, live dirty candidate binding, budget/review count inheritance, concurrent dual-host claim race lock, and `auto-hop-limit` enforcement.
- **Open-Source Standards & Cross-Platform CI:**
  - Rewritten `README.md`, plus `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, enriched `package.json`, and GitHub Actions CI matrix across macOS, Ubuntu, and Windows on Node.js 24.
