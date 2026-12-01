import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCheckpoint } from '../../core/src/checkpoint.mjs';
import { runDoctor } from '../../core/src/doctor.mjs';
import { handoff } from '../../core/src/handoff.mjs';
import { batchState, readTaskState, updateState } from '../../core/src/state.mjs';
import { createTempGitRepo, gitRun, runCli } from '../helpers.mjs';

function makeTaskRepo(policy = null) {
  const created = createTempGitRepo('auto-ship-cp-');
  if (policy) {
    fs.writeFileSync(path.join(created.dir, '.auto-ship.json'), JSON.stringify(policy, null, 2) + '\n', 'utf8');
  }
  return created;
}

function initConfirmedTask(repoDir, taskId = 'task-1', extra = {}) {
  const stateDir = fs.existsSync(path.join(repoDir, '.auto-ship.json'))
    ? JSON.parse(fs.readFileSync(path.join(repoDir, '.auto-ship.json'), 'utf8')).stateDir ?? '.auto-ship/tasks'
    : '.auto-ship/tasks';
  const statePath = path.join(repoDir, ...stateDir.split('/'), taskId, 'state.json');
  const st = updateState(statePath, 'init', {
    checkout: repoDir,
    owner: 'codex:sess-1',
    currentCard: 'Lean checkpoint test',
    nextAction: 'Implement and verify',
    requireReview: true,
    brief: {
      goal: 'Deliver lean checkpoint protocol',
      scope: ['src.js'],
      acceptance: ['Tests pass'],
      prohibitions: ['No production deploy'],
      deliveryGate: 'local-candidate',
      stopPoints: ['Pause on blocker'],
      status: 'confirmed',
      confirmationEvidence: 'User approved brief',
    },
    ...extra,
  });
  return { statePath, state: st };
}

test('state init inherits repo policy budgets instead of silently falling back to 60', () => {
  const repo = makeTaskRepo({
    schemaVersion: 1,
    budgets: { maxRequests: 220, maxSteps: 40, maxAutoHops: 6, maxReviewAttempts: 8, maxMicroFixAttempts: 4 },
  });
  try {
    const { state } = initConfirmedTask(repo.dir, 'policy-budget');
    assert.equal(state.budget.maxRequests, 220);
    assert.equal(state.budget.maxSteps, 40);
    assert.equal(state.budget.maxAutoHops, 6);
    assert.equal(state.budget.maxReviewAttempts, 8);
    assert.equal(state.budget.maxMicroFixAttempts, 4);

    // Explicit per-task override still takes precedence over policy
    const { state: overridden } = initConfirmedTask(repo.dir, 'override-budget', {
      budgets: { maxRequests: 150 },
    });
    assert.equal(overridden.budget.maxRequests, 150);
    assert.equal(overridden.budget.maxSteps, 40);
  } finally {
    repo.cleanup();
  }
});

test('sync-candidate on a budget-paused task preserves paused pendingDecision and invalidates stale review', () => {
  const repo = makeTaskRepo({ schemaVersion: 1, budgets: { maxRequests: 10 } });
  try {
    const { statePath, state } = initConfirmedTask(repo.dir, 'paused-sync');
    const rev1 = updateState(
      statePath,
      'record-review',
      { module: 'core', status: 'approved', head: state.candidate.head, digest: state.candidate.digest, evidence: 'ok' },
      state.revision,
    );
    const paused = updateState(statePath, 'record-progress', { requests: 10, steps: 2 }, rev1.revision);
    assert.equal(paused.phase, 'paused');
    assert.equal(paused.pendingDecision.reason, 'round-budget-limit');

    // Edit a tracked file after pause, then sync-candidate
    fs.writeFileSync(path.join(repo.dir, 'src.js'), 'export const value = 2;\n', 'utf8');
    const synced = updateState(statePath, 'sync-candidate', {}, paused.revision);
    assert.equal(synced.phase, 'paused');
    assert.equal(synced.pendingDecision.reason, 'round-budget-limit');
    assert.equal(synced.pendingDecision.digest, synced.candidate.digest);
    assert.notEqual(synced.candidate.digest, paused.candidate.digest);
    assert.equal(synced.reviewed.core.status, 'stale');
  } finally {
    repo.cleanup();
  }
});

