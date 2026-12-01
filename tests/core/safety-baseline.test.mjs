import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runDoctor } from '../../core/src/doctor.mjs';
import { probeHostExecution } from '../../core/src/probe.mjs';
import { notify } from '../../core/src/notify.mjs';
import { DEFAULT_POLICY } from '../../core/src/defaults.mjs';
import { createTempGitRepo, runCli } from '../helpers.mjs';

const pack = { schemaVersion: 1, id: 'safe-pack', name: 'Safe', domain: 'general',
  defaultAcceptance: ['Tests pass'], checks: { quick: 'echo pack' }, prohibitions: ['No push'] };

test('repository doctor never resolves home, scans host files or launches host probes', t => {
  const repo = createTempGitRepo();
  try {
    const forbidden = () => { throw new Error('Unexpected host access'); };
    t.mock.method(os, 'homedir', forbidden);
    t.mock.method(fs, 'readdirSync', forbidden);
    t.mock.method(fs, 'readFileSync', forbidden);
    const report = runDoctor({ cwd: repo.dir, detectAppleSilicon: forbidden,
      measureShellStartupMs: forbidden, probeNodeBinary: forbidden,
      skillDirs: ['/outside'], wrapperPaths: ['/outside'], probeOptions: { codexConfigPath: '/outside' } });
    assert.equal(report.scope, 'repository');
    assert.deepEqual(report.checks.map(c => c.id), ['node-runtime-arch', 'git-repository', 'worktree-git-dir', 'node-modules-symlink']);
    assert.equal(report.ok, true);
    const probe = probeHostExecution({ env: { CODEX_THREAD_ID: 'test' } });
    assert.equal(probe.confidence, 'unknown');
  } finally { t.mock.restoreAll(); repo.cleanup(); }
});

test('startup and default doctor stay local while doctor --deep opts into host config', () => {
  const repo = createTempGitRepo();
  try {
    const configHome = path.join(repo.dir, 'fake-codex');
    fs.mkdirSync(configHome);
    fs.writeFileSync(path.join(configHome, 'config.toml'), 'approval_policy = "never"\nsandbox_mode = "read-only"\n');
    const env = { ...process.env, CODEX_HOME: configHome, CODEX_THREAD_ID: 'test',
      CODEX_APPROVAL_POLICY: '', ASK_FOR_APPROVAL: '', CODEX_SANDBOX_MODE: '', CODEX_SANDBOX: '', SHELL: '/nonexistent-shell' };
    for (const command of ['startup', 'doctor']) {
      const result = runCli([command, '--cwd', repo.dir], { env });
      assert.equal(result.status, 0, result.stderr);
      const report = command === 'startup' ? result.json().doctor : result.json();
      assert.equal(report.scope, 'repository');
      assert.equal(report.checks.length, 4);
      if (command === 'startup') assert.equal(result.json().workspace.hostProbe.confidence, 'unknown');
    }
    const deep = runCli(['doctor', '--deep', '--skip-shell-timing', '--cwd', repo.dir], { env });
    assert.equal(deep.status, 0, deep.stderr);
    assert.equal(deep.json().scope, 'deep');
    assert.equal(deep.json().checks.find(c => c.id === 'host-exec-probe').details.deadlockRisk, true);
  } finally { repo.cleanup(); }
});

test('all deadlock recommendations retain workspace sandbox and interactive approvals', () => {
  for (const policy of ['never', 'on-request']) {
    const probe = probeHostExecution({ env: { CODEX_THREAD_ID: 'test', CODEX_APPROVAL_POLICY: policy, CODEX_SANDBOX: 'read-only' }, stdinIsTTY: false, stdoutIsTTY: false });
    assert.equal(probe.deadlockRisk, true);
    assert.equal(probe.recommendedCliFlags, '--sandbox workspace-write --ask-for-approval on-request');
    assert.doesNotMatch(probe.recommendedCliFlags, /danger-full-access|approval never/);
  }
});

