import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runCheckpoint } from '../../core/src/checkpoint.mjs';
import { handoff } from '../../core/src/handoff.mjs';
import { notify, notifyMilestone, runNotification } from '../../core/src/notify.mjs';
import { validatePolicy } from '../../core/src/policy.mjs';
import { readTaskState, updateState } from '../../core/src/state.mjs';
import { taskStatus } from '../../core/src/status.mjs';
import { createTempGitRepo, runCli } from '../helpers.mjs';

function init(repo) {
  return updateState(repo.statePath, 'init', {
    checkout: repo.dir, owner: 'codex:sender', currentCard: 'card', nextAction: 'Verify', requireReview: false,
    brief: { goal: 'Visible progress', scope: ['src.js'], acceptance: ['Tests pass'],
      prohibitions: [], stopPoints: [], deliveryGate: 'local-candidate', status: 'auto-clear' },
  });
}
const mockOptions = runner => ({ platform: 'darwin', desktop: true, env: {}, runner });

test('notification policy defaults, partial overrides, event filtering and strict validation', () => {
  assert.deepEqual(validatePolicy({}).notifications, { enabled: true, events: ['handoff-claim', 'review', 'paused', 'completed'] });
  assert.deepEqual(validatePolicy({ notifications: { enabled: false } }).notifications.enabled, false);
  assert.deepEqual(validatePolicy({ notifications: { events: ['review', 'review'] } }).notifications.events, ['review']);
  for (const notifications of [null, [], true, { enabled: 'false' }, { events: 'review' }, { events: ['merged'] }, { events: [null] }, { other: true }]) {
    assert.throws(() => validatePolicy({ notifications }), /policy.notifications/);
  }
  const first = validatePolicy({});
  first.notifications.events.pop();
  assert.equal(validatePolicy({}).notifications.events.length, 4);
});

test('four event classes trigger after committed claim/review/pause/completion and include budget text', async () => {
  const repo = createTempGitRepo();
  try {
    let before = init(repo);
    const calls = [];
    const options = mockOptions(async (...args) => { calls.push(args); return true; });
    const prepared = runCheckpoint(repo.statePath, { writerState: 'stopped', pack: 'Resume', prepareHandoff: { session: before.owner } }, 0);
    handoff('claim', repo.statePath, { id: prepared.handoff.id, session: 'codex:next' });
    let state = readTaskState(repo.statePath);
    assert.equal((await notifyMilestone(repo.statePath, state, { ...options, before, claim: true })).notified, true);
    for (const status of ['blocked', 'approved']) {
      before = state;
      const review = { module: 'core', status, evidence: 'Checked' };
      runCheckpoint(repo.statePath, { review }, state.revision);
      state = readTaskState(repo.statePath);
      const receipt = await notifyMilestone(repo.statePath, state, { ...options, before, review });
      assert.equal(receipt.notifications[0].event, 'review');
      assert.match(calls.at(-1)[1][1], new RegExp(status));
    }
    before = state;
    runCheckpoint(repo.statePath, { progress: { requests: 52 } }, state.revision);
    state = readTaskState(repo.statePath);
    assert.equal((await notifyMilestone(repo.statePath, state, { ...options, before })).notifications[0].event, 'paused');
    assert.deepEqual((await notifyMilestone(repo.statePath, state, { ...options, before: state })).notifications, []);
    before = state;
    runCheckpoint(repo.statePath, { pause: { reason: 'Wait' } }, state.revision);
    state = readTaskState(repo.statePath);
    assert.equal((await notifyMilestone(repo.statePath, state, { ...options, before })).notifications[0].event, 'paused');
    state = updateState(repo.statePath, 'resume-paused', {}, state.revision);
    before = state;
    runCheckpoint(repo.statePath, { complete: true }, state.revision);
    state = readTaskState(repo.statePath);
    assert.equal((await notifyMilestone(repo.statePath, state, { ...options, before })).notifications[0].event, 'completed');
    await notifyMilestone(repo.statePath, { ...state, phase: 'merged' }, { ...options, before: state });
    assert.match(calls.at(-1)[1][1], /任务已合入/);
    assert.equal(calls.length, 7);
    for (const [command, args, config] of calls) {
      assert.equal(command, '/usr/bin/osascript');
      assert.equal(args[0], '-e');
      assert.match(args[1], /auto-ship · task-1/);
      assert.match(args[1], /Hop 1\/2.*剩余 \d+ requests \/ \d+ steps/);
      assert.ok(config.timeout <= 2000);
      assert.equal(config.killSignal, 'SIGKILL');
    }
  } finally { repo.cleanup(); }
});

