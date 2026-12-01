import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_POLICY, GIT_OID_PATTERN } from './defaults.mjs';
import { requireThat } from './json.mjs';
import { normalizeRelativeDir } from './policy.mjs';
import { canonicalPath, sameCanonicalPath, git } from './workspace.mjs';

function isExcludedPath(relPosix, excludePrefixes) {
  for (const prefix of excludePrefixes) {
    if (relPosix === prefix || relPosix.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

function parsePorcelainStatus(text) {
  const entries = text.split('\0');
  const parsed = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const status = entry.slice(0, 2);
    const filePath = entry.slice(3);
    let origPath = null;
    if (/[RC]/.test(status)) {
      origPath = entries[++i] ?? null;
    }
    parsed.push({ status, path: filePath, origPath });
  }
  return parsed;
}

// Compute a deterministic candidate fingerprint over:
//   1. Current Git HEAD OID
//   2. Staged index diff (excluding stateDir)
//   3. Sorted working-tree modified/deleted/untracked file contents (excluding stateDir)
// This guarantees that modifying even a single file without committing changes
// `digest` immediately, while writing checkpoint files inside `stateDir` never
// invalidates the code candidate.
export function computeCandidate(checkout, { stateDir = DEFAULT_POLICY.stateDir, extraExcludes = [] } = {}) {
  const root = canonicalPath(checkout);
  const top = git(root, ['rev-parse', '--show-toplevel']);
  requireThat(top.ok, 'Candidate inspection requires a valid Git repository.');
  const repoRoot = canonicalPath(top.text);
  requireThat(sameCanonicalPath(repoRoot, root), 'Candidate checkout must be the Git worktree root.');

  const headRes = git(root, ['rev-parse', '--verify', 'HEAD']);
  requireThat(headRes.ok, 'Repository HEAD is unavailable; commit an initial baseline first.');
  const head = headRes.text.trim();
  requireThat(GIT_OID_PATTERN.test(head), `Unexpected Git HEAD OID: ${head}`);

  const normalizedStateDir = normalizeRelativeDir(stateDir, 'stateDir');
  const excludePrefixes = [
    normalizedStateDir,
    ...extraExcludes.map(p => normalizeRelativeDir(p, 'excludePrefix')),
  ];

  const statusRes = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  requireThat(statusRes.ok, 'Failed to read Git working-tree status.');

  const rawEntries = parsePorcelainStatus(statusRes.text);
  const relevantEntries = rawEntries
    .filter(e => !isExcludedPath(e.path, excludePrefixes))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.status.localeCompare(b.status)));

  // Include staged index state for paths outside excludePrefixes so staging
  // changes is also captured even if worktree matches.
  const pathspecs = ['--', '.', ...excludePrefixes.map(p => `:(exclude)${p}`)];
  const stagedRes = git(root, ['diff', '--cached', '--binary', '--no-ext-diff', ...pathspecs], {
    encoding: 'buffer',
  });
  requireThat(stagedRes.ok, 'Failed to read staged Git index diff.');

  const hasher = createHash('sha256');
  hasher.update('auto-ship-candidate-v1\0');
  hasher.update(`head:${head}\0`);
  hasher.update('staged-len:');
  hasher.update(String(stagedRes.text.length));
  hasher.update('\0');
  hasher.update(stagedRes.text);
  hasher.update('\0entries:\0');

  for (const entry of relevantEntries) {
    hasher.update(`${entry.status}\0${entry.path}\0${entry.origPath ?? ''}\0`);
    const absPath = path.join(root, entry.path);
    let stat;
    try {
      stat = fs.lstatSync(absPath);
    } catch (error) {
      if (error.code === 'ENOENT') {
        hasher.update('MISSING\0');
        continue;
      }
      throw error;
    }
    if (stat.isSymbolicLink()) {
      hasher.update(`SYMLINK:${fs.readlinkSync(absPath)}\0`);
    } else if (stat.isFile()) {
      const content = fs.readFileSync(absPath);
      hasher.update(`FILE:${stat.mode & 0o777}:${content.length}:`);
      hasher.update(content);
      hasher.update('\0');
    } else if (stat.isDirectory()) {
      hasher.update('DIR\0');
    }
  }

  return {
    head,
    dirty: relevantEntries.length > 0,
    digest: hasher.digest('hex'),
    changedFiles: relevantEntries.map(e => ({ status: e.status, path: e.path })),
  };
}
