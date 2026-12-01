#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { preflight, assertSafePath, installSkill, writeFile } from '../install-utils.mjs';
const source = path.dirname(fileURLToPath(import.meta.url));
export function installCursorSkill({ targetDir = process.cwd(), mode = 'both', force = false, dryRun = false } = {}) {
  if (!['cursor', 'grok-build', 'both'].includes(mode)) throw new Error('mode must be cursor|grok-build|both.');
  const root = path.resolve(targetDir);
  const destination = path.join(root, '.agents/skills/auto-ship');
  assertSafePath(root);
  const rules = ['.cursor/rules/auto-ship.mdc'];
  if (mode !== 'cursor') rules.push('.grok/rules/auto-ship.md');
  for (const target of [destination, ...rules.map(rule => path.join(root, rule))]) preflight(target, force);
  const plan = { action: dryRun ? 'dry-run' : 'installed', adapter: 'cursor', host: 'Grok Build (formerly Cursor)', destination, mode, rules };
  if (dryRun) return plan;
  const cap = JSON.parse(fs.readFileSync(path.join(source, 'capabilities.json'), 'utf8'));
  installSkill(source, path.resolve(source, '../../core'), destination, cap);
  for (const rule of rules) writeFile(path.join(root, rule), fs.readFileSync(path.join(source, rule)));
  return plan;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { target: { type: 'string' }, mode: { type: 'string' }, 'dry-run': { type: 'boolean' }, force: { type: 'boolean' } } });
    if (positionals.length) throw new Error('Unexpected positional arguments.');
    console.log(JSON.stringify(installCursorSkill({ targetDir: values.target, mode: values.mode, dryRun: values['dry-run'], force: values.force }), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
