import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_POLICY } from '../../core/src/defaults.mjs';
import {
  applyTemplatePackToPolicy,
  createLocalFileRelayTransport,
  HOOK_EXIT_CODES,
  validateHookAdapterManifest,
  validateHookDecision,
  validateTemplatePack,
} from '../../core/src/extensions.mjs';
import { relayExport } from '../../core/src/relay.mjs';
import { updateState } from '../../core/src/state.mjs';
import { createTempGitRepo } from '../helpers.mjs';

test('LocalFileRelayTransport round-trips verified <=3KB zero-source bundle via push/pull/ack', async () => {
  const repo = createTempGitRepo('auto-ship-ext-transport-');
  const relayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-transport-store-'));
  try {
    let state = updateState(repo.statePath, 'init', {
      checkout: repo.dir,
      brief: {
        goal: 'Verify transport contract on src.js',
        scope: ['src.js'],
        acceptance: ['src.js test passes'],
        prohibitions: ['No push'],
        deliveryGate: 'local-candidate',
        stopPoints: ['Stop locally'],
        status: 'auto-clear',
        confirmationEvidence: null,
      },
      owner: 'codex:s1',
      currentCard: 'c1',
      nextAction: 'Push via transport',
    });
    state = updateState(repo.statePath, 'set-writer', { writerState: 'stopped' }, state.revision);
    const { bundle } = relayExport(repo.statePath, { session: 'codex:s1' });

    const transport = createLocalFileRelayTransport(relayDir);
    const pushed = await transport.push(bundle);
    assert.equal(pushed.relayId, bundle.bundleDigest);
    assert.equal(pushed.zeroSourceVerified, true);

    const pulled = await transport.pull(pushed.relayId);
    assert.deepEqual(pulled, bundle);

    const acked = await transport.ack(pushed.relayId, { claimedBy: 'antigravity:s2' });
    assert.equal(acked.ok, true);
    assert.equal(acked.claimedBy, 'antigravity:s2');
  } finally {
    repo.cleanup();
    fs.rmSync(relayDir, { recursive: true, force: true });
  }
});

test('HookAdapter L3 manifest and decision contracts enforce standard events and exit codes', () => {
  const manifest = validateHookAdapterManifest({
    schemaVersion: 1,
    adapter: 'claude-code-pro',
    host: 'claude-code',
    degradationLevel: 'L3-full-interception',
    events: ['PreToolUse', 'Stop'],
    entryCommand: 'node hooks/pre-tool-use.mjs',
    tier: 'pro',
  });
  assert.equal(manifest.degradationLevel, 'L3-full-interception');

  const blocked = validateHookDecision({
    event: 'PreToolUse',
    action: 'block',
    reason: 'Review is stale after uncommitted file edit.',
    exitCode: HOOK_EXIT_CODES.BLOCK,
    suggestedCommand: 'auto-ship state sync-candidate <abs-state.json>',
  });
  assert.equal(blocked.exitCode, 2);

  // Mismatched exitCode for block action is rejected
  assert.throws(
    () =>
      validateHookDecision({
        event: 'Stop',
        action: 'block',
        reason: 'Unresolved unknown external effect.',
        exitCode: 0,
      }),
    /exitCode must be 2/i,
  );
});

test('TemplatePack contract validates and composes cleanly onto repository policy', () => {
  const pack = validateTemplatePack({
    schemaVersion: 1,
    id: 'web-e2e-serial',
    name: 'Web E2E Serial Gate Pack',
    domain: 'frontend',
    tier: 'pro',
    defaultAcceptance: ['Unit checks pass', 'E2E runs serially after build'],
    prohibitions: ['Never run build and E2E concurrently'],
    checks: {
      quick: 'npm run test:unit',
      full: 'npm run build && npm test',
      e2e: 'npm run test:e2e',
      serialGroups: [['build', 'e2e']],
    },
    budgets: { maxReviewAttempts: 2 },
  });

  const composed = applyTemplatePackToPolicy(DEFAULT_POLICY, pack);
  assert.equal(composed.checks.e2e, 'npm run test:e2e');
  assert.deepEqual(composed.checks.serialGroups, [['build', 'e2e']]);
  assert.equal(composed.budgets.maxReviewAttempts, 2);
  assert.ok(composed.prohibitions.includes('Never run build and E2E concurrently'));
});
