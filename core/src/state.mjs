import { canonicalPath, sameCanonicalPath } from './workspace.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { validateBrief } from './brief.mjs';
import { computeCandidate } from './candidate.mjs';
import {
  DEFAULT_BUDGETS,
  DEFAULT_POLICY,
  EFFECT_STATUSES,
  GIT_OID_PATTERN,
  PHASES,
  REVIEW_STATUSES,
  SCHEMA_VERSION,
  SESSION_ID_PATTERN,
  SHA256_PATTERN,
  TERMINAL_PHASES,
  WRITER_STATES,
} from './defaults.mjs';
import {
  assertAllowedKeys,
  assertEnum,
  isNonEmptyText,
  isNonNegativeInt,
  isPlainObject,
  isPositiveInt,
  isSafeKey,
  parseUniqueJSON,
  requireThat,
} from './json.mjs';
import { appendTimeline, displayBanner, budgetWarning } from './timeline.mjs';
import { normalizeRelativeDir, resolvePolicy } from './policy.mjs';
import { formatMissingPathsError, preflightAcceptancePaths } from './preflight.mjs';

export const TASK_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function resolvePathWithUncreatedTail(targetPath) {
  let cursor = path.resolve(targetPath);
  const tail = [];
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    tail.unshift(path.basename(cursor));
    cursor = parent;
  }
  const base = fs.existsSync(cursor) ? canonicalPath(cursor) : cursor;
  return tail.length > 0 ? path.join(base, ...tail) : base;
}

// Enforce canonical `<checkout>/<stateDir>/<task-id>/state.json` layout so
// state files never drift into /tmp or legacy dot-directories.
export function assertCanonicalStatePath(statePath, checkout, stateDir) {
  requireThat(
    typeof statePath === 'string' && path.isAbsolute(statePath) && path.basename(statePath) === 'state.json',
    'state.json path must be an absolute path ending with state.json.',
  );
  const canonicalCheckout = canonicalPath(checkout);
  const normalizedStateDir = normalizeRelativeDir(stateDir, 'stateDir');
  const expectedBase = path.join(canonicalCheckout, ...normalizedStateDir.split('/'));
  const resolvedState = resolvePathWithUncreatedTail(statePath);
  const taskDir = path.dirname(resolvedState);
  const rel = path.relative(expectedBase, taskDir);
  const segments = rel.split(path.sep);
  requireThat(
    segments.length === 1 &&
      !rel.startsWith('..') &&
      !path.isAbsolute(rel) &&
      TASK_ID_PATTERN.test(segments[0]),
    `Non-canonical state path "${statePath}". Expected "<checkout>/${normalizedStateDir}/<task-id>/state.json" (task-id matching ${TASK_ID_PATTERN}).`,
  );
  return { taskId: segments[0], canonicalStatePath: resolvedState, expectedBase };
}

function validateCandidate(candidate) {
  assertAllowedKeys(candidate, ['head', 'dirty', 'digest'], 'candidate');
  requireThat(GIT_OID_PATTERN.test(candidate.head ?? ''), 'candidate.head must be a full 40/64-char Git OID.');
  requireThat(typeof candidate.dirty === 'boolean', 'candidate.dirty must be a boolean.');
  requireThat(SHA256_PATTERN.test(candidate.digest ?? ''), 'candidate.digest must be a 64-char hex SHA-256.');
  return candidate;
}

function sameCandidate(a, b) {
  return a && b && a.head === b.head && a.digest === b.digest;
}

