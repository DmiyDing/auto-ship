import { EFFECT_STATUSES, GIT_OID_PATTERN, MAX_RESUME_PACK_BYTES, PHASES, SESSION_ID_PATTERN, SHA256_PATTERN, WRITER_STATES } from './defaults.mjs';
import { assertAllowedKeys, assertEnum, isNonEmptyText, isNonNegativeInt, isPlainObject, isSafeKey, requireThat } from './json.mjs';

// Collect independent argument errors before reading state, acquiring locks or
// writing anything. State-dependent invariants are also rehearsed by checkpoint.
export function validateCheckpointPayload(payload) {
  requireThat(isPlainObject(payload), 'checkpoint requires a JSON object payload.');
  const errors = [];
  const check = fn => { try { fn(); } catch (error) { errors.push(error.message); } };
  const object = (value, keys, label, validate) => {
    check(() => assertAllowedKeys(value, keys, label));
    if (isPlainObject(value)) validate(value);
  };
  const text = (v, label) => check(() => requireThat(isNonEmptyText(v), `${label} must be a non-empty string.`));
  const bool = (v, label) => check(() => requireThat(typeof v === 'boolean', `${label} must be a boolean.`));
  const optional = (v, key, validate) => { if (v[key] !== undefined) validate(v[key], key); };
  const integer = (v, label) => check(() => requireThat(isNonNegativeInt(v), `${label} must be a nonnegative integer.`));
  const binding = v => {
    for (const [key, pattern] of [['head', GIT_OID_PATTERN], ['digest', SHA256_PATTERN]]) {
      optional(v, key, value => check(() => requireThat(typeof value === 'string' && pattern.test(value), `Invalid ${key}.`)));
    }
  };
  check(() => assertAllowedKeys(payload, ['confirmBrief', 'resumePaused', 'syncCandidate', 'writerState', 'phase', 'currentCard', 'nextAction', 'owner', 'evidence', 'effects', 'review', 'progress', 'pause', 'complete', 'pack', 'prepareHandoff'], 'checkpoint payload'));
  optional(payload, 'writerState', v => check(() => assertEnum(v, WRITER_STATES, 'writerState')));
  optional(payload, 'phase', v => check(() => assertEnum(v, PHASES, 'phase')));
  optional(payload, 'syncCandidate', bool);
  optional(payload, 'resumePaused', v => check(() => requireThat(v === true, 'checkpoint.resumePaused must be true when provided.')));
  for (const key of ['currentCard', 'nextAction']) optional(payload, key, text);
  optional(payload, 'owner', v => check(() => requireThat(typeof v === 'string' && SESSION_ID_PATTERN.test(v), 'Invalid owner session ID.')));
  optional(payload, 'review', v => object(v, ['module', 'status', 'head', 'digest', 'evidence', 'kind', 'countAttempt', 'reviewerRequests', 'reviewerTokens'], 'checkpoint.review', r => {
    check(() => requireThat(isSafeKey(r.module), 'Invalid review module name.'));
    check(() => assertEnum(r.status, ['pending', 'blocked', 'approved'], 'review.status'));
    text(r.evidence, 'review.evidence');
    optional(r, 'kind', k => check(() => assertEnum(k, ['full', 'incremental'], 'review.kind')));
    optional(r, 'countAttempt', bool);
    optional(r, 'reviewerRequests', integer);
    optional(r, 'reviewerTokens', integer);
    binding(r);
  }));
  optional(payload, 'effects', v => {
    check(() => requireThat(Array.isArray(v), 'checkpoint.effects must be an array.'));
    if (Array.isArray(v)) v.forEach((e, i) => object(e, ['id', 'kind', 'status', 'evidence', 'module', 'head', 'digest', 'bindCandidate'], `checkpoint.effects[${i}]`, effect => {
      check(() => requireThat(isSafeKey(effect.id), 'Effect requires a stable non-reserved id.'));
      check(() => assertEnum(effect.status, EFFECT_STATUSES, 'effect.status'));
      text(effect.kind, 'effect.kind');
      text(effect.evidence, 'effect.evidence');
      optional(effect, 'module', m => check(() => requireThat(isSafeKey(m), 'Invalid effect.module.')));
      optional(effect, 'bindCandidate', bool);
      binding(effect);
    }));
  });
  optional(payload, 'progress', v => object(v, ['requests', 'steps', 'microFixAttempts'], 'checkpoint.progress', p => {
    for (const key of ['requests', 'steps', 'microFixAttempts']) optional(p, key, integer);
  }));
  optional(payload, 'evidence', v => {
    check(() => requireThat(Array.isArray(v), 'checkpoint.evidence must be an array of {id, value}.'));
    if (Array.isArray(v)) v.forEach(e => object(e, ['id', 'value'], 'checkpoint.evidence entry', item => {
      check(() => requireThat(isSafeKey(item.id) && item.value !== undefined, 'Evidence requires non-reserved id and value.'));
    }));
  });
  optional(payload, 'pause', v => object(v, ['reason', 'choices', 'subject'], 'checkpoint.pause', p => {
    text(p.reason, 'checkpoint.pause.reason');
    optional(p, 'subject', text);
    optional(p, 'choices', c => check(() => requireThat(Array.isArray(c) && c.length > 0 && c.every(isNonEmptyText), 'checkpoint.pause.choices requires a non-empty array of strings.')));
  }));
  optional(payload, 'complete', v => {
    if (v !== true) object(v, ['summary'], 'checkpoint.complete', c => optional(c, 'summary', text));
  });
  optional(payload, 'confirmBrief', v => object(v, ['approvedBy', 'evidence', 'brief'], 'checkpoint.confirmBrief', c => {
    check(() => requireThat(c.approvedBy === 'user', 'confirmBrief requires approvedBy: "user".'));
    text(c.evidence, 'confirmBrief.evidence');
    optional(c, 'brief', b => check(() => requireThat(isPlainObject(b), 'confirmBrief.brief must be an object.')));
  }));
  optional(payload, 'pack', v => check(() => {
    requireThat(typeof v === 'string', 'checkpoint.pack must be a markdown string.');
    const bytes = Buffer.byteLength(v, 'utf8');
    requireThat(bytes > 0, 'checkpoint.pack must be non-empty.');
    requireThat(bytes <= MAX_RESUME_PACK_BYTES, `checkpoint.pack exceeds ${MAX_RESUME_PACK_BYTES} UTF-8 bytes (${bytes} bytes).`);
  }));
  optional(payload, 'prepareHandoff', v => object(v, ['session'], 'checkpoint.prepareHandoff', h => {
    check(() => requireThat(typeof h.session === 'string' && SESSION_ID_PATTERN.test(h.session), 'checkpoint.prepareHandoff.session requires a valid session ID.'));
  }));
  requireThat(errors.length === 0, `Invalid checkpoint payload:\n${errors.map(e => `- ${e}`).join('\n')}`);
}
