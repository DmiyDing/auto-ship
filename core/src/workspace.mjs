import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { probeHostExecution } from './probe.mjs';

// Git may return CRLF and Windows 8.3 aliases. Resolve through the native API
// before comparing identities; do not trim meaningful spaces in file names.
export function canonicalPath(p) {
  return fs.realpathSync.native(p.replace(/\r?\n$/, '')).replace(/\r?\n$/, '');
}

export function sameCanonicalPath(a, b) {
  const left = canonicalPath(a);
  const right = canonicalPath(b);
  return process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function cleanGitEnv() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  return { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
}

export function git(cwd, args, { encoding = 'utf8', maxBuffer = 16 * 1024 * 1024 } = {}) {
  try {
    const text = execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', cwd, ...args], {
      encoding,
      timeout: 10_000,
      maxBuffer,
      env: cleanGitEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, text };
  } catch (error) {
    const stderr = String(error.stderr ?? '');
    const kind = error.code === 'ENOENT'
      ? 'missing-git'
      : /not a git repository/i.test(stderr)
        ? 'non-git'
        : 'git-read-failed';
    return { ok: false, kind, stderr };
  }
}

export function isWithin(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

function localFile(root, relative, warnings) {
  const candidate = path.join(root, relative);
  try {
    const resolved = canonicalPath(candidate);
    if (!isWithin(root, resolved)) {
      warnings.push(`Skipped ${relative}: symlink resolves outside its checkout.`);
      return null;
    }
    return fs.statSync(resolved).isFile() ? candidate : null;
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
      warnings.push(`Cannot inspect ${relative}: ${error.code || 'read error'}.`);
    }
    return null;
  }
}

function parseWorktrees(text) {
  const records = [];
  for (const token of text.split('\0')) {
    if (token.startsWith('worktree ')) {
      records.push({ path: token.slice(9), head: null, branch: null, detached: false });
    } else if (records.length > 0) {
      const record = records.at(-1);
      if (token.startsWith('HEAD ')) record.head = token.slice(5);
      else if (token.startsWith('branch ')) record.branch = token.slice(7).replace(/^refs\/heads\//, '');
      else if (token === 'detached') record.detached = true;
      else if (token.startsWith('locked')) record.locked = true;
    }
  }
  return records;
}

function parseStatusSummary(text) {
  const entries = text.split('\0');
  const paths = [];
  let tracked = 0;
  let untracked = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const status = entry.slice(0, 2);
    if (status === '??') untracked++;
    else tracked++;
    if (paths.length < 20) paths.push({ status, path: entry.slice(3) });
    if (/[RC]/.test(status)) i++;
  }
  return {
    tracked,
    untracked,
    total: tracked + untracked,
    paths,
    truncated: tracked + untracked > paths.length,
  };
}

// Read-only workspace inspection. Never searches for or auto-selects historical
// task checkpoints so a fresh task cannot be hijacked.
export function inspectWorkspace(directory = process.cwd(), { probeOptions } = {}) {
  const cwd = canonicalPath(directory);
  if (!fs.statSync(cwd).isDirectory()) throw new Error('Workspace must be a directory.');
  const warnings = [];
  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  const root = top.ok ? canonicalPath(top.text) : cwd;
  if (!isWithin(root, cwd)) throw new Error('Git root is not an ancestor of the workspace directory.');

  const hostProbe = probeHostExecution(probeOptions);
  if (hostProbe.deadlockRisk) {
    warnings.push(
      `Host approval deadlock risk detected (${hostProbe.reason}) Recommended flags: ${hostProbe.recommendedCliFlags}`,
    );
  }

  const result = {
    schemaVersion: 1,
    readOnly: true,
    cwd,
    workspaceRoot: root,
    git: { kind: top.ok ? 'repository' : top.kind },
    hostProbe,
    instructionFiles: [],
    policyFile: null,
    warnings,
  };

  const directories = [root];
  if (top.ok && !sameCanonicalPath(cwd, root)) {
    let current = cwd;
    const nested = [];
    while (!sameCanonicalPath(current, root)) {
      nested.unshift(current);
      current = path.dirname(current);
    }
    directories.push(...nested);
  }

  for (const dir of directories) {
    for (const name of ['AGENTS.override.md', 'AGENTS.md']) {
      const file = localFile(root, path.relative(root, path.join(dir, name)), warnings);
      if (file) {
        result.instructionFiles.push(file);
        break;
      }
    }
  }

  for (const rel of ['.auto-ship.json', '.auto-ship/policy.json']) {
    const file = localFile(root, rel, warnings);
    if (file) {
      result.policyFile = file;
      break;
    }
  }

  if (!top.ok) {
    if (top.kind !== 'non-git') warnings.push('Git metadata could not be read; do not assume the checkout is clean.');
    return result;
  }

  const head = git(root, ['rev-parse', '--verify', 'HEAD']);
  const branch = git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const status = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=normal']);
  const listing = git(root, ['worktree', 'list', '--porcelain', '-z']);
  const worktrees = listing.ok ? parseWorktrees(listing.text) : [];
  const primary = worktrees.find(w => {
    try {
      return fs.statSync(path.join(w.path, '.git')).isDirectory();
    } catch {
      return false;
    }
  });

  Object.assign(result.git, {
    head: head.ok ? head.text.trim() : null,
    branch: branch.ok ? branch.text.trim() : null,
    detached: head.ok && !branch.ok,
    dirty: status.ok ? parseStatusSummary(status.text) : null,
    primaryCheckout: primary?.path || null,
    worktreeCount: worktrees.length,
    worktrees: worktrees.slice(0, 8),
    worktreesTruncated: worktrees.length > 8,
  });

  if (!head.ok) warnings.push('HEAD is unavailable (for example, an unborn repository).');
  if (!status.ok) warnings.push('Working-tree status could not be read; dirty state is unknown.');
  if (!listing.ok) warnings.push('Worktree listing failed; worktree ownership cannot be inferred.');

  return result;
}
