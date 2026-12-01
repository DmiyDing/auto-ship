<div align="center">

<p><strong>简体中文 · <a href="./README.en.md">English</a></strong></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-zh-dark.svg">
    <img src="assets/brand/logo-zh.svg" alt="auto-ship — 用更少的 Token，让 AI 持续接力拿到大结果" width="360">
  </picture>
</p>

<h3>用更少的 Token，让 AI 持续接力拿到大结果</h3>

<p>
  <a href="https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml"><img src="https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node-%3E%3D20.11-339933.svg" alt="Node >= 20.11"></a>
  <a href="https://www.npmjs.com/package/@dmiyding/auto-ship"><img src="https://img.shields.io/npm/v/@dmiyding/auto-ship.svg" alt="npm version"></a>
</p>

<p>
  <strong><a href="https://autoship.dingdada.dev/">🌐 官方网站</a></strong> &nbsp;·&nbsp;
  <strong><a href="#-小白一键安装复制给你的-ai">⚡ 10 秒一键安装</a></strong> &nbsp;·&nbsp;
  <strong><a href="#-装完怎么用3-句白话直接照抄">💬 装完怎么用</a></strong> &nbsp;·&nbsp;
  <strong><a href="https://www.npmjs.com/package/@dmiyding/auto-ship">📦 npm</a></strong>
</p>

<p><sub>永久免费 · MIT 开源 · 零运行时依赖 · 支持 <strong>Claude Code · Codex · Grok Build (Cursor) · Antigravity</strong></sub></p>

</div>

---

## 💡 30 秒看懂：它能帮你省什么心？

用 AI 写代码，最让人抓狂的往往不是写不出来，而是：**没问清就改坏十几个文件、复审反复挑小毛病烧干额度、上下文爆了换窗口立刻失忆**。

**`auto-ship` 是装进你现有 AI 编程工具里的「交付管家」**，只用纯 Node.js（>=20.11）+ Git，帮你盯死三件事：

1. **先对焦，再动手（不乱改）**：清晰小需求直接开干；模糊或高风险需求只问 1–2 个选择题，编译成确认任务卡后再改代码。
2. **省一半审核额度（不打地鼠）**：小改走 `light` 快审，测试与审核回执绑定 `HEAD + 文件指纹`（偷改一行自动作废旧通过），复用有效测试回执，只拦真实 Bug，不为措辞来回循环。
3. **换窗口 / 换 AI 不失忆（无损接力）**：任务进度、改动指纹、已验回执与累计预算全部写入本地账本，换个新对话或换另一个 AI 发一句话立刻接着干。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/overview-zh-dark.svg">
    <img src="assets/brand/overview-zh.svg" alt="auto-ship：需求确认、证据绑定与跨 AI 接力流程" width="96%">
  </picture>
</p>

---

## ⚡ 小白一键安装：复制给你的 AI

不会命令行？把下面整段直接发给 **Claude Code、Codex、Grok Build（Cursor）或 Antigravity**，它会自动帮你检查环境并装好：

```text
请帮我安装 auto-ship：https://github.com/DmiyDing/auto-ship
先识别你当前的宿主并检查 Node.js >=20.11 和 Git。
使用 npx @dmiyding/auto-ship install <host> 安装，host 选 codex、claude-code、
cursor、grok-build 或 antigravity。Claude Code 加 --with-hooks；
Cursor / Grok Build 使用当前项目作为 --target，按需选择 --mode both。
先 --dry-run 核对位置，再正式安装；保留其他技能和无关配置。
已有安装仅对 auto-ship 自身用 --force 刷新。
安装后用安装目录里的 runtime/core/bin/auto-ship.mjs --help 和
startup --cwd <我的项目> --request "验证安装" --skip-shell-timing 验通。
Claude Code 请提醒我重启并在 /hooks 确认加载。最后告诉我装在哪、如何使用。
```

完整安装路径、验证与卸载说明见 [SETUP.md](./SETUP.md)。

## 🛠️ 开发者：npx 一行安装

```sh
npx @dmiyding/auto-ship install claude-code --with-hooks
npx @dmiyding/auto-ship install codex
npx @dmiyding/auto-ship install cursor --target . --mode both
npx @dmiyding/auto-ship install grok-build --target .
npx @dmiyding/auto-ship install antigravity
```

所有安装器均支持 `--dry-run` 预览，更新时加 `--force` 仅刷新 `auto-ship` 自身、不触碰同级技能。Cursor / Grok Build 的 `--target` 为项目目录；其他宿主的 `--target` 为技能安装目录。

| 宿主 | 默认安装位置 | 保障边界 |
| --- | --- | --- |
| **Codex** | `~/.agents/skills/auto-ship` | **L2** 状态 CLI、本地遥测与无损接力 |
| **Claude Code** | `~/.claude/skills/auto-ship` | 加载可选 Hook 后 **L3** 门禁，否则 **L1** |
| **Grok Build / Cursor** | 项目 `.agents/skills/auto-ship` 与规则文件 | **L1** 项目规则 + 状态 CLI 校验 |
| **Antigravity** | `~/.gemini/config/skills/auto-ship` | **L1** 技能指令 + 状态 CLI 校验 |

## 💬 装完怎么用：3 句白话直接照抄

不用懂技术术语，像平时跟 AI 聊天一样提需求，前面加上「用 auto-ship」就行：

**1. 从零做个完整网站（大项目先对齐再交付）：**

