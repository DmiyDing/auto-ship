import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { canonicalPath, sameCanonicalPath, inspectWorkspace } from '../../core/src/workspace.mjs';
import { computeCandidate } from '../../core/src/candidate.mjs';
import { resolvePolicy } from '../../core/src/policy.mjs';
import { createTempGitRepo } from '../helpers.mjs';

test('canonical paths use native resolution and accept Git LF / CRLF without trimming spaces', t => {
  const repo = createTempGitRepo();
  try {
    const expected = fs.realpathSync.native(repo.dir);
    assert.equal(canonicalPath(repo.dir + '\n'), expected);
    assert.equal(canonicalPath(repo.dir + '\r\n'), expected);
    const spaced = path.join(repo.dir, ' space ');
    fs.mkdirSync(spaced);
    assert.equal(canonicalPath(spaced), fs.realpathSync.native(spaced));
    assert.equal(sameCanonicalPath(spaced, repo.dir), false);
    assert.throws(() => canonicalPath(path.join(repo.dir, 'missing')), /ENOENT/);
    const native = fs.realpathSync.native;
    const calls = [];
    t.mock.method(fs.realpathSync, 'native', p => { calls.push(p); return native(p); });
    assert.equal(sameCanonicalPath(repo.dir, repo.dir + '\r\n'), true);
    assert.deepEqual(calls, [repo.dir, repo.dir]);
  } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
});

test('Windows 8.3 and case aliases identify the same candidate, policy and nested workspace', { skip: process.platform !== 'win32' }, () => {
  const repo = createTempGitRepo('auto-ship-long-directory-');
  try {
    const short = execFileSync('cmd.exe', ['/d', '/c', `for %I in ("${repo.dir}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true }).replace(/\r?\n$/, '');
    assert.equal(canonicalPath(short), canonicalPath(repo.dir));
    assert.equal(sameCanonicalPath(short.toUpperCase(), repo.dir.toLowerCase()), true);
    assert.deepEqual(computeCandidate(short), computeCandidate(repo.dir));
    assert.equal(resolvePolicy(short).repoRoot, canonicalPath(repo.dir));
    fs.mkdirSync(path.join(repo.dir, 'nested'));
    assert.equal(inspectWorkspace(path.join(short, 'nested')).workspaceRoot, canonicalPath(repo.dir));
  } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
});
