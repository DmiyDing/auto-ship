import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CLI_PATH, createTempGitRepo, gitRun, runCli } from '../helpers.mjs';

function spawnImport(bundleFile, cwd, session) {
  return new Promise(resolve => {
    const child = spawn(
      process.execPath,
      [CLI_PATH, 'relay', 'import', bundleFile, '--cwd', cwd, '--session', session],
      { encoding: 'utf8' },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', c => { stdout += c; });
    child.stderr.on('data', c => { stderr += c; });
    child.on('close', code => resolve({ session, code, stdout, stderr }));
  });
}

test('Cross-machine E2E: relay export on Machine A -> digest check, race lock, and delivery on Machine B', async () => {
  const repoA = createTempGitRepo('auto-ship-mac-a-');
  const tmpB = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-mac-b-')));
  const repoBDir = path.join(tmpB, 'checkout-b');
  const bundleFile = path.join(tmpB, 'relay-bundle.json');
  try {
    gitRun(tmpB, ['clone', repoA.dir, repoBDir]);

    // --- Machine A (Codex) ---
    let r = runCli([
      'state',
      'init',
      repoA.statePath,
      '--data',
      JSON.stringify({
        checkout: repoA.dir,
        brief: {
          goal: 'Update src.js constant to 99 and verify locally',
          scope: ['src.js'],
          acceptance: ['src.js exports value = 99'],
          prohibitions: ['No push'],
          deliveryGate: 'local-candidate',
          stopPoints: ['Stop after local-candidate verification'],
          status: 'auto-clear',
          confirmationEvidence: null,
        },
        owner: 'codex:mac-a',
        currentCard: 'update-99',
        nextAction: 'Hand off to Machine B for review and completion',
        budgets: { maxRequests: 25, maxSteps: 10, maxAutoHops: 2, maxReviewAttempts: 3 },
      }),
    ]);
    assert.equal(r.status, 0);
    let rev = r.json().revision;

    // Make dirty code edit on Machine A
    const editedSource = 'export const value = 99;\n';
    fs.writeFileSync(path.join(repoA.dir, 'src.js'), editedSource, 'utf8');
    r = runCli(['state', 'sync-candidate', repoA.statePath, '--expected-revision', String(rev)]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    // Record progress & 1 blocked review attempt on Machine A
    r = runCli([
      'state',
      'record-progress',
      repoA.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ requests: 11, steps: 3 }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    const candA = r.json().candidate;
    r = runCli([
      'state',
      'record-review',
      repoA.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({
        module: 'src',
        status: 'blocked',
        head: candA.head,
        digest: candA.digest,
        evidence: 'receipts/mac-a-review-1.json',
      }),
    ]);
    assert.equal(r.status, 0);
    rev = r.json().revision;

    r = runCli([
      'state',
      'set-writer',
      repoA.statePath,
      '--expected-revision',
      String(rev),
      '--data',
      JSON.stringify({ writerState: 'stopped' }),
    ]);
    assert.equal(r.status, 0);

    // Export <=3KB zero-source bundle
    const expRes = runCli([
      'relay',
      'export',
      repoA.statePath,
      '--session',
      'codex:mac-a',
      '--out',
      bundleFile,
    ]);
    assert.equal(expRes.status, 0);
    const exported = expRes.json();
    assert.equal(exported.status, 'exported');
    assert.ok(exported.bytes <= 3_072);

    // --- Machine B (Antigravity) ---
    // Before applying Machine A's dirty patch, import MUST fail on digest mismatch!
    const mismatchRes = runCli([
      'relay',
      'import',
      bundleFile,
      '--cwd',
      repoBDir,
      '--session',
      'antigravity:mac-b',
    ]);
    assert.notEqual(mismatchRes.status, 0);
    assert.match(mismatchRes.stderr, /candidate mismatch/i);

    // Apply matching code change on Machine B
    fs.writeFileSync(path.join(repoBDir, 'src.js'), editedSource, 'utf8');

    // Race two concurrent relay imports on Machine B -> single winner only!
    const race = await Promise.all([
      spawnImport(bundleFile, repoBDir, 'antigravity:mac-b1'),
      spawnImport(bundleFile, repoBDir, 'antigravity:mac-b2'),
    ]);
    const winners = race.filter(x => x.code === 0);
    const losers = race.filter(x => x.code !== 0);
    assert.equal(winners.length, 1, `Expected 1 winner, got ${JSON.stringify(race)}`);
    assert.equal(losers.length, 1);
    assert.match(losers[0].stderr, /already claimed/i);

    const imported = JSON.parse(winners[0].stdout);
    assert.equal(imported.status, 'imported');
    assert.equal(imported.inheritedBudget.requests, 11);
    assert.equal(imported.inheritedBudget.steps, 3);
    assert.equal(imported.inheritedBudget.autoHops, 1);
    assert.equal(imported.inheritedBudget.reviewAttempts, 1);

    // Winner approves review bound to Machine B's verified candidate and completes locally
    let stateB = runCli(['state', 'show', imported.statePath]).json();
    assert.equal(stateB.checkout, repoBDir);
    assert.equal(stateB.owner, winners[0].session);

    r = runCli([
      'state',
      'record-review',
      imported.statePath,
      '--expected-revision',
      String(stateB.revision),
      '--data',
      JSON.stringify({
        module: 'src',
        status: 'approved',
        head: stateB.candidate.head,
        digest: stateB.candidate.digest,
        evidence: 'receipts/mac-b-review-2.json',
      }),
    ]);
    assert.equal(r.status, 0);
    assert.equal(r.json().budget.reviewAttempts, 2);

    r = runCli([
      'state',
      'complete',
      imported.statePath,
      '--expected-revision',
      String(r.json().revision),
      '--data',
      JSON.stringify({ summary: 'Delivered on Machine B after zero-source relay.' }),
    ]);
    assert.equal(r.status, 0);
    assert.equal(r.json().phase, 'completed');
    assert.equal(r.json().budget.requests, 11);
    assert.equal(r.json().budget.reviewAttempts, 2);
  } finally {
    repoA.cleanup();
    fs.rmSync(tmpB, { recursive: true, force: true });
  }
});
