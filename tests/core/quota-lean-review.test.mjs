import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assessBrief, assessReviewPolicy } from '../../core/src/brief.mjs';
import { displayBanner } from '../../core/src/timeline.mjs';

test('v0.2.0-alpha.6: reviewPolicy classifies light vs standard tiers deterministically', () => {
  const testOnly = assessBrief('Fix selector in tests/e2e/login.spec.ts');
  assert.equal(testOnly.reviewPolicy.tier, 'light');
  assert.equal(testOnly.reviewPolicy.reuseVerifiedEvidence, true);
  assert.match(testOnly.reviewPolicy.blockingCriteria, /P1\/P2/);
  assert.match(testOnly.reviewPolicy.blockingCriteria, /P3/);

  const docsOnly = assessBrief('Update README typo and docs/guide.md copy');
  assert.equal(docsOnly.reviewPolicy.tier, 'light');

  const prodChange = assessBrief('Fix auth token refresh in src/auth.ts and update tests/auth.test.ts');
  assert.equal(prodChange.reviewPolicy.tier, 'standard');

  const highRisk = assessReviewPolicy('Delete old docs/guide.md', ['destructive-change'], ['docs/guide.md']);
  assert.equal(highRisk.tier, 'standard');
});

test('v0.2.0-alpha.6: displayBanner stays backward-compatible and appends subrev usage when recorded', () => {
  const baseState = {
    revision: 12,
    phase: 'merged',
    budget: {
      autoHops: 0,
      maxAutoHops: 4,
      requests: 36,
      maxRequests: 220,
      reviewAttempts: 1,
      maxReviewAttempts: 6,
    },
    reviewed: {
      core: { status: 'approved' },
    },
  };
  assert.equal(
    displayBanner(baseState),
    '[auto-ship · Hop 0/4 · Rev 12 · merged · req 36/220 · review 1/6]',
  );

  const withSubReview = {
    ...baseState,
    reviewed: {
      core: { status: 'approved', reviewerRequests: 8, reviewerTokens: 125000 },
    },
  };
  assert.equal(
    displayBanner(withSubReview),
    '[auto-ship · Hop 0/4 · Rev 12 · merged · req 36/220 · review 1/6 · subrev 8req/125k]',
  );
});

test('v0.2.0-alpha.6: both Codex and Antigravity SKILL.md include quota-lean review rules', () => {
  for (const rel of [
    'adapters/codex/skills/auto-ship/SKILL.md',
    'adapters/antigravity/skills/auto-ship/SKILL.md',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(content, /Quota-Lean Independent Review/);
    assert.match(content, /`light` vs `standard`/);
    assert.match(content, /NEVER re-run already-passed full test/);
    assert.match(content, /non-blocking P3/);
    assert.match(content, /displayBanner/);
  }
});
