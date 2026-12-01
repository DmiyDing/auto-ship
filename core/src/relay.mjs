import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { computeCandidate } from './candidate.mjs';
import {
  SCHEMA_VERSION,
  SESSION_ID_PATTERN,
  SHA256_PATTERN,
  TERMINAL_PHASES,
} from './defaults.mjs';
import { handoff } from './handoff.mjs';
import { assertAllowedKeys, isNonEmptyText, parseUniqueJSON, requireThat } from './json.mjs';
import { writeResumePack } from './pack.mjs';
import { resolvePolicy } from './policy.mjs';
import { assertCanonicalStatePath, readTaskState, TASK_ID_PATTERN, validateState } from './state.mjs';

export const MAX_RELAY_BUNDLE_BYTES = 3_072;
export const RELAY_BUNDLE_KIND = 'auto-ship-relay-bundle';
export const RELAY_BUNDLE_VERSION = 1;

const IGNORED_DOT_ROOTS = new Set(['.git', '.github', '.agents', '.vscode', '.idea']);

function computeBundleDigest(payloadWithoutDigest) {
  return createHash('sha256')
    .update('auto-ship-relay-bundle-v1\0')
    .update(JSON.stringify(payloadWithoutDigest))
    .digest('hex');
}

function writeAtomicFile(destination, content) {
  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(parent, '.auto-ship-relay-'));
  try {
    const tmp = path.join(tmpDir, path.basename(destination));
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    const fd = fs.openSync(tmp, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, destination);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function createRecordExclusive(destination, value) {
  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(parent, '.auto-ship-claim-'));
  try {
    const src = path.join(tmpDir, 'record.json');
    fs.writeFileSync(src, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    const fd = fs.openSync(src, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.linkSync(src, destination);
      return true;
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      throw error;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function defaultResumePackMarkdown(state, taskId) {
  return [
    `# Relay Pack: ${taskId}`,
    `- Goal: ${state.brief.goal}`,
    `- Gate: ${state.brief.deliveryGate}`,
    `- Candidate: head=${state.candidate.head} dirty=${state.candidate.dirty} digest=${state.candidate.digest}`,
    `- Next: ${state.nextAction}`,
  ].join('\n') + '\n';
}

// Scan non-canonical hidden dot-directories (up to depth 3) for residual legacy
// state.json files so `relay import` prompts the user instead of silently mixing.
export function findLegacyStateFiles(repoRoot, canonicalStateDir) {
  const realRoot = fs.realpathSync(repoRoot);
  const canonicalTop = canonicalStateDir.split('/')[0];
  const found = [];

  let topEntries;
  try {
    topEntries = fs.readdirSync(realRoot, { withFileTypes: true });
  } catch {
    return found;
  }

  function walk(absDir, relDir, depth) {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const childRel = `${relDir}/${entry.name}`;
      const childAbs = path.join(absDir, entry.name);
      if (entry.isFile() && entry.name === 'state.json') {
        found.push(childRel);
      } else if (entry.isDirectory() && depth < 3) {
        walk(childAbs, childRel, depth + 1);
      }
    }
  }

  for (const entry of topEntries) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith('.')) continue;
    if (IGNORED_DOT_ROOTS.has(entry.name) || entry.name === canonicalTop) continue;
    walk(path.join(realRoot, entry.name), entry.name, 1);
  }
  return found.sort();
}

export function relayExport(statePath, { session, outPath } = {}) {
  requireThat(
    typeof session === 'string' && SESSION_ID_PATTERN.test(session),
    'relay export requires a valid --session ID (e.g. codex:thread-1).',
  );
  const preState = readTaskState(statePath);
  const { taskId, canonicalStatePath } = assertCanonicalStatePath(
    statePath,
    preState.checkout,
    preState.stateDir,
  );
  requireThat(
    !TERMINAL_PHASES.has(preState.phase) && preState.phase !== 'brief-pending',
    `Cannot export relay bundle from phase "${preState.phase}".`,
  );
  requireThat(
    preState.writerState !== 'writing',
    'Original writer must stop writing (writerState idle or stopped) before relay export.',
  );

  // Ensure a compact resume-pack.md exists so handoff prepare binds it cleanly
  const packPath = path.join(path.dirname(canonicalStatePath), 'resume-pack.md');
  if (!fs.existsSync(packPath)) {
    writeResumePack(canonicalStatePath, defaultResumePackMarkdown(preState, taskId));
  }

  const prepared = handoff('prepare', canonicalStatePath, { session });
  if (prepared.status === 'blocked') {
    return {
      status: 'blocked',
      mayDispatch: false,
      reason: prepared.reason,
      statePath: canonicalStatePath,
    };
  }

  const state = readTaskState(canonicalStatePath);
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    bundleVersion: RELAY_BUNDLE_VERSION,
    kind: RELAY_BUNDLE_KIND,
    exportedAt: new Date().toISOString(),
    taskId,
    handoffId: prepared.id,
    sourceSessionId: session,
    baseSha: state.baseSha,
    candidate: state.candidate,
    brief: state.brief,
    phase: state.phase,
    currentCard: state.currentCard,
    nextAction: state.nextAction,
    requireReview: state.requireReview,
    reviewed: state.reviewed,
    merged: state.merged,
    effects: state.effects,
    evidence: state.evidence,
    scopeDecisions: state.scopeDecisions,
    ...(state.pendingDecision ? { pendingDecision: state.pendingDecision } : {}),
    budget: state.budget,
  };

  const bundleDigest = computeBundleDigest(payload);
  const bundle = { ...payload, bundleDigest };
  const serialized = JSON.stringify(bundle);
  const bytes = Buffer.byteLength(serialized, 'utf8');
  requireThat(
    bytes <= MAX_RELAY_BUNDLE_BYTES,
    `Relay bundle exceeds ${MAX_RELAY_BUNDLE_BYTES} UTF-8 bytes (${bytes} bytes). Keep evidence values as compact receipt pointers rather than raw logs or source diffs.`,
  );

  if (outPath) {
    writeAtomicFile(path.resolve(outPath), serialized + '\n');
  }

  return {
    status: 'exported',
    bytes,
    limit: MAX_RELAY_BUNDLE_BYTES,
    outPath: outPath ? path.resolve(outPath) : null,
    bundle,
  };
}

