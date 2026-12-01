import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_VERSION, SESSION_ID_PATTERN } from './defaults.mjs';
import {
  assertAllowedKeys,
  isNonEmptyText,
  isPlainObject,
  parseUniqueJSON,
  requireThat,
} from './json.mjs';
import { validatePolicy } from './policy.mjs';
import { MAX_RELAY_BUNDLE_BYTES, validateRelayBundle } from './relay.mjs';

export const HOOK_EVENTS = Object.freeze([
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'BeforeHandoff',
  'BeforeComplete',
]);

export const HOOK_EXIT_CODES = Object.freeze({
  ALLOW: 0,
  ERROR: 1,
  BLOCK: 2,
});

// 1. RelayTransport contract (Open Core local reference + Pro Cloud Relay plug-in point).
// Any transport MUST transmit only validated <=3KB zero-source relay bundles.
export function assertRelayTransport(transport) {
  requireThat(isPlainObject(transport), 'RelayTransport must be an object.');
  requireThat(isNonEmptyText(transport.name), 'RelayTransport requires a non-empty name.');
  for (const method of ['push', 'pull', 'ack']) {
    requireThat(
      typeof transport[method] === 'function',
      `RelayTransport "${transport.name}" must implement ${method}().`,
    );
  }
  return transport;
}

export function createLocalFileRelayTransport(directory) {
  requireThat(isNonEmptyText(directory), 'LocalFileRelayTransport requires a directory path.');
  const root = path.resolve(directory);

  const fileFor = relayId => {
    requireThat(/^[a-f0-9]{64}$/.test(relayId ?? ''), 'relayId must be a 64-char hex bundleDigest.');
    return path.join(root, `relay-${relayId}.json`);
  };

  return assertRelayTransport({
    name: 'local-file',
    async push(bundle) {
      const validated = validateRelayBundle(bundle);
      const serialized = JSON.stringify(validated);
      const bytes = Buffer.byteLength(serialized, 'utf8');
      requireThat(
        bytes <= MAX_RELAY_BUNDLE_BYTES,
        `RelayTransport refuses bundles exceeding ${MAX_RELAY_BUNDLE_BYTES} UTF-8 bytes.`,
      );
      fs.mkdirSync(root, { recursive: true });
      const dest = fileFor(validated.bundleDigest);
      const tmp = path.join(root, `.relay-${validated.bundleDigest}-${process.pid}.tmp`);
      try {
        fs.writeFileSync(tmp, serialized + '\n', { mode: 0o600 });
        fs.renameSync(tmp, dest);
      } finally {
        if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
      }
      return {
        relayId: validated.bundleDigest,
        bytes,
        bundleDigest: validated.bundleDigest,
        zeroSourceVerified: true,
      };
    },
    async pull(relayId) {
      const dest = fileFor(relayId);
      requireThat(fs.existsSync(dest), `Relay bundle not found: ${relayId}`);
      const parsed = parseUniqueJSON(fs.readFileSync(dest, 'utf8'));
      return validateRelayBundle(parsed);
    },
    async ack(relayId, { claimedBy } = {}) {
      requireThat(
        typeof claimedBy === 'string' && SESSION_ID_PATTERN.test(claimedBy),
        'ack() requires a valid claimedBy session ID.',
      );
      const dest = fileFor(relayId);
      requireThat(fs.existsSync(dest), `Relay bundle not found: ${relayId}`);
      const ackPath = path.join(root, `relay-${relayId}.ack.json`);
      fs.writeFileSync(
        ackPath,
        JSON.stringify({ relayId, claimedBy, ackedAt: new Date().toISOString() }, null, 2) + '\n',
        { mode: 0o600 },
      );
      return { ok: true, relayId, claimedBy };
    },
  });
}

