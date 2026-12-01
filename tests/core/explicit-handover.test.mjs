import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeCandidate } from '../../core/src/candidate.mjs';
import { runCheckpoint } from '../../core/src/checkpoint.mjs';
import { handoff } from '../../core/src/handoff.mjs';
import { batchState, compactStateSummary, readTaskState, transition, updateState } from '../../core/src/state.mjs';
import { validatePolicy } from '../../core/src/policy.mjs';
import { createTempGitRepo, gitRun, runCli } from '../helpers.mjs';

function init(repo, budgets = {}) {
  return updateState(repo.statePath, 'init', {
    checkout: repo.dir,
    owner: 'codex:sender',
    currentCard: 'alpha4',
    nextAction: 'Verify the candidate',
    requireReview: false,
    budgets,
    brief: {
      goal: 'Implement explicit handover', scope: ['src.js'], acceptance: ['Tests pass'],
      prohibitions: [], stopPoints: [], deliveryGate: 'local-candidate', status: 'auto-clear',
    },
  });
}
const timelinePath = repo => path.join(path.dirname(repo.statePath), 'timeline.md');
const lines = repo => fs.readFileSync(timelinePath(repo), 'utf8').trim().split('\n');

// Real Git + CLI coverage ensures the timeline stays excluded from candidates
// and failed inputs never reach pack/state writes or preexisting locks.
test('timeline covers init/checkpoint/prepare/claim/authorize-round without free-form data', () => {
  const repo = createTempGitRepo();
  try {
    const initial = init(repo, { maxRequests: 80 });
    assert.equal(lines(repo).length, 1);
    const receipt = runCheckpoint(repo.statePath, {
      writerState: 'stopped',
      review: { module: 'core', status: 'approved', evidence: 'SECRET_EVIDENCE\nprivate code fragment' },
      progress: { requests: 45, steps: 4 }, pack: 'SECRET_PACK', prepareHandoff: { session: initial.owner },
    }, 0);
    assert.equal(lines(repo).length, 3);
    assert.equal(receipt.timelinePath, timelinePath(repo));
    assert.match(receipt.displayBanner, /^\[auto-ship · Hop 1\/2 · Rev \d+ · active · req 45\/80 · review 1\/3\]$/);
    const claim = handoff('claim', repo.statePath, { id: receipt.handoff.id, session: 'antigravity:successor' });
    const state = readTaskState(repo.statePath);
    assert.equal(claim.displayBanner, compactStateSummary(state).displayBanner);
    assert.equal(claim.timelinePath, timelinePath(repo));
    assert.deepEqual(claim.handoverBanner, {
      sourceSessionId: initial.owner, successorSessionId: 'antigravity:successor',
      head: receipt.candidate.head, digest: receipt.candidate.digest,
      approvedModules: ['core'], nextAction: state.nextAction,
    });
    assert.deepEqual(state.budget, { ...initial.budget, requests: 45, steps: 4, autoHops: 1, reviewAttempts: 1, reservations: state.budget.reservations });
    const retry = handoff('claim', repo.statePath, { id: receipt.handoff.id, session: 'antigravity:successor' });
    assert.deepEqual(retry.handoverBanner, claim.handoverBanner);
    assert.equal(readTaskState(repo.statePath).revision, state.revision);
    const paused = updateState(repo.statePath, 'record-progress', { requests: 80 }, state.revision);
    const authorized = updateState(repo.statePath, 'authorize-round', { approvedBy: 'user', evidence: 'SECRET_APPROVAL' }, paused.revision);
    assert.equal(authorized.budget.requests, 0);
    const log = lines(repo);
    assert.equal(log.length, 6);
    for (const event of ['state init', 'checkpoint', 'handoff prepare', 'handoff claim', 'authorize-round']) assert.ok(log.some(line => line.includes(`${event}:`)));
    for (const line of log) assert.match(line, /^- \[\d{4}-\d\d-\d\dT[^\]]+Z\] \[Hop \d+\/\d+ · Rev \d+ · [a-z-]+\] /);
    assert.doesNotMatch(log.join('\n'), /SECRET_|private code|codex:|antigravity:/);
    const live = computeCandidate(repo.dir);
    assert.equal(live.head, initial.candidate.head);
    assert.equal(live.digest, initial.candidate.digest);
    assert.equal(gitRun(repo.dir, ['status', '--porcelain']), '');
  } finally { repo.cleanup(); }
});

