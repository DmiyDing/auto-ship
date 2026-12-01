import fs from 'node:fs';
import path from 'node:path';
import { validateCheckpointPayload } from './checkpoint-validation.mjs';
import { appendTimeline } from './timeline.mjs';
import { computeCandidate } from './candidate.mjs';
import {
  SESSION_ID_PATTERN,
  TERMINAL_PHASES,
} from './defaults.mjs';
import { handoff } from './handoff.mjs';
import { assertAllowedKeys, isNonEmptyText, isNonNegativeInt, isPlainObject, requireThat } from './json.mjs';
import { writeResumePack } from './pack.mjs';
import { batchState, compactStateSummary, readTaskState, transition, withStateLock } from './state.mjs';

/**
 * One-shot milestone checkpoint command.
 * Pre-validates all inputs (including pack byte bounds and handoff preconditions)
 * and entry CAS revision before mutating state.json. State transitions execute
 * atomically via batchState(); resume-pack write and handoff prepare follow
 * with revision verification and return a compact summary receipt.
 */
export function runCheckpoint(statePath, payload, expectedRevision) {
  validateCheckpointPayload(payload);
  // 1. Always enforce entry CAS revision — including pack-only / handoff-only calls.
  const current = readTaskState(statePath);
  requireThat(
    isNonNegativeInt(expectedRevision) && current.revision === expectedRevision,
    `Revision conflict: expected ${expectedRevision}, actual ${current.revision}. Reread before mutating.`,
  );

  // 2. Pre-validate pack & prepareHandoff arguments and combinations BEFORE any state write.
  if (payload.prepareHandoff !== undefined) {
    requireThat(isPlainObject(payload.prepareHandoff), 'checkpoint.prepareHandoff must be { session }.');
    assertAllowedKeys(payload.prepareHandoff, ['session'], 'checkpoint.prepareHandoff');
    requireThat(
      typeof payload.prepareHandoff.session === 'string' &&
        SESSION_ID_PATTERN.test(payload.prepareHandoff.session),
      'checkpoint.prepareHandoff.session requires a valid session ID (e.g. codex:thread-1).',
    );
    requireThat(
      payload.complete === undefined,
      'Cannot combine checkpoint.complete with checkpoint.prepareHandoff; terminal tasks cannot prepare a handoff.',
    );
    const targetPhase = payload.pause !== undefined ? 'paused' : (payload.phase ?? current.phase);
    requireThat(
      !TERMINAL_PHASES.has(targetPhase) && targetPhase !== 'brief-pending',
      `Cannot prepare handoff from phase "${targetPhase}".`,
    );
    const targetWriterState =
      payload.pause !== undefined ? 'stopped' : (payload.writerState ?? current.writerState);
    requireThat(
      targetWriterState !== 'writing',
      'Original writer must stop writing (writerState idle or stopped) before preparing a handoff.',
    );
    const packPath = path.join(path.dirname(fs.realpathSync(statePath)), 'resume-pack.md');
    requireThat(
      payload.pack !== undefined || fs.existsSync(packPath),
      'checkpoint.prepareHandoff requires checkpoint.pack or an existing resume-pack.md.',
    );
  }

  const doSync = payload.syncCandidate !== false;
  const live = doSync ? computeCandidate(current.checkout, { stateDir: current.stateDir }) : null;
  const effectiveCandidate = live
    ? { head: live.head, dirty: live.dirty, digest: live.digest }
    : current.candidate;

  const ops = [];

  if (payload.confirmBrief !== undefined) {
    requireThat(isPlainObject(payload.confirmBrief), 'checkpoint.confirmBrief must be an object.');
    ops.push({ command: 'confirm-brief', data: payload.confirmBrief });
  }

  if (payload.resumePaused !== undefined) {
    requireThat(payload.resumePaused === true, 'checkpoint.resumePaused must be true when provided.');
    ops.push({ command: 'resume-paused', data: {} });
  }

  if (doSync) {
    ops.push({ command: 'sync-candidate', data: effectiveCandidate });
  }

  if (payload.evidence !== undefined) {
    requireThat(Array.isArray(payload.evidence), 'checkpoint.evidence must be an array of {id, value}.');
    for (const item of payload.evidence) {
      requireThat(isPlainObject(item), 'Each checkpoint.evidence entry must be an object.');
      ops.push({ command: 'record-evidence', data: item });
    }
  }

  if (payload.review !== undefined) {
    requireThat(isPlainObject(payload.review), 'checkpoint.review must be an object.');
    ops.push({
      command: 'record-review',
      data: {
        head: effectiveCandidate.head,
        digest: effectiveCandidate.digest,
        ...payload.review,
      },
    });
  }

  if (payload.effects !== undefined) {
    requireThat(Array.isArray(payload.effects), 'checkpoint.effects must be an array.');
    for (const rawEffect of payload.effects) {
      requireThat(isPlainObject(rawEffect), 'Each checkpoint.effects entry must be an object.');
      const { bindCandidate, ...rest } = rawEffect;
      const effectData = bindCandidate
        ? { head: effectiveCandidate.head, digest: effectiveCandidate.digest, ...rest }
        : rest;
      ops.push({ command: 'record-effect', data: effectData });
    }
  }

  if (
    payload.phase !== undefined ||
    payload.currentCard !== undefined ||
    payload.nextAction !== undefined ||
    payload.owner !== undefined
  ) {
    const phaseData = {
      phase: payload.phase ?? current.phase,
      ...(payload.writerState !== undefined ? { writerState: payload.writerState } : {}),
      ...(payload.owner !== undefined ? { owner: payload.owner } : {}),
      ...(payload.currentCard !== undefined ? { currentCard: payload.currentCard } : {}),
      ...(payload.nextAction !== undefined ? { nextAction: payload.nextAction } : {}),
    };
    ops.push({ command: 'set-phase', data: phaseData });
  } else if (payload.writerState !== undefined) {
    ops.push({ command: 'set-writer', data: { writerState: payload.writerState } });
  }

  if (payload.pause !== undefined) {
    requireThat(isPlainObject(payload.pause), 'checkpoint.pause must be an object.');
    assertAllowedKeys(payload.pause, ['reason', 'choices', 'subject'], 'checkpoint.pause');
    requireThat(isNonEmptyText(payload.pause.reason), 'checkpoint.pause.reason must be a non-empty string.');
    ops.push({
      command: 'set-decision',
      data: {
        reason: payload.pause.reason,
        choices: payload.pause.choices ?? ['继续执行并确认后续步骤', '保持暂停'],
        ...(payload.pause.subject !== undefined ? { subject: payload.pause.subject } : {}),
        pause: true,
      },
    });
  }

  if (payload.progress !== undefined) {
    requireThat(isPlainObject(payload.progress), 'checkpoint.progress must be an object.');
    ops.push({ command: 'record-progress', data: payload.progress });
  }

  if (payload.complete !== undefined) {
    requireThat(
      payload.complete === true || isPlainObject(payload.complete),
      'checkpoint.complete must be true or { summary }.',
    );
    ops.push({
      command: 'complete',
      data: payload.complete === true ? {} : payload.complete,
    });
  }

  requireThat(
    ops.length > 0 || payload.pack !== undefined || payload.prepareHandoff !== undefined,
    'checkpoint requires at least one state operation, pack, or prepareHandoff.',
  );

  // Rehearse every transition before touching locks; batchState repeats the
  // checks under CAS so concurrent changes cannot bypass state invariants.
  requireThat(ops.length <= 32, 'batch requires 1 to 32 operations.');
  let preview = current;
  for (const op of ops) preview = transition(preview, op.command, op.data);

  // 3. Commit all state mutations atomically under statePath.lock.
  let batchResult = null;
  let state = current;
  if (ops.length > 0) {
    batchResult = batchState(statePath, ops, expectedRevision);
    state = batchResult.state;
  }

  const expectedPostBatchRevision = state.revision;

  // 4. Write resume-pack.md under statePath.lock after verifying no concurrent state drift.
  let packReceipt = null;
  if (payload.pack !== undefined) {
    packReceipt = withStateLock(statePath, () => {
      const latest = readTaskState(statePath);
      requireThat(
        latest.revision === expectedPostBatchRevision,
        `Revision conflict before writing resume-pack.md: expected ${expectedPostBatchRevision}, actual ${latest.revision}.`,
      );
      return writeResumePack(statePath, payload.pack);
    });
  }

  // 5. Prepare handoff offer with locked CAS expectedRevision inside handoff('prepare').
  let handoffReceipt = null;
  if (payload.prepareHandoff !== undefined) {
    handoffReceipt = handoff('prepare', statePath, {
      session: payload.prepareHandoff.session,
      expectedRevision: expectedPostBatchRevision,
    });
    state = readTaskState(statePath);
  }

  const timelinePath = withStateLock(statePath, () => {
    const latest = readTaskState(statePath);
    requireThat(latest.revision === state.revision, 'Revision conflict before recording checkpoint timeline.');
    return appendTimeline(statePath, state, 'checkpoint');
  });

  return {
    timelinePath,
    startingRevision: batchResult ? batchResult.startingRevision : current.revision,
    appliedOps: batchResult ? batchResult.appliedCount : 0,
    ...compactStateSummary(state),
    ...(packReceipt ? { pack: packReceipt } : {}),
    ...(handoffReceipt ? { handoff: handoffReceipt } : {}),
  };
}