// 2. L3 Hook Adapter contract (for Pro native interception adapters: Claude Code, Cursor, Codex CLI, Antigravity).
export function validateHookAdapterManifest(manifest) {
  assertAllowedKeys(
    manifest,
    ['schemaVersion', 'adapter', 'host', 'degradationLevel', 'events', 'entryCommand', 'tier'],
    'hook adapter manifest',
  );
  requireThat(manifest.schemaVersion === SCHEMA_VERSION, 'Unsupported hook adapter schemaVersion.');
  requireThat(isNonEmptyText(manifest.adapter), 'hook adapter requires adapter name.');
  requireThat(isNonEmptyText(manifest.host), 'hook adapter requires host name.');
  requireThat(
    manifest.degradationLevel === 'L3-full-interception',
    'Hook adapters must declare degradationLevel "L3-full-interception".',
  );
  requireThat(
    Array.isArray(manifest.events) &&
      manifest.events.length > 0 &&
      manifest.events.every(e => HOOK_EVENTS.includes(e)),
    `hook adapter events must be a non-empty subset of: ${HOOK_EVENTS.join(', ')}.`,
  );
  requireThat(isNonEmptyText(manifest.entryCommand), 'hook adapter requires entryCommand.');
  if (manifest.tier !== undefined) {
    requireThat(['open-core', 'pro'].includes(manifest.tier), 'hook adapter tier must be "open-core" or "pro".');
  }
  return manifest;
}

export function validateHookDecision(decision) {
  assertAllowedKeys(decision, ['event', 'action', 'reason', 'exitCode', 'suggestedCommand'], 'hook decision');
  requireThat(HOOK_EVENTS.includes(decision.event), `Invalid hook event: ${decision.event}`);
  requireThat(['allow', 'block'].includes(decision.action), 'hook decision action must be "allow" or "block".');
  requireThat(isNonEmptyText(decision.reason), 'hook decision requires a human-readable reason.');
  const expectedExit = decision.action === 'allow' ? HOOK_EXIT_CODES.ALLOW : HOOK_EXIT_CODES.BLOCK;
  requireThat(
    decision.exitCode === expectedExit,
    `hook decision exitCode must be ${expectedExit} for action "${decision.action}".`,
  );
  if (decision.suggestedCommand !== undefined && decision.suggestedCommand !== null) {
    requireThat(isNonEmptyText(decision.suggestedCommand), 'suggestedCommand must be non-empty when set.');
  }
  return decision;
}

// 3. Industry / Scenario Template Pack contract (pluggable policy + acceptance templates).
export function validateTemplatePack(pack) {
  assertAllowedKeys(
    pack,
    [
      'schemaVersion',
      'id',
      'name',
      'domain',
      'tier',
      'defaultAcceptance',
      'prohibitions',
      'delivery',
      'review',
      'checks',
      'budgets',
    ],
    'template pack',
  );
  requireThat(pack.schemaVersion === SCHEMA_VERSION, 'Unsupported template pack schemaVersion.');
  requireThat(isNonEmptyText(pack.id) && /^[a-z0-9][a-z0-9-]{1,63}$/.test(pack.id), 'Invalid template pack id.');
  requireThat(isNonEmptyText(pack.name), 'Template pack requires name.');
  requireThat(isNonEmptyText(pack.domain), 'Template pack requires domain.');
  if (pack.tier !== undefined) {
    requireThat(['open-core', 'pro'].includes(pack.tier), 'Template pack tier must be "open-core" or "pro".');
  }
  requireThat(
    Array.isArray(pack.defaultAcceptance) &&
      pack.defaultAcceptance.length > 0 &&
      pack.defaultAcceptance.every(isNonEmptyText),
    'Template pack requires non-empty defaultAcceptance array.',
  );
  if (pack.prohibitions !== undefined) {
    requireThat(
      Array.isArray(pack.prohibitions) && pack.prohibitions.every(isNonEmptyText),
      'Template pack prohibitions must be an array of strings.',
    );
  }
  return pack;
}

export function applyTemplatePackToPolicy(basePolicy, pack) {
  validateTemplatePack(pack);
  const merged = {
    ...basePolicy,
    schemaVersion: SCHEMA_VERSION,
    stateDir: basePolicy.stateDir,
    delivery: { ...basePolicy.delivery, ...(pack.delivery ?? {}) },
    review: { ...basePolicy.review, ...(pack.review ?? {}) },
    checks: { ...basePolicy.checks, ...(pack.checks ?? {}) },
    budgets: { ...basePolicy.budgets, ...(pack.budgets ?? {}) },
    prohibitions: [...new Set([...(basePolicy.prohibitions ?? []), ...(pack.prohibitions ?? [])])],
  };
  return validatePolicy(merged);
}
