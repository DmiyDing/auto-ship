import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installAntigravitySkill } from '../../adapters/antigravity/install.mjs';
import { parseUniqueJSON } from '../../core/src/json.mjs';
import { REPO_ROOT } from '../helpers.mjs';

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(match, 'SKILL.md must begin with YAML frontmatter delimited by ---');
  return match[1];
}

test('Antigravity adapter capabilities manifest declares L1 honestly without overclaiming', () => {
  const capPath = path.join(REPO_ROOT, 'adapters', 'antigravity', 'capabilities.json');
  const cap = parseUniqueJSON(fs.readFileSync(capPath, 'utf8'));
  assert.equal(cap.schemaVersion, 1);
  assert.equal(cap.adapter, 'antigravity');
  assert.equal(cap.sessionIdPrefix, 'antigravity');
  assert.equal(cap.degradationLevel, 'L1-cli-enforced');
  assert.equal(cap.capabilities.telemetry, 'none');
  assert.equal(cap.capabilities.toolHooks, false);
  assert.equal(cap.capabilities.structuredQuestionUI, 'native-choice-tool');
});

test('Antigravity SKILL.md follows frontmatter specification and cross-host relay contract', () => {
  const skillPath = path.join(
    REPO_ROOT,
    'adapters',
    'antigravity',
    'skills',
    'auto-ship',
    'SKILL.md',
  );
  const content = fs.readFileSync(skillPath, 'utf8');
  const frontmatter = parseFrontmatter(content);
  assert.match(frontmatter, /^name:\s*auto-ship\s*$/m);
  assert.match(frontmatter, /^description:/m);
  assert.match(content, /brief assess/);
  assert.match(content, /sync-candidate/);
  assert.match(content, /antigravity:<conversation-id>/);
  assert.match(content, /cross-host-relay\.md/);
});

test('Antigravity installer supports dry-run and self-contained side-by-side install without touching siblings', () => {
  const skillsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-skills-root-'));
  try {
    // Existing unrelated sibling skills must remain untouched
    const existingDir = path.join(skillsRoot, 'my-custom-skill');
    fs.mkdirSync(existingDir, { recursive: true });
    const sentinel = '# untouched custom skill\n';
    fs.writeFileSync(path.join(existingDir, 'SKILL.md'), sentinel, 'utf8');

    // Dry-run does not create destination
    const dryPlan = installAntigravitySkill({ skillsRoot, dryRun: true });
    assert.equal(dryPlan.action, 'dry-run');
    assert.equal(dryPlan.destination, path.join(skillsRoot, 'auto-ship'));
    assert.equal(fs.existsSync(dryPlan.destination), false);

    // Protected sibling targets are rejected
    assert.throws(
      () => installAntigravitySkill({ targetDir: path.join(skillsRoot, 'codex-dev'), force: true }),
      /protected sibling/i,
    );

    // Actual install into isolated skillsRoot
    const installed = installAntigravitySkill({ skillsRoot });
    assert.equal(installed.action, 'installed');
    const dest = path.join(skillsRoot, 'auto-ship');
    assert.ok(fs.existsSync(path.join(dest, 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(dest, 'capabilities.json')));
    assert.ok(fs.existsSync(path.join(dest, 'references', 'cross-host-relay.md')));
    assert.ok(fs.existsSync(path.join(dest, 'resources', 'handoff-template.md')));

    // Refuses overwrite without --force
    assert.throws(() => installAntigravitySkill({ skillsRoot }), /already exists/i);

    // Installed runtime CLI works standalone
    const cliRes = spawnSync(
      process.execPath,
      [path.join(dest, 'runtime', 'core', 'bin', 'auto-ship.mjs'), '--help'],
      { encoding: 'utf8' },
    );
    assert.equal(cliRes.status, 0);
    assert.match(cliRes.stdout, /Usage: auto-ship/);

    // Existing sibling skill untouched
    assert.equal(fs.readFileSync(path.join(existingDir, 'SKILL.md'), 'utf8'), sentinel);
  } finally {
    fs.rmSync(skillsRoot, { recursive: true, force: true });
  }
});
