# auto-ship

> 把需求交给 AI，把状态、审核和接力交给 auto-ship。

面向开源开发者的本地 Git 交付协议与技能工具包，**v0.2.0-beta.1 公开预览**。

- **零外部依赖的纯 Node 状态机**：Node.js >= 20.11 + Git 即可运行，无需 `npm install` 或常驻服务；以 `HEAD + digest` 绑定候选与验证证据。
- **防审核打地鼠，省额分级复审**：文档与小改动用 `light` 单次 diff 审核；生产逻辑与高风险改动用 `standard` 独立审核。复用有效测试回执，仅真实 P1/P2 缺陷阻断，措辞偏好不触发微修循环。
- **跨会话 / 跨宿主无损接力**：保存任务卡、候选、证据与预算，换窗口或换 AI 继续工作，请求数与审核次数不会归零。

## 30 秒上手与四端支持

```sh
git clone https://github.com/DmiyDing/auto-ship.git
cd auto-ship
```

在仓库根目录选择一行安装命令；`<target-repo>` 替换为你的项目目录：

| 宿主 | 保障等级与能力边界 | 一行安装命令 |
| --- | --- | --- |
| **Codex (L2)** | 状态 CLI + rollout 遥测与接力 | `node adapters/codex/install.mjs` |
| **Claude Code (L3 Hook)** | 注册并加载 Hook 后拦截未确认任务卡与未知外部效果；仅技能安装为 L1 | `node adapters/claude-code/install.mjs --with-hooks` |
| **Grok Build / Cursor (L1)** | 项目规则 + 状态 CLI，无宿主工具拦截 | `node adapters/cursor/install.mjs --target <target-repo> --mode both` |
| **Antigravity (L1)** | 技能指令 + 状态 CLI，无本地额度遥测 | `node adapters/antigravity/install.mjs` |

安装命令均可加 `--dry-run` 预览。Claude Code 安装后重启并在 `/hooks` 确认加载。完整设置见 [SETUP.md](./SETUP.md)。

终端状态栏示例（来自 CLI `displayBanner` 格式，计数随任务变化）：

```text
[auto-ship · Hop 0/2 · Rev 13 · completed · req 24/60 · review 1/3 · subrev 9req]
```

---

## 为什么是 `auto-ship`？核心痛点对比

| 维度 | 普通 AI 对话 / 文本交接 | `auto-ship` |
| --- | --- | --- |
| **需求清晰度** | 笼统口语直接开写，改偏后返工；或动辄追问十几题 | **Brief Compiler**：清晰小需求直行；笼统/高风险仅问 1–2 个选择题，编译结构化任务卡确认后统一以此为准 |
| **交付与验证绑定** | 仅靠口头总结“已测过”，或只看 `HEAD` 忽略未提交修改 | **候选绑定 `HEAD + 脏树 SHA-256 摘要`**（自动排除私有 `stateDir`）；完成严格绑定 `deliveryGate`（`local-candidate` / `patch` / `pr` / `merge`） |
| **审核后改代码** | 审核通过后顺手改两行，旧“已批准”仍被当作有效 | **自动失效旧审核**：哪怕不 commit，只要改文件导致 `digest` 变化，未合并的 `approved` 自动降级为 `stale` 并阻断完成 |
| **跨会话 / 换 AI 预算** | 开新窗口或换另一个 AI 后，请求数、步数、审核次数悄悄归零 | **跨会话单调累计**：`requests` / `steps` / `autoHops` / `reviewAttempts` / `microFixAttempts` 持久化继承，仅显式 `authorize-round` 归档旧账开新轮 |
| **外部动作回执丢失** | push / PR / 发布超时后盲目重试，造成重复提交或脏状态 | **`unknown` 效果防盲重放**：CLI 拒绝 `unknown → pending` 直接重试，且存在未核销效果时拒绝完工 |
| **新任务防历史劫持** | 历史遗留检查点或文档里提到的路径误触发恢复，劫持新需求 | **身份门禁先于读盘**：`--new-task` / `--reference-only` 在读任何文件前拒绝恢复；非进行中或目标/目录不匹配均失败关闭 |

---

## 架构与三层保障边界

`auto-ship` 坚持诚实工程边界：**绝不把软提示伪装成硬拦截**。系统由 `core/`、`adapters/`、`repo-policy` 三层组成，明确划分 L1–L3 保障等级：