test('batchState applies multiple transitions atomically and rolls back completely on failure', () => {
  const repo = makeTaskRepo();
  try {
    const { statePath, state } = initConfirmedTask(repo.dir, 'atomic-batch');

    const ok = batchState(
      statePath,
      [
        { command: 'set-writer', data: { writerState: 'writing' } },
        { command: 'record-evidence', data: { id: 'tests', value: '37/37 pass' } },
        { command: 'record-progress', data: { requests: 5, steps: 2 } },
        { command: 'set-writer', data: { writerState: 'stopped' } },
      ],
      state.revision,
    );
    assert.equal(ok.startingRevision, 0);
    assert.equal(ok.revision, 4);
    assert.equal(ok.appliedCount, 4);
    assert.equal(ok.state.writerState, 'stopped');
    assert.equal(ok.state.evidence.tests, '37/37 pass');
    assert.equal(ok.state.budget.requests, 5);

    // Failing op mid-batch must leave persisted state.json completely untouched
    assert.throws(
      () =>
        batchState(
          statePath,
          [
            { command: 'record-evidence', data: { id: 'partial', value: 'should-not-persist' } },
            { command: 'record-progress', data: { requests: 1, steps: 1 } },
          ],
          ok.revision,
        ),
      /monotonic/,
    );
    const persisted = readTaskState(statePath);
    assert.equal(persisted.revision, 4);
    assert.equal(persisted.evidence.partial, undefined);
  } finally {
    repo.cleanup();
  }
});

test('checkpoint collapses sync, evidence, progress, pack, and handoff into 1 call with compact receipt', () => {
  const repo = makeTaskRepo();
  try {
    const { statePath, state } = initConfirmedTask(repo.dir, 'one-shot-cp');
    fs.writeFileSync(path.join(repo.dir, 'src.js'), 'export const value = 3;\n', 'utf8');

    const receipt = runCheckpoint(
      statePath,
      {
        syncCandidate: true,
        writerState: 'stopped',
        evidence: [{ id: 'unit', value: 'pass 40/40' }],
        progress: { requests: 12, steps: 3 },
        pack: '# Checkpoint\n- Next: independent review\n',
        prepareHandoff: { session: 'codex:sess-1' },
      },
      state.revision,
    );

    assert.equal(receipt.startingRevision, 0);
    assert.equal(receipt.phase, 'active');
    assert.equal(receipt.writerState, 'stopped');
    assert.equal(receipt.budget.requests, '12/60');
    assert.equal(receipt.budget.autoHops, '1/2');
    assert.equal(receipt.pack.bytes > 0, true);
    assert.equal(receipt.handoff.status, 'prepared');
    assert.equal(receipt.handoff.mayDispatch, true);
    assert.ok(Buffer.byteLength(JSON.stringify(receipt), 'utf8') < 2_000);
  } finally {
    repo.cleanup();
  }
});

test('checkpoint supports review + complete and recoverable env pause via CLI', () => {
  const repo = makeTaskRepo();
  try {
    const { statePath, state } = initConfirmedTask(repo.dir, 'cli-cp');

    // 1. Recoverable pause via CLI checkpoint (stays paused, never terminal stopped)
    const pausedRes = runCli([
      'checkpoint',
      statePath,
      '--expected-revision',
      String(state.revision),
      '--data',
      JSON.stringify({
        pause: { reason: 'quota-low-short-window', choices: ['Resume after quota reset', 'Keep paused'] },
        progress: { requests: 8, steps: 2 },
        pack: '# Paused at 3% short window\n',
      }),
    ]);
    assert.equal(pausedRes.status, 0, pausedRes.stderr);
    const pausedOut = pausedRes.json();
    assert.equal(pausedOut.phase, 'paused');
    assert.equal(pausedOut.writerState, 'stopped');
    assert.equal(pausedOut.pendingDecision.reason, 'quota-low-short-window');

    // 2. Resume with --compact flag
    const resumedRes = runCli([
      'state',
      'resume-paused',
      statePath,
      '--expected-revision',
      String(pausedOut.revision),
      '--compact',
    ]);
    assert.equal(resumedRes.status, 0, resumedRes.stderr);
    const resumedOut = resumedRes.json();
    assert.equal(resumedOut.phase, 'active');
    assert.equal(resumedOut.budget.requests, '8/60');

    // 3. Approve review (auto-bound to synced candidate) and complete in 1 checkpoint CLI call
    const doneRes = runCli([
      'checkpoint',
      statePath,
      '--expected-revision',
      String(resumedOut.revision),
      '--data',
      JSON.stringify({
        review: { module: 'core', status: 'approved', evidence: 'independent read-only ok' },
        complete: { summary: 'Delivered cleanly in one checkpoint call' },
      }),
    ]);
    assert.equal(doneRes.status, 0, doneRes.stderr);
    const doneOut = doneRes.json();
    assert.equal(doneOut.phase, 'completed');
    assert.equal(doneOut.reviewed.core, 'approved');
  } finally {
    repo.cleanup();
  }
});