export function validateState(s) {
  assertAllowedKeys(
    s,
    [
      'schemaVersion',
      'revision',
      'goal',
      'checkout',
      'stateDir',
      'baseSha',
      'candidate',
      'brief',
      'phase',
      'writerState',
      'owner',
      'currentCard',
      'nextAction',
      'requireReview',
      'reviewed',
      'merged',
      'effects',
      'evidence',
      'pendingDecision',
      'decisionHistory',
      'scopeDecisions',
      'budget',
    ],
    'state',
  );

  requireThat(
    s.schemaVersion === SCHEMA_VERSION && isNonNegativeInt(s.revision),
    'Unsupported schemaVersion or invalid revision.',
  );
  requireThat(isNonEmptyText(s.goal), 'state.goal must be a non-empty string.');
  requireThat(isNonEmptyText(s.checkout) && path.isAbsolute(s.checkout), 'state.checkout must be an absolute path.');
  normalizeRelativeDir(s.stateDir, 'state.stateDir');
  requireThat(GIT_OID_PATTERN.test(s.baseSha ?? ''), 'state.baseSha must be a full Git OID.');
  validateCandidate(s.candidate);
  validateBrief(s.brief);
  requireThat(s.goal === s.brief.goal, 'state.goal must match state.brief.goal.');

  assertEnum(s.phase, PHASES, 'phase');
  assertEnum(s.writerState, WRITER_STATES, 'writerState');
  requireThat(
    typeof s.owner === 'string' && SESSION_ID_PATTERN.test(s.owner),
    'state.owner must match session ID format.',
  );
  requireThat(isNonEmptyText(s.currentCard), 'state.currentCard must be a non-empty string.');
  requireThat(isNonEmptyText(s.nextAction), 'state.nextAction must be a non-empty string.');
  requireThat(typeof s.requireReview === 'boolean', 'state.requireReview must be a boolean.');

  if (s.brief.status === 'draft') {
    requireThat(
      s.phase === 'brief-pending' || s.phase === 'stopped',
      'Draft brief must remain in brief-pending (or stopped) until confirmed.',
    );
  }
  if (s.phase === 'brief-pending') {
    requireThat(s.brief.status === 'draft', 'brief-pending phase requires brief.status === draft.');
  }

  for (const field of ['reviewed', 'merged', 'effects', 'evidence']) {
    requireThat(isPlainObject(s[field]), `state.${field} must be a JSON object.`);
  }
  requireThat(Array.isArray(s.decisionHistory) && Array.isArray(s.scopeDecisions), 'Invalid decision arrays.');

  // Validate budget
  assertAllowedKeys(
    s.budget,
    [
      'maxAutoHops',
      'maxRequests',
      'maxSteps',
      'maxReviewAttempts',
      'maxMicroFixAttempts',
      'autoHops',
      'requests',
      'steps',
      'reviewAttempts',
      'microFixAttempts',
      'reservations',
    ],
    'budget',
  );
  for (const key of [
    'maxAutoHops',
    'maxRequests',
    'maxSteps',
    'maxReviewAttempts',
    'maxMicroFixAttempts',
    'autoHops',
    'requests',
    'steps',
    'reviewAttempts',
    'microFixAttempts',
  ]) {
    requireThat(isNonNegativeInt(s.budget[key]), `Invalid budget.${key}.`);
  }
  requireThat(
    isPositiveInt(s.budget.maxRequests) &&
      isPositiveInt(s.budget.maxSteps) &&
      isPositiveInt(s.budget.maxReviewAttempts),
    'Budget maxRequests, maxSteps, and maxReviewAttempts must be positive integers.',
  );
  requireThat(
    Array.isArray(s.budget.reservations) &&
      s.budget.reservations.every(isNonEmptyText) &&
      s.budget.autoHops === s.budget.reservations.length &&
      new Set(s.budget.reservations).size === s.budget.autoHops &&
      s.budget.autoHops <= s.budget.maxAutoHops,
    'Invalid hop reservations in budget.',
  );

  // Validate reviewed
  for (const [mod, review] of Object.entries(s.reviewed)) {
    requireThat(isSafeKey(mod), `Invalid review module name: ${mod}`);
    assertAllowedKeys(
      review,
      ['status', 'head', 'digest', 'evidence', 'kind', 'reviewerRequests', 'reviewerTokens'],
      `reviewed.${mod}`,
    );
    assertEnum(review.status, REVIEW_STATUSES, 'review.status');
    requireThat(
      GIT_OID_PATTERN.test(review.head ?? '') && SHA256_PATTERN.test(review.digest ?? ''),
      `Review for ${mod} requires valid head and digest.`,
    );
    requireThat(isNonEmptyText(review.evidence), `Review for ${mod} requires evidence.`);
    if (review.kind !== undefined) {
      requireThat(['full', 'incremental'].includes(review.kind), `Invalid review kind for ${mod}.`);
    }
    if (review.reviewerRequests !== undefined) {
      requireThat(isNonNegativeInt(review.reviewerRequests), `Invalid reviewerRequests for ${mod}.`);
    }
    if (review.reviewerTokens !== undefined) {
      requireThat(isNonNegativeInt(review.reviewerTokens), `Invalid reviewerTokens for ${mod}.`);
    }
    if (review.status === 'approved' && !Object.hasOwn(s.merged, mod)) {
      requireThat(
        sameCandidate(review, s.candidate),
        `Unmerged approved review for ${mod} must match current candidate (head + digest).`,
      );
    }
  }

  // Validate merged
  for (const [mod, mergedRef] of Object.entries(s.merged)) {
    requireThat(isSafeKey(mod), `Invalid merged module name: ${mod}`);
    assertAllowedKeys(mergedRef, ['head', 'digest'], `merged.${mod}`);
    requireThat(
      GIT_OID_PATTERN.test(mergedRef.head ?? '') && SHA256_PATTERN.test(mergedRef.digest ?? ''),
      `Merged entry for ${mod} requires valid head and digest.`,
    );
    const rev = s.reviewed[mod];
    requireThat(
      rev?.status === 'approved' && sameCandidate(rev, mergedRef),
      `Merged/reviewed conflict for module ${mod}.`,
    );
  }

  // Validate effects
  for (const [id, effect] of Object.entries(s.effects)) {
    requireThat(isSafeKey(id), `Invalid effect id: ${id}`);
    assertAllowedKeys(effect, ['kind', 'status', 'evidence', 'module', 'head', 'digest'], `effects.${id}`);
    assertEnum(effect.status, EFFECT_STATUSES, 'effect.status');
    requireThat(
      isNonEmptyText(effect.kind) && isNonEmptyText(effect.evidence),
      `Invalid effect record: ${id}`,
    );
    if (effect.head !== undefined) requireThat(GIT_OID_PATTERN.test(effect.head), `Invalid effect.head for ${id}.`);
    if (effect.digest !== undefined) requireThat(SHA256_PATTERN.test(effect.digest), `Invalid effect.digest for ${id}.`);
    if (effect.kind === 'merge') {
      requireThat(
        isSafeKey(effect.module) && GIT_OID_PATTERN.test(effect.head ?? '') && SHA256_PATTERN.test(effect.digest ?? ''),
        `Merge effect ${id} requires module, head, and digest.`,
      );
      if (effect.status === 'done') {
        requireThat(
          sameCandidate(s.merged[effect.module], effect),
          `Done merge effect ${id} must match merged.${effect.module}.`,
        );
      }
    }
  }

  // Validate final delivery phases (completed / merged)
  if (s.phase === 'completed' || s.phase === 'merged') {
    requireThat(s.brief.status !== 'draft', 'Cannot complete with an unconfirmed draft brief.');
    requireThat(
      Object.values(s.effects).every(e => e.status === 'done' || e.status === 'cancelled'),
      'Unresolved (pending or unknown) effects prevent completion.',
    );
    if (s.requireReview) {
      const reviewEntries = Object.entries(s.reviewed);
      requireThat(reviewEntries.length > 0, 'At least one approved review is required before completion.');
      for (const [mod, rev] of reviewEntries) {
        requireThat(
          rev.status === 'approved',
          `Review for module "${mod}" is ${rev.status}; approved review required before completion.`,
        );
        if (!Object.hasOwn(s.merged, mod)) {
          requireThat(
            sameCandidate(rev, s.candidate),
            `Approved review for module "${mod}" does not match current candidate.`,
          );
        }
      }
    }
    if (s.phase === 'merged' || s.brief.deliveryGate === 'merge') {
      requireThat(s.phase === 'merged', 'deliveryGate "merge" must finish in phase "merged".');
      const reviewKeys = Object.keys(s.reviewed);
      requireThat(
        reviewKeys.length > 0 && reviewKeys.every(mod => sameCandidate(s.merged[mod], s.reviewed[mod])),
        'Merge delivery gate requires every reviewed module to be merged at its approved candidate.',
      );
    } else if (s.brief.deliveryGate === 'patch') {
      const hasPatch = Object.values(s.effects).some(
        e => e.kind === 'patch' && e.status === 'done' && (!e.digest || sameCandidate(e, s.candidate)),
      );
      requireThat(hasPatch, 'deliveryGate "patch" requires a done patch effect bound to the current candidate.');
    } else if (s.brief.deliveryGate === 'pr') {
      const hasPr = Object.values(s.effects).some(
        e => e.kind === 'pr' && e.status === 'done' && (!e.digest || sameCandidate(e, s.candidate)),
      );
      requireThat(hasPr, 'deliveryGate "pr" requires a done pr effect bound to the current candidate.');
    }
  }

  // Validate scopeDecisions and decisionHistory
  const scopeIds = new Set();
  for (const d of s.scopeDecisions) {
    assertAllowedKeys(d, ['id', 'decision', 'approvedBy', 'evidence'], 'scopeDecision');
    requireThat(
      isNonEmptyText(d.id) && !scopeIds.has(d.id) && isNonEmptyText(d.decision) &&
        d.approvedBy === 'user' && isNonEmptyText(d.evidence),
      'scopeDecisions require unique id, decision, approvedBy: "user", and evidence.',
    );
    scopeIds.add(d.id);
  }
  for (const d of s.decisionHistory) {
    requireThat(isPlainObject(d), 'decisionHistory entries must be objects.');
  }

  // Validate pendingDecision
  if (s.pendingDecision !== undefined) {
    const d = s.pendingDecision;
    assertAllowedKeys(d, ['reason', 'choices', 'phase', 'head', 'digest', 'subject'], 'pendingDecision');
    requireThat(
      isNonEmptyText(d.reason) &&
        Array.isArray(d.choices) &&
        d.choices.length > 0 &&
        d.choices.every(isNonEmptyText) &&
        d.phase === s.phase &&
        d.head === s.candidate.head &&
        d.digest === s.candidate.digest &&
        !TERMINAL_PHASES.has(s.phase),
      'Invalid or stale pendingDecision.',
    );
    if (d.subject !== undefined) {
      requireThat(isNonEmptyText(d.subject), 'pendingDecision.subject must be non-empty when set.');
    }
  }

  // Exhausted round budget invariant
  if (
    !TERMINAL_PHASES.has(s.phase) &&
    (s.budget.requests >= s.budget.maxRequests || s.budget.steps >= s.budget.maxSteps)
  ) {
    requireThat(
      s.phase === 'paused' && s.pendingDecision?.reason === 'round-budget-limit',
      'Exhausted round budget must be paused with pendingDecision reason "round-budget-limit".',
    );
  }

  return s;
}