test('timeline supports existing state without timeline, custom stateDir, and pack-only checkpoints', () => {
  const repo = createTempGitRepo();
  try {
    fs.writeFileSync(path.join(repo.dir, '.auto-ship.json'), JSON.stringify({ stateDir: '.private/tasks' }));
    fs.appendFileSync(path.join(repo.dir, '.gitignore'), '.private/\n');
    repo.statePath = path.join(repo.dir, '.private', 'tasks', 'task-1', 'state.json');
    const state = init(repo);
    fs.unlinkSync(timelinePath(repo));
    const receipt = runCheckpoint(repo.statePath, { syncCandidate: false, pack: 'Resume' }, state.revision);
    assert.equal(receipt.revision, 0);
    assert.equal(lines(repo).length, 1);
    assert.equal(receipt.timelinePath, timelinePath(repo));
    assert.match(receipt.displayBanner, /Hop 0\/2 · Rev 0/);
    assert.equal(fs.statSync(timelinePath(repo)).isFile(), true);
    // A single pause choice was already valid before alpha.4.
    const paused = runCheckpoint(repo.statePath, {
      pause: { reason: 'Wait', choices: ['Continue'] },
    }, receipt.revision);
    assert.equal(paused.phase, 'paused');
  } finally { repo.cleanup(); }
});

test('batch authorize-round appends only after successful atomic batch commit', () => {
  const repo = createTempGitRepo();
  try {
    let state = init(repo);
    state = updateState(repo.statePath, 'record-progress', { requests: 60 }, state.revision);
    const ops = [{ command: 'authorize-round', data: { approvedBy: 'user', evidence: 'Go' } }];
    assert.throws(() => batchState(repo.statePath, [...ops, { command: 'set-writer', data: { writerState: 'bad' } }], state.revision), /Allowed:/);
    assert.equal(lines(repo).length, 1);
    batchState(repo.statePath, ops, state.revision);
    assert.equal(lines(repo).length, 2);
    assert.match(lines(repo)[1], /authorize-round:.*req 0\/60/);
  } finally { repo.cleanup(); }
});

test('partial progress inherits omitted totals through state CLI and checkpoint and rejects regressions', () => {
  const repo = createTempGitRepo();
  try {
    init(repo);
    const first = runCli(['state', 'record-progress', repo.statePath, '--rev', '0', '--data', '{"requests":20}']);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.json().budget.steps, 0);
    const second = runCli(['checkpoint', repo.statePath, '--rev', '1', '--data', '{"progress":{"steps":4}}']);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.json().budget.requests, '20/60');
    assert.equal(second.json().budget.steps, '4/12');
    const current = readTaskState(repo.statePath);
    const third = runCheckpoint(repo.statePath, { progress: { requests: 21 } }, current.revision);
    assert.equal(third.budget.steps, '4/12');
    for (const progress of [{ requests: 20 }, { steps: 3 }, { requests: -1 }, { steps: '5' }, { microFixAttempts: -1 }]) {
      const before = fs.readFileSync(repo.statePath, 'utf8');
      assert.throws(() => runCheckpoint(repo.statePath, { progress }, third.revision), /monotonic|nonnegative/);
      assert.equal(fs.readFileSync(repo.statePath, 'utf8'), before);
    }
    const unchanged = transition(readTaskState(repo.statePath), 'record-progress', {});
    assert.equal(unchanged.budget.requests, 21);
    assert.equal(unchanged.budget.steps, 4);
  } finally { repo.cleanup(); }
});

