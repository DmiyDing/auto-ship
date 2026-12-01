import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { assessBrief } from '../../core/src/brief.mjs';
import { computeCandidate } from '../../core/src/candidate.mjs';
import { handoff } from '../../core/src/handoff.mjs';
import { parseUniqueJSON } from '../../core/src/json.mjs';
import { writeResumePack } from '../../core/src/pack.mjs';
import { resolvePolicy, validatePolicy } from '../../core/src/policy.mjs';
import { readTaskState, resumeEligibility, updateState } from '../../core/src/state.mjs';
import { CLI_PATH, createTempGitRepo, runCli } from '../helpers.mjs';

function makeDirectBrief(overrides = {}) {
  return {
    goal: 'Fix value export in src.js',
    scope: ['src.js'],
    acceptance: ['src.js exports updated value and unit check passes'],
    prohibitions: ['Do not touch unrelated files'],
    deliveryGate: 'local-candidate',
    stopPoints: ['Stop after local-candidate verification'],
    status: 'auto-clear',
    confirmationEvidence: null,
    ...overrides,
  };
}

test('1. Stale revision conflict rejects mutation and leaves state.json untouched', () => {
  const repo = createTempGitRepo();
  try {
    const s0 = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief(),
      owner: 'codex:s1',
      currentCard: 'card-1',
      nextAction: 'Edit src.js',
    });
    assert.equal(s0.revision, 0);

    const s1 = updateState(
      repo.statePath,
      'record-progress',
      { requests: 3, steps: 1 },
      0,
    );
    assert.equal(s1.revision, 1);

    const bytesBefore = fs.readFileSync(repo.statePath, 'utf8');
    assert.throws(
      () =>
        updateState(
          repo.statePath,
          'record-progress',
          { requests: 4, steps: 2 },
          0, // stale revision!
        ),
      /Revision conflict/i,
    );
    const bytesAfter = fs.readFileSync(repo.statePath, 'utf8');
    assert.equal(bytesAfter, bytesBefore);
  } finally {
    repo.cleanup();
  }
});

test('2. Editing a file after review approval invalidates review even when HEAD is unchanged', () => {
  const repo = createTempGitRepo();
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief(),
      owner: 'codex:s1',
      currentCard: 'card-1',
      nextAction: 'Implement fix',
    });

    // Make a dirty edit (no commit -> HEAD stays unchanged)
    fs.writeFileSync(path.join(repo.dir, 'src.js'), 'export const value = 2;\n', 'utf8');
    state = updateState(repo.statePath, 'sync-candidate', {}, state.revision);
    assert.equal(state.candidate.head, repo.head);
    assert.equal(state.candidate.dirty, true);
    const reviewedDigest = state.candidate.digest;

    // Writing files inside stateDir must NOT change the code candidate digest
    writeResumePack(repo.statePath, '# checkpoint\nstateDir file should be ignored by candidate digest.\n');
    const afterPackCandidate = computeCandidate(repo.dir, { stateDir: state.stateDir });
    assert.equal(afterPackCandidate.digest, reviewedDigest);

    // Approve review bound to exact (head, digest)
    state = updateState(
      repo.statePath,
      'record-review',
      {
        module: 'core',
        status: 'approved',
        head: state.candidate.head,
        digest: reviewedDigest,
        evidence: 'receipts/review-1.json',
      },
      state.revision,
    );
    assert.equal(state.reviewed.core.status, 'approved');

    // Now edit src.js again WITHOUT committing (HEAD still identical!)
    fs.writeFileSync(path.join(repo.dir, 'src.js'), 'export const value = 999;\n', 'utf8');
    const liveAfterEdit = computeCandidate(repo.dir, { stateDir: state.stateDir });
    assert.equal(liveAfterEdit.head, repo.head);
    assert.notEqual(liveAfterEdit.digest, reviewedDigest);

    // Direct completion fails closed on live candidate mismatch
    assert.throws(
      () => updateState(repo.statePath, 'complete', {}, state.revision),
      /Live candidate changed/i,
    );

    // Syncing candidate automatically downgrades the prior approved review to stale
    state = updateState(repo.statePath, 'sync-candidate', {}, state.revision);
    assert.equal(state.candidate.digest, liveAfterEdit.digest);
    assert.equal(state.reviewed.core.status, 'stale');

    // Completing with a stale review is rejected
    assert.throws(
      () => updateState(repo.statePath, 'complete', {}, state.revision),
      /stale/i,
    );
  } finally {
    repo.cleanup();
  }
});