test('doctor detects linked git worktree external git-common-dir and emits --add-dir guidance', () => {
  const mainRepo = makeTaskRepo();
  const wtParent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-wt-parent-')));
  const worktreeDir = path.join(wtParent, 'linked-wt');
  try {
    gitRun(mainRepo.dir, ['worktree', 'add', '-b', 'wt-branch', worktreeDir]);

    const mainDoc = runDoctor({
      deep: true, cwd: mainRepo.dir, skipShellTiming: true, skillDirs: [], wrapperPaths: [] });
    const mainWtCheck = mainDoc.checks.find(c => c.id === 'worktree-git-dir');
    assert.equal(mainWtCheck.status, 'pass');

    const wtDoc = runDoctor({
      deep: true, cwd: worktreeDir, skipShellTiming: true, skillDirs: [], wrapperPaths: [] });
    const wtCheck = wtDoc.checks.find(c => c.id === 'worktree-git-dir');
    assert.equal(wtCheck.status, 'warn');
    assert.equal(wtCheck.details.isLinkedWorktree, true);
    assert.match(wtCheck.fix, /--add-dir/);
  } finally {
    fs.rmSync(wtParent, { recursive: true, force: true });
    mainRepo.cleanup();
  }
});

test('checkpoint pre-validates pack size and incompatible combinations before committing any state', () => {
  const repo = makeTaskRepo();
  try {
    const { statePath, state } = initConfirmedTask(repo.dir, 'prevalidate-cp');

    // Oversized pack (3001 bytes) must fail BEFORE mutating state.json
    const oversizedPack = 'x'.repeat(3_001);
    assert.throws(
      () =>
        runCheckpoint(
          statePath,
          {
            writerState: 'stopped',
            progress: { requests: 2, steps: 1 },
            pack: oversizedPack,
          },
          state.revision,
        ),
      /exceeds 3000 UTF-8 bytes/,
    );
    const afterOversized = readTaskState(statePath);
    assert.equal(afterOversized.revision, 0);
    assert.equal(afterOversized.budget.requests, 0);
    assert.equal(afterOversized.writerState, 'idle');

    // complete + prepareHandoff must fail BEFORE entering terminal phase
    assert.throws(
      () =>
        runCheckpoint(
          statePath,
          {
            review: { module: 'core', status: 'approved', evidence: 'ok' },
            complete: { summary: 'done' },
            pack: '# pack\n',
            prepareHandoff: { session: 'codex:sess-1' },
          },
          state.revision,
        ),
      /Cannot combine checkpoint\.complete with checkpoint\.prepareHandoff/,
    );
    const afterCombo = readTaskState(statePath);
    assert.equal(afterCombo.revision, 0);
    assert.equal(afterCombo.phase, 'active');
  } finally {
    repo.cleanup();
  }
});

