# Grok Build (formerly Cursor) / Cursor Adapter

Zero-dependency Node.js >=20.11, `L1-cli-enforced`. Instructions and rules cannot intercept tools; the bundled CLI enforces protocol state. No native hooks, quota telemetry or automatic handoff are claimed.

```sh
node adapters/cursor/install.mjs --target <repo> --mode both --dry-run
node adapters/cursor/install.mjs --target <repo> --mode both
```

`--target` is the project root (default current directory). Each mode bundles `SKILL.md`, capabilities and `runtime/core/` in `<repo>/.agents/skills/auto-ship`:

| Mode | Generated project rules |
| --- | --- |
| `cursor` | `.cursor/rules/auto-ship.mdc` |
| `grok-build` | `.cursor/rules/auto-ship.mdc` for Desktop and `.grok/rules/auto-ship.md` for TUI |
| `both` (default) | Both paths, covering traditional Cursor and Grok Build Desktop / TUI |

The 2026-11-30 Grok Build rename does not imply a new Desktop rule path. Desktop uses MDC frontmatter (`alwaysApply: true`); TUI reads plain Markdown. See the [official rules documentation](https://docs.grok.com/build/agents-window/rules).

`--dry-run` validates every destination without writes; an existing owned skill/rule requires `--force`. Force refreshes only these files and the `auto-ship` skill, preserving sibling skills and unrelated rules. Symlink destinations/parents are rejected; use canonical project paths. Changing mode does not remove previously installed rules. Uninstall by removing only the skill and the generated auto-ship rules.

The skill preserves alpha.6 one-call startup, CAS checkpoint, candidate binding, light/standard review, verified receipt reuse, non-blocking P3 style findings and final displayBanner. Rules refer to the project-relative skill, so moving a project does not require rewriting machine paths.
