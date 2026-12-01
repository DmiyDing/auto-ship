#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseUniqueJSON } from '../../core/src/json.mjs';
import { assertSafePath, preflight, installSkill, writeFile } from '../install-utils.mjs';
const source = path.dirname(fileURLToPath(import.meta.url));
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

export function installClaudeCodeSkill({ targetDir = path.join(os.homedir(), '.claude/skills/auto-ship'), withHooks = false, dryRun = false, force = false } = {}) {
  const destination = path.resolve(targetDir);
  if (path.basename(destination) !== 'auto-ship') throw new Error('Target must end with auto-ship; sibling skills are protected.');
  preflight(destination, force);
  const settingsPath = path.resolve(destination, '../../settings.json');
  const cap = parseUniqueJSON(fs.readFileSync(path.join(source, 'capabilities.json'), 'utf8'));
  let settings;
  if (withHooks) {
    assertSafePath(settingsPath);
    settings = fs.existsSync(settingsPath) ? parseUniqueJSON(fs.readFileSync(settingsPath, 'utf8')) : {};
    if (!settings || Array.isArray(settings) || typeof settings !== 'object' || (settings.hooks !== undefined && (!settings.hooks || Array.isArray(settings.hooks) || typeof settings.hooks !== 'object'))) throw new Error('Invalid Claude settings/hooks object.');
    settings.hooks ??= {};
    for (const [event, script] of [['PreToolUse', 'pre-tool-use'], ['Stop', 'stop']]) {
      const entries = settings.hooks[event] ?? [];
      if (!Array.isArray(entries)) throw new Error(`Invalid hooks.${event}.`);
      const command = `node ${quote(path.join(destination, 'hooks', script + '.mjs'))}`;
      // Preserve every unrelated hook; exact command deduplication makes refresh idempotent.
      const exists = entries.some(entry =>
        (event !== 'PreToolUse' || [undefined, '', '*', '.*'].includes(entry.matcher)) &&
        entry.hooks?.some(hook => hook.type === 'command' && hook.command === command && hook.async !== true));
      settings.hooks[event] = exists ? entries : [...entries, { ...(event === 'PreToolUse' ? { matcher: '.*' } : {}), hooks: [{ type: 'command', command }] }];
    }
    cap.degradationLevel = 'L3-hook-enforced';
    cap.capabilities.toolHooks = true;
    cap.capabilities.approvalInterception = 'PreToolUse/Stop';
    cap.assuranceLayers.hostInterception = 'task-scoped-hooks';
  }
  const plan = { action: dryRun ? 'dry-run' : 'installed', adapter: 'claude-code', destination, withHooks, settingsPath: withHooks ? settingsPath : null, degradationLevel: cap.degradationLevel };
  if (dryRun) return plan;
  installSkill(source, path.resolve(source, '../../core'), destination, cap);
  if (settings) writeFile(settingsPath, JSON.stringify(settings, null, 2) + '\n');
  return plan;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { target: { type: 'string' }, 'with-hooks': { type: 'boolean' }, 'dry-run': { type: 'boolean' }, force: { type: 'boolean' } } });
    if (positionals.length) throw new Error('Unexpected positional arguments.');
    console.log(JSON.stringify(installClaudeCodeSkill({ targetDir: values.target, withHooks: values['with-hooks'], dryRun: values['dry-run'], force: values.force }), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
