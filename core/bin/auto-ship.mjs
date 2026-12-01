#!/usr/bin/env node
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { assessBrief, formatBriefMarkdown } from '../src/brief.mjs';
import { computeCandidate } from '../src/candidate.mjs';
import { validateCheckpointPayload } from '../src/checkpoint-validation.mjs';
import { runCheckpoint } from '../src/checkpoint.mjs';
import { notifyMilestone } from '../src/notify.mjs';
import { taskStatus } from '../src/status.mjs';
import { applyPackPolicy } from '../src/pack-policy.mjs';
import { runDoctor } from '../src/doctor.mjs';
import { handoff } from '../src/handoff.mjs';
import { parseUniqueJSON, requireThat } from '../src/json.mjs';
import { checkResumePack, writeResumePack } from '../src/pack.mjs';
import { resolvePolicy } from '../src/policy.mjs';
import { relayExport, relayImport } from '../src/relay.mjs';
import { batchState, compactStateSummary, readTaskState, resumeEligibility, updateState } from '../src/state.mjs';
import { inspectWorkspace } from '../src/workspace.mjs';

function readDataOption(raw) {
  requireThat(raw !== undefined, 'Command requires --data <JSON> or --data - (stdin).');
  const source = raw === '-' ? fs.readFileSync(0, 'utf8') : raw;
  return parseUniqueJSON(source);
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

function usage() {
  return [
    'Usage: auto-ship <group> <action> [args] [options]',
    '',
    'Groups:',
    '  install <codex|claude-code|cursor|grok-build|antigravity> [adapter flags]',
    '  startup [--cwd <dir>] [--policy <path>] [--request <text>] [--gate <gate>] [--check-cmd <cmd>] [--skip-shell-timing]',
    '  status <abs-state.json> [--tail <N>]',
    '  Notification-capable mutations accept --no-notify (best effort macOS desktop notifications).',
    '  doctor [--cwd <dir>] [--deep] [--skip-shell-timing]',
    '  pack-policy apply <pack.json> [--cwd <repo>] [--out <path>] [--force]',
    '  workspace inspect [--cwd <dir>]',
    '  workspace candidate [--cwd <dir>] [--state-dir <rel>] [--compact]',
    '  policy resolve [--cwd <dir>] [--policy <path>]',
    '  brief assess --request <text> [--cwd <dir>] [--gate <gate>] [--check-cmd <cmd>] [--format json|md]',
    '  state <show|validate|check-resume|init|confirm-brief|sync-candidate|set-phase|set-writer|record-review|record-effect|record-evidence|record-scope|record-progress|set-decision|clear-decision|resume-paused|authorize-round|complete> <abs-state.json> [--expected-revision|--rev <N>] [--compact] [options]',
    '  batch <abs-state.json> --expected-revision|--rev <N> --data <JSON|-> [--compact]',
    '  checkpoint <abs-state.json> --expected-revision|--rev <N> --data <JSON|-> [--compact]',
    '  pack <write|check> <abs-state.json>',
    '  handoff <prepare|claim|status> <abs-state.json> [--session <id>] [--id <hash>]',
    '  relay export <abs-state.json> --session <id> [--out <file>]',
    '  relay import <bundle-file|-> --cwd <dir> --session <id> [--task-id <id>] [--ignore-legacy]',
  ].join('\n');
}

function parseExpectedRevision(values) {
  const raw = values['expected-revision'] ?? values.rev;
  if (raw === undefined) return undefined;
  return Number(raw);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    console.log(usage());
    return;
  }

  const [group, action, ...rest] = argv;

  if (group === 'install') {
    const hosts = { codex: 'codex', 'claude-code': 'claude-code', cursor: 'cursor', 'grok-build': 'cursor', antigravity: 'antigravity' };
    requireThat(Object.hasOwn(hosts, action ?? ''), 'Usage: auto-ship install <codex|claude-code|cursor|grok-build|antigravity> [adapter flags]');
    const installer = fileURLToPath(new URL(`../../adapters/${hosts[action]}/install.mjs`, import.meta.url));
    requireThat(fs.existsSync(installer), 'Installer assets are unavailable in this skill runtime. Use npx auto-ship install <host> instead.');
    const flags = action === 'grok-build' ? ['--mode', 'grok-build', ...rest] : rest;
    const child = spawnSync(process.execPath, [installer, ...flags], { stdio: 'inherit' });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
    return;
  }

  if (group === 'status') {
    const { values, positionals } = parseArgs({
      args: action ? [action, ...rest] : [], allowPositionals: true,
      options: { tail: { type: 'string' } },
    });
    requireThat(positionals.length === 1, 'Usage: auto-ship status <abs-state.json> [--tail <N>]');
    requireThat(values.tail === undefined || /^\d+$/.test(values.tail), 'status --tail must be a nonnegative safe integer.');
    printJson(taskStatus(positionals[0], { tail: values.tail === undefined ? 8 : Number(values.tail) }));
    return;
  }

  if (group === 'startup') {
    const startupArgs = action ? [action, ...rest] : [];
    const { values, positionals } = parseArgs({
      args: startupArgs,
      allowPositionals: true,
      options: {
        cwd: { type: 'string' },
        policy: { type: 'string' },
        request: { type: 'string' },
        gate: { type: 'string' },
        'check-cmd': { type: 'string', multiple: true },
        'skip-shell-timing': { type: 'boolean' },
      },
    });
    requireThat(
      positionals.length === 0,
      'Usage: auto-ship startup [--cwd <dir>] [--policy <path>] [--request <text>] [--gate <gate>] [--check-cmd <cmd>] [--skip-shell-timing]',
    );
    const cwd = values.cwd || process.cwd();
    const doctor = runDoctor({
      cwd,
      skipShellTiming: Boolean(values['skip-shell-timing']),
    });
    const workspace = inspectWorkspace(cwd);
    const policy = resolvePolicy(cwd, { policyPath: values.policy });
    const brief = values.request
      ? assessBrief(values.request, {
          policy: policy.policy,
          repoRoot: policy.repoRoot,
          verifyCommands: values['check-cmd'] ?? [],
          deliveryGate: values.gate,
        })
      : undefined;
    printJson({
      schemaVersion: 1,
      doctor,
      workspace,
      policy,
      ...(brief ? { brief } : {}),
    });
    return;
  }

  if (group === 'doctor') {
    const doctorArgs = action ? [action, ...rest] : [];
    const { values, positionals } = parseArgs({
      args: doctorArgs,
      allowPositionals: true,
      options: {
        cwd: { type: 'string' },
        deep: { type: 'boolean' },
        'skip-shell-timing': { type: 'boolean' },
      },
    });
    requireThat(positionals.length === 0, 'Usage: auto-ship doctor [--cwd <dir>] [--deep] [--skip-shell-timing]');
    printJson(
      runDoctor({
        cwd: values.cwd || process.cwd(),
        deep: Boolean(values.deep),
        skipShellTiming: Boolean(values['skip-shell-timing']),
      }),
    );
    return;
  }

  if (group === 'workspace') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { cwd: { type: 'string' }, 'state-dir': { type: 'string' }, compact: { type: 'boolean' } },
    });
    requireThat(positionals.length === 0, 'Unexpected positional arguments for workspace command.');
    const cwd = values.cwd || process.cwd();
    if (action === 'inspect') {
      printJson(inspectWorkspace(cwd));
      return;
    }
    if (action === 'candidate') {
      const resolved = resolvePolicy(cwd);
      const stateDir = values['state-dir'] ?? resolved.policy.stateDir;
      printJson(computeCandidate(resolved.repoRoot, { stateDir }));
      return;
    }
    throw new Error(`Unknown workspace action: ${action}`);
  }

  if (group === 'policy') {
    requireThat(action === 'resolve', `Unknown policy action: ${action}`);
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { cwd: { type: 'string' }, policy: { type: 'string' } },
    });
    requireThat(positionals.length === 0, 'Unexpected positional arguments for policy resolve.');
    printJson(resolvePolicy(values.cwd || process.cwd(), { policyPath: values.policy }));
    return;
  }

  if (group === 'pack-policy') {
    requireThat(action === 'apply', `Unknown pack-policy action: ${action}`);
    const { values, positionals } = parseArgs({
      args: rest, allowPositionals: true,
      options: { cwd: { type: 'string' }, out: { type: 'string' }, force: { type: 'boolean' } },
    });
    requireThat(positionals.length === 1, 'Usage: auto-ship pack-policy apply <pack.json> [--cwd <repo>] [--out <path>] [--force]');
    printJson(applyPackPolicy(positionals[0], { cwd: values.cwd, out: values.out, force: values.force }));
    return;
  }

  if (group === 'brief') {
    requireThat(action === 'assess', `Unknown brief action: ${action}`);
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        request: { type: 'string' },
        cwd: { type: 'string' },
        gate: { type: 'string' },
        'check-cmd': { type: 'string', multiple: true },
        format: { type: 'string' },
        data: { type: 'string' },
      },
    });
    requireThat(positionals.length === 0, 'Unexpected positional arguments for brief assess.');
    const resolved = values.cwd ? resolvePolicy(values.cwd) : { policy: undefined, repoRoot: undefined };
    const extra = values.data ? readDataOption(values.data) : {};
    const requestText = values.request ?? extra.request;
    const verifyCommands = [
      ...(values['check-cmd'] ?? []),
      ...(Array.isArray(extra.verifyCommands) ? extra.verifyCommands : []),
    ];
    const assessed = assessBrief(requestText, {
      policy: resolved.policy,
      repoRoot: resolved.repoRoot,
      verifyCommands,
      deliveryGate: values.gate ?? extra.deliveryGate,
      scope: extra.scope,
      acceptance: extra.acceptance,
      prohibitions: extra.prohibitions,
      stopPoints: extra.stopPoints,
    });
    if (values.format === 'md') {
      console.log(formatBriefMarkdown(assessed.brief));
    } else {
      printJson(assessed);
    }
    return;
  }

  if (group === 'batch') {
    const batchArgs = action ? [action, ...rest] : [];
    const { values, positionals } = parseArgs({
      args: batchArgs,
      allowPositionals: true,
      options: {
        data: { type: 'string' },
        'expected-revision': { type: 'string' },
        rev: { type: 'string' },
        compact: { type: 'boolean' },
        'no-notify': { type: 'boolean' },
      },
    });
    const [statePath, ...extra] = positionals;
    requireThat(
      statePath && path.isAbsolute(statePath) && path.basename(statePath) === 'state.json' && extra.length === 0,
      'Usage: auto-ship batch <abs-state.json> --expected-revision|--rev <N> --data <JSON|-> [--compact]',
    );
    const expectedRevision = parseExpectedRevision(values);
    const payload = readDataOption(values.data);
    const ops = Array.isArray(payload) ? payload : payload?.ops;
    const before = readTaskState(statePath);
    const result = batchState(statePath, ops, expectedRevision);
    const notice = await notifyMilestone(statePath, result.state, { before, reviews: ops.filter(op => op.command === 'record-review').map(op => op.data), noNotify: values['no-notify'] });
    printJson(
      values.compact
        ? {
            startingRevision: result.startingRevision,
            appliedCount: result.appliedCount,
            ...compactStateSummary(result.state),
            ...notice,
          }
        : { ...result, ...notice },
    );
    return;
  }

  if (group === 'checkpoint') {
    const cpArgs = action ? [action, ...rest] : [];
    const { values, positionals } = parseArgs({
      args: cpArgs,
      allowPositionals: true,
      options: {
        data: { type: 'string' },
        'expected-revision': { type: 'string' },
        rev: { type: 'string' },
        compact: { type: 'boolean' },
        'no-notify': { type: 'boolean' },
      },
    });
    const [statePath, ...extra] = positionals;
    requireThat(
      statePath && path.isAbsolute(statePath) && path.basename(statePath) === 'state.json' && extra.length === 0,
      'Usage: auto-ship checkpoint <abs-state.json> --expected-revision|--rev <N> --data <JSON|-> [--compact]',
    );
    const expectedRevision = parseExpectedRevision(values);
    const payload = readDataOption(values.data);
    validateCheckpointPayload(payload);
    const before = readTaskState(statePath);
    const receipt = runCheckpoint(statePath, payload, expectedRevision);
    printJson({ ...receipt, ...await notifyMilestone(statePath, readTaskState(statePath), { before, review: payload.review, noNotify: values['no-notify'] }) });
    return;
  }

  if (group === 'state') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        data: { type: 'string' },
        'expected-revision': { type: 'string' },
        rev: { type: 'string' },
        compact: { type: 'boolean' },
        'no-notify': { type: 'boolean' },
        goal: { type: 'string' },
        checkout: { type: 'string' },
        'explicit-resume': { type: 'boolean' },
        'new-task': { type: 'boolean' },
        'reference-only': { type: 'boolean' },
      },
    });
    const [statePath, ...extra] = positionals;
    requireThat(
      statePath && path.isAbsolute(statePath) && path.basename(statePath) === 'state.json' && extra.length === 0,
      'State commands require an absolute path ending with state.json.',
    );

    // Anti-hijacking: evaluate --new-task / --reference-only BEFORE reading any file.
    if (action === 'check-resume' && (values['new-task'] || values['reference-only'])) {
      printJson(
        resumeEligibility(null, {
          newTask: Boolean(values['new-task']),
          referenceOnly: Boolean(values['reference-only']),
        }),
      );
      return;
    }

    if (action === 'show' || action === 'validate') {
      const st = readTaskState(statePath);
      printJson(values.compact ? compactStateSummary(st) : st);
      return;
    }

    if (action === 'check-resume') {
      printJson(
        resumeEligibility(readTaskState(statePath), {
          explicitResume: Boolean(values['explicit-resume']),
          goal: values.goal,
          checkout: values.checkout,
        }),
      );
      return;
    }

    const expectedRevision = parseExpectedRevision(values);

    const allowEmptyData = ['sync-candidate', 'resume-paused', 'complete'].includes(action);
    const data =
      values.data !== undefined
        ? readDataOption(values.data)
        : allowEmptyData
          ? {}
          : readDataOption(undefined);

    const before = action === 'init' ? undefined : readTaskState(statePath);
    const updated = updateState(statePath, action, data, expectedRevision);
    const notice = await notifyMilestone(statePath, updated, { before, review: action === 'record-review' ? data : undefined, noNotify: values['no-notify'] });
    printJson({ ...(values.compact ? compactStateSummary(updated) : updated), ...notice });
    return;
  }

  if (group === 'pack') {
    const [statePath, ...extra] = rest;
    requireThat(
      ['write', 'check'].includes(action) &&
        statePath &&
        path.isAbsolute(statePath) &&
        path.basename(statePath) === 'state.json' &&
        extra.length === 0,
      'Usage: auto-ship pack <write|check> <abs-state.json>',
    );
    if (action === 'write') {
      const content = fs.readFileSync(0);
      printJson(writeResumePack(statePath, content));
    } else {
      printJson(checkResumePack(statePath));
    }
    return;
  }

  if (group === 'handoff') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { id: { type: 'string' }, session: { type: 'string' }, 'no-notify': { type: 'boolean' } },
    });
    const [statePath, ...extra] = positionals;
    requireThat(
      statePath && extra.length === 0,
      'Usage: auto-ship handoff <prepare|claim|status> <abs-state.json> [--session ID] [--id HASH]',
    );
    const before = action === 'status' ? undefined : readTaskState(statePath);
    const receipt = handoff(action, statePath, values);
    printJson(action === 'status' ? receipt : { ...receipt, ...await notifyMilestone(statePath, readTaskState(statePath), { before, claim: action === 'claim' && before.owner !== values.session, noNotify: values['no-notify'] }) });
    return;
  }

  if (group === 'relay') {
    if (action === 'export') {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { session: { type: 'string' }, out: { type: 'string' } },
      });
      const [statePath, ...extra] = positionals;
      requireThat(
        statePath && extra.length === 0,
        'Usage: auto-ship relay export <abs-state.json> --session <id> [--out <file>]',
      );
      printJson(relayExport(statePath, { session: values.session, outPath: values.out }));
      return;
    }
    if (action === 'import') {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          cwd: { type: 'string' },
          session: { type: 'string' },
          'task-id': { type: 'string' },
          'ignore-legacy': { type: 'boolean' },
        },
      });
      const [bundleArg, ...extra] = positionals;
      requireThat(
        bundleArg && extra.length === 0,
        'Usage: auto-ship relay import <bundle-file|-> --cwd <dir> --session <id> [--task-id <id>] [--ignore-legacy]',
      );
      const source = bundleArg === '-'
        ? fs.readFileSync(0, 'utf8')
        : fs.readFileSync(path.resolve(bundleArg), 'utf8');
      printJson(
        relayImport(source, {
          cwd: values.cwd || process.cwd(),
          session: values.session,
          taskId: values['task-id'],
          ignoreLegacy: Boolean(values['ignore-legacy']),
        }),
      );
      return;
    }
    throw new Error(`Unknown relay action: ${action}`);
  }

  throw new Error(`Unknown command group: ${group}\n\n${usage()}`);
}

try {
  await main();
} catch (error) {
  if (error?.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' || error?.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
    console.error(`${error.message}\n\n${usage()}`);
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
}
