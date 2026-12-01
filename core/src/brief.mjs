import { BRIEF_STATUSES, DEFAULT_POLICY, DELIVERY_GATES } from './defaults.mjs';
import { assertEnum, assertAllowedKeys, isNonEmptyText, requireThat } from './json.mjs';
import { preflightAcceptancePaths } from './preflight.mjs';

const HIGH_RISK_PATTERNS = [
  { tag: 'destructive-change', regex: /\b(delete|drop|truncate|wipe|purge|destroy|reset\s+--hard|force\s+push|rewrite\s+history)\b/i },
  { tag: 'destructive-change', regex: /(删除|清空|删表|强推|强制覆盖|重写历史)/ },
  { tag: 'external-release', regex: /\b(deploy|production|prod\b|publish|release|migrate|migration|merge\s+to\s+main|push\s+to\s+main)\b/i },
  { tag: 'external-release', regex: /(发布|上线|部署|生产环境|数据库迁移|合并到主分支)/ },
  { tag: 'broad-overhaul', regex: /\b(entire\s+repo|whole\s+codebase|all\s+modules|everything|full\s+rewrite|overhaul)\b/i },
  { tag: 'broad-overhaul', regex: /(整个项目|全仓|全面重构|全部重写|彻底重构)/ },
];

const VAGUE_PATTERNS = [
  /\b(optimize|improve|clean\s*up|cleanup|refactor|polish|enhance|make\s+it\s+better|speed\s+up|fix\s+issues|tidy\s+up)\b/i,
  /(优化一下|重构一下|整理一下|改进一下|提升性能|修一下问题|搞一下|看看怎么改|顺手改一下|做个功能|加个功能|帮我看看)/,
];

const CONCRETE_TARGET_PATTERNS = [
  // File path with extension or directory separator
  /(?:^|[\s"'`(])[\w.-]+\/[\w./-]+/,
  /\b[\w-]+\.(?:mjs|cjs|js|ts|tsx|jsx|py|go|rs|java|rb|sh|json|yaml|yml|md|css|html|sql)\b/i,
  // Backtick-quoted identifier or command
  /`[^`]{2,}`/,
  // Issue/PR/error code reference
  /#\d+\b|\b(?:ERR_[A-Z0-9_]+|HTTP\s*[45]\d\d|E[A-Z]{3,})\b/,
  // Specific camelCase/snake_case symbol (e.g. maxRequests, parse_token)
  /\b[a-z]+[A-Z][a-zA-Z0-9]+\b|\b[a-z]+_[a-z0-9_]+\b/,
];

const LIGHT_REVIEW_PATTERNS = [
  /(?:^|[\s"'`(])(?:tests?|docs?)\/[\w./-]+/i,
  /\b[\w-]+\.(?:test|spec)\.[a-z]+\b/i,
  /\b(?:README|CHANGELOG|docs?-only|test-only|typo|typos|copy\s+only|comment\s+only)\b/i,
  /(?:仅测试|纯测试|测试夹具|测试选择器|仅文档|纯文档|改文案|文案微调|错别字|注释)/,
];

