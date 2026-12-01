<p align="center"><strong>简体中文 · <a href="./README.en.md">English</a></strong></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-zh-dark.svg">
  <img src="assets/brand/logo-zh.svg" alt="auto-ship — 把需求交给 AI，把交付交给协议" width="680">
</picture>

[![CI](https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml/badge.svg)](https://github.com/DmiyDing/auto-ship/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20.11-339933.svg)](./package.json)
[![npm](https://img.shields.io/npm/v/@dmiyding/auto-ship.svg)](https://www.npmjs.com/package/@dmiyding/auto-ship)

官网：[autoship.dingdada.dev](https://autoship.dingdada.dev/) · [SkillPay 完整版（¥9.9 买断）](https://skillpay.alipay.com/shelf/product?productId=P0806000215876740&merchantId=2088412467029038)

## 30 秒看懂

让 AI 写代码，最烦的常常不是写不出来，而是改着改着跑偏、反复审核烧额度、换个窗口又要从头解释。**auto-ship 是装进你的 AI 编程工具里的交付助手**，帮你管好三件事：

1. **需求不乱改**：先记清楚要做什么、做到什么算完成；模糊需求只问关键的 1–2 个问题。
2. **复审不打地鼠烧额度**：小改走快审，已有测试结果能复用就复用；只让真正影响功能、安全或交付的问题挡住完成。
3. **换窗口、换 AI 不失忆**：留下任务、改动、测试结果和剩余额度的交接单，下一个 AI 核对后接着做。

纯 Node.js **>=20.11 + Git**，零运行时依赖。当前为 **v0.2.0-beta.3 公开预览**。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/overview-zh-dark.svg">
  <img src="assets/brand/overview-zh.svg" alt="auto-ship：需求确认、证据绑定与跨 AI 接力流程" width="100%">
</picture>

## 小白一键安装：复制给你的 AI

把下面整段发给 Claude Code、Codex、Grok Build（Cursor）或 Antigravity：

```text
请帮我安装 auto-ship：https://github.com/DmiyDing/auto-ship
先识别你当前的宿主并检查 Node.js >=20.11 和 Git。
使用 npx @dmiyding/auto-ship install <host> 安装，host 选 codex、claude-code、
cursor、grok-build 或 antigravity。Claude Code 加 --with-hooks；
Cursor / Grok Build 使用当前项目作为 --target，按需选择 --mode both。
先 --dry-run 核对位置，再正式安装；保留其他技能和无关配置。
已有安装仅对 auto-ship 自身用 --force 刷新。
若 npm 尚未提供这个版本，从上述 GitHub 仓库克隆后运行对应
node adapters/<host>/install.mjs；grok-build 使用 cursor 安装器。
安装后用安装目录里的 runtime/core/bin/auto-ship.mjs --help 和
startup --cwd <我的项目> --request "验证安装" --skip-shell-timing 验通。
Claude Code 请提醒我重启并在 /hooks 确认加载。最后告诉我装在哪、如何使用。
```

npm 版本以徽章为准；若尚未发布 beta.3，请使用提示词中的 GitHub 安装方式。完整步骤、安装位置与卸载见 [SETUP.md](./SETUP.md)。

## 开发者：npx 一行安装

```sh
npx @dmiyding/auto-ship install claude-code --with-hooks
npx @dmiyding/auto-ship install codex
npx @dmiyding/auto-ship install cursor --target . --mode both
npx @dmiyding/auto-ship install antigravity
```

Grok Build 也可用 `npx @dmiyding/auto-ship install grok-build --target .`（默认 `--mode grok-build`）。所有安装器支持 `--dry-run`，已有安装用 `--force` 更新。Cursor 的 `--target` 是项目目录；其他宿主的 `--target` 是技能目的目录。

| 宿主 | 安装位置 / 保障边界 |
| --- | --- |
| Codex | `~/.agents/skills/auto-ship`；L2 状态 CLI、遥测与接力 |
| Claude Code | `~/.claude/skills/auto-ship`；加载可选 Hook 后 L3，否则 L1 |
| Cursor / Grok Build | 项目 `.agents/skills/auto-ship` 与 Desktop / TUI 规则；L1 |
| Antigravity | `~/.gemini/config/skills/auto-ship`；L1 指令 + CLI 校验 |

## 装完怎么用：三条日常提示词

**小改，省额快审：**

```text
用 auto-ship 把这个按钮文案改成“保存”。如果评估为低风险小改，走 light，
复用有效测试回执，只做一次小上下文 diff 审核，仅真实 P1/P2 阻断。
```

**正经功能开发，开 PR：**

```text
用 auto-ship 开发下面这个功能：[填写需求]。先明确范围和验收标准，
完成实现与项目检查，按风险分级审核，复用回执，通过后创建 PR。
不要自动合并或部署，最后给我 PR 链接和终端状态条。
```

**额度告急，换窗口无损接力：**

```text
用 auto-ship 保存当前进度并停写，记录任务、候选、验证证据、未完成动作
和累计预算。生成接力包与不超过 6 行的续跑提示词，供新窗口或另一个 AI
核对候选后认领继续；请求数和审核次数不要归零。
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
6. [050 Open Core and Extensions](./docs/050-open-core-and-extensions.md) — Open Core / Pro 商业分层与插件接口契约（Cloud Relay / L3 Hook / Template Pack）

其他仓库文档：[SETUP.md](./SETUP.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [CHANGELOG.md](./CHANGELOG.md)

---

## Open-Core vs 完整开箱版（SkillPay）

核心引擎、四端基础适配与 `pack-policy apply` 契约永久 MIT 开源。

| 能力 | Open-Core（本仓库） | 完整开箱版（SkillPay） |
| --- | --- | --- |
| 核心引擎与开放契约 | 完整状态机、CLI 与 `pack-policy apply` 契约，永久 MIT | 基于相同开放核心扩展 |
| 宿主适配 | Codex、Claude Code、Grok Build / Cursor、Antigravity 四端基础适配 | 国内多宿主单包自适应，含 Qoder / WorkBuddy / OpenClaw |
| 技术栈策略 | 开放策略契约与基础示例 | 6 套生产级技术栈策略包 |
| Hook 与工程指南 | 开源参考实现与基础文档 | 生产级 L3 Hook 套件、实战工程剧本与中文快速上手 |

[前往 SkillPay 购买完整开箱版](https://skillpay.alipay.com/shelf/product?productId=P0806000215876740&merchantId=2088412467029038)：**早鸟 ¥9.9 买断，无试用**。核心引擎 MIT 开源，可先验货。

Battle-tested in [Botogether](https://dmiyding.github.io/botogether/)
