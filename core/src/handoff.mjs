import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { computeCandidate } from './candidate.mjs';
import { SCHEMA_VERSION, SESSION_ID_PATTERN, SHA256_PATTERN, TERMINAL_PHASES } from './defaults.mjs';
import { parseUniqueJSON, isNonNegativeInt, requireThat } from './json.mjs';
import { readResumePack } from './pack.mjs';
import { compactStateSummary, readTaskState, updateState, withStateLock } from './state.mjs';
import { appendTimeline } from './timeline.mjs';
import { canonicalPath, sameCanonicalPath, isWithin } from './workspace.mjs';

function readRecord(file) {
  try {
    requireThat(fs.lstatSync(file).isFile(), 'Handoff record must be a regular file.');
    const record = parseUniqueJSON(fs.readFileSync(file, 'utf8'));
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error('Invalid handoff record. Reconcile before continuing.');
    }
    return record;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Publish fully written records atomically without overwriting a concurrent winner.
function createRecordAtomic(file, value) {
  const tempDir = fs.mkdtempSync(path.join(path.dirname(file), '.handoff-'));
  try {
    const source = path.join(tempDir, 'record.json');
    fs.writeFileSync(source, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    const fd = fs.openSync(source, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.linkSync(source, file);
      return true;
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      throw error;
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function inspectCheckpoint(statePath) {
  const directory = path.dirname(statePath);
  const packPath = path.join(directory, 'resume-pack.md');
  for (const file of [statePath, packPath]) {
    requireThat(fs.lstatSync(file).isFile(), 'Checkpoint files must be regular files in the state directory.');
  }
  const stateBytes = fs.readFileSync(statePath);
  const state = readTaskState(statePath);
  const packBytes = readResumePack(directory);

  const checkout = canonicalPath(state.checkout);
  requireThat(
    isWithin(checkout, directory) && !sameCanonicalPath(directory, checkout),
    'The task state directory must reside strictly inside the recorded checkout.',
  );

  const live = computeCandidate(checkout, { stateDir: state.stateDir });
  requireThat(
    live.head === state.candidate.head && live.digest === state.candidate.digest,
    'Live checkout candidate (HEAD or dirty files) changed. Run sync-candidate before handoff.',
  );

  const id = createHash('sha256')
    .update('auto-ship-handoff-v1\0')
    .update(statePath)
    .update('\0')
    .update(stateBytes)
    .update('\0')
    .update(packBytes)
    .update('\0')
    .update(live.head)
    .update('\0')
    .update(live.digest)
    .digest('hex');

  return {
    id,
    checkout,
    head: live.head,
    digest: live.digest,
    dirty: live.dirty,
    state,
  };
}

export function handoff(command, statePath, options = {}) {
  requireThat(
    typeof statePath === 'string' && path.isAbsolute(statePath) && path.basename(statePath) === 'state.json',
    'Supply the absolute path to state.json.',
  );
  const canonicalDir = canonicalPath(path.dirname(statePath));
  const canonicalStatePath = path.join(canonicalDir, 'state.json');

  if (command === 'prepare') {
    return withStateLock(
      `${canonicalStatePath}.handoff-prepare`,
      () => {
        const receipt = handoffCore(command, canonicalStatePath, options);
        const state = readTaskState(canonicalStatePath);
        return { ...receipt, timelinePath: appendTimeline(canonicalStatePath, state, 'handoff prepare') };
      },
      { waitMs: 2_000 },
    );
  }
  const receipt = handoffCore(command, canonicalStatePath, options);
  if (command !== 'claim') return receipt;
  const state = readTaskState(canonicalStatePath);
  const timelinePath = appendTimeline(canonicalStatePath, state, 'handoff claim');
  return {
    ...receipt,
    displayBanner: compactStateSummary(state).displayBanner,
    timelinePath,
    handoverBanner: receipt.handoverBanner ?? makeHandoverBanner(state, receipt),
  };
}

export function makeHandoverBanner(state, receipt) {
  return {
    sourceSessionId: receipt.sourceSessionId,
    successorSessionId: receipt.successorSessionId,
    head: receipt.head,
    digest: receipt.digest,
    approvedModules: Object.entries(state.reviewed)
      .filter(([, review]) => review.status === 'approved' && review.head === receipt.head && review.digest === receipt.digest)
      .map(([module]) => module),
    nextAction: state.nextAction,
  };
}

function handoffCore(command, statePath, { id, session, expectedRevision } = {}) {
  requireThat(
    ['prepare', 'claim', 'status'].includes(command),
    'Handoff command must be prepare, claim, or status.',
  );
  if (expectedRevision !== undefined) {
    requireThat(
      command === 'prepare' && isNonNegativeInt(expectedRevision),
      'expectedRevision is only supported on prepare and must be a nonnegative integer.',
    );
  }
  if (command !== 'status') {
    requireThat(
      typeof session === 'string' && SESSION_ID_PATTERN.test(session),
      'prepare and claim require a valid --session ID (e.g. codex:thread-1).',
    );
  } else {
    requireThat(session === undefined, 'status does not accept --session.');
  }
  if (command === 'prepare') {
    requireThat(id === undefined, 'prepare does not accept --id.');
  } else {
    requireThat(typeof id === 'string' && SHA256_PATTERN.test(id), `${command} requires a valid 64-hex --id.`);
  }

  const directory = path.dirname(statePath);

  if (command === 'prepare') {
    let checkpoint = inspectCheckpoint(statePath);
    const { state } = checkpoint;
    if (expectedRevision !== undefined) {
      requireThat(
        state.revision === expectedRevision,
        `Revision conflict: expected ${expectedRevision}, actual ${state.revision}. Reread before preparing handoff.`,
      );
    }
    requireThat(
      !TERMINAL_PHASES.has(state.phase) && state.phase !== 'brief-pending',
      `Cannot prepare handoff from phase "${state.phase}".`,
    );
    requireThat(
      state.writerState !== 'writing',
      'Original writer must stop writing (writerState idle or stopped) before preparing a handoff.',
    );

    const priorOfferPath = path.join(directory, `handoff-${checkpoint.id}.offer.json`);
    if (!fs.existsSync(priorOfferPath)) {
      if (state.phase === 'paused') {
        return {
          status: 'blocked',
          mayDispatch: false,
          reason: state.pendingDecision?.reason ?? 'paused',
          statePath,
        };
      }
      const next = updateState(
        statePath,
        'reserve-hop',
        { reservation: checkpoint.id },
        expectedRevision ?? state.revision,
      );
      if (next.phase === 'paused') {
        return {
          status: 'blocked',
          mayDispatch: false,
          reason: next.pendingDecision.reason,
          statePath,
        };
      }
      checkpoint = inspectCheckpoint(statePath);
    }

    const offerId = checkpoint.id;
    const offerPath = path.join(directory, `handoff-${offerId}.offer.json`);
    const claimPath = path.join(directory, `handoff-${offerId}.claim.json`);
    const offerRecord = {
      schemaVersion: SCHEMA_VERSION,
      id: offerId,
      checkout: checkpoint.checkout,
      head: checkpoint.head,
      digest: checkpoint.digest,
      dirty: checkpoint.dirty,
      sourceSessionId: session,
    };

    if (createRecordAtomic(offerPath, offerRecord)) {
      return { status: 'prepared', mayDispatch: true, ...offerRecord, statePath };
    }

    const existingOffer = readRecord(offerPath);
    const existingClaim = readRecord(claimPath);
    return {
      status: existingClaim ? 'claimed' : 'pending',
      mayDispatch: false,
      ...existingOffer,
      successorSessionId: existingClaim?.successorSessionId ?? null,
      statePath,
    };
  }

  const offerPath = path.join(directory, `handoff-${id}.offer.json`);
  const claimPath = path.join(directory, `handoff-${id}.claim.json`);
  const offer = readRecord(offerPath);
  requireThat(offer !== null, 'No handoff offer found for this ID.');
  requireThat(
    offer.schemaVersion === SCHEMA_VERSION &&
      offer.id === id &&
      typeof offer.sourceSessionId === 'string' &&
      SESSION_ID_PATTERN.test(offer.sourceSessionId),
    'Invalid handoff offer record.',
  );

  if (command === 'status') {
    const claim = readRecord(claimPath);
    if (claim) {
      requireThat(
        claim.schemaVersion === SCHEMA_VERSION &&
          claim.id === id &&
          typeof claim.successorSessionId === 'string' &&
          SESSION_ID_PATTERN.test(claim.successorSessionId) &&
          claim.successorSessionId !== offer.sourceSessionId,
        'Invalid handoff claim record.',
      );
    }
    return {
      status: claim ? 'claimed' : 'pending',
      mayDispatch: false,
      ...offer,
      successorSessionId: claim?.successorSessionId ?? null,
      statePath,
    };
  }

  // command === 'claim'
  requireThat(session !== offer.sourceSessionId, 'A successor must have a different session ID from the sender.');

  // Fast-path check if already claimed (handles concurrent winner that already updated state.json)
  const existingClaim = readRecord(claimPath);
  if (existingClaim) {
    requireThat(
      existingClaim.schemaVersion === SCHEMA_VERSION &&
        existingClaim.id === id &&
        typeof existingClaim.successorSessionId === 'string' &&
        SESSION_ID_PATTERN.test(existingClaim.successorSessionId) &&
        existingClaim.successorSessionId !== offer.sourceSessionId,
      'Invalid handoff claim record.',
    );
    if (existingClaim.successorSessionId !== session) {
      throw new Error('A different session already claimed this handoff.');
    }
    return {
      status: 'claimed',
      mayDispatch: false,
      ...offer,
      successorSessionId: session,
      ...(existingClaim.handoverBanner ? { handoverBanner: existingClaim.handoverBanner } : {}),
      statePath,
    };
  }

  // Verify live candidate, state.json, and resume-pack.md still match the exact prepared offer
  const checkpoint = inspectCheckpoint(statePath);
  requireThat(checkpoint.id === id, 'The checkpoint or candidate changed after preparation.');

  const created = createRecordAtomic(claimPath, {
    schemaVersion: SCHEMA_VERSION,
    id,
    successorSessionId: session,
    stateRevision: checkpoint.state.revision + 1,
    handoverBanner: makeHandoverBanner(checkpoint.state, { ...offer, successorSessionId: session }),
  });

  const winningClaim = readRecord(claimPath);
  requireThat(
    winningClaim &&
      winningClaim.schemaVersion === SCHEMA_VERSION &&
      winningClaim.id === id &&
      typeof winningClaim.successorSessionId === 'string' &&
      SESSION_ID_PATTERN.test(winningClaim.successorSessionId) &&
      winningClaim.successorSessionId !== offer.sourceSessionId,
    'Invalid handoff claim record.',
  );

  if (!created || winningClaim.successorSessionId !== session) {
    throw new Error('A different session already claimed this handoff.');
  }

  // Sole winner transfers ownership in state.json without touching any budget counter
  const updated = updateState(
    statePath,
    'transfer-owner',
    { owner: session, handoffId: id },
    checkpoint.state.revision,
  );

  return {
    status: 'claimed',
    mayDispatch: false,
    ...offer,
    successorSessionId: session,
    stateRevision: updated.revision,
    handoverBanner: winningClaim.handoverBanner,
    statePath,
  };
}
