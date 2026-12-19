#!/usr/bin/env node
// PreToolUse hook for Bash and PowerShell: refuses or asks about dangerous commands.
// A safety net, not a sandbox: see the README for known limits.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  anyGlob,
  currentBranch,
  defaultExec,
  expandHome,
  findRepoRoot,
  isInside,
  isSecretPath,
  loadConfig,
  normalizePath,
  relativeTo,
  toAbsolute,
} from '../scripts/lib/config.mjs';
import { combineVerdicts, emitPreToolUse, isMain, nightErrorVerdict, readHookInput } from '../scripts/lib/hook.mjs';
import { NIGHT_FILES_WAY, SCOPE_DENY_REASON, namesOwnAgentScope, nightFileKind, protectedScopeRoot } from './guard-files.mjs';
import { MarkerLockError, isNightSession, markerPath, nightFiles, readMarker, registerSession } from '../scripts/lib/night.mjs';
import { baseName, parseCommandLine, parseOpts } from '../scripts/lib/shell.mjs';
import { analyzeRisk } from '../scripts/risk.mjs';

const CALL_TIMEOUT_MS = 20000;
const TOTAL_BUDGET_MS = 90000;

export const ATTRIBUTION_PATTERNS = [
  /co-authored-by:/i,
  /generated (with|by)\b/i,
  /assisted-by:/i,
  /signed-off-by:.*\b(claude|codex|copilot|gpt|ai)\b/i,
  /\u{1F916}/u,
  /claude code/i,
  /\bcodex\b/i,
  /\bcopilot\b/i,
  /\bcursor ai\b/i,
  /\bas an ai\b/i,
];
/** "claude" as a word, except in paths such as .claude/settings.json or a/claude/x, and where namesClaude says it is a name. */
const CLAUDE_WORD = /(?<![./])\bclaude\b/i;
/** The project file CLAUDE.md, or `claude` with the two words after it, in the case both are written in; a line may break between them. */
const CLAUDE_MENTION = /\b(?:CLAUDE|claude)(?:\.local)?\.md\b|\bclaude(?: +| *\r?\n *)(--?[a-z][\w-]*|[a-z][a-z-]*)(?:(?: +| *\r?\n *)(--?[a-z][\w-]*|[a-z][a-z-]*))?/g;
/** Subcommands that take a subcommand of their own, and those that do not; neither writes code. */
const CLAUDE_GROUPS = new Set(['plugin', 'plugins', 'mcp', 'auth', 'auto-mode']);
const CLAUDE_COMMANDS = new Set([
  'accept-program', 'attach', 'doctor', 'gateway', 'import', 'install', 'kill', 'logs', 'purge', 'respawn', 'rm', 'setup-token', 'stop', 'update', 'upgrade',
]);
const CLAUDE_SUBCOMMANDS = new Set([
  'add', 'add-from-claude-desktop', 'add-json', 'autoremove', 'config', 'configure', 'critique', 'defaults', 'details', 'disable', 'enable', 'eval', 'get', 'help', 'i', 'init', 'install',
  'list', 'login', 'logout', 'marketplace', 'new', 'prune', 'remove', 'reset', 'reset-project-choices', 'restore-set-aside', 'serve', 'status', 'tag', 'test', 'uninstall', 'update', 'validate',
]);
const CLAUDE_INFO = new Set(['--version', '-v', '--help', '-h', 'doctor', 'setup-token']);
/**
 * Right before a command, with quotes and markup between: words that credit it. "By" does, unless the
 * verb before it says what the command did ("refused by").
 */
