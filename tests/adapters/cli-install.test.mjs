import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { CLI_PATH } from '../helpers.mjs';
const run = args => spawnSync(process.execPath, [CLI_PATH, 'install', ...args], { encoding: 'utf8' });

test('CLI forwards all five hosts, adapter options and grok-build mode defaults', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-cli-')));
  try {
    for (const host of ['codex', 'claude-code', 'cursor', 'grok-build', 'antigravity']) {
      const target = path.join(root, host, 'auto-ship');
      const result = run([host, '--target', target, '--dry-run', ...(host === 'claude-code' ? ['--with-hooks'] : [])]);
      assert.equal(result.status, 0, result.stderr);
      const plan = JSON.parse(result.stdout);
      assert.equal(plan.action, 'dry-run');
      if (host !== 'codex') assert.equal(plan.adapter, host === 'grok-build' ? 'cursor' : host);
      if (host === 'grok-build') assert.equal(plan.mode, 'grok-build');
      if (host === 'claude-code') assert.equal(plan.withHooks, true);
      assert.equal(fs.existsSync(target), false);
    }
    const explicit = run(['grok-build', '--target', root, '--mode=both', '--dry-run']);
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.equal(JSON.parse(explicit.stdout).mode, 'both');
    for (const args of [[], ['unknown'], ['codex', '--unknown'], ['cursor', '--mode', 'invalid']]) {
      assert.notEqual(run(args).status, 0);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CLI installs self-contained runtime into a path with spaces and propagates overwrite failures', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship cli ')));
  try {
    const target = path.join(root, 'auto-ship');
    assert.equal(run(['codex', '--target', target]).status, 0);
    const installed = spawnSync(process.execPath, [path.join(target, 'runtime/core/bin/auto-ship.mjs'), '--help'], { encoding: 'utf8' });
    assert.equal(installed.status, 0, installed.stderr);
    assert.match(installed.stdout, /Usage: auto-ship/);
    assert.notEqual(run(['codex', '--target', target]).status, 0);
    assert.equal(run(['codex', '--target', target, '--force']).status, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
