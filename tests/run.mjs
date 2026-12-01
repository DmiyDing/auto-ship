#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawTargets = process.argv.slice(2);
const targets = rawTargets.length > 0 ? rawTargets : ['tests'];

function collectTests(targetPath, found = []) {
  const abs = path.resolve(repoRoot, targetPath);
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    if (abs.endsWith('.test.mjs')) found.push(abs);
    return found;
  }
  if (stat.isDirectory()) {
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const child = path.join(abs, entry.name);
      if (entry.isDirectory()) collectTests(child, found);
      else if (entry.isFile() && entry.name.endsWith('.test.mjs')) found.push(child);
    }
  }
  return found;
}

const files = [...new Set(targets.flatMap(t => collectTests(t)))].sort();
if (files.length === 0) {
  console.error('No *.test.mjs files found.');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], {
  cwd: repoRoot,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
