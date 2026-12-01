import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { installClaudeCodeSkill } from '../../adapters/claude-code/install.mjs';
import { updateState } from '../../core/src/state.mjs';
import { createTempGitRepo, REPO_ROOT } from '../helpers.mjs';
const source = path.join(REPO_ROOT, 'adapters/claude-code');
function hook(script, cwd, session_id = 'test', input = {}) {
  return spawnSync(process.execPath, [path.join(source, 'hooks', script + '.mjs')], { input: JSON.stringify({ cwd, session_id, ...input }), encoding: 'utf8' });
}
function init(repo, draft = false) {
  return updateState(repo.statePath, 'init', { checkout: repo.dir, owner: 'claude-code:test', currentCard: 'hooks', nextAction: 'Validate hooks', brief: { goal: 'Test hooks', scope: ['src.js'], acceptance: ['src.js passes'], prohibitions: ['No push'], deliveryGate: 'local-candidate', stopPoints: ['Stop locally'], status: draft ? 'draft' : 'auto-clear', confirmationEvidence: null } });
}
test('Claude hooks allow non-repositories, taskless repos and unrelated sessions; block draft on both events', () => {
  const repo = createTempGitRepo();
  const plain = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'plain-hook-')));
  try {
    assert.equal(hook('pre-tool-use', plain).status, 0);
    assert.equal(hook('stop', repo.dir).status, 0);
    const state = init(repo, true);
    for (const event of ['pre-tool-use', 'stop']) {
      assert.equal(hook(event, repo.dir, 'other').status, 0);
      const res = hook(event, repo.dir, 'test', { stop_hook_active: true });
      assert.equal(res.status, 2, res.stderr);
      assert.match(res.stderr, /brief-pending/);
    }
    updateState(repo.statePath, 'confirm-brief', { approvedBy: 'user', evidence: 'User confirmed' }, state.revision);
    assert.equal(hook('pre-tool-use', repo.dir).status, 0);
  } finally { repo.cleanup(); fs.rmSync(plain, { recursive: true, force: true }); }
});
test('Claude hooks block unknown effects and allow reconciled tasks and other checkouts', () => {
  const repo = createTempGitRepo(); const other = createTempGitRepo();
  try {
    let state = init(repo);
    state = updateState(repo.statePath, 'record-effect', { id: 'push', kind: 'push', status: 'pending', evidence: 'Requested' }, state.revision);
    state = updateState(repo.statePath, 'record-effect', { id: 'push', kind: 'push', status: 'unknown', evidence: 'Receipt lost' }, state.revision);
    for (const event of ['pre-tool-use', 'stop']) assert.equal(hook(event, repo.dir).status, 2);
    assert.equal(hook('stop', other.dir).status, 0);
    updateState(repo.statePath, 'record-effect', { id: 'push', kind: 'push', status: 'done', evidence: 'Verified' }, state.revision);
    assert.equal(hook('stop', repo.dir).status, 0);
  } finally { repo.cleanup(); other.cleanup(); }
});
test('Claude installer dry-run, L1/L3 capability, settings merge, force and standalone runtime', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-install-')));
  const targetDir = path.join(root, 'skills/auto-ship');
  try {
    fs.mkdirSync(path.join(root, 'skills/other'), { recursive: true });
    fs.writeFileSync(path.join(root, 'skills/other/SKILL.md'), 'sentinel');
    const settingsPath = path.join(root, 'settings.json');
    fs.writeFileSync(settingsPath, JSON.stringify({ permissions: { allow: ['Read'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo existing' }] }] } }));
    const before = fs.readFileSync(settingsPath, 'utf8');
    const dry = spawnSync(process.execPath, [path.join(source, 'install.mjs'), '--target', targetDir, '--with-hooks', '--dry-run'], { encoding: 'utf8' });
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(fs.existsSync(targetDir), false);
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), before);
    installClaudeCodeSkill({ targetDir });
    assert.equal(JSON.parse(fs.readFileSync(path.join(targetDir, 'capabilities.json'))).degradationLevel, 'L1-cli-enforced');
    assert.throws(() => installClaudeCodeSkill({ targetDir }), /already exists/);
    installClaudeCodeSkill({ targetDir, withHooks: true, force: true });
    installClaudeCodeSkill({ targetDir, withHooks: true, force: true });
    const cap = JSON.parse(fs.readFileSync(path.join(targetDir, 'capabilities.json')));
    assert.equal(cap.degradationLevel, 'L3-hook-enforced');
    const settings = JSON.parse(fs.readFileSync(settingsPath));
    assert.deepEqual(settings.permissions, { allow: ['Read'] });
    assert.equal(settings.hooks.Stop.length, 2);
    assert.equal(settings.hooks.PreToolUse.length, 1);
    // A command registered for Bash only must never suppress the all-tool gate.
    settings.hooks.PreToolUse[0].matcher = 'Bash';
    fs.writeFileSync(settingsPath, JSON.stringify(settings));
    installClaudeCodeSkill({ targetDir, withHooks: true, force: true });
    let refreshed = JSON.parse(fs.readFileSync(settingsPath));
    assert.equal(refreshed.hooks.PreToolUse.length, 2);
    assert.equal(refreshed.hooks.PreToolUse[1].matcher, '.*');
    // An async command is not a synchronous blocking gate either.
    refreshed.hooks.PreToolUse[1].hooks[0].async = true;
    fs.writeFileSync(settingsPath, JSON.stringify(refreshed));
    installClaudeCodeSkill({ targetDir, withHooks: true, force: true });
    refreshed = JSON.parse(fs.readFileSync(settingsPath));
    assert.equal(refreshed.hooks.PreToolUse.length, 3);
    assert.equal(refreshed.hooks.PreToolUse[2].hooks[0].async, undefined);
    assert.equal(fs.readFileSync(path.join(root, 'skills/other/SKILL.md'), 'utf8'), 'sentinel');
    assert.throws(() => installClaudeCodeSkill({ targetDir: path.join(root, 'skills/other'), force: true }), /sibling/);
    const cli = spawnSync(process.execPath, [path.join(targetDir, 'runtime/core/bin/auto-ship.mjs'), '--help'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const repo = createTempGitRepo();
    try {
      init(repo, true);
      const installed = spawnSync(process.execPath, [path.join(targetDir, 'hooks/stop.mjs')], { input: JSON.stringify({ cwd: repo.dir, session_id: 'test' }), encoding: 'utf8' });
      assert.equal(installed.status, 2, installed.stderr);
    } finally { repo.cleanup(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('Claude installer refuses symlink targets even with force', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-link-')));
  try {
    fs.mkdirSync(path.join(root, 'other'));
    fs.symlinkSync(path.join(root, 'other'), path.join(root, 'auto-ship'));
    assert.throws(() => installClaudeCodeSkill({ targetDir: path.join(root, 'auto-ship'), force: true }), /symlink/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('Claude hooks honor custom policy stateDir and reject corrupt associated state', () => {
  const repo = createTempGitRepo();
  try {
    fs.writeFileSync(path.join(repo.dir, '.auto-ship.json'), JSON.stringify({ schemaVersion: 1, stateDir: '.private/tasks' }));
    repo.statePath = path.join(repo.dir, '.private/tasks/task-1/state.json');
    init(repo, true);
    fs.mkdirSync(path.join(repo.dir, 'nested'));
    assert.equal(hook('pre-tool-use', path.join(repo.dir, 'nested')).status, 2);
    const state = JSON.parse(fs.readFileSync(repo.statePath));
    state.revision = -1;
    fs.writeFileSync(repo.statePath, JSON.stringify(state));
    assert.equal(hook('stop', repo.dir).status, 2);
    assert.equal(hook('stop', repo.dir, 'other').status, 0);
  } finally { repo.cleanup(); }
});
