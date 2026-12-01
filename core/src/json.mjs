export const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

export function assertEnum(value, allowed, label) {
  requireThat(allowed.includes(value), `Invalid ${label} "${String(value)}". Allowed: ${allowed.join(', ')}.`);
}

export function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isNonNegativeInt(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function isPositiveInt(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function isSafeKey(value) {
  return isNonEmptyText(value) && !RESERVED_KEYS.has(value);
}

export function assertAllowedKeys(value, allowed, label = 'object') {
  requireThat(isPlainObject(value), `Expected ${label} to be a JSON object.`);
  for (const key of Object.keys(value)) {
    requireThat(allowed.includes(key), `Unknown field in ${label}: ${key}`);
  }
}

// JSON.parse silently overwrites duplicate object keys, including Unicode-escaped
// equivalents (e.g. "a" and "\u0061"). Walk the JSON grammar first and reject any
// duplicate keys within the same object without matching string contents.
export function parseUniqueJSON(source) {
  requireThat(typeof source === 'string', 'JSON input must be a string.');
  JSON.parse(source);
  let i = 0;

  const skipWhitespace = () => {
    while (i < source.length && /\s/.test(source[i])) i++;
  };

  function readString() {
    const start = i++;
    while (i < source.length) {
      const ch = source[i++];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === '"') return JSON.parse(source.slice(start, i));
    }
    throw new Error('Unterminated JSON string.');
  }

  function readValue() {
    skipWhitespace();
    const ch = source[i];
    if (ch === '{') {
      i++;
      skipWhitespace();
      const seen = new Set();
      if (source[i] === '}') {
        i++;
        return;
      }
      while (true) {
        skipWhitespace();
        const key = readString();
        requireThat(!seen.has(key), `Duplicate JSON key: ${key}`);
        seen.add(key);
        skipWhitespace();
        i++; // ':'
        readValue();
        skipWhitespace();
        const sep = source[i++];
        if (sep === '}') return;
      }
    }
    if (ch === '[') {
      i++;
      skipWhitespace();
      if (source[i] === ']') {
        i++;
        return;
      }
      while (true) {
        readValue();
        skipWhitespace();
        const sep = source[i++];
        if (sep === ']') return;
      }
    }
    if (ch === '"') {
      readString();
      return;
    }
    while (i < source.length && !/[\s,\]}]/.test(source[i])) i++;
  }

  readValue();
  return JSON.parse(source);
}
