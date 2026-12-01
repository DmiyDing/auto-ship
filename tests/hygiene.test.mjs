import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseUniqueJSON } from '../core/src/json.mjs';
import { validatePolicy } from '../core/src/policy.mjs';
import { REPO_ROOT } from './helpers.mjs';

const IGNORED_DIRS = new Set(['.git', 'node_modules', '.auto-ship', '.gstack']);

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

test('Hygiene: zero private project names or local machine absolute paths leaked in repository', () => {
  const files = walkFiles(REPO_ROOT);
  assert.ok(files.length >= 25, `Expected full repository scan, got only ${files.length} files`);

  // Build patterns dynamically so this test file itself contains no literal leaked paths/names.
  const unixUserPath = new RegExp(['/', 'Users', '/[A-Za-z0-9._-]+'].join(''));
  const linuxHomePath = new RegExp(['/', 'home', '/[A-Za-z0-9._-]+'].join(''));
  const winUserPath = new RegExp(['[A-Za-z]:\\\\', 'Users', '\\\\[A-Za-z0-9._-]+'].join(''));
  const privateProjectNames = [
    ['boto', 'gether'].join(''),
    ['auto-ship', '-pri'].join(''),
    ['dsh-', 'superagent'].join(''),
    ['ding', 'dada'].join(''),
  ].map(name => new RegExp(name, 'i'));

  const violations = [];
  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file);
    let content = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    // Only the exact public attribution at EOF in these two docs is allowed.
    // Keep all other occurrences, private repository names and local paths scanned.
    const brand = ['Boto', 'gether'].join('');
    const attribution = `\nBattle-tested in [${brand}](https://dmiyding.github.io/${brand.toLowerCase()}/)\n`;
    if (['README.md', 'SETUP.md'].includes(rel) && content.endsWith(attribution)) {
      content = content.slice(0, -attribution.length);
    }
    // The website's reviewed public hostname is intentional public metadata.
    if (rel.startsWith(`website${path.sep}`) || ['README.md', 'README.en.md'].includes(rel) || rel === 'package.json') {
      content = content.replaceAll(['autoship.', 'ding', 'dada', '.dev'].join(''), 'public-domain.invalid');
    }
    const checks = [
      { label: 'macOS absolute user path', regex: unixUserPath },
      { label: 'Linux absolute home path', regex: linuxHomePath },
      { label: 'Windows absolute user path', regex: winUserPath },
      ...privateProjectNames.map((regex, idx) => ({ label: `private identifier #${idx + 1}`, regex })),
    ];
    for (const check of checks) {
      const match = content.match(check.regex);
      if (match) {
        violations.push(`${rel}: matched ${check.label} (${match[0]})`);
      }
    }
  }

  assert.deepEqual(violations, [], `Found leaked private names or local paths:\n${violations.join('\n')}`);
});

test('Hygiene: all example repo-policy files and adapter capability manifests validate cleanly', () => {
  const examplesDir = path.join(REPO_ROOT, 'examples', 'repo-policy');
  const files = fs.readdirSync(examplesDir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 2);
  for (const file of files) {
    const raw = parseUniqueJSON(fs.readFileSync(path.join(examplesDir, file), 'utf8'));
    const validated = validatePolicy(raw);
    assert.equal(validated.schemaVersion, 1);
  }

  for (const adapter of ['codex', 'antigravity', 'claude-code', 'cursor']) {
    const capFile = path.join(REPO_ROOT, 'adapters', adapter, 'capabilities.json');
    const cap = parseUniqueJSON(fs.readFileSync(capFile, 'utf8'));
    assert.equal(cap.schemaVersion, 1);
    assert.equal(cap.adapter, adapter);
    assert.ok(typeof cap.degradationLevel === 'string' && cap.degradationLevel.startsWith('L'));
  }
});
