import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installCodexSkill } from '../../adapters/codex/install.mjs';
import { evaluateBudgetAction, inspectCodexSession } from '../../adapters/codex/scripts/telemetry.mjs';
import { parseUniqueJSON } from '../../core/src/json.mjs';
import { REPO_ROOT, createTempGitRepo } from '../helpers.mjs';

test('Codex adapter capabilities manifest declares L2 honestly', () => {
  const capPath = path.join(REPO_ROOT, 'adapters', 'codex', 'capabilities.json');
  const cap = parseUniqueJSON(fs.readFileSync(capPath, 'utf8'));
  assert.equal(cap.schemaVersion, 1);
  assert.equal(cap.adapter, 'codex');
  assert.equal(cap.sessionIdPrefix, 'codex');
  assert.equal(cap.degradationLevel, 'L2-telemetry-and-handoff');
  assert.equal(cap.capabilities.toolHooks, false);
});

test('Codex telemetry pairs dual-format rollout streams and honors configurable policy thresholds', async () => {
  const repo = createTempGitRepo('auto-ship-codex-tel-');
  const fakeCodexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
  try {
    // Configure tighter repo-policy thresholds than defaults
    fs.writeFileSync(
      path.join(repo.dir, '.auto-ship.json'),
      JSON.stringify({
        schemaVersion: 1,
        budgets: {
          softRequests: 2,
          hardRequests: 4,
          softContextTokens: 50_000,
          hardContextTokens: 80_000,
        },
      }),
      'utf8',
    );

    const threadId = 'thread-abc-123';
    const sessionDir = path.join(fakeCodexHome, 'sessions', '2026', '11');
    fs.mkdirSync(sessionDir, { recursive: true });
    const rolloutPath = path.join(sessionDir, `rollout-2026-${threadId}.jsonl`);
    const futureReset = Math.floor(Date.now() / 1000) + 3600;
    const lines = [
      JSON.stringify({ type: 'session_meta', payload: { id: threadId } }),
      // Paired request 1 (response + total with same input_tokens -> counted once!)
      JSON.stringify({ type: 'token_usage_record', payload: { thread_id: threadId, response_id: 'r1', usage: { input_tokens: 20_000 } } }),
      JSON.stringify({
        type: 'event_msg',
        payload: {
          type: 'token_count',
          rate_limits: {
            primary: { window_minutes: 300, used_percent: 35, resets_at: futureReset },
            secondary: { window_minutes: 10_080, used_percent: 15, resets_at: futureReset },
          },
          info: { total_token_usage: { total_tokens: 25_000 }, last_token_usage: { input_tokens: 20_000 } },
        },
      }),
      // Paired request 2 (crosses repo-policy softRequests=2 & softContextTokens=50_000)
      JSON.stringify({ type: 'token_usage_record', payload: { thread_id: threadId, response_id: 'r2', usage: { input_tokens: 55_000 } } }),
      JSON.stringify({
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { total_token_usage: { total_tokens: 90_000 }, last_token_usage: { input_tokens: 55_000 } },
        },
      }),
    ];
    fs.writeFileSync(rolloutPath, lines.join('\n') + '\n', 'utf8');

    const stats = await inspectCodexSession(repo.dir, {
      env: { CODEX_THREAD_ID: threadId, CODEX_HOME: fakeCodexHome },
    });
    assert.equal(stats.status, 'ok');
    assert.equal(stats.sessionId, `codex:${threadId}`);
    assert.equal(stats.requestCount, 2);
    assert.equal(stats.latestContextTokens, 55_000);
    assert.equal(stats.countSource, 'mixed');
    assert.equal(stats.shortWindowRemainingPercent, 65);
    assert.equal(stats.weeklyRemainingPercent, 85);
    assert.equal(stats.budgetAction, 'checkpoint');

    // Final small step override works when below hard stop
    assert.equal(
      evaluateBudgetAction(2, 55_000, {
        finalSmallStep: true,
        thresholds: { softRequests: 2, hardRequests: 4, softContextTokens: 50_000, hardContextTokens: 80_000 },
      }),
      'finish-small-step',
    );
  } finally {
    repo.cleanup();
    fs.rmSync(fakeCodexHome, { recursive: true, force: true });
  }
});

test('Codex installer coexists cleanly without touching codex-dev or codex-relay', () => {
  const skillsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-root-'));
  try {
    // Seed existing sibling skills
    const devDir = path.join(skillsRoot, 'codex-dev');
    const relayDir = path.join(skillsRoot, 'codex-relay');
    fs.mkdirSync(devDir, { recursive: true });
    fs.mkdirSync(relayDir, { recursive: true });
    const devSentinel = '# untouched codex-dev\n';
    const relaySentinel = '# untouched codex-relay\n';
    fs.writeFileSync(path.join(devDir, 'SKILL.md'), devSentinel, 'utf8');
    fs.writeFileSync(path.join(relayDir, 'SKILL.md'), relaySentinel, 'utf8');

    // Installing into protected sibling is forbidden
    assert.throws(
      () => installCodexSkill({ targetDir: devDir, force: true }),
      /protected sibling/i,
    );
    assert.throws(
      () => installCodexSkill({ targetDir: relayDir, force: true }),
      /protected sibling/i,
    );

    // Side-by-side install succeeds into <skillsRoot>/auto-ship
    const result = installCodexSkill({ skillsRoot });
    assert.equal(result.action, 'installed');
    const installedDir = path.join(skillsRoot, 'auto-ship');
    assert.equal(result.destination, installedDir);
    assert.ok(fs.existsSync(path.join(installedDir, 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(installedDir, 'capabilities.json')));

    // Installed runtime is self-contained and executes cleanly
    const cliRun = spawnSync(
      process.execPath,
      [path.join(installedDir, 'runtime', 'core', 'bin', 'auto-ship.mjs'), '--help'],
      { encoding: 'utf8' },
    );
    assert.equal(cliRun.status, 0);
    assert.match(cliRun.stdout, /Usage: auto-ship/);

    const telRun = spawnSync(
      process.execPath,
      [path.join(installedDir, 'runtime', 'telemetry.mjs'), '--cwd', skillsRoot],
      {
        encoding: 'utf8',
        env: { ...process.env, CODEX_THREAD_ID: '', CODEX_SESSION_ID: '' },
      },
    );
    assert.equal(telRun.status, 0);
    assert.equal(JSON.parse(telRun.stdout).status, 'missing-session-id');

    // Existing sibling skills are 100% untouched
    assert.equal(fs.readFileSync(path.join(devDir, 'SKILL.md'), 'utf8'), devSentinel);
    assert.equal(fs.readFileSync(path.join(relayDir, 'SKILL.md'), 'utf8'), relaySentinel);
  } finally {
    fs.rmSync(skillsRoot, { recursive: true, force: true });
  }
});
