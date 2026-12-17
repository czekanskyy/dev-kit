// Shared helpers for the integration runs (stage D, criterion 34). Not a unit test: `node --test`
// never picks up this folder's files, because none is named like a test file.
//
// Each run builds a project in a temporary folder, drives it with headless `claude -p` and the
// plugin dir (never `--bare`), then checks the outcome with plain commands. POSIX only: the fake
// `gh` is a shell script on PATH, which Windows does not run without a shell.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN = path.resolve(HERE, '..', '..');
export const SCRIPTS = path.join(PLUGIN, 'scripts');

/** Options shared by every run: --model <alias>, --out <dir>, --keep (keep the temp folder). */
export function parseArgs(argv = process.argv.slice(2), extra = {}) {
  const opts = { model: 'sonnet', out: null, keep: false, ...extra };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--keep') opts.keep = true;
    else if (a === '--model') opts.model = argv[++i];
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a.startsWith('--') && a.slice(2) in extra) opts[a.slice(2)] = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  return opts;
}

export function requirePosix() {
  if (process.platform === 'win32') {
    console.error('The integration runs need Linux or macOS (the fake gh is a shell script on PATH).');
    process.exit(2);
  }
}

/** Absolute path of a command on PATH, or null. */
export function which(cmd, env = process.env) {
  for (const dir of String(env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, cmd);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      if (fs.statSync(p).isFile()) return p;
    } catch {
      // not here
    }
  }
  return null;
}

export function tempRoot(name) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `superflow-it-${name}-`)));
}

/** Runs a command, returns stdout; throws with stdout and stderr on a non-zero exit. */
export function run(cmd, args, opts = {}) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts });
  } catch (err) {
    err.message = `${cmd} ${args.join(' ')} exited ${err.status}\n${err.stdout ?? ''}${err.stderr ?? ''}`;
    throw err;
  }
}

/** Like run, but never throws: { status, stdout, stderr }. */
export function tryRun(cmd, args, opts = {}) {
  try {
    return { status: 0, stdout: run(cmd, args, opts), stderr: '' };
  } catch (err) {
    return { status: err.status ?? 1, stdout: String(err.stdout ?? ''), stderr: String(err.stderr ?? '') };
  }
}

const GIT_ID = {
  GIT_AUTHOR_NAME: 'Integration Run',
  GIT_AUTHOR_EMAIL: 'integration@example.test',
  GIT_COMMITTER_NAME: 'Integration Run',
  GIT_COMMITTER_EMAIL: 'integration@example.test',
};

// The user's own git config (signing, hooks, templates) stays out of every run; the repository
// config holds the name and e-mail.
const GIT_ISOLATED = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

export function git(cwd, ...args) {
  return run('git', args, { cwd, env: { ...process.env, ...GIT_ID, ...GIT_ISOLATED } }).trim();
}

/** Writes files given as { relative path: content } under root. */
export function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

/**
 * A project with a local bare repository as `origin`: `main` holds the files, `dev` one commit
 * more (so a branch cut from `main` is told apart from one cut from `dev`). Leaves `dev` checked
 * out and the user name and e-mail set in the repository config.
 */
export function seedRepo(root, files, { devFiles = { 'CHANGELOG.md': '# Changelog\n\n- Start the dev line.\n' } } = {}) {
  const bare = path.join(root, 'remote.git');
  const work = path.join(root, 'project');
  fs.mkdirSync(work, { recursive: true });
  git(root, 'init', '--bare', '-b', 'main', bare);
  git(work, 'init', '-b', 'main');
  git(work, 'config', 'user.name', GIT_ID.GIT_AUTHOR_NAME);
  git(work, 'config', 'user.email', GIT_ID.GIT_AUTHOR_EMAIL);
  writeFiles(work, files);
  git(work, 'add', '-A');
  git(work, 'commit', '-m', 'Start the project');
  git(work, 'switch', '-c', 'dev');
  writeFiles(work, devFiles);
  git(work, 'add', '-A');
  git(work, 'commit', '-m', 'Start the dev line');
  git(work, 'remote', 'add', 'origin', bare);
  git(work, 'push', '-u', 'origin', 'main', 'dev');
  git(work, 'remote', 'set-head', 'origin', 'main');
  return { bare, work };
}