test('3. Lost external action receipt (unknown effect) blocks blind retry and completion until reconciled', () => {
  const repo = createTempGitRepo();
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief(),
      owner: 'codex:s1',
      currentCard: 'card-1',
      nextAction: 'Run review and external step',
    });

    state = updateState(
      repo.statePath,
      'record-review',
      {
        module: 'core',
        status: 'approved',
        head: state.candidate.head,
        digest: state.candidate.digest,
        evidence: 'receipts/r1.json',
      },
      state.revision,
    );

    // Start external effect as pending, then receipt lost -> unknown
    state = updateState(
      repo.statePath,
      'record-effect',
      {
        id: 'push-1',
        kind: 'push',
        status: 'pending',
        evidence: 'started git push',
      },
      state.revision,
    );
    state = updateState(
      repo.statePath,
      'record-effect',
      {
        id: 'push-1',
        kind: 'push',
        status: 'unknown',
        evidence: 'network timeout before push receipt',
      },
      state.revision,
    );

    // Blind retry (unknown -> pending) is forbidden
    assert.throws(
      () =>
        updateState(
          repo.statePath,
          'record-effect',
          {
            id: 'push-1',
            kind: 'push',
            status: 'pending',
            evidence: 'retrying without checking remote',
          },
          state.revision,
        ),
      /Reconcile unknown effect/i,
    );

    // Completion is blocked while effect is unknown
    assert.throws(
      () => updateState(repo.statePath, 'complete', {}, state.revision),
      /Unresolved \(pending or unknown\) effects/i,
    );

    // Explicit reconciliation (verified remote state -> done) unblocks completion
    state = updateState(
      repo.statePath,
      'record-effect',
      {
        id: 'push-1',
        kind: 'push',
        status: 'done',
        evidence: 'verified remote branch matches candidate SHA',
      },
      state.revision,
    );
    state = updateState(repo.statePath, 'complete', {}, state.revision);
    assert.equal(state.phase, 'completed');
  } finally {
    repo.cleanup();
  }
});

test('4. Concurrent handoff claim lock allows exactly one winner and blocks writing/self-claim', async () => {
  const repo = createTempGitRepo();
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief(),
      owner: 'codex:sender',
      currentCard: 'card-1',
      nextAction: 'Prepare handoff',
    });

    writeResumePack(repo.statePath, '# Resume Pack\n- Next: continue card-1\n');

    // Writer still actively writing -> prepare rejected
    state = updateState(repo.statePath, 'set-writer', { writerState: 'writing' }, state.revision);
    assert.throws(
      () => handoff('prepare', repo.statePath, { session: 'codex:sender' }),
      /must stop writing/i,
    );

    // Quiesce writer -> prepare succeeds
    state = updateState(repo.statePath, 'set-writer', { writerState: 'stopped' }, state.revision);
    const offer = handoff('prepare', repo.statePath, { session: 'codex:sender' });
    assert.equal(offer.status, 'prepared');
    assert.equal(offer.mayDispatch, true);

    // Retrying prepare on same offer does not dispatch or reserve again
    const retryOffer = handoff('prepare', repo.statePath, { session: 'codex:sender' });
    assert.equal(retryOffer.mayDispatch, false);
    assert.equal(readTaskState(repo.statePath).budget.autoHops, 1);

    // Source session cannot claim its own offer
    assert.throws(
      () => handoff('claim', repo.statePath, { id: offer.id, session: 'codex:sender' }),
      /different session/i,
    );

    // Spawn 2 parallel child processes racing to claim the same handoff ID
    const spawnClaim = session =>
      new Promise(resolve => {
        const child = spawn(
          process.execPath,
          [CLI_PATH, 'handoff', 'claim', repo.statePath, '--id', offer.id, '--session', session],
          { encoding: 'utf8' },
        );
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', chunk => { stdout += chunk; });
        child.stderr.on('data', chunk => { stderr += chunk; });
        child.on('close', code => resolve({ session, code, stdout, stderr }));
      });

    const results = await Promise.all([
      spawnClaim('codex:racer-1'),
      spawnClaim('codex:racer-2'),
    ]);

    const winners = results.filter(r => r.code === 0);
    const losers = results.filter(r => r.code !== 0);
    assert.equal(winners.length, 1, `Expected 1 winner, got ${JSON.stringify(results)}`);
    assert.equal(losers.length, 1, `Expected 1 loser, got ${JSON.stringify(results)}`);
    assert.match(losers[0].stderr, /already claimed/i);

    const status = handoff('status', repo.statePath, { id: offer.id });
    assert.equal(status.status, 'claimed');
    assert.equal(status.successorSessionId, winners[0].session);
    assert.equal(readTaskState(repo.statePath).owner, winners[0].session);
  } finally {
    repo.cleanup();
  }
});

