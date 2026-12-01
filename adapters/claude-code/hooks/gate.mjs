import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const core = fs.existsSync(path.join(here, '../runtime/core'))
  ? path.resolve(here, '../runtime/core') : path.resolve(here, '../../../core');
const { validateHookDecision } = await import(pathToFileURL(path.join(core, 'src/extensions.mjs')));
const { canonicalPath, sameCanonicalPath } = await import(pathToFileURL(path.join(core, 'src/workspace.mjs')));
const { resolvePolicy } = await import(pathToFileURL(path.join(core, 'src/policy.mjs')));
const { parseUniqueJSON } = await import(pathToFileURL(path.join(core, 'src/json.mjs')));
const { readTaskState, assertCanonicalStatePath } = await import(pathToFileURL(path.join(core, 'src/state.mjs')));

export function decide(event, input) {
  const result = (action, reason) => validateHookDecision({ event, action, reason, exitCode: action === 'block' ? 2 : 0 });
  if (!input || typeof input.cwd !== 'string' || typeof input.session_id !== 'string') return result('allow', 'No task association.');
  const git = spawnSync('git', ['-C', input.cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))) });
  if (git.status !== 0) return result('allow', 'Not a Git checkout.');
  const root = canonicalPath(git.stdout);
  const { policy } = resolvePolicy(root);
  const tasks = path.join(root, policy.stateDir);
  if (!fs.existsSync(tasks)) return result('allow', 'No auto-ship tasks.');
  for (const entry of fs.readdirSync(tasks, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(tasks, entry.name, 'state.json');
    if (!fs.existsSync(file)) continue;
    // Inspect identity before validation, so another host/session never gates this one.
    const raw = parseUniqueJSON(fs.readFileSync(file, 'utf8'));
    if (raw.owner !== `claude-code:${input.session_id}` || typeof raw.checkout !== 'string' || !sameCanonicalPath(raw.checkout, root)) continue;
    assertCanonicalStatePath(file, root, policy.stateDir);
    const state = readTaskState(file);
    if (state.phase === 'brief-pending' || state.brief.status === 'draft') return result('block', 'auto-ship: brief-pending; confirm the brief through the CLI after explicit user approval.');
    if (Object.values(state.effects).some(effect => effect.status === 'unknown')) return result('block', 'auto-ship: unknown external effect; reconcile through the CLI before continuing.');
  }
  return result('allow', 'No unresolved task gates.');
}

export function run(event) {
  try {
    const decision = decide(event, parseUniqueJSON(fs.readFileSync(0, 'utf8')));
    if (decision.exitCode === 2) process.stderr.write(decision.reason + '\n');
    process.exitCode = decision.exitCode;
  } catch (error) {
    // Host treats exit 1 as non-blocking; unsafe associated state must fail closed.
    process.stderr.write(`auto-ship hook could not verify state: ${error.message}\n`);
    process.exitCode = 2;
  }
}
