export const SCHEMA_VERSION = 1;

export const MAX_RESUME_PACK_BYTES = 3_000;

export const DELIVERY_GATES = ['local-candidate', 'patch', 'pr', 'merge'];

export const PHASES = [
  'brief-pending',
  'active',
  'review',
  'paused',
  'completed',
  'merged',
  'stopped',
];

export const TERMINAL_PHASES = new Set(['completed', 'merged', 'stopped']);

export const WRITER_STATES = ['idle', 'writing', 'stopped'];

export const REVIEW_STATUSES = ['pending', 'blocked', 'approved', 'stale'];

export const EFFECT_STATUSES = ['pending', 'done', 'unknown', 'cancelled'];

export const BRIEF_STATUSES = ['draft', 'auto-clear', 'confirmed'];

export const GIT_OID_PATTERN = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;
export const SESSION_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

export const DEFAULT_BUDGETS = Object.freeze({
  maxAutoHops: 2,
  maxRequests: 60,
  maxSteps: 12,
  maxReviewAttempts: 3,
  maxMicroFixAttempts: 2,
  softContextTokens: 125_000,
  hardContextTokens: 150_000,
  softRequests: 60,
  hardRequests: 75,
});

export const NOTIFICATION_EVENTS = Object.freeze(['handoff-claim', 'review', 'paused', 'completed']);

export const DEFAULT_POLICY = Object.freeze({
  schemaVersion: 1,
  stateDir: '.auto-ship/tasks',
  delivery: Object.freeze({
    defaultGate: 'local-candidate',
    allowedExternalActions: Object.freeze(['patch']),
  }),
  review: Object.freeze({
    requireForTier1: true,
    incrementalReReview: true,
  }),
  checks: Object.freeze({
    quick: null,
    full: null,
    e2e: null,
    serialGroups: Object.freeze([]),
  }),
  toolchain: Object.freeze({
    nodeBinDir: null,
    requiredArch: null,
    envPrefix: null,
    isolateZsh: false,
  }),
  notifications: Object.freeze({ enabled: true, events: NOTIFICATION_EVENTS }),
  budgets: DEFAULT_BUDGETS,
  prohibitions: Object.freeze([]),
});