export function initialState(data) {
  assertAllowedKeys(
    data,
    [
      'checkout',
      'stateDir',
      'baseSha',
      'candidate',
      'brief',
      'owner',
      'currentCard',
      'nextAction',
      'requireReview',
      'budgets',
      'verifyCommands',
      'allowNewPaths',
    ],
    'init payload',
  );
  requireThat(isNonEmptyText(data.checkout), 'init requires checkout path.');
  const checkout = canonicalPath(data.checkout);
  const resolvedPolicy = resolvePolicy(checkout).policy;
  const policyStateDir = resolvedPolicy.stateDir;
  const policyBudgets = resolvedPolicy.budgets;
  const stateDir = normalizeRelativeDir(data.stateDir ?? policyStateDir, 'stateDir');
  requireThat(
    stateDir === policyStateDir,
    `stateDir "${stateDir}" drifts from repository policy stateDir "${policyStateDir}".`,
  );
  const brief = validateBrief(structuredClone(data.brief));
  const verifyCommands = data.verifyCommands ?? [];
  requireThat(
    Array.isArray(verifyCommands) && verifyCommands.every(isNonEmptyText),
    'init.verifyCommands must be an array of non-empty strings.',
  );
  const preflight = preflightAcceptancePaths({ repoRoot: checkout, brief, verifyCommands });
  if (!preflight.ok) {
    const blocking = data.allowNewPaths === true
      ? preflight.missing.filter(m => m.source === 'verify-command')
      : preflight.missing;
    requireThat(blocking.length === 0, formatMissingPathsError(blocking));
  }
  const candidate = data.candidate
    ? validateCandidate(structuredClone(data.candidate))
    : (() => {
        const live = computeCandidate(checkout, { stateDir });
        return { head: live.head, dirty: live.dirty, digest: live.digest };
      })();

  const budgetOverrides = data.budgets ?? {};
  assertAllowedKeys(
    budgetOverrides,
    ['maxAutoHops', 'maxRequests', 'maxSteps', 'maxReviewAttempts', 'maxMicroFixAttempts'],
    'init.budgets',
  );

  const isDraft = brief.status === 'draft';
  const phase = isDraft ? 'brief-pending' : 'active';
  const state = {
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    goal: brief.goal,
    checkout,
    stateDir,
    baseSha: data.baseSha ?? candidate.head,
    candidate,
    brief,
    phase,
    writerState: 'idle',
    owner: data.owner,
    currentCard: data.currentCard,
    nextAction: data.nextAction,
    requireReview: data.requireReview ?? true,
    reviewed: {},
    merged: {},
    effects: {},
    evidence: {},
    decisionHistory: [],
    scopeDecisions: [],
    budget: {
      maxAutoHops: budgetOverrides.maxAutoHops ?? policyBudgets.maxAutoHops ?? DEFAULT_BUDGETS.maxAutoHops,
      maxRequests: budgetOverrides.maxRequests ?? policyBudgets.maxRequests ?? DEFAULT_BUDGETS.maxRequests,
      maxSteps: budgetOverrides.maxSteps ?? policyBudgets.maxSteps ?? DEFAULT_BUDGETS.maxSteps,
      maxReviewAttempts: budgetOverrides.maxReviewAttempts ?? policyBudgets.maxReviewAttempts ?? DEFAULT_BUDGETS.maxReviewAttempts,
      maxMicroFixAttempts: budgetOverrides.maxMicroFixAttempts ?? policyBudgets.maxMicroFixAttempts ?? DEFAULT_BUDGETS.maxMicroFixAttempts,
      autoHops: 0,
      requests: 0,
      steps: 0,
      reviewAttempts: 0,
      microFixAttempts: 0,
      reservations: [],
    },
  };

  if (isDraft) {
    state.pendingDecision = {
      reason: 'brief-confirmation-required',
      choices: ['确认任务卡并开始执行', '调整任务卡范围/交付门槛', '取消任务'],
      phase,
      head: candidate.head,
      digest: candidate.digest,
      subject: 'brief',
    };
  }

  return validateState(state);
}