test('osascript disable env bypasses runner and returns honest disabled receipt', async () => {
  let calls = 0;
  const receipt = await notify('review', {}, { platform: 'darwin', desktop: true,
    env: { AUTO_SHIP_DISABLE_OSASCRIPT: '1' }, policy: DEFAULT_POLICY,
    runner: () => { calls++; throw new Error('must not execute'); } });
  assert.equal(calls, 0);
  assert.deepEqual(receipt, { event: 'review', notified: false, reason: 'disabled' });
});

test('pack-policy CLI merges validated packs without executing commands or losing existing policy', () => {
  const repo = createTempGitRepo();
  try {
    fs.writeFileSync(path.join(repo.dir, 'pack.json'), JSON.stringify(pack));
    const policyPath = path.join(repo.dir, '.auto-ship.json');
    fs.writeFileSync(policyPath, JSON.stringify({ toolchain: { requiredArch: 'arm64' }, notifications: { enabled: false }, checks: { full: 'echo full' }, prohibitions: ['No tag'] }));
    const apply = (...args) => runCli(['pack-policy', 'apply', 'pack.json', '--cwd', repo.dir, ...args]);
    let result = apply();
    assert.equal(result.status, 0, result.stderr);
    const merged = JSON.parse(fs.readFileSync(policyPath));
    assert.equal(merged.checks.quick, 'echo pack');
    assert.equal(merged.checks.full, 'echo full');
    assert.equal(merged.toolchain.requiredArch, 'arm64');
    assert.equal(merged.notifications.enabled, false);
    assert.deepEqual(merged.prohibitions, ['No tag', 'No push']);
    assert.equal(apply().status, 0); // Idempotent application.
    const original = fs.readFileSync(policyPath, 'utf8');
    fs.writeFileSync(path.join(repo.dir, 'pack.json'), JSON.stringify({ ...pack, checks: { quick: 'echo replacement' } }));
    result = apply();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /checks.quick.*--force/);
    assert.equal(fs.readFileSync(policyPath, 'utf8'), original);
    assert.equal(apply('--force').status, 0);
    assert.equal(apply('--out', 'policies/alternate.json').status, 0);
    assert.equal(JSON.parse(fs.readFileSync(path.join(repo.dir, 'policies/alternate.json'))).checks.quick, 'echo replacement');
    for (const invalid of [{ ...pack, checks: { quick: 12 } }, { ...pack, name: '' }]) {
      fs.writeFileSync(path.join(repo.dir, 'pack.json'), JSON.stringify(invalid));
      const before = fs.readFileSync(policyPath, 'utf8');
      assert.notEqual(apply('--force').status, 0);
      assert.equal(fs.readFileSync(policyPath, 'utf8'), before);
    }
    fs.writeFileSync(path.join(repo.dir, 'pack.json'), '{"id":"one","id":"two"}');
    assert.notEqual(apply().status, 0);
  } finally { repo.cleanup(); }
});

test('pack-policy rejects traversal and symlink outputs even with --force', () => {
  const repo = createTempGitRepo();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-outside-'));
  try {
    fs.writeFileSync(path.join(repo.dir, 'pack.json'), JSON.stringify(pack));
    const apply = out => runCli(['pack-policy', 'apply', 'pack.json', '--cwd', repo.dir, '--out', out, '--force']);
    assert.notEqual(apply('../outside.json').status, 0);
    assert.notEqual(apply(outside).status, 0);
    fs.symlinkSync(outside, path.join(repo.dir, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.notEqual(apply('linked/policy.json').status, 0);
    fs.symlinkSync(path.join(outside, 'missing.json'), path.join(repo.dir, 'dangling.json'));
    assert.notEqual(apply('dangling.json').status, 0);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally { repo.cleanup(); fs.rmSync(outside, { recursive: true, force: true }); }
});
