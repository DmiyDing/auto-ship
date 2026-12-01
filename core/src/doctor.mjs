import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { probeHostExecution } from './probe.mjs';
import { git, isWithin } from './workspace.mjs';

export const MIN_NODE_MAJOR = 20;
export const MIN_NODE_MINOR = 11;
export const SHADOWING_SKILLS = ['codex-dev', 'codex-relay', 'clarify-first'];
export const DEFAULT_SHELL_SLOW_MS = 1_000;

export function parseSemver(version) {
  const match = String(version ?? '').trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function isSupportedNodeVersion(version) {
  const parsed = parseSemver(version);
  if (!parsed) return false;
  if (parsed.major > MIN_NODE_MAJOR) return true;
  if (parsed.major < MIN_NODE_MAJOR) return false;
  return parsed.minor >= MIN_NODE_MINOR;
}

function defaultDetectAppleSilicon(platform) {
  if (platform !== 'darwin') return { procTranslated: false, arm64Capable: false };
  const readSysctl = key => {
    try {
      return execFileSync('sysctl', ['-n', key], {
        encoding: 'utf8',
        timeout: 1_000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return null;
    }
  };
  return {
    procTranslated: readSysctl('sysctl.proc_translated') === '1',
    arm64Capable: readSysctl('hw.optional.arm64') === '1',
  };
}

function defaultMeasureShellStartupMs(shellPath, timeoutMs = 2_500) {
  const start = performance.now();
  const res = spawnSync(shellPath, ['-i', '-c', 'exit 0'], {
    encoding: 'utf8',
    timeout: timeoutMs,
    stdio: 'ignore',
  });
  const elapsedMs = Math.round(performance.now() - start);
  return {
    elapsedMs,
    timedOut: res.error?.code === 'ETIMEDOUT',
    error: res.error ? res.error.code || res.error.message : null,
  };
}

function defaultProbeNodeBinary(binPath) {
  if (!fs.existsSync(binPath)) {
    return { exists: false, version: null, arch: null };
  }
  try {
    const out = execFileSync(
      binPath,
      ['-p', '`${process.versions.node}|${process.arch}`'],
      { encoding: 'utf8', timeout: 2_000, stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    const [version, arch] = out.split('|');
    return { exists: true, version: version || null, arch: arch || null };
  } catch {
    return { exists: true, version: null, arch: null, unreadable: true };
  }
}

export function extractHardcodedNodePaths(scriptContent) {
  const found = new Set();
  // Match absolute POSIX or Windows paths pointing to a node binary in shebang or body
  const posixRegex = /(?:^|[\s"'`=:(#!])(\/(?:[^\s"'`;|&<>()]+\/)*node(?:\d+)?)(?=$|[\s"'`;|&<>():])/gm;
  const winRegex = /(?:^|[\s"'`=:(])([A-Za-z]:\\(?:[^\s"'`;|&<>()]+\\)*node(?:\.exe)?)(?=$|[\s"'`;|&<>():])/gm;
  for (const regex of [posixRegex, winRegex]) {
    let match;
    while ((match = regex.exec(scriptContent)) !== null) {
      const candidate = match[1];
      // Ignore `/usr/bin/env` (not ending in node) — already excluded by pattern;
      // ignore generic placeholder `/path/to/node`.
      if (candidate.startsWith('/path/to/')) continue;
      found.add(candidate);
    }
  }
  return [...found];
}

function firstPathExecutable(name, envPath, platform) {
  if (!envPath) return null;
  const dirs = envPath.split(path.delimiter).filter(Boolean);
  const exts = platform === 'win32' ? ['', '.cmd', '.bat', '.exe', '.ps1'] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, `${name}${ext}`);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function inspectWrapperFile(wrapperPath, { probeNodeBinary, hostArm64, currentNodePath }) {
  let raw;
  try {
    const stat = fs.statSync(wrapperPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 256 * 1024) return null;
    raw = fs.readFileSync(wrapperPath);
  } catch {
    return null;
  }
  // Skip native binary executables (Mach-O / ELF / PE contain NUL bytes)
  if (raw.subarray(0, 512).includes(0)) return null;
  const text = raw.toString('utf8');
  const nodePaths = extractHardcodedNodePaths(text);
  if (nodePaths.length === 0) return null;

  const issues = [];
  for (const nodeBin of nodePaths) {
    const probe = probeNodeBinary(nodeBin);
    const problems = [];
    if (!probe.exists) {
      problems.push('missing-binary');
    } else {
      if (probe.version && !isSupportedNodeVersion(probe.version)) {
        problems.push(`unsupported-node-${probe.version}`);
      }
      if (hostArm64 && probe.arch === 'x64') {
        problems.push('rosetta-x64-arch-mismatch');
      }
    }
    if (problems.length > 0) {
      issues.push({
        wrapperPath,
        hardcodedNodePath: nodeBin,
        problems,
        detectedVersion: probe.version ?? null,
        detectedArch: probe.arch ?? null,
        fix: `sed -i.bak 's|${nodeBin}|${currentNodePath}|g' "${wrapperPath}"`,
      });
    }
  }
  return issues;
}

export function runDoctor({
  cwd = process.cwd(),
  platform = process.platform,
  arch = process.arch,
  nodeVersion = process.versions.node,
  nodeExecPath = process.execPath,
  env = process.env,
  homeDir,
  deep = false,
  skipShellTiming = false,
  shellSlowMs = DEFAULT_SHELL_SLOW_MS,
  detectAppleSilicon = defaultDetectAppleSilicon,
  measureShellStartupMs = defaultMeasureShellStartupMs,
  probeNodeBinary = defaultProbeNodeBinary,
  skillDirs,
  wrapperPaths,
  probeOptions,
  gitRunner = git,
} = {}) {
  const started = performance.now();
  const realCwd = fs.realpathSync(cwd);
  const top = gitRunner(realCwd, ['rev-parse', '--show-toplevel']);
  const repoRoot = top.ok ? fs.realpathSync(top.text.replace(/\n$/, '')) : realCwd;

  const checks = [];
  const apple = deep ? detectAppleSilicon(platform) : {};
  const hostArm64 = platform === 'darwin' && (arch === 'arm64' || apple.arm64Capable || apple.procTranslated);

  // 1. Node version & CPU architecture check
  const rosettaMismatch = platform === 'darwin' && arch === 'x64' && (apple.procTranslated || apple.arm64Capable);
  if (rosettaMismatch) {
    checks.push({
      id: 'node-runtime-arch',
      status: 'fail',
      message: `Node.js v${nodeVersion} is running as x64 under Rosetta on Apple Silicon (causes esbuild/native module architecture mismatches).`,
      details: { nodeVersion, arch, platform, procTranslated: apple.procTranslated, arm64Capable: apple.arm64Capable },
      fix: 'brew install node@22 && export PATH="/opt/homebrew/opt/node@22/bin:$PATH"',
    });
  } else if (!isSupportedNodeVersion(nodeVersion)) {
    checks.push({
      id: 'node-runtime-arch',
      status: 'fail',
      message: `Node.js v${nodeVersion} is below the required minimum v${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}.0 (Node 20 / 22 / 24 LTS).`,
      details: { nodeVersion, arch, platform },
      fix: 'Install Node.js 22 LTS (e.g. brew install node@22 or nvm install 22) and ensure it is first in PATH.',
    });
  } else {
    checks.push({
      id: 'node-runtime-arch',
      status: 'pass',
      message: `Node.js v${nodeVersion} (${arch} on ${platform}) meets >=20.11.0 LTS and architecture checks.`,
      details: { nodeVersion, arch, platform },
      fix: null,
    });
  }

  checks.push({
    id: 'git-repository', status: top.ok ? 'pass' : 'warn',
    message: top.ok ? 'Git repository is accessible.' : 'Git repository is unavailable.',
    details: { repoRoot }, fix: top.ok ? null : 'Verify Git installation and run inside a repository.',
  });

  if (deep) {
    homeDir ??= os.homedir();
    // 2. Login / interactive shell startup latency check
    if (platform === 'win32' || skipShellTiming) {
      checks.push({
        id: 'login-shell-startup',
        status: 'skipped',
        message: platform === 'win32'
          ? 'POSIX login shell latency check is skipped on Windows.'
          : 'Shell startup latency check skipped by flag.',
        details: { platform },
        fix: null,
      });
    } else {
      const shellPath = env.SHELL || '/bin/zsh';
      const timing = measureShellStartupMs(shellPath);
      const isZsh = path.basename(shellPath).includes('zsh');
      const slow = timing.timedOut || timing.elapsedMs > shellSlowMs;
      if (slow) {
        checks.push({
          id: 'login-shell-startup',
          status: 'warn',
          message: timing.timedOut
            ? `Interactive shell (${shellPath}) timed out during startup (>${shellSlowMs}ms).`
            : `Interactive shell (${shellPath}) startup took ${timing.elapsedMs}ms (>${shellSlowMs}ms).`,
          details: { shellPath, elapsedMs: timing.elapsedMs, thresholdMs: shellSlowMs, timedOut: timing.timedOut },
          fix: isZsh
            ? 'ZDOTDIR=$(mktemp -d) zsh -c "<command>"'
            : 'bash --noprofile --norc -c "<command>"',
        });
      } else {
        checks.push({
          id: 'login-shell-startup',
          status: 'pass',
          message: `Interactive shell (${shellPath}) startup is fast (${timing.elapsedMs}ms <= ${shellSlowMs}ms).`,
          details: { shellPath, elapsedMs: timing.elapsedMs, thresholdMs: shellSlowMs },
          fix: null,
        });
      }
    }

    // 3. Skill shadowing / overlapping triggers check
    const effectiveSkillDirs = skillDirs ?? [
      path.join(homeDir, '.agents', 'skills'),
      path.join(homeDir, '.gemini', 'config', 'skills'),
      path.join(repoRoot, '.agents', 'skills'),
    ];
    const shadowed = [];
    for (const dir of effectiveSkillDirs) {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      const names = new Set(entries.filter(e => e.isDirectory() || e.isSymbolicLink()).map(e => e.name));
      const overlapping = SHADOWING_SKILLS.filter(name => names.has(name));
      if (overlapping.length > 0) {
        shadowed.push({
          directory: dir,
          hasAutoShip: names.has('auto-ship'),
          overlapping,
        });
      }
    }

    if (shadowed.length > 0) {
      const summaryList = shadowed.map(s => `${s.directory} (${s.overlapping.join(', ')})`).join('; ');
      checks.push({
        id: 'skill-shadowing',
        status: 'warn',
        message: `Detected legacy/overlapping skills that may shadow auto-ship triggers: ${summaryList}.`,
        details: { locations: shadowed },
        fix: 'Invoke $auto-ship explicitly, or move unused legacy skills out of active skill directories when ready.',
      });
    } else {
      checks.push({
        id: 'skill-shadowing',
        status: 'pass',
        message: 'No conflicting/shadowing legacy skills found in active skill directories.',
        details: { checkedDirs: effectiveSkillDirs },
        fix: null,
      });
    }

    // 4. CLI wrapper hardcoded Node path check (PATH first hits + ~/.local/bin/* user wrappers)
    const candidateWrappers = new Set(wrapperPaths ?? []);
    if (!wrapperPaths) {
      for (const cmd of ['codex', 'auto-ship']) {
        const hit = firstPathExecutable(cmd, env.PATH || env.Path, platform);
        if (hit) candidateWrappers.add(hit);
        candidateWrappers.add(path.join(homeDir, '.local', 'bin', cmd));
      }
    }

    const wrapperIssues = [];
    for (const wrapperPath of candidateWrappers) {
      const found = inspectWrapperFile(wrapperPath, {
        probeNodeBinary,
        hostArm64,
        currentNodePath: nodeExecPath,
      });
      if (found && found.length > 0) {
        wrapperIssues.push(...found);
      }
    }

    if (wrapperIssues.length > 0) {
      checks.push({
        id: 'cli-wrappers',
        status: 'fail',
        message: `Found ${wrapperIssues.length} CLI wrapper(s) hardcoding an outdated, missing, or wrong-arch Node binary.`,
        details: { wrappers: wrapperIssues },
        fix: wrapperIssues[0].fix,
      });
    } else {
      checks.push({
        id: 'cli-wrappers',
        status: 'pass',
        message: 'No CLI wrappers with broken, outdated, or wrong-architecture hardcoded Node paths detected.',
        details: { checkedWrappers: [...candidateWrappers] },
        fix: null,
      });
    }

    // 5. Host execution / approval-policy deadlock probe
    const hostProbe = probeHostExecution({ env, homeDir, readConfig: true, ...probeOptions });
    if (hostProbe.deadlockRisk) {
      checks.push({
        id: 'host-exec-probe',
        status: 'warn',
        message: `Host approval deadlock risk detected (${hostProbe.reason})`,
        details: hostProbe,
        fix: `Restart host CLI with: ${hostProbe.recommendedCliFlags}`,
      });
    } else {
      checks.push({
        id: 'host-exec-probe',
        status: 'pass',
        message: hostProbe.reason,
        details: hostProbe,
        fix: null,
      });
    }

  }

  // 6. Linked Git worktree external .git common-dir sandbox check
  // Uses plain `--git-common-dir` (supported since Git 2.5) instead of
  // `--path-format=absolute` so older Git versions never echo unknown flags.
  if (!top.ok) {
    checks.push({
      id: 'worktree-git-dir',
      status: 'skipped',
      message: 'Not inside a Git repository; skipped linked worktree common-dir check.',
      details: { repoRoot },
      fix: null,
    });
  } else {
    const commonDirRes = gitRunner(repoRoot, ['rev-parse', '--git-common-dir']);
    const lines = commonDirRes.ok
      ? commonDirRes.text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      : [];
    const rawCommon = lines.length === 1 ? lines[0] : '';
    const absCommon = rawCommon
      ? (path.isAbsolute(rawCommon) ? rawCommon : path.resolve(repoRoot, rawCommon))
      : '';
    if (!commonDirRes.ok || !absCommon || !fs.existsSync(absCommon)) {
      checks.push({
        id: 'worktree-git-dir',
        status: 'warn',
        message: 'Could not determine a valid Git common directory via rev-parse --git-common-dir.',
        details: { repoRoot, rawOutput: commonDirRes.text ?? null, error: commonDirRes.stderr || 'invalid git-common-dir output' },
        fix: 'Verify Git installation and repository metadata integrity.',
      });
    } else {
      const resolvedCommon = fs.realpathSync(absCommon);
      const externalGitDir = !isWithin(repoRoot, resolvedCommon);
      if (externalGitDir) {
        checks.push({
          id: 'worktree-git-dir',
          status: 'warn',
          message: `Linked Git worktree detected whose shared git directory (${resolvedCommon}) sits outside the checkout. Sandboxed child agents may fail on git fetch/checkout/commit with "Operation not permitted".`,
          details: { repoRoot, gitCommonDir: resolvedCommon, isLinkedWorktree: true },
          fix: `Grant write access to the shared git dir (e.g. codex exec --add-dir "${resolvedCommon}") or run git/gh operations from an outer step.`,
        });
      } else {
        checks.push({
          id: 'worktree-git-dir',
          status: 'pass',
          message: 'Git metadata directory resides inside the checkout (no external worktree lock risk).',
          details: { repoRoot, gitCommonDir: resolvedCommon, isLinkedWorktree: false },
          fix: null,
        });
      }
    }
  }

  // 7. Symlinked node_modules check (temp worktrees symlinking node_modules can fail license/dependency audits)
  const nodeModulesPath = path.join(repoRoot, 'node_modules');
  let nmStat = null;
  try {
    nmStat = fs.lstatSync(nodeModulesPath);
  } catch {
    nmStat = null;
  }
  if (!nmStat) {
    checks.push({
      id: 'node-modules-symlink',
      status: 'skipped',
      message: 'No node_modules directory present at repository root.',
      details: { path: nodeModulesPath },
      fix: null,
    });
  } else if (nmStat.isSymbolicLink()) {
    checks.push({
      id: 'node-modules-symlink',
      status: 'warn',
      message: 'node_modules is a symlink; isolated checkouts with symlinked node_modules can fail repository dependency/license audits.',
      details: { path: nodeModulesPath, isSymlink: true },
      fix: 'Replace symlinked node_modules with an independent copy or fresh npm ci inside the checkout.',
    });
  } else {
    checks.push({
      id: 'node-modules-symlink',
      status: 'pass',
      message: 'node_modules is a regular directory (no symlink audit conflict).',
      details: { path: nodeModulesPath, isSymlink: false },
      fix: null,
    });
  }

  const summary = {
    pass: checks.filter(c => c.status === 'pass').length,
    warn: checks.filter(c => c.status === 'warn').length,
    fail: checks.filter(c => c.status === 'fail').length,
    skipped: checks.filter(c => c.status === 'skipped').length,
  };

  const priorityFix =
    checks.find(c => c.status === 'fail' && c.fix)?.fix ??
    checks.find(c => c.status === 'warn' && c.fix)?.fix ??
    null;

  const nodeBinDir = path.dirname(nodeExecPath);
  const shellCheck = checks.find(c => c.id === 'login-shell-startup');
  const isolateZsh = Boolean(
    platform !== 'win32' &&
      shellCheck?.status === 'warn' &&
      String(shellCheck.details?.shellPath ?? '').includes('zsh'),
  );
  const childCommandPrefix =
    platform === 'win32'
      ? null
      : `PATH="${nodeBinDir}:$PATH"${isolateZsh ? ' ZDOTDIR=$(mktemp -d)' : ''}`;

  return {
    schemaVersion: 1,
    ok: summary.fail === 0,
    cwd: realCwd,
    repoRoot,
    scope: deep ? 'deep' : 'repository',
    durationMs: Math.round(performance.now() - started),
    summary,
    checks,
    envHint: {
      nodeBinDir,
      arch,
      isolateZsh,
      childCommandPrefix,
    },
    quickFix: priorityFix,
  };
}
