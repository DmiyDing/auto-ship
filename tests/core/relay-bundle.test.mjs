import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  findLegacyStateFiles,
  MAX_RELAY_BUNDLE_BYTES,
  relayExport,
  relayImport,
} from '../../core/src/relay.mjs';
import { updateState } from '../../core/src/state.mjs';
import { createTempGitRepo, gitRun } from '../helpers.mjs';

function directBrief() {
  return {
    goal: 'Update src.js value export',
    scope: ['src.js'],
    acceptance: ['src.js exports updated value'],
    prohibitions: ['No push'],
    deliveryGate: 'local-candidate',
    stopPoints: ['Stop locally'],
    status: 'auto-clear',
    confirmationEvidence: null,
  };
}

test('Canonical state directory rejects /tmp paths and foreign dot-directory drift', () => {
  const repo = createTempGitRepo('auto-ship-canonical-dir-');
  const tmpOutside = path.join(os.tmpdir(), 'outside-drift', 'state.json');
  const foreignDotDir = path.join(repo.dir, '.legacy-tool', 'relay', 'task-1', 'state.json');
  try {
    assert.throws(
      () =>
        updateState(tmpOutside, 'init', {
          checkout: repo.dir,
          brief: directBrief(),
          owner: 'codex:s1',
          currentCard: 'c1',
          nextAction: 'Work',
        }),
      /Non-canonical state path/i,
    );
    assert.equal(fs.existsSync(path.dirname(tmpOutside)), false);

    assert.throws(
      () =>
        updateState(foreignDotDir, 'init', {
          checkout: repo.dir,
          brief: directBrief(),
          owner: 'codex:s1',
          currentCard: 'c1',
          nextAction: 'Work',
        }),
      /Non-canonical state path/i,
    );

    assert.throws(
      () =>
        updateState(repo.statePath, 'init', {
          checkout: repo.dir,
          stateDir: '.other-dir/tasks',
          brief: directBrief(),
          owner: 'codex:s1',
          currentCard: 'c1',
          nextAction: 'Work',
        }),
      /drifts from repository policy stateDir/i,
    );
  } finally {
    repo.cleanup();
    fs.rmSync(path.dirname(tmpOutside), { recursive: true, force: true });
  }
});

test('relay export enforces <=3KB zero-source bundle without source checkout paths and detects tampering', () => {
  const repo = createTempGitRepo('auto-ship-relay-export-');
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: directBrief(),
      owner: 'codex:mac-a',
      currentCard: 'c1',
      nextAction: 'Finish verification on Machine B',
    });
    state = updateState(repo.statePath, 'record-progress', { requests: 8, steps: 2 }, state.revision);
    state = updateState(repo.statePath, 'set-writer', { writerState: 'stopped' }, state.revision);

    const exported = relayExport(repo.statePath, { session: 'codex:mac-a' });
    assert.equal(exported.status, 'exported');
    assert.ok(exported.bytes <= MAX_RELAY_BUNDLE_BYTES);
    const serialized = JSON.stringify(exported.bundle);
    // Must never embed Machine A's local checkout absolute path
    assert.equal(serialized.includes(repo.dir), false);
    assert.equal(Object.hasOwn(exported.bundle, 'checkout'), false);

    // Tampered bundle fails bundleDigest integrity check
    const tampered = structuredClone(exported.bundle);
    tampered.budget.requests = 0;
    assert.throws(
      () => relayImport(tampered, { cwd: repo.dir, session: 'antigravity:mac-b' }),
      /integrity check failed/i,
    );
  } finally {
    repo.cleanup();
  }
});

test('relay import detects residual legacy state.json in foreign dot-directories and prompts instead of mixing', () => {
  const repoA = createTempGitRepo('auto-ship-legacy-a-');
  const cloneParent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-legacy-b-')));
  const repoBDir = path.join(cloneParent, 'machine-b');
  try {
    gitRun(cloneParent, ['clone', repoA.dir, repoBDir]);

    // Machine A exports clean bundle
    let state = updateState(repoA.statePath, 'init', {
      checkout: repoA.dir,
      brief: directBrief(),
      owner: 'codex:mac-a',
      currentCard: 'c1',
      nextAction: 'Continue on Machine B',
    });
    state = updateState(repoA.statePath, 'set-writer', { writerState: 'stopped' }, state.revision);
    const exported = relayExport(repoA.statePath, { session: 'codex:mac-a' });

    // Seed residual legacy state.json inside a foreign dot-directory on Machine B
    // (gitignored so it does not pollute the code candidate digest)
    fs.appendFileSync(path.join(repoBDir, '.git', 'info', 'exclude'), '.legacy-relay/\n', 'utf8');
    const legacyStatePath = path.join(repoBDir, '.legacy-relay', 'relay', 'old-goal', 'state.json');
    fs.mkdirSync(path.dirname(legacyStatePath), { recursive: true });
    fs.writeFileSync(legacyStatePath, '{"legacy":true}\n', 'utf8');

    const detected = findLegacyStateFiles(repoBDir, '.auto-ship/tasks');
    assert.deepEqual(detected, ['.legacy-relay/relay/old-goal/state.json']);

    // Default import refuses to silently mix legacy state
    assert.throws(
      () => relayImport(exported.bundle, { cwd: repoBDir, session: 'antigravity:mac-b' }),
      err => err.code === 'LEGACY_STATE_DETECTED' && /--ignore-legacy/.test(err.message),
    );

    // Explicit ignoreLegacy proceeds into canonical .auto-ship/tasks/<taskId>/state.json
    const imported = relayImport(exported.bundle, {
      cwd: repoBDir,
      session: 'antigravity:mac-b',
      ignoreLegacy: true,
    });
    assert.equal(imported.status, 'imported');
    assert.equal(imported.statePath, path.join(repoBDir, '.auto-ship', 'tasks', 'task-1', 'state.json'));
    assert.deepEqual(imported.legacyIgnored, ['.legacy-relay/relay/old-goal/state.json']);
  } finally {
    repoA.cleanup();
    fs.rmSync(cloneParent, { recursive: true, force: true });
  }
});