test('checkpoint enforces entry CAS revision even when syncCandidate is false (pack-only and handoff-only)', () => {
  const repo = makeTaskRepo();
  try {
    const { statePath, state } = initConfirmedTask(repo.dir, 'cas-no-ops');
    const packPath = path.join(path.dirname(statePath), 'resume-pack.md');

    // Pack-only with stale revision=999 must fail and not write resume-pack.md
    assert.throws(
      () =>
        runCheckpoint(
          statePath,
          { syncCandidate: false, pack: '# Stale writer pack\n' },
          999,
        ),
      /Revision conflict/,
    );
    assert.equal(fs.existsSync(packPath), false);

    // Valid pack-only succeeds at revision=0
    const okPack = runCheckpoint(
      statePath,
      { syncCandidate: false, pack: '# Valid pack\n' },
      state.revision,
    );
    assert.equal(okPack.revision, 0);
    assert.equal(fs.existsSync(packPath), true);

    // Handoff-only with stale revision=999 must fail and not reserve hop or create offer
    assert.throws(
      () =>
        runCheckpoint(
          statePath,
          { syncCandidate: false, prepareHandoff: { session: 'codex:sess-1' } },
          999,
        ),
      /Revision conflict/,
    );
    const persisted = readTaskState(statePath);
    assert.equal(persisted.budget.autoHops, 0);
    assert.equal(persisted.budget.reservations.length, 0);

    // Locked CAS inside handoff('prepare') rejects concurrent revision bump (0 -> 1)
    const bumped = updateState(statePath, 'set-writer', { writerState: 'stopped' }, state.revision);
    assert.equal(bumped.revision, 1);
    assert.throws(
      () => handoff('prepare', statePath, { session: 'codex:sess-1', expectedRevision: 0 }),
      /Revision conflict/,
    );
    const afterConcurrent = readTaskState(statePath);
    assert.equal(afterConcurrent.revision, 1);
    assert.equal(afterConcurrent.budget.autoHops, 0);
    assert.equal(
      fs.readdirSync(path.dirname(statePath)).some(name => name.endsWith('.offer.json')),
      false,
    );
  } finally {
    repo.cleanup();
  }
});

test('doctor worktree-git-dir avoids --path-format=absolute and warns on malformed git output', () => {
  const mainRepo = makeTaskRepo();
  const seenArgs = [];
  try {
    const okDoc = runDoctor({
      deep: true,
      cwd: mainRepo.dir,
      skipShellTiming: true,
      skillDirs: [],
      wrapperPaths: [],
      gitRunner(cwd, args) {
        seenArgs.push(args);
        if (args.includes('--show-toplevel')) return { ok: true, text: `${mainRepo.dir}\n`, stderr: '' };
        return { ok: true, text: '.git\n', stderr: '' };
      },
    });
    assert.equal(
      seenArgs.some(args => args.includes('--path-format=absolute')),
      false,
      'must not pass --path-format=absolute which older Git echoes with exit 0',
    );
    assert.equal(okDoc.checks.find(c => c.id === 'worktree-git-dir').status, 'pass');

    // Multiline / unexpected output must warn rather than misclassify as pass
    const badDoc = runDoctor({
      deep: true,
      cwd: mainRepo.dir,
      skipShellTiming: true,
      skillDirs: [],
      wrapperPaths: [],
      gitRunner(_cwd, args) {
        if (args.includes('--show-toplevel')) return { ok: true, text: `${mainRepo.dir}\n`, stderr: '' };
        return { ok: true, text: '--unknown-flag\n/outside/shared/.git\n', stderr: '' };
      },
    });
    assert.equal(badDoc.checks.find(c => c.id === 'worktree-git-dir').status, 'warn');
  } finally {
    mainRepo.cleanup();
  }
});