/** A bin folder with the fake gh wrapper; its state and log files live next to it. */
export function fakeGh(root, { bare, nwo = 'example/integration', login = 'integration-dev', ...extra }) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const wrapper = path.join(bin, 'gh');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${path.join(HERE, 'fake-gh.mjs')}" "$@"\n`);
  fs.chmodSync(wrapper, 0o755);
  const state = path.join(root, 'gh-state.json');
  const log = path.join(root, 'gh-log.jsonl');
  fs.writeFileSync(state, JSON.stringify({ nwo, login, bare, prs: [], statuses: {}, comments: {}, ...extra }, null, 2));
  return { bin, state, log, read: () => JSON.parse(fs.readFileSync(state, 'utf8')) };
}

/**
 * The environment of a run: the fake gh first, then node and the system folders. Folders a WSL
 * session appends from Windows (a Windows npm or codex) are left out.
 */
export function runEnv({ bin, state, log }, extra = {}) {
  const keep = String(process.env.PATH ?? '')
    .split(path.delimiter)
    .filter((d) => d && !d.startsWith('/mnt/'));
  const dirs = [bin, path.dirname(process.execPath), ...keep].filter((d, i, a) => d && a.indexOf(d) === i);
  const env = { ...process.env, PATH: dirs.join(path.delimiter), FAKE_GH_STATE: state, FAKE_GH_LOG: log, ...extra };
  for (const k of Object.keys(env)) if (/^(NTFY_|GH_|GITHUB_TOKEN)/.test(k)) delete env[k];
  // A real gh called by its full path finds no credentials, and git reads no config of the user's.
  env.GH_CONFIG_DIR = path.join(path.dirname(state), 'gh-config');
  fs.mkdirSync(env.GH_CONFIG_DIR, { recursive: true });
  Object.assign(env, GIT_ISOLATED);
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}

/**
 * Headless `claude -p` with the plugin dir, in `cwd`. Writes the stream-json events to `logFile`.
 * Resolves { code, result, events, toolCalls, seconds }.
 */
export function claudeP({ cwd, prompt, env, model, allowedTools, disallowedTools = [], maxTurns = 60, timeoutMs = 30 * 60 * 1000, mcpConfig, logFile }) {
  const claude = which('claude', process.env);
  if (!claude) throw new Error('claude is not on PATH');
  const args = [
    '-p', prompt,
    '--plugin-dir', PLUGIN,
    '--model', model,
    '--output-format', 'stream-json', '--verbose',
    '--max-turns', String(maxTurns),
    '--permission-mode', 'default',
    '--setting-sources', 'project,local',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--allowedTools', ...allowedTools,
  ];
  if (disallowedTools.length) args.push('--disallowedTools', ...disallowedTools);
  if (mcpConfig) args.push('--mcp-config', mcpConfig);
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(claude, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = fs.createWriteStream(logFile);
    let buf = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      out.write(d);
      buf += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    const timer = setTimeout(() => {
      stderr += `\n[integration run: timeout after ${timeoutMs / 60000} min]`;
      child.kill('SIGTERM');
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      out.end();
      if (stderr.trim()) fs.writeFileSync(`${logFile}.stderr.txt`, stderr);
      const events = buf.split('\n').filter(Boolean).map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      }).filter(Boolean);
      const toolCalls = [];
      for (const e of events) {
        if (e.type !== 'assistant') continue;
        for (const b of e.message?.content ?? []) if (b.type === 'tool_use') toolCalls.push({ name: b.name, input: b.input, sub: Boolean(e.parent_tool_use_id) });
      }
      const result = events.findLast((e) => e.type === 'result');
      resolve({ code, result, events, toolCalls, stderr, seconds: Math.round((Date.now() - t0) / 1000) });
    });
  });
}

/** Collects named checks; `done` prints them, writes result.json to the out folder and exits. */
export function checks(name) {
  const list = [];
  const facts = {};
  return {
    list,
    facts,
    check(id, ok, detail = '') {
      list.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 2000) });
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${id}${detail ? `: ${String(detail).split('\n')[0].slice(0, 200)}` : ''}`);
      return Boolean(ok);
    },
    fact(key, value) {
      facts[key] = value;
    },
    done(outDir) {
      const failed = list.filter((c) => !c.ok);
      const summary = { run: name, at: new Date().toISOString(), passed: list.length - failed.length, failed: failed.length, checks: list, facts };
      if (outDir) {
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(summary, null, 2));
      }
      console.log(`${name}: ${summary.passed} of ${list.length} checks passed`);
      process.exitCode = failed.length ? 1 : 0;
      return summary;
    },
  };
}

/** Reads a JSON file, or null when it is missing or broken. */
export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** The text of every file under dir (relative path to content), skipping .git. */
export function tree(dir, base = dir, out = {}) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) tree(p, base, out);
    else if (e.isFile()) out[path.relative(base, p).split(path.sep).join('/')] = fs.readFileSync(p, 'utf8');
  }
  return out;
}