```text
用 auto-ship 帮我做一个给孩子用的英语启蒙学习网站，带单词点读和插画卡片。
先问我 1–2 个关键问题确认清楚再动手，做好后帮我检查能不能正常打开使用。
```

**2. 顺手改细节、极省 Token（调配色 / 改文案 / 修错别字）：**

```text
用 auto-ship 帮我把首页按钮改大一点、配色更温暖，顺便修掉几个错别字。
这是小改动，用最省额度的方式快速改完核对好就行。
```

**3. 对话快到上限，换窗口 / 换 AI 接着干（不失忆、不返工）：**

```text
这个对话快到上限了，用 auto-ship 帮我把现在的进度存好，给我一段接力话术，
我开个新窗口（或换另一个 AI）直接接着把剩下的做完。
```

CLI `displayBanner` 的真实终端状态条格式（数字随任务变化）：

```text
[auto-ship · Hop 0/2 · Rev 8 · completed · req 14/60 · review 1/3 · subrev 3req]
```

## 三层保障：开发者关心的硬边界

| 层 | 实现 | 能保证什么 |
| --- | --- | --- |
| L1 技能指令 | `adapters/<host>/` 中的 `SKILL.md` | 少提问、影响面搜索、串行 build/E2E、简短交接；依赖 AI 遵守 |
| L2 确定性内核 | `core/` 零依赖状态 CLI | 严格 JSON、CAS revision、需求确认、候选 `HEAD + digest`、审核失效、预算累计与接力锁 |
| L3 宿主能力 | 宿主权限 / 可选 Claude Code Hook | 只在宿主实际支持并加载时拦截工具；不把提示词说成硬拦截 |

项目可通过 `.auto-ship.json` 自定 `checks`、`serialGroups`、`stateDir`、交付门禁与预算。适配器通过 `capabilities.json` 如实声明能力，保持薄桥接。默认 `.auto-ship/` 是私有任务状态，须放入目标项目 `.gitignore`。

## 痛点对比

| 常见情况 | auto-ship 的处理 |
| --- | --- |
| 口语需求直接开写，改偏后返工 | Brief Compiler 编译任务卡；清晰小需求直行，模糊或高风险仅问关键问题 |
| 口头说“测过了”，实际已改代码 | 验证绑定 `HEAD + 脏树 SHA-256`；改动后旧批准自动失效 |
| 重复跑全套测试，反复为措辞复审 | light / standard 分级，复用候选绑定回执，仅 P1/P2 阻断 |
| 换窗口后请求数、审核次数归零 | 单调累计预算，只有明确授权开新轮才能归档旧账 |
| push / PR 超时后盲目重试 | `unknown` 外部效果必须先核销；未核销不能完工 |
| 旧检查点误触发恢复 | 新任务读盘前拒绝恢复；接力须匹配目标与规范 checkout |

## 开发与 CLI 参考

```sh
git clone https://github.com/DmiyDing/auto-ship.git
cd auto-ship
npm test
npm run test:hygiene
node core/bin/auto-ship.mjs --help
```

无需 `npm install`；Node 20 / 22 / 24 在 macOS、Ubuntu、Windows 上运行 CI。可用 `npm run test:core`、`test:integration`、`test:adapters` 分组验证。

| 命令 | 用途 |
| --- | --- |
| `install <host> [flags]` | 转发对应宿主安装器 |
| `startup --cwd <repo> --request <text>` | 一次读取 doctor、workspace、policy 与需求评估 |
| `status <abs-state.json> [--tail <N>]` | 横幅、时间线、预算与审核开销 |
| `workspace inspect` / `workspace candidate` | 只读仓库探测 / 候选摘要 |
| `brief assess --request <text>` | 需求分流与验收路径预检 |
| `checkpoint <abs-state.json> --rev <N> --data <JSON>` | 一次提交状态、证据、审核与交接变更 |
| `pack-policy apply <pack.json> --cwd <repo>` | 校验并合并策略模板 |
| `handoff prepare\|claim\|status` | 同机原子交接，继承累计预算 |
| `relay export\|import` | 跨机小体积接力包，不携带源码与本机路径 |

所有命令与参数见 `--help`，协议详见以下文档。

## 文档导航（按顺序阅读）

文档遵循编号递增范式，每篇仅依赖前文已引入的概念：

1. [000 Philosophy](./docs/000-philosophy.md) — 注意力最小化哲学与三层保障边界
2. [010 Brief Compiler](./docs/010-brief-compiler.md) — 口语分流、1–2 选择题确认与任务卡契约
3. [020 State and Delivery](./docs/020-state-and-delivery.md) — 状态机、CAS/`revision`、候选摘要、`deliveryGate` 与外部效果
4. [030 Relay Handoff](./docs/030-relay-handoff.md) — 跨会话/跨 AI 接力协议、硬链接并发锁、预算继承与防劫持
5. [040 Adapters and Policy](./docs/040-adapters-and-policy.md) — Repo Policy 契约、能力声明、降级等级与共存安装
6. [050 Extension Contracts](./docs/050-open-core-and-extensions.md) — 扩展接口契约（RelayTransport / L3 Hook / Template Pack）

其他仓库文档：[SETUP.md](./SETUP.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [CHANGELOG.md](./CHANGELOG.md)

永久免费，采用 [MIT 许可证](./LICENSE)。

Battle-tested in [Botogether](https://dmiyding.github.io/botogether/)
