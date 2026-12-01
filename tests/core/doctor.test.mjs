import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { extractHardcodedNodePaths, isSupportedNodeVersion, runDoctor } from '../../core/src/doctor.mjs';
import { createTempGitRepo, runCli } from '../helpers.mjs';

test('doctor flags Rosetta x64 Node running on Apple Silicon and emits actionable fix', () => {
  const repo = createTempGitRepo('auto-ship-doctor-rosetta-');
  try {
    const report = runDoctor({
      deep: true,
      cwd: repo.dir,
      platform: 'darwin',
      arch: 'x64',
      nodeVersion: '22.11.0',
      detectAppleSilicon: () => ({ procTranslated: true, arm64Capable: true }),
      skipShellTiming: true,
      skillDirs: [],
      wrapperPaths: [],
    });
    assert.equal(report.ok, false);
    const nodeCheck = report.checks.find(c => c.id === 'node-runtime-arch');
    assert.equal(nodeCheck.status, 'fail');
    assert.match(nodeCheck.message, /Rosetta/i);
    assert.match(report.quickFix, /brew install node/);
  } finally {
    repo.cleanup();
  }
});

test('doctor warns on slow interactive shell (>1000ms) and recommends isolated ZDOTDIR', () => {
  const repo = createTempGitRepo('auto-ship-doctor-shell-');
  try {
    const report = runDoctor({
      deep: true,
      cwd: repo.dir,
      platform: 'darwin',
      arch: 'arm64',
      nodeVersion: '22.14.0',
      env: { SHELL: '/bin/zsh' },
      detectAppleSilicon: () => ({ procTranslated: false, arm64Capable: true }),
      measureShellStartupMs: () => ({ elapsedMs: 1450, timedOut: false, error: null }),
      skillDirs: [],
      wrapperPaths: [],
    });
    assert.equal(report.ok, true);
    const shellCheck = report.checks.find(c => c.id === 'login-shell-startup');
    assert.equal(shellCheck.status, 'warn');
    assert.match(shellCheck.fix, /ZDOTDIR=\$\(mktemp -d\) zsh/);
    assert.equal(report.quickFix, shellCheck.fix);
  } finally {
    repo.cleanup();
  }
});

test('doctor detects shadowing legacy skills (codex-dev, clarify-first) and stale user CLI wrappers (~/.local/bin/codex)', () => {
  const repo = createTempGitRepo('auto-ship-doctor-wrappers-');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-home-'));
  try {
    // Seed overlapping legacy skills
    const skillsDir = path.join(tmpHome, '.agents', 'skills');
    fs.mkdirSync(path.join(skillsDir, 'codex-dev'), { recursive: true });
    fs.mkdirSync(path.join(skillsDir, 'clarify-first'), { recursive: true });
    fs.mkdirSync(path.join(skillsDir, 'auto-ship'), { recursive: true });

    // Seed ~/.local/bin/codex wrapper hardcoding a stale x64 Node 18 binary
    const localBin = path.join(tmpHome, '.local', 'bin');
    fs.mkdirSync(localBin, { recursive: true });
    const codexWrapper = path.join(localBin, 'codex');
    const oldNodePath = '/opt/stale-rosetta/bin/node';
    fs.writeFileSync(
      codexWrapper,
      `#!/bin/sh\nexec "${oldNodePath}" "/opt/codex/cli.js" "$@"\n`,
      'utf8',
    );
    assert.deepEqual(extractHardcodedNodePaths(fs.readFileSync(codexWrapper, 'utf8')), [oldNodePath]);

    const healthyNode = '/opt/homebrew/bin/node';
    const report = runDoctor({
      deep: true,
      cwd: repo.dir,
      homeDir: tmpHome,
      platform: 'darwin',
      arch: 'arm64',
      nodeVersion: '24.0.0',
      nodeExecPath: healthyNode,
      env: { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' },
      detectAppleSilicon: () => ({ procTranslated: false, arm64Capable: true }),
      measureShellStartupMs: () => ({ elapsedMs: 120, timedOut: false, error: null }),
      probeNodeBinary: bin =>
        bin === oldNodePath
          ? { exists: true, version: '18.19.0', arch: 'x64' }
          : { exists: true, version: '24.0.0', arch: 'arm64' },
    });

    assert.equal(report.ok, false);
    const shadowCheck = report.checks.find(c => c.id === 'skill-shadowing');
    assert.equal(shadowCheck.status, 'warn');
    assert.deepEqual(shadowCheck.details.locations[0].overlapping, ['codex-dev', 'clarify-first']);

    const wrapperCheck = report.checks.find(c => c.id === 'cli-wrappers');
    assert.equal(wrapperCheck.status, 'fail');
    assert.equal(wrapperCheck.details.wrappers.length, 1);
    assert.equal(wrapperCheck.details.wrappers[0].wrapperPath, codexWrapper);
    assert.ok(wrapperCheck.details.wrappers[0].problems.includes('unsupported-node-18.19.0'));
    assert.ok(wrapperCheck.details.wrappers[0].problems.includes('rosetta-x64-arch-mismatch'));
    assert.match(wrapperCheck.details.wrappers[0].fix, new RegExp(oldNodePath));
    assert.match(wrapperCheck.details.wrappers[0].fix, new RegExp(healthyNode));
    assert.equal(report.quickFix, wrapperCheck.fix);
  } finally {
    repo.cleanup();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('doctor CLI runs cleanly with --skip-shell-timing and Node LTS version helper works', () => {
  assert.equal(isSupportedNodeVersion('20.11.0'), true);
  assert.equal(isSupportedNodeVersion('22.14.0'), true);
  assert.equal(isSupportedNodeVersion('24.11.1'), true);
  assert.equal(isSupportedNodeVersion('20.10.9'), false);
  assert.equal(isSupportedNodeVersion('18.20.0'), false);

  const repo = createTempGitRepo('auto-ship-doctor-cli-');
  try {
    const res = runCli(['doctor', '--deep', '--cwd', repo.dir, '--skip-shell-timing']);
    assert.equal(res.status, 0);
    const out = res.json();
    assert.equal(out.schemaVersion, 1);
    assert.ok(Array.isArray(out.checks) && out.checks.length === 8);
    assert.ok(out.envHint && typeof out.envHint.nodeBinDir === 'string');
  } finally {
    repo.cleanup();
  }
});