test('5. Budgets and review counts persist across handoff, resume-paused, and archive on authorize-round', () => {
  const repo = createTempGitRepo();
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief(),
      owner: 'codex:s1',
      currentCard: 'card-1',
      nextAction: 'Work',
      budgets: { maxRequests: 10, maxSteps: 5, maxAutoHops: 2, maxReviewAttempts: 3 },
    });

    // Session 1 consumes requests/steps and 1 review attempt
    state = updateState(repo.statePath, 'record-progress', { requests: 6, steps: 2 }, state.revision);
    state = updateState(
      repo.statePath,
      'record-review',
      {
        module: 'core',
        status: 'blocked',
        head: state.candidate.head,
        digest: state.candidate.digest,
        evidence: 'receipts/r1-blocked.json',
      },
      state.revision,
    );
    assert.equal(state.budget.reviewAttempts, 1);

    // Handoff to Session 2
    state = updateState(repo.statePath, 'set-writer', { writerState: 'stopped' }, state.revision);
    writeResumePack(repo.statePath, '# Pack\nCarry over budget.\n');
    const offer = handoff('prepare', repo.statePath, { session: 'codex:s1' });
    const claimed = handoff('claim', repo.statePath, { id: offer.id, session: 'antigravity:s2' });
    assert.equal(claimed.status, 'claimed');

    // Verify budgets did NOT reset after handoff
    state = readTaskState(repo.statePath);
    assert.equal(state.owner, 'antigravity:s2');
    assert.equal(state.budget.requests, 6);
    assert.equal(state.budget.steps, 2);
    assert.equal(state.budget.autoHops, 1);
    assert.equal(state.budget.reviewAttempts, 1);

    // Temporary pause (while budget NOT exhausted) -> resume-paused preserves all counters
    state = updateState(
      repo.statePath,
      'set-decision',
      { reason: 'waiting-for-clarification', choices: ['Continue', 'Stop'], pause: true },
      state.revision,
    );
    assert.equal(state.phase, 'paused');
    state = updateState(repo.statePath, 'resume-paused', {}, state.revision);
    assert.equal(state.phase, 'active');
    assert.equal(state.budget.requests, 6);
    assert.equal(state.budget.steps, 2);
    assert.equal(state.budget.autoHops, 1);
    assert.equal(state.budget.reviewAttempts, 1);

    // Hit maxRequests -> auto-pause with round-budget-limit
    state = updateState(repo.statePath, 'record-progress', { requests: 10, steps: 3 }, state.revision);
    assert.equal(state.phase, 'paused');
    assert.equal(state.pendingDecision.reason, 'round-budget-limit');

    // resume-paused is REJECTED when budget is exhausted
    assert.throws(
      () => updateState(repo.statePath, 'resume-paused', {}, state.revision),
      /Round budget exhausted/i,
    );

    // authorize-round archives prior totals in decisionHistory and opens a new round
    state = updateState(
      repo.statePath,
      'authorize-round',
      {
        approvedBy: 'user',
        evidence: 'User approved round 2 in chat',
        maxRequests: 20,
      },
      state.revision,
    );
    assert.equal(state.phase, 'active');
    assert.equal(state.budget.requests, 0);
    assert.equal(state.budget.steps, 0);
    assert.equal(state.budget.autoHops, 0);
    assert.equal(state.budget.reviewAttempts, 0);
    assert.equal(state.budget.maxRequests, 20);
    const archivedBudget = state.decisionHistory.find(entry => entry.kind === 'round-budget');
    assert.ok(archivedBudget);
    assert.equal(archivedBudget.budget.requests, 10);
    assert.equal(archivedBudget.budget.reviewAttempts, 1);
    assert.equal(archivedBudget.budget.autoHops, 1);
  } finally {
    repo.cleanup();
  }
});

