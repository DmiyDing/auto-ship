import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { installCursorSkill } from '../../adapters/cursor/install.mjs';
import { REPO_ROOT } from '../helpers.mjs';
for (const mode of ['cursor', 'grok-build', 'both']) {
  test(`Cursor/Grok installer ${mode} creates native rules, isolated runtime and preserves siblings`, () => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-install-')));
    try {
      fs.mkdirSync(path.join(root, '.cursor/rules'), { recursive: true });
      fs.writeFileSync(path.join(root, '.cursor/rules/other.mdc'), 'sentinel');
      const args = [path.join(REPO_ROOT, 'adapters/cursor/install.mjs'), '--target', root, '--mode', mode];
      const dry = spawnSync(process.execPath, [...args, '--dry-run'], { encoding: 'utf8' });
      assert.equal(dry.status, 0, dry.stderr);
      assert.equal(fs.existsSync(path.join(root, '.agents')), false);
      const res = spawnSync(process.execPath, args, { encoding: 'utf8' });
      assert.equal(res.status, 0, res.stderr);
      assert.match(fs.readFileSync(path.join(root, '.cursor/rules/auto-ship.mdc'), 'utf8'), /alwaysApply: true/);
      assert.equal(fs.existsSync(path.join(root, '.grok/rules/auto-ship.md')), mode !== 'cursor');
      assert.equal(fs.readFileSync(path.join(root, '.cursor/rules/other.mdc'), 'utf8'), 'sentinel');
      const dest = path.join(root, '.agents/skills/auto-ship');
      const cap = JSON.parse(fs.readFileSync(path.join(dest, 'capabilities.json')));
      assert.equal(cap.degradationLevel, 'L1-cli-enforced');
      assert.equal(cap.host, 'Grok Build (formerly Cursor)');
      assert.equal(cap.capabilities.toolHooks, false);
      assert.throws(() => installCursorSkill({ targetDir: root, mode }), /already exists/);
      installCursorSkill({ targetDir: root, mode, force: true });
      assert.equal(spawnSync(process.execPath, [path.join(dest, 'runtime/core/bin/auto-ship.mjs'), '--help']).status, 0);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
}
test('Cursor installer preflights all rules and rejects symlink parents without partial writes', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-safe-')));
  try {
    fs.mkdirSync(path.join(root, '.grok/rules'), { recursive: true });
    fs.writeFileSync(path.join(root, '.grok/rules/auto-ship.md'), 'existing');
    assert.throws(() => installCursorSkill({ targetDir: root }), /already exists/);
    assert.equal(fs.existsSync(path.join(root, '.agents')), false);
    assert.throws(() => installCursorSkill({ targetDir: root, mode: 'invalid' }), /mode/);
    fs.symlinkSync(path.join(root, '.grok'), path.join(root, '.cursor'));
    assert.throws(() => installCursorSkill({ targetDir: root, force: true }), /symlink/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('New adapter skills preserve alpha.6 startup, review and banner discipline', () => {
  for (const adapter of ['claude-code', 'cursor']) {
    const skill = fs.readFileSync(path.join(REPO_ROOT, 'adapters', adapter, 'SKILL.md'), 'utf8');
    for (const eol of ['\n', '\r\n']) assert.match(skill.replace(/\r?\n/g, eol), /^---\r?\nname: auto-ship/);
    for (const pattern of [/^---\r?\nname: auto-ship/, /startup --cwd/, /checkpoint/, /light.*standard/, /NEVER re-run already-passed/, /non-blocking P3/, /reviewerRequests/, /displayBanner/, /check-resume/]) assert.match(skill, pattern);
  }
});
