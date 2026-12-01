import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_BUDGETS } from '../../../core/src/defaults.mjs';
import { resolvePolicy } from '../../../core/src/policy.mjs';

async function* readRolloutRecords(file) {
  const input = fs.createReadStream(file, { encoding: 'utf8' });
  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      try {
        yield JSON.parse(line);
      } catch {
        // Active session writers may leave an incomplete trailing line.
      }
    }
  } finally {
    input.destroy();
  }
}

export function evaluateBudgetAction(
  requestCount,
  latestContextTokens,
  {
    finalSmallStep = false,
    partialUsage = false,
    thresholds = DEFAULT_BUDGETS,
  } = {},
) {
  const softRequests = thresholds.softRequests ?? DEFAULT_BUDGETS.softRequests;
  const hardRequests = thresholds.hardRequests ?? DEFAULT_BUDGETS.hardRequests;
  const softContextTokens = thresholds.softContextTokens ?? DEFAULT_BUDGETS.softContextTokens;
  const hardContextTokens = thresholds.hardContextTokens ?? DEFAULT_BUDGETS.hardContextTokens;

  if (
    (requestCount !== null && requestCount >= hardRequests) ||
    (latestContextTokens !== null && latestContextTokens >= hardContextTokens)
  ) {
    return 'hard-stop';
  }
  if (requestCount === null || latestContextTokens === null) {
    return 'unknown';
  }
  if (requestCount >= softRequests || latestContextTokens >= softContextTokens) {
    return finalSmallStep && !partialUsage ? 'finish-small-step' : 'checkpoint';
  }
  return partialUsage ? 'unknown' : 'continue';
}

function buildStats(
  status,
  {
    sessionId = null,
    requestCount = null,
    latestContextTokens = null,
    peakContextTokens = null,
    countSource = null,
    weeklyLimit = null,
    shortWindowLimit = null,
    finalSmallStep = false,
    thresholds = DEFAULT_BUDGETS,
    nowSeconds = Date.now() / 1000,
  } = {},
) {
  const shortWindowRemainingPercent =
    shortWindowLimit && shortWindowLimit.resets_at > nowSeconds
      ? 100 - shortWindowLimit.used_percent
      : null;
  const weeklyRemainingPercent =
    weeklyLimit && weeklyLimit.resets_at > nowSeconds
      ? 100 - weeklyLimit.used_percent
      : null;
  const budgetAction = evaluateBudgetAction(requestCount, latestContextTokens, {
    finalSmallStep,
    partialUsage: status === 'partial-usage',
    thresholds,
  });

  return {
    schemaVersion: 1,
    adapter: 'codex',
    sessionId: sessionId ? `codex:${sessionId}` : null,
    status,
    requestCount,
    latestContextTokens,
    peakContextTokens,
    countSource,
    budgetAction,
    weeklyRemainingPercent,
    shortWindowRemainingPercent,
    thresholds: {
      softRequests: thresholds.softRequests ?? DEFAULT_BUDGETS.softRequests,
      hardRequests: thresholds.hardRequests ?? DEFAULT_BUDGETS.hardRequests,
      softContextTokens: thresholds.softContextTokens ?? DEFAULT_BUDGETS.softContextTokens,
      hardContextTokens: thresholds.hardContextTokens ?? DEFAULT_BUDGETS.hardContextTokens,
    },
  };
}

