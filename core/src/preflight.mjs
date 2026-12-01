import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { isWithin } from './workspace.mjs';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.auto-ship',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
]);

const KNOWN_FILE_EXTS = new Set([
  'mjs', 'cjs', 'js', 'ts', 'tsx', 'jsx',
  'py', 'go', 'rs', 'java', 'kt', 'rb', 'php', 'cs', 'cpp', 'c', 'h',
  'sh', 'bash', 'zsh', 'ps1',
  'json', 'yaml', 'yml', 'toml', 'sql', 'graphql', 'proto',
  'md', 'mdx', 'html', 'css', 'scss', 'vue', 'svelte',
]);

const MAX_WALK_FILES = 5_000;

function stripUrls(text) {
  return String(text ?? '').replace(/\b(?:https?|file|ssh|git):\/\/[^\s"'`<>)]+/gi, ' ');
}

function normalizeCandidatePath(raw) {
  let token = raw.trim().replace(/^['"`(\[]+/, '').replace(/['"`)\].,:;!?]+$/, '');
  if (!token) return null;
  if (token.startsWith('./')) token = token.slice(2);
  if (!token || token.startsWith('/') || token.startsWith('-')) return null;
  if (token.includes('://')) return null;
  if (/^v?\d+\.\d+(?:\.\d+)?$/.test(token)) return null;

  // Handle glob tokens by validating their static directory prefix
  if (/[*?[\]{}]/.test(token)) {
    const parts = token.split('/');
    const staticParts = [];
    for (const part of parts) {
      if (/[*?[\]{}]/.test(part)) break;
      staticParts.push(part);
    }
    if (staticParts.length === 0) return null;
    return { path: staticParts.join('/'), isGlobBase: true };
  }

  const normalized = path.posix.normalize(token.replace(/\\/g, '/'));
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    return null;
  }

  const extMatch = normalized.match(/\.([A-Za-z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : null;
  if (ext && KNOWN_FILE_EXTS.has(ext)) {
    return { path: normalized, isGlobBase: false };
  }

  // Allow directory-like path tokens only if they contain a slash AND a known
  // code/test root prefix so prose like "local-candidate/patch" is ignored.
  if (normalized.includes('/')) {
    const first = normalized.split('/')[0].toLowerCase();
    if (['test', 'tests', 'spec', 'specs', '__tests__', 'e2e', 'src', 'lib', 'core', 'adapters', 'packages', 'apps', 'scripts'].includes(first)) {
      return { path: normalized, isGlobBase: false };
    }
  }
  return null;
}

export function extractPathCandidates(texts) {
  const seen = new Map();
  const list = Array.isArray(texts) ? texts : [texts];
  const tokenRegex = /[A-Za-z0-9._*?/-]+/g;

  for (const rawText of list) {
    if (typeof rawText !== 'string' || !rawText.trim()) continue;
    const cleaned = stripUrls(rawText);
    const matches = cleaned.match(tokenRegex) ?? [];
    for (const rawToken of matches) {
      const candidate = normalizeCandidatePath(rawToken);
      if (!candidate) continue;
      if (!seen.has(candidate.path)) {
        seen.set(candidate.path, candidate);
      }
    }
  }
  return [...seen.values()];
}

function walkRepoFiles(repoRoot, limit = MAX_WALK_FILES) {
  const results = [];
  const stack = [''];
  while (stack.length > 0 && results.length < limit) {
    const relDir = stack.pop();
    const absDir = relDir ? path.join(repoRoot, relDir) : repoRoot;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        stack.push(childRel);
      } else if (entry.isFile()) {
        results.push(childRel);
        if (results.length >= limit) break;
      }
    }
  }
  return results;
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = ca === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

export function fuzzySuggestPaths(missingRelPath, repoFiles, limit = 3) {
  const target = missingRelPath.toLowerCase();
  const targetBase = path.posix.basename(target);
  const targetTokens = new Set(target.split(/[^a-z0-9]+/).filter(t => t.length >= 2));

  const scored = [];
  for (const file of repoFiles) {
    const lower = file.toLowerCase();
    const base = path.posix.basename(lower);
    let score = 0;

    if (base === targetBase) score += 100;
    else if (base.includes(targetBase) || targetBase.includes(base)) score += 45;

    const baseDist = levenshtein(targetBase, base);
    const maxBaseLen = Math.max(targetBase.length, base.length, 1);
    const baseSim = 1 - baseDist / maxBaseLen;
    if (baseSim >= 0.45) score += Math.round(baseSim * 50);

    const fullDist = levenshtein(target, lower);
    const maxFullLen = Math.max(target.length, lower.length, 1);
    const fullSim = 1 - fullDist / maxFullLen;
    if (fullSim >= 0.45) score += Math.round(fullSim * 40);

    if (targetTokens.size > 0) {
      let overlap = 0;
      for (const tok of targetTokens) {
        if (lower.includes(tok)) overlap++;
      }
      score += Math.round((overlap / targetTokens.size) * 25);
    }

    if (score >= 30) {
      scored.push({ file, score });
    }
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.file.localeCompare(b.file)));
  return scored.slice(0, limit).map(s => s.file);
}

export function preflightAcceptancePaths({
  repoRoot,
  brief = null,
  verifyCommands = [],
} = {}) {
  const started = performance.now();
  const realRoot = fs.realpathSync(repoRoot);

  const sources = [];
  for (const cmd of verifyCommands) {
    if (typeof cmd === 'string' && cmd.trim()) {
      for (const cand of extractPathCandidates([cmd])) {
        sources.push({ ...cand, source: 'verify-command' });
      }
    }
  }
  if (brief) {
    const briefTexts = [
      brief.goal,
      ...(Array.isArray(brief.scope) ? brief.scope : []),
      ...(Array.isArray(brief.acceptance) ? brief.acceptance : []),
    ];
    for (const cand of extractPathCandidates(briefTexts)) {
      sources.push({ ...cand, source: 'brief' });
    }
  }

  // Deduplicate by path, preferring 'verify-command' severity if cited in both
  const byPath = new Map();
  for (const item of sources) {
    const prev = byPath.get(item.path);
    if (!prev || (prev.source !== 'verify-command' && item.source === 'verify-command')) {
      byPath.set(item.path, item);
    }
  }

  const checked = [];
  const missingRaw = [];
  for (const item of byPath.values()) {
    const abs = path.resolve(realRoot, item.path);
    const inside = isWithin(realRoot, abs);
    const exists = inside && fs.existsSync(abs);
    checked.push({ path: item.path, source: item.source, exists });
    if (!exists) missingRaw.push(item);
  }

  let repoFiles = null;
  const missing = missingRaw.map(item => {
    if (repoFiles === null) repoFiles = walkRepoFiles(realRoot);
    return {
      path: item.path,
      source: item.source,
      suggestions: fuzzySuggestPaths(item.path, repoFiles, 3),
    };
  });

  return {
    ok: missing.length === 0,
    durationMs: Math.round(performance.now() - started),
    checked,
    missing,
  };
}

export function formatMissingPathsError(missing) {
  const lines = ['Acceptance path preflight failed — referenced path(s) do not exist:'];
  for (const item of missing) {
    const hint =
      item.suggestions.length > 0
        ? ` (did you mean: ${item.suggestions.join(', ')}?)`
        : ' (no similar path found in repository)';
    lines.push(`  - [${item.source}] ${item.path}${hint}`);
  }
  return lines.join('\n');
}