test('checkpoint reports independent parameter errors together before reads and locks', () => {
  const result = runCli(['checkpoint', path.join(path.sep, 'nonexistent-task', 'state.json'), '--rev', '0', '--data', JSON.stringify({
    writerState: 'foo', phase: 'bogus', syncCandidate: 'yes', review: { module: 'core', status: 'bad', evidence: 7 },
    effects: [{ id: 'push', kind: 'push', status: 'bad', evidence: 'receipt', bindCandidate: 'yes' }, null],
    progress: { requests: '20', steps: -1 }, pause: { reason: 4 },
  })]);
  assert.equal(result.status, 1);
  for (const text of ['Invalid writerState "foo". Allowed: idle, writing, stopped.', 'Invalid phase "bogus". Allowed:', 'review.status', 'effect.status', 'requests', 'steps', 'pause.reason', 'syncCandidate', 'bindCandidate']) assert.ok(result.stderr.includes(text), result.stderr);
  assert.doesNotMatch(result.stderr, /ENOENT|EEXIST/);
});

test('checkpoint rejects all malformed fields before a held state lock, with no writes', () => {
  const repo = createTempGitRepo();
  try {
    init(repo);
    const before = fs.readFileSync(repo.statePath, 'utf8');
    const log = fs.readFileSync(timelinePath(repo), 'utf8');
    fs.writeFileSync(`${repo.statePath}.lock`, 'occupied');
    const cases = [
      { writerState: null }, { phase: 4 }, { review: [] }, { effects: {} }, { progress: [] },
      { review: { module: 'core', status: 'approved', evidence: 'ok', reviewerRequests: -1 } },
      { review: { module: 'core', status: 'approved', evidence: 'ok', countAttempt: 'false' } },
      { effects: [{ id: 'x', kind: 'push', status: 'pending', evidence: 'ok', extra: true }] },
      { progress: { requests: 1, extra: 0 } }, { progress: { requests: 1.5 } },
      { evidence: [null] }, { pause: { reason: 'Wait', choices: 'No' } }, { owner: 7 },
      { complete: false }, { currentCard: '' }, { nextAction: [] }, { prepareHandoff: { session: 7 } },
      { progress: { requests: 1 }, pack: 'must not write', writerState: 'bad' },
    ];
    for (const payload of cases) {
      assert.throws(() => runCheckpoint(repo.statePath, payload, 0), error => /Invalid checkpoint payload/.test(error.message) && !/EEXIST/.test(error.message));
      assert.equal(fs.readFileSync(repo.statePath, 'utf8'), before);
      assert.equal(fs.readFileSync(timelinePath(repo), 'utf8'), log);
      assert.equal(fs.existsSync(path.join(path.dirname(repo.statePath), 'resume-pack.md')), false);
      assert.equal(fs.readFileSync(`${repo.statePath}.lock`, 'utf8'), 'occupied');
    }
    // State-dependent failures are rehearsed before taking the lock, too.
    assert.throws(() => runCheckpoint(repo.statePath, { progress: { requests: 0 }, complete: true, phase: 'review', review: { module: 'core', status: 'approved', evidence: 'ok', head: 'a'.repeat(40) } }, 0), /exact current candidate/);
  } finally { repo.cleanup(); }
});

for (const [command, data, label, values] of [
  ['set-writer', { writerState: 'foo' }, 'writerState', 'idle, writing, stopped'],
  ['set-phase', { phase: 'foo' }, 'phase', 'brief-pending, active, review, paused, completed, merged, stopped'],
  ['record-review', { module: 'core', status: 'foo' }, 'review.status', 'pending, blocked, approved'],
  ['record-effect', { id: 'push', status: 'foo' }, 'effect.status', 'pending, done, unknown, cancelled'],
]) {
  test(`state CLI ${label} errors list allowed enum values`, () => {
    const repo = createTempGitRepo();
    try {
      init(repo);
      const result = runCli(['state', command, repo.statePath, '--rev', '0', '--data', JSON.stringify(data)]);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(`Invalid ${label} "foo". Allowed: ${values}.`), result.stderr);
    } finally { repo.cleanup(); }
  });
}