test('notifications silently skip all opt-outs, platforms and unavailable desktops', async () => {
  const repo = createTempGitRepo();
  try {
    const state = init(repo);
    let skippedCalls = 0;
    const options = mockOptions(async () => { skippedCalls++; return true; });
    for (const override of [
      { noNotify: true }, { env: { AUTO_SHIP_NO_NOTIFY: '1' } }, { env: { CI: '1' } }, { env: { CI: 'true' } },
      { platform: 'linux' }, { platform: 'win32' }, { desktop: false },
      { policy: validatePolicy({ notifications: { enabled: false } }) },
      { policy: validatePolicy({ notifications: { events: [] } }) },
    ]) assert.deepEqual(await notify('review', state, { ...options, ...override }), { event: 'review', notified: false });
    assert.equal(skippedCalls, 0);
    assert.equal((await notify('review', state, { ...options, desktop: undefined, env: { SSH_CONNECTION: 'remote' } })).notified, false);
    assert.equal(skippedCalls, 0);
    let calls = 0;
    const filtered = validatePolicy({ notifications: { events: ['review'] } });
    assert.equal((await notify('paused', state, { ...mockOptions(() => { calls++; return true; }), policy: filtered })).notified, false);
    assert.equal(calls, 0);
  } finally { repo.cleanup(); }
});

test('runner failures, rejection, hanging runner and AppleScript escaping are bounded and silent', async () => {
  const repo = createTempGitRepo();
  try {
    const state = init(repo);
    for (const runner of [() => { throw new Error('failed'); }, async () => { throw new Error('rejected'); }, async () => false]) {
      assert.equal((await notify('review', state, mockOptions(runner))).notified, false);
    }
    const start = performance.now();
    assert.equal((await notify('review', state, mockOptions(() => new Promise(() => {})))).notified, false);
    assert.ok(performance.now() - start < 2200);
    let script;
    await notify('review', state, { ...mockOptions(async (_, args) => { script = args[1]; return true; }), task: 'x"\\\n', detail: 'quote"\nline' });
    assert.match(script, /x\\"\\\\ /);
    assert.doesNotMatch(script, /\n/);
    assert.equal(await runNotification(process.execPath, ['-e', 'process.exit(1)'], { timeout: 100 }), false);
    const childStart = performance.now();
    assert.equal(await runNotification(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout: 100, killSignal: 'SIGKILL' }), false);
    assert.ok(performance.now() - childStart < 1500);
  } finally { repo.cleanup(); }
});