```text
+---------------------------------------------------------------------------+
| Target Repository Policy (.auto-ship.json, 可选)                          |
| 由目标仓库自决：stateDir / checks / serialGroups / defaultGate / budgets  |
+-------------------------------------+-------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| Layer 3 — 宿主权限与原生能力兜底 (Host Runtime / adapters/<host>/)        |
|  - Codex Adapter (L2-telemetry-and-handoff): rollout 遥测 + 原生审批      |
|  - Antigravity Adapter (L1-cli-enforced): 原生选择题 UI + 原生审批        |
|  - Claude Code: 可选 L3-hook-enforced / Cursor 与 Grok Build: L1-cli-enforced             |
+-------------------------------------+-------------------------------------+
                                      | 薄桥接，绝不复制核心状态机
                                      v
+---------------------------------------------------------------------------+
| Layer 2 — 协议内核与确定性本地门禁 (core/ — 纯 Node.js >= 20.11 零依赖 CLI)      |
|  - 严格无重复键 JSON + CAS revision 乐观锁 + fsync 原子替换               |
|  - Brief 确认门禁 / 候选 head+digest / 审核自动失效 / unknown 效果锁      |
|  - 硬链接独占 offer/claim 接力锁 / 预算单调累计 / 防历史劫持身份门禁      |
+-------------------------------------+-------------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------+
| Layer 1 — 技能指令层 (SKILL.md — 软纪律)                                  |
|  - 注意力最小化提问、影响面搜索、build/E2E 串行、<=6 行可复制续跑指令     |
+---------------------------------------------------------------------------+
```

> 每个适配器都通过 `adapters/<host>/capabilities.json` 明确声明自己真实具备的能力（如是否具备本地遥测、是否具备 `PreToolUse` Hook），缺失能力时优雅降级，不夸大平台未提供的能力。

---

## 安装验证与卸载

### 前置要求

- **Node.js >= 20.11.0（兼容 Node 20 / 22 / 24 LTS）**
- **Git**
- **零运行时依赖**：克隆即可运行，无需 `npm install`。

### 1. 运行全量测试验证环境

```sh
node -v
npm test
```

### 2. 独立安装宿主技能（与现有技能安全共存）

所有安装器均支持 `--dry-run` 预览，且**自包含打包 `runtime/core/`**、**硬保护绝不覆盖或修改任何既有技能目录**（如 `codex-dev`、`codex-relay`）：

```sh
# Codex 适配器（安装到 ~/.agents/skills/auto-ship）
node adapters/codex/install.mjs --dry-run
node adapters/codex/install.mjs

# Antigravity 适配器（全局安装到 ~/.gemini/config/skills/auto-ship）
node adapters/antigravity/install.mjs --dry-run
node adapters/antigravity/install.mjs

# 或将 Antigravity 技能安装到当前仓库工作区（<repo>/.agents/skills/auto-ship）
node adapters/antigravity/install.mjs --scope workspace --cwd <target-repo>
```

> 如需一屏极简的 Agent 引导式配置说明，请参阅 [SETUP.md](./SETUP.md)。

### 3. 安全卸载（不破坏任何其他技能）

直接删除 `auto-ship` 自身的独立目录即可，对 `codex-dev`、`codex-relay` 或其他技能零影响：

```sh
# 卸载 Codex 技能
rm -rf ~/.agents/skills/auto-ship

# 卸载 Antigravity 全局技能
rm -rf ~/.gemini/config/skills/auto-ship
```

---

## 典型实战场景

### 场景 1：口语需求自动分流与任务卡编译

```sh
# 清晰明确的小需求 -> mode: "direct"（自动放行，不打扰用户）
node core/bin/auto-ship.mjs brief assess \
  --request "Fix off-by-one check in core/src/state.mjs for maxRequests"

# 笼统或高风险口语 -> mode: "confirm-brief"（仅生成 1-2 个选择题 + 结构化任务卡）
node core/bin/auto-ship.mjs brief assess \
  --request "帮我优化一下代码性能"
```

未确认的 `draft` 任务卡初始化后停在 `brief-pending`，在 `state confirm-brief` 记录明确确认前，状态机拒绝进入代码交付流程。

### 场景 2：额度见底或切换 AI 时的跨宿主无损接力（Codex ↔ Antigravity）

1. **Codex 会话 (`codex:<thread-id>`) 中途停写并生成交接单：**
   ```sh
   node core/bin/auto-ship.mjs state sync-candidate <abs-state.json> --expected-revision <N>
   node core/bin/auto-ship.mjs state set-writer <abs-state.json> --expected-revision <N+1> \
     --data '{"writerState":"stopped"}'
   node core/bin/auto-ship.mjs pack write <abs-state.json> < resume-pack.md
   node core/bin/auto-ship.mjs handoff prepare <abs-state.json> --session codex:<thread-id>
   ```
2. **Antigravity 会话 (`antigravity:<conv-id>`) 核对真实候选并原子接棒：**
   ```sh
   node core/bin/auto-ship.mjs workspace candidate --cwd <repo>
   node core/bin/auto-ship.mjs handoff claim <abs-state.json> \
     --id <handoff-id> --session antigravity:<conv-id>
   ```
   接棒后自动继承任务卡、已验证证据、外部效果及累计 `requests / steps / autoHops / reviewAttempts`，无需用户复述背景，也不会重置预算。

### 场景 3：审核通过后再改文件自动失效并触发复审

