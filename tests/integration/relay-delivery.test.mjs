import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createTempGitRepo, runCli } from '../helpers.mjs';

test('Milestone 1 E2E: Session A stops mid-task and Session B verifies candidate, inherits bounds, and delivers', () => {
  const repo = createTempGitRepo('auto-ship-e2e-');
  try {
    // Target repo defines its own repo-policy (.auto-ship.json)
    fs.writeFileSync(
      path.join(repo.dir, '.auto-ship.json'),
      JSON.stringify(
        {
          schemaVersion: 1,
          stateDir: '.auto-ship/tasks',
          delivery: { defaultGate: 'local-candidate', allowedExternalActions: ['patch'] },
          review: { requireForTier1: true },
          budgets: { maxRequests: 30, maxSteps: 10, maxAutoHops: 2 },
          prohibitions: ['Do not modify .gitignore'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    // --- Session A ---
    const policyRes = runCli(['policy', 'resolve', '--cwd', repo.dir]);
    assert.equal(policyRes.status, 0);
    const { policy } = policyRes.json();
    assert.equal(policy.budgets.maxRequests, 30);

    // Step 1: Colloquial request assessed into a Task Brief
    const assessRes = runCli([
      'brief',
      'assess',
      '--cwd',
      repo.dir,
      '--request',
      '帮我重构一下模块',
    ]);
    assert.equal(assessRes.status, 0);
    const assessed = assessRes.json();
    assert.equal(assessed.mode, 'confirm-brief');
    assert.ok(assessed.questions.length >= 1 && assessed.questions.length <= 2);

    // Initialize state in brief-pending
    const initRes = runCli([
      'state',
      'init',
      repo.statePath,
      '--data',
      JSON.stringify({
        checkout: repo.dir,
        stateDir: policy.stateDir,
        brief: assessed.brief,
        owner: 'codex:session-a',
        currentCard: 'step-1-refactor-src',
        nextAction: 'Await brief confirmation',
        budgets: {
          maxRequests: policy.budgets.maxRequests,
          maxSteps: policy.budgets.maxSteps,
          maxAutoHops: policy.budgets.maxAutoHops,
        },
      }),
    ]);
    assert.equal(initRes.status, 0);
    let rev = initRes.json().revision;

    // User confirms brief with concrete scope & acceptance
    const confirmRes = runCli([
      'state',
      'confirm-brief',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({
        approvedBy: 'user',
        evidence: 'User confirmed: only update src.js to add helper multiply()',
        brief: {
          goal: 'Add multiply helper in src.js and verify locally',
          scope: ['src.js'],
          acceptance: ['src.js exports value and multiply(a, b)', 'Node check passes'],
        },
      }),
    ]);
    assert.equal(confirmRes.status, 0);
    rev = confirmRes.json().revision;

    // Session A does partial implementation, records progress + evidence, then hits checkpoint
    fs.writeFileSync(
      path.join(repo.dir, 'src.js'),
      'export const value = 1;\nexport function multiply(a, b) { return a + b; } // bug to finish in Session B\n',
      'utf8',
    );
    let r = runCli(['state', 'sync-candidate', repo.statePath, '--expected-revision', String(rev)]);
    assert.equal(r.status, 0);
    rev = r.json().revision;
    const midDigest = r.json().candidate.digest;

    r = runCli([
      'state',
      'record-evidence',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ id: 'session-a-draft', value: { note: 'Drafted multiply, needs bug fix & verification' } }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    r = runCli([
      'state',
      'record-progress',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ requests: 14, steps: 3 }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    // Quiesce writer, write compact resume-pack.md, and prepare handoff offer
    r = runCli([
      'state',
      'set-writer',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ writerState: 'stopped' }),
    ]);
    assert.equal(r.status, 0);

    const packRes = runCli(['pack', 'write', repo.statePath], {
      input: '# Resume Pack\n- Goal: Add multiply helper in src.js\n- Next: fix multiply logic, verify, review, complete.\n',
    });
    assert.equal(packRes.status, 0);
    assert.ok(packRes.json().bytes <= 3000);

    const prepRes = runCli(['handoff', 'prepare', repo.statePath, '--session', 'codex:session-a']);
    assert.equal(prepRes.status, 0);
    const offer = prepRes.json();
    assert.equal(offer.status, 'prepared');
    assert.equal(offer.mayDispatch, true);
    assert.equal(offer.digest, midDigest);

    // --- Session B (Fresh session, no prior conversation) ---
    // Verify resume eligibility matches exact goal & checkout
    const eligRes = runCli([
      'state',
      'check-resume',
      repo.statePath,
      '--goal',
      'Add multiply helper in src.js and verify locally',
      '--checkout',
      repo.dir,
    ]);
    assert.equal(eligRes.status, 0);
    assert.equal(eligRes.json().allowed, true);

    // Claim handoff (atomic takeover)
    const claimRes = runCli([
      'handoff',
      'claim',
      repo.statePath,
      '--id',
      offer.id,
      '--session',
      'codex:session-b',
    ]);
    assert.equal(claimRes.status, 0);
    assert.equal(claimRes.json().status, 'claimed');
    assert.equal(claimRes.json().successorSessionId, 'codex:session-b');

    // Read state and confirm inherited brief, evidence, and non-reset budgets
    const showRes = runCli(['state', 'show', repo.statePath]);
    assert.equal(showRes.status, 0);
    const inherited = showRes.json();
    assert.equal(inherited.owner, 'codex:session-b');
    assert.equal(inherited.budget.requests, 14);
    assert.equal(inherited.budget.steps, 3);
    assert.equal(inherited.budget.autoHops, 1);
    assert.deepEqual(inherited.brief.scope, ['src.js']);
    assert.ok(inherited.evidence['session-a-draft']);
    rev = inherited.revision;

    // Session B finishes the fix, syncs candidate, records verification & review, and delivers
    fs.writeFileSync(
      path.join(repo.dir, 'src.js'),
      'export const value = 1;\nexport function multiply(a, b) { return a * b; }\n',
      'utf8',
    );
    r = runCli(['state', 'sync-candidate', repo.statePath, '--expected-revision', String(rev)]);
    assert.equal(r.status, 0);
    const synced = r.json();
    assert.notEqual(synced.candidate.digest, midDigest);
    rev = synced.revision;

    r = runCli([
      'state',
      'record-progress',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ requests: 18, steps: 5 }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    r = runCli([
      'state',
      'record-review',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({
        module: 'src',
        status: 'approved',
        head: synced.candidate.head,
        digest: synced.candidate.digest,
        evidence: 'receipts/session-b-review.json',
      }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    const completeRes = runCli([
      'state',
      'complete',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ summary: 'Delivered verified local-candidate in Session B.' }),
    ]);
    assert.equal(completeRes.status, 0);
    const finalState = completeRes.json();
    assert.equal(finalState.phase, 'completed');
    assert.equal(finalState.owner, 'codex:session-b');
    assert.equal(finalState.budget.requests, 18);
    assert.equal(finalState.budget.autoHops, 1);
    assert.equal(finalState.budget.reviewAttempts, 1);
    assert.equal(finalState.reviewed.src.digest, synced.candidate.digest);
  } finally {
    repo.cleanup();
  }
});
