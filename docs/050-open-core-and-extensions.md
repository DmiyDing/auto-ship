# 050 Open Core and Extension Contracts

*Builds on [040 Adapters and Policy](./040-adapters-and-policy.md).*

`auto-ship` follows a clean **Open Core** architecture so individual developers get a complete, self-contained, zero-dependency engineering delivery toolkit under MIT, while teams and multi-host power users can plug in optional Pro extensions without bloating or locking down the core protocol.

## Boundary Matrix

| Layer | License / Distribution | Scope |
| --- | --- | --- |
| **Open Core** | MIT (this repository) | Complete `core/` state machine & CLI (`brief`, `workspace`, `policy`, `state`, `pack`, `handoff`, `relay export/import`, `doctor`, `preflight`, `hostProbe`), local file `RelayTransport`, open reference adapters (`adapters/codex` L2, `adapters/antigravity` L1), numbered documentation, minimal repo-policy examples. |
| **Pro Extensions** | External packages / skill distribution (future) | 1. **L3 Native Hook Interception Adapters** (`Claude Code` `PreToolUse`/`Stop`, `Cursor`, `Codex CLI`, `Antigravity` hooks)<br>2. **Industry Template Packs** (frontend E2E, database migration, mobile release, compliance review)<br>3. **Zero-Source Cloud Relay** (cross-machine encrypted relay of ≤3KB `auto-ship-relay-bundle` payloads, zero source code upload) |

## Non-Negotiable Core Guarantees

- **Zero payment SDK or network calls in `core/`.** The Open Core works 100% offline with Node.js 20 / 22 / 24 LTS and zero third-party dependencies.
- **No crippled safety semantics.** CAS `revision`, candidate `head + digest`, automatic review invalidation, `unknown` effect locks, budget inheritance, and anti-hijacking are always part of Open Core.
- **Zero-source relay invariant.** Both local and Pro Cloud Relay transports are bound by `validateRelayBundle` (`≤ 3,072 UTF-8 bytes`, `bundleDigest` SHA-256 verified, no source code, no machine-local absolute paths).

## Pluggable Contracts (`core/src/extensions.mjs`)

1. **`RelayTransport`** (`push(bundle)` / `pull(relayId)` / `ack(relayId, { claimedBy })`):
   - Reference open implementation: `createLocalFileRelayTransport(dir)`.
   - Pro Cloud Relay implements the exact same three methods over HTTPS/WebSocket while enforcing zero-source bundle validation.
2. **`HookAdapter` (`L3-full-interception`)**:
   - Standard events: `PreToolUse`, `PostToolUse`, `Stop`, `BeforeHandoff`, `BeforeComplete`.
   - Standard exit codes: `0` (`allow`), `2` (`block`), `1` (`error`).
3. **`TemplatePack`**:
   - Declarative domain acceptance criteria, checks, `serialGroups`, budgets, and prohibitions composed onto a repository policy via `applyTemplatePackToPolicy(basePolicy, pack)`.

## Apply a Template Pack (Open Core and Pro)

```sh
node core/bin/auto-ship.mjs pack-policy apply pack.json --cwd /path/to/repo
```

The CLI validates the pack and merged policy before writing `.auto-ship.json`.
Existing toolchain and notification settings are preserved; prohibitions are combined.
Conflicting explicitly configured fields are rejected with their names; `--force` allows
those overrides. `--out <path>` writes an alternative policy inside the repository
(relative paths resolve from the repository root); symlink outputs are rejected.
Check commands remain declarative and are never executed by this command.

`startup` and `doctor` default to repository-only read-only diagnostics. Use
`doctor --deep` explicitly for host-wide configuration/wrapper inspection and
interactive shell timing. `AUTO_SHIP_DISABLE_OSASCRIPT=1` skips desktop notification
execution and returns `notified: false, reason: "disabled"`.
