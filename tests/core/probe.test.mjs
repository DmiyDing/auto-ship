import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runDoctor } from '../../core/src/doctor.mjs';
import { parseSimpleTomlKeys, probeHostExecution } from '../../core/src/probe.mjs';
import { inspectWorkspace } from '../../core/src/workspace.mjs';
import { createTempGitRepo, runCli } from '../helpers.mjs';

test('probe detects AskForApproval=never with restricted sandbox as high-confidence deadlock', () => {
  const probe = probeHostExecution({
    env: {
      CODEX_THREAD_ID: 't-1',
      CODEX_APPROVAL_POLICY: 'never',
      CODEX_SANDBOX_MODE: 'workspace-write',
    },
    stdinIsTTY: false,
    stdoutIsTTY: false,
  });
  assert.equal(probe.host, 'codex');
  assert.equal(probe.deadlockRisk, true);
  assert.equal(probe.confidence, 'high');
  assert.equal(probe.recommendedCliFlags, '--sandbox workspace-write --ask-for-approval on-request');
});

test('probe reads Codex config.toml approval_policy/sandbox_mode and clears healthy full-access setup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-probe-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.toml');
    fs.writeFileSync(
      cfgPath,
      [
        '# top-level codex config',
        'approval_policy = "never"',
        'sandbox_mode = "read-only"',
        '[profiles.safe]',
        'sandbox_mode = "danger-full-access"',
      ].join('\n'),
      'utf8',
    );
    assert.deepEqual(parseSimpleTomlKeys(fs.readFileSync(cfgPath, 'utf8')), {
      approval_policy: 'never',
      sandbox_mode: 'read-only',
    });

    const deadlock = probeHostExecution({
      env: {},
      codexConfigPath: cfgPath,
      stdinIsTTY: false,
      stdoutIsTTY: false,
    });
    assert.equal(deadlock.deadlockRisk, true);
    assert.equal(deadlock.recommendedCliFlags, '--sandbox workspace-write --ask-for-approval on-request');

    // Healthy full-access mode does NOT warn
    const healthy = probeHostExecution({
      env: {
        CODEX_THREAD_ID: 't-2',
        CODEX_APPROVAL_POLICY: 'never',
        CODEX_SANDBOX_MODE: 'danger-full-access',
      },
      stdinIsTTY: false,
      stdoutIsTTY: false,
    });
    assert.equal(healthy.deadlockRisk, false);
    assert.equal(healthy.confidence, 'high');
    assert.equal(healthy.recommendedCliFlags, null);

    // Unknown environment reports honestly without guessing
    const unknown = probeHostExecution({ env: {}, stdinIsTTY: false, stdoutIsTTY: false });
    assert.equal(unknown.deadlockRisk, false);
    assert.equal(unknown.confidence, 'unknown');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('workspace inspect and doctor surface hostProbe deadlock warning and recommended flags', () => {
  const repo = createTempGitRepo('auto-ship-probe-ws-');
  try {
    const inspected = inspectWorkspace(repo.dir, {
      probeOptions: {
        env: {
          CODEX_THREAD_ID: 't-3',
          CODEX_APPROVAL_POLICY: 'never',
          CODEX_SANDBOX_MODE: 'workspace-write',
        },
        stdinIsTTY: false,
        stdoutIsTTY: false,
      },
    });
    assert.equal(inspected.hostProbe.deadlockRisk, true);
    assert.ok(inspected.warnings.some(w => w.includes('--sandbox workspace-write --ask-for-approval on-request')));

    const doc = runDoctor({
      deep: true,
      cwd: repo.dir,
      platform: 'darwin',
      arch: 'arm64',
      nodeVersion: '22.14.0',
      skipShellTiming: true,
      skillDirs: [],
      wrapperPaths: [],
      probeOptions: {
        env: {
          CODEX_THREAD_ID: 't-3',
          CODEX_APPROVAL_POLICY: 'never',
          CODEX_SANDBOX_MODE: 'workspace-write',
        },
        stdinIsTTY: false,
        stdoutIsTTY: false,
      },
    });
    const probeCheck = doc.checks.find(c => c.id === 'host-exec-probe');
    assert.equal(probeCheck.status, 'warn');
    assert.match(probeCheck.fix, /--sandbox workspace-write --ask-for-approval on-request/);

    // CLI workspace inspect returns hostProbe field
    const cli = runCli(['workspace', 'inspect', '--cwd', repo.dir], {
      env: {
        ...process.env,
        CODEX_THREAD_ID: 't-cli',
        CODEX_APPROVAL_POLICY: 'never',
        CODEX_SANDBOX_MODE: 'read-only',
      },
    });
    assert.equal(cli.status, 0);
    assert.equal(cli.json().hostProbe.deadlockRisk, true);
  } finally {
    repo.cleanup();
  }
});
