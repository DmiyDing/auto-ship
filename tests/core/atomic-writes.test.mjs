import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { updateState } from '../../core/src/state.mjs';
import { relayExport, relayImport } from '../../core/src/relay.mjs';
import { createTempGitRepo, gitRun } from '../helpers.mjs';

test('atomic state, pack, handoff and relay writes flush writable handles (Windows contract)', t => {
  const repo = createTempGitRepo();
  const parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ship-flush-')));
  const open = fs.openSync, close = fs.closeSync, flush = fs.fsyncSync;
  const descriptors = new Map(), flushed = new Set();
  try {
    gitRun(parent, ['clone', repo.dir, 'clone']);
    t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
      const fd = open(file, flags, ...rest);
      descriptors.set(fd, { file, flags });
      return fd;
    });
    t.mock.method(fs, 'closeSync', fd => { descriptors.delete(fd); return close(fd); });
    t.mock.method(fs, 'fsyncSync', fd => {
      const entry = descriptors.get(fd);
      // FlushFileBuffers on Windows requires write access. Emulate that contract
      // on every platform so a read-only staging handle cannot regress silently.
      const writable = typeof entry?.flags === 'number'
        ? Boolean(entry.flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR))
        : /[wa+]/.test(entry?.flags ?? '');
      assert.ok(writable, `fsync requires a writable handle: ${entry?.file}`);
      flushed.add(path.basename(entry.file));
      return flush(fd);
    });
    updateState(repo.statePath, 'init', {
      checkout: repo.dir, owner: 'codex:flush', currentCard: 'Flush', nextAction: 'Relay',
      brief: { goal: 'Portable atomic writes', scope: ['src.js'], acceptance: ['Flush succeeds'],
        prohibitions: [], stopPoints: [], deliveryGate: 'local-candidate', status: 'auto-clear' },
    });
    const outPath = path.join(parent, 'relay.json');
    const exported = relayExport(repo.statePath, { session: 'codex:flush', outPath });
    assert.equal(exported.status, 'exported');
    assert.deepEqual(JSON.parse(fs.readFileSync(outPath, 'utf8')), exported.bundle);
    assert.equal(relayImport(exported.bundle, { cwd: path.join(parent, 'clone'), session: 'codex:next' }).status, 'imported');
    for (const name of ['state.json', 'resume-pack.md', 'record.json', 'relay.json']) assert.ok(flushed.has(name), name);
  } finally {
    t.mock.restoreAll();
    repo.cleanup();
    fs.rmSync(parent, { recursive: true, force: true });
  }
});