test('v0.2.0-alpha.3: 1-call startup, --rev/--compact aliases, confirmBrief/resumePaused, subReviewUsage, envHint & symlink audit', () => {
  const repo = makeTaskRepo();
  try {
    // Policy with toolchain config validates cleanly
    fs.writeFileSync(
      path.join(repo.dir, '.auto-ship.json'),
      JSON.stringify(
        {
          schemaVersion: 1,
          toolchain: {
            nodeBinDir: '/opt/node24/bin',
            requiredArch: 'arm64',
            envPrefix: 'PATH="/opt/node24/bin:$PATH"',
            isolateZsh: true,
          },
        },
        null,
        2,
      ),
    );

    // 1. One-shot `startup` CLI command combines doctor + workspace + policy + brief in 1 call
    const startupRes = runCli([
      'startup',
      '--cwd',
      repo.dir,
      '--request',
      'Fix typo in src.js and verify locally',
      '--skip-shell-timing',
    ]);
    assert.equal(startupRes.status, 0, startupRes.stderr);
    const startupOut = startupRes.json();
    assert.equal(startupOut.schemaVersion, 1);
    assert.equal(startupOut.doctor.ok, true);
    assert.ok(startupOut.doctor.envHint.nodeBinDir);
    if (process.platform !== 'win32') {
      assert.match(startupOut.doctor.envHint.childCommandPrefix, /^PATH="/);
    }
    assert.equal(startupOut.workspace.git.kind, 'repository');
    assert.ok(startupOut.workspace.workspaceRoot);
    assert.equal(startupOut.policy.policy.toolchain.requiredArch, 'arm64');
    assert.equal(startupOut.brief.mode, 'direct');

    // 2. `workspace candidate --compact` succeeds without unknown-option error
    const candRes = runCli(['workspace', 'candidate', '--cwd', repo.dir, '--compact']);
    assert.equal(candRes.status, 0, candRes.stderr);
    assert.match(candRes.json().digest, /^[a-f0-9]{64}$/);

    // 2b. Unknown CLI flag prints actionable Usage hint
    const badRes = runCli(['doctor', '--bogus-flag']);
    assert.notEqual(badRes.status, 0);
    assert.match(badRes.stderr, /Usage: auto-ship/);

    // 3. `doctor` warns on symlinked node_modules and builds ZDOTDIR childCommandPrefix on slow zsh
    const realTarget = path.join(repo.dir, 'real-nm');
    fs.mkdirSync(realTarget, { recursive: true });
    fs.symlinkSync(realTarget, path.join(repo.dir, 'node_modules'));
    const docWithSymlink = runDoctor({
      deep: true,
      cwd: repo.dir,
      platform: 'darwin',
      arch: 'arm64',
      nodeVersion: '24.22.3',
      nodeExecPath: '/opt/node24/bin/node',
      env: { SHELL: '/bin/zsh' },
      measureShellStartupMs: () => ({ elapsedMs: 1850, timedOut: false, error: null }),
      detectAppleSilicon: () => ({ procTranslated: false, arm64Capable: true }),
      skillDirs: [],
      wrapperPaths: [],
    });
    assert.equal(docWithSymlink.checks.find(c => c.id === 'node-modules-symlink').status, 'warn');
    assert.equal(docWithSymlink.envHint.isolateZsh, true);
    assert.equal(
      docWithSymlink.envHint.childCommandPrefix,
      'PATH="/opt/node24/bin:$PATH" ZDOTDIR=$(mktemp -d)',
    );
    fs.unlinkSync(path.join(repo.dir, 'node_modules'));

    // 4. `checkpoint` with --rev alias, --compact no-op, confirmBrief, pause, resumePaused, and reviewerRequests/Tokens
    const statePath = path.join(repo.dir, '.auto-ship', 'tasks', 'alpha3', 'state.json');
    const draftState = updateState(statePath, 'init', {
      checkout: repo.dir,
      owner: 'codex:sess-a3',
      currentCard: 'alpha3',
      nextAction: 'confirm',
      brief: {
        status: 'draft',
        goal: 'Test alpha3 features',
        scope: ['src.js'],
        acceptance: ['src.js'],
        prohibitions: [],
        deliveryGate: 'local-candidate',
        stopPoints: [],
      },
    });
    assert.equal(draftState.phase, 'brief-pending');

    const confirmedRes = runCli([
      'checkpoint',
      statePath,
      '--rev',
      String(draftState.revision),
      '--compact',
      '--data',
      JSON.stringify({
        confirmBrief: { approvedBy: 'user', evidence: 'User confirmed' },
        pause: { reason: 'Temporary quota pause' },
      }),
    ]);
    assert.equal(confirmedRes.status, 0, confirmedRes.stderr);
    const confirmed = confirmedRes.json();
    assert.equal(confirmed.phase, 'paused');

    const resumedRes = runCli([
      'checkpoint',
      statePath,
      '--rev',
      String(confirmed.revision),
      '--data',
      JSON.stringify({
        resumePaused: true,
        review: {
          module: 'core',
          status: 'approved',
          evidence: '0 P1 / 0 P2',
          reviewerRequests: 8,
          reviewerTokens: 450000,
        },
        complete: { summary: 'All done' },
      }),
    ]);
    assert.equal(resumedRes.status, 0, resumedRes.stderr);
    const resumedAndReviewed = resumedRes.json();
    assert.equal(resumedAndReviewed.phase, 'completed');
    assert.deepEqual(resumedAndReviewed.subReviewUsage, { requests: 8, tokens: 450000 });
  } finally {
    repo.cleanup();
  }
});
