import fs from 'node:fs';
import path from 'node:path';
import { handoff, makeHandoverBanner } from './handoff.mjs';
import { parseUniqueJSON, requireThat } from './json.mjs';
import { compactStateSummary, readTaskState } from './state.mjs';

export function taskStatus(statePath, { tail = 8 } = {}) {
  requireThat(typeof statePath === 'string' && path.isAbsolute(statePath) && path.basename(statePath) === 'state.json',
    'Usage: auto-ship status <abs-state.json> [--tail <N>]');
  requireThat(Number.isSafeInteger(tail) && tail >= 0, 'status --tail must be a nonnegative safe integer.');
  const state = readTaskState(statePath);
  const summary = compactStateSummary(state);
  const directory = path.dirname(statePath);
  const timelinePath = path.join(directory, 'timeline.md');
  let timeline = [];
  try {
    requireThat(fs.lstatSync(timelinePath).isFile(), 'timeline.md must be a regular file.');
    const lines = fs.readFileSync(timelinePath, 'utf8').split(/\r?\n/).filter(line => line.startsWith('- ['));
    timeline = tail === 0 ? [] : lines.slice(-tail);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const claims = fs.readdirSync(directory).filter(name => /^handoff-[a-f0-9]{64}\.claim\.json$/.test(name))
    .map(name => {
      const file = path.join(directory, name);
      requireThat(fs.lstatSync(file).isFile(), 'Handoff record must be a regular file.');
      return { name, record: parseUniqueJSON(fs.readFileSync(file, 'utf8')), mtime: fs.statSync(file).mtimeMs };
    }).filter(({ name, record }) =>
      state.evidence[`handoff-claim:${name.slice(8, 72)}`]?.owner === record.successorSessionId)
    .sort((a, b) => (b.record.stateRevision ?? -1) - (a.record.stateRevision ?? -1) || b.mtime - a.mtime);
  let handoverBanner;
  if (claims.length) {
    const latest = claims[0];
    const receipt = handoff('status', statePath, { id: latest.name.slice(8, 72) });
    handoverBanner = latest.record.handoverBanner ?? makeHandoverBanner(state, receipt);
  }
  return {
    ...summary, timelinePath, timeline,
    ...(handoverBanner ? { handoverBanner } : {}),
    subReviewUsage: summary.subReviewUsage ?? { requests: 0, tokens: 0 },
    budgetWarning: summary.budgetWarning ?? null,
  };
}