export function validateRelayBundle(rawBundle) {
  assertAllowedKeys(
    rawBundle,
    [
      'schemaVersion',
      'bundleVersion',
      'kind',
      'exportedAt',
      'taskId',
      'handoffId',
      'sourceSessionId',
      'baseSha',
      'candidate',
      'brief',
      'phase',
      'currentCard',
      'nextAction',
      'requireReview',
      'reviewed',
      'merged',
      'effects',
      'evidence',
      'scopeDecisions',
      'pendingDecision',
      'budget',
      'bundleDigest',
    ],
    'relay bundle',
  );
  requireThat(rawBundle.kind === RELAY_BUNDLE_KIND, `Invalid relay bundle kind: ${rawBundle.kind}`);
  requireThat(rawBundle.schemaVersion === SCHEMA_VERSION, `Unsupported relay schemaVersion: ${rawBundle.schemaVersion}`);
  requireThat(rawBundle.bundleVersion === RELAY_BUNDLE_VERSION, `Unsupported bundleVersion: ${rawBundle.bundleVersion}`);
  requireThat(isNonEmptyText(rawBundle.taskId) && TASK_ID_PATTERN.test(rawBundle.taskId), 'Invalid bundle.taskId.');
  requireThat(SHA256_PATTERN.test(rawBundle.handoffId ?? ''), 'Invalid bundle.handoffId.');
  requireThat(SESSION_ID_PATTERN.test(rawBundle.sourceSessionId ?? ''), 'Invalid bundle.sourceSessionId.');
  requireThat(SHA256_PATTERN.test(rawBundle.bundleDigest ?? ''), 'Invalid bundle.bundleDigest.');

  const { bundleDigest, ...payload } = rawBundle;
  const expected = computeBundleDigest(payload);
  requireThat(
    bundleDigest === expected,
    'Relay bundle integrity check failed (bundleDigest mismatch). The bundle may be truncated or tampered with.',
  );
  return rawBundle;
}

