import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { applyTemplatePackToPolicy } from './extensions.mjs';
import { parseUniqueJSON, requireThat } from './json.mjs';
import { resolvePolicy, validatePolicy } from './policy.mjs';
import { isWithin } from './workspace.mjs';

// Only declarative data is merged; applying a pack never executes its checks.
export function applyPackPolicy(packPath, { cwd = process.cwd(), out = '.auto-ship.json', force = false } = {}) {
  const resolved = resolvePolicy(cwd);
  const target = path.resolve(resolved.repoRoot, out);
  requireThat(isWithin(resolved.repoRoot, target) && target !== resolved.repoRoot, '--out must stay inside the target repository.');
  // Reject symlinks at every output component, including dangling links.
  let cursor = resolved.repoRoot;
  for (const part of path.relative(resolved.repoRoot, target).split(path.sep)) {
    cursor = path.join(cursor, part);
    let stat;
    try { stat = fs.lstatSync(cursor); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    requireThat(!stat?.isSymbolicLink(), `Refusing symlink output: ${cursor}`);
    if (stat) requireThat(cursor === target ? stat.isFile() : stat.isDirectory(), `Invalid output path: ${cursor}`);
  }
  const exists = fs.existsSync(target);
  const source = exists ? target : resolved.policyPath;
  const rawBase = source ? parseUniqueJSON(fs.readFileSync(source, 'utf8')) : {};
  const base = validatePolicy(rawBase);
  const pack = parseUniqueJSON(fs.readFileSync(path.resolve(cwd, packPath), 'utf8'));
  const policy = applyTemplatePackToPolicy(base, pack);
  const conflicts = [];
  for (const section of ['delivery', 'review', 'checks', 'budgets']) {
    for (const key of Object.keys(pack[section] ?? {})) {
      if (Object.hasOwn(rawBase[section] ?? {}, key) &&
          JSON.stringify(rawBase[section][key]) !== JSON.stringify(policy[section][key])) conflicts.push(`${section}.${key}`);
    }
  }
  requireThat(force || conflicts.length === 0, `Existing policy fields would change: ${conflicts.join(', ')}. Use --force to overwrite those fields.`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = path.join(path.dirname(target), `.pack-policy-${randomUUID()}.tmp`);
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(policy, null, 2) + '\n'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    if (exists) fs.renameSync(temporary, target);
    else fs.linkSync(temporary, target); // Do not clobber a concurrent creation.
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  return { applied: true, packId: pack.id, policyPath: target, overwrittenFields: conflicts, policy };
}