export function resumeEligibility(
  state,
  { explicitResume = false, newTask = false, referenceOnly = false, goal, checkout } = {},
) {
  if (newTask || referenceOnly) {
    return { allowed: false, reason: 'new-task-or-read-only-reference' };
  }
  if (explicitResume) {
    return { allowed: true, reason: 'explicit-resume-reconcile-only' };
  }
  if (!state || TERMINAL_PHASES.has(state.phase) || state.phase === 'paused' || state.phase === 'brief-pending') {
    return { allowed: false, reason: 'not-in-progress' };
  }
  let sameCheckout = false;
  try {
    sameCheckout = sameCanonicalPath(checkout, state.checkout);
  } catch {
    sameCheckout = false;
  }
  const allowed = isNonEmptyText(goal) && goal === state.goal && sameCheckout;
  return {
    allowed,
    reason: allowed ? 'matching-active-task' : 'goal-or-checkout-mismatch',
  };
}

function archiveDecision(s, resolution) {
  if (s.pendingDecision) {
    s.decisionHistory.push({ ...s.pendingDecision, resolution });
    delete s.pendingDecision;
  }
}

function pauseWithDecision(s, reason, choices = ['确认剩余范围及新一轮预算', '保持停止']) {
  archiveDecision(s, `superseded-by-${reason}`);
  s.phase = 'paused';
  s.writerState = 'stopped';
  s.pendingDecision = {
    reason,
    choices,
    phase: s.phase,
    head: s.candidate.head,
    digest: s.candidate.digest,
  };
}

function invalidateReviewsForNewCandidate(s, nextCandidate) {
  if (sameCandidate(s.candidate, nextCandidate)) return false;
  for (const [mod, rev] of Object.entries(s.reviewed)) {
    if (!Object.hasOwn(s.merged, mod) && rev.status === 'approved') {
      s.reviewed[mod] = { ...rev, status: 'stale' };
    }
  }
  s.candidate = {
    head: nextCandidate.head,
    dirty: nextCandidate.dirty,
    digest: nextCandidate.digest,
  };
  // While paused (e.g. round-budget-limit), preserve the pause decision and
  // rebind it to the freshly synced snapshot instead of stripping pendingDecision.
  if (s.phase === 'paused' && s.pendingDecision) {
    s.pendingDecision = {
      ...s.pendingDecision,
      head: nextCandidate.head,
      digest: nextCandidate.digest,
    };
  } else {
    archiveDecision(s, 'superseded-by-candidate-change');
  }
  return true;
}

