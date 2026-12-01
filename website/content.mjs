export const repo = 'https://github.com/DmiyDing/auto-ship';
export const install = `npx @dmiyding/auto-ship install codex
npx @dmiyding/auto-ship install claude-code --with-hooks
npx @dmiyding/auto-ship install cursor --target . --mode both
npx @dmiyding/auto-ship install grok-build --target .
npx @dmiyding/auto-ship install antigravity`;
export const copy = {
 zh: {
  lang:'zh-CN', home:'首页', guides:'实战指南', install:'安装', usage:'怎么用', switch:'English',
  title:'auto-ship · 把需求交给 AI，把交付交给协议',
  description:'免费 MIT 开源 AI 编程交付助手。支持 Claude Code、Codex、Cursor / Grok Build 与 Antigravity：需求确认、候选证据绑定、分级审核与跨 AI 接力。',
  badge:'永久免费 · MIT 开源 · 零运行时依赖 · v0.2.0-beta.3',
  hero:'把需求交给 AI，<br>把交付交给协议。',
  lead:'用 AI 写代码最怕三件事：没问清就乱改、复审打地鼠烧干额度、换个窗口就失忆。把 auto-ship 装进你的 AI 编程工具，30 秒上手，每一步都有据可查。',
  free:'永久免费 · MIT 开源 · 零运行时依赖',
  preview:'Node.js ≥ 20.11 + Git · macOS / Linux / Windows 全平台',
  start:'10 秒一键安装 ↓',
  npxJump:'npx 一行命令',
  source:'GitHub 开源仓 ↗',
  hosts:[['Claude Code','L3 Hook'],['Codex','L2 遥测'],['Grok Build / Cursor','L1 规则'],['Antigravity','L1 协议']],
  terminalTitle:'真实任务交付回执 · displayBanner',
  terminalBanner:'[auto-ship · Hop 0/2 · Rev 8 · completed · req 14/60 · review 1/3 · subrev 3req]',
  terminalNote:'单次 4 项核心改动 + 89 项测试 + 独立审核，共 14+3 次请求一次过审。',
  overview:'需求确认、证据绑定与跨 AI 接力流程',
  featuresEyebrow:'WHY AUTO-SHIP',
  featuresTitle:'专门治好 AI 写代码的 3 个老大难',
  featuresLead:'不折腾复杂框架，装完就像给 AI 配了一位冷静、省钱、不失忆的交付管家。',
  features:[
   ['01 · 需求对齐','先说清，再开工','小需求直接执行；模糊或高风险改动只问 1–2 个选择题，编译成清晰任务卡确认后再动代码。','告别“随口一说，AI 改坏十几个文件”'],
   ['02 · 省额复审','审核省额，有据可查','测试与审核绑定 HEAD + 脏树文件指纹，偷改一行自动作废旧通过；小改走 light 快审，复用有效回执，仅真实 P1/P2 阻断。','告别“为措辞反复打地鼠烧干 5 小时额度”'],
   ['03 · 无损接力','换窗口、换 AI 接着干','进度、改动指纹、已验回执与累计预算全部写入本地账本，生成接力包后换新对话或换另一个 AI 无缝认领继续。','告别“上下文爆了，从头再解释一遍”']
  ],
  installTitle:'两种方式，30 秒装进你的 AI',
  installLead:'不会命令行也没关系——小白直接复制左侧提示词发给你的 AI，它会自动帮你检查环境并装好。',
  beginnerBadge:'小白推荐 · 无需手动敲命令',
  beginnerTitle:'把这段话发给你的 AI，让它自己装好',
  devBadge:'开发者 · npm 即装即用',
  devTitle:'终端一行 npx 安装',
  prompt:`请帮我安装 auto-ship：https://github.com/DmiyDing/auto-ship
先识别宿主，检查 Node.js >= 20.11 与 Git。
使用下方对应的 npx 命令，先加 --dry-run 核对位置再安装。
保留其他技能和无关配置；更新时仅对 auto-ship 自身使用 --force。
Cursor / Grok Build 的 --target 是当前项目。
Claude Code 安装后重启，并在 /hooks 确认 Hook 已加载。
用安装目录下的 runtime/core/bin/auto-ship.mjs --help 验证安装。
最后告诉我安装位置、保障等级和如何使用。`,
  copy:'复制安装提示词',
  copyCmd:'复制命令',
  copiedBtn:'已复制 ✓',
  copied:'已复制，把提示词发给你的 AI 即可。',
  copiedCmd:'已复制 npx 命令，粘贴到终端即可。',
  fallback:'请按 Ctrl+C / ⌘C 复制已选中的提示词。',
  setup:'完整安装、验证与卸载说明',
  caution:'所有安装命令均支持 --dry-run。已有安装用 --force 更新，仅刷新 auto-ship 自身。',
  usageEyebrow:'HOW TO USE',
  usageTitle:'装完怎么用？3 句白话直接照抄',
  usageLead:'不用背任何命令参数，平时怎么跟 AI 说话就怎么说，前面加上「用 auto-ship」就行。',
  usageCards:[
   ['轻量小改 · light 快审','改文案、修拼写、调小测试','用 auto-ship 把登录按钮文案改成“立即开始”，按低风险小改走 light 快审，复用有效测试回执，只做一次本地提交。'],
   ['正经功能 · standard 独立审核','新功能、改逻辑、自动开 PR','用 auto-ship 实现 [你的需求]：先给任务卡确认范围和验收标准，跑通检查并做一次只读独立审核（仅真实 P1/P2 阻断），通过后开 PR，不要自动合并。'],
   ['额度告急 · 无损换窗口接力','长任务防失忆、跨 AI 续跑','用 auto-ship 停写并保存当前进度、候选指纹与已通过回执，生成不超过 6 行的接力提示词，方便我换新窗口或换另一个 AI 接着做。']
  ],
  copyPromptBtn:'复制口令',
  copiedPrompt:'已复制，直接发给你的 AI 即可。',
  guidesEyebrow:'GUIDES',
  guidesLead:'针对主流编码工具的真实落地指南，按需查阅。',
  readGuide:'阅读实战指南 →',
  faqEyebrow:'FAQ',
  faqTitle:'常见问题',
  related:'继续阅读',
  boundary:'保障边界',
  faqs:[
   ['auto-ship 收费吗？','永久免费，采用 MIT 许可证。npm 包名为 @dmiyding/auto-ship，零运行时依赖，需要 Node.js >= 20.11 和 Git。'],
   ['支持哪些 AI 编程工具？','支持四类宿主：Claude Code、Codex、Cursor / Grok Build 和 Antigravity。Grok Build 复用 Cursor 适配器，并提供独立规则模式。'],
   ['L1、L2、L3 有什么区别？','L1 是依赖 AI 遵守的技能指令；L2 是本地状态 CLI 的确定性校验；L3 是宿主实际加载的能力。Claude Code 的可选 Hook 只在已加载、任务与会话匹配时提供任务门禁，不是完整沙箱。'],
   ['审核一定能省 50% 吗？','不能保证。复用同一候选的有效测试回执并只做一次 light / standard 审核，可以减少重复审核。例如从两次减为一次，审核请求数减少 50%；实际 token 与费用因任务而异。'],
   ['换窗口后证据和预算会丢失吗？','先停写并同步 HEAD + digest，再生成接力包并准备交接；接手方核对候选后原子认领。预算累计继承，不因换窗口归零；跨机使用 relay export / import。']
  ]
 },
 en: {
  lang:'en', home:'Home', guides:'Practical guides', install:'Install', usage:'Usage', switch:'简体中文',
  title:'auto-ship · Give AI the task. Let the protocol track delivery.',
  description:'Free MIT open-source delivery assistant for Claude Code, Codex, Cursor / Grok Build and Antigravity. Verify candidates, reuse review evidence and hand off across AI sessions.',
  badge:'Forever free · MIT open source · Zero runtime dependencies · v0.2.0-beta.3',
  hero:'Give AI the task.<br>Let the protocol track delivery.',
  lead:'Stop fighting scope drift, endless review loops that burn your quota, and context amnesia across sessions. Install auto-ship into your AI coding tool in 30 seconds.',
  free:'Forever free · MIT open source · Zero runtime dependencies',
  preview:'Node.js ≥ 20.11 + Git · macOS / Linux / Windows',
  start:'Install in 10 seconds ↓',
  npxJump:'One-line npx',
  source:'View on GitHub ↗',
  hosts:[['Claude Code','L3 Hook'],['Codex','L2 Telemetry'],['Grok Build / Cursor','L1 Rules'],['Antigravity','L1 Protocol']],
  terminalTitle:'Real delivery receipt · displayBanner',
  terminalBanner:'[auto-ship · Hop 0/2 · Rev 8 · completed · req 14/60 · review 1/3 · subrev 3req]',
  terminalNote:'4 core safety changes + 89 tests + independent review approved in 14+3 requests.',
  overview:'Requirements, candidate-bound evidence and cross-AI handoff',
  featuresEyebrow:'WHY AUTO-SHIP',
  featuresTitle:'Fixes the 3 biggest headaches in AI coding',
  featuresLead:'No heavy framework to learn—just a calm, quota-conscious local delivery protocol inside your existing AI agent.',
  features:[
   ['01 · Scope','Agree before building','Clear small tasks run straight through; vague or high-risk requests ask 1–2 concise questions and compile a confirmed task card first.','No more waking up to 15 unexpectedly edited files'],
   ['02 · Verification','Review with evidence','Checks bind to HEAD + dirty-tree SHA-256 so any late edit invalidates old approval. Tiered light/standard reviews reuse valid receipts and block only real P1/P2 defects.','No more review whack-a-mole burning half your quota'],
   ['03 · Handoff','Continue in another session','Task scope, candidate digest, verified receipts, and cumulative budgets live in local state so a fresh window or another AI can claim and continue seamlessly.','No more re-explaining everything when context fills up']
  ],
  installTitle:'Two ways to install in 30 seconds',
  installLead:'New to the CLI? Just copy the prompt on the left and send it to your AI—it checks prerequisites and installs everything for you.',
  beginnerBadge:'Beginner-friendly · Zero terminal commands',
  beginnerTitle:'Send this prompt to your AI to auto-install',
  devBadge:'Developers · Direct via npm',
  devTitle:'One-line npx install',
  prompt:`Please install auto-ship: https://github.com/DmiyDing/auto-ship
Identify the host and check Node.js >= 20.11 and Git.
Use the matching npx command below. Add --dry-run first to verify paths.
Preserve unrelated skills and settings. Use --force only to refresh auto-ship.
For Cursor / Grok Build, --target is the current project.
Restart Claude Code after installation and confirm loaded hooks in /hooks.
Verify runtime/core/bin/auto-ship.mjs --help inside the installed skill.
Report the installation path, assurance level and usage.`,
  copy:'Copy installation prompt',
  copyCmd:'Copy commands',
  copiedBtn:'Copied ✓',
  copied:'Copied. Send this prompt to your AI.',
  copiedCmd:'Copied npx commands. Paste into your terminal.',
  fallback:'Press Ctrl+C / ⌘C to copy the selected prompt.',
  setup:'Full setup, verification and uninstall instructions',
  caution:'All installers support --dry-run. Use --force to update an existing auto-ship installation while preserving unrelated skills.',
  usageEyebrow:'HOW TO USE',
  usageTitle:'Ready to try? Copy these 3 everyday prompts',
  usageLead:'No flags to memorize—just talk normally and prefix your request with "Use auto-ship".',
  usageCards:[
   ['Small edit · light review','Copy tweaks, docs, tiny test fixes','Use auto-ship to update the sign-in button label to "Get started". Run light review, reuse valid test receipts, and commit locally only.'],
   ['Real feature · standard review','New features, core logic, open PR','Use auto-ship to build [your feature]: confirm scope and acceptance first, pass checks, run one read-only independent review (block only real P1/P2), then open a PR without merging.'],
   ['Low quota · lossless handoff','Fresh window or switch AI tools','Use auto-ship to stop writes, save candidate digest and verified receipts, and give me a <=6-line handoff prompt so a new window or another AI can claim and continue.']
  ],
  copyPromptBtn:'Copy prompt',
  copiedPrompt:'Copied. Paste directly into your AI.',
  guidesEyebrow:'GUIDES',
  guidesLead:'Practical playbooks tailored to each supported AI coding host.',
  readGuide:'Read guide →',
  faqEyebrow:'FAQ',
  faqTitle:'Frequently asked questions',
  related:'Read next',
  boundary:'Assurance boundaries',
  faqs:[
   ['Is auto-ship free?','Yes. It is forever free under the MIT license. The npm package is @dmiyding/auto-ship. It has zero runtime dependencies and requires Node.js >= 20.11 and Git.'],
   ['Which coding tools are supported?','Four host families: Claude Code, Codex, Cursor / Grok Build and Antigravity. Grok Build shares the Cursor adapter and has its own rules mode.'],
   ['What do L1, L2 and L3 guarantee?','L1 relies on the AI following instructions. L2 provides deterministic local state CLI checks. L3 depends on loaded host capabilities. Optional Claude Code hooks gate matching tasks and sessions when loaded; they are not a complete sandbox.'],
   ['Does review always save 50%?','No. Reusing valid receipts for the same candidate and using one light / standard review can reduce duplicate work. Going from two review requests to one is a 50% reduction in review requests; actual tokens and costs vary.'],
   ['Can I preserve evidence across sessions?','Stop writes, sync HEAD + digest, create the resume pack and prepare handoff. The successor verifies the candidate and claims ownership atomically. Budgets remain cumulative. Use relay export / import across machines.']
  ]
 }
};
export const guides = [
 {slug:'claude-code-hooks-delivery', zh:{title:'Claude Code 如何用 L3 Hook 拦截任务并防止假完成？', answer:'安装 auto-ship 并启用 --with-hooks 后，重启 Claude Code，在 /hooks 确认加载。L3 Hook 会对当前 Git checkout 内、owner 与会话匹配的任务执行门禁：需求未确认或外部效果为 unknown 时阻断工具与停止；L2 CLI 再校验交付证据。它不会判断测试内容是否真实，也不提供完整命令沙箱。', sections:[['如何安装并确认 Hook？','先 dry-run 检查位置，再正式安装。Hook 合并到 Claude 配置的 settings.json，保留无关配置。只删除技能会留下悬空 Hook；卸载时也要移除对应 command 条目。'],['为什么 AI 说“完成”仍不足以交付？','让检查证据与 HEAD + 脏树 SHA-256 digest 绑定。改动会使旧审核批准失效；外部 push / PR 结果不明必须先核销，不能直接重试或宣布完成。Hook 是任务门禁；证据来源的真实性仍须人工或独立审核核对。'],['遇到阻断如何恢复？','从外部终端检查 state.json 的需求确认与外部效果。只有用户明确确认后才能 confirm-brief；unknown 效果须查询外部真实结果后记录。无任务、非 Git 或其他会话可能直接放行，因此不能把它当成全局拦截。']]}, en:{title:'How do Claude Code L3 hooks gate tasks and prevent false completion?', answer:'Install auto-ship with --with-hooks, restart Claude Code and verify registration in /hooks. Loaded L3 hooks gate tasks in the current Git checkout whose owner matches the session: an unconfirmed brief or unknown external effect blocks tools and Stop. L2 CLI checks delivery evidence. Hooks do not prove that test output is genuine or provide a complete command sandbox.', sections:[['How do I install and verify hooks?','Dry-run first, then install. Hooks merge into Claude settings.json while preserving unrelated configuration. Removing the skill alone leaves dangling commands; remove the matching hook entries when uninstalling.'],['Why is an AI completion claim insufficient?','Bind evidence to HEAD plus the dirty-tree SHA-256 digest. Changes invalidate prior review approval. Reconcile an unknown push or PR outcome before retrying or completing. Hooks enforce task gates; evidence authenticity still needs a human or independent reviewer.'],['How do I recover from a blocked task?','Inspect brief confirmation and external effects in state.json from an external terminal. Confirm a brief only after explicit user approval. Query the external result before reconciling an unknown effect. Taskless, non-Git and other-session operations may pass through; this is not global interception.']]}, code:`npx @dmiyding/auto-ship install claude-code --with-hooks --dry-run
npx @dmiyding/auto-ship install claude-code --with-hooks
# Restart Claude Code, then check /hooks`},
 {slug:'codex-cross-session-handoff', zh:{title:'Codex 如何跨窗口、跨 AI 无损接力，并减少 50% 审核请求？', answer:'用 auto-ship 先停写、同步候选 HEAD + digest，再保存证据和累计预算、准备交接。接手 AI 校验候选并原子认领后继续。若原流程重复审核两次，复用有效回执并只审一次，可减少 50% 审核请求；这不是 token、费用或所有任务节省幅度的保证。', sections:[['如何保存最小但完整的接力上下文？','通过 checkpoint 批量记录 writerState、syncCandidate、evidence 与进度，使用 pack write 保存不超过 3000 UTF-8 字节的 resume-pack.md。它摘要目标、验收、候选、剩余步骤、禁止事项与未知外部效果；机器真相仍是 state.json。'],['新窗口如何安全接手？','同机 prepare 生成交接 ID，接手会话必须使用不同的 host:session 身份，核对 HEAD、digest 与接力包后 claim。硬链接认领锁只允许一个胜者。跨机使用 relay export / import，Git 代码另行同步；接力包不携带源码。'],['怎样省审核额度而不丢验证？','低风险文档或小改走 light，生产逻辑与交付边界走 standard。一次只读审核复用候选绑定的有效测试回执，仅真实 P1/P2 阻断。代码再改后旧回执不能直接复用。请求数、审核次数与预算单调累计，不能通过换窗口清零。']]}, en:{title:'How can Codex hand off across AI sessions and cut review requests by 50%?', answer:'Stop writes, sync HEAD + digest, preserve evidence and cumulative budgets, then prepare an auto-ship handoff. The successor verifies and atomically claims the candidate. If a workflow reviewed twice, reusing valid receipts and reviewing once cuts review requests by 50%; this is not a guarantee about tokens, costs or every task.', sections:[['What context should a handoff preserve?','Batch writerState, syncCandidate, evidence and progress through checkpoint. Use pack write for a resume-pack.md of at most 3000 UTF-8 bytes covering the goal, acceptance, candidate, remaining work, prohibitions and unknown effects. state.json remains the machine-verified source of truth.'],['How does the next session safely take over?','On the same machine, prepare yields an ID; a distinct host:session verifies HEAD, digest and pack before claim. A hard-link claim lock permits only one winner. Across machines use relay export / import and transfer Git code separately; the bundle contains no source code.'],['How do I reduce review work safely?','Use light for low-risk docs or small edits and standard for production logic and delivery boundaries. One read-only review reuses valid candidate-bound test receipts and blocks only real P1/P2 defects. Edits make old approval stale. Requests, reviews and budgets stay cumulative across sessions.']]}, code:`# Replace task paths and revision. Set HANDOFF_ID to the prepare output.
node core/bin/auto-ship.mjs checkpoint /project/.auto-ship/tasks/task/state.json --rev 0 --data '{"syncCandidate":true,"writerState":"stopped","pack":"Goal, candidate, evidence, remaining work and prohibitions."}'
node core/bin/auto-ship.mjs handoff prepare /project/.auto-ship/tasks/task/state.json --session codex:source
node core/bin/auto-ship.mjs handoff claim /project/.auto-ship/tasks/task/state.json --id "$HANDOFF_ID" --session codex:successor`},
 {slug:'grok-build-cursor-workflow', zh:{title:'Grok Build / Cursor 如何用项目规则与本地 Git 状态机交付？', answer:'在项目目录安装 auto-ship 的 Cursor / Grok Build 规则，再由规则调用本地状态 CLI。Cursor / Grok Build 的适配层属于 L1：规则依赖 AI 遵守；L2 CLI 校验需求、候选、审核和外部效果，不代表编辑器具备 L3 工具拦截。', sections:[['如何安装项目规则？','Cursor 使用 --mode both 同时写入 Cursor 与 Grok Build 规则；Grok Build 别名默认选择 grok-build 模式。--target 是项目路径，技能装入 .agents/skills/auto-ship。先 dry-run，更新只刷新 auto-ship，保留其他规则。'],['本地 Git 状态机记录什么？','startup 一次检查环境、checkout、策略与需求；brief 记录验收与禁止事项。后续 checkpoint 使用 CAS revision 防止旧会话覆盖新状态，并把审核绑定到 HEAD + digest。状态保存在私有 .auto-ship/，应加入项目 .gitignore。'],['如何处理 push 或 PR 超时？','先记录 pending；成功后记录 done。超时结果不明记为 unknown，查询远端实际结果再核销。unknown 不能直接改回 pending，也不能盲目重发。只有检查和审核有效、外部效果已核销后才完成。']]}, en:{title:'How do Grok Build / Cursor use project rules and a local Git delivery state machine?', answer:'Install the auto-ship Cursor / Grok Build project rules, then let those rules invoke the local state CLI. The editor adapter is L1 and depends on the AI following instructions. L2 CLI validates briefs, candidates, reviews and effects; it does not give the editor L3 tool interception.', sections:[['How do I install project rules?','Use Cursor --mode both to write both Cursor and Grok Build rules. The grok-build alias defaults to grok-build mode. --target is the project directory; the skill lives in .agents/skills/auto-ship. Dry-run first and refresh only auto-ship, preserving unrelated rules.'],['What does the local Git state machine record?','startup checks the environment, checkout, policy and brief together. The brief records acceptance and prohibitions. Subsequent checkpoints use CAS revision to reject stale writes and bind reviews to HEAD + digest. Keep private .auto-ship/ task state in the project .gitignore.'],['What if a push or PR times out?','Record pending before the action and done after success. If the result is uncertain, record unknown, query the remote result and reconcile it. An unknown effect cannot go straight back to pending. Complete only with valid checks and review plus reconciled external effects.']]}, code:`npx @dmiyding/auto-ship install cursor --target . --mode both --dry-run
npx @dmiyding/auto-ship install cursor --target . --mode both
# Or select Grok Build rules only:
npx @dmiyding/auto-ship install grok-build --target .
node .agents/skills/auto-ship/runtime/core/bin/auto-ship.mjs startup --cwd . --request "Verify project setup"`}
];
