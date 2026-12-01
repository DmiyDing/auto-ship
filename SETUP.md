# Setup — 30 秒安装

`auto-ship` 用 **零外部依赖的纯 Node 状态机**绑定交付证据，以 **light / standard 分级复审**避免审核打地鼠与重复消耗额度，并支持 **跨会话 / 跨宿主无损接力**，继承任务、证据与累计预算。

需要 **Node.js >= 20.11（兼容 20 / 22 / 24）和 Git**，无需 `npm install`。

```sh
git clone https://github.com/DmiyDing/auto-ship.git
cd auto-ship
```

## 1. 选择宿主安装

可直接通过 npm 安装，无需克隆仓库：

```sh
npx @dmiyding/auto-ship install codex
npx @dmiyding/auto-ship install claude-code --with-hooks
npx @dmiyding/auto-ship install cursor --target <target-repo> --mode both
npx @dmiyding/auto-ship install grok-build --target <target-repo>
npx @dmiyding/auto-ship install antigravity
```

npm 可用版本以 [npm 徽章](https://img.shields.io/npm/v/@dmiyding/auto-ship.svg)为准；若尚未发布 beta.3，可使用下方源码安装方式。

以下命令在 auto-ship 仓库根目录执行，`<target-repo>` 替换为你的项目目录。均可追加 `--dry-run` 预览；安装器保护其他技能与无关规则，已有 auto-ship 安装需显式 `--force` 更新。

| 宿主 | 保障等级与安装位置 | 一行安装命令 |
| --- | --- | --- |
| **Codex (L2)** | 遥测与接力；`~/.agents/skills/auto-ship` | `node adapters/codex/install.mjs` |
| **Claude Code (L3 Hook)** | 加载 Hook 后生效；`~/.claude/skills/auto-ship` | `node adapters/claude-code/install.mjs --with-hooks` |
| **Grok Build / Cursor (L1)** | 项目技能与 Desktop / TUI 规则 | `node adapters/cursor/install.mjs --target <target-repo> --mode both` |
| **Antigravity (L1)** | `~/.gemini/config/skills/auto-ship` | `node adapters/antigravity/install.mjs` |

Claude Code：重启后在 `/hooks` 确认注册；未加载 Hook 时仅 L1。Hook 只对当前 checkout / session 的未确认任务卡与未知外部效果设门禁。L1 指令不能拦截宿主工具，协议状态由 CLI 校验。

Antigravity 项目内安装可用 `node adapters/antigravity/install.mjs --scope workspace --cwd <target-repo>`。适配器均自包含 `runtime/core/`，不依赖原始克隆目录。

## 2. 验证与可选项目策略

```sh
node -v
npm test
npm run test:hygiene
```

按需复制 `examples/repo-policy/minimal.json` 或 `strict-pr.json` 到 `<target-repo>/.auto-ship.json`，调整 `checks` 与 `delivery.defaultGate`。将默认私有状态目录 `.auto-ship/` 加入目标项目的 `.gitignore`，然后验证：

```sh
node core/bin/auto-ship.mjs policy resolve --cwd <target-repo>
```

## 3. 开始交付

告诉你的 coding agent：

> 使用 auto-ship 完成这项任务，按分级审核复用验证回执，并在完成或交接时显示 displayBanner。

终端状态栏示例：

```text
[auto-ship · Hop 0/2 · Rev 13 · completed · req 24/60 · review 1/3 · subrev 9req]
```

切换会话或宿主时，由 agent 生成接力包并核对候选，继承累计请求与审核预算。详见 [接力协议](./docs/030-relay-handoff.md)；卸载与文档导航见 [README.md](./README.md)。

Battle-tested in [Botogether](https://dmiyding.github.io/botogether/)
