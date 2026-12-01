import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const UNRESTRICTED_SANDBOXES = new Set(['danger-full-access', 'none', 'off', 'disabled']);
const INTERACTIVE_APPROVAL_POLICIES = new Set(['on-request', 'untrusted', 'on-failure']);

function normalizeToken(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

// Parse simple top-level TOML key = "value" pairs without external dependencies.
export function parseSimpleTomlKeys(content, targetKeys = ['approval_policy', 'sandbox_mode']) {
  const result = {};
  const wanted = new Set(targetKeys);
  let inSection = false;
  for (const rawLine of String(content ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (/^\[.+\]$/.test(line)) {
      inSection = true;
      continue;
    }
    if (inSection) continue;
    const match = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))$/);
    if (!match) continue;
    const key = match[1];
    if (!wanted.has(key)) continue;
    result[key] = normalizeToken(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return result;
}

function detectHost(env, hasExplicitConfig) {
  if (
    env.CODEX_THREAD_ID ||
    env.CODEX_SESSION_ID ||
    env.CODEX_APPROVAL_POLICY ||
    env.CODEX_SANDBOX ||
    env.CODEX_SANDBOX_MODE ||
    hasExplicitConfig
  ) {
    return 'codex';
  }
  if (env.ANTIGRAVITY_CONVERSATION_ID || env.ANTIGRAVITY_SESSION_ID) return 'antigravity';
  if (env.CLAUDE_CODE || env.CLAUDECODE) return 'claude-code';
  if (env.CURSOR_AGENT || env.CURSOR_TRACE_ID) return 'cursor';
  return 'unknown';
}

export function probeHostExecution({
  env = process.env,
  stdinIsTTY = Boolean(process.stdin?.isTTY),
  stdoutIsTTY = Boolean(process.stdout?.isTTY),
  homeDir,
  readConfig = false,
  codexConfigPath,
} = {}) {
  const host = detectHost(env, Boolean(codexConfigPath));
  const interactiveTty = Boolean(stdinIsTTY && stdoutIsTTY);

  let configValues = {};
  if (host === 'codex' && (readConfig || codexConfigPath)) {
    const cfgPath =
      codexConfigPath ??
      path.join(env.CODEX_HOME || path.join(homeDir ?? os.homedir(), '.codex'), 'config.toml');
    try {
      if (fs.existsSync(cfgPath) && fs.statSync(cfgPath).isFile()) {
        configValues = parseSimpleTomlKeys(fs.readFileSync(cfgPath, 'utf8'));
      }
    } catch {
      // Read-only best effort; unreadable config stays unknown.
    }
  }

  const approvalPolicy =
    normalizeToken(env.CODEX_APPROVAL_POLICY) ??
    normalizeToken(env.ASK_FOR_APPROVAL) ??
    configValues.approval_policy ??
    null;

  const sandboxMode =
    normalizeToken(env.CODEX_SANDBOX_MODE) ??
    normalizeToken(env.CODEX_SANDBOX) ??
    configValues.sandbox_mode ??
    null;

  const isUnrestricted = sandboxMode !== null && UNRESTRICTED_SANDBOXES.has(sandboxMode);
  const isRestricted = sandboxMode !== null && !isUnrestricted;

  if (approvalPolicy === 'never' && !isUnrestricted) {
    return {
      host,
      interactiveTty,
      approvalPolicy,
      sandboxMode,
      deadlockRisk: true,
      confidence: 'high',
      reason:
        'AskForApproval=never with a restricted or unspecified sandbox rejects privileged commands without an interactive approval prompt.',
      recommendedCliFlags: '--sandbox workspace-write --ask-for-approval on-request',
    };
  }

  if (
    host === 'codex' &&
    !interactiveTty &&
    approvalPolicy !== null &&
    INTERACTIVE_APPROVAL_POLICIES.has(approvalPolicy) &&
    isRestricted
  ) {
    return {
      host,
      interactiveTty,
      approvalPolicy,
      sandboxMode,
      deadlockRisk: true,
      confidence: 'medium',
      reason: `Non-interactive session with approval_policy=${approvalPolicy} and sandbox=${sandboxMode} cannot present interactive approval dialogs.`,
      recommendedCliFlags: '--sandbox workspace-write --ask-for-approval on-request',
    };
  }

  if (approvalPolicy === null && sandboxMode === null) {
    return {
      host,
      interactiveTty,
      approvalPolicy: null,
      sandboxMode: null,
      deadlockRisk: false,
      confidence: 'unknown',
      reason: 'Host approval and sandbox policy signals are not exposed in this environment.',
      recommendedCliFlags: null,
    };
  }

  return {
    host,
    interactiveTty,
    approvalPolicy,
    sandboxMode,
    deadlockRisk: false,
    confidence: 'high',
    reason: 'No approval-policy deadlock detected.',
    recommendedCliFlags: null,
  };
}
