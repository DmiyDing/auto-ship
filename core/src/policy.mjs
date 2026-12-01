import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_BUDGETS, DEFAULT_POLICY, DELIVERY_GATES, NOTIFICATION_EVENTS, SCHEMA_VERSION } from './defaults.mjs';
import {
  assertAllowedKeys,
  assertEnum,
  isNonEmptyText,
  isNonNegativeInt,
  isPlainObject,
  isPositiveInt,
  parseUniqueJSON,
  requireThat,
} from './json.mjs';
import { git } from './workspace.mjs';

export function normalizeRelativeDir(dir, label = 'stateDir') {
  requireThat(isNonEmptyText(dir), `${label} must be a non-empty relative path.`);
  requireThat(!path.isAbsolute(dir), `${label} must be relative to the repository root.`);
  const normalized = path.posix.normalize(dir.replace(/\\/g, '/')).replace(/\/+$/, '');
  requireThat(
    normalized !== '' && normalized !== '.' && normalized !== '..' && !normalized.startsWith('../'),
    `${label} must stay inside the repository root.`,
  );
  return normalized;
}

export function validatePolicy(raw) {
  assertAllowedKeys(
    raw,
    ['schemaVersion', 'stateDir', 'delivery', 'review', 'checks', 'toolchain', 'notifications', 'budgets', 'prohibitions'],
    'repo policy',
  );
  if (raw.schemaVersion !== undefined) {
    requireThat(raw.schemaVersion === SCHEMA_VERSION, `Unsupported policy schemaVersion: ${raw.schemaVersion}`);
  }

  const stateDir = raw.stateDir === undefined
    ? DEFAULT_POLICY.stateDir
    : normalizeRelativeDir(raw.stateDir, 'stateDir');

  const delivery = {
    defaultGate: DEFAULT_POLICY.delivery.defaultGate,
    allowedExternalActions: [...DEFAULT_POLICY.delivery.allowedExternalActions],
  };
  if (raw.delivery !== undefined) {
    assertAllowedKeys(raw.delivery, ['defaultGate', 'allowedExternalActions'], 'policy.delivery');
    if (raw.delivery.defaultGate !== undefined) {
      assertEnum(raw.delivery.defaultGate, DELIVERY_GATES, 'deliveryGate');
      delivery.defaultGate = raw.delivery.defaultGate;
    }
    if (raw.delivery.allowedExternalActions !== undefined) {
      requireThat(
        Array.isArray(raw.delivery.allowedExternalActions) &&
          raw.delivery.allowedExternalActions.every(isNonEmptyText),
        'policy.delivery.allowedExternalActions must be an array of strings.',
      );
      delivery.allowedExternalActions = [...new Set(raw.delivery.allowedExternalActions)];
    }
  }

  const review = { ...DEFAULT_POLICY.review };
  if (raw.review !== undefined) {
    assertAllowedKeys(raw.review, ['requireForTier1', 'incrementalReReview'], 'policy.review');
    if (raw.review.requireForTier1 !== undefined) {
      requireThat(typeof raw.review.requireForTier1 === 'boolean', 'policy.review.requireForTier1 must be boolean.');
      review.requireForTier1 = raw.review.requireForTier1;
    }
    if (raw.review.incrementalReReview !== undefined) {
      requireThat(typeof raw.review.incrementalReReview === 'boolean', 'policy.review.incrementalReReview must be boolean.');
      review.incrementalReReview = raw.review.incrementalReReview;
    }
  }

  const checks = {
    quick: DEFAULT_POLICY.checks.quick,
    full: DEFAULT_POLICY.checks.full,
    e2e: DEFAULT_POLICY.checks.e2e,
    serialGroups: [...DEFAULT_POLICY.checks.serialGroups],
  };
  if (raw.checks !== undefined) {
    assertAllowedKeys(raw.checks, ['quick', 'full', 'e2e', 'serialGroups'], 'policy.checks');
    for (const key of ['quick', 'full', 'e2e']) {
      if (raw.checks[key] !== undefined && raw.checks[key] !== null) {
        requireThat(isNonEmptyText(raw.checks[key]), `policy.checks.${key} must be a non-empty string or null.`);
        checks[key] = raw.checks[key];
      } else if (raw.checks[key] === null) {
        checks[key] = null;
      }
    }
    if (raw.checks.serialGroups !== undefined) {
      requireThat(
        Array.isArray(raw.checks.serialGroups) &&
          raw.checks.serialGroups.every(
            group => Array.isArray(group) && group.length >= 2 && group.every(isNonEmptyText),
          ),
        'policy.checks.serialGroups must be an array of string arrays (each with >= 2 stages).',
      );
      checks.serialGroups = raw.checks.serialGroups.map(group => [...group]);
    }
  }

  const toolchain = { ...DEFAULT_POLICY.toolchain };
  if (raw.toolchain !== undefined) {
    assertAllowedKeys(raw.toolchain, ['nodeBinDir', 'requiredArch', 'envPrefix', 'isolateZsh'], 'policy.toolchain');
    for (const key of ['nodeBinDir', 'envPrefix']) {
      if (raw.toolchain[key] !== undefined && raw.toolchain[key] !== null) {
        requireThat(isNonEmptyText(raw.toolchain[key]), `policy.toolchain.${key} must be a non-empty string or null.`);
        toolchain[key] = raw.toolchain[key];
      } else if (raw.toolchain[key] === null) {
        toolchain[key] = null;
      }
    }
    if (raw.toolchain.requiredArch !== undefined && raw.toolchain.requiredArch !== null) {
      requireThat(
        ['arm64', 'x64'].includes(raw.toolchain.requiredArch),
        'policy.toolchain.requiredArch must be "arm64", "x64", or null.',
      );
      toolchain.requiredArch = raw.toolchain.requiredArch;
    } else if (raw.toolchain.requiredArch === null) {
      toolchain.requiredArch = null;
    }
    if (raw.toolchain.isolateZsh !== undefined) {
      requireThat(typeof raw.toolchain.isolateZsh === 'boolean', 'policy.toolchain.isolateZsh must be boolean.');
      toolchain.isolateZsh = raw.toolchain.isolateZsh;
    }
  }

  const notifications = { enabled: true, events: [...DEFAULT_POLICY.notifications.events] };
  if (raw.notifications !== undefined) {
    assertAllowedKeys(raw.notifications, ['enabled', 'events'], 'policy.notifications');
    if (raw.notifications.enabled !== undefined) {
      requireThat(typeof raw.notifications.enabled === 'boolean', 'policy.notifications.enabled must be boolean.');
      notifications.enabled = raw.notifications.enabled;
    }
    if (raw.notifications.events !== undefined) {
      requireThat(Array.isArray(raw.notifications.events) && raw.notifications.events.every(event => NOTIFICATION_EVENTS.includes(event)),
        `policy.notifications.events must be an array of: ${NOTIFICATION_EVENTS.join(', ')}.`);
      notifications.events = [...new Set(raw.notifications.events)];
    }
  }

  const budgets = { ...DEFAULT_BUDGETS };
  if (raw.budgets !== undefined) {
    assertAllowedKeys(
      raw.budgets,
      [
        'maxAutoHops',
        'maxRequests',
        'maxSteps',
        'maxReviewAttempts',
        'maxMicroFixAttempts',
        'softContextTokens',
        'hardContextTokens',
        'softRequests',
        'hardRequests',
      ],
      'policy.budgets',
    );
    for (const key of ['maxAutoHops', 'maxMicroFixAttempts']) {
      if (raw.budgets[key] !== undefined) {
        requireThat(isNonNegativeInt(raw.budgets[key]), `policy.budgets.${key} must be a nonnegative integer.`);
        budgets[key] = raw.budgets[key];
      }
    }
    for (const key of [
      'maxRequests',
      'maxSteps',
      'maxReviewAttempts',
      'softContextTokens',
      'hardContextTokens',
      'softRequests',
      'hardRequests',
    ]) {
      if (raw.budgets[key] !== undefined) {
        requireThat(isPositiveInt(raw.budgets[key]), `policy.budgets.${key} must be a positive integer.`);
        budgets[key] = raw.budgets[key];
      }
    }
    requireThat(
      budgets.softContextTokens <= budgets.hardContextTokens,
      'policy.budgets.softContextTokens must be <= hardContextTokens.',
    );
    requireThat(
      budgets.softRequests <= budgets.hardRequests,
      'policy.budgets.softRequests must be <= hardRequests.',
    );
  }

  let prohibitions = [...DEFAULT_POLICY.prohibitions];
  if (raw.prohibitions !== undefined) {
    requireThat(
      Array.isArray(raw.prohibitions) && raw.prohibitions.every(isNonEmptyText),
      'policy.prohibitions must be an array of non-empty strings.',
    );
    prohibitions = [...raw.prohibitions];
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    stateDir,
    delivery,
    review,
    checks,
    toolchain,
    notifications,
    budgets,
    prohibitions,
  };
}

export function resolvePolicy(cwd = process.cwd(), { policyPath } = {}) {
  const realCwd = fs.realpathSync(cwd);
  const top = git(realCwd, ['rev-parse', '--show-toplevel']);
  const repoRoot = top.ok ? fs.realpathSync(top.text.replace(/\n$/, '')) : realCwd;

  const candidates = policyPath
    ? [path.resolve(realCwd, policyPath)]
    : [
        path.join(repoRoot, '.auto-ship.json'),
        path.join(repoRoot, '.auto-ship', 'policy.json'),
      ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    requireThat(fs.lstatSync(candidate).isFile(), `Policy file must be a regular file: ${candidate}`);
    const parsed = parseUniqueJSON(fs.readFileSync(candidate, 'utf8'));
    requireThat(isPlainObject(parsed), 'Policy file must contain a JSON object.');
    return {
      source: 'file',
      policyPath: fs.realpathSync(candidate),
      repoRoot,
      policy: validatePolicy(parsed),
    };
  }

  if (policyPath) {
    throw new Error(`Policy file not found: ${policyPath}`);
  }

  return {
    source: 'defaults',
    policyPath: null,
    repoRoot,
    policy: validatePolicy({}),
  };
}