export function transition(state, command, data = {}) {
  const s = structuredClone(validateState(state));
  requireThat(
    !TERMINAL_PHASES.has(s.phase) || command === 'clear-decision',
    'Terminal state cannot restart or replenish authorization.',
  );

  if (command === 'confirm-brief') {
    assertAllowedKeys(data, ['approvedBy', 'evidence', 'brief'], 'confirm-brief');
    requireThat(s.phase === 'brief-pending', 'confirm-brief requires phase brief-pending.');
    requireThat(data.approvedBy === 'user' && isNonEmptyText(data.evidence), 'confirm-brief requires approvedBy: "user" and evidence.');
    const updatedBrief = data.brief
      ? validateBrief({ ...s.brief, ...data.brief, status: 'confirmed', confirmationEvidence: data.evidence })
      : validateBrief({ ...s.brief, status: 'confirmed', confirmationEvidence: data.evidence });
    s.brief = updatedBrief;
    s.goal = updatedBrief.goal;
    archiveDecision(s, `brief-confirmed: ${data.evidence}`);
    s.phase = 'active';
  } else if (command === 'sync-candidate') {
    assertAllowedKeys(data, ['head', 'dirty', 'digest'], 'sync-candidate');
    validateCandidate(data);
    invalidateReviewsForNewCandidate(s, data);
  } else if (command === 'set-phase') {
    assertAllowedKeys(data, ['phase', 'writerState', 'owner', 'currentCard', 'nextAction', 'candidate'], 'set-phase');
    assertEnum(data.phase, PHASES, 'phase');
    if (data.writerState !== undefined) assertEnum(data.writerState, WRITER_STATES, 'writerState');
    if (s.phase === 'brief-pending') {
      requireThat(data.phase === 'stopped', 'Unconfirmed brief must use confirm-brief before entering execution (or stop).');
    }
    if (s.phase === 'paused') {
      requireThat(
        data.phase === 'stopped',
        'Paused state must use resume-paused (within budget) or authorize-round (new round), not set-phase.',
      );
    }
    requireThat(
      data.phase !== 'completed' && data.phase !== 'merged',
      'Use the complete command to verify candidate, review, effects, and deliveryGate before finishing.',
    );
    if (data.candidate !== undefined) {
      validateCandidate(data.candidate);
      invalidateReviewsForNewCandidate(s, data.candidate);
    }
    const changed =
      data.phase !== s.phase ||
      (data.currentCard !== undefined && data.currentCard !== s.currentCard);
    if (changed) archiveDecision(s, 'superseded-by-phase-or-card');
    s.phase = data.phase;
    if (data.writerState !== undefined) s.writerState = data.writerState;
    if (data.owner !== undefined) s.owner = data.owner;
    if (data.currentCard !== undefined) s.currentCard = data.currentCard;
    if (data.nextAction !== undefined) s.nextAction = data.nextAction;
    if (data.phase === 'stopped') {
      s.writerState = 'stopped';
      archiveDecision(s, 'stopped');
    }
  } else if (command === 'set-writer') {
    assertAllowedKeys(data, ['writerState'], 'set-writer');
    assertEnum(data.writerState, WRITER_STATES, 'writerState');
    s.writerState = data.writerState;
  } else if (command === 'transfer-owner') {
    assertAllowedKeys(data, ['owner', 'handoffId'], 'transfer-owner');
    requireThat(
      typeof data.owner === 'string' && SESSION_ID_PATTERN.test(data.owner) && isNonEmptyText(data.handoffId),
      'transfer-owner requires valid owner session ID and handoffId.',
    );
    requireThat(s.phase !== 'brief-pending' && s.phase !== 'paused', 'Cannot transfer ownership in brief-pending or paused phase.');
    s.owner = data.owner;
    s.writerState = 'idle';
    const evidenceId = `handoff-claim:${data.handoffId}`;
    if (!Object.hasOwn(s.evidence, evidenceId)) {
      s.evidence[evidenceId] = { owner: data.owner, handoffId: data.handoffId };
    }
  } else if (command === 'record-review') {
    assertAllowedKeys(
      data,
      ['module', 'status', 'head', 'digest', 'evidence', 'kind', 'countAttempt', 'reviewerRequests', 'reviewerTokens'],
      'record-review',
    );
    requireThat(
      s.phase === 'active' || s.phase === 'review',
      'record-review is only allowed in active or review phase.',
    );
    requireThat(isSafeKey(data.module), 'Invalid review module name.');
    assertEnum(data.status, ['pending', 'blocked', 'approved'], 'review.status');
    requireThat(
      data.head === s.candidate.head && data.digest === s.candidate.digest,
      'Review must bind to the exact current candidate (head + digest).',
    );
    requireThat(!Object.hasOwn(s.merged, data.module), 'Cannot overwrite review of an already merged module.');
    requireThat(isNonEmptyText(data.evidence), 'Review requires evidence.');

    const shouldCount = data.countAttempt ?? (data.status === 'approved' || data.status === 'blocked');
    if (shouldCount) {
      s.budget.reviewAttempts++;
    }

    const record = {
      status: data.status,
      head: data.head,
      digest: data.digest,
      evidence: data.evidence,
    };
    if (data.kind !== undefined) record.kind = data.kind;
    if (data.reviewerRequests !== undefined) {
      requireThat(isNonNegativeInt(data.reviewerRequests), 'reviewerRequests must be a nonnegative integer.');
      record.reviewerRequests = data.reviewerRequests;
    }
    if (data.reviewerTokens !== undefined) {
      requireThat(isNonNegativeInt(data.reviewerTokens), 'reviewerTokens must be a nonnegative integer.');
      record.reviewerTokens = data.reviewerTokens;
    }
    s.reviewed[data.module] = record;

    if (data.status === 'approved' && s.pendingDecision?.subject === `review:${data.module}`) {
      archiveDecision(s, 'review-resolved');
    }
    if (data.status === 'blocked' && s.budget.reviewAttempts >= s.budget.maxReviewAttempts) {
      pauseWithDecision(s, 'review-attempt-limit', ['确认继续修复并授权新一轮审核额度', '交付当前候选并人工接管', '保持停止']);
    }
  } else if (command === 'record-effect') {
    assertAllowedKeys(data, ['id', 'kind', 'status', 'evidence', 'module', 'head', 'digest'], 'record-effect');
    requireThat(s.phase !== 'brief-pending', 'Confirm brief before recording external effects.');
    requireThat(isSafeKey(data.id), 'Effect requires a stable non-reserved id.');
    assertEnum(data.status, EFFECT_STATUSES, 'effect.status');
    const { id, ...effect } = data;
    const previous = s.effects[id];
    if (previous) {
      requireThat(
        previous.kind === effect.kind &&
          previous.module === effect.module &&
          previous.head === effect.head &&
          previous.digest === effect.digest,
        'Effect identity (kind/module/head/digest) cannot change.',
      );
      requireThat(
        (previous.status !== 'done' && previous.status !== 'cancelled') ||
          JSON.stringify(previous) === JSON.stringify(effect),
        'Finalized (done/cancelled) effect is immutable.',
      );
      requireThat(
        !(previous.status === 'unknown' && effect.status === 'pending'),
        'Reconcile unknown effect to done or cancelled before retry.',
      );
    }
    s.effects[id] = effect;
    if (effect.kind === 'merge' && effect.status === 'done') {
      const rev = s.reviewed[effect.module];
      requireThat(
        rev?.status === 'approved' &&
          sameCandidate(rev, effect) &&
          sameCandidate(effect, s.candidate),
        'Done merge requires an approved review matching the current candidate (head + digest).',
      );
      s.merged[effect.module] = { head: effect.head, digest: effect.digest };
      if (s.pendingDecision?.subject === `effect:${id}`) {
        archiveDecision(s, 'merge-resolved');
      }
    } else if ((effect.status === 'done' || effect.status === 'cancelled') && s.pendingDecision?.subject === `effect:${id}`) {
      archiveDecision(s, `effect-${effect.status}`);
    }
  } else if (command === 'complete') {
    assertAllowedKeys(data, ['summary'], 'complete');
    requireThat(
      s.phase === 'active' || s.phase === 'review',
      'Task must be in active or review phase to complete.',
    );
    requireThat(s.brief.status !== 'draft', 'Draft brief must be confirmed before completing.');
    if (data.summary !== undefined) {
      requireThat(isNonEmptyText(data.summary), 'complete.summary must be a non-empty string when provided.');
      if (!Object.hasOwn(s.evidence, 'delivery-summary')) {
        s.evidence['delivery-summary'] = data.summary;
      }
    }
    archiveDecision(s, 'completed');
    s.writerState = 'stopped';
    s.phase = s.brief.deliveryGate === 'merge' ? 'merged' : 'completed';
  } else if (command === 'set-decision') {
    assertAllowedKeys(data, ['reason', 'choices', 'subject', 'pause'], 'set-decision');
    archiveDecision(s, 'superseded-by-new-decision');
    if (data.pause === true) {
      s.phase = 'paused';
      s.writerState = 'stopped';
    }
    const decision = {
      reason: data.reason,
      choices: data.choices,
      phase: s.phase,
      head: s.candidate.head,
      digest: s.candidate.digest,
    };
    if (data.subject !== undefined) decision.subject = data.subject;
    s.pendingDecision = decision;
  } else if (command === 'clear-decision') {
    assertAllowedKeys(data, ['resolution'], 'clear-decision');
    requireThat(isNonEmptyText(data.resolution), 'clear-decision requires resolution evidence.');
    archiveDecision(s, data.resolution);
  } else if (command === 'record-evidence') {
    assertAllowedKeys(data, ['id', 'value'], 'record-evidence');
    requireThat(isSafeKey(data.id) && data.value !== undefined, 'Evidence requires non-reserved id and value.');
    requireThat(
      !Object.hasOwn(s.evidence, data.id) || JSON.stringify(s.evidence[data.id]) === JSON.stringify(data.value),
      'Evidence IDs are immutable; append a new ID for updates.',
    );
    s.evidence[data.id] = data.value;
  } else if (command === 'record-scope') {
    assertAllowedKeys(data, ['id', 'decision', 'approvedBy', 'evidence'], 'record-scope');
    const prior = s.scopeDecisions.find(d => d.id === data.id);
    requireThat(!prior || JSON.stringify(prior) === JSON.stringify(data), 'Scope decision IDs are immutable.');
    if (!prior) s.scopeDecisions.push(data);
  } else if (command === 'record-progress') {
    assertAllowedKeys(data, ['requests', 'steps', 'microFixAttempts'], 'record-progress');
    for (const key of ['requests', 'steps']) {
      if (data[key] === undefined) continue;
      requireThat(
        isNonNegativeInt(data[key]) && data[key] >= s.budget[key],
        `Progress ${key} must be a monotonic round total (>= ${s.budget[key]}).`,
      );
      s.budget[key] = data[key];
    }
    if (data.microFixAttempts !== undefined) {
      requireThat(
        isNonNegativeInt(data.microFixAttempts) && data.microFixAttempts >= s.budget.microFixAttempts,
        `Progress microFixAttempts must be a monotonic round total (>= ${s.budget.microFixAttempts}).`,
      );
      s.budget.microFixAttempts = data.microFixAttempts;
    }
    if (s.budget.requests >= s.budget.maxRequests || s.budget.steps >= s.budget.maxSteps) {
      pauseWithDecision(s, 'round-budget-limit');
    } else if (s.budget.microFixAttempts > s.budget.maxMicroFixAttempts) {
      pauseWithDecision(s, 'micro-fix-limit', ['确认放宽微修上限并继续', '停止并交由人工排查']);
    }
  } else if (command === 'reserve-hop') {
    assertAllowedKeys(data, ['reservation'], 'reserve-hop');
    requireThat(isNonEmptyText(data.reservation), 'reserve-hop requires a non-empty reservation ID.');
    if (!s.budget.reservations.includes(data.reservation)) {
      if (s.budget.autoHops >= s.budget.maxAutoHops) {
        pauseWithDecision(s, 'auto-hop-limit');
      } else {
        requireThat(
          s.phase !== 'paused' && s.phase !== 'brief-pending' && !s.pendingDecision,
          'Resolve pending decision or brief confirmation before automatic handoff.',
        );
        s.budget.reservations.push(data.reservation);
        s.budget.autoHops++;
      }
    }
  } else if (command === 'resume-paused') {
    assertAllowedKeys(data, [], 'resume-paused');
    requireThat(s.phase === 'paused', 'resume-paused requires phase paused.');
    requireThat(
      s.budget.requests < s.budget.maxRequests &&
        s.budget.steps < s.budget.maxSteps &&
        s.budget.reviewAttempts < s.budget.maxReviewAttempts &&
        s.budget.microFixAttempts <= s.budget.maxMicroFixAttempts,
      'Round budget exhausted; authorize-round with explicit user approval is required.',
    );
    archiveDecision(s, 'resumed-within-round');
    s.phase = 'active';
    s.writerState = 'idle';
  } else if (command === 'authorize-round') {
    assertAllowedKeys(
      data,
      ['approvedBy', 'evidence', 'maxAutoHops', 'maxRequests', 'maxSteps', 'maxReviewAttempts', 'maxMicroFixAttempts'],
      'authorize-round',
    );
    requireThat(
      s.phase === 'paused' && data.approvedBy === 'user' && isNonEmptyText(data.evidence),
      'authorize-round requires phase paused, approvedBy: "user", and approval evidence.',
    );
    s.decisionHistory.push({
      kind: 'round-budget',
      budget: structuredClone(s.budget),
      authorization: data.evidence,
    });
    archiveDecision(s, `user-approved-round: ${data.evidence}`);
    for (const key of ['maxAutoHops', 'maxRequests', 'maxSteps', 'maxReviewAttempts', 'maxMicroFixAttempts']) {
      if (data[key] !== undefined) s.budget[key] = data[key];
    }
    Object.assign(s.budget, {
      autoHops: 0,
      requests: 0,
      steps: 0,
      reviewAttempts: 0,
      microFixAttempts: 0,
      reservations: [],
    });
    s.phase = 'active';
    s.writerState = 'idle';
  } else {
    throw new Error(`Unknown state mutation: ${command}`);
  }

  s.revision++;
  return validateState(s);
}

