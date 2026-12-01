import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CLI_PATH, createTempGitRepo, runCli } from '../helpers.mjs';

function spawnClaim(statePath, offerId, sessionId) {
  return new Promise(resolve => {
    const child = spawn(
      process.execPath,
      [CLI_PATH, 'handoff', 'claim', statePath, '--id', offerId, '--session', sessionId],
      { encoding: 'utf8' },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', code => resolve({ session: sessionId, code, stdout, stderr }));
  });
}

test('Cross-host relay (Codex -> Antigravity): verifies live dirty candidate, inherits budget/reviews, and completes', () => {
  const repo = createTempGitRepo('auto-ship-codex-to-agy-');
  try {
    fs.writeFileSync(
      path.join(repo.dir, '.auto-ship.json'),
      JSON.stringify(
        {
          schemaVersion: 1,
          stateDir: '.auto-ship/tasks',
          delivery: { defaultGate: 'local-candidate', allowedExternalActions: ['patch'] },
          review: { requireForTier1: true },
          budgets: { maxRequests: 25, maxSteps: 10, maxAutoHops: 2, maxReviewAttempts: 3 },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    // --- 1. Codex session starts, compiles direct brief, makes dirty edits, records blocked review ---
    const assessed = runCli([
      'brief',
      'assess',
      '--cwd',
      repo.dir,
      '--request',
      'Add divide helper in src.js with zero-division guard',
    ]);
    assert.equal(assessed.status, 0);
    assert.equal(assessed.json().mode, 'direct');

    let r = runCli([
      'state',
      'init',
      repo.statePath,
      '--data',
      JSON.stringify({
        checkout: repo.dir,
        stateDir: '.auto-ship/tasks',
        brief: assessed.json().brief,
        owner: 'codex:thread-101',
        currentCard: 'add-divide-helper',
        nextAction: 'Implement divide helper and guard zero divisor',
        budgets: { maxRequests: 25, maxSteps: 10, maxAutoHops: 2, maxReviewAttempts: 3 },
      }),
    ]);
    assert.equal(r.status, 0);
    let rev = r.json().revision;

    // Codex writes partial code (dirty working tree, HEAD unchanged)
    fs.writeFileSync(
      path.join(repo.dir, 'src.js'),
      'export const value = 1;\nexport function divide(a, b) { return a / b; }\n',
      'utf8',
    );
    r = runCli(['state', 'sync-candidate', repo.statePath, '--expected-revision', String(rev)]);
    assert.equal(r.status, 0);
    const codexCandidate = r.json().candidate;
    assert.equal(codexCandidate.head, repo.head);
    assert.equal(codexCandidate.dirty, true);
    rev = r.json().revision;

    // Codex records progress + first review attempt (blocked due to missing zero guard)
    r = runCli([
      'state',
      'record-progress',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ requests: 12, steps: 3 }),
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
        status: 'blocked',
        head: codexCandidate.head,
        digest: codexCandidate.digest,
        evidence: 'receipts/codex-review-1-blocked.json',
      }),
    ]);
    assert.equal(r.status, 0);
    assert.equal(r.json().budget.reviewAttempts, 1);
    rev = r.json().revision;

    // Codex stops writing, writes resume-pack.md, prepares handoff offer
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
      input: [
        '# Resume Pack (Codex -> Antigravity)',
        `- Head: ${codexCandidate.head}`,
        `- Digest: ${codexCandidate.digest}`,
        '- Blocker: add zero-division guard in src.js, re-verify, re-review, complete.',
      ].join('\n'),
    });
    assert.equal(packRes.status, 0);

    const prepRes = runCli(['handoff', 'prepare', repo.statePath, '--session', 'codex:thread-101']);
    assert.equal(prepRes.status, 0);
    const offer = prepRes.json();
    assert.equal(offer.status, 'prepared');
    assert.equal(offer.mayDispatch, true);
    assert.equal(offer.head, repo.head);
    assert.equal(offer.dirty, true);
    assert.equal(offer.digest, codexCandidate.digest);

    // --- 2. Antigravity session takes over, verifies real candidate & inherits constraints ---
    const liveCand = runCli(['workspace', 'candidate', '--cwd', repo.dir]);
    assert.equal(liveCand.status, 0);
    assert.equal(liveCand.json().head, offer.head);
    assert.equal(liveCand.json().dirty, true);
    assert.equal(liveCand.json().digest, offer.digest);

    const claimRes = runCli([
      'handoff',
      'claim',
      repo.statePath,
      '--id',
      offer.id,
      '--session',
      'antigravity:conv-202',
    ]);
    assert.equal(claimRes.status, 0);
    assert.equal(claimRes.json().status, 'claimed');
    assert.equal(claimRes.json().successorSessionId, 'antigravity:conv-202');

    // Confirm zero budget/review reset on host switch
    const inherited = runCli(['state', 'show', repo.statePath]).json();
    assert.equal(inherited.owner, 'antigravity:conv-202');
    assert.equal(inherited.budget.requests, 12);
    assert.equal(inherited.budget.steps, 3);
    assert.equal(inherited.budget.autoHops, 1);
    assert.equal(inherited.budget.reviewAttempts, 1);
    rev = inherited.revision;

    // Antigravity finishes fix, syncs candidate, records progress & approved re-review, completes
    fs.writeFileSync(
      path.join(repo.dir, 'src.js'),
      'export const value = 1;\nexport function divide(a, b) { if (b === 0) throw new RangeError("zero"); return a / b; }\n',
      'utf8',
    );
    r = runCli(['state', 'sync-candidate', repo.statePath, '--expected-revision', String(rev)]);
    assert.equal(r.status, 0);
    const finalCand = r.json().candidate;
    assert.notEqual(finalCand.digest, codexCandidate.digest);
    rev = r.json().revision;

    r = runCli([
      'state',
      'record-progress',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ requests: 16, steps: 5 }),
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
        head: finalCand.head,
        digest: finalCand.digest,
        kind: 'incremental',
        evidence: 'receipts/antigravity-review-2-approved.json',
      }),
    ]);
    assert.equal(r.status, 0);
    assert.equal(r.json().budget.reviewAttempts, 2);
    rev = r.json().revision;

    const doneRes = runCli([
      'state',
      'complete',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ summary: 'Completed Codex -> Antigravity relay delivery.' }),
    ]);
    assert.equal(doneRes.status, 0);
    const finalState = doneRes.json();
    assert.equal(finalState.phase, 'completed');
    assert.equal(finalState.owner, 'antigravity:conv-202');
    assert.equal(finalState.budget.requests, 16);
    assert.equal(finalState.budget.autoHops, 1);
    assert.equal(finalState.budget.reviewAttempts, 2);
  } finally {
    repo.cleanup();
  }
});