const STANDARD_REVIEW_OVERRIDE_PATTERNS = [
  /(?:^|[\s"'`(])(?:src|apps|packages|core|server|daemon|lib)\/[\w./-]+/i,
  /\b(?:auth|security|permission|sandbox|state\s+machine|protocol|migration|schema|runtime|api)\b/i,
  /(?:权限|安全|鉴权|登录|状态机|协议|数据库|架构|重构)/,
];

export function assessReviewPolicy(request, riskTags = [], scope = []) {
  const combined = [request, ...(Array.isArray(scope) ? scope : [])].join(' ');
  const isLight =
    riskTags.length === 0 &&
    LIGHT_REVIEW_PATTERNS.some(pattern => pattern.test(combined)) &&
    !STANDARD_REVIEW_OVERRIDE_PATTERNS.some(pattern => pattern.test(combined));
  const tier = isLight ? 'light' : 'standard';
  return {
    tier,
    reuseVerifiedEvidence: true,
    blockingCriteria:
      'Block ONLY on real P1/P2 behavior, state, security, or regression defects; mark pure wording/style preferences as non-blocking P3.',
    reviewerRules: [
      tier === 'light'
        ? 'Light tier (test/docs/copy-only, low risk): perform a single small-context diff review; avoid multi-round subagent ceremony.'
        : 'Standard tier (production/logic/security): run an independent read-only review on the exact head + digest.',
      'Reuse digest-bound verification receipts from the main session; audit exact git diff + necessary callers and do NOT re-run already-passed full test/E2E suites unless receipts are missing, stale, or suspect.',
      'Record reviewerRequests/reviewerTokens in checkpoint.review when available and print displayBanner in the final delivery reply.',
    ],
  };
}

function hasConcreteTarget(request) {
  return CONCRETE_TARGET_PATTERNS.some(pattern => pattern.test(request));
}

function detectHighRisk(request) {
  const tags = new Set();
  for (const item of HIGH_RISK_PATTERNS) {
    if (item.regex.test(request)) tags.add(item.tag);
  }
  return [...tags];
}

function isVagueRequest(request) {
  const trimmed = request.trim();
  if (trimmed.length < 10 && !hasConcreteTarget(trimmed)) return true;
  const matchesVagueVerb = VAGUE_PATTERNS.some(p => p.test(trimmed));
  if (matchesVagueVerb && !hasConcreteTarget(trimmed)) return true;
  return false;
}

export function validateBrief(brief) {
  assertAllowedKeys(
    brief,
    [
      'goal',
      'scope',
      'acceptance',
      'prohibitions',
      'deliveryGate',
      'stopPoints',
      'status',
      'confirmationEvidence',
    ],
    'brief',
  );
  requireThat(isNonEmptyText(brief.goal), 'brief.goal must be a non-empty string.');
  requireThat(
    Array.isArray(brief.scope) && brief.scope.length > 0 && brief.scope.every(isNonEmptyText),
    'brief.scope must be a non-empty array of strings.',
  );
  requireThat(
    Array.isArray(brief.acceptance) && brief.acceptance.length > 0 && brief.acceptance.every(isNonEmptyText),
    'brief.acceptance must be a non-empty array of strings.',
  );
  requireThat(
    Array.isArray(brief.prohibitions) && brief.prohibitions.every(isNonEmptyText),
    'brief.prohibitions must be an array of strings.',
  );
  assertEnum(brief.deliveryGate, DELIVERY_GATES, 'deliveryGate');
  requireThat(
    Array.isArray(brief.stopPoints) && brief.stopPoints.every(isNonEmptyText),
    'brief.stopPoints must be an array of strings.',
  );
  requireThat(
    BRIEF_STATUSES.includes(brief.status),
    `brief.status must be one of: ${BRIEF_STATUSES.join(', ')}.`,
  );
  if (brief.status === 'confirmed') {
    requireThat(
      isNonEmptyText(brief.confirmationEvidence),
      'brief.confirmationEvidence is required when brief.status is confirmed.',
    );
  } else if (brief.confirmationEvidence !== undefined && brief.confirmationEvidence !== null) {
    requireThat(
      isNonEmptyText(brief.confirmationEvidence),
      'brief.confirmationEvidence must be a non-empty string or null.',
    );
  }
  return brief;
}

// Colloquial request triage -> either direct execution (`auto-clear`) or
// 1-2 minimal multiple-choice questions + structured draft Task Brief (`draft`).
export function assessBrief(
  request,
  {
    policy = DEFAULT_POLICY,
    repoRoot,
    verifyCommands,
    deliveryGate,
    scope,
    acceptance,
    prohibitions,
    stopPoints,
  } = {},
) {
  requireThat(isNonEmptyText(request), 'Request text must be a non-empty string.');
  const trimmed = request.trim();
  const gate = deliveryGate ?? policy.delivery?.defaultGate ?? DEFAULT_POLICY.delivery.defaultGate;
  assertEnum(gate, DELIVERY_GATES, 'deliveryGate');

  const riskTags = detectHighRisk(trimmed);
  const vague = isVagueRequest(trimmed) && !(Array.isArray(scope) && scope.length > 0 && Array.isArray(acceptance) && acceptance.length > 0);
  const requiresExternalApproval = (gate === 'pr' || gate === 'merge') &&
    !(policy.delivery?.allowedExternalActions ?? []).includes(gate);

  const reasons = [];
  if (vague) reasons.push('ambiguous-scope-or-acceptance');
  for (const tag of riskTags) reasons.push(`high-risk:${tag}`);
  if (requiresExternalApproval) reasons.push(`delivery-gate-requires-confirmation:${gate}`);

  const effectiveScope = Array.isArray(scope) && scope.length > 0
    ? [...scope]
    : vague
      ? ['TBD: 待确认具体模块/文件范围']
      : ['与本次请求直接相关的最小本地代码与对应测试'];

  const effectiveAcceptance = Array.isArray(acceptance) && acceptance.length > 0
    ? [...acceptance]
    : vague
      ? ['TBD: 待确认可核验验收标准与目标测试']
      : ['满足请求描述的具体行为修复/变更', '相关测试与检查通过且候选摘要与审核一致'];

  const policyCheckCmds = [
    policy?.checks?.quick,
    policy?.checks?.full,
    policy?.checks?.e2e,
  ].filter(Boolean);
  const allVerifyCmds = [
    ...policyCheckCmds,
    ...(Array.isArray(verifyCommands) ? verifyCommands : []),
  ];

  const preflight = repoRoot
    ? preflightAcceptancePaths({
        repoRoot,
        brief: { goal: trimmed, scope: effectiveScope, acceptance: effectiveAcceptance },
        verifyCommands: allVerifyCmds,
      })
    : null;

  if (preflight && !preflight.ok) {
    reasons.push('missing-acceptance-path');
  }

  const needsConfirmation = reasons.length > 0;
  const questions = [];

  if (preflight && !preflight.ok) {
    const first = preflight.missing[0];
    const options =
      first.suggestions.length > 0
        ? [
            ...first.suggestions.slice(0, 2).map(s => `改用已存在路径: ${s}`),
            `确认新建路径 ${first.path}（非笔误）`,
          ]
        : [
            `修正不存在的路径 ${first.path} 后再继续`,
            `确认新建路径 ${first.path}（非笔误）`,
          ];
    questions.push({
      id: 'missing-acceptance-path',
      prompt: `预检发现引用路径不存在 (${first.path})，请确认目标路径：`,
      options,
    });
  }

  if (vague) {
    questions.push({
      id: 'scope-and-acceptance',
      prompt: '本次改造优先聚焦哪个具体边界与验收目标？',
      options: [
        '仅限定单个核心模块做最小改动，通过现有单元测试即可',
        '覆盖相关调用方与边界用例，保持外部接口不变',
        '允许调整接口或结构（需先审阅方案再动手）',
      ],
    });
  }

  if (riskTags.length > 0 || requiresExternalApproval) {
    questions.push({
      id: 'delivery-and-risk-stop',
      prompt: '涉及高风险或外部副作用，本轮应停在哪个交付门槛？',
      options: [
        '仅交付本地可验证候选（local-candidate），不推送不修改外部环境（推荐）',
        '生成补丁或草稿 PR 供人工审核，禁止自动合并/发布',
        '按仓库策略执行完整外部动作（需明确授权范围）',
      ],
    });
  }

  const effectiveProhibitions = [
    ...(policy.prohibitions ?? []),
    ...(Array.isArray(prohibitions) ? prohibitions : []),
  ];
  if (effectiveProhibitions.length === 0) {
    effectiveProhibitions.push('不改动任务范围外文件', '未获明确授权不执行推送/合并/发布');
  }

  const effectiveStopPoints = Array.isArray(stopPoints) && stopPoints.length > 0
    ? [...stopPoints]
    : [
        `达到交付门槛 (${gate}) 后停止并汇报证据`,
        '遇到需求歧义、高风险外部副作用或预算上限时暂停并交由用户决定',
      ];

  const brief = validateBrief({
    goal: trimmed,
    scope: effectiveScope,
    acceptance: effectiveAcceptance,
    prohibitions: [...new Set(effectiveProhibitions)],
    deliveryGate: gate,
    stopPoints: effectiveStopPoints,
    status: needsConfirmation ? 'draft' : 'auto-clear',
    confirmationEvidence: null,
  });

  const reviewPolicy = assessReviewPolicy(trimmed, riskTags, effectiveScope);

  return {
    mode: needsConfirmation ? 'confirm-brief' : 'direct',
    reasons,
    questions: questions.slice(0, 2),
    ...(preflight ? { preflight } : {}),
    reviewPolicy,
    brief,
  };
}

export function formatBriefMarkdown(brief) {
  validateBrief(brief);
  return [
    `# Task Brief (${brief.status})`,
    '',
    `- **Goal:** ${brief.goal}`,
    `- **Delivery Gate:** \`${brief.deliveryGate}\``,
    `- **Scope:** ${brief.scope.join('; ')}`,
    '- **Acceptance:**',
    ...brief.acceptance.map(item => `  - ${item}`),
    '- **Prohibitions:**',
    ...brief.prohibitions.map(item => `  - ${item}`),
    '- **Stop Points:**',
    ...brief.stopPoints.map(item => `  - ${item}`),
    ...(brief.confirmationEvidence ? [`- **Confirmation:** ${brief.confirmationEvidence}`] : []),
  ].join('\n');
}