export async function measureRolloutRecords(
  records,
  threadId,
  { finalSmallStep = false, thresholds = DEFAULT_BUDGETS, nowSeconds = Date.now() / 1000 } = {},
) {
  const responses = new Map();
  const totals = new Map();
  let weeklyLimit = null;
  let shortWindowLimit = null;
  let latestContextTokens = null;
  let peakContextTokens = null;
  let invalidUsage = false;

  // Pair dual-format usage streams (token_usage_record + event_msg/token_count)
  // one-to-one by input_tokens regardless of arrival order.
  const unmatched = { response: new Map(), total: new Map() };
  let requestCount = 0;

  function sample(kind, key, tokens) {
    const store = kind === 'response' ? responses : totals;
    if (store.has(key)) {
      if (store.get(key) !== tokens) invalidUsage = true;
      return;
    }
    store.set(key, tokens);
    peakContextTokens = Math.max(peakContextTokens ?? 0, tokens);
    const peer = unmatched[kind === 'response' ? 'total' : 'response'];
    if ((peer.get(tokens) ?? 0) > 0) {
      peer.set(tokens, peer.get(tokens) - 1);
    } else {
      unmatched[kind].set(tokens, (unmatched[kind].get(tokens) ?? 0) + 1);
      latestContextTokens = tokens;
      requestCount++;
    }
  }

  for await (const record of records) {
    const payload = record?.payload;
    if (payload?.thread_id && payload.thread_id !== threadId) continue;

    if (record?.type === 'token_usage_record') {
      const tokens = payload?.usage?.input_tokens;
      if (payload?.response_id && Number.isSafeInteger(tokens) && tokens >= 0) {
        sample('response', payload.response_id, tokens);
      } else {
        invalidUsage = true;
      }
    }

    if (record?.type === 'event_msg' && payload?.type === 'token_count') {
      const limits = payload.rate_limits;
      const validWindow = w =>
        Number.isFinite(w?.used_percent) &&
        w.used_percent >= 0 &&
        w.used_percent <= 100 &&
        Number.isFinite(w.resets_at);
      const windows = [limits?.primary, limits?.secondary];
      const weekly = windows.find(w => w?.window_minutes === 10_080 && validWindow(w));
      const short =
        windows.find(w => w?.window_minutes === 300 && validWindow(w)) ||
        (limits?.primary?.window_minutes == null && validWindow(limits?.primary) ? limits.primary : null);
      if (weekly) weeklyLimit = weekly;
      if (short) shortWindowLimit = short;

      const info = payload.info;
      if (!info) continue;
      const total = info.total_token_usage?.total_tokens;
      const tokens = info.last_token_usage?.input_tokens;
      if (Number.isSafeInteger(total) && total > 0 && Number.isSafeInteger(tokens) && tokens >= 0) {
        sample('total', total, tokens);
      } else if (total != null || tokens != null) {
        invalidUsage = true;
      }
    }
  }

  const mixed = responses.size > 0 && totals.size > 0;
  const unpaired =
    mixed && Object.values(unmatched).some(map => [...map.values()].some(count => count > 0));
  const partial = invalidUsage || unpaired;
  const effectiveRequests = partial
    ? Math.max(responses.size, totals.size) || null
    : requestCount || null;
  const status = partial ? 'partial-usage' : effectiveRequests ? 'ok' : 'no-usage';
  const countSource = mixed
    ? 'mixed'
    : responses.size > 0
      ? 'response-id'
      : totals.size > 0
        ? 'token-count'
        : null;

  return buildStats(status, {
    sessionId: threadId,
    requestCount: effectiveRequests,
    latestContextTokens,
    peakContextTokens,
    countSource,
    weeklyLimit,
    shortWindowLimit,
    finalSmallStep,
    thresholds,
    nowSeconds,
  });
}

export async function inspectCodexSession(
  cwd = process.cwd(),
  {
    finalSmallStep = false,
    env = process.env,
    thresholds,
    nowSeconds = Date.now() / 1000,
  } = {},
) {
  const realCwd = fs.realpathSync(cwd);
  const resolvedThresholds = thresholds ?? resolvePolicy(realCwd).policy.budgets;
  const threadId = env.CODEX_THREAD_ID?.trim() || env.CODEX_SESSION_ID?.trim();
  if (!threadId) {
    return buildStats('missing-session-id', {
      finalSmallStep,
      thresholds: resolvedThresholds,
      nowSeconds,
    });
  }

  const codexHome = env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const sessionsDir = path.join(codexHome, 'sessions');

  try {
    const entries = await fs.promises.readdir(sessionsDir, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (
        !entry.isFile() ||
        !entry.name.startsWith('rollout-') ||
        !entry.name.endsWith(`-${threadId}.jsonl`)
      ) {
        continue;
      }
      const records = readRolloutRecords(path.join(entry.parentPath ?? entry.path, entry.name));
      try {
        const { value: meta } = await records.next();
        const payload = meta?.payload;
        const id = payload?.id || payload?.session_id;
        if (meta?.type === 'session_meta' && id === threadId) {
          return await measureRolloutRecords(records, threadId, {
            finalSmallStep,
            thresholds: resolvedThresholds,
            nowSeconds,
          });
        }
      } finally {
        await records.return();
      }
    }
    return buildStats('not-found', {
      sessionId: threadId,
      finalSmallStep,
      thresholds: resolvedThresholds,
      nowSeconds,
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return buildStats('not-found', {
        sessionId: threadId,
        finalSmallStep,
        thresholds: resolvedThresholds,
        nowSeconds,
      });
    }
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      return buildStats('unreadable', {
        sessionId: threadId,
        finalSmallStep,
        thresholds: resolvedThresholds,
        nowSeconds,
      });
    }
    throw error;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        cwd: { type: 'string' },
        'final-small-step': { type: 'boolean' },
      },
    });
    if (positionals.length > 0) {
      throw new Error('Usage: node telemetry.mjs [--cwd <workspace>] [--final-small-step]');
    }
    const stats = await inspectCodexSession(values.cwd || process.cwd(), {
      finalSmallStep: Boolean(values['final-small-step']),
    });
    console.log(JSON.stringify(stats, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
