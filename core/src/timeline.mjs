import fs from 'node:fs';
import path from 'node:path';
import { TERMINAL_PHASES } from './defaults.mjs';
import { requireThat } from './json.mjs';

export function displayBanner(s) {
  const b = s.budget;
  const reviews = Object.values(s.reviewed ?? {});
  const subReq = reviews.reduce((sum, r) => sum + (r.reviewerRequests ?? 0), 0);
  const subTok = reviews.reduce((sum, r) => sum + (r.reviewerTokens ?? 0), 0);
  const subParts = [];
  if (subReq > 0) subParts.push(`${subReq}req`);
  if (subTok > 0) subParts.push(subTok >= 1000 ? `${Math.round(subTok / 1000)}k` : `${subTok}tok`);
  const subSuffix = subParts.length > 0 ? ` · subrev ${subParts.join('/')}` : '';
  return `[auto-ship · Hop ${b.autoHops}/${b.maxAutoHops} · Rev ${s.revision} · ${s.phase} · req ${b.requests}/${b.maxRequests} · review ${b.reviewAttempts}/${b.maxReviewAttempts}${subSuffix}]`;
}

export function budgetWarning(s) {
  if (TERMINAL_PHASES.has(s.phase)) return undefined;
  const b = s.budget;
  const remainingRequests = b.maxRequests - b.requests;
  const remainingSteps = b.maxSteps - b.steps;
  if (remainingRequests > Math.max(8, Math.ceil(b.maxRequests * 0.15)) && remainingSteps > 2) return undefined;
  return {
    remainingRequests,
    remainingSteps,
    message: `Budget reserve is tight: ${remainingRequests} requests / ${remainingSteps} steps remaining. Save a clean paused checkpoint before long tests or a new independent review to avoid exhausting the round before re-review.`,
  };
}

// Only fixed event names, validated statuses and numeric counters go into this
// local log. Never copy free-form evidence, session names, task text or code.
export function appendTimeline(statePath, state, event) {
  requireThat(['state init', 'checkpoint', 'handoff prepare', 'handoff claim', 'authorize-round'].includes(event), 'Invalid timeline event.');
  const timelinePath = path.join(path.dirname(statePath), 'timeline.md');
  const b = state.budget;
  const reviews = Object.values(state.reviewed);
  const counts = ['pending', 'blocked', 'approved', 'stale']
    .map(status => [status, reviews.filter(r => r.status === status).length])
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${status}=${count}`).join(',') || 'none';
  const line = `- [${new Date().toISOString()}] [Hop ${b.autoHops}/${b.maxAutoHops} · Rev ${state.revision} · ${state.phase}] ${event}: review ${counts} | req ${b.requests}/${b.maxRequests} | steps ${b.steps}/${b.maxSteps}\n`;
  const fd = fs.openSync(timelinePath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    requireThat(fs.fstatSync(fd).isFile(), 'timeline.md must be a regular file.');
    fs.writeSync(fd, line);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return timelinePath;
}