test('deliveryGate errors list values in brief CLI, policy and init', () => {
  const allowed = 'Allowed: local-candidate, patch, pr, merge.';
  const result = runCli(['brief', 'assess', '--request', 'Fix src.js', '--gate', 'foo']);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(allowed), result.stderr);
  assert.throws(() => validatePolicy({ delivery: { defaultGate: 'foo' } }), error => error.message.includes(allowed));
  const repo = createTempGitRepo();
  try {
    const state = init(repo);
    state.brief.deliveryGate = 'foo';
    assert.throws(() => compactStateSummary(state), error => error.message.includes(allowed));
    for (const [key, value] of [['writerState', 'bad'], ['phase', 'bad']]) {
      const invalid = { ...readTaskState(repo.statePath), [key]: value };
      assert.throws(() => compactStateSummary(invalid), /Allowed:/);
    }
  } finally { repo.cleanup(); }
});

for (const maxRequests of [20, 60, 80, 101]) {
  test(`budget reserve inclusive request threshold with maxRequests=${maxRequests}`, () => {
    const repo = createTempGitRepo();
    try {
      const state = init(repo, { maxRequests });
      const threshold = Math.max(8, Math.ceil(maxRequests * 0.15));
      const outside = transition(state, 'record-progress', { requests: maxRequests - threshold - 1 });
      assert.equal(compactStateSummary(outside).budgetWarning, undefined);
      const inside = transition(outside, 'record-progress', { requests: maxRequests - threshold });
      const warning = compactStateSummary(inside).budgetWarning;
      assert.equal(warning.remainingRequests, threshold);
      assert.equal(warning.remainingSteps, 12);
      assert.match(warning.message, /clean paused checkpoint.*long tests.*independent review/);
      const receipt = runCheckpoint(repo.statePath, { progress: { requests: maxRequests - threshold } }, 0);
      assert.deepEqual(receipt.budgetWarning, warning);
    } finally { repo.cleanup(); }
  });
}

test('budget reserve step threshold, exhausted/paused states and terminal exclusion', () => {
  const repo = createTempGitRepo();
  try {
    const state = init(repo);
    const threeLeft = transition(state, 'record-progress', { steps: 9 });
    assert.equal(compactStateSummary(threeLeft).budgetWarning, undefined);
    const twoLeft = transition(threeLeft, 'record-progress', { steps: 10 });
    assert.equal(compactStateSummary(twoLeft).budgetWarning.remainingSteps, 2);
    const exhausted = transition(twoLeft, 'record-progress', { steps: 12 });
    assert.equal(exhausted.phase, 'paused');
    assert.equal(compactStateSummary(exhausted).budgetWarning.remainingSteps, 0);
    for (const phase of ['completed', 'merged', 'stopped']) {
      const terminal = { ...structuredClone(twoLeft), phase, writerState: 'stopped' };
      if (phase === 'merged') {
        const { head, digest } = terminal.candidate;
        terminal.reviewed.core = { status: 'approved', head, digest, evidence: 'Pass' };
        terminal.merged.core = { head, digest };
      }
      assert.equal(compactStateSummary(terminal).budgetWarning, undefined);
    }
    const tiny = init({ ...repo, statePath: path.join(path.dirname(repo.statePath), '..', 'small', 'state.json') }, { maxRequests: 8, maxSteps: 2 });
    assert.ok(compactStateSummary(tiny).budgetWarning);
  } finally { repo.cleanup(); }
});
