import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CLI_PATH = path.join(REPO_ROOT, 'core', 'bin', 'auto-ship.mjs');

function cleanGitEnv() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );
  return { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
}

export function gitRun(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: cleanGitEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function createTempGitRepo(prefix = 'auto-ship-test-') {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  gitRun(dir, ['init', '-b', 'main']);
  gitRun(dir, ['config', 'user.name', 'Test Engineer']);
  gitRun(dir, ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.auto-ship/\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'src.js'), 'export const value = 1;\n', 'utf8');
  gitRun(dir, ['add', '.gitignore', 'src.js']);
  gitRun(dir, ['commit', '-m', 'chore: initial baseline']);
  const head = gitRun(dir, ['rev-parse', '--verify', 'HEAD']);
  const statePath = path.join(dir, '.auto-ship', 'tasks', 'task-1', 'state.json');

  return {
    dir,
    head,
    statePath,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function runCli(args, { cwd = REPO_ROOT, input, env } = {}) {
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: env ?? process.env,
  });
  return {
    status: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
    json() {
      return JSON.parse(res.stdout);
    },
  };
}
