import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_POLICY } from './defaults.mjs';
import { resolvePolicy } from './policy.mjs';
import { budgetWarning } from './timeline.mjs';

// Console ownership distinguishes a local graphical login from headless/SSH use.
function hasDesktop(env) {
  if (env.SSH_CONNECTION || env.SSH_TTY) return false;
  try { return fs.statSync('/dev/console').uid === process.getuid?.(); }
  catch { return false; }
}

export function runNotification(command, args, options) {
  return new Promise(resolve => {
    execFile(command, args, options, error => resolve(!error));
  });
}

// No shell interpolation. Escape AppleScript literals, including control chars.
const literal = value => '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\x00-\x1f\x7f]/g, ' ') + '"';

/** Best effort only: async I/O, a hard 1.5s process timeout, no propagated errors.
 * notified means osascript succeeded; OS notification settings may hide delivery.
 */
export async function notify(event, state, {
  policy = DEFAULT_POLICY, noNotify = false, env = process.env,
  platform = process.platform, desktop, runner = runNotification,
  task = state.currentCard ?? 'task', detail,
} = {}) {
  const receipt = { event, notified: false };
  let timer;
  try {
    if (env.AUTO_SHIP_DISABLE_OSASCRIPT === '1') return { ...receipt, reason: 'disabled' };
    const config = policy.notifications ?? DEFAULT_POLICY.notifications;
    if (noNotify || env.AUTO_SHIP_NO_NOTIFY === '1' || (env.CI && env.CI !== '0') ||
        platform !== 'darwin' || config.enabled === false || !config.events.includes(event) ||
        !(desktop ?? hasDesktop(env))) return receipt;
    const b = state.budget;
    const status = detail ?? ({
      'handoff-claim': '新会话已接棒启动，接手自上一会话',
      review: '独立审核已出结论', paused: state.phase === 'paused' ? '任务已暂停' : '预算预警',
      completed: state.phase === 'merged' ? '任务已合入' : '任务已完成',
    })[event];
    const body = `Hop ${b.autoHops}/${b.maxAutoHops} · ${status} · 剩余 ${Math.max(0, b.maxRequests - b.requests)} requests / ${Math.max(0, b.maxSteps - b.steps)} steps`;
    const script = `display notification ${literal(body)} with title ${literal(`auto-ship · ${task}`)}`;
    receipt.notified = (await Promise.race([
      runner('/usr/bin/osascript', ['-e', script], { timeout: 1500, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 4096 }),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), 1800); }),
    ])) === true;
  } catch { /* Notification errors must never change the command outcome. */ }
  finally { clearTimeout(timer); }
  return receipt;
}

// Invoke only after a successful CLI mutation, never during transition rehearsal.
export async function notifyMilestone(statePath, state, { before, review, reviews = [], claim = false, ...options } = {}) {
  try {
    const events = [];
    if (claim) events.push(['handoff-claim']);
    for (const item of [...reviews, ...(review ? [review] : [])]) {
      if (['approved', 'blocked'].includes(item.status)) events.push(['review', `独立审核 ${item.module}: ${item.status}`]);
    }
    if ((state.phase === 'paused' && before?.phase !== 'paused') ||
        (budgetWarning(state) && (!before || !budgetWarning(before)))) events.push(['paused']);
    if (['completed', 'merged'].includes(state.phase) && state.phase !== before?.phase) events.push(['completed']);
    if (!events.length) return { notified: false, notifications: [] };
    const policy = options.policy ?? resolvePolicy(state.checkout).policy;
    const notifications = await Promise.all(events.map(([event, detail]) => notify(event, state, {
      ...options, policy, detail, task: path.basename(path.dirname(statePath)),
    })));
    return { notified: notifications.some(item => item.notified), notifications };
  } catch { return { notified: false, notifications: [] }; }
}