test('6. New tasks and read-only references cannot be hijacked by historical checkpoints', () => {
  const repo = createTempGitRepo();
  try {
    // --new-task and --reference-only deny BEFORE touching disk (nonexistent path still succeeds with allowed:false)
    const fakePath = path.join(repo.dir, '.auto-ship', 'tasks', 'missing', 'state.json');
    const newTaskRes = runCli(['state', 'check-resume', fakePath, '--new-task']);
    assert.equal(newTaskRes.status, 0);
    assert.deepEqual(newTaskRes.json(), { allowed: false, reason: 'new-task-or-read-only-reference' });

    const refOnlyRes = runCli(['state', 'check-resume', fakePath, '--reference-only', '--explicit-resume']);
    assert.equal(refOnlyRes.status, 0);
    assert.deepEqual(refOnlyRes.json(), { allowed: false, reason: 'new-task-or-read-only-reference' });

    // Create an active task
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief({ goal: 'Original exact goal' }),
      owner: 'codex:s1',
      currentCard: 'card-1',
      nextAction: 'Continue',
    });

    // Wrong goal cannot hijack
    assert.equal(
      resumeEligibility(state, { goal: 'Brand new task', checkout: repo.dir }).allowed,
      false,
    );
    // Exact goal + canonical checkout matches
    assert.deepEqual(
      resumeEligibility(state, { goal: 'Original exact goal', checkout: repo.dir }),
      { allowed: true, reason: 'matching-active-task' },
    );

    // Stopped / paused task cannot implicitly resume
    state = updateState(repo.statePath, 'set-phase', { phase: 'stopped' }, state.revision);
    assert.deepEqual(
      resumeEligibility(state, { goal: 'Original exact goal', checkout: repo.dir }),
      { allowed: false, reason: 'not-in-progress' },
    );
  } finally {
    repo.cleanup();
  }
});

test('7. Local-candidate delivery gate completes cleanly without requiring a merge', () => {
  const repo = createTempGitRepo();
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: makeDirectBrief({ deliveryGate: 'local-candidate' }),
      owner: 'codex:s1',
      currentCard: 'card-1',
      nextAction: 'Implement and verify local candidate',
    });

    fs.writeFileSync(path.join(repo.dir, 'src.js'), 'export const value = 42;\n', 'utf8');
    state = updateState(repo.statePath, 'sync-candidate', {}, state.revision);
    state = updateState(
      repo.statePath,
      'record-evidence',
      { id: 'test-run-1', value: { command: 'npm test', passed: true } },
      state.revision,
    );
    state = updateState(
      repo.statePath,
      'record-review',
      {
        module: 'src',
        status: 'approved',
        head: state.candidate.head,
        digest: state.candidate.digest,
        evidence: 'receipts/review-src.json',
      },
      state.revision,
    );

    // Completes legally with empty `merged` and zero external effects
    state = updateState(
      repo.statePath,
      'complete',
      { summary: 'Local candidate verified and reviewed.' },
      state.revision,
    );
    assert.equal(state.phase, 'completed');
    assert.deepEqual(state.merged, {});
    assert.deepEqual(state.effects, {});

    // Verify patch gate DOES require a done patch effect
    const repo2 = createTempGitRepo();
    try {
      let s2 = updateState(repo2.statePath, 'init', {
        checkout: repo2.dir,
        brief: makeDirectBrief({ deliveryGate: 'patch' }),
        owner: 'codex:s1',
        currentCard: 'card-patch',
        nextAction: 'Export patch',
      });
      s2 = updateState(
        repo2.statePath,
        'record-review',
        {
          module: 'src',
          status: 'approved',
          head: s2.candidate.head,
          digest: s2.candidate.digest,
          evidence: 'receipts/review.json',
        },
        s2.revision,
      );
      assert.throws(
        () => updateState(repo2.statePath, 'complete', {}, s2.revision),
        /done patch effect/i,
      );
      s2 = updateState(
        repo2.statePath,
        'record-effect',
        {
          id: 'patch-1',
          kind: 'patch',
          status: 'done',
          head: s2.candidate.head,
          digest: s2.candidate.digest,
          evidence: 'dist/fix.patch',
        },
        s2.revision,
      );
      s2 = updateState(repo2.statePath, 'complete', {}, s2.revision);
      assert.equal(s2.phase, 'completed');
    } finally {
      repo2.cleanup();
    }
  } finally {
    repo.cleanup();
  }
});