test('status CLI tails timeline, preserves latest handover snapshot and never writes', () => {
  const repo = createTempGitRepo();
  try {
    let state = init(repo);
    assert.equal(taskStatus(repo.statePath).handoverBanner, undefined);
    const prepared = runCheckpoint(repo.statePath, { writerState: 'stopped', pack: 'Resume', prepareHandoff: { session: state.owner },
      review: { module: 'core', status: 'approved', evidence: 'Pass', reviewerRequests: 3, reviewerTokens: 10 } }, state.revision);
    const claimed = handoff('claim', repo.statePath, { id: prepared.handoff.id, session: 'codex:next' });
    state = readTaskState(repo.statePath);
    runCheckpoint(repo.statePath, { nextAction: 'Changed later', progress: { requests: 52 } }, state.revision);
    const dir = path.dirname(repo.statePath);
    const snapshot = () => fs.readdirSync(dir).map(name => [name, fs.readFileSync(path.join(dir, name), 'utf8'), fs.statSync(path.join(dir, name)).mtimeMs]);
    const before = snapshot();
    for (const tail of [0, 1, 2, 8, 100]) {
      const result = runCli(['status', repo.statePath, '--tail', String(tail)]);
      assert.equal(result.status, 0, result.stderr);
      const status = result.json();
      assert.equal(status.timeline.length, Math.min(tail, 5));
      assert.deepEqual(status.handoverBanner, claimed.handoverBanner);
      assert.equal(status.budget.requests, '52/60');
      assert.deepEqual(status.subReviewUsage, { requests: 3, tokens: 10 });
      assert.equal(status.budgetWarning.remainingRequests, 8);
    }
    assert.equal(runCli(['status', repo.statePath]).json().timeline.length, 5);
    for (const tail of ['-1', 'NaN', '1.5', '', '9007199254740992']) assert.equal(runCli(['status', repo.statePath, '--tail', tail]).status, 1);
    assert.equal(runCli(['status', 'relative/state.json']).status, 1);
    assert.deepEqual(snapshot(), before);
    // Legacy claim records contain no snapshot/revision; derive from the offer.
    const claimPath = path.join(dir, `handoff-${prepared.handoff.id}.claim.json`);
    const legacy = JSON.parse(fs.readFileSync(claimPath, 'utf8'));
    delete legacy.handoverBanner; delete legacy.stateRevision;
    fs.writeFileSync(claimPath, JSON.stringify(legacy));
    assert.equal(taskStatus(repo.statePath).handoverBanner.sourceSessionId, 'codex:sender');
    // A second hop becomes the latest handover, even if an earlier claim file is touched.
    state = readTaskState(repo.statePath);
    const second = runCheckpoint(repo.statePath, { writerState: 'stopped', pack: 'Continue', prepareHandoff: { session: state.owner } }, state.revision);
    const next = handoff('claim', repo.statePath, { id: second.handoff.id, session: 'antigravity:last' });
    fs.utimesSync(claimPath, new Date(), new Date(Date.now() + 10000));
    assert.deepEqual(taskStatus(repo.statePath).handoverBanner, next.handoverBanner);
    fs.unlinkSync(path.join(dir, 'timeline.md'));
    assert.deepEqual(taskStatus(repo.statePath).timeline, []);
  } finally { repo.cleanup(); }
});

test('CLI --no-notify applies to checkpoint/state/batch/handoff and keeps mutations successful', () => {
  const repo = createTempGitRepo();
  try {
    init(repo);
    let result = runCli(['checkpoint', repo.statePath, '--rev', '0', '--no-notify', '--data', '{"review":{"module":"core","status":"blocked","evidence":"Check"}}']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json().notifications, [{ event: 'review', notified: false }]);
    let revision = result.json().revision;
    result = runCli(['batch', repo.statePath, '--rev', String(revision), '--no-notify', '--compact', '--data', '[{"command":"record-progress","data":{"requests":52}}]']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json().notifications, [{ event: 'paused', notified: false }]);
    revision = result.json().revision;
    result = runCli(['state', 'set-decision', repo.statePath, '--rev', String(revision), '--no-notify', '--data', '{"reason":"Wait","choices":["Continue"],"pause":true}']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.json().notified, false);
    assert.equal(result.json().phase, 'paused');
  } finally { repo.cleanup(); }
});


test('CLI handoff claim and completion return honest suppressed notification receipts', () => {
  const repo = createTempGitRepo();
  try {
    const state = init(repo);
    const prepared = runCheckpoint(repo.statePath, { writerState: 'stopped', pack: 'Resume', prepareHandoff: { session: state.owner } }, 0);
    const claimArgs = ['handoff', 'claim', repo.statePath, '--id', prepared.handoff.id, '--session', 'codex:next', '--no-notify'];
    const claimed = runCli(claimArgs);
    assert.equal(claimed.status, 0, claimed.stderr);
    assert.deepEqual(claimed.json().notifications, [{ event: 'handoff-claim', notified: false }]);
    assert.deepEqual(runCli(claimArgs).json().notifications, []);
    const current = readTaskState(repo.statePath);
    const completed = runCli(['checkpoint', repo.statePath, '--rev', String(current.revision), '--no-notify', '--data', '{"complete":true}']);
    assert.equal(completed.status, 0, completed.stderr);
    assert.deepEqual(completed.json().notifications, [{ event: 'completed', notified: false }]);
  } finally { repo.cleanup(); }
});