const CREDIT_LEAD =
  /(?:(?<!\b(?:accepted|checked|expected|flagged|found|installed|listed|needed|printed|read|refused|rejected|reported|required|returned|shown|tested|used|validated|verified)\s+)\bby|\b(?:authored|built|coded|composed|created|developed|drafted|generated|implemented|made|prepared|produced|scaffolded|written)\s+(?:with|using|via|through)|\bauthors?(?=\s*:))(?:\s*:|\s+(?:the|an?))?[\s`"'*_([]*$/i;
/** Right before a command: words that tell the reader to run it, or "tested with" at the start of a sentence. */
const RUN_LEAD =
  /(?:\b(?:run|runs|start|starts|call|calls|type|launch|launches)|(?:^|\n\s*\n\s*|\n\s*[-*]\s+|[.:;!?(]\s+)(?:reproduced?|tested|checked|verified|measured|tried)\s+(?:with|using))[\s`"'*_([]*$/i;
const READERS = new Set([
  'cat', 'less', 'head', 'tail', 'more', 'bat', 'batcat', 'type', 'grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk',
  'gawk', 'cp', 'mv', 'base64', 'xxd', 'strings', 'source', '.', 'tac', 'nl', 'od', 'hexdump',
  'get-content', 'gc', 'select-string', 'sls', 'copy-item', 'copy', 'move-item', 'move',
]);
const INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'node', 'python', 'python3', 'perl', 'ruby', 'pwsh', 'powershell', 'iex', 'invoke-expression']);
const DOWNLOADERS = new Set(['curl', 'wget', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm']);
const DB_CLIENTS = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'pgcli', 'mongosh', 'mongo']);
const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun']);
const PKG_CHANGE = new Set(['add', 'remove', 'rm', 'uninstall', 'un', 'update', 'up', 'upgrade', 'upgrade-interactive', 'link', 'unlink']);
const PKG_VALUE_OPTS = new Set([
  '--store-dir', '--filter', '-F', '-C', '--dir', '--prefix', '--registry', '--workspace', '--cwd', '--loglevel', '--reporter',
  '--cache', '--cache-dir', '--virtual-store-dir', '--modules-dir', '--lockfile-dir', '--network-concurrency', '--child-concurrency',
  '--global-dir', '--config', '--userconfig', '--tag', '--omit', '--include',
]);
const PS_REMOVERS = new Set(['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir']);
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_POST_HOSTS = ['github.com', 'api.github.com', 'registry.npmjs.org'];
const SECRET_ENV_RE = /(TOKEN|SECRET|KEY|PASSWORD|PASS|DATABASE_URL|_URL$)/i;
const DB_URL_RE = /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?):\/\/([^\s'"`]*)/gi;
const DESTRUCTIVE_SQL_RE = /\b(DROP\s+(DATABASE|TABLE|SCHEMA)|TRUNCATE)\b/i;
const CLAUDE_CONFIG_GLOBS = ['**/.claude/settings.json', '**/.claude/settings.local.json', '**/.claude/workflow.json', '**/.claude/hooks/**'];
const STATE_CHANGING_GIT = new Set(['push', 'commit', 'merge', 'rebase', 'reset', 'cherry-pick', 'revert', 'am', 'pull', 'update-ref']);
const SHELL_VAR_NOTE = 'the guard checks the command before it runs and cannot resolve shell variables; run it with literal values (PR number, SHA).';
const SCAN_SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', '.turbo', '.cache']);

class BudgetExhausted extends Error {}

// ---------------------------------------------------------------------------
// Context

/**
 * opts: { cwd, config, exec, env, branch (override for tests), tmpDir, homeDir, pluginRoot, budgetMs }
 */
export function makeContext(opts = {}) {
  const cwd = normalizePath(path.resolve(opts.cwd ?? process.cwd()));
  const config = opts.config ?? loadConfig(cwd);
  const exec = opts.exec ?? defaultExec;
  const branchCache = new Map();
  const deadline = Date.now() + (opts.budgetMs ?? TOTAL_BUDGET_MS);
  const ctx = {
    cwd,
    config,
    exec,
    env: opts.env ?? process.env,
    repoRoot: normalizePath(config.repoRoot ?? findRepoRoot(cwd) ?? cwd),
    tmpDir: normalizePath(opts.tmpDir ?? os.tmpdir()),
    homeDir: normalizePath(opts.homeDir ?? os.homedir()),
    scopeProtected: opts.scopeProtected || null,
    pluginRoot: opts.pluginRoot ?? (opts.env ?? process.env).CLAUDE_PLUGIN_ROOT ?? null,
    branchOverride: opts.branch,
    // Night rules (criterion 22): { session, branch, target } of a live marker, or null.
    night: opts.night ? { ...opts.night, files: opts.night.session ? (opts.night.files ?? nightFiles(cwd, config)) : null } : null,
    /** Runs an external command inside the shared time budget. Throws BudgetExhausted when it is spent. */
    call(file, args, callOpts = {}) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new BudgetExhausted('time budget for external checks is exhausted');
      return exec(file, args, { ...callOpts, timeout: Math.min(CALL_TIMEOUT_MS, remaining) });
    },
    branchAt(dir) {
      if (ctx.branchOverride !== undefined) return ctx.branchOverride;
      const key = normalizePath(dir);
      if (!branchCache.has(key)) {
        let b = null;
        try {
          b = currentBranch(dir, (f, a, o) => ctx.call(f, a, o));
        } catch {
          b = null;
        }
        branchCache.set(key, b);
      }
      return branchCache.get(key);
    },
  };
  return ctx;
}

/** True when b names the live night branch. */
function isNightBranch(ctx, b) {
  return Boolean(ctx.night?.branch) && b != null && shortRef(b) === ctx.night.branch;
}

const nightSession = (ctx) => ctx.night?.session === true;
const NIGHT_BRANCH_WAY = 'the night branch changes only through node night-branch.mjs (merge and finish)';
// Git settings that change where a push goes or what a git word runs; at night they are not set.
const NIGHT_GIT_KEYS = /^(remote\.[^=]*\.(push|mirror)|remote\.pushdefault|push\.|alias\.|include\.|includeif\.|branch\.[^=]*\.(merge|remote|pushremote))/i;
// The push destination keys, and the includes that may set them: during a live night a day push may
// not override them either.
const NIGHT_PUSH_KEYS = /^(remote\.[^=]*\.(push|mirror)|remote\.pushdefault|push\.|include\.|includeif\.|branch\.[^=]*\.(merge|remote|pushremote))/i;

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when b fits branches.work or branches.hotfix: {stage} is stage.branchPrefix (any one path segment when unset), {slug} anything. */
function isWorkBranch(b, config) {
  const stage = config.stage?.branchPrefix;
  const fits = (pattern) =>
    new RegExp(
      `^${String(pattern)
        .split(/(\{stage\}|\{slug\})/)
        .map((p) => (p === '{stage}' ? (stage ? escapeRe(stage) : '[^/]+') : p === '{slug}' ? '.+' : escapeRe(p)))
        .join('')}$`,
    ).test(b);
  return [config.branches?.work || '{stage}/{slug}', config.branches?.hotfix || 'hotfix/{slug}'].some(fits);
}

function branchesOf(config) {
  const b = config.branches ?? {};
  return { protected: new Set(b.protected ?? []), integration: b.integration ?? null, remote: b.remote || 'origin' };
}

function shortRef(ref) {
  return String(ref ?? '')
    .replace(/^\+/, '')
    .replace(/^refs\/heads\//, '')
    .replace(/^heads\//, '');
}

/** Real path of a repository's shared git dir (the same for the main checkout and all its worktrees), or null. */
function commonGitDir(dir, ctx) {
  try {
    const out = String(ctx.call('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: dir })).trim();
    if (!out) return null;
    return normalizePath(fs.realpathSync(out)).toLowerCase();
  } catch {
    return null;
  }
}

/** True when dir is in this repository: its root, or any other worktree sharing the same git dir. */
function sameRepo(dir, ctx) {
  const r = findRepoRoot(dir);
  if (r === null) return false;
  if (normalizePath(r).toLowerCase() === ctx.repoRoot.toLowerCase()) return true;
  const mine = commonGitDir(ctx.repoRoot, ctx);
  return mine !== null && mine === commonGitDir(r, ctx);
}

/**
 * Checked-out branch of dir when dir is a linked worktree, read from the filesystem only, or null.
 * Fails closed: null for anything that is not a plain, consistent linked worktree on a named branch.
 */
function linkedWorktreeBranch(dir) {
  try {
    const top = findRepoRoot(dir);
    if (top === null) return null;
    const wt = fs.realpathSync(top);
    const dotGit = path.join(wt, '.git');
    if (!fs.statSync(dotGit).isFile()) return null;
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!m) return null;
    const gitDir = fs.realpathSync(path.resolve(wt, m[1]));
    // The git dir must be <common>/worktrees/<name> and point back at this worktree.
    const common = fs.realpathSync(path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()));
    if (path.basename(path.dirname(gitDir)) !== 'worktrees' || fs.realpathSync(path.dirname(path.dirname(gitDir))) !== common) return null;
    const back = fs.realpathSync(path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim()));
    if (back.toLowerCase() !== fs.realpathSync(dotGit).toLowerCase()) return null;
    const head = /^ref:\s*refs\/heads\/(\S+)$/.exec(fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim());
    return head ? head[1] : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Text checks

/**
 * Authorship markers: what gives a PR comment or review tool attribution. Tool names alone (a review
 * that names its second family, the hidden review line's `codex=yes`) record who reviewed, and
 * "generated by" counts only with a tool after it ("src/types.ts is generated by pnpm gen" is fine).
 */
export const AUTHORSHIP_PATTERNS = [
  /co-authored-by:/i,
  /generated (with|by)\b[^\n]{0,40}?\b(claude|codex|copilot|chatgpt|gpt|gemini|cursor|an? ai|ai)\b/i,
  /assisted-by:/i,
  /signed-off-by:.*\b(claude|codex|copilot|gpt|ai)\b/i,
  /\u{1F916}/u,
];

/**
 * True when the mention at `at` is a name and credits nobody. `word` is what follows `claude` (none for
 * CLAUDE.md), `more` the word after that.
 * - A command that manages the tool (`claude plugin install x`, `claude --version`) is a name, unless
 *   the words before it credit it. What could be plain English ("claude update the docs", "the claude
 *   plugin") counts as a command only in a code span.
 * - Any other one starts a session that can write code (`claude -p`, `claude agents`): a name only
 *   where the text says to run it.
 * - A line of a fenced block that starts with a command is one.
 */
function namesClaude(text, at, word, more) {
  if (!word) return true;
  const group = CLAUDE_GROUPS.has(word);
  const manages = group || CLAUDE_COMMANDS.has(word) || CLAUDE_INFO.has(word);
  if (!manages && !word.startsWith('-') && word !== 'agents' && word !== 'ultrareview') return false;
  const before = text.slice(0, at);
  if (/(?:^|\n)[ \t]*(?:\$ )?$/.test(before) && (before.match(/^[ \t]*(?:```|~~~)/gm) ?? []).length % 2 === 1) return true;
  const near = before.length > 200 ? `.${before.slice(-200)}` : before;
  const span = near.endsWith('`');
  const command = group ? (more ? more.startsWith('-') || CLAUDE_SUBCOMMANDS.has(more) : span) : manages && (span || CLAUDE_INFO.has(word));
  if (command) return !CREDIT_LEAD.test(near);
  return RUN_LEAD.test(near);
}

/** Returns a description of the first forbidden marker in text, or null. authorshipOnly: only AUTHORSHIP_PATTERNS. */
export function forbiddenText(text, config, { authorshipOnly = false } = {}) {
  const s = String(text ?? '');
  if (!s) return null;
  for (const re of authorshipOnly ? AUTHORSHIP_PATTERNS : ATTRIBUTION_PATTERNS) {
    const m = re.exec(s);
    if (m) return `tool attribution "${m[0]}"`;
  }
  if (!authorshipOnly) {
    const m = CLAUDE_WORD.exec(s.replace(CLAUDE_MENTION, (name, word, more, at) => (namesClaude(s, at, word, more) ? ' ' : name)));
    if (m) return `tool attribution "${m[0]}"`;
  }
  for (const p of config?.commit?.forbid ?? []) {
    try {
      const m = new RegExp(p, 'i').exec(s);
      if (m) return `forbidden text "${m[0]}" (commit.forbid)`;
    } catch {
      // invalid regex in config: ignore
    }
  }
  if ((config?.commit?.forbidEmDash ?? true) && s.includes('\u2014')) return 'an em-dash (U+2014)';
  return null;
}

/** Heredoc text written to `file` by an earlier command of the same input (`cat > f <<EOF ...`), or null. */
function writtenEarlier(file, cwd, cmd, cmds) {
  if (!Array.isArray(cmds)) return null;
  const want = toAbsolute(file, cwd);
  const parts = [];
  for (const other of cmds) {
    if (other === cmd) break;
    if (!other.heredoc && !other.herestring) continue;
    const hit = (other.redirects ?? []).some((r) => (r.op === '>' || r.op === '>>' || r.op === '>|') && r.target && !String(r.target).includes('$') && toAbsolute(r.target, cwd) === want);
    if (hit) parts.push([other.heredoc, other.herestring].filter(Boolean).join('\n'));
  }
  return parts.length ? parts.join('\n') : null;
}

function readMessageFile(file, cwd, cmd, cmds) {
  if (file === undefined) return { text: '' };
  if (file === '-') return { text: [cmd.heredoc, cmd.herestring].filter(Boolean).join('\n') };
  const early = writtenEarlier(file, cwd, cmd, cmds);
  if (early !== null) return { text: early };
  try {
    return { text: fs.readFileSync(toAbsolute(file, cwd), 'utf8') };
  } catch {
    return { error: `could not read message file ${file}` };
  }
}

function checkMessage(texts, what, config, out, opts = {}) {
  for (const t of texts) {
    if (t && t.error) {
      out.push({ decision: 'ask', reason: `${what}: ${t.error}, so its text could not be checked for tool attribution.` });
      continue;
    }
    const hit = forbiddenText(typeof t === 'string' ? t : t?.text, config, opts);
    if (hit) {
      out.push({
        decision: 'deny',
        reason: `${what} refused: the text contains ${hit}. Remove every AI or tool attribution (and em-dashes) and write it as the human author would, then run it again.`,
      });
      return;
    }
  }
}

function configBroken(ctx, what, out) {
  if (!ctx.config.configError) return false;
  out.push({
    decision: 'deny',
    reason: `${what} refused: .claude/workflow.json exists but cannot be parsed (${ctx.config.configError}), so the branch rules are unknown. Fix the file first.`,
  });
  return true;
}

// ---------------------------------------------------------------------------
// git

function parseGit(argv) {
  const globals = { C: [], c: [] };
  let k = 1;
  while (k < argv.length) {
    const a = argv[k];
    if (a === '-C') {
      globals.C.push(argv[k + 1] ?? '');
      k += 2;
      continue;
    }
    if (a === '-c' || a === '--config-env') {
      globals.c.push(argv[k + 1] ?? '');
      k += 2;
      continue;
    }
    if (a.startsWith('--config-env=')) {
      globals.c.push(a.slice('--config-env='.length));
      k++;
      continue;
    }
    if (['--git-dir', '--work-tree', '--namespace', '--super-prefix', '--exec-path'].includes(a)) {
      globals.C.push(null);
      k += 2;
      continue;
    }
    if (/^--(git-dir|work-tree)=/.test(a)) globals.C.push(null);
    if (a.startsWith('-')) {
      k++;
      continue;
    }
    break;
  }
  return { sub: argv[k], args: argv.slice(k + 1), globals };
}

function evalGit(cmd, ctx, state, out) {
  const { sub, args, globals } = parseGit(cmd.argv);
  const config = ctx.config;
  const br = branchesOf(config);
  let gitCwd = state.cwd;
  let otherDir = false;
  for (const d of globals.C) {
    if (d === null) otherDir = true;
    else gitCwd = toAbsolute(d, gitCwd);
  }
  const known = !otherDir && !state.branchUnknown && sameRepo(gitCwd, ctx);
  let current = null;
  if (known) current = state.branch !== undefined ? state.branch : ctx.branchAt(gitCwd);
  // A commit in a linked worktree on a named, unprotected branch is as safe as one in this repo.
  let worktreeKnown = false;
  if (sub === 'commit' && !known && !otherDir && !state.branchUnknown) {
    const b = linkedWorktreeBranch(gitCwd);
    if (b !== null && !br.protected.has(b) && b !== br.integration && isWorkBranch(b, config) && !isNightBranch(ctx, b)) {
      worktreeKnown = true;
      current = b;
    }
  }
  const isProt = (b) => b != null && br.protected.has(shortRef(b));
  const isInteg = (b) => b != null && br.integration != null && shortRef(b) === br.integration;
  const deny = (reason) => out.push({ decision: 'deny', reason });
  const ask = (reason) => out.push({ decision: 'ask', reason });
  const onProtected = isProt(current);

  for (const c of globals.c) {
    if (/^core\.hookspath\b/i.test(c)) deny('git -c core.hooksPath=... refused: it disables the repository hooks. Run the command without overriding hooks.');
    if (nightSession(ctx) && NIGHT_GIT_KEYS.test(c)) deny(`git -c ${c.split('=')[0]} refused in a night run: it can send a push or a git command past the night rules. Run the command without it.`);
    // While a night is live, a day push with a destination override may reach the night branch.
    else if (sub === 'push' && ctx.night?.branch && NIGHT_PUSH_KEYS.test(c)) deny(`git -c ${c.split('=')[0]} on a push refused while a night run is live: it can send the push to the live night branch "${ctx.night.branch}". Push with an explicit refspec instead.`);
  }
  if (sub === 'push' && ctx.night?.branch && !nightSession(ctx) && Object.keys(cmd.envAssignments ?? {}).some((k) => /^(GIT_CONFIG|HOME$|XDG_CONFIG_HOME$)/i.test(k))) {
    deny(`git push with GIT_CONFIG_*, HOME or XDG_CONFIG_HOME in its environment refused while a night run is live: it can send the push to the live night branch "${ctx.night.branch}".`);
  }
  // GIT_CONFIG_*, HOME and XDG_CONFIG_HOME choose which config files git reads.
  if (nightSession(ctx) && Object.keys(cmd.envAssignments ?? {}).some((k) => /^(GIT_CONFIG|HOME$|XDG_CONFIG_HOME$)/i.test(k))) {
    deny('git with GIT_CONFIG_*, HOME or XDG_CONFIG_HOME in its environment refused in a night run: it can send a push or a git command past the night rules.');
  }
  if (!sub) return;
  // git rm, git mv, git restore, a path checkout and an output file change the queue like rm, mv,
  // cp and a redirect do.
  if (nightSession(ctx)) {
    const night = (argv) => evalNightFiles({ argv, label: `git ${sub}`, redirects: [], dialect: 'bash', fromXargs: cmd.fromXargs }, ctx, { ...state, cwd: gitCwd }, out);
    // After a cd inside a subshell the checkout git runs in, and so its branch, is not known.
    const movedAway = (cmd.depth > 0 || state.nightPushed) && (state.nightCwds?.length || state.nightCwdUnknown);
    if (movedAway && NIGHT_BRANCH_GIT.has(sub) && !globals.C.some((d) => d !== null && path.isAbsolute(d))) {
      deny(`git ${sub} after a cd inside a subshell refused in a night run: the guard cannot tell which checkout and branch it runs on. Run it as its own command, or with git -C <absolute path>.`);
    }
    const pathCommand = ['rm', 'mv', 'restore', 'checkout'].includes(sub);
    if (pathCommand && args.some((a) => a.startsWith('--pathspec-from-file') || a.startsWith(':'))) {
      deny(`git ${sub} with pathspec magic or --pathspec-from-file refused in a night run: the guard cannot tell which files it writes. Name the paths plainly.`);
    }
    if (sub === 'rm' || sub === 'mv') night([sub, ...args]);
    // The main checkout holds the queue queue.mjs keeps; a task worktree's copy is never read.
    const linked = linkedWorktreeBranch(gitCwd) !== null;
    if (sub === 'restore' || sub === 'checkout') {
      // In the main checkout, or from another commit, a path or a directory is rolled back with all it
      // holds. In a task worktree, from the index, only a file changed since is, so there a path is
      // read as a file (git restore . stays allowed).
      const { paths, fromCommit } = gitWorktreePaths(sub, args, gitCwd);
      if (paths.length || cmd.fromXargs) night(['rm', ...(fromCommit || !linked ? ['-r'] : []), '--', ...paths]);
    }
    if (!linked && switchesBranch(sub, args, gitCwd)) {
      deny(`git ${sub} ${args.join(' ')} refused in the main checkout during a night run: switching branches there replaces the queue with the other branch's copy. Run it in a task worktree; to restore files, use git checkout <commit> -- <paths>.`);
    } else if (!linked && rewritesCheckout(sub, args)) {
      deny(`git ${sub} ${args.join(' ')} refused in the main checkout during a night run: it rewrites the whole checkout and throws away its uncommitted changes, the queue included. Run it in the task worktree.`);
    }
    const outputs = gitOutputFiles(sub, args);
    if (outputs.length) night(['tee', '--', ...outputs]);
  }
  if (args.includes('--no-verify')) deny(`git ${sub} --no-verify refused: hooks must run. Fix what the hook reports instead of skipping it.`);
  const abortLike = args.some((a) => ['--abort', '--quit', '--skip', '--continue', '--show-current-patch', '--edit-todo'].includes(a));
  const protMsg = (op) => `git ${op} refused: the current branch "${current}" is protected. Create a task branch (git switch -c <branch>) and open a pull request instead.`;

  const branchDestructive =
    sub === 'branch' && args.some((a) => /^-[a-zA-Z]*[DdfMmCc]/.test(a) || ['--delete', '--force', '--move', '--copy'].includes(a));
  const checkoutForce = (sub === 'checkout' && args.some((a) => /^-[a-zA-Z]*B/.test(a))) || (sub === 'switch' && args.some((a) => /^-[a-zA-Z]*C/.test(a)));
  if (!known && !worktreeKnown && !abortLike && (STATE_CHANGING_GIT.has(sub) || branchDestructive || checkoutForce)) {
    ask(
      state.branchUnknown && !otherDir
        ? `git ${sub} runs after a switch to a previous branch (- or @{-N}) that could not be resolved, so the current branch is unknown. Confirm it is not protected.`
        : `git ${sub} runs in another directory or repository (${gitCwd}), whose current branch cannot be checked. Confirm the target branch is not protected.`,
    );
  }

  switch (sub) {
    case 'push':
      if (configBroken(ctx, 'git push', out)) break;
      evalPush(args, ctx, current, known, gitCwd, out);
      break;
    case 'commit': {
      if (onProtected) deny(protMsg('commit'));
      const o = parseOpts(args, { short: 'mFCct', long: ['message', 'file', 'reuse-message', 'reedit-message', 'template', 'author', 'date', 'fixup', 'squash', 'cleanup', 'trailer', 'pathspec-from-file'] });
      if (o.flags.has('n')) deny('git commit -n (--no-verify) refused: hooks must run. Fix what the hook reports instead.');
      if (['C', 'c', 'reuse-message', 'reedit-message'].some((f) => o.flags.has(f))) {
        ask('git commit -C/-c/--reuse-message reuses an existing message that cannot be checked for tool attribution. Confirm, or pass the message with -m.');
      }
      const texts = [...(o.values.m ?? []), ...(o.values.message ?? [])];
      for (const f of [...(o.values.F ?? []), ...(o.values.file ?? [])]) texts.push(readMessageFile(f, gitCwd, cmd, state.cmds));
      for (const t of o.values.trailer ?? []) texts.push(t);
      if (cmd.heredoc && !texts.length) texts.push(cmd.heredoc);
      checkMessage(texts, 'Commit message', config, out);
      break;
    }
    case 'tag': {
      const o = parseOpts(args, { short: 'mFu', long: ['message', 'file', 'local-user', 'cleanup'] });
      const texts = [...(o.values.m ?? []), ...(o.values.message ?? [])];
      for (const f of [...(o.values.F ?? []), ...(o.values.file ?? [])]) texts.push(readMessageFile(f, gitCwd, cmd, state.cmds));
      checkMessage(texts, 'Tag message', config, out);
      break;
    }
    case 'merge':
    case 'cherry-pick':
    case 'revert':
    case 'am':
      if (onProtected && !abortLike) deny(protMsg(sub));
      // Only a lone --abort, --quit or --continue leaves the night rule: in git merge -m --abort x the
      // option is the message.
      if (sub === 'merge' && !(args.length === 1 && ['--abort', '--quit', '--continue'].includes(args[0]))) nightMerge(ctx, current, 'merge', deny, isInteg);
      if (sub === 'merge') {
        const o = parseOpts(args, { short: 'mFsX', long: ['message', 'file', 'strategy', 'strategy-option', 'into-name'] });
        checkMessage([...(o.values.m ?? []), ...(o.values.message ?? [])], 'Merge message', config, out);
      }
      break;
    case 'pull': {
      // Night (criterion 22): the live night branch, and at night the target and the integration
      // branch, take only a fast-forward pull, like a protected branch.
      const where = onProtected ? 'protected branch' : nightPullPlace(ctx, current, isInteg) ?? (nightSession(ctx) && current == null ? 'a branch the guard cannot read' : null);
      if (!where || (abortLike && where === 'protected branch')) break;
      const o = parseOpts(args, { short: 'sXoj', long: ['strategy', 'strategy-option', 'depth', 'deepen', 'shallow-since', 'shallow-exclude', 'upload-pack', 'jobs', 'recurse-submodules'] });
      // The last of --ff-only / --ff / --no-ff wins in git; any rebase option overrides fast-forward-only.
      let ffMode = null;
      let rebase = false;
      for (const a of args) {
        if (a === '--') break;
        if (a === '--ff-only') ffMode = 'only';
        else if (a === '--ff' || a === '--no-ff') ffMode = a;
        else if (/^--(no-)?rebase(=.*)?$/.test(a) || (/^-[a-zA-Z]+$/.test(a) && a.includes('r'))) rebase = true;
      }
      if (o.pos.length >= 2) deny(`git pull with an explicit refspec on ${where}${current == null ? '' : ` "${current}"`} refused. Use git pull --ff-only, or work on a task branch.`);
      else if (rebase) deny(`git pull with a rebase option on ${where}${current == null ? '' : ` "${current}"`} refused. Use plain git pull --ff-only.`);
      else if (ffMode !== 'only') deny(`git pull on ${where}${current == null ? '' : ` "${current}"`} refused unless --ff-only is the effective fast-forward option: it could create a local merge commit. Use git pull --ff-only.`);
      break;
    }
    case 'rebase': {
      if (abortLike) break;
      if (onProtected) deny(protMsg('rebase'));
      const o = parseOpts(args, { short: 'xsXS', long: ['onto', 'exec', 'strategy', 'strategy-option', 'gpg-sign'] });
      if (isProt(o.pos[1])) deny(`git rebase of protected branch "${o.pos[1]}" refused. Rebase your task branch instead.`);
      break;
    }
    case 'reset': {
      const hard = args.includes('--hard');
      if (onProtected && resetMovesRef(args, gitCwd)) deny(protMsg(`reset ${args.join(' ')}`.trim()));
      else if (hard && isInteg(current)) deny(`git reset --hard on the integration branch "${current}" refused. Work on a task branch.`);
      break;
    }
    case 'branch': {
      const o = parseOpts(args, { short: 'u', long: ['set-upstream-to', 'contains', 'no-contains', 'merged', 'no-merged', 'points-at', 'format', 'sort'] });
      const del = o.flags.has('D') || o.flags.has('d') || o.flags.has('delete');
      const force = o.flags.has('f') || o.flags.has('force') || o.flags.has('D');
      const move = o.flags.has('m') || o.flags.has('M') || o.flags.has('move') || o.flags.has('c') || o.flags.has('C') || o.flags.has('copy');
      if (del || force) {
        // Deleting a finished task branch while sitting on a protected branch is fine; only the
        // protected and integration names themselves are refused below.
        if (onProtected && !del) deny(protMsg('branch -f'));
        const targets = del ? o.pos : o.pos.slice(0, 1);
        for (const t of targets) {
          if (isProt(t) || isInteg(t)) deny(`git branch ${del ? 'delete' : 'force'} of "${t}" refused: it is a protected or integration branch.`);
          if (nightSession(ctx) && isNightBranch(ctx, t)) deny(`git branch ${del ? 'delete' : 'force'} of the live night branch "${t}" refused: ${NIGHT_BRANCH_WAY}.`);
        }
      }
      if (move) {
        const names = o.pos.length >= 2 ? o.pos.slice(0, 2) : [current, ...o.pos];
        // A copy only reads its source: copying the night branch to a new name leaves it as it is.
        const copy = !(o.flags.has('m') || o.flags.has('M') || o.flags.has('move'));
        for (const [i, t] of names.entries()) {
          if (isProt(t) || isInteg(t)) deny(`git branch rename/copy involving "${t}" refused: it is a protected or integration branch.`);
          if (nightSession(ctx) && isNightBranch(ctx, t) && !(copy && i === 0)) deny(`git branch rename/copy involving the live night branch "${t}" refused: ${NIGHT_BRANCH_WAY}.`);
        }
      }
      break;
    }
    case 'update-ref': {
      if (onProtected) deny(protMsg('update-ref'));
      if (nightSession(ctx) && args.includes('--stdin')) deny('git update-ref --stdin refused in a night run: the guard cannot read which refs it changes.');
      const o = parseOpts(args, { short: 'm', long: ['create-reflog'] });
      for (const r of o.pos) {
        if (/^refs\/heads\//.test(r) && (isProt(r) || isInteg(r))) deny(`git update-ref on "${r}" refused: it is a protected or integration branch.`);
        if (/^refs\/heads\//.test(r) && nightSession(ctx) && isNightBranch(ctx, r)) deny(`git update-ref on the live night branch "${r}" refused: ${NIGHT_BRANCH_WAY}.`);
      }
      break;
    }
    case 'checkout':
    case 'switch': {
      const o = parseOpts(args, { short: sub === 'checkout' ? 'bB' : 'cC', long: ['orphan', 'conflict', 'pathspec-from-file'] });
      const forceName = sub === 'checkout' ? o.values.B?.[0] : o.values.C?.[0];
      if (forceName !== undefined) {
        if (onProtected) deny(protMsg(sub === 'checkout' ? 'checkout -B' : 'switch -C'));
        if (isProt(forceName) || isInteg(forceName)) deny(`git ${sub} ${sub === 'checkout' ? '-B' : '-C'} "${forceName}" refused: it would reset a protected or integration branch.`);
        if (nightSession(ctx) && isNightBranch(ctx, forceName)) deny(`git ${sub} ${sub === 'checkout' ? '-B' : '-C'} "${forceName}" refused: it would reset the live night branch; ${NIGHT_BRANCH_WAY}.`);
      }
      // switch --force-create is -C spelled long. At night it gets the same refusals; in the day it
      // stays as in 0.5.
      const fc = args.indexOf('--force-create');
      const longForce = sub !== 'switch' ? undefined : fc !== -1 ? args[fc + 1] : args.find((a) => a.startsWith('--force-create='))?.slice('--force-create='.length);
      if (longForce !== undefined && nightSession(ctx) && (isNightBranch(ctx, longForce) || isProt(longForce) || isInteg(longForce))) {
        deny(`git switch --force-create "${longForce}" refused in a night run: it would reset the live night branch, a protected or the integration branch.`);
      }
      if (otherDir || !sameRepo(gitCwd, ctx)) break;
      // Track the branch this command line switches to, for later commands in the same line.
      const created = (sub === 'checkout' ? o.values.b?.[0] : o.values.c?.[0]) ?? forceName;
      if (created) {
        state.branch = created;
        state.branchUnknown = false;
      } else if (o.pos.length === 1 && !args.includes('--') && !o.flags.has('detach') && !o.flags.has('d')) {
        const target = o.pos[0];
        const prev = target === '-' ? '@{-1}' : /^@\{-\d+\}$/.test(target) ? target : null;
        if (prev) {
          const resolved = resolvePreviousBranch(ctx, gitCwd, prev);
          state.branch = resolved ?? undefined;
          state.branchUnknown = resolved === null;
        } else if (!(sub === 'checkout' && fs.existsSync(toAbsolute(target, gitCwd)))) {
          state.branch = target;
          state.branchUnknown = false;
        }
      }
      break;
    }
    case 'config': {
      const o = parseOpts(args, { short: 'f', long: ['file', 'blob', 'type', 'default', 'comment', 'value'] });
      let pos = o.pos;
      let mode = 'auto';
      if (['get', 'list', 'get-regexp', 'get-urlmatch', 'edit'].includes(pos[0])) mode = 'read';
      else if (['set', 'unset', 'rename-section', 'remove-section'].includes(pos[0])) mode = 'write';
      if (mode !== 'auto') pos = pos.slice(1);
      if (['get', 'get-all', 'get-regexp', 'list', 'l', 'get-urlmatch', 'show-origin'].some((f) => o.flags.has(f)) && mode === 'auto') mode = 'read';
      if (['unset', 'unset-all', 'add', 'replace-all', 'rename-section', 'remove-section'].some((f) => o.flags.has(f))) mode = 'write';
      if (mode === 'auto') mode = pos.length >= 2 ? 'write' : 'read';
      const key = (pos[0] ?? '').toLowerCase();
      if (mode === 'write' && ['user.name', 'user.email', 'core.hookspath'].includes(key)) {
        deny(`git config ${pos[0]} refused: identity and hook settings are managed by the user. Leave them as they are.`);
      }
      if (mode === 'write' && nightSession(ctx) && NIGHT_GIT_KEYS.test(key)) {
        deny(`git config ${pos[0]} refused in a night run: it can send a later push or git command past the night rules.`);
      }
      break;
    }
    case 'filter-branch':
    case 'filter-repo':
      deny(`git ${sub} refused: rewriting history is for a human to do by hand.`);
      break;
    case 'clean': {
      const o = parseOpts(args, { short: 'e', long: ['exclude'] });
      if (o.flags.has('n') || o.flags.has('dry-run')) break;
      if (o.flags.has('x') || o.flags.has('X')) {
        deny('git clean -x/-X refused: it deletes ignored files such as .env and local databases. Delete the specific build output directories instead.');
      } else if (o.flags.has('f') || o.flags.has('force')) {
        ask('git clean -f deletes untracked files permanently. Confirm, or run git clean -n first to see what would go.');
      }
      break;
    }
    case 'worktree':
      if (args[0] === 'move') {
        deny('git worktree move refused: moving a worktree breaks symlinked node_modules and slot bindings. Remove the worktree and create it again at the new path instead.');
      } else if (args[0] === 'remove') {
        const target = args.slice(1).filter((a) => !a.startsWith('-')).pop();
        if (target === undefined || !worktreeRemovable(target, ctx, gitCwd)) {
          ask('git worktree remove deletes a working tree. Confirm it holds nothing uncommitted (it is removed without asking only inside worktree.root, with a .agent-scope file and a clean status).');
        }
      } else if (args[0] === 'prune') {
        ask('git worktree prune deletes a working tree. Confirm it holds nothing uncommitted.');
      }
      break;
    default:
      break;
  }
}

/**
 * True when `target` is a finished agent worktree that may go without asking. All must hold:
 * - its real path (symlinks resolved) is strictly inside the real path of worktree.root
 *   (resolved against the repo root);
 * - git lists it in `git worktree list --porcelain`, and it is not the main worktree, not the
 *   current checkout, and not an ancestor of either;
 * - it holds a `.agent-scope` file (made by the project's setup);
 * - `git status --porcelain --ignored` shows nothing but `.agent-scope`, ignored build output
 *   (a directory named in guard.removableDirs), root-level `.env*` files the setup recreates and
 *   the gate's result records, `.claude/state/gate/<sha>.json` (read on disk: nothing else may
 *   sit under the root `.claude/state/`).
 *   Any other ignored file (local databases, uploads, media) makes it ask.
 */
export function worktreeRemovable(target, ctx, cwd) {
  const wtRoot = ctx.config.worktree?.root;
  if (!wtRoot || !ctx.repoRoot || typeof target !== 'string' || /[$`*?[]/.test(target)) return false;
  const real = (p) => normalizePath(fs.realpathSync(p));
  const lc = (s) => (process.platform === 'win32' ? s.toLowerCase() : s);
  try {
    const abs = real(toAbsolute(expandHome(target), cwd));
    const rootAbs = real(toAbsolute(wtRoot, ctx.repoRoot));
    if (!isInside(abs, rootAbs, { strict: true })) return false;
    const list = String(ctx.call('git', ['worktree', 'list', '--porcelain'], { cwd: ctx.repoRoot }));
    const trees = [];
    for (const line of list.split(/\r?\n/)) {
      if (!line.startsWith('worktree ')) continue;
      try {
        trees.push(real(line.slice('worktree '.length).trim()));
      } catch {
        // a registered worktree that no longer exists on disk
      }
    }
    if (!trees.some((t) => lc(t) === lc(abs))) return false;
    const protectedDirs = [trees[0], real(ctx.repoRoot), real(cwd), real(ctx.cwd)].filter(Boolean);
    for (const p of protectedDirs) {
      if (lc(p) === lc(abs) || isInside(p, abs)) return false;
    }
    if (!fs.statSync(path.join(abs, '.agent-scope')).isFile()) return false;
    const removable = new Set((ctx.config.guard?.removableDirs ?? []).map((d) => d.toLowerCase()));
    const status = String(ctx.call('git', ['-C', abs, 'status', '--porcelain', '--ignored'], { cwd: abs }));
    for (const raw of status.split(/\r?\n/)) {
      const l = raw.trimEnd();
      if (!l) continue;
      const code = l.slice(0, 2);
      const entry = l.slice(3).replace(/^"|"$/g, '');
      const isDir = entry.endsWith('/');
      const file = entry.replace(/\/$/, '');
      if (code === '??' && file === '.agent-scope') continue;
      if (code !== '!!') return false;
      if (file === '.agent-scope') continue;
      // The root-level .env exception is for files only: an ignored directory named .env.x is not derived.
      if (!isDir && !file.includes('/') && /^\.env($|\.)/.test(file)) continue;
      // A task worktree that ran the gate holds its result records; any other state file asks.
      if (file === '.claude/state' || file.startsWith('.claude/state/')) {
        if (onlyGateRecords(abs, file)) continue;
        return false;
      }
      if (file.split('/').some((s) => removable.has(s.toLowerCase()))) continue;
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * True when `rel` (an ignored entry under the root `.claude/state/` of `worktree`) holds nothing but
 * the gate's result records, `.claude/state/gate/<sha>.json` (gate.mjs), which the next gate run
 * writes again. A link (on the entry or on a folder above it), another file or another folder makes
 * it false.
 */
function onlyGateRecords(worktree, rel) {
  const stateRoot = path.join(worktree, '.claude', 'state');
  const walk = (p) => {
    const st = fs.lstatSync(p);
    const r = path.relative(stateRoot, p).split(path.sep).join('/');
    if (st.isDirectory()) return (r === '' || r === 'gate') && fs.readdirSync(p).every((n) => walk(path.join(p, n)));
    return st.isFile() && /^gate\/(?:[0-9a-f]{40}|[0-9a-f]{64})\.json$/.test(r);
  };
  try {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (!fs.lstatSync(path.join(worktree, ...parts.slice(0, i))).isDirectory()) return false;
    }
    return walk(path.join(worktree, ...parts));
  } catch {
    return false;
  }
}

/** Branch name behind @{-N}, or null when it cannot be resolved (or is a detached commit). */
function resolvePreviousBranch(ctx, cwd, selector) {
  try {
    const out = String(ctx.call('git', ['rev-parse', '--abbrev-ref', selector], { cwd })).trim();
    return out && out !== 'HEAD' ? out : null;
  } catch {
    return null;
  }
}

/** True when `git reset <args>` would move the current branch ref. */
function resetMovesRef(args, cwd) {
  if (args.some((a) => ['--soft', '--mixed', '--hard', '--merge', '--keep'].includes(a))) return true;
  if (args.includes('-p') || args.includes('--patch') || args.includes('--')) return false;
  const pos = args.filter((a) => !a.startsWith('-'));
  if (pos.length !== 1) return false; // nothing (unstage all) or commit + paths: the ref stays
  return !fs.existsSync(toAbsolute(pos[0], cwd));
}

/** Night rule for git merge: never into the live night branch; at night never into the target or the integration branch. */
function nightMerge(ctx, current, op, deny, isInteg) {
  if (nightSession(ctx) && current == null) deny(`git ${op} refused in a night run: the guard cannot tell which branch it runs on, so it may be the night branch or the target.`);
  else if (isNightBranch(ctx, current)) deny(`git ${op} into the live night branch "${current}" refused: ${NIGHT_BRANCH_WAY}.`);
  else if (nightSession(ctx) && current != null && (current === ctx.night.target || isInteg(current))) {
    deny(`git ${op} into "${current}" refused in a night run: the target and the integration branch never change at night.`);
  }
}

/** Where a pull takes only a fast-forward because of the night (a label for the message), or null. */
function nightPullPlace(ctx, current, isInteg) {
  if (isNightBranch(ctx, current)) return 'the live night branch';
  if (nightSession(ctx) && current != null && current === ctx.night.target) return 'the night target';
  if (nightSession(ctx) && isInteg(current)) return 'the integration branch in a night run';
  return null;
}

function evalPush(args, ctx, current, known, gitCwd, out) {
  const br = branchesOf(ctx.config);
  const o = parseOpts(args, { short: 'o', long: ['repo', 'receive-pack', 'exec', 'push-option'] });
  const deny = (reason) => out.push({ decision: 'deny', reason });
  const ask = (reason) => out.push({ decision: 'ask', reason });
  const force = o.flags.has('f') || o.flags.has('force') || o.flags.has('force-with-lease');
  const del = o.flags.has('d') || o.flags.has('delete');
  const guarded = br.protected.size > 0 || br.integration !== null || Boolean(ctx.night?.branch);
  const isProt = (b) => b != null && br.protected.has(shortRef(b));
  const isInteg = (b) => b != null && br.integration != null && shortRef(b) === br.integration;

  if ((o.flags.has('all') || o.flags.has('branches') || o.flags.has('mirror')) && guarded) {
    deny('git push --all/--mirror refused: it would push protected or integration branches. Push your task branch by name.');
  }
  // With --repo the remote comes from the option and every positional is a refspec.
  const repoOpt = o.values.repo?.[0];
  const remoteArg = repoOpt === undefined ? o.pos[0] : repoOpt;
  const specs = repoOpt === undefined ? o.pos.slice(1) : o.pos;
  if (remoteArg && remoteArg !== br.remote) ask(`git push to remote "${remoteArg}" (the configured remote is "${br.remote}"). Confirm this remote is intended.`);

  const targets = [];
  if (specs.length === 0 && !o.flags.has('all') && !o.flags.has('mirror') && !o.flags.has('branches') && !o.flags.has('tags')) {
    if (!known) return; // already asked for an unknown directory
    if (isProt(current)) {
      deny(`git push refused: the current branch "${current}" is protected. Push a task branch and open a pull request instead.`);
      return;
    }
    if (isInteg(current)) {
      deny(`git push refused: the current branch "${current}" is the integration branch, which only changes through gh pr merge after the gate. Push a task branch instead.`);
      return;
    }
    if (isNightBranch(ctx, current)) {
      deny(`git push refused: the current branch "${current}" is the live night branch; ${NIGHT_BRANCH_WAY}.`);
      return;
    }
    if (nightSession(ctx) && current != null && current === ctx.night.target) {
      deny(`git push refused in a night run: the current branch "${current}" is the night target, which a night run never changes.`);
      return;
    }
    if (!guarded) return;
    if (ctx.night?.branch && implicitPushIsWide(ctx, gitCwd)) {
      deny('git push without a refspec refused while a night is live: push.default=matching, or a push refspec or mirror configured for a remote, may send other branches, the night branch included. Push with source and destination, e.g. git push origin <task-branch>:<task-branch>.');
      return;
    }
    const dest = resolvePushDestination(ctx, gitCwd, remoteArg);
    if (dest === null) {
      ask('git push without a refspec: its destination branch could not be resolved (no @{push} or @{upstream}). Push with an explicit refspec, e.g. git push -u origin <task-branch>.');
      return;
    }
    targets.push({ dst: dest, plus: false, del: false });
  } else {
    // A source without :<destination> goes where a push refspec configured for the remote maps it.
    const sources = specs.filter((sp) => !sp.includes(':')).map((sp) => sp.replace(/^\+/, ''));
    const wide = ctx.night?.branch && !del && sources.length ? implicitPushIsWide(ctx, gitCwd, { sources, current }) : false;
    if (wide === 'upstream') {
      deny('git push of a source without a destination refused while a night is live: push.default=upstream (or tracking) sends it to its branch.<name>.merge, which is another branch and may be the night branch. Push with source and destination, e.g. git push origin <task-branch>:<task-branch>.');
    } else if (wide) {
      deny('git push of a source without a destination refused while a night is live: a push refspec or mirror configured for a remote may map it to another branch, the night branch included. Push with source and destination, e.g. git push origin <task-branch>:<task-branch>.');
    }
    for (const spec of specs) {
      const plus = spec.startsWith('+');
      const s = plus ? spec.slice(1) : spec;
      if (s === ':' || s === '') {
        if (guarded) deny('git push with a matching refspec (":") refused: it pushes every branch with the same name, protected ones included. Push your task branch by name.');
        continue;
      }
      let dst;
      const idx = s.indexOf(':');
      if (del) dst = s;
      else if (idx >= 0) dst = s.slice(idx + 1) || s.slice(0, idx);
      else dst = s === 'HEAD' || s === '@' ? current ?? 'HEAD' : s;
      // Only the destination decides: a tag source pushed onto a branch is still a branch push.
      if (dst.startsWith('refs/tags/')) continue;
      targets.push({ dst: shortRef(dst), plus, del: del || idx === 0 });
    }
  }
  for (const t of targets) {
    if (t.dst.includes('*')) {
      if (guarded) deny(`git push with a wildcard refspec ("${t.dst}") refused: it can reach protected branches. Push your task branch by name.`);
    } else if (isNightBranch(ctx, t.dst)) {
      deny(`git push to the live night branch "${t.dst}" refused: ${NIGHT_BRANCH_WAY}.`);
    } else if (nightSession(ctx) && ctx.night.target && t.dst === ctx.night.target) {
      deny(`git push to the night target "${t.dst}" refused: a night run never changes the target; a human merges its final pull request.`);
    } else if (isProt(t.dst)) {
      deny(`git push to protected branch "${t.dst}" refused. Push your task branch and open a pull request instead.`);
    } else if (isInteg(t.dst)) {
      deny(`git push to the integration branch "${t.dst}" refused: it only changes through gh pr merge after the gate. Push your task branch and open a pull request.`);
    } else if (force || t.plus || t.del) {
      // force-pushing or deleting a task branch is fine
    }
  }
}

/**
 * True when a push without a refspec may send more than the current branch: push.default is matching,
 * or a remote has a push refspec or mirror set. A lookup that git could not run counts as true. For
 * named sources, 'upstream' when push.default=upstream (or tracking) sends one to another branch.
 */
function implicitPushIsWide(ctx, cwd, { sources = null, current = null } = {}) {
  const get = (args) => {
    try {
      return String(ctx.call('git', ['config', ...args], { cwd })).trim();
    } catch (err) {
      return typeof err?.status === 'number' ? '' : null; // exit 1: not set
    }
  };
  const mode = get(['--get', 'push.default']);
  // Every remote, not only the named one: pushRemote or remote.pushDefault may choose another.
  const remotes = get(['--get-regexp', '^remote\\..*\\.(push|mirror)$']);
  if (mode === null || remotes === null) return true;
  if (sources) {
    // A named source: matching plays no part, but upstream (or tracking) sends a branch to
    // branch.<name>.merge, which may be the night branch.
    if (mode === 'upstream' || mode === 'tracking') {
      for (const s of sources) {
        const name = (s === 'HEAD' || s === '@' ? current ?? '' : s).replace(/^refs\/heads\//, '');
        const merge = name ? get(['--get', `branch.${name}.merge`]) : null;
        if (merge === null || (merge !== '' && merge !== `refs/heads/${name}`)) return 'upstream';
      }
    }
  } else if (mode === 'matching') return true;
  // A bare mirror key, or any value but false, no, off and 0 (git reads a number as true unless it is 0), is true.
  return remotes.split('\n').some((l) => /\.push\s/i.test(l) || (/\.mirror(\s|$)/i.test(l) && !/\.mirror\s+(false|no|off|0+)\s*$/i.test(l)));
}

function resolvePushDestination(ctx, cwd, remoteArg) {
  for (const spec of ['@{push}', '@{upstream}']) {
    try {
      const out = String(ctx.call('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', spec], { cwd })).trim();
      if (!out) continue;
      const remote = remoteArg && out.startsWith(`${remoteArg}/`) ? remoteArg : out.split('/')[0];
      return out.slice(remote.length + 1);
    } catch {
      // try the next form
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// gh

function ghJson(ctx, args, cwd) {
  return JSON.parse(ctx.call('gh', args, { cwd }));
}

/** Removes gh's leading global flags (--repo/-R, --hostname, others) so the command group is found. */
export function stripGhGlobals(argv) {
  let repo;
  let k = 1;
  while (k < argv.length && argv[k].startsWith('-')) {
    const a = argv[k];
    if (a === '--repo' || a === '-R') {
      repo = argv[k + 1];
      k += 2;
    } else if (a.startsWith('--repo=')) {
      repo = a.slice('--repo='.length);
      k++;
    } else if (a.startsWith('-R') && a.length > 2) {
      repo = a.slice(2);
      k++;
    } else if (a === '--hostname') {
      k += 2;
    } else {
      k++;
    }
  }
  return { argv: [argv[0], ...argv.slice(k)], repo };
}

function evalGh(cmd, ctx, state, out) {
  const { argv: ghArgv, repo: globalRepo } = stripGhGlobals(cmd.argv);
  const [, group, sub, ...rest] = ghArgv;
  const deny = (reason) => out.push({ decision: 'deny', reason });
  const ask = (reason) => out.push({ decision: 'ask', reason });
  const config = ctx.config;

  if (group === 'pr' && (sub === 'create' || sub === 'edit')) {
    if (sub === 'create' && configBroken(ctx, 'gh pr create', out)) return;
    const o = parseOpts(rest, {
      short: 'tbFBHalmprRTe',
      long: ['title', 'body', 'body-file', 'base', 'head', 'assignee', 'label', 'milestone', 'project', 'reviewer', 'template', 'repo', 'add-label', 'remove-label', 'add-reviewer', 'remove-reviewer', 'add-assignee', 'remove-assignee', 'add-project', 'remove-project', 'recover'],
    });
    const texts = [...(o.values.t ?? []), ...(o.values.title ?? []), ...(o.values.b ?? []), ...(o.values.body ?? [])];
    for (const f of [...(o.values.F ?? []), ...(o.values['body-file'] ?? [])]) texts.push(readMessageFile(f, state.cwd, cmd, state.cmds));
    checkMessage(texts, 'Pull request text', config, out);
    return;
  }
  if (group === 'pr' && sub === 'merge') {
    if (nightSession(ctx)) {
      deny('gh pr merge refused in a night run: task pull requests are merged only by node night-branch.mjs merge <pr>, which checks the four conditions.');
      return;
    }
    evalPrMerge(rest, ctx, state, cmd, out, globalRepo);
    return;
  }
  if ((group === 'pr' && (sub === 'comment' || sub === 'review')) || (group === 'issue' && sub === 'comment')) {
    const o = parseOpts(rest, { short: 'bFR', long: ['body', 'body-file', 'repo'] });
    const texts = [...(o.values.b ?? []), ...(o.values.body ?? [])];
    for (const f of [...(o.values.F ?? []), ...(o.values['body-file'] ?? [])]) texts.push(readMessageFile(f, state.cwd, cmd, state.cmds));
    const what = group === 'issue' ? 'Issue comment' : sub === 'comment' ? 'Pull request comment' : 'Pull request review';
    checkMessage(texts, what, config, out, { authorshipOnly: true });
    return;
  }
  if (group === 'alias' && (sub === 'set' || sub === 'import') && nightSession(ctx)) {
    deny(`gh alias ${sub} refused in a night run: an alias can run gh pr merge past the night rules.`);
    return;
  }
  if (group === 'api') {
    const args = ghArgv.slice(2);
    const o = parseOpts(args, { short: 'XfFHpqt', long: ['method', 'raw-field', 'field', 'header', 'preview', 'jq', 'template', 'input', 'cache', 'hostname'] });
    const endpoint = String(o.pos[0] ?? '').replace(/^https:\/\/api\.github\.com\//, '').replace(/^\//, '');
    const hasFields = ['f', 'F', 'raw-field', 'field', 'input'].some((f) => o.flags.has(f));
    const method = String(o.values.X?.[0] ?? o.values.method?.[0] ?? (hasFields ? 'POST' : 'GET')).toUpperCase();
    if (endpoint === 'graphql') {
      const q = [...(o.values.f ?? []), ...(o.values.F ?? []), ...(o.values['raw-field'] ?? []), ...(o.values.field ?? [])].join('\n');
      if (/\bmutation\b/i.test(q)) ask('gh api graphql mutation: it can change repository state. Confirm this change.');
      return;
    }
    if (/^repos\/[^/]+\/[^/]+/.test(endpoint) && WRITE_METHODS.has(method)) {
      const isStatus = method === 'POST' && /^repos\/[^/]+\/[^/]+\/statuses\/[^/]+$/.test(endpoint);
      const isComment =
        (method === 'POST' || method === 'PATCH') &&
        /^repos\/[^/]+\/[^/]+\/(issues|pulls)\/(\d+\/comments|comments\/\d+|comments\/\d+\/replies|\d+\/comments\/\d+\/replies)$/.test(endpoint);
      if (!isStatus && !isComment) {
        deny(`gh api ${method} ${endpoint} refused: repository settings, branches, rulesets, hooks and collaborators are managed by a human. Ask the user to make this change.`);
      }
    } else if (WRITE_METHODS.has(method) && !/^repos\//.test(endpoint)) {
      ask(`gh api ${method} ${endpoint}: a write outside a repository. Confirm this change.`);
    }
    return;
  }
  if (group === 'repo' && ['edit', 'delete', 'rename', 'archive', 'unarchive'].includes(sub)) return deny(`gh repo ${sub} refused: repository settings are managed by a human.`);
  if (group === 'secret') return deny('gh secret refused: secrets are managed by a human. Ask the user to set it.');
  if (group === 'variable' && ['set', 'delete'].includes(sub)) return deny(`gh variable ${sub} refused: repository variables are managed by a human.`);
  if (group === 'auth' && sub === 'token') return deny('gh auth token refused: it prints a credential. gh commands authenticate on their own.');
  if (group === 'auth' && sub === 'status' && rest.some((a) => a === '--show-token' || a === '-t')) {
    deny('gh auth status --show-token refused: it prints a credential. Use gh auth status without it.');
  }
}

function evalPrMerge(args, ctx, state, cmd, out, globalRepo) {
  const deny = (reason) => out.push({ decision: 'deny', reason });
  const ask = (reason) => out.push({ decision: 'ask', reason });
  const config = ctx.config;
  const br = branchesOf(config);
  const o = parseOpts(args, { short: 'tbFAR', long: ['subject', 'body', 'body-file', 'author-email', 'match-head-commit', 'repo'] });
  if (o.flags.has('admin')) return deny('gh pr merge --admin refused: it bypasses branch protection. Get the required checks and reviews green instead.');
  if (o.flags.has('auto')) return deny('gh pr merge --auto refused: the merge must happen now, on the commit the gate checked. Merge explicitly once the gate is green.');
  if (o.flags.has('delete-branch') || o.flags.has('d')) {
    return deny(
      'gh pr merge --delete-branch refused: gh then switches the local checkout (or another worktree) to the base branch. Merge without it, then delete the remote branch with git push <remote> --delete <branch>.',
    );
  }
  const texts = [...(o.values.t ?? []), ...(o.values.subject ?? []), ...(o.values.b ?? []), ...(o.values.body ?? [])];
  for (const f of [...(o.values.F ?? []), ...(o.values['body-file'] ?? [])]) texts.push(readMessageFile(f, state.cwd, cmd, state.cmds));
  checkMessage(texts, 'Merge commit text', config, out);
  if (configBroken(ctx, 'gh pr merge', out)) return;
  if ([o.pos[0], o.values['match-head-commit']?.[0], o.values.R?.[0], o.values.repo?.[0], globalRepo].some((v) => typeof v === 'string' && /[$`]|%\w+%/.test(v))) {
    return deny(`gh pr merge refused: ${SHELL_VAR_NOTE}`);
  }

  const repo = o.values.R?.[0] ?? o.values.repo?.[0] ?? globalRepo;
  const repoArgs = repo ? ['--repo', repo] : [];
  const sel = o.pos[0];
  const cwd = state.cwd;
  let pr;
  try {
    pr = ghJson(ctx, ['pr', 'view', ...(sel ? [sel] : []), '--json', 'baseRefName,headRefOid,headRefName,files', ...repoArgs], cwd);
  } catch (err) {
    return deny(`gh pr merge refused: the pull request could not be looked up (${err.message}), so its base and head are unknown. Check gh auth and the PR number, then retry.`);
  }
  const base = pr.baseRefName;
  if (isNightBranch(ctx, base)) return deny(`gh pr merge refused: the pull request targets the live night branch "${base}"; ${NIGHT_BRANCH_WAY}.`);
  if (br.protected.has(base)) return deny(`gh pr merge refused: the pull request targets protected branch "${base}". Merging there is for a human.`);
  const sha = pr.headRefOid;
  const short = String(sha).slice(0, 12);
  const mhc = o.values['match-head-commit']?.[0];
  const mhcOk = typeof mhc === 'string' && (mhc === sha || (mhc.length >= 7 && /^[0-9a-f]+$/i.test(mhc) && String(sha).toLowerCase().startsWith(mhc.toLowerCase())));
  if (!mhcOk) {
    deny(`gh pr merge refused: add --match-head-commit ${sha} so the merge fails if the branch moves after this check.`);
  }
  if (!br.integration || base !== br.integration) return;

  try {
    const nwo = repo ?? ghJson(ctx, ['repo', 'view', '--json', 'nameWithOwner'], cwd).nameWithOwner;
    const statusContext = config.gate?.statusContext || 'local-gate';
    let entry;
    try {
      const status = ghJson(ctx, ['api', `repos/${nwo}/commits/${sha}/status`], cwd);
      entry = (status.statuses ?? []).find((s) => s.context === statusContext);
    } catch (err) {
      return deny(`gh pr merge refused: the "${statusContext}" commit status could not be read (${err.message}).`);
    }
    if (!entry || entry.state !== 'success') {
      deny(`gh pr merge refused: commit status "${statusContext}" on ${short} is ${entry ? entry.state : 'missing'}. Run the gate (node scripts/gate.mjs --post-status) on that exact commit first.`);
    } else {
      const tier = /^(T[0-3])\b/.exec(String(entry.description ?? ''))?.[1];
      if (!tier) ask(`gh pr merge: the gate status on ${short} does not record a tier, so the merge policy is unknown. Confirm the merge.`);
      else {
        const policy = config.tiers?.[tier]?.merge ?? 'orchestrator';
        if (policy === 'ask' || policy === 'human') ask(`gh pr merge: ${tier} changes need the user's approval before merging (tiers.${tier}.merge is "${policy}").`);
      }
    }

    let intSha;
    try {
      intSha = String(ctx.call('gh', ['api', `repos/${nwo}/branches/${br.integration}`, '--jq', '.commit.sha'], { cwd })).trim();
      if (!/^[0-9a-f]{4,64}$/i.test(intSha)) throw new Error(`unexpected answer "${intSha.slice(0, 40)}"`);
    } catch (err) {
      return deny(`gh pr merge refused: the current ${br.integration} commit on the server could not be read (${err.message}).`);
    }
    const fetchMsg = `git fetch and rebase onto ${br.integration}, then rerun the gate`;
    for (const obj of [intSha, sha]) {
      try {
        ctx.call('git', ['cat-file', '-e', `${obj}^{commit}`], { cwd });
      } catch {
        return deny(`gh pr merge refused: commit ${obj.slice(0, 12)} is not in the local repository. ${fetchMsg}.`);
      }
    }
    try {
      ctx.call('git', ['merge-base', '--is-ancestor', intSha, sha], { cwd });
    } catch (err) {
      return deny(
        err && err.status === 1
          ? `gh pr merge refused: the pull request head does not contain the current ${br.integration} (${intSha.slice(0, 12)}). ${fetchMsg}.`
          : `gh pr merge refused: the head could not be compared with ${br.integration} (${err.message}). ${fetchMsg}.`,
      );
    }
  } catch (err) {
    return deny(`gh pr merge refused: a merge check failed (${err.message}).`);
  }

  try {
    const files = (pr.files ?? []).map((f) => f.path);
    const risk = analyzeRisk({ cwd, config, pr: sel ?? pr.headRefName, repo, prFiles: files, baseRefName: base, exec: (f, a, op) => ctx.call(f, a, op) });
    if (risk.touchesRisk === null) ask(`gh pr merge: risk analysis unavailable (${risk.error}). Confirm the merge.`);
    else if (risk.touchesRisk) {
      const list = [...risk.riskFiles, ...risk.contentHits.map((h) => `${h.file}:${h.line}`)].slice(0, 8).join(', ');
      ask(`gh pr merge: this pull request touches risk paths (${list}). The user approves risky merges.`);
    }
  } catch (err) {
    ask(`gh pr merge: risk analysis unavailable (${err.message}). Confirm the merge.`);
  }
}

// ---------------------------------------------------------------------------
// Files, secrets, deletion

/** The argument and what it matches on disk. In a folder named without wildcards `*` matches hidden names too, as in PowerShell. */
function expandArgGlob(arg, cwd) {
  if (!/[*?[]/.test(arg)) return [arg];
  const norm = normalizePath(arg);
  const slash = norm.lastIndexOf('/');
  const dirPart = slash >= 0 ? norm.slice(0, slash) || '/' : '.';
  const pat = slash >= 0 ? norm.slice(slash + 1) : norm;
  if (/[*?[]/.test(dirPart)) {
    const { head, names } = globPaths(norm, cwd);
    return [arg, ...(names ?? [head])];
  }
  const fits = globName(pat);
  try {
    const names = fs.readdirSync(toAbsolute(dirPart, cwd)).filter((n) => fits(n) && !(n.startsWith('.') && /^\[[!^]/.test(pat)));
    return [arg, ...names.map((n) => (slash >= 0 ? `${dirPart}/${n}` : n))];
  } catch {
    return [arg];
  }
}

function pathArgs(argv) {
  const out = [];
  let afterDashes = false;
  for (const a of argv.slice(1)) {
    if (!afterDashes && a === '--') {
      afterDashes = true;
      continue;
    }
    if (!afterDashes && a.startsWith('-')) {
      const eq = a.indexOf('=');
      if (a.startsWith('--') && eq > 0) out.push(a.slice(eq + 1));
      continue;
    }
    out.push(a);
  }
  return out;
}

/**
 * Options of the search tools that the guard can place: short and long are those that take a value,
 * shortFlags and longFlags those that do not. Only what GNU grep 3 and ripgrep 14 both document and
 * agents use; with any other option the guard does not know which word is the pattern.
 */
const GREP_OPTS = {
  short: 'ABCDdefm',
  shortFlags: '0123456789EFGHILPRTUVZabchilnoqrsvwxz',
  long: ['after-context', 'before-context', 'binary-files', 'context', 'devices', 'directories', 'exclude', 'exclude-dir', 'exclude-from', 'file', 'include', 'label', 'max-count', 'regexp'],
  longFlags: [
    'basic-regexp', 'byte-offset', 'color', 'colour', 'count', 'dereference-recursive', 'extended-regexp', 'files-with-matches', 'files-without-match', 'fixed-strings',
    'ignore-case', 'initial-tab', 'invert-match', 'line-buffered', 'line-number', 'line-regexp', 'no-filename', 'no-ignore-case', 'no-messages', 'null', 'null-data',
    'only-matching', 'perl-regexp', 'quiet', 'recursive', 'silent', 'text', 'with-filename', 'word-regexp',
  ],
};
const RG_OPTS = {
  short: 'ABCEMTdefgjmrt',
  shortFlags: '.0FHILNPSUabchilnopqsuvwxz',
  long: [
    'after-context', 'before-context', 'color', 'colors', 'context', 'context-separator', 'encoding', 'engine', 'file', 'glob', 'iglob', 'ignore-file',
    'max-columns', 'max-count', 'max-depth', 'max-filesize', 'regexp', 'replace', 'sort', 'sortr', 'threads', 'type', 'type-not',
  ],
  longFlags: [
    'binary', 'case-sensitive', 'column', 'count', 'count-matches', 'crlf', 'files-with-matches', 'files-without-match', 'fixed-strings', 'follow', 'heading', 'hidden',
    'ignore-case', 'invert-match', 'json', 'line-number', 'line-regexp', 'multiline', 'multiline-dotall', 'no-filename', 'no-heading', 'no-ignore', 'no-ignore-dot',
    'no-ignore-exclude', 'no-ignore-files', 'no-ignore-global', 'no-ignore-parent', 'no-ignore-vcs', 'no-line-number', 'no-messages', 'null', 'only-matching', 'pcre2',
    'pretty', 'quiet', 'smart-case', 'stats', 'text', 'trim', 'vimgrep', 'with-filename', 'word-regexp',
  ],
};

/**
 * True when the shell may turn the word into several, or into none: outside quotes it holds a
 * variable, a command substitution, a brace list, or a glob that matches something in cwd. Inside
 * quotes only "$@" and "${list[@]}" do. PowerShell drops the quotes, and the grep of Git for Windows
 * then expands braces and globs itself.
 */
function maySplit(word, raw, cwd, ps) {
  const bare = ps ? word : raw.replace(/\\[\s\S]|'[^']*'|"(?:[^"\\]|\\[\s\S])*"/g, (q) => /^".*\$(?:@|\{(?:@|\w+\[@))/s.exec(q) ? '$@' : '');
  if (ps && /^@\w/.test(raw)) return true;
  if (/\$[\w{(@*#?!$-]|`/.test(bare)) return true;
  // What a brace list or a glob makes of an option starts like the option.
  if (bare.startsWith('-')) return false;
  if (/\{[^}]*(,|\.\.)/.test(bare)) return true;
  return /[*?[]/.test(bare) && expandArgGlob(word, cwd).length > 1;
}

/**
 * The path arguments of a grep or rg command without its pattern, or null when the guard cannot tell
 * them apart: an option it does not know, a pattern or value that may be more words than one, a
 * variable that makes grep read its words in another way, or a folder it does not know (cwdLost, env -C).
 */
function searchPaths(o, spec, cmd, ctx, state) {
  if (cmd.fromXargs || state.cwdLost || cmd.chdir !== undefined || cmd.envSplit || cmd.envOptions) return null;
  if (['POSIXLY_CORRECT', 'GREP_OPTIONS'].some((n) => (cmd.envAssignments?.[n] ?? ctx.env?.[n]) !== undefined)) return null;
  const known = (n) => (n.length === 1 ? spec.short.includes(n) || spec.shortFlags.includes(n) : spec.long.includes(n) || spec.longFlags.includes(n));
  if (![...o.flags].every(known)) return null;
  const paths = ['e', 'regexp', 'f', 'file'].some((n) => o.flags.has(n)) ? o.pos : o.pos.slice(1);
  if (cmd.argv.some((a, k) => k > 0 && !paths.includes(a) && maySplit(a, cmd.rawArgv[k], state.cwd, cmd.dialect === 'powershell'))) return null;
  return paths;
}

/** True for a folder, false for a file, null when nothing is there. */
function isFolder(p, cwd) {
  try {
    return fs.statSync(toAbsolute(expandHome(p), cwd)).isDirectory();
  } catch {
    return null;
  }
}

/** Most names one glob may give; past that its folder is scanned as a whole. */
const MAX_GLOB_NAMES = 5000;

/** A test for one name of a path with wildcards. A name counts when it matches in either reading of the case: file systems and the ranges of a locale differ. */
function globName(seg) {
  const body = seg.replace(/\[([!^]?)(\]?(?:\[[:.=][^\]]*\]|[^\]])*)\]|[\s\S]/g, (c, not, set) => {
    if (set === undefined) return { '*': '.*', '?': '.' }[c] ?? c.replace(/[.+^${}()|[\]\\]/, '\\$&');
    const one = `[${not ? '^' : ''}${set.replace(/[\\\]^[]/g, '\\$&')}]`;
    try {
      // A class such as [:alpha:] and a range a locale orders another way ([a-Z]): any character.
      return /\[[:.=]/.test(set) ? '.' : new RegExp(one) && one;
    } catch {
      return '.';
    }
  });
  const res = ['s', 'is'].map((flags) => new RegExp(`^${body}$`, flags));
  return (name) => res.some((re) => re.test(name));
}

/** What one name of a glob matches in dir: like the shell, hidden names only when the name starts with a dot. */
function globIn(dir, seg, cwd) {
  const join = (n) => (dir.endsWith('/') ? `${dir}${n}` : `${dir}/${n}`);
  if (!/[*?[]/.test(seg)) return [join(seg)];
  const read = (d) => {
    try {
      return fs.readdirSync(toAbsolute(d, cwd), { withFileTypes: true }).filter((e) => seg.startsWith('.') || !e.name.startsWith('.'));
    } catch {
      return [];
    }
  };
  if (seg !== '**') {
    const fits = globName(seg);
    return read(dir).filter((e) => e.name === seg || fits(e.name)).map((e) => join(e.name));
  }
  // dir and every folder below it, for the shells that read ** so (the others read it as *, which is part of that).
  const below = [dir];
  for (let k = 0; k < below.length && below.length <= MAX_GLOB_NAMES; k++) {
    for (const e of read(below[k])) if (e.isDirectory() && !SCAN_SKIP_DIRS.has(e.name)) below.push(`${below[k].replace(/\/$/, '')}/${e.name}`);
  }
  return below;
}

/** The folder before the first wildcard of a path (head), and the paths it matches, or no names when they are too many. */
function globPaths(p, cwd) {
  const segs = p.split('/');
  const first = segs.findIndex((s) => /[*?[]/.test(s));
  const lead = segs.slice(0, first).join('/');
  const head = /^([a-z]:)?$/i.test(lead) ? (p.startsWith('/') || lead ? `${lead}/` : '.') : lead;
  let names = [head];
  for (const seg of segs.slice(first)) {
    names = names.flatMap((dir) => globIn(dir, seg, cwd));
    if (names.length > MAX_GLOB_NAMES) return { head };
  }
  return { head, names };
}

/**
 * The folders a recursive search reads for one path argument: none when it names files only (secretHit
 * checks those by their names). placed is false when there may be more (a variable, a path that is not there, a glob that matches nothing or may climb: `.*` matches `..` in some shells).
 */
function searchedDirs(arg, cwd) {
  const found = arg === '/dev/null' ? false : isFolder(arg, cwd);
  if (found !== null) return { placed: true, dirs: found ? [arg] : [] };
  const p = normalizePath(expandHome(arg));
  const wild = /(?:^|\/)([^/]*[*?[].*)$/.exec(p)?.[1];
  if (!wild || /[$`{}()]|(^|\/)\.[.*?[]/.test(wild)) return { placed: false, dirs: [] };
  const { head, names } = globPaths(p, cwd);
  if (!names) return { placed: true, dirs: [head] };
  const at = names.map((q) => [q, isFolder(q, cwd)]).filter(([, folder]) => folder !== null);
  // A glob that only starts with a wildcard does not name node_modules and the like: skipped, as in any scan.
  const skips = /^[*?[]/.test(path.posix.basename(p));
  const folders = at.filter(([, folder]) => folder).map(([q]) => q);
  const dirs = folders.filter((q) => !(skips && SCAN_SKIP_DIRS.has(path.posix.basename(q))));
  return { placed: at.length > 0 && dirs.length === folders.length, dirs };
}

function secretHit(arg, ctx, cwd) {
  if (!arg || /^[a-z]+:\/\//i.test(arg)) return null;
  for (const p of expandArgGlob(expandHome(arg), cwd)) {
    if (isSecretPath(p, ctx.config, { cwd, root: ctx.repoRoot })) return p === expandHome(arg) ? arg : p;
  }
  return null;
}

/** First secret file found under the folders (absolute paths; one bounded walk over all, level by level), or null. */
export function findSecretUnder(dirs, ctx, { maxEntries = 5000, maxDepth = 6 } = {}) {
  const config = ctx.config;
  const opts = { cwd: ctx.cwd, root: ctx.repoRoot };
  const named = dirs.find((d) => isSecretPath(d, config, opts));
  if (named) return named;
  const queue = dirs.map((d) => [d, 0]);
  let seen = 0;
  while (queue.length) {
    const [d, depth] = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++seen > maxEntries) return null;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!SCAN_SKIP_DIRS.has(e.name) && depth < maxDepth) queue.push([p, depth + 1]);
        if (isSecretPath(path.join(p, 'x'), config, opts)) return p;
      } else if (isSecretPath(p, config, opts)) {
        return p;
      }
    }
  }
  return null;
}

function evalSecrets(cmd, ctx, state, out) {
  const b = baseName(cmd.argv[0]);
  const ps = cmd.dialect === 'powershell';
  const deny = (what) =>
    out.push({
      decision: 'deny',
      reason: `Reading secret file "${what}" refused. Ask the user for the specific non-secret value you need, or read the example file (.env.example) instead.`,
    });
  const denyWith = (reason) => out.push({ decision: 'deny', reason });
  for (const r of cmd.redirects) {
    if (r.op === '<' || r.op === '<>') {
      const hit = secretHit(r.target, ctx, state.cwd);
      if (hit) deny(hit);
    }
  }
  const isSearch = b === 'rg' || b === 'grep' || b === 'egrep' || b === 'fgrep';
  if (READERS.has(b)) {
    for (const a of pathArgs(cmd.argv)) {
      const hit = secretHit(a, ctx, state.cwd);
      if (hit) {
        deny(hit);
        break;
      }
    }
  }
  // Recursive search that reads hidden or ignored files.
  if (isSearch) {
    const args = cmd.argv.slice(1);
    const spec = b === 'rg' ? RG_OPTS : GREP_OPTS;
    const o = parseOpts(args, spec);
    // -f.env: pathArgs does not see a value attached to a short option.
    const listed = (o.values.f ?? []).map((v) => v && secretHit(v, ctx, state.cwd)).find(Boolean);
    if (listed) deny(listed);
    let reads = false;
    if (b === 'rg') {
      // A single -u already equals --no-ignore, and -. is --hidden: any such flag in any single-dash cluster counts.
      // Look only at the leading letters of each single-dash token (before a digit, quote, ! or other value text),
      // so -uuM100 and -uug!x trip while -M100 does not.
      const clusterReads = args.some((a) => /^-(?!-)/.test(a) && /[u.]/.test(/^-([a-zA-Z.]*)/.exec(a)[1]));
      reads = clusterReads || args.some((a) => a === '--hidden' || a.startsWith('--no-ignore'));
    } else {
      reads = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) && !a.startsWith('--')) || args.includes('--recursive') || args.includes('--dereference-recursive');
    }
    if (reads) {
      // Each path by the folders it reads; without a path, the current folder.
      const paths = searchPaths(o, spec, cmd, ctx, state);
      const places = (paths ?? []).map((p) => ({ name: p, ...searchedDirs(p, state.cwd) }));
      const placed = paths && places.every((p) => p.placed);
      // What the guard cannot place: any word that is a folder may be searched, and without one the current folder.
      const folders = placed ? [] : pathArgs(cmd.argv).filter((p) => isFolder(p, state.cwd));
      if (paths?.length === 0 || (!placed && !folders.length)) folders.push('.');
      places.push(...folders.map((d) => ({ name: d, dirs: [d] })));
      for (const { name: d, dirs } of places) {
        const hit = dirs.length ? findSecretUnder(dirs.map((q) => toAbsolute(expandHome(q), state.cwd)), ctx) : null;
        if (hit) {
          const fix =
            b === 'rg'
              ? 'drop --hidden/-uu/--no-ignore; plain rg skips ignored files such as .env'
              : 'Use `git grep <pattern>` (tracked files only) or plain `rg <pattern>` (skips ignored files such as .env); or narrow the path to a directory without secrets';
          denyWith(`${b} over "${d}" would read a secret file (${normalizePath(hit)}). Refused: ${fix}.`);
          break;
        }
      }
    }
  }
  const args = cmd.argv.slice(1);
  const dumpMsg = (what) => `${what} prints every environment variable, secrets included. Print only the variable you need, e.g. printenv NODE_ENV.`;
  const secretVar = (what, name) => `${what}: ${name} looks like a secret. Ask the user for the value instead.`;
  if (b === 'printenv') {
    if (!args.length) denyWith(dumpMsg('printenv without arguments'));
    else {
      const bad = args.find((a) => SECRET_ENV_RE.test(a));
      if (bad) denyWith(secretVar(`printenv ${args.join(' ')}`, bad));
    }
  }
  if (b === 'env' && cmd.argv.length === 1) denyWith(dumpMsg('env without a command'));
  if ((b === 'export' || b === 'declare' || b === 'typeset') && (args.length === 0 || (args.length === 1 && /^-[px]+$/.test(args[0])))) {
    denyWith(dumpMsg(`${b} ${args.join(' ')}`.trim()));
  }
  if (b === 'set' && args.length === 0 && !ps) denyWith(dumpMsg('set without arguments'));
  if (['get-childitem', 'gci', 'ls', 'dir'].includes(b) && args.some((a) => /^env:\\?$/i.test(a))) denyWith(dumpMsg(`${b} env:`));
  if (b === 'echo' || b === 'printf' || b === 'print' || b === 'write-output' || b === 'write-host') {
    for (const a of args) {
      for (const m of a.matchAll(/\$(?:env:)?\{?([A-Za-z_][A-Za-z0-9_]*)/gi)) {
        if (SECRET_ENV_RE.test(m[1])) {
          denyWith(secretVar(`${b} of $${m[1]}`, m[1]));
          break;
        }
      }
    }
  }
}

/** Classifies one recursive-delete target: null (allowed) or {decision, reason}. */
export function classifyRemoval(target, ctx, cwd) {
  const config = ctx.config;
  const removable = new Set((config.guard?.removableDirs ?? []).map((d) => d.toLowerCase()));
  const t = expandHome(target);
  if (t === '' || t === '{}' || /\$/.test(t)) {
    return { decision: 'ask', reason: `Recursive delete of "${target}": the path depends on a variable or placeholder and cannot be checked. Run it with the literal path (the guard checks the command before it runs and cannot resolve shell variables), or confirm the exact target.` };
  }
  const abs = toAbsolute(t, cwd);
  const lc = (s) => (process.platform === 'win32' ? s.toLowerCase() : s);
  const segs = abs.split('/').filter(Boolean);
  if (abs === '/' || /^[a-z]:\/?$/i.test(abs) || segs.length === 0) return { decision: 'deny', reason: `Recursive delete of the file system root ("${target}") refused.` };
  if (lc(abs) === lc(ctx.homeDir)) return { decision: 'deny', reason: `Recursive delete of the home directory ("${target}") refused.` };
  if (segs.some((s) => s === '.git')) return { decision: 'deny', reason: `Recursive delete inside .git ("${target}") refused: it destroys repository history.` };
  if (isInside(abs, ctx.tmpDir, { strict: true })) return null;
  try {
    const gitFile = path.join(abs, '.git');
    if (fs.existsSync(gitFile) && fs.statSync(gitFile).isFile()) {
      if (worktreeRemovable(target, ctx, cwd)) return null;
      return { decision: 'ask', reason: `Recursive delete of "${target}" removes a git worktree. Prefer git worktree remove; confirm it holds nothing uncommitted.` };
    }
  } catch {
    // ignore
  }
  const root = ctx.repoRoot;
  if (root && lc(abs) === lc(root)) return { decision: 'deny', reason: `Recursive delete of the repository root ("${target}") refused.` };
  if (root && isInside(root, abs)) return { decision: 'deny', reason: `Recursive delete of "${target}" refused: it contains the repository.` };
  if (!root || !isInside(abs, root)) return { decision: 'deny', reason: `Recursive delete of "${target}" refused: it is outside the repository. Delete it yourself if it really should go.` };
  const rel = relativeTo(abs, root).split('/');
  if (rel.some((s) => !/[*?[]/.test(s) && removable.has(s.toLowerCase()))) return null;
  return {
    decision: 'deny',
    reason: `Recursive delete of "${target}" refused: only build output and dependency folders (${[...removable].join(', ')}) may be deleted recursively. Delete individual files, or ask the user.`,
  };
}

const PS_VALUE_PARAMS = ['path', 'literalpath', 'filter', 'include', 'exclude', 'credential', 'stream', 'lp', 'pspath'];
const PS_SWITCH_PARAMS = ['recurse', 'force', 'whatif', 'confirm', 'verbose', 'debug', 'erroraction', 'warningaction'];

/** Resolves a (possibly abbreviated) PowerShell parameter name; null when unknown or ambiguous. */
function psParam(name) {
  const all = [...PS_VALUE_PARAMS, ...PS_SWITCH_PARAMS];
  if (all.includes(name)) return name;
  const c = all.filter((p) => p.startsWith(name));
  return c.length === 1 ? c[0] : null;
}

function psRemovalArgs(args) {
  const targets = [];
  let recursive = false;
  let whatIf = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (/^\/[sS]$/.test(a)) {
      recursive = true;
      continue;
    }
    if (/^\/[qQ]$/.test(a)) continue;
    if (/^-[A-Za-z]/.test(a)) {
      const [nameRaw, inline] = a.slice(1).split(/:(.*)/s);
      const p = psParam(nameRaw.toLowerCase());
      if (p === 'recurse') recursive = true;
      else if (p === 'whatif') whatIf = true;
      else if (p === 'erroraction' || p === 'warningaction') k += inline === undefined ? 1 : 0;
      else if (p && PS_VALUE_PARAMS.includes(p)) {
        const v = inline !== undefined && inline !== '' ? inline : args[++k];
        if (['path', 'literalpath', 'lp', 'pspath'].includes(p)) targets.push(v);
      }
      continue;
    }
    targets.push(a);
  }
  return { recursive, whatIf, targets: targets.filter((t) => t !== undefined).flatMap((t) => String(t).split(',')).map((t) => t.trim()).filter(Boolean) };
}

function evalRemoval(cmd, ctx, state, out) {
  const b = baseName(cmd.argv[0]);
  const ps = cmd.dialect === 'powershell';
  if (PS_REMOVERS.has(b) && (ps || cmd.argv.some((a) => /^\/[sS]$/.test(a))) || (b === 'rm' && ps)) {
    const r = psRemovalArgs(cmd.argv.slice(1));
    if (!r.recursive || r.whatIf) return;
    if (!r.targets.length) out.push({ decision: 'ask', reason: `${cmd.argv[0]} -Recurse without a target path cannot be checked. Confirm what will be deleted.` });
    for (const t of r.targets) {
      const v = classifyRemoval(t, ctx, state.cwd);
      if (v) out.push(v);
    }
    return;
  }
  if (b === 'rm') {
    const o = parseOpts(cmd.argv.slice(1), {});
    const recursive = o.flags.has('r') || o.flags.has('R') || o.flags.has('recursive');
    if (!recursive) return;
    if (!o.pos.length && (cmd.fromXargs || cmd.fromFind)) {
      out.push({ decision: 'ask', reason: 'rm -r with targets coming from xargs cannot be checked. Confirm what will be deleted.' });
      return;
    }
    for (const t of o.pos) {
      const v = classifyRemoval(t, ctx, state.cwd);
      if (v) out.push(v);
    }
    return;
  }
  if (b === 'find' && cmd.argv.includes('-delete')) {
    const starts = [];
    for (const a of cmd.argv.slice(1)) {
      if (a.startsWith('-') || a === '(' || a === '!') break;
      starts.push(a);
    }
    for (const t of starts.length ? starts : ['.']) {
      if (classifyRemoval(t, ctx, state.cwd)) {
        out.push({ decision: 'ask', reason: `find ${t} ... -delete removes files recursively outside a build folder. Confirm the selection.` });
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Databases, docker, infrastructure, network, packages

function hostOfDbUrl(rest) {
  let auth = rest.split(/[/?#]/)[0];
  const at = auth.lastIndexOf('@');
  if (at >= 0) auth = auth.slice(at + 1);
  if (auth.startsWith('[')) return auth.slice(1, auth.indexOf(']') > 0 ? auth.indexOf(']') : undefined);
  return auth.split(',')[0].split(':')[0];
}

function evalData(cmd, ctx, state, out, all) {
  const argv = cmd.argv;
  const b = baseName(argv[0]);
  const deny = (reason) => out.push({ decision: 'deny', reason });
  const ask = (reason) => out.push({ decision: 'ask', reason });
  const local = new Set((ctx.config.guard?.localHosts ?? []).map((h) => h.toLowerCase()));

  const isCompose = b === 'docker' || b === 'podman' ? argv.includes('compose') : b === 'docker-compose' || b === 'podman-compose';
  if (isCompose) {
    const downIdx = argv.indexOf('down');
    if (downIdx >= 0) {
      const after = argv.slice(downIdx + 1);
      if (after.some((a) => a === '--volumes' || (a.startsWith('--volumes=') && a !== '--volumes=false') || /^-[a-zA-Z]*v[a-zA-Z]*$/.test(a))) {
        deny('docker compose down -v refused: it deletes the database volumes. Use docker compose down (without -v) to stop the services.');
      }
    }
  } else if (b === 'docker' || b === 'podman') {
    const [sub, sub2] = argv.slice(1).filter((a) => !a.startsWith('-'));
    if (sub === 'volume' && ['rm', 'remove', 'prune'].includes(sub2)) deny(`docker volume ${sub2} refused: volumes hold local databases. Ask the user to remove it.`);
    if (sub === 'system' && sub2 === 'prune') deny('docker system prune refused: it can delete volumes and images other projects need. Ask the user.');
    if (sub === 'rm' && argv.slice(2).some((a) => a === '--volumes' || /^-[a-zA-Z]*v[a-zA-Z]*$/.test(a))) deny('docker rm -v refused: it deletes the container volumes. Remove the container without -v.');
  }

  for (const a of argv) {
    const m = /migrate:(fresh|reset|down|refresh)/.exec(a);
    if (m) {
      deny(`${m[0]} refused: it destroys or rolls back database data. Write a new forward migration instead, or ask the user to run it.`);
      break;
    }
  }

  if (argv.some((a) => DB_CLIENTS.has(baseName(a))) || b === 'dropdb') {
    if (b === 'dropdb') deny('dropdb refused: it deletes a database. Ask the user.');
    const texts = [...argv, cmd.heredoc ?? '', cmd.herestring ?? ''];
    for (const other of all) if (other !== cmd && other.pipeline === cmd.pipeline) texts.push(other.raw, other.heredoc ?? '');
    const o = parseOpts(argv.slice(1), { short: 'fc', long: ['file', 'command'] });
    for (const f of [...(o.values.f ?? []), ...(o.values.file ?? [])]) {
      try {
        texts.push(fs.readFileSync(toAbsolute(f, state.cwd), 'utf8'));
      } catch {
        // unreadable: ignore
      }
    }
    const hit = texts.map((t) => DESTRUCTIVE_SQL_RE.exec(t)).find(Boolean);
    if (hit) deny(`SQL "${hit[0]}" refused: it destroys data. Write a migration, or ask the user to run it.`);
  }

  for (const s of [...argv, ...Object.values(cmd.envAssignments)]) {
    for (const m of String(s).matchAll(DB_URL_RE)) {
      const host = hostOfDbUrl(m[2]).toLowerCase();
      if (!host) continue;
      if (host.includes('$')) ask(`Database URL with host "${host}": the host is a variable and cannot be checked. Confirm it is a local database.`);
      else if (!local.has(host)) deny(`Connection to database host "${host}" refused: only local databases (${[...local].join(', ')}) are allowed. Production and shared databases are for a human.`);
    }
  }
  const assigned = { ...cmd.envAssignments };
  if (['export', 'declare', 'typeset', 'set', 'setx'].includes(b)) {
    for (const a of argv.slice(1)) {
      const eq = a.indexOf('=');
      if (eq > 0) assigned[a.slice(0, eq)] = a.slice(eq + 1);
    }
  }
  for (const name of ctx.config.guard?.databaseUrlEnv ?? []) {
    const v = assigned[name];
    if (v === undefined || v === '') continue;
    if (!new RegExp(DB_URL_RE.source, 'i').test(v)) ask(`${name} is set to "${v.slice(0, 40)}", which is not a literal connection URL, so its host cannot be checked. Confirm it points at a local database.`);
  }

  if (b === 'ssh') {
    const o = parseOpts(argv.slice(1), { short: 'bcDEeFIiJLlmOopQRSWwB' });
    const host = (o.pos[0] ?? '').replace(/^.*@/, '').toLowerCase();
    if (host && !local.has(host)) deny(`ssh to "${o.pos[0]}" refused: remote servers are managed by a human.`);
  }
  if (b === 'sftp') {
    const o = parseOpts(argv.slice(1), { short: 'BbcDFiJloPRS' });
    if (o.pos.length) deny(`sftp to "${o.pos[0]}" refused: remote servers are managed by a human.`);
  }
  if (b === 'scp' || b === 'rsync') {
    for (const a of argv.slice(1)) {
      if (a.startsWith('-')) continue;
      const m = /^(?:[a-z+]+:\/\/)?(?:[^@/\s]+@)?([^:/\s]+):/i.exec(a);
      const isDrive = /^[a-zA-Z]:[\\/]?/.test(a) && !/^[a-zA-Z]{2,}/.test(a);
      if ((m && !isDrive) || /^(rsync|scp):\/\//i.test(a)) {
        const host = (m?.[1] ?? '').toLowerCase();
        if (!local.has(host)) {
          deny(`${b} to remote target "${a}" refused: remote servers are managed by a human.`);
          break;
        }
      }
    }
  }
  if (INTERPRETERS.has(b) && cmd.pipeIndex > 0) {
    const feeders = all.filter((o) => o.pipeline === cmd.pipeline && o.pipeIndex < cmd.pipeIndex);
    if (feeders.some((o) => DOWNLOADERS.has(baseName(o.argv[0])))) deny(`Piping a download into ${b} refused: it runs unreviewed code. Download the file, read it, and ask the user.`);
  }
  if ((INTERPRETERS.has(b) || b === 'eval' || b === 'source' || b === '.') && /(\$\(|<\(|`|\()\s*(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/i.test(cmd.raw)) {
    deny(`Running downloaded code through ${b} refused: it runs unreviewed code. Download the file, read it, and ask the user.`);
  }
  if ((b === 'iex' || b === 'invoke-expression') && /\b(iwr|irm|invoke-webrequest|invoke-restmethod|curl|wget|downloadstring|downloadfile)\b/i.test(cmd.raw)) {
    deny(`${argv[0]} of downloaded content refused: it runs unreviewed code. Download the file, read it, and ask the user.`);
  }
}

function urlHost(u) {
  try {
    const s = /^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `http://${u}`;
    return new URL(s).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function evalNetwork(cmd, ctx, state, out) {
  const argv = cmd.argv;
  const b = baseName(argv[0]);
  const allowed = new Set(ALLOWED_POST_HOSTS);
  const ntfy = ctx.config.notify?.ntfy?.server;
  if (ntfy) {
    const h = urlHost(ntfy);
    if (h) allowed.add(h);
  }
  let writes = false;
  let urls = [];
  const files = [];
  if (b === 'curl') {
    const o = parseOpts(argv.slice(1), {
      short: 'dFTXHouAebcKxmwrEUyYzCDQtP',
      long: ['data', 'data-raw', 'data-binary', 'data-urlencode', 'data-ascii', 'form', 'form-string', 'upload-file', 'json', 'request', 'header', 'output', 'user', 'user-agent', 'referer', 'cookie', 'cookie-jar', 'config', 'proxy', 'max-time', 'write-out', 'range', 'cert', 'url'],
    });
    const method = String(o.values.X?.[0] ?? o.values.request?.[0] ?? '').toUpperCase();
    writes = ['d', 'F', 'T', 'data', 'data-raw', 'data-binary', 'data-urlencode', 'data-ascii', 'form', 'form-string', 'upload-file', 'json'].some((f) => o.flags.has(f)) || WRITE_METHODS.has(method);
    urls = [...o.pos, ...(o.values.url ?? [])];
    for (const k of ['d', 'data', 'data-binary', 'data-urlencode', 'data-ascii', 'json']) {
      for (const v of o.values[k] ?? []) {
        const m = /^(?:[^=@]*=)?@(.+)$/.exec(String(v));
        if (m) files.push(m[1]);
      }
    }
    for (const k of ['F', 'form']) {
      for (const v of o.values[k] ?? []) {
        const m = /^[^=]*=[@<]([^;]+)/.exec(String(v));
        if (m) files.push(m[1]);
      }
    }
    for (const k of ['T', 'upload-file']) files.push(...(o.values[k] ?? []));
  } else if (b === 'wget') {
    const o = parseOpts(argv.slice(1), { short: 'OoaPeUtTwYQi', long: ['post-data', 'post-file', 'body-data', 'body-file', 'method', 'header', 'output-document', 'user-agent'] });
    const method = String(o.values.method?.[0] ?? '').toUpperCase();
    writes = ['post-data', 'post-file', 'body-data', 'body-file'].some((f) => o.flags.has(f)) || WRITE_METHODS.has(method);
    urls = o.pos;
    files.push(...(o.values['post-file'] ?? []), ...(o.values['body-file'] ?? []));
  } else if (DOWNLOADERS.has(b)) {
    const lower = argv.map((a) => a.toLowerCase());
    const mi = lower.indexOf('-method');
    const method = mi >= 0 ? String(argv[mi + 1] ?? '').toUpperCase() : '';
    writes = lower.some((a) => ['-body', '-infile', '-form'].includes(a)) || WRITE_METHODS.has(method);
    const ui = lower.indexOf('-uri');
    urls = ui >= 0 ? [argv[ui + 1]] : argv.slice(1).filter((a) => /^https?:\/\//i.test(a));
    const fi = lower.indexOf('-infile');
    if (fi >= 0) files.push(argv[fi + 1]);
  } else {
    return;
  }
  for (const f of files) {
    const hit = secretHit(f, ctx, state.cwd);
    if (hit) {
      out.push({ decision: 'deny', reason: `${b} would upload secret file "${hit}". Refused regardless of the destination.` });
      return;
    }
  }
  if (!writes) return;
  const hosts = urls.map(urlHost).filter(Boolean);
  if (!hosts.length || hosts.some((h) => !allowed.has(h))) {
    out.push({
      decision: 'ask',
      reason: `${b} sends data to ${hosts.length ? hosts.join(', ') : 'an unknown host'}. Confirm this upload is intended (allowed without asking: ${[...allowed].join(', ')}).`,
    });
  }
}

// Options of npx, bunx and npm exec that take a value, and options that name the package to run explicitly.
const RUNNER_VALUE_OPTS = new Set(['--cwd', '--registry', '--cache', '--userconfig', '--loglevel', '--prefix', '-w', '--workspace']);
const RUNNER_PACKAGE_OPTS = new Set(['-p', '--package', '-c', '--call']);
const PLAIN_PACKAGE_RE = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i;

/** The package an npx, bunx or npm exec call would run, or null when it is named through an option. */
function runnerTarget(words) {
  for (let k = 0; k < words.length; k++) {
    const a = words[k];
    if (a === '--') return words[k + 1] ?? null;
    if (RUNNER_PACKAGE_OPTS.has(a.split('=')[0])) return null;
    if (a.startsWith('-')) {
      if (!a.includes('=') && RUNNER_VALUE_OPTS.has(a)) k++;
      continue;
    }
    return a;
  }
  return null;
}

/**
 * True when `spec` is a bare package or bin name (no version, path or URL) already installed in a
 * node_modules on the way up from cwd: npx, bunx and npm exec run it from there without downloading.
 */
export function isLocalPackage(spec, cwd) {
  if (!spec || !PLAIN_PACKAGE_RE.test(spec) || !cwd || cwd === '/unknown-directory') return false;
  let dir = path.resolve(cwd);
  for (;;) {
    const nm = path.join(dir, 'node_modules');
    if (fs.existsSync(path.join(nm, spec, 'package.json'))) return true;
    if (!spec.startsWith('@') && ['', '.cmd', '.exe', '.ps1'].some((ext) => fs.existsSync(path.join(nm, '.bin', spec + ext)))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

function evalPackages(cmd, state, out) {
  const argv = cmd.argv;
  const b = baseName(argv[0]);
  const ask = (reason) => out.push({ decision: 'ask', reason: `${reason} Dependency changes need the user's approval.` });
  const local = (words) => isLocalPackage(runnerTarget(words), state.cwd);
  if (b === 'npx' || b === 'bunx' || b === 'pnpx') {
    if (b === 'npx' && (argv.includes('--no-install') || argv.includes('--no'))) return;
    // pnpx is pnpm dlx: it always fetches, even when the package is installed.
    if (b !== 'pnpx' && local(argv.slice(1))) return;
    ask(`${b} ${argv.slice(1).join(' ')} may download and run a package (it is not installed in node_modules).`);
    return;
  }
  if (!PACKAGE_MANAGERS.has(b)) return;
  // Split the remaining words into positionals, skipping the values of value-taking options.
  const takesValue = (a) => PKG_VALUE_OPTS.has(a) || (a === '-w' && b === 'npm');
  const positionals = [];
  const words = argv.slice(1);
  for (let k = 0; k < words.length; k++) {
    const a = words[k];
    if (a === '--') break;
    if (a.startsWith('-')) {
      if (!a.includes('=') && takesValue(a)) k++;
      continue;
    }
    positionals.push(a);
  }
  let sub = positionals.shift();
  if (b === 'yarn' && (sub === 'workspace' || sub === 'workspaces')) {
    positionals.shift();
    sub = positionals.shift();
  }
  if (sub === undefined) return;
  const rest = positionals;
  const line = argv.slice(1).join(' ');
  if (sub === 'dlx') return ask(`${b} ${line} downloads and runs a package.`);
  const afterSub = () => argv.slice(argv.indexOf(sub, 1) + 1);
  if (sub === 'exec' && b === 'npm' && !argv.includes('--no-install') && !argv.includes('--no') && !local(afterSub())) return ask(`npm ${line} may download and run a package (it is not installed in node_modules).`);
  if (sub === 'x' && b === 'bun' && !local(afterSub())) return ask(`bun ${line} may download and run a package (it is not installed in node_modules).`);
  if (PKG_CHANGE.has(sub)) return ask(`${b} ${line} changes dependencies.`);
  if (['install', 'i', 'in', 'isntall'].includes(sub) && rest.length) return ask(`${b} ${line} adds packages.`);
  if (sub === 'audit' && rest[0] === 'fix') return ask(`${b} audit fix changes dependency versions.`);
}

function evalClaudeConfig(cmd, ctx, state, out) {
  const b = baseName(cmd.argv[0]);
  const globs = [...CLAUDE_CONFIG_GLOBS];
  if (ctx.pluginRoot) globs.push(`${normalizePath(ctx.pluginRoot)}/**`);
  const hit = (p) => p && anyGlob(globs, toAbsolute(p, state.cwd), { root: ctx.repoRoot });
  const ask = (p) => out.push({ decision: 'ask', reason: `This command writes Claude Code configuration or hooks ("${p}"). Confirm the change, or use the Edit tool so it can be reviewed.` });
  for (const r of cmd.redirects) {
    if (['>', '>>', '>|', '&>', '&>>', '<>'].includes(r.op) && hit(r.target)) return ask(r.target);
  }
  const args = pathArgs(cmd.argv);
  let candidates = [];
  if (['tee', 'cp', 'mv', 'rm', 'truncate', 'ln', 'install', 'chmod', 'touch', 'set-content', 'sc', 'out-file', 'add-content', 'ac', 'copy-item', 'move-item', 'remove-item', 'new-item', 'del'].includes(b)) candidates = args;
  else if ((b === 'sed' || b === 'perl') && cmd.argv.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) candidates = args;
  else if (b === 'dd') candidates = cmd.argv.filter((a) => a.startsWith('of=')).map((a) => a.slice(3));
  for (const p of candidates) if (hit(p)) return ask(p);
}

/**
 * A session tied to a night run never writes .agent-scope: any command naming it is denied, except
 * plain readers, a wildcard printed into a file, and text given to a script of the plugin.
 */
// Commands that print their arguments and open none of them.
const TEXT_PRINTERS = new Set(['printf', 'echo']);
const SCOPE_READERS = new Set(['cat', 'less', 'head', 'tail', 'more', 'bat', 'batcat', 'type', 'grep', 'egrep', 'fgrep', 'rg', 'get-content', 'gc', 'select-string', 'sls', 'ls', 'dir', 'wc', 'stat', 'test', '[']);
// Known limit: interpreter writes that build the name at run time (heredoc scripts, string concatenation)
// are not caught. This is a best-effort guard against a cooperative agent, not a sandbox.
function evalAgentScope(cmd, ctx, state, out) {
  const deny = () => out.push({ decision: 'deny', reason: SCOPE_DENY_REASON });
  const root = ctx.scopeProtected;
  // Only the session's own .agent-scope is protected; other worktrees' files may be written.
  const own = (a) => namesOwnAgentScope(a, state.cwd, root);
  for (const r of cmd.redirects ?? []) {
    if (r.op !== '<' && own(r.target)) return deny();
  }
  if (!cmd.argv.length) return;
  const b = baseName(cmd.argv[0]);
  // Bash's printf and echo open no file they name: `printf '*' > <file>` writes only <file>, which
  // the redirect check above reads, so a wildcard they print into a file is not taken as a name of
  // .agent-scope. The exemption is narrow on purpose. Every word is plain text and wildcards with
  // no dot, brace, bracket, `$` or backslash, so neither bash nor a later command that reads the
  // file back can turn it into a dotfile name. No `printf -v` (it fills a variable). No command in
  // the line may change how bash globs: every command in it is on a short list that sets no shell
  // option or variable, no word expands with a side effect (see plainPrint), and no assignment
  // names a glob setting; options set by startup files are beyond what the guard reads. The output
  // must end in a file, not a pipe or a command substitution. PowerShell's echo can run a script
  // block, so it keeps the check, as does any other command, quoted or not (PowerShell cmdlets, tar
  // and rsync expand a quoted wildcard themselves).
  if (TEXT_PRINTERS.has(cmd.argv[0]) && plainPrint(cmd, state)) return;
  // Option forms that carry a path: of=x, --output=x, PowerShell -LiteralPath:x
  const named = (a) => own(a.replace(/^(?:of=|-{1,2}[\w-]+[:=])/, ''));
  if (b === 'git' && cmd.argv.slice(1).some((a) => /^--output(?:=|$)/.test(a) && named(a))) return deny();
  if (SCOPE_READERS.has(b)) return;
  if (b === 'git' && cmd.argv.slice(1).some((a) => ['status', 'diff', 'log', 'show', 'check-ignore'].includes(a))) return;
  if (cmd.argv.slice(1).some(named)) return deny();
  // No script of the plugin takes the file's path from its arguments: a deferral reason given to
  // queue.mjs may quote this guard's message, which names it. Any other script or inline code that
  // names it is refused.
  if (INTERPRETERS.has(b) && !pluginScript(cmd, ctx, state) && cmd.argv.some((a) => /\.agent-scope/i.test(a))) deny();
}

/**
 * `node <plugin root>/scripts/<file>.mjs ...`: node with no options of its own, running a script of
 * this plugin by its path. Not through `$CLAUDE_PLUGIN_ROOT`: the session's shell can set that
 * variable to any folder, and the guard cannot read the value the shell will use.
 */
function pluginScript(cmd, ctx, state) {
  // In PowerShell an argument can run code the parser does not split out (`@(...)`, `$(...)`).
  if (cmd.dialect !== 'bash') return false;
  if (!ctx.pluginRoot || cmd.argv[0] !== 'node' || cmd.argv.length < 2) return false;
  if (Object.keys(cmd.envAssignments ?? {}).some((k) => /^NODE_/i.test(k))) return false;
  const script = cmd.argv[1];
  if (script.startsWith('-') || script.includes('$') || !/\.mjs$/.test(script)) return false;
  try {
    return isInside(toAbsolute(script, state.cwd), toAbsolute('scripts', ctx.pluginRoot), { strict: true });
  } catch {
    return false;
  }
}

// Plain text and wildcards: nothing that bash or a later reader can turn into a dotfile name.
const PLAIN_WORD = /^[\w*?% /:=+#-]*$/;
// The commands a line may hold next to the printer: programs run in a child process and builtins
// that set no shell option or variable from plain words (`test -v a[...]` can, so `test` is not
// here, and no `[` may appear in the line). Bash reaches `shopt`, `read`, `printf -v` and the like
// through spellings the parser leaves as they are (`$'\x73hopt'`, `sho?t`, `$x`), so a name
// outside this list, however written, turns the exemption off.
const PLAIN_LINE_COMMANDS = new Set(['cd', 'pwd', 'mkdir', 'printf', 'echo', 'true', 'ls', 'cat', 'git', 'node']);

/** Bash `printf` or `echo` printing plain words into a file, in a line that leaves globs alone. */
function plainPrint(cmd, state) {
  // `printf -v` and the `%n` conversion fill a variable instead of printing.
  const setsVariable = (c) => ['printf', 'echo'].includes(c.argv[0]) && c.argv.slice(1).some((a) => /^-v/.test(a) || /%[-+ #0-9.*]*n/.test(a));
  if (cmd.argv.slice(1).some((a) => !PLAIN_WORD.test(a)) || setsVariable(cmd)) return false;
  const plainLine = (state.cmds ?? []).every((c) => {
    // An integer variable of the shell (RANDOM, OPTIND) reads its value as arithmetic.
    if (Object.keys(c.envAssignments ?? {}).some((k) => /glob|^(?:S?RANDOM|OPTIND|HISTCMD|BASHPID)$/i.test(k))) return false;
    if (!c.argv.length) return true;
    return PLAIN_LINE_COMMANDS.has(c.argv[0]) && !setsVariable(c);
  });
  // A word expansion can assign in the current shell (`${GLOBIGNORE:=x}`, `$[...]`, a subscript):
  // past plain `$NAME` and `${NAME}` the line holds no `$`, backtick, brace, bracket or paren
  // (`(( x, GLOBIGNORE=1 ))` is arithmetic), and no printf or echo takes a word from a variable
  // (`printf $o ...` may be `printf -v`). Arithmetic reads a quoted name too (`"GLOB""IGNORE"`),
  // so with quotes and backslashes taken out the line may not name GLOBIGNORE or dotglob at all.
  const rest = String(state.text ?? '').replace(/\$(?:\{\w+\}|\w+)/g, '');
  const companionVar = (state.cmds ?? []).some((c) => ['printf', 'echo'].includes(c.argv[0]) && c.argv.slice(1).some((a) => /[$`]/.test(a)));
  const namesGlobSetting = /globignore|dotglob/i.test(String(state.text ?? '').replace(/["'\\]/g, ''));
  return plainLine && !/[$`{}[\]()]/.test(rest) && !namesGlobSetting && !companionVar && printsToFile(cmd, state);
}

/**
 * A bash command whose standard output ends in a file: the last redirect of descriptor 1 is `>`,
 * `>>`, `>|`, `&>` or `&>>` to a path, not one under /dev or /proc and not a process
 * substitution. Any other redirect of descriptor 1 after it (`>&`, `<&`, `<>`) moves the output
 * elsewhere. A `{name}>file` redirect opens a new descriptor and leaves the output alone; the
 * parser reads `{name}` as an argument, so such a command does not count. The path is read against
 * the shell's folder with `.`, `..` and repeated slashes collapsed; a UNC or device path
 * (`//./pipe/x`) does not count. A link to /dev/stdout is beyond what the guard reads.
 */
function printsToFile(cmd, state) {
  if (cmd.dialect !== 'bash') return false;
  if (cmd.argv.some((a) => /^\{[A-Za-z_]\w*\}$/.test(a))) return false;
  let target = null;
  for (const r of cmd.redirects ?? []) {
    const stdout = r.fd === undefined ? !r.op.startsWith('<') : r.fd === 1;
    if (r.op === '&>' || r.op === '&>>') target = r.target;
    else if (!stdout) continue;
    else if (['>', '>>', '>|'].includes(r.op)) target = r.target;
    else target = null;
  }
  if (!target || /^[<>]\(/.test(target)) return false;
  const t = target.replace(/\\/g, '/');
  if (t.startsWith('//')) return false;
  const abs = t.startsWith('/') ? t : `${String(state.cwd).replace(/\\/g, '/')}/${t}`;
  // On Windows the guard reads `cd /dev` as a folder at the drive root; Git Bash maps it to /dev.
  return !/^(?:[A-Za-z]:)?\/+(?:dev|proc)(?:\/|$)/i.test(path.posix.normalize(abs));
}

/** Night session: `night-lock.mjs release` is refused whatever runs it (node with any flags, bun, the file itself); finish releases the marker. */
function evalNightNode(cmd, out) {
  const i = cmd.argv.findIndex((a) => baseName(a) === 'night-lock.mjs');
  if (i !== -1 && cmd.argv.slice(i + 1).includes('release')) {
    out.push({ decision: 'deny', reason: 'night-lock.mjs release refused in a night run: night-branch.mjs finish releases the marker at the end of the run.' });
  }
}

const NIGHT_WRITE_REDIRECTS = new Set(['>', '>>', '>|', '&>', '&>>', '<>', '>&']);
// Commands whose path arguments are written, removed (with what lies under them), moved, copied onto or renamed.
const NIGHT_WRITERS = new Set(['tee', 'tee-object', 'truncate', 'chmod', 'touch', 'set-content', 'sc', 'out-file', 'add-content', 'ac', 'clear-content', 'clc', 'new-item', 'ni']);
const NIGHT_REMOVERS = new Set(['rm', 'rmdir', 'rd', 'unlink', 'shred', 'del', 'erase', 'remove-item', 'ri']);
const NIGHT_MOVERS = new Set(['mv', 'move', 'move-item', 'mi']);
const NIGHT_COPIERS = new Set(['cp', 'copy', 'copy-item', 'cpi', 'install', 'ln']);
const NIGHT_RENAMERS = new Set(['rename-item', 'ren', 'rni']);
// GNU short options that take a value (cp, mv, install, ln: -t DIR, -S SUFFIX; install also -m, -o, -g) and long ones.
const GNU_VALUE_SHORT = new Set(['t', 'S']);
const GNU_INSTALL_SHORT = new Set(['t', 'S', 'm', 'o', 'g']);
const GNU_VALUE_LONG = new Set(['target-directory', 'suffix', 'mode', 'owner', 'group', 'strip-program', 'sparse', 'no-preserve']);
// Every long option of GNU cp, mv, ln, install and rm. GNU also takes a unique prefix of one, which
// depends on the command (cp --o is --one-file-system); at night such a prefix is refused instead.
const GNU_KNOWN_LONG = new Set([
  'archive', 'attributes-only', 'backup', 'copy-contents', 'debug', 'dereference', 'force', 'interactive', 'link',
  'no-dereference', 'no-preserve', 'preserve', 'parents', 'recursive', 'reflink', 'remove-destination', 'sparse',
  'strip-trailing-slashes', 'symbolic-link', 'suffix', 'target-directory', 'no-target-directory', 'update', 'verbose',
  'keep-directory-symlink', 'one-file-system', 'context', 'no-clobber', 'help', 'version', 'exchange', 'no-copy',
  'directory', 'logical', 'physical', 'relative', 'symbolic', 'compare', 'group', 'mode', 'owner', 'preserve-timestamps',
  'preserve-context', 'strip', 'strip-program', 'dir', 'preserve-root', 'no-preserve-root',
]);

/** True when a command writes files: a writer, remover, mover, copier or renamer, sed or perl -i, dd of=. */
function writesFiles(argv) {
  const b = baseName(argv[0] ?? '');
  if ([NIGHT_WRITERS, NIGHT_REMOVERS, NIGHT_MOVERS, NIGHT_COPIERS, NIGHT_RENAMERS].some((set) => set.has(b))) return true;
  if (b === 'sed' || b === 'perl') return argv.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'));
  if (b === 'dd') return argv.some((a) => a.startsWith('of='));
  return false;
}

/**
 * The arguments of a file command: positional paths, the target directory (GNU -t, also inside a
 * cluster such as -vt or -tDIR, and --target-directory), the PowerShell -Destination (read like a
 * last positional) and -NewName, and whether a copy makes links (cp -l, -s, --link). In PowerShell,
 * -Path, -LiteralPath and -FilePath give paths, values may be bound with a colon (-Path:x) and a
 * comma list is several paths. Other options and their values are dropped.
 */
// The parameters of the PowerShell file cmdlets and the common parameters, spelled out. PowerShell
// also takes a unique prefix (-Pat: is -Path:); at night a bound name not in this list is refused.
const PS_FILE_PARAMS = new Set([
  'path', 'literalpath', 'pspath', 'lp', 'filepath', 'destination', 'newname', 'value', 'force', 'recurse', 'encoding',
  'nonewline', 'append', 'passthru', 'confirm', 'whatif', 'filter', 'include', 'exclude', 'credential', 'stream',
  'container', 'itemtype', 'type', 'name', 'noclobber', 'inputobject', 'width', 'asbytestream', 'usetransaction',
  'fromsession', 'tosession', 'variable', 'target', 'verbose', 'debug', 'erroraction', 'warningaction',
  'informationaction', 'errorvariable', 'warningvariable', 'informationvariable', 'outvariable', 'outbuffer',
  'pipelinevariable', 'progressaction', 'cf', 'wi', 'ea', 'wa', 'ev', 'ov', 'ob', 'iv', 'infa', 'pv', 'vb', 'db',
]);

/**
 * True when New-Item may make a link: the FileSystem provider takes a prefix of the item type (h is
 * HardLink, j is Junction, s is SymbolicLink) or a wildcard, and a variable may hold any of them.
 */
function newItemLinks(argv) {
  for (let i = 1; i < argv.length; i++) {
    const m = /^-(itemtype|type)(?::(.*))?$/is.exec(argv[i]);
    if (!m) continue;
    const v = String(m[2] ? m[2] : argv[i + 1] ?? '').toLowerCase();
    if (/[$*?[]/.test(v) || ['symboliclink', 'junction', 'hardlink'].some((t) => v !== '' && t.startsWith(v))) return true;
  }
  return false;
}

/** A PowerShell path without its provider: FileSystem::queue/night.md is queue/night.md. */
const unprovider = (p) => String(p).replace(/^(?:microsoft\.powershell\.core\\)?filesystem::/i, '');

function nightArgs(argv, powershell) {
  const pos = [];
  let target = null;
  let dest = null;
  let newName = null;
  let links = false;
  let noTarget = false;
  let parents = false;
  let unknownLong = false;
  let backup = false;
  let itemName = null;
  const linkTo = [];
  const newItem = ['new-item', 'ni'].includes(baseName(argv[0] ?? ''));
  const shortValues = baseName(argv[0] ?? '') === 'install' ? GNU_INSTALL_SHORT : GNU_VALUE_SHORT;
  let afterDashes = false;
  // In PowerShell a comma list is several paths.
  const list = (v) => (powershell ? String(v).split(',').filter(Boolean).map(unprovider) : [v]);
  const role = (name) => {
    const n = name.toLowerCase();
    if (['path', 'literalpath', 'lp', 'pspath', 'filepath'].includes(n)) return 'path';
    if (n === 't' || n === 'target-directory') return 'target';
    // -De is ambiguous with -Debug, so PowerShell takes -Des as the shortest -Destination.
    if (n.length >= 3 && 'destination'.startsWith(n)) return 'dest';
    if (n === 'newname') return 'name';
    if (newItem && n === 'name') return 'item';
    // New-Item -ItemType SymbolicLink, Junction or HardLink -Value (or -Target) <what it links to>.
    if (newItem && (n === 'value' || n === 'target')) return 'link';
    return null;
  };
  const one = (v) => (powershell ? unprovider(v) : v);
  const put = (r, v) => {
    if (r === 'path') pos.push(...list(v));
    else if (r === 'target') target = one(v);
    else if (r === 'dest') dest = one(v);
    else if (r === 'name') newName = one(v);
    else if (r === 'item') itemName = list(v)[0];
    else if (r === 'link') linkTo.push(...list(v));
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!afterDashes && a === '--') {
      afterDashes = true;
      continue;
    }
    // PowerShell splatting (Copy-Item @p) hides every parameter.
    if (powershell && /^@[\w:]+$/.test(a)) unknownLong = true;
    if (afterDashes || !a.startsWith('-') || a === '-') {
      pos.push(...list(a));
      continue;
    }
    if (!powershell && a.startsWith('--')) {
      const [name, value] = a.slice(2).split(/=(.*)/s);
      if (!GNU_KNOWN_LONG.has(name)) unknownLong = true;
      if (name === 'link' || name === 'symbolic-link' || name === 'symbolic') links = true;
      if (name === 'no-target-directory') noTarget = true;
      if (name === 'parents') parents = true;
      if (name === 'backup' || name === 'suffix') backup = true;
      if (value !== undefined) put(role(name), value);
      else if (GNU_VALUE_LONG.has(name) && i + 1 < argv.length) put(role(name), argv[++i]);
      continue;
    }
    if (!powershell) {
      // A GNU cluster: -vt DIR, -tDIR, -rl. The first letter that takes a value takes the rest or the next word.
      for (let j = 1; j < a.length; j++) {
        if (a[j] === 'l' || a[j] === 's') links = true;
        if (a[j] === 'T') noTarget = true;
        if (a[j] === 'b' || a[j] === 'S') backup = true;
        if (!shortValues.has(a[j])) continue;
        const v = j + 1 < a.length ? a.slice(j + 1) : argv[++i];
        if (a[j] === 't' && v !== undefined) target = v;
        break;
      }
      continue;
    }
    const bound = /^-([\w-]+):(.*)$/s.exec(a);
    if (bound) {
      if (!role(bound[1]) && !PS_FILE_PARAMS.has(bound[1].toLowerCase())) unknownLong = true;
      put(role(bound[1]), bound[2]);
      continue;
    }
    // PowerShell takes a unique prefix of a parameter name, which depends on the cmdlet (-NewN, -Na).
    // A name the guard does not know, spelled out, is read as unknown.
    const r = role(a.slice(1));
    if (!r && /^-[a-z]/i.test(a) && !PS_FILE_PARAMS.has(a.slice(1).toLowerCase())) unknownLong = true;
    if (r && i + 1 < argv.length) put(r, argv[++i]);
  }
  const linkItem = newItem && newItemLinks(argv);
  return { pos, target, dest, newName, links, noTarget, parents, unknownLong, backup, itemName, linkTo: linkItem ? linkTo : [], linkItem };
}

const trimSlash = (p) => normalizePath(p).replace(/(.)\/+$/, '$1');
const lastPart = (p) => path.posix.basename(trimSlash(p));

function isDirectoryArg(p, cwd) {
  if (/[$*?[]/.test(p)) return false;
  try {
    return fs.statSync(toAbsolute(p, cwd)).isDirectory();
  } catch {
    return false;
  }
}

/** Paths a command writes, each { path, tree }; tree also covers what lies under the path. */
function nightTargets(cmd, cwd) {
  const out = (cmd.redirects ?? [])
    .filter((r) => NIGHT_WRITE_REDIRECTS.has(r.op) && !(r.op === '>&' && /^(\d+|-)$/.test(r.target)))
    .map((r) => ({ path: cmd.dialect === 'powershell' ? unprovider(r.target) : r.target, tree: false }));
  // A wrapper's own output file (time -o FILE).
  for (const o of cmd.wrapperOutputs ?? []) out.push({ path: o, tree: false });
  if (!cmd.argv.length) return out;
  const b = baseName(cmd.argv[0]);
  const file = (p) => out.push({ path: p, tree: false });
  const tree = (p) => out.push({ path: p, tree: true });
  const powershell = cmd.dialect === 'powershell';
  const { pos, target, dest, newName, links, noTarget, parents, unknownLong, backup, itemName, linkTo, linkItem } = nightArgs(cmd.argv, powershell);
  // A link whose target comes from the pipeline ('queue' | New-Item -ItemType Junction) is not read.
  if (linkItem && !linkTo.length) out.unreadLink = true;
  // A backup (-b, --backup, -S, --suffix) writes a file named from the destination and a suffix.
  if (backup && !powershell && (NIGHT_MOVERS.has(b) || NIGHT_COPIERS.has(b))) out.backup = true;
  // A long option the guard does not know may take a value or change the mode (rm --rec, cp --o), and
  // a PowerShell parameter bound with a colon under a name it does not know hides its value (-Pat:x).
  const checked = [NIGHT_REMOVERS, NIGHT_MOVERS, NIGHT_COPIERS, NIGHT_RENAMERS, ...(powershell ? [NIGHT_WRITERS] : [])];
  if (unknownLong && checked.some((set) => set.has(b))) out.unknownOption = true;
  if (NIGHT_WRITERS.has(b)) {
    pos.forEach(file);
    // New-Item -Path dir -Name file creates dir/file.
    if (itemName) (pos.length ? pos : ['.']).forEach((d) => file(path.posix.join(normalizePath(d), itemName)));
    // What a link points to is written through the link, folder and contents, as for ln.
    linkTo.forEach(tree);
  }
  else if (NIGHT_REMOVERS.has(b)) {
    // GNU rm without -r removes no directory; the others (rmdir, rd /s, Remove-Item) may.
    const recursive = powershell || b !== 'rm' || cmd.argv.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive');
    pos.forEach(recursive && b !== 'unlink' && b !== 'shred' ? tree : file);
  } else if (NIGHT_RENAMERS.has(b)) {
    const [src, second] = pos;
    const name = newName ?? second;
    if (src) tree(src);
    if (src && name) tree(`${path.posix.dirname(trimSlash(src))}/${name}`);
  } else if (NIGHT_MOVERS.has(b) || NIGHT_COPIERS.has(b)) {
    // cp a b c dir/, cp -t dir a, Copy-Item a -Destination dir: each source lands as dir/<its name>.
    const named = target ?? dest;
    const sources = named !== null || pos.length < 2 ? pos : pos.slice(0, -1);
    const to = named ?? (pos.length >= 2 ? pos[pos.length - 1] : '.');
    // cp -T copies onto the destination itself, whatever it is.
    const into = !noTarget && (target !== null || sources.length > 1 || (named === null && pos.length < 2) || /[\\/]$/.test(to) || isDirectoryArg(to, cwd));
    // cp --parents keeps the source path under the directory: cp --parents queue/x ../ writes ../queue/x.
    const under = (s) => (parents ? trimSlash(s).replace(/^(\.\/)+/, '').replace(/^[\\/]+/, '') : lastPart(s));
    if (into) for (const s of sources) tree(`${trimSlash(to)}/${under(s)}`);
    else tree(to);
    // find -exec cp {} dir/: the name is not known, so the whole directory counts.
    if (into && sources.some((s) => s.includes('{}'))) tree(to);
    // The destination itself is checked too, whatever the parse says it is.
    if (to !== '.') file(to);
    // A move removes its sources, and a link (ln, cp -l, cp -s) makes them writable under a new name;
    // a plain copy only reads them.
    if (NIGHT_MOVERS.has(b) || b === 'ln' || (links && !powershell)) sources.forEach(tree);
  } else if ((b === 'sed' || b === 'perl') && cmd.argv.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) pathArgs(cmd.argv).forEach(file);
  else if (b === 'dd') cmd.argv.filter((a) => a.startsWith('of=')).forEach((a) => file(a.slice(3)));
  else if (b === 'find') {
    // -fprint, -fprint0, -fprintf and -fls write the file named after them.
    cmd.argv.forEach((a, i) => {
      if (['-fprint', '-fprint0', '-fprintf', '-fls'].includes(a) && cmd.argv[i + 1]) file(cmd.argv[i + 1]);
    });
    if (!nightFindWrites(cmd.argv)) return out;
    // find -delete, or -exec of a command that writes: everything under the start paths.
    const starts = [];
    for (const a of cmd.argv.slice(1)) {
      if (a.startsWith('-') || a === '(' || a === '!') break;
      starts.push(a);
    }
    (starts.length ? starts : ['.']).forEach(tree);
  }
  return out;
}

/**
 * True when a find command line deletes, or runs a command that writes, under its start paths. A copy
 * run by find -exec only reads them; its destination is checked on the copy itself.
 */
function nightFindWrites(argv) {
  if (argv.includes('-delete')) return true;
  return argv.some((a, i) => {
    if (!['-exec', '-execdir', '-ok', '-okdir'].includes(a)) return false;
    const inner = argv.slice(i + 1);
    const b = baseName(inner[0] ?? '');
    // -execdir and -okdir run in each found file's directory, so a copy's destination is read there.
    return writesFiles(inner) && (a === '-execdir' || a === '-okdir' || !(NIGHT_COPIERS.has(b) && b !== 'ln'));
  });
}

/**
 * The paths git restore or a path checkout writes in the work tree, and whether they come from
 * another commit: every pathspec of restore (unless it is --staged only), from a commit with
 * --source; for checkout the words after --, or before it the words that name an existing path or a
 * glob (a branch switch gives none), from a commit when another word before them names one.
 */
function gitWorktreePaths(sub, args, gitCwd) {
  const dd = args.indexOf('--');
  const before = dd === -1 ? args : args.slice(0, dd);
  const after = dd === -1 ? [] : args.slice(dd + 1);
  const valueOpts = sub === 'restore' ? ['-s', '--source'] : ['-b', '-B', '--orphan'];
  const pos = [];
  let staged = false;
  let worktree = false;
  let source = false;
  for (let i = 0; i < before.length; i++) {
    const a = before[i];
    if (valueOpts.includes(a)) {
      if (sub === 'restore') source = true;
      i++;
      continue;
    }
    if (sub === 'restore' && (a.startsWith('--source=') || /^-s./.test(a))) source = true;
    if (a === '--staged' || (/^-[a-zA-Z]+$/.test(a) && a.includes('S'))) staged = true;
    if (a === '--worktree' || (/^-[a-zA-Z]+$/.test(a) && a.includes('W'))) worktree = true;
    if (!a.startsWith('-')) pos.push(a);
  }
  if (sub === 'restore') return { paths: staged && !worktree ? [] : [...pos, ...after], fromCommit: source };
  const isPath = (p) => /[*?[]/.test(p) || fs.existsSync(toAbsolute(p, gitCwd));
  const paths = [...pos.filter(isPath), ...after];
  return { paths, fromCommit: pos.some((p) => !isPath(p)) };
}

/**
 * True when a cd (target t, '-' for cd -, pushd with no directory or with -N) goes where the guard
 * cannot follow: cd -, pushd +N or -N or with no directory, ~- or ~+ or ~user, a variable, a command
 * substitution, a glob, or CDPATH set on the cd.
 */
function nightCdLost(cmd, t) {
  return t === '-' || /^\+\d+$/.test(t) || /[$`*?[]/.test(t) || /^~[^/\\]/.test(t) || cmd.envAssignments?.CDPATH !== undefined;
}

/**
 * The directory a cd names at night: its first word that is not an option, or in PowerShell the value
 * of -Path or -LiteralPath (also bound with a colon). '-' when the guard cannot follow it: cd -, pushd
 * with no directory or with -N, or an option it does not read (Set-Location -StackName). '~' for a cd home.
 */
function nightCdTarget(cmd, b) {
  const args = cmd.argv.slice(1);
  if (cmd.dialect === 'powershell') {
    let target;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const named = /^-(path|literalpath|lp|pspath)(?::(.*))?$/is.exec(a);
      if (!a.startsWith('-')) target ??= a;
      else if (named) target ??= named[2] ? named[2] : args[++i];
      else if (!/^-passthru(:.*)?$/i.test(a)) return '-';
    }
    return target ?? '~';
  }
  const plain = args.find((a) => !a.startsWith('-'));
  if (plain !== undefined) return plain;
  return b === 'pushd' || args.some((a) => !['-P', '-L', '-e', '-@', '--'].includes(a)) ? '-' : '~';
}

/** Git commands whose night rules depend on the branch of the checkout they run in. */
const NIGHT_BRANCH_GIT = new Set(['merge', 'pull', 'push', 'commit', 'rebase', 'cherry-pick', 'revert', 'am', 'reset', 'switch', 'checkout', 'restore', 'stash']);

/**
 * True when git switch or checkout moves the checkout to another commit: a switch to an existing
 * branch, a commit or -, an --orphan, or a new branch from a start point. A new branch at HEAD
 * (switch -c x, checkout -b x) and a path checkout (handled as paths) are not switches.
 */
function switchesBranch(sub, args, gitCwd) {
  if (sub !== 'switch' && sub !== 'checkout') return false;
  const dd = args.indexOf('--');
  // checkout <commit> -- <paths> is a path checkout, read as paths; checkout <branch> -- is a switch.
  if (sub === 'checkout' && dd !== -1 && dd < args.length - 1) return false;
  const opts = dd === -1 ? args : args.slice(0, dd);
  if (opts.includes('--orphan')) return true;
  const create = sub === 'switch' ? ['-c', '-C', '--create', '--force-create'] : ['-b', '-B'];
  const pos = [];
  for (let i = 0; i < opts.length; i++) {
    const a = opts[i];
    if (create.includes(a)) i++;
    else if (a === '-' || !a.startsWith('-')) pos.push(a);
  }
  if (sub === 'switch' || dd !== -1) return pos.length > 0;
  return pos.some((p) => p === '-' || !(/[*?[]/.test(p) || fs.existsSync(toAbsolute(p, gitCwd))));
}

/** True when a git command rewrites the whole checkout: reset --hard, --merge or --keep, a forced switch, or a stash that changes the work tree. */
function rewritesCheckout(sub, args) {
  if (sub === 'reset') return args.some((a) => ['--hard', '--merge', '--keep'].includes(a));
  if (sub === 'checkout' || sub === 'switch') return args.some((a) => a === '--force' || a === '--discard-changes' || /^-[a-zA-Z]*f/.test(a));
  if (sub === 'stash') return !['list', 'show', 'create', 'store', 'drop', 'clear'].includes(args[0]);
  return false;
}

/** The files a git command writes through an option: --output (diff, log, show), archive -o, config --file, bundle create. */
/**
 * True when git config only reads: a get or list option or subcommand, or one key alone, and nothing
 * that writes (a value, --add, --unset, --replace-all, a section rename or removal, --edit).
 */
function configReadsOnly(args) {
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (['-f', '--file', '--blob', '--type', '--default', '--comment', '--value'].includes(a)) i++;
    else if (!a.startsWith('-')) words.push(a);
  }
  if (args.some((a) => /^(--add|--replace-all|--unset|--unset-all|--rename-section|--remove-section|-e|--edit)$/.test(a))) return false;
  if (['set', 'unset', 'rename-section', 'remove-section', 'edit'].includes(words[0])) return false;
  if (['get', 'list'].includes(words[0])) return true;
  if (args.some((a) => /^(--get|--get-all|--get-regexp|--get-urlmatch|--get-color|--get-colorbool|-l|--list)$/.test(a))) return true;
  return words.length === 1;
}

function gitOutputFiles(sub, args) {
  const outputs = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--output=')) outputs.push(a.slice('--output='.length));
    else if (a === '--output' && i + 1 < args.length) outputs.push(args[++i]);
    else if (sub === 'archive' && a === '-o' && i + 1 < args.length) outputs.push(args[++i]);
    else if (sub === 'archive' && /^-o./.test(a)) outputs.push(a.slice(2));
    else if (sub === 'config' && (a === '-f' || a === '--file') && i + 1 < args.length) outputs.push(args[++i]);
    else if (sub === 'config' && a.startsWith('--file=')) outputs.push(a.slice('--file='.length));
  }
  if (sub === 'config' && configReadsOnly(args)) return [];
  if (sub === 'bundle' && args[0] === 'create') {
    const file = args.slice(1).find((a) => !a.startsWith('-'));
    if (file) outputs.push(file);
  }
  return outputs;
}

/**
 * Shell brace lists expanded (a{b,c}d), at most 64 words however many lists there are. When the
 * expansion is cut short, the word with every list read as * is added, so a cut word is still
 * checked as a glob.
 */
function expandBraces(s) {
  const LIST = /\{([^{}]*,[^{}]*)\}/;
  let words = [s];
  let cut = false;
  for (let round = 0; round < 8; round++) {
    const next = [];
    let changed = false;
    for (const w of words) {
      if (next.length > 64) {
        cut = true;
        break;
      }
      const m = LIST.exec(w);
      if (!m) next.push(w);
      else {
        changed = true;
        for (const alt of m[1].split(',')) next.push(`${w.slice(0, m.index)}${alt}${w.slice(m.index + m[0].length)}`);
      }
    }
    if (next.length > 64) cut = true;
    words = next.slice(0, 64);
    if (!changed) break;
  }
  if (cut || words.some((w) => LIST.test(w))) {
    // Adjacent lists become one * (a run of them still names one path part, not a globstar).
    let glob = s;
    while (/\{[^{}]*\}/.test(glob)) glob = glob.replace(/(\{[^{}]*\})+/g, '*');
    words.push(glob);
  }
  return words;
}

/**
 * Night session: shell writes to the queue, the night state, the marker or the git config are
 * refused (criterion 22). A path is read against the working directory and against any directory a
 * nested `cd` (bash -c 'cd queue && ...') entered. A file command fed by xargs has paths the guard
 * cannot read, so it is refused too.
 */
function evalNightFiles(cmd, ctx, state, out) {
  const b = cmd.argv.length ? baseName(cmd.argv[0]) : '';
  if (cmd.fromXargs && writesFiles(cmd.argv)) {
    out.push({ decision: 'deny', reason: `Night mode: ${cmd.label ?? b} run by xargs writes paths the guard cannot read, so it is refused at night. Name the files, and leave the queue, the night state and the marker alone.` });
    return;
  }
  const dirs = [state.cwd, ...(state.nightCwds ?? [])];
  const targets = nightTargets(cmd, state.cwd);
  if (targets.backup) {
    out.push({ decision: 'deny', reason: `Night mode: ${cmd.label ?? b} with a backup option (-b, --backup, -S, --suffix) is refused at night: the guard cannot tell which file the backup writes.` });
    return;
  }
  if (targets.unreadLink) {
    out.push({ decision: 'deny', reason: 'Night mode: New-Item of a link refused at night unless -Value or -Target names what it links to: the guard cannot check a target that comes from the pipeline.' });
    return;
  }
  if (targets.unknownOption) {
    out.push({ decision: 'deny', reason: `Night mode: ${cmd.label ?? b} with an abbreviated or unknown long option or parameter is refused at night: the guard cannot tell which paths it writes. Spell the option out in full.` });
    return;
  }
  // After cd -, popd, or a cd to a variable, a glob or a command substitution, a relative path lands
  // where the guard cannot tell.
  const unknownHere = state.cwdUnknown || (state.nightCwdUnknown && (cmd.depth > 0 || state.nightPushed));
  const relative = (p) => {
    const e = expandHome(String(p));
    return !(path.isAbsolute(e) || /^[A-Za-z]:[\\/]/.test(e));
  };
  if (unknownHere && targets.some((t) => t.path && relative(t.path))) {
    out.push({ decision: 'deny', reason: `Night mode: ${cmd.label ?? b} after a cd the guard cannot follow (cd -, popd, or to a variable or a glob) writes a relative path the guard cannot place, so it is refused at night. Use an absolute path.` });
    return;
  }
  for (const { path: p, tree } of targets) {
    if (!p) continue;
    for (const s of expandBraces(expandHome(String(p)))) {
      // A path built from a variable is the stated limit, like inline interpreter code.
      if (s.includes('$')) continue;
      for (const dir of dirs) {
        const kind = nightFileKind(toAbsolute(s, dir), ctx.night.files, { tree, glob: /[*?[]/.test(s) });
        if (kind) {
          out.push({ decision: 'deny', reason: `Night mode: "${p}" ${tree ? 'is or holds' : 'is'} ${kind}; ${NIGHT_FILES_WAY}. Defer the task and note it in the run report.` });
          return;
        }
      }
    }
  }
}

/**
 * True when a command sets an environment variable whose name matches `names` (a regex source) for
 * the shell or for later commands: a bare assignment, export, set or setx, declare or typeset,
 * PowerShell $env:NAME =, Set-Item or New-Item env:NAME, or [Environment]::SetEnvironmentVariable.
 */
function setsShellVariable(cmd, b, names) {
  const raw = cmd.raw ?? '';
  const env = Object.keys(cmd.envAssignments ?? {});
  if (!cmd.argv.length && env.some((k) => new RegExp(`^(${names})$`, 'i').test(k))) return true;
  if (new RegExp(`\\$\\{?env:(${names})\\}?\\s*=`, 'i').test(raw)) return true;
  if (['set-item', 'si', 'new-item', 'ni'].includes(b) && new RegExp(`env:[\\\\/]?(${names})\\b`, 'i').test(raw)) return true;
  if (new RegExp(`SetEnvironmentVariable\\s*\\(\\s*['"]?(${names})\\b`, 'i').test(raw)) return true;
  return ['export', 'set', 'setx', 'declare', 'typeset'].includes(b) && cmd.argv.slice(1).some((a) => new RegExp(`^(${names})(=|$)`, 'i').test(a));
}

/**
 * Night session: setting GIT_CONFIG_* (on any command, or for the shell) is refused, and so is setting
 * HOME, XDG_CONFIG_HOME or the Windows home variables for the shell: they choose the config git reads,
 * which can send a later push past the night rules. HOME on one other command (HOME=/tmp/x npm test)
 * stays allowed; on git it is refused in evalGit. Naming GIT_CONFIG without setting it (rg GIT_CONFIG)
 * stays allowed.
 */
function evalNightGitConfig(cmd, out) {
  const env = Object.keys(cmd.envAssignments ?? {});
  const b = cmd.argv.length ? baseName(cmd.argv[0]) : '';
  const setsGitConfig = env.some((k) => /^GIT_CONFIG/i.test(k)) || /\bGIT_CONFIG\w*\s*=/i.test(cmd.raw ?? '') || setsShellVariable(cmd, b, 'GIT_CONFIG\\w*');
  const setsHome = setsShellVariable(cmd, b, 'HOME|XDG_CONFIG_HOME|USERPROFILE|HOMEDRIVE|HOMEPATH');
  if (setsGitConfig || setsHome) {
    out.push({ decision: 'deny', reason: 'GIT_CONFIG_*, HOME, XDG_CONFIG_HOME or USERPROFILE set in a night run: they choose the git config, which can send a later push past the night rules.' });
  }
  if (setsShellVariable(cmd, b, 'CDPATH')) {
    out.push({ decision: 'deny', reason: 'Setting CDPATH refused in a night run: it sends a later cd where the guard cannot follow.' });
  }
}

function evalCustom(cmd, ctx, out) {
  for (const [list, decision] of [
    [ctx.config.guard?.denyCommands, 'deny'],
    [ctx.config.guard?.askCommands, 'ask'],
  ]) {
    for (const p of list ?? []) {
      let re;
      try {
        re = new RegExp(p);
      } catch {
        continue;
      }
      if (re.test(cmd.raw)) {
        out.push({ decision, reason: decision === 'deny' ? `Command matches the project's denyCommands rule /${p}/ and is refused.` : `Command matches the project's askCommands rule /${p}/. Confirm it.` });
      }
    }
  }
}

// ---------------------------------------------------------------------------

/**
 * Evaluates a full command line. Returns null (no objection) or {decision, reason}.
 * ctxOpts.dialect: 'bash' (default) or 'powershell'.
 */
export function evaluateBash(command, ctxOpts = {}) {
  const ctx = ctxOpts.config && ctxOpts.branchAt ? ctxOpts : makeContext(ctxOpts);
  const cmds = parseCommandLine(command, { dialect: ctxOpts.dialect });
  const out = [];
  const state = { cwd: ctx.cwd, branch: undefined, cmds, text: command };
  if (/\b(iex|invoke-expression)\b/i.test(command) && /\b(irm|iwr|invoke-restmethod|invoke-webrequest|downloadstring|downloadfile)\b/i.test(command)) {
    out.push({ decision: 'deny', reason: 'Invoke-Expression of downloaded content refused: it runs unreviewed code. Download the file, read it, and ask the user.' });
  }
  for (const cmd of cmds) {
    try {
      if (!cmd.argv.length) {
        evalData(cmd, ctx, state, out, cmds);
        if (ctx.scopeProtected) evalAgentScope(cmd, ctx, state, out);
        if (nightSession(ctx)) {
          evalNightFiles(cmd, ctx, state, out);
          evalNightGitConfig(cmd, out);
        }
        continue;
      }
      const b = baseName(cmd.argv[0]);
      const isCd = b === 'cd' || b === 'pushd' || b === 'set-location' || b === 'sl' || b === 'chdir';
      // A cd that moves only a subshell or a nested command, and the directory stack, are not followed here.
      if ((isCd && (cmd.depth > 0 || cmd.inParens)) || ['popd', 'pop-location', 'push-location'].includes(b)) state.cwdLost = true;
      if (nightSession(ctx) && (b === 'popd' || b === 'pop-location')) {
        // The directory stack is not followed: after popd the working directory is unknown.
        if (cmd.depth > 0 || b === 'pop-location') state.nightCwdUnknown = true;
        else {
          state.cwd = '/unknown-directory';
          state.cwdUnknown = true;
        }
      }
      if (nightSession(ctx) && ((isCd && cmd.depth > 0) || b === 'push-location')) {
        // A nested cd moves only its subshell, and Push-Location is not followed by the day rules. At
        // night later paths are read against every directory such a cd may have entered, from the
        // working directory or from one entered before (sibling subshells each start afresh).
        if (b === 'push-location') state.nightPushed = true;
        // A bare cd goes home; cd - and a cd to a variable go where the guard cannot follow.
        const t = nightCdTarget(cmd, b);
        if (nightCdLost(cmd, t)) state.nightCwdUnknown = true;
        else {
          const from = [state.cwd, ...(state.nightCwds ?? [])];
          const dirs = [...new Set([...(state.nightCwds ?? []), ...from.map((d) => toAbsolute(expandHome(t), d))])];
          // Past 16 directories the guard can no longer say where a path lands, so it refuses.
          if (dirs.length > 16) out.push({ decision: 'deny', reason: 'Night mode: the command changes directory too often for the guard to follow where its paths land, so it is refused at night. Split it into simpler commands.' });
          state.nightCwds = dirs.slice(0, 16);
        }
      }
      if (isCd && cmd.depth === 0) {
        // A redirect on cd itself writes against the directory it starts in.
        if (nightSession(ctx)) evalNightFiles(cmd, ctx, state, out);
        const target = cmd.argv.slice(1).find((a) => !a.startsWith('-'));
        if (nightSession(ctx)) {
          // At night a directory the guard cannot follow stays unknown until an absolute cd or a cd home.
          const t = nightCdTarget(cmd, b);
          const e = expandHome(t);
          const absolute = path.isAbsolute(e) || /^[A-Za-z]:[\\/]/.test(e);
          if (nightCdLost(cmd, t) || (state.cwdUnknown && !absolute)) {
            state.cwd = '/unknown-directory';
            state.cwdUnknown = true;
          } else {
            state.cwd = t === '~' ? ctx.homeDir : toAbsolute(e, state.cwd);
            state.cwdUnknown = false;
          }
          continue;
        }
        // In the day cd - is read as home, as in 0.5.
        if (target === undefined) state.cwd = ctx.homeDir;
        else if (target !== '-' && !target.includes('$')) state.cwd = toAbsolute(expandHome(target), state.cwd);
        else state.cwd = '/unknown-directory';
        continue;
      }
      if (b === 'git') evalGit(cmd, ctx, state, out);
      if (b === 'git-filter-repo') out.push({ decision: 'deny', reason: 'git filter-repo refused: rewriting history is for a human to do by hand.' });
      if (b === 'gh') evalGh(cmd, ctx, state, out);
      evalSecrets(cmd, ctx, state, out);
      evalRemoval(cmd, ctx, state, out);
      evalData(cmd, ctx, state, out, cmds);
      evalNetwork(cmd, ctx, state, out);
      evalPackages(cmd, state, out);
      evalClaudeConfig(cmd, ctx, state, out);
      if (ctx.scopeProtected) evalAgentScope(cmd, ctx, state, out);
      if (nightSession(ctx)) {
        evalNightNode(cmd, out);
        evalNightFiles(cmd, ctx, state, out);
        evalNightGitConfig(cmd, out);
        if (['new-psdrive', 'ndr', 'subst'].includes(b)) {
          out.push({ decision: 'deny', reason: `Night mode: ${cmd.argv[0]} maps a drive the guard cannot follow, so it is refused at night.` });
        }
        if (b === 'mklink' || b === 'link' || (b === 'fsutil' && cmd.argv.some((a) => /^hardlink$/i.test(a)))) {
          out.push({ decision: 'deny', reason: `Night mode: ${cmd.argv[0]} makes a link the guard cannot follow, so it is refused at night.` });
        }
        // env with an option (-C, -S, a cluster such as -vC, an abbreviation such as --ch=) can run a
        // command in a directory or a string the guard cannot follow; env NAME=value cmd stays allowed.
        if (cmd.chdir !== undefined || cmd.envSplit || cmd.envOptions) {
          out.push({ decision: 'deny', reason: 'Night mode: env with an option can run a command in a directory or a string the guard cannot follow, so it is refused at night. Run the command plainly, or use env NAME=value only.' });
        }
        if (cmd.timeOptions) {
          out.push({ decision: 'deny', reason: 'Night mode: time with an option cluster or an abbreviation is refused at night: the guard cannot tell which file it writes. Spell each option out.' });
        }
      }
      evalCustom(cmd, ctx, out);
    } catch (err) {
      if (err instanceof BudgetExhausted) {
        out.push({ decision: 'deny', reason: 'The safety checks ran out of time (90 s budget for git/gh lookups). Retry the command on its own.' });
      } else {
        throw err;
      }
    }
  }
  return combineVerdicts(out);
}

const RISKY_UNPARSED = /\bgit\b[\s\S]*\b(push|merge)\b|\bgh\s+pr\s+merge\b|\brm\b|remove-item|\brd\b|\bdel\b/i;

export function runHook(input, opts = {}) {
  if (!input || (input.tool_name !== 'Bash' && input.tool_name !== 'PowerShell')) return null;
  const command = String(input.tool_input?.command ?? '');
  if (!command.trim()) return null;
  const dialect = input.tool_name === 'PowerShell' ? 'powershell' : 'bash';
  const night = opts.night !== undefined ? opts.night : nightContextOf(input, opts);
  try {
    return evaluateBash(command, { cwd: input.cwd || process.cwd(), dialect, scopeProtected: protectedScopeRoot(input), ...opts, night });
  } catch (err) {
    if (night?.session) return { decision: 'deny', reason: `Night mode: the safety hook could not analyse this command (${err?.message ?? err}), so it is refused.` };
    if (RISKY_UNPARSED.test(command)) {
      return { decision: 'ask', reason: `The safety hook could not analyse this command (${err?.message ?? err}). It looks like a push, merge or delete, so confirm it by hand.` };
    }
    return null;
  }
}

/** { session, branch, target } of a live marker for this hook input, or null (no marker, or it cannot be read). */
function nightContextOf(input, opts) {
  try {
    const nightOpts = opts.now === undefined ? {} : { now: opts.now };
    const marker = readMarker(markerPath(input.cwd || process.cwd()), nightOpts);
    if (!marker) return null;
    return { session: isNightSession(input, nightOpts), branch: marker.branch ?? null, target: marker.target ?? null };
  } catch {
    return null;
  }
}

const NODE_VALUE_FLAGS = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '-e', '--eval', '-p', '--print']);

/** Index of the script argument of a `node` argv, skipping node's own flags, or -1. */
function nodeScriptIndex(argv) {
  let i = 1;
  while (i < argv.length && argv[i].startsWith('-')) {
    if (argv[i] === '--') return i + 1 < argv.length ? i + 1 : -1;
    i += NODE_VALUE_FLAGS.has(argv[i]) ? 2 : 1;
  }
  return i < argv.length ? i : -1;
}

/**
 * Night mode: a plain `node .../night-lock.mjs claim --run <id>` command registers its session in
 * the marker, so the guard treats it as a night session from then on. Returns true when registered.
 * Registration happens before the user answers, so it is narrow: the claim must be the first command
 * of the line (not after `&&`, `||`, `;` or inside a conditional), `--run` must be present and equal
 * to the marker's run id, and the run must have started.
 */
export function registerClaim(input, opts = {}) {
  try {
    if (!input || (input.tool_name !== 'Bash' && input.tool_name !== 'PowerShell')) return false;
    const sessionId = input.session_id;
    if (typeof sessionId !== 'string' || !sessionId) return false;
    const dialect = input.tool_name === 'PowerShell' ? 'powershell' : 'bash';
    const cmds = parseCommandLine(String(input.tool_input?.command ?? ''), { dialect });
    const claim = cmds[0];
    if (!claim || claim.depth !== 0 || claim.wrappers.length || claim.fromXargs || baseName(claim.argv[0]) !== 'node') return false;
    const si = nodeScriptIndex(claim.argv);
    if (si === -1 || baseName(claim.argv[si]) !== 'night-lock.mjs' || claim.argv[si + 1] !== 'claim') return false;
    const rest = claim.argv.slice(si + 2);
    if (rest.some((a) => a === '--help' || a === '-h')) return false;
    const i = rest.findIndex((a) => a === '--run' || a.startsWith('--run='));
    if (i === -1) return false;
    const id = rest[i].startsWith('--run=') ? rest[i].slice(6) : rest[i + 1];
    const file = markerPath(input.cwd || process.cwd());
    const marker = readMarker(file, opts);
    if (!marker || id !== marker.runId) return false;
    if ((opts.now ?? Date.now()) < Date.parse(marker.start)) return false;
    return registerSession(file, sessionId, opts);
  } catch (err) {
    if (err instanceof MarkerLockError) throw err; // fail closed: the caller denies the command
    return false;
  }
}

/**
 * The verdict of the hook for one input: registers a claim, then runs the rules. An internal error
 * denies for a night session (D12) and allows in the day, as in 0.5. deps: { register, run, now } for tests.
 */
export function hookVerdict(input, deps = {}) {
  const register = deps.register ?? registerClaim;
  const run = deps.run ?? runHook;
  try {
    try {
      register(input);
    } catch (err) {
      if (err instanceof MarkerLockError) return { decision: 'deny', reason: 'Night mode: the session could not be registered (marker lock busy); the claim is refused. Retry.' };
      throw err;
    }
    return run(input);
  } catch (err) {
    return nightErrorVerdict(input, err, { now: deps.now });
  }
}

if (isMain(import.meta.url)) {
  try {
    const input = readHookInput();
    const v = hookVerdict(input);
    if (v) emitPreToolUse(v.decision, v.reason, input);
  } catch {
    // Unreadable input or a failing write: there is no session to refuse for.
  }
  process.exit(0);
}