test('8. Vague or high-risk input triggers Task Brief confirmation gate; clear small input runs direct', () => {
  const repo = createTempGitRepo();
  try {
    // Vague Chinese request -> confirm-brief with 1-2 choices
    const vagueZh = assessBrief('帮我优化一下代码性能');
    assert.equal(vagueZh.mode, 'confirm-brief');
    assert.equal(vagueZh.brief.status, 'draft');
    assert.ok(vagueZh.questions.length >= 1 && vagueZh.questions.length <= 2);

    // Vague English request -> confirm-brief
    const vagueEn = assessBrief('Clean up and refactor the code');
    assert.equal(vagueEn.mode, 'confirm-brief');
    assert.equal(vagueEn.brief.status, 'draft');

    // High-risk concrete request -> still confirm-brief
    const highRisk = assessBrief('Delete old tables in schema.sql and deploy to production');
    assert.equal(highRisk.mode, 'confirm-brief');
    assert.ok(highRisk.reasons.some(r => r.startsWith('high-risk:')));
    assert.ok(highRisk.questions.length >= 1 && highRisk.questions.length <= 2);

    // Clear small local request -> direct auto-clear
    const clearEn = assessBrief('Fix off-by-one check in core/src/state.mjs for maxRequests');
    assert.equal(clearEn.mode, 'direct');
    assert.equal(clearEn.brief.status, 'auto-clear');
    assert.equal(clearEn.questions.length, 0);

    const clearZh = assessBrief('修复 auth.ts 里登录重试超时不生效的问题');
    assert.equal(clearZh.mode, 'direct');
    assert.equal(clearZh.brief.status, 'auto-clear');

    // Initializing state with draft brief enters brief-pending and blocks execution
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: vagueZh.brief,
      owner: 'codex:s1',
      currentCard: 'brief-confirm',
      nextAction: 'Wait for user brief confirmation',
    });
    assert.equal(state.phase, 'brief-pending');

    assert.throws(
      () => updateState(repo.statePath, 'set-phase', { phase: 'active' }, state.revision),
      /confirm-brief/i,
    );
    assert.throws(
      () =>
        updateState(
          repo.statePath,
          'record-review',
          {
            module: 'core',
            status: 'approved',
            head: state.candidate.head,
            digest: state.candidate.digest,
            evidence: 'fake',
          },
          state.revision,
        ),
      /active or review/i,
    );

    // Confirming the brief transitions cleanly to active
    state = updateState(
      repo.statePath,
      'confirm-brief',
      {
        approvedBy: 'user',
        evidence: 'User selected option 1: limit optimization to src.js',
        brief: {
          scope: ['src.js'],
          acceptance: ['Benchmark passes under 50ms'],
        },
      },
      state.revision,
    );
    assert.equal(state.phase, 'active');
    assert.equal(state.brief.status, 'confirmed');
    assert.deepEqual(state.brief.scope, ['src.js']);
  } finally {
    repo.cleanup();
  }
});

test('Boundary matrix: strict unique JSON parser and repo-policy validation', () => {
  // Duplicate keys and Unicode-escaped duplicate keys rejected
  assert.throws(() => parseUniqueJSON('{"a":1,"a":2}'), /Duplicate JSON key/i);
  assert.throws(() => parseUniqueJSON('{"a":1,"\\u0061":2}'), /Duplicate JSON key/i);
  // Equal keys in sibling/nested objects or inside strings are allowed
  assert.deepEqual(
    parseUniqueJSON('{"note":"{\\"a\\":1,\\"a\\":2}","x":{"a":1},"y":{"a":2}}'),
    { note: '{"a":1,"a":2}', x: { a: 1 }, y: { a: 2 } },
  );

  // Policy rejects parent-traversal stateDir and invalid budget ordering
  assert.throws(() => validatePolicy({ stateDir: '../escape' }), /stay inside/i);
  assert.throws(
    () => validatePolicy({ budgets: { softContextTokens: 200_000, hardContextTokens: 150_000 } }),
    /softContextTokens/i,
  );

  const repo = createTempGitRepo();
  try {
    // Missing policy file falls back cleanly to defaults
    const defaults = resolvePolicy(repo.dir);
    assert.equal(defaults.source, 'defaults');
    assert.equal(defaults.policy.stateDir, '.auto-ship/tasks');
    assert.equal(defaults.policy.delivery.defaultGate, 'local-candidate');
  } finally {
    repo.cleanup();
  }
});