test('Reverse cross-host relay (Antigravity -> Codex) with concurrent dual-host claim race lock and hop cap', async () => {
  const repo = createTempGitRepo('auto-ship-agy-to-codex-');
  try {
    let r = runCli([
      'state',
      'init',
      repo.statePath,
      '--data',
      JSON.stringify({
        checkout: repo.dir,
        stateDir: '.auto-ship/tasks',
        brief: {
          goal: 'Update src.js constant and deliver locally',
          scope: ['src.js'],
          acceptance: ['src.js exports value = 7'],
          prohibitions: ['No push'],
          deliveryGate: 'local-candidate',
          stopPoints: ['Stop at local-candidate'],
          status: 'auto-clear',
          confirmationEvidence: null,
        },
        owner: 'antigravity:conv-303',
        currentCard: 'update-value',
        nextAction: 'Hand off from Antigravity to Codex',
        budgets: { maxRequests: 20, maxSteps: 8, maxAutoHops: 2, maxReviewAttempts: 3 },
      }),
    ]);
    assert.equal(r.status, 0);
    let rev = r.json().revision;

    // Antigravity edits file, records progress, quiesces writer, writes pack, prepares hop #1
    fs.writeFileSync(path.join(repo.dir, 'src.js'), 'export const value = 7;\n', 'utf8');
    r = runCli(['state', 'sync-candidate', repo.statePath, '--expected-revision', String(rev)]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    r = runCli([
      'state',
      'record-progress',
      repo.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ requests: 5, steps: 2 }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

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

    assert.equal(
      runCli(['pack', 'write', repo.statePath], { input: '# Hop 1\nAntigravity -> Codex\n' }).status,
      0,
    );

    const offer1 = runCli(['handoff', 'prepare', repo.statePath, '--session', 'antigravity:conv-303']).json();
    assert.equal(offer1.status, 'prepared');
    assert.equal(offer1.mayDispatch, true);

    // Concurrent race between Codex and a competing Antigravity session -> single winner only!
    const race = await Promise.all([
      spawnClaim(repo.statePath, offer1.id, 'codex:thread-404'),
      spawnClaim(repo.statePath, offer1.id, 'antigravity:conv-505'),
    ]);
    const winners = race.filter(x => x.code === 0);
    const losers = race.filter(x => x.code !== 0);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    assert.match(losers[0].stderr, /already claimed/i);

    const winnerSession = winners[0].session;
    const afterHop1 = runCli(['state', 'show', repo.statePath]).json();
    assert.equal(afterHop1.owner, winnerSession);
    assert.equal(afterHop1.budget.autoHops, 1);
    assert.equal(afterHop1.budget.requests, 5);

    // Hop #2 back to the opposite host (verifies Antigravity -> Codex takeover path deterministically)
    const nextHostSession = winnerSession.startsWith('codex:')
      ? 'antigravity:conv-606'
      : 'codex:thread-606';
    rev = afterHop1.revision;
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
    assert.equal(
      runCli(['pack', 'write', repo.statePath], { input: '# Hop 2\nSecond handoff before completion.\n' }).status,
      0,
    );

    const offer2 = runCli(['handoff', 'prepare', repo.statePath, '--session', winnerSession]).json();
    assert.equal(offer2.status, 'prepared');
    assert.equal(offer2.mayDispatch, true);

    const claim2 = runCli(['handoff', 'claim', repo.statePath, '--id', offer2.id, '--session', nextHostSession]);
    assert.equal(claim2.status, 0);
    assert.equal(claim2.json().successorSessionId, nextHostSession);

    const afterHop2 = runCli(['state', 'show', repo.statePath]).json();
    assert.equal(afterHop2.budget.autoHops, 2);
    assert.equal(afterHop2.budget.requests, 5);
    assert.equal(afterHop2.owner, nextHostSession);

    // Attempt a 3rd automatic hop (> maxAutoHops=2) -> blocked & paused cleanly
    assert.equal(
      runCli(['pack', 'write', repo.statePath], { input: '# Hop 3 attempt\nShould hit auto-hop-limit.\n' }).status,
      0,
    );
    const blockedHop = runCli(['handoff', 'prepare', repo.statePath, '--session', nextHostSession]).json();
    assert.equal(blockedHop.status, 'blocked');
    assert.equal(blockedHop.mayDispatch, false);
    assert.equal(blockedHop.reason, 'auto-hop-limit');

    // Budget not exhausted (requests=5 < 20, steps=2 < 8) -> resume-paused restores active while keeping autoHops=2
    let state = runCli(['state', 'show', repo.statePath]).json();
    assert.equal(state.phase, 'paused');
    r = runCli(['state', 'resume-paused', repo.statePath, '--expected-revision', String(state.revision)]);
    assert.equal(r.status, 0);
    state = r.json();
    assert.equal(state.phase, 'active');
    assert.equal(state.budget.autoHops, 2);

    // Current owner approves review and delivers locally
    r = runCli([
      'state',
      'record-review',
      repo.statePath,
      '--expected-revision',
      String(state.revision),
      '--data',
      JSON.stringify({
        module: 'src',
        status: 'approved',
        head: state.candidate.head,
        digest: state.candidate.digest,
        evidence: 'receipts/final-cross-host-review.json',
      }),
    ]);
    assert.equal(r.status, 0);

    r = runCli([
      'state',
      'complete',
      repo.statePath,
      '--expected-revision',
      String(r.json().revision),
      '--data',
      JSON.stringify({ summary: 'Delivered after cross-host relay.' }),
    ]);
    assert.equal(r.status, 0);
    assert.equal(r.json().phase, 'completed');
    assert.equal(r.json().budget.autoHops, 2);
  } finally {
    repo.cleanup();
  }
});