即使在审核通过后只修改了工作树里的 1 行代码（未创建新 commit，`HEAD` 不变）：
- 直接调用 `state complete` 会因实时候选 `digest` 不一致立即被拒；
- 调用 `state sync-candidate` 更新候选后，旧 `approved` 审核会自动降级为 `stale`，必须针对最新 `(head, digest)` 重新复审通过才能完成交付。

---

## CLI 命令速查表

| 命令组 | 常用子命令 | 作用 |
| --- | --- | --- |
| `status` | `status <abs-state.json> [--tail <N>]` | 只读汇总横幅、最近交接、时间线（默认 8 条）、预算与复审开销 |
| `doctor` | `doctor [--cwd <dir>] [--deep] [--skip-shell-timing]` | 默认仅只读检查当前仓库的 Node、Git、worktree、node_modules；显式 `--deep` 才扫描宿主配置、技能、wrapper 并测量交互式 shell |
| `workspace` | `inspect --cwd <dir>` / `candidate --cwd <dir>` | 只读探测仓库/worktree/指令文件与宿主执行能力探针（`hostProbe`）；计算 `HEAD + 脏树 SHA-256` 候选摘要 |
| `pack-policy` | `apply <pack.json> [--cwd <repo>] [--out <path>] [--force]` | 校验并合并模板至仓库策略；已有字段冲突时拒绝覆盖，显式 `--force` 可覆盖 |
| `policy` | `resolve --cwd <dir> [--policy <path>]` | 解析并校验目标仓库 `.auto-ship.json`（缺失时安全回退默认值） |
| `brief` | `assess --request <text> [--cwd <dir>] [--check-cmd <cmd>] [--format json\|md]` | 口语分流（`direct` vs `confirm-brief`）+ 50ms 验收路径预检（缺失路径自动模糊匹配 Top-3 候选） |
| `state` | `init` / `confirm-brief` / `show` / `validate` / `check-resume` | 规范目录 `.auto-ship/tasks/<task-id>/state.json` 初始化（含路径预检）、确认任务卡、防劫持恢复判定 |
| `state` | `sync-candidate` / `set-writer` / `set-phase` / `record-review` | 同步候选摘要（触发旧审失效）、声明停写、记录绑定摘要的审核 |
| `state` | `record-effect` / `record-evidence` / `record-scope` / `record-progress` | 记录外部效果、不可变证据、用户范围决策与单调累计预算 |
| `state` | `set-decision` / `clear-decision` / `resume-paused` / `authorize-round` / `complete` | 挂起决策、未耗尽预算原轮恢复、归档旧账开新轮、按 `deliveryGate` 完工 |
| `pack` | `write <abs-state.json>` / `check <abs-state.json>` | 原子写入与校验 `≤ 3,000 UTF-8 bytes` 的 `resume-pack.md` |
| `handoff` | `prepare` / `claim` / `status` `<abs-state.json>` | 同机停写检查、跳数预留、硬链接独占单胜者接管与状态查询 |
| `relay` | `export <abs-state.json> --session <id>` / `import <bundle\|-> --cwd <dir> --session <id>` | 跨机 ≤3KB 零源码/零本机路径接力包导出与目标机校验摘要+原子认领（自动识别旧目录残留 `state.json`） |

---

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

## 路线图

- [x] **Milestone 1**：`core/` 零依赖协议内核与统一 CLI、`repo-policy` 契约、`adapters/codex`（含 rollout 双格式遥测与独立共存安装）、8 项核心异常单测与端到端接力验证。
- [x] **Milestone 2**：`adapters/antigravity`（`L1-cli-enforced` 诚实声明、Antigravity 规范 `SKILL.md` 与独立安装器）及 Codex ↔ Antigravity 双向跨宿主接力与并发竞争锁验证。
- [x] **Milestone 3**：`adapters/claude-code`（可选 `PreToolUse` / `Stop`、`L3-hook-enforced`）与 `adapters/cursor`（Cursor / Grok Build Desktop / TUI、`L1-cli-enforced`）。

---

## 开源许可

本项目采用 [MIT License](./LICENSE) 开源。

## Open-Core vs Pro

核心引擎、四端基础适配与 `pack-policy apply` 契约永久 MIT 开源。

| 能力 | Open-Core（本仓库） | Pro 商业打包版 |
| --- | --- | --- |
| 核心引擎与开放契约 | 完整状态机、CLI 与 `pack-policy apply` 契约，永久 MIT | 基于相同开放核心扩展 |
| 宿主适配 | Codex、Claude Code、Grok Build / Cursor、Antigravity 四端基础适配 | 国内多宿主单包自适应，含 Qoder / WorkBuddy / OpenClaw |
| 技术栈策略 | 开放策略契约与基础示例 | 6 套生产级技术栈策略包 |
| Hook 与工程指南 | 开源参考实现与基础文档 | 生产级 L3 Hook 套件、实战工程剧本与中文快速上手 |

Pro 的 SkillPay 链接待上架后补充。

Battle-tested in [Botogether](https://dmiyding.github.io/botogether/)