export function relayImport(
  bundleInput,
  {
    cwd = process.cwd(),
    session,
    taskId,
    ignoreLegacy = false,
  } = {},
) {
  requireThat(
    typeof session === 'string' && SESSION_ID_PATTERN.test(session),
    'relay import requires a valid --session ID (e.g. antigravity:conv-1).',
  );
  const rawBundle =
    typeof bundleInput === 'string' ? parseUniqueJSON(bundleInput) : structuredClone(bundleInput);
  const bundle = validateRelayBundle(rawBundle);

  requireThat(
    session !== bundle.sourceSessionId,
    'Successor session ID must differ from bundle.sourceSessionId.',
  );

  const effectiveTaskId = taskId ?? bundle.taskId;
  requireThat(
    TASK_ID_PATTERN.test(effectiveTaskId),
    `Invalid taskId "${effectiveTaskId}".`,
  );

  const resolved = resolvePolicy(cwd);
  const { repoRoot, policy } = resolved;

  // Detect residual legacy state.json in foreign hidden directories (e.g. legacy tools)
  const legacyPaths = findLegacyStateFiles(repoRoot, policy.stateDir);
  if (legacyPaths.length > 0 && !ignoreLegacy) {
    const err = new Error(
      `Detected residual legacy state file(s) outside "${policy.stateDir}": ${legacyPaths.join(', ')}. ` +
        `Refusing to silently mix legacy state. Re-run with --ignore-legacy to import cleanly into "${policy.stateDir}/${effectiveTaskId}/state.json", or migrate/archive the legacy state explicitly first.`,
    );
    err.code = 'LEGACY_STATE_DETECTED';
    err.legacyPaths = legacyPaths;
    throw err;
  }

  // Verify live target checkout candidate matches exported HEAD + dirty digest
  const live = computeCandidate(repoRoot, { stateDir: policy.stateDir });
  requireThat(
    live.head === bundle.candidate.head && live.digest === bundle.candidate.digest,
    `Target checkout candidate mismatch. Expected head=${bundle.candidate.head} digest=${bundle.candidate.digest}, ` +
      `actual head=${live.head} digest=${live.digest}. Sync git commit/patch to match the exported candidate before importing.`,
  );

  const taskDir = path.join(repoRoot, ...policy.stateDir.split('/'), effectiveTaskId);
  const statePath = path.join(taskDir, 'state.json');
  assertCanonicalStatePath(statePath, repoRoot, policy.stateDir);

  const offerPath = path.join(taskDir, `handoff-${bundle.handoffId}.offer.json`);
  const claimPath = path.join(taskDir, `handoff-${bundle.handoffId}.claim.json`);

  // Atomic single-winner claim lock via hard link BEFORE writing imported state
  const createdClaim = createRecordExclusive(claimPath, {
    schemaVersion: SCHEMA_VERSION,
    id: bundle.handoffId,
    successorSessionId: session,
  });
  if (!createdClaim) {
    const existingClaim = parseUniqueJSON(fs.readFileSync(claimPath, 'utf8'));
    if (existingClaim.successorSessionId !== session) {
      throw new Error(`A different session (${existingClaim.successorSessionId}) already claimed this relay bundle.`);
    }
    const existingState = readTaskState(statePath);
    return {
      status: 'already-claimed',
      statePath,
      taskId: effectiveTaskId,
      handoffId: bundle.handoffId,
      owner: existingState.owner,
      checkout: repoRoot,
      candidate: existingState.candidate,
      inheritedBudget: existingState.budget,
      legacyIgnored: legacyPaths,
    };
  }

  const evidence = structuredClone(bundle.evidence);
  const claimEvidenceKey = `handoff-claim:${bundle.handoffId}`;
  if (!Object.hasOwn(evidence, claimEvidenceKey)) {
    evidence[claimEvidenceKey] = {
      owner: session,
      handoffId: bundle.handoffId,
      importedFrom: bundle.sourceSessionId,
    };
  }

  const importedState = validateState({
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    goal: bundle.brief.goal,
    checkout: repoRoot,
    stateDir: policy.stateDir,
    baseSha: bundle.baseSha,
    candidate: { head: live.head, dirty: live.dirty, digest: live.digest },
    brief: bundle.brief,
    phase: bundle.phase,
    writerState: 'idle',
    owner: session,
    currentCard: bundle.currentCard,
    nextAction: bundle.nextAction,
    requireReview: bundle.requireReview,
    reviewed: bundle.reviewed,
    merged: bundle.merged,
    effects: bundle.effects,
    evidence,
    ...(bundle.pendingDecision ? { pendingDecision: bundle.pendingDecision } : {}),
    decisionHistory: [
      {
        kind: 'relay-import',
        handoffId: bundle.handoffId,
        sourceSessionId: bundle.sourceSessionId,
        importedBy: session,
      },
    ],
    scopeDecisions: bundle.scopeDecisions,
    budget: bundle.budget,
  });

  writeAtomicFile(
    offerPath,
    JSON.stringify(
      {
        schemaVersion: SCHEMA_VERSION,
        id: bundle.handoffId,
        checkout: repoRoot,
        head: live.head,
        digest: live.digest,
        dirty: live.dirty,
        sourceSessionId: bundle.sourceSessionId,
      },
      null,
      2,
    ) + '\n',
  );
  writeAtomicFile(statePath, JSON.stringify(importedState, null, 2) + '\n');
  writeResumePack(statePath, defaultResumePackMarkdown(importedState, effectiveTaskId));

  return {
    status: 'imported',
    statePath,
    taskId: effectiveTaskId,
    handoffId: bundle.handoffId,
    owner: session,
    checkout: repoRoot,
    candidate: importedState.candidate,
    inheritedBudget: importedState.budget,
    legacyIgnored: legacyPaths,
  };
}
