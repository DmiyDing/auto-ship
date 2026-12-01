#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { requireThat } from '../../core/src/json.mjs';

const PROTECTED_SIBLINGS = new Set(['codex-dev', 'codex-relay']);

function repoRootFromHere() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '..', '..');
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function installAntigravitySkill({
  scope = 'global',
  cwd = process.cwd(),
  skillsRoot,
  targetDir,
  force = false,
  dryRun = false,
} = {}) {
  requireThat(
    scope === 'global' || scope === 'workspace',
    'scope must be "global" (~/.gemini/config/skills) or "workspace" (<cwd>/.agents/skills).',
  );

  const repoRoot = repoRootFromHere();
  const defaultRoot =
    scope === 'workspace'
      ? path.join(path.resolve(cwd), '.agents', 'skills')
      : path.join(os.homedir(), '.gemini', 'config', 'skills');

  const destination = targetDir
    ? path.resolve(targetDir)
    : path.join(path.resolve(skillsRoot ?? defaultRoot), 'auto-ship');

  const baseName = path.basename(destination);
  requireThat(
    !PROTECTED_SIBLINGS.has(baseName),
    `Refusing to install into protected sibling skill directory: ${baseName}`,
  );
  requireThat(
    baseName === 'auto-ship' || targetDir !== undefined,
    'Install target must end with "auto-ship" unless explicitly overridden.',
  );

  if (fs.existsSync(destination) && !force) {
    throw new Error(
      `Target directory already exists: ${destination}. Pass --force to refresh auto-ship (existing sibling skills are never touched).`,
    );
  }

  const skillSrc = path.join(repoRoot, 'adapters', 'antigravity', 'skills', 'auto-ship');
  const coreSrc = path.join(repoRoot, 'core');
  const capabilitiesSrc = path.join(repoRoot, 'adapters', 'antigravity', 'capabilities.json');

  const plan = {
    action: dryRun ? 'dry-run' : 'installed',
    adapter: 'antigravity',
    scope,
    destination,
    files: [
      'SKILL.md',
      'capabilities.json',
      'references/cross-host-relay.md',
      'resources/handoff-template.md',
      'runtime/core/bin/auto-ship.mjs',
      'runtime/core/src/*',
    ],
  };

  if (dryRun) return plan;

  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const stageDir = fs.mkdtempSync(path.join(parent, '.auto-ship-install-'));

  try {
    copyDir(skillSrc, stageDir);
    fs.copyFileSync(capabilitiesSrc, path.join(stageDir, 'capabilities.json'));
    copyDir(coreSrc, path.join(stageDir, 'runtime', 'core'));

    if (fs.existsSync(destination)) {
      fs.rmSync(destination, { recursive: true, force: true });
    }
    fs.renameSync(stageDir, destination);
  } catch (error) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    throw error;
  }

  return plan;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        scope: { type: 'string' },
        cwd: { type: 'string' },
        'skills-root': { type: 'string' },
        target: { type: 'string' },
        force: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
      },
    });
    requireThat(
      positionals.length === 0,
      'Usage: node adapters/antigravity/install.mjs [--scope global|workspace] [--cwd <dir>] [--skills-root <dir> | --target <dir>] [--force] [--dry-run]',
    );
    const result = installAntigravitySkill({
      scope: values.scope ?? 'global',
      cwd: values.cwd ?? process.cwd(),
      skillsRoot: values['skills-root'],
      targetDir: values.target,
      force: Boolean(values.force),
      dryRun: Boolean(values['dry-run']),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
