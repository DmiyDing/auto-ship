import fs from 'node:fs';
import path from 'node:path';

// Never follow an existing symlink while replacing installer-owned paths.
export function assertSafePath(target) {
  let cursor = path.resolve(target);
  while (true) {
    if (fs.existsSync(cursor) || (() => { try { return fs.lstatSync(cursor).isSymbolicLink(); } catch { return false; } })()) {
      if (fs.lstatSync(cursor).isSymbolicLink()) throw new Error(`Refusing symlink: ${cursor}`);
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
}

export function preflight(target, force) {
  assertSafePath(target);
  if (fs.existsSync(target) && !force) throw new Error(`Target already exists: ${target}; use --force.`);
}

export function installSkill(source, core, destination, capabilities) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(destination), '.auto-ship-install-'));
  try {
    fs.copyFileSync(path.join(source, 'SKILL.md'), path.join(stage, 'SKILL.md'));
    fs.writeFileSync(path.join(stage, 'capabilities.json'), JSON.stringify(capabilities, null, 2) + '\n');
    fs.cpSync(core, path.join(stage, 'runtime/core'), { recursive: true });
    if (fs.existsSync(path.join(source, 'hooks'))) fs.cpSync(path.join(source, 'hooks'), path.join(stage, 'hooks'), { recursive: true });
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(stage, destination);
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

export function writeFile(target, value) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, value);
}
