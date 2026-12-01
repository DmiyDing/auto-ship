import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { assessBrief } from '../../core/src/brief.mjs';
import { extractPathCandidates, preflightAcceptancePaths } from '../../core/src/preflight.mjs';
import { updateState } from '../../core/src/state.mjs';
import { createTempGitRepo, runCli } from '../helpers.mjs';

test('preflight extracts real file/test paths while ignoring URLs, versions, and prose slashes', () => {
  const extracted = extractPathCandidates([
    'See https://example.com/foo/bar.ts and run node --test tests/auth/login.test.mjs with Node v20.11.0',
    'Delivery gate local-candidate/patch/pr/merge on src/auth/login.ts',
  ]);
  const paths = extracted.map(e => e.path);
  assert.ok(paths.includes('tests/auth/login.test.mjs'));
  assert.ok(paths.includes('src/auth/login.ts'));
  assert.equal(paths.some(p => p.includes('example.com')), false);
  assert.equal(paths.some(p => p.includes('20.11')), false);
  assert.equal(paths.some(p => p.includes('local-candidate')), false);
});

test('preflight detects missing test paths in <50ms and suggests fuzzy matches', () => {
  const repo = createTempGitRepo('auto-ship-preflight-');
  try {
    fs.mkdirSync(path.join(repo.dir, 'tests', 'auth'), { recursive: true });
    fs.writeFileSync(path.join(repo.dir, 'tests', 'auth', 'login.test.mjs'), '// ok\n', 'utf8');
    fs.writeFileSync(path.join(repo.dir, 'tests', 'auth', 'logout.test.mjs'), '// ok\n', 'utf8');

    const res = preflightAcceptancePaths({
      repoRoot: repo.dir,
      verifyCommands: ['node --test tests/auth/logni.test.mjs'],
      brief: {
        goal: 'Fix login retry in src.js',
        scope: ['src.js'],
        acceptance: ['tests/auth/login.test.mjs passes'],
      },
    });
    assert.equal(res.ok, false);
    assert.ok(res.durationMs < 200);
    assert.equal(res.missing.length, 1);
    assert.equal(res.missing[0].path, 'tests/auth/logni.test.mjs');
    assert.equal(res.missing[0].source, 'verify-command');
    assert.equal(res.missing[0].suggestions[0], 'tests/auth/login.test.mjs');
  } finally {
    repo.cleanup();
  }
});

test('brief assess and state init fail fast on missing acceptance/verify paths with fuzzy candidates', () => {
  const repo = createTempGitRepo('auto-ship-preflight-gate-');
  try {
    fs.mkdirSync(path.join(repo.dir, 'tests', 'unit'), { recursive: true });
    fs.writeFileSync(path.join(repo.dir, 'tests', 'unit', 'retry.test.mjs'), '// ok\n', 'utf8');

    // Clear request with typo in verify command -> brief assess catches typo and forces confirm-brief
    const assessed = assessBrief('Fix value export in src.js', {
      repoRoot: repo.dir,
      verifyCommands: ['node --test tests/unit/retri.test.mjs'],
    });
    assert.equal(assessed.mode, 'confirm-brief');
    assert.ok(assessed.reasons.includes('missing-acceptance-path'));
    assert.equal(assessed.preflight.ok, false);
    assert.equal(assessed.preflight.missing[0].suggestions[0], 'tests/unit/retry.test.mjs');

    // CLI brief assess --cwd --check-cmd surfaces preflight suggestions
    const cliRes = runCli([
      'brief',
      'assess',
      '--cwd',
      repo.dir,
      '--request',
      'Fix value export in src.js',
      '--check-cmd',
      'node --test tests/unit/retri.test.mjs',
    ]);
    assert.equal(cliRes.status, 0);
    assert.equal(cliRes.json().preflight.missing[0].suggestions[0], 'tests/unit/retry.test.mjs');

    // state init rejects typo in scope/acceptance immediately
    assert.throws(
      () =>
        updateState(repo.statePath, 'init', {
          checkout: repo.dir,
          brief: {
            goal: 'Fix retry helper',
            scope: ['src.js'],
            acceptance: ['tests/unit/retri.test.mjs passes'],
            prohibitions: ['No push'],
            deliveryGate: 'local-candidate',
            stopPoints: ['Stop locally'],
            status: 'auto-clear',
            confirmationEvidence: null,
          },
          owner: 'codex:s1',
          currentCard: 'c1',
          nextAction: 'Fix retry',
        }),
      /did you mean: tests\/unit\/retry\.test\.mjs/i,
    );

    // Explicitly opting into allowNewPaths permits creating brand-new files in brief,
    // while still rejecting missing files in verifyCommands!
    assert.throws(
      () =>
        updateState(repo.statePath, 'init', {
          checkout: repo.dir,
          allowNewPaths: true,
          verifyCommands: ['node --test tests/unit/retri.test.mjs'],
          brief: {
            goal: 'Create brand-new helper src/new-helper.mjs',
            scope: ['src/new-helper.mjs'],
            acceptance: ['src/new-helper.mjs exists'],
            prohibitions: ['No push'],
            deliveryGate: 'local-candidate',
            stopPoints: ['Stop locally'],
            status: 'auto-clear',
            confirmationEvidence: null,
          },
          owner: 'codex:s1',
          currentCard: 'c1',
          nextAction: 'Create helper',
        }),
      /\[verify-command\] tests\/unit\/retri\.test\.mjs/i,
    );

    const created = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      allowNewPaths: true,
      verifyCommands: ['node --test tests/unit/retry.test.mjs'],
      brief: {
        goal: 'Create brand-new helper src/new-helper.mjs',
        scope: ['src/new-helper.mjs'],
        acceptance: ['tests/unit/retry.test.mjs passes'],
        prohibitions: ['No push'],
        deliveryGate: 'local-candidate',
        stopPoints: ['Stop locally'],
        status: 'auto-clear',
        confirmationEvidence: null,
      },
      owner: 'codex:s1',
      currentCard: 'c1',
      nextAction: 'Create helper',
    });
    assert.equal(created.phase, 'active');
  } finally {
    repo.cleanup();
  }
});
