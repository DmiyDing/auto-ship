# Claude Code Adapter

Zero-dependency Node.js >=20.11 adapter. The bundled `runtime/core/` provides the protocol state machine; `SKILL.md` preserves alpha.6 one-call startup, checkpoint batching, light/standard review, receipt reuse, P1/P2 blocking and displayBanner discipline.

```sh
node adapters/claude-code/install.mjs --dry-run
node adapters/claude-code/install.mjs --with-hooks
node adapters/claude-code/install.mjs --target <claude-config>/skills/auto-ship --with-hooks --dry-run
```

Default target: `~/.claude/skills/auto-ship`. `--target` is the exact skill directory and must end in `auto-ship`. `--force` refreshes only that skill. Sibling skills are never changed; symlinks in the target path are rejected (use its canonical path).

`--with-hooks` merges command hooks into `<claude-config>/settings.json` (two directories above the skill target), preserving all unrelated settings and hooks. Existing matching commands are deduplicated. Dry-run performs validation without writing. Restart Claude Code and verify registration in `/hooks`; capability `L3-hook-enforced` applies only while the hooks are loaded. Without registration the adapter is `L1-cli-enforced`. To disable, remove the two installed command entries from settings; deleting the skill alone leaves dangling hooks.

## Task gates and boundaries

Create task state through the CLI with owner `claude-code:<session_id>` matching the host hook JSON. The hooks discover the policy-configured stateDir only inside the current Git checkout and compare canonical checkout and exact owner. Taskless repositories, non-Git directories, and other sessions pass through. No global task history is loaded. Invalid state/configuration in a discovered task directory fails closed with a diagnostic.

Both events block with exit code 2 and stderr when the associated task has an unconfirmed `brief-pending`/draft brief or an `unknown` effect. Stop does not skip this gate when `stop_hook_active` is set. Once gated, tools remain blocked: use an external terminal to run CLI `state confirm-brief` after explicit user approval, or `state record-effect` to reconcile externally verified results, then retry. These are task gates, not telemetry, a sandbox, or full interception of commands targeting a different checkout.

The HookAdapter event/decision contract is reused from `core/src/extensions.mjs` (there is no separate `core/src/hooks.mjs` in the alpha.6 baseline). Hooks use its validated allow/block decisions and exit codes, without duplicating state transitions. The manifest intentionally declares the narrower `L3-hook-enforced`, not `L3-full-interception`.

Host contract: [Claude Code hooks reference](https://code.claude.com/docs/en/hooks).