export function readTaskState(file) {
  requireThat(fs.lstatSync(file).isFile(), 'state.json must be a regular file, not a symlink.');
  return validateState(parseUniqueJSON(fs.readFileSync(file, 'utf8')));
}

export function withStateLock(file, operation, { waitMs = 0 } = {}) {
  const lock = `${file}.lock`;
  const deadline = Date.now() + waitMs;
  let fd;
  while (fd === undefined) {
    try {
      fd = fs.openSync(lock, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return operation();
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

function writeAtomic(file, state) {
  const parent = path.dirname(file);
  fs.mkdirSync(parent, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(parent, '.auto-ship-state-'));
  try {
    const tmp = path.join(tempDir, 'state.json');
    fs.writeFileSync(tmp, JSON.stringify(validateState(state), null, 2) + '\n', { mode: 0o600 });
    const fd = fs.openSync(tmp, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export function updateState(file, command, data, expectedRevision, { verifyLiveCandidate = true } = {}) {
  if (command === 'init') {
    requireThat(isPlainObject(data) && isNonEmptyText(data.checkout), 'init requires checkout path.');
    const checkout = canonicalPath(data.checkout);
    const policyStateDir = resolvePolicy(checkout).policy.stateDir;
    const stateDir = normalizeRelativeDir(data.stateDir ?? policyStateDir, 'stateDir');
    requireThat(
      stateDir === policyStateDir,
      `stateDir "${stateDir}" drifts from repository policy stateDir "${policyStateDir}".`,
    );
    assertCanonicalStatePath(file, checkout, stateDir);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return withStateLock(file, () => {
    if (command === 'init') {
      requireThat(!fs.existsSync(file), 'state.json already exists; init never overwrites.');
      const next = initialState(data);
      writeAtomic(file, next);
      appendTimeline(file, next, 'state init');
      return next;
    }
    const current = readTaskState(file);
    assertCanonicalStatePath(file, current.checkout, current.stateDir);
    requireThat(
      isNonNegativeInt(expectedRevision) && current.revision === expectedRevision,
      `Revision conflict: expected ${expectedRevision}, actual ${current.revision}. Reread before mutating.`,
    );

    let effectiveData = data;
    if (command === 'sync-candidate' && (!data || Object.keys(data).length === 0)) {
      const live = computeCandidate(current.checkout, { stateDir: current.stateDir });
      effectiveData = { head: live.head, dirty: live.dirty, digest: live.digest };
    }

    if (verifyLiveCandidate && (command === 'complete' || command === 'record-review')) {
      const live = computeCandidate(current.checkout, { stateDir: current.stateDir });
      requireThat(
        live.head === current.candidate.head && live.digest === current.candidate.digest,
        'Live candidate changed since last sync; run sync-candidate (invalidating stale reviews) before proceeding.',
      );
    }

    const next = transition(current, command, effectiveData);
    writeAtomic(file, next);
    if (command === 'authorize-round') appendTimeline(file, next, 'authorize-round');
    return next;
  });
}

export function compactStateSummary(state) {
  const s = validateState(state);
  const reviewEntries = Object.values(s.reviewed);
  const hasSubReviewRequests = reviewEntries.some(r => r.reviewerRequests !== undefined);
  const hasSubReviewTokens = reviewEntries.some(r => r.reviewerTokens !== undefined);
  const subReviewUsage =
    hasSubReviewRequests || hasSubReviewTokens
      ? {
          ...(hasSubReviewRequests
            ? { requests: reviewEntries.reduce((sum, r) => sum + (r.reviewerRequests ?? 0), 0) }
            : {}),
          ...(hasSubReviewTokens
            ? { tokens: reviewEntries.reduce((sum, r) => sum + (r.reviewerTokens ?? 0), 0) }
            : {}),
        }
      : undefined;
  const warning = budgetWarning(s);
  return {
    displayBanner: displayBanner(s),
    ...(warning ? { budgetWarning: warning } : {}),
    revision: s.revision,
    phase: s.phase,
    writerState: s.writerState,
    owner: s.owner,
    currentCard: s.currentCard,
    nextAction: s.nextAction,
    candidate: s.candidate,
    budget: {
      requests: `${s.budget.requests}/${s.budget.maxRequests}`,
      steps: `${s.budget.steps}/${s.budget.maxSteps}`,
      autoHops: `${s.budget.autoHops}/${s.budget.maxAutoHops}`,
      reviewAttempts: `${s.budget.reviewAttempts}/${s.budget.maxReviewAttempts}`,
      microFixAttempts: `${s.budget.microFixAttempts}/${s.budget.maxMicroFixAttempts}`,
    },
    ...(subReviewUsage ? { subReviewUsage } : {}),
    reviewed: Object.fromEntries(
      Object.entries(s.reviewed).map(([mod, rev]) => [mod, rev.status]),
    ),
    merged: Object.keys(s.merged),
    effects: Object.fromEntries(
      Object.entries(s.effects).map(([id, eff]) => [id, eff.status]),
    ),
    ...(s.pendingDecision ? { pendingDecision: s.pendingDecision } : {}),
  };
}

/**
 * Atomically apply an ordered list of state transitions under a single file
 * lock and a single entry CAS revision check. Eliminates multi-turn bookkeeping
 * overhead while rolling back completely if any transition fails.
 */
export function batchState(file, ops, expectedRevision, { verifyLiveCandidate = true } = {}) {
  requireThat(
    Array.isArray(ops) && ops.length > 0 && ops.length <= 32,
    'batch requires a non-empty ops array (1 to 32 operations).',
  );
  for (const op of ops) {
    requireThat(isPlainObject(op) && isNonEmptyText(op.command), 'Each batch op requires a command string.');
    requireThat(op.command !== 'init', 'init cannot run inside batch.');
  }

  return withStateLock(file, () => {
    const start = readTaskState(file);
    assertCanonicalStatePath(file, start.checkout, start.stateDir);
    requireThat(
      isNonNegativeInt(expectedRevision) && start.revision === expectedRevision,
      `Revision conflict: expected ${expectedRevision}, actual ${start.revision}. Reread before mutating.`,
    );

    let state = start;
    const roundEvents = [];
    let cachedLive = null;
    const liveCandidate = () => {
      if (!cachedLive) {
        cachedLive = computeCandidate(state.checkout, { stateDir: state.stateDir });
      }
      return cachedLive;
    };

    for (const op of ops) {
      let effectiveData = op.data ?? {};
      if (op.command === 'sync-candidate' && Object.keys(effectiveData).length === 0) {
        const live = liveCandidate();
        effectiveData = { head: live.head, dirty: live.dirty, digest: live.digest };
      }
      if (verifyLiveCandidate && (op.command === 'complete' || op.command === 'record-review')) {
        const live = liveCandidate();
        requireThat(
          live.head === state.candidate.head && live.digest === state.candidate.digest,
          'Live candidate changed since last sync; include sync-candidate before record-review or complete.',
        );
      }
      state = transition(state, op.command, effectiveData);
      if (op.command === 'authorize-round') roundEvents.push(state);
    }

    writeAtomic(file, state);
    for (const round of roundEvents) appendTimeline(file, round, 'authorize-round');
    return {
      startingRevision: start.revision,
      revision: state.revision,
      appliedCount: ops.length,
      state,
    };
  });
}
