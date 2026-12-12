#!/usr/bin/env node
// Night branch: the one branch a night run builds on, and its one final pull request into the target.
//
// Usage:
//   node night-branch.mjs start             create the night branch from the fresh <remote>/<target> and push
//                                           it, or continue on the branch the run recorded (JSON)
//   node night-branch.mjs task <id>         worktree and task branch from the current night head (JSON)
//   node night-branch.mjs merge <pr> [--proof <text>]
//                                           merge a task PR into the night branch when the four conditions
//                                           of criterion 19 hold (JSON)
//   node night-branch.mjs finish            end of run: merge a moved target, full gate, one final PR,
//                                           release the marker; a second call completes an unfinished one (JSON)
//   node night-branch.mjs body              the final PR body (Markdown), shared with report
//   node night-branch.mjs window            whether a new task may still start (D22) (JSON)
// Exit codes: 0 ok, 1 refused (the reason on stderr), 2 bad usage or error.
//
// The only merge this script runs is `gh pr merge <n> --squash --match-head-commit <sha>` of a task PR
// whose base is the live night branch. It never merges into the target or a protected branch, never
// rebases, never resolves a conflict and never force-pushes.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runGate as defaultRunGate } from './gate.mjs';
import { anyGlob, defaultExec, loadConfig, nightTarget, normalizePath } from './lib/config.mjs';
import { isMain } from './lib/hook.mjs';
import { commonGitDir, mainCheckout, markerPath, readMarker, withMarkerLock, writeMarker } from './lib/night.mjs';
import { release as defaultRelease } from './night-lock.mjs';
import {
  STATE_FILE,
  emptyState,
  hashQueue,
  marksFor,
  mergeEligibility,
  nightTier,
  parseQueue,
  withSpecTiers,
  withStateLock,
  writeStateFile,
} from './queue.mjs';
import { parseAddedLines, analyzeFiles } from './risk.mjs';

export class NightError extends Error {
  constructor(message, code = 1, detail = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

const refuse = (message, detail) => {
  throw new NightError(message, 1, detail);
};

/** Suffixes tried after the plain name when it is taken locally or on the remote (criterion 16). */
export const NAME_SUFFIXES = ['', '-2', '-3'];
/** D22: minutes added to the last full gate time, and the need when that time is unknown. */
export const WINDOW_MARGIN_MIN = 15;
export const WINDOW_UNKNOWN_MIN = 30;
/**
 * D21: a migration that drops or renames a table or column, or changes a column type: SQL (also
 * `ALTER TABLE t DROP c`, MySQL MODIFY, CHANGE and RENAME TABLE, SQL Server ALTER COLUMN) and the
 * common ORM calls.
 * Matched against all added lines of a file together, so a statement split over lines counts.
 */
// ALTER TABLE [IF EXISTS] [ONLY] <name>
const ALTER_TABLE = String.raw`\balter\s+table\s+(?:(?:if\s+exists|only)\s+)*\S+\s+`;
export const DESTRUCTIVE_SQL = [
  /\bdrop\s+(table|column)\b/i,
  new RegExp(`${ALTER_TABLE}drop\\s+(?!\\s|(constraint|index|default|not\\s+null)\\b)`, 'i'),
  new RegExp(`${ALTER_TABLE}(modify|change)\\b`, 'i'),
  /\brename\s+(to|column|table)\b/i,
  // PostgreSQL leaves COLUMN out: ALTER TABLE t RENAME a TO b, ALTER TABLE t ALTER a TYPE x.
  new RegExp(`${ALTER_TABLE}rename\\s+(?!(to|column|constraint)\\b)\\S+\\s+to\\b`, 'i'),
  new RegExp(`${ALTER_TABLE}alter\\s+(?!column\\b)\\S+\\s+(?!\\s|(set|drop)\\s+(default|not\\s+null)\\b)`, 'i'),
  /\balter\s+column\s+\S+\s+(?!\s|(set|drop)\s+(default|not\s+null)\b)/i,
  /\b(dropColumns?|dropTable|dropIfExists|renameColumn|renameTable|remove_columns?|rename_column|change_column|drop_table|rename_table|RemoveField|RenameField|AlterField|DeleteModel|RenameModel|DropColumn|RenameColumn|DropTable|AlterColumn)\b/,
];
const REVIEW_LINE = /<!--\s*superflow-review\s+verdict=(APPROVE|CHANGES)\s+head=([0-9a-f]{7,40})\s+codex=(yes|no|unavailable)\s*-->/g;

// ---------------------------------------------------------------------------
// Context

/** exec for an unattended run: git never prompts for credentials, and no call waits forever. */
function quietExec(file, args, opts = {}) {
  return defaultExec(file, args, { timeout: 10 * 60 * 1000, ...opts, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(opts.env ?? {}) } });
}

function resolveCtx(ctx = {}) {
  const cwd = ctx.cwd ?? process.cwd();
  // The config of the main checkout, never the one of a task worktree, whose branch the task can edit.
  const mainDir = mainCheckout(cwd);
  const config = ctx.config ?? loadConfig(mainDir ?? cwd);
  const main = mainDir ?? config.repoRoot;
  const queueFile = path.resolve(main, config.paths?.queue ?? 'queue/night.md');
  return {
    cwd,
    config,
    main,
    queueFile,
    stateFile: path.join(path.dirname(queueFile), STATE_FILE),
    markerFile: markerPath(cwd),
    remote: config.branches?.remote || 'origin',
    target: nightTarget(config),
    exec: ctx.exec ?? quietExec,
    now: ctx.now ?? Date.now(),
    runGate: ctx.runGate ?? defaultRunGate,
    release: ctx.release ?? ((c, runId) => defaultRelease({ cwd: c.main, runId })),
    log: ctx.log ?? ((line) => console.error(line)),
    tmpdir: ctx.tmpdir ?? os.tmpdir(),
  };
}

function git(c, args, cwd = c.main) {
  return String(c.exec('git', args, { cwd })).trim();
}

function gitOk(c, args, cwd = c.main) {
  try {
    git(c, args, cwd);
    return true;
  } catch {
    return false;
  }
}

function gh(c, args, cwd = c.main) {
  return String(c.exec('gh', args, { cwd, timeout: 60000 }));
}

/** Parses a sequence of JSON values (gh api --paginate prints one array per page). */
export function parseJsonSequence(text) {
  const out = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) out.push(JSON.parse(text.slice(start, i + 1)));
    }
  }
  return out;
}

function localDate(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fetchBranch(c, branch) {
  git(c, ['fetch', '--quiet', c.remote, `+refs/heads/${branch}:refs/remotes/${c.remote}/${branch}`]);
  return git(c, ['rev-parse', `refs/remotes/${c.remote}/${branch}`]);
}

// ---------------------------------------------------------------------------
// Run state (next to the queue, written under the state lock queue.mjs takes)

function readQueue(c) {
  let text;
  try {
    text = fs.readFileSync(c.queueFile, 'utf8');
  } catch (err) {
    throw new NightError(`cannot read the queue ${c.queueFile}: ${err.message}`, 2);
  }
  return { hash: hashQueue(text), tasks: withSpecTiers(parseQueue(text).tasks, c.config, [...new Set([c.main, c.config.repoRoot])]) };
}

function readStateFile(c) {
  try {
    return JSON.parse(fs.readFileSync(c.stateFile, 'utf8').replace(/^﻿/, ''));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new NightError(`cannot read ${c.stateFile}: ${err.message}`, 2);
  }
}

/** The queue and its run state; refuses a state that belongs to another queue (never resets it). */
function readRun(c, { required = true } = {}) {
  const { hash, tasks } = readQueue(c);
  const state = readStateFile(c);
  if (state === null) {
    if (required) refuse(`no run state at ${c.stateFile}; start the run with queue.mjs first`);
    return { tasks, state: null };
  }
  if (state.queueHash && state.queueHash !== hash) refuse(`the queue changed after the run started; ${c.stateFile} belongs to another queue`);
  state.tasks ??= {};
  return { tasks, state };
}

/**
 * Read-modify-write of the run state under the state lock; fn mutates the state it is given. A missing
 * state starts empty for this queue; a state of another queue is refused, never reset.
 */
function updateState(c, fn) {
  return withStateLock(c.stateFile, () => {
    let state = readStateFile(c);
    if (state === null) {
      const { hash, tasks } = readQueue(c);
      state = emptyState(tasks, hash);
    } else if (state.queueHash && state.queueHash !== readQueue(c).hash) {
      refuse(`the queue changed after the run started; ${c.stateFile} belongs to another queue`);
    }
    state.tasks ??= {};
    const out = fn(state);
    writeStateFile(c.stateFile, state);
    return out;
  });
}

function liveMarker(c) {
  const m = readMarker(c.markerFile, { now: c.now });
  if (!m) refuse('no armed night run (no valid marker)');
  return m;
}

/** True for a name a night branch may never have: the target, the integration branch, a protected branch. */
function forbiddenNight(c, name) {
  const b = c.config.branches ?? {};
  return [c.target, b.integration, ...(Array.isArray(b.protected) ? b.protected : [])].filter(Boolean).includes(name);
}

function liveNight(c) {
  const m = liveMarker(c);
  if (!m.branch) refuse('the night run has no branch yet; run night-branch.mjs start first');
  if (forbiddenNight(c, m.branch)) refuse(`the marker names ${m.branch} as the night branch, which is the target, the integration or a protected branch`);
  return m;
}

// ---------------------------------------------------------------------------
// start

/** Night branch name candidates for a run that started at startMs (local date). */
export function branchCandidates(pattern, startMs) {
  const name = String(pattern || 'night/{date}').replaceAll('{date}', localDate(startMs));
  return NAME_SUFFIXES.map((s) => `${name}${s}`);
}

function branchTaken(c, name) {
  if (gitOk(c, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`])) return true;
  return git(c, ['ls-remote', '--heads', c.remote, `refs/heads/${name}`]) !== '';
}

export function start(ctx) {
  const c = resolveCtx(ctx);
  if (!c.target) refuse('neither night.target nor branches.integration is set');
  const marker = liveMarker(c);
  if (marker.branch) {
    if (forbiddenNight(c, marker.branch)) refuse(`the marker names ${marker.branch} as the night branch, which is the target, the integration or a protected branch`);
    let head;
    try {
      head = fetchBranch(c, marker.branch);
    } catch {
      refuse(`the recorded night branch ${marker.branch} is not on ${c.remote}`);
    }
    updateState(c, (s) => Object.assign(s, { nightBranch: marker.branch, target: marker.target }));
    return { branch: marker.branch, target: marker.target, head, resumed: true };
  }
  const prev = readStateFile(c);
  if (prev?.queueHash && prev.queueHash !== readQueue(c).hash) refuse(`the queue changed after the run started; ${c.stateFile} belongs to another queue`);
  // D22: an unfinished night is completed on its own branch before a new one starts.
  if (prev?.nightBranch && !prev.finish?.done) refuse(`${prev.nightBranch} from an earlier run is not finished; run night-branch.mjs finish to open its final pull request first`);
  // Criterion 20: a dependency counts once it is merged into the night branch. Tasks an earlier night
  // of this queue merged are on the new night branch (cut from the target) only once its final PR is merged.
  if (prev?.nightBranch && Object.values(prev.tasks ?? {}).some((t) => t.status === 'merged')) {
    const n = prev.finalPr?.number;
    const st = n ? JSON.parse(gh(c, ['pr', 'view', String(n), '--json', 'state'])).state : null;
    if (st !== 'MERGED') {
      refuse(`tasks merged on ${prev.nightBranch} are not in ${c.target} yet (its final pull request ${n ? `#${n} is ${String(st).toLowerCase()}` : 'is not recorded'}); merge it first, or plan the queue again`);
    }
  }
  const base = fetchBranch(c, c.target);
  const candidates = branchCandidates(c.config.night?.branch, Date.parse(marker.start));
  for (const name of candidates) {
    if (name.startsWith('-') || !gitOk(c, ['check-ref-format', `refs/heads/${name}`])) refuse(`night.branch gives "${name}", which is not a valid branch name`);
    if (forbiddenNight(c, name)) refuse(`night.branch gives "${name}", which is the target, the integration or a protected branch`);
  }
  const name = candidates.find((n) => !branchTaken(c, n));
  if (!name) refuse(`${candidates.join(', ')} are all taken locally or on ${c.remote}; delete old night branches or change night.branch`);
  git(c, ['branch', '--no-track', name, base]);
  try {
    // The lease with an empty value: the push fails if the name appeared on the remote meanwhile.
    git(c, ['push', '--quiet', `--force-with-lease=refs/heads/${name}:`, c.remote, `refs/heads/${name}:refs/heads/${name}`]);
  } catch (err) {
    gitOk(c, ['branch', '-D', name]);
    refuse(`could not push ${name} to ${c.remote}: ${String(err.stderr || err.message).trim()}`);
  }
  withMarkerLock(c.markerFile, () => {
    const m = readMarker(c.markerFile, { now: c.now }) ?? refuse('the night marker went away while the branch was created');
    if (m.runId !== marker.runId) refuse(`the night marker belongs to another run now; ${name} was pushed but not recorded`);
    if (m.branch && m.branch !== name) refuse(`another start recorded ${m.branch} meanwhile; ${name} was pushed but not recorded`);
    writeMarker(c.markerFile, { ...m, branch: name, target: c.target });
  });
  updateState(c, (s) => {
    Object.assign(s, { nightBranch: name, target: c.target });
    delete s.finish;
    delete s.finalPr;
  });
  return { branch: name, target: c.target, head: base, resumed: false };
}

// ---------------------------------------------------------------------------
// task

/** Task branch name from branches.work: {stage} = stage.branchPrefix (or "night"), {slug} = the task id. */
export function taskBranchName(config, id) {
  const pattern = config.branches?.work || '{stage}/{slug}';
  return pattern.replaceAll('{stage}', config.stage?.branchPrefix || 'night').replaceAll('{slug}', id);
}

function worktreeRoot(c) {
  return path.resolve(c.main, c.config.worktree?.root || '.claude/worktrees');
}

function worktreeAt(c, dir) {
  const list = git(c, ['worktree', 'list', '--porcelain']);
  const want = normalizePath(path.resolve(dir)).toLowerCase();
  return list.split(/\r?\n/).some((l) => l.startsWith('worktree ') && normalizePath(path.resolve(l.slice(9))).toLowerCase() === want);
}

/** Keeps .agent-scope out of git status (the gate posts a status only from a clean tree): info/exclude, once. */
function ignoreScopeFile(c, dir) {
  if (gitOk(c, ['check-ignore', '-q', '.agent-scope'], dir)) return;
  const exclude = path.join(commonGitDir(dir), 'info', 'exclude');
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  let text = '';
  try {
    text = fs.readFileSync(exclude, 'utf8');
  } catch {
    // no exclude file yet
  }
  fs.writeFileSync(exclude, `${text}${text && !text.endsWith('\n') ? '\n' : ''}/.agent-scope\n`);
}

export function task(id, ctx) {
  const c = resolveCtx(ctx);
  const marker = liveNight(c);
  const { tasks, state } = readRun(c);
  const t = tasks.find((x) => x.id === id) ?? refuse(`unknown task "${id}"`);
  const entry = state.tasks[id] ?? {};
  if (entry.status !== 'running') refuse(`task ${id} is ${entry.status ?? 'pending'}, not running; run queue.mjs set ${id} running first`);
  const head = fetchBranch(c, marker.branch);
  const branch = entry.branch || taskBranchName(c.config, t.id);
  const dir = path.join(worktreeRoot(c), branch.replace(/[\\/]/g, '-'));
  let reused = false;
  if (worktreeAt(c, dir)) {
    const on = gitOk(c, ['symbolic-ref', '-q', 'HEAD'], dir) ? git(c, ['symbolic-ref', '--short', 'HEAD'], dir) : null;
    if (!entry.branch || on !== branch) refuse(`${dir} holds a worktree that is not task ${id}'s recorded branch ${branch}; look at it and remove it by hand`);
    reused = true;
  } else if (entry.branch && gitOk(c, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])) {
    git(c, ['worktree', 'add', dir, branch]);
    reused = true;
  } else if (entry.branch && git(c, ['ls-remote', '--heads', c.remote, `refs/heads/${branch}`]) !== '') {
    fetchBranch(c, branch);
    git(c, ['worktree', 'add', '-b', branch, dir, `refs/remotes/${c.remote}/${branch}`]);
    reused = true;
  } else {
    if (gitOk(c, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])) refuse(`branch ${branch} already exists and is not task ${id}'s recorded branch`);
    git(c, ['worktree', 'add', '--no-track', '-b', branch, dir, `refs/remotes/${c.remote}/${marker.branch}`]);
  }
  fs.writeFileSync(path.join(dir, '.agent-scope'), `run: ${marker.runId}\n`);
  ignoreScopeFile(c, dir);
  updateState(c, (s) => {
    const e = (s.tasks[id] ??= {});
    e.branch = branch;
    e.updatedAt = new Date(c.now).toISOString();
  });
  return { id, branch, worktree: dir, base: reused ? null : head, nightHead: head, reused };
}

// ---------------------------------------------------------------------------
// merge

/** The latest review line for `head` in comments by `login` (comments oldest first), or null. */
export function latestReview(comments, head, login) {
  let found = null;
  for (const cm of comments) {
    if (login && cm?.user?.login !== login) continue;
    for (const m of String(cm?.body ?? '').matchAll(REVIEW_LINE)) {
      if (head.startsWith(m[2])) found = { verdict: m[1], head: m[2], codex: m[3] };
    }
  }
  return found;
}

/** Whether review.codex asks for a Codex pass for this task (unknown risk at T2 counts as risk). */
export function codexRequired(config, tier, risk) {
  const cx = config.review?.codex;
  if (!cx || cx.enabled === false) return false;
  if (tier === 'T3') return Boolean(cx.T3);
  if (tier === 'T2') return risk !== false && Boolean(cx.T2risk);
  return false;
}

/** Migration files of a PR (guard.immutableOnceMerged) and whether each is destructive (D21). */
export function migrationsOf({ config, files, added, tier }) {
  const root = config.repoRoot;
  return files
    .filter((f) => anyGlob(config.guard?.immutableOnceMerged ?? [], f, { root }))
    .map((f) => {
      // All added lines together, so a statement split over lines (DROP on one, COLUMN on the next) counts.
      const text = (added.get(f) ?? []).map((l) => l.text).join('\n');
      const destructive = tier === 'T3' || DESTRUCTIVE_SQL.some((re) => re.test(text));
      return { path: f, destructive };
    });
}

/**
 * The PR's changed files and added lines from local git: merge-base(night head, PR head)..PR head.
 * The same range for an open PR (its head contains the night head) and for a squash-merged one.
 * null when the task branch on the remote is not the PR head or git fails.
 */
function prChanges(c, night, branch, sha) {
  try {
    const nightHead = fetchBranch(c, night);
    if (fetchBranch(c, branch) !== sha) return null;
    const base = git(c, ['merge-base', nightHead, sha]);
    // Fixed prefixes: parseAddedLines reads "+++ b/<path>", whatever diff.noprefix or diff.dstPrefix say.
    const diff = (extra) =>
      git(c, ['-c', 'core.quotePath=false', 'diff', '--no-renames', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', ...extra, base, sha]);
    const files = diff(['--name-only']).split(/\r?\n/).filter(Boolean).map(normalizePath);
    return { files, added: parseAddedLines(diff(['-U0'])) };
  } catch {
    return null;
  }
}

export function merge(prArg, opts = {}, ctx = {}) {
  const c = resolveCtx(ctx);
  if (!/^\d+$/.test(String(prArg ?? ''))) throw new NightError('merge needs a PR number', 2);
  const marker = liveNight(c);
  const night = marker.branch;
  const pr = JSON.parse(gh(c, ['pr', 'view', String(prArg), '--json', 'number,url,state,baseRefName,headRefName,headRefOid']));
  const at = { pr: pr.number };
  const { tasks, state } = readRun(c);
  const t = tasks.find((x) => state.tasks[x.id]?.branch === pr.headRefName) ?? refuse(`no task of this run has branch ${pr.headRefName}`, { ...at, condition: 'task' });

  // 1. The PR base is the live night branch. A PR this command merged whose state write was lost
  // (the session stopped right after gh pr merge) is recorded without merging again.
  const recovered = pr.state === 'MERGED' && pr.baseRefName === night && state.tasks[t.id]?.status === 'running';
  if (pr.state !== 'OPEN' && !recovered) refuse(`PR #${pr.number} is ${String(pr.state).toLowerCase()}, not open`, { ...at, condition: 'base' });
  if (pr.baseRefName !== night) refuse(`PR #${pr.number} targets ${pr.baseRefName}, not the live night branch ${night}`, { ...at, condition: 'base' });

  // 2. local-gate is success on the PR head.
  const sha = pr.headRefOid;
  const context = c.config.gate?.statusContext || 'local-gate';
  const status = JSON.parse(gh(c, ['api', `repos/{owner}/{repo}/commits/${sha}/status`]));
  const gate = (status.statuses ?? []).find((s) => s.context === context);
  if (gate?.state !== 'success') refuse(`${context} on ${sha.slice(0, 12)} is ${gate?.state ?? 'missing'}, not success`, { ...at, condition: 'gate' });

  // 4. The PR head contains the current night head. A merge that already happened (recovered)
  // skips this: the night head now contains the PR head.
  if (!recovered) {
    const nightHead = fetchBranch(c, night);
    let fetchedHead;
    try {
      fetchedHead = fetchBranch(c, pr.headRefName);
    } catch {
      refuse(`cannot fetch ${pr.headRefName} from ${c.remote}`, { ...at, condition: 'head' });
    }
    if (fetchedHead !== sha) refuse(`${pr.headRefName} on ${c.remote} is ${fetchedHead.slice(0, 12)}, not the PR head ${sha.slice(0, 12)}`, { ...at, condition: 'head' });
    if (!gitOk(c, ['merge-base', '--is-ancestor', nightHead, sha])) {
      refuse(`PR head ${sha.slice(0, 12)} does not contain the night head ${nightHead.slice(0, 12)}; update the task branch and gate it again`, { ...at, condition: 'head' });
    }
  }

  // Risk and migrations from local git, the whole PR (gh lists at most 100 files); unknown when git
  // cannot tell, never read as no risk.
  const changes = prChanges(c, night, pr.headRefName, sha);
  let risk;
  let riskPaths = [];
  if (changes) {
    const a = analyzeFiles({ config: c.config, files: changes.files, added: changes.added, repoRoot: c.main });
    risk = a.touchesRisk;
    riskPaths = a.riskFiles;
  }
  const tier = nightTier(t);

  // 3. The latest review comment for that head says APPROVE (with Codex where review.codex asks).
  const login = JSON.parse(gh(c, ['api', 'user'])).login;
  if (typeof login !== 'string' || !login) refuse('gh api user gave no GitHub login, so no review comment can be trusted', { ...at, condition: 'review' });
  const comments = parseJsonSequence(gh(c, ['api', '--paginate', `repos/{owner}/{repo}/issues/${pr.number}/comments`])).flat();
  const review = latestReview(comments, sha, login);
  if (!review) refuse(`no review comment for head ${sha.slice(0, 12)}`, { ...at, condition: 'review' });
  if (review.verdict !== 'APPROVE') refuse(`the latest review for head ${sha.slice(0, 12)} says ${review.verdict}`, { ...at, condition: 'review' });
  if (codexRequired(c.config, tier, risk) && review.codex === 'no') {
    refuse(`review.codex asks for a Codex pass on this ${tier} task and the review had none`, { ...at, condition: 'review' });
  }

  // The queue's side: running, tier allowed, dependencies merged.
  const elig = mergeEligibility(t, { state, config: c.config, risk });
  if (!elig.eligible) refuse(`task ${t.id}: ${elig.reason}`, { ...at, condition: 'queue' });

  try {
    if (!recovered) gh(c, ['pr', 'merge', String(pr.number), '--squash', '--match-head-commit', sha]);
  } catch (err) {
    refuse(`gh pr merge refused: ${String(err.stderr || err.message).trim()}`, { ...at, condition: 'merge' });
  }
  // gh pr merge also succeeds when it only queues the PR (a merge queue on the night branch): a task
  // counts as merged, and its dependents may start, only once GitHub says MERGED.
  if (!recovered) {
    const after = String(JSON.parse(gh(c, ['pr', 'view', String(pr.number), '--json', 'state'])).state ?? 'unknown');
    if (after !== 'MERGED') refuse(`gh pr merge returned, but #${pr.number} is ${after.toLowerCase()}, not merged (a merge queue or a pending rule); it is not recorded as merged`, { ...at, condition: 'merge' });
  }
  const migrations = changes ? migrationsOf({ config: c.config, files: changes.files, added: changes.added, tier }) : null;
  const families = review.codex === 'yes' ? ['claude', 'codex'] : ['claude'];
  updateState(c, (s) => {
    const e = (s.tasks[t.id] ??= {});
    Object.assign(e, {
      status: 'merged',
      pr: pr.url,
      // A risk path stays marked; an unknown risk is stored as unknown, never as an older false.
      risk: risk === true || e.risk === true ? true : typeof risk === 'boolean' ? risk : null,
      riskPaths,
      prBase: night,
      reviewedHead: sha,
      verdict: review.verdict,
      codex: review.codex,
      families,
      proof: opts.proof ?? e.proof ?? null,
      migrations,
      finishedAt: new Date(c.now).toISOString(),
      updatedAt: new Date(c.now).toISOString(),
    });
  });
  let newHead = null;
  try {
    newHead = fetchBranch(c, night);
  } catch {
    // The merge is done; the head is read again by the next call.
  }
  return { merged: true, recovered, id: t.id, pr: pr.url, reviewedHead: sha, nightHead: newHead, marks: marksFor(t, risk), migrations };
}

// ---------------------------------------------------------------------------
// body

function cell(v) {
  return String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function reviewCell(e) {
  if (!e.verdict) return '';
  if (e.codex === 'yes') return `${e.verdict} (Claude and Codex)`;
  if (e.codex === 'unavailable') return `${e.verdict} (single-family review, Codex unavailable)`;
  return `${e.verdict} (single-family review)`;
}

/**
 * The final PR body: merged tasks (T3 and risk rows first), deferred tasks with reasons, tasks not
 * started, the target merge, the gate result and a manual check list. Pure: { tasks, state, night,
 * target, finish, finalPr }.
 */
export function renderBody({ tasks, state, night, target }) {
  const entry = (id) => state?.tasks?.[id] ?? {};
  const finish = state?.finish ?? {};
  const merged = tasks.filter((t) => entry(t.id).status === 'merged');
  const marked = (t) => marksFor(t, typeof entry(t.id).risk === 'boolean' ? entry(t.id).risk : undefined);
  const rows = [...merged].sort((a, b) => Number(marked(b).length > 0) - Number(marked(a).length > 0));
  const deferred = tasks.filter((t) => entry(t.id).status === 'deferred');
  const notStarted = tasks.filter((t) => !['merged', 'deferred'].includes(entry(t.id).status ?? 'pending'));
  const out = [];
  out.push(`Night run on \`${night}\` into \`${target}\`: ${merged.length} merged, ${deferred.length} deferred, ${notStarted.length} not merged or not started.`);
  out.push('', 'Superflow never merges this pull request: a human reads it and merges it.');
  out.push('', '## Tasks', '');
  if (!rows.length) out.push('No task was merged into the night branch.');
  else {
    out.push('| Task | Tier | PR | Risk paths | Migrations | Review | Proof |', '|---|---|---|---|---|---|---|');
    for (const t of rows) {
      const e = entry(t.id);
      const marks = marked(t);
      const name = `${marks.length ? `**${marks.join(', ')}** ` : ''}${t.id}${t.title ? `: ${t.title}` : ''}`;
      const riskCell = e.risk === true ? (e.riskPaths?.length ? e.riskPaths.map((p) => `\`${p}\``).join(', ') : 'yes') : e.risk === false ? 'none' : 'unknown';
      const mig = e.migrations === null || e.migrations === undefined ? 'unknown' : e.migrations.length ? e.migrations.map((m) => `\`${m.path}\`${m.destructive ? ' (destructive)' : ''}`).join(', ') : 'none';
      out.push(`| ${cell(name)} | ${nightTier(t) ?? ''} | ${cell(e.pr ?? '')} | ${cell(riskCell)} | ${cell(mig)} | ${cell(reviewCell(e))} | ${cell(e.proof ?? 'not recorded')} |`);
    }
  }
  if (deferred.length) {
    out.push('', '## Deferred', '');
    for (const t of deferred) {
      const e = entry(t.id);
      out.push(`- ${t.id}: ${e.reason ?? 'no reason recorded'}${e.pr ? ` (${e.pr})` : ''}`);
    }
  }
  if (notStarted.length) {
    out.push('', '## Not merged', '');
    for (const t of notStarted) out.push(`- ${t.id}: ${entry(t.id).status ?? 'pending'}`);
  }
  if (finish.empty) {
    out.push('', '## Result', '', `Nothing was merged into \`${night}\`, so finish ran no gate and opened no pull request.`);
    return `${out.join('\n')}\n`;
  }
  out.push('', '## Target', '');
  if (!finish.target) out.push('Not checked yet.');
  else if (finish.target.conflict) out.push(`\`${target}\` moved and merging it into the night branch conflicted: the merge was aborted and nothing was resolved.`);
  else if (finish.target.merged) out.push(`\`${target}\` moved during the run and was merged into the night branch (merge commit).`);
  else out.push(`\`${target}\` did not move during the run.`);
  out.push('', '## Gate', '');
  if (!finish.gate) out.push('Not run yet.');
  else out.push(`Full gate (T3) on \`${String(finish.gate.head).slice(0, 12)}\`: ${finish.gate.result === 'success' ? 'passed' : 'failed'}, status posted.`);
  out.push('', '## Manual checks', '');
  const checks = [];
  if (finish.target?.conflict) checks.push(`Merge \`${target}\` into \`${night}\` by hand and resolve the conflict, then run the gate again.`);
  if (finish.gate && finish.gate.result !== 'success') checks.push('Fix the red gate before you merge.');
  for (const t of rows) {
    const marks = marked(t);
    if (marks.length) checks.push(`Read ${t.id} (${marks.join(', ')}) line by line.`);
  }
  for (const t of rows) for (const m of entry(t.id).migrations ?? []) if (m.destructive) checks.push(`Check the destructive migration \`${m.path}\` (${t.id}) and its backup before you merge.`);
  checks.push(`Merge this pull request into \`${target}\` yourself when the checks above are done.`);
  for (const ch of checks) out.push(`- [ ] ${ch}`);
  return `${out.join('\n')}\n`;
}

export function body(ctx) {
  const c = resolveCtx(ctx);
  const { tasks, state } = readRun(c);
  const night = state.nightBranch ?? readMarker(c.markerFile, { now: c.now })?.branch ?? refuse('no night branch recorded');
  return renderBody({ tasks, state, night, target: state.target ?? c.target });
}

// ---------------------------------------------------------------------------
// finish

function runSetup(c, dir) {
  const cmd = c.config.worktree?.setup;
  if (!cmd) return;
  // {path} quoted (a path with spaces), unless the command quotes it already.
  const line = cmd
    .replaceAll('{slot}', 'night-finish')
    .replace(/(["'])\{path\}\1/g, (m, q) => `${q}${dir}${q}`)
    .replaceAll('{path}', `"${dir}"`);
  const r = spawnSync(line, { cwd: dir, shell: true, stdio: 'ignore', timeout: 30 * 60 * 1000, windowsHide: true });
  if (r.status !== 0) c.log(`night-branch: worktree.setup exited ${r.status ?? 'without a code'} in ${dir}`);
}

export async function finish(ctx) {
  const c = resolveCtx(ctx);
  const marker = readMarker(c.markerFile, { now: c.now });
  const { tasks, state } = readRun(c);
  const night = marker?.branch ?? state.nightBranch ?? refuse('no night branch recorded for this run');
  const target = marker?.target ?? state.target ?? c.target ?? refuse('no target recorded for this run');
  if (state.finish?.done && state.nightBranch === night) return { done: true, already: true, finalPr: state.finalPr ?? null };
  if (forbiddenNight(c, night) || night === target) refuse(`${night} is the target, the integration or a protected branch; finish never writes to it`);
  const wantFinalDraft = c.config.night?.finalPr === 'draft';
  // Every write checks that the state still belongs to this night: a finish that outlived its marker
  // never writes over the state of a run started after it.
  const own = (fn) =>
    updateState(c, (s) => {
      if (s.nightBranch && s.nightBranch !== night) refuse(`the run state now belongs to ${s.nightBranch}; ${night} is not finished over it`);
      return fn(s);
    });
  const releaseAndClose = () => {
    // Only the marker of this night: a fresh marker of a later run (no branch yet) is not touched.
    if (marker?.branch === night) c.release(c, marker.runId);
    return own((s) => {
      s.finish = { ...(s.finish ?? {}), released: true, done: true };
      return s;
    });
  };

  // A final PR a human already merged or closed (a finish that stopped before its release): only the
  // release is left; the night branch may be gone and the target may hold it already.
  if (state.nightBranch === night && state.finalPr?.number) {
    const pr = JSON.parse(gh(c, ['pr', 'view', String(state.finalPr.number), '--json', 'state']));
    if (pr.state === 'MERGED' || pr.state === 'CLOSED') {
      own((s) => {
        s.finalPr = { ...s.finalPr, state: pr.state.toLowerCase() };
      });
      const done = releaseAndClose();
      return { done: true, already: false, night, target, finish: done.finish, finalPr: done.finalPr };
    }
  }

  fetchBranch(c, target);
  fetchBranch(c, night);
  // Nothing merged tonight: no gate, no pull request (GitHub refuses one without commits).
  if (git(c, ['rev-list', '--count', `refs/remotes/${c.remote}/${target}..refs/remotes/${c.remote}/${night}`]) === '0') {
    own((s) => {
      s.nightBranch = night;
      s.target = target;
      s.finish = { ...(s.finish ?? {}), empty: true };
      s.finalPr = s.finalPr ?? null;
    });
    const done = releaseAndClose();
    return { done: true, already: false, empty: true, night, target, finish: done.finish, finalPr: null };
  }
  const dir = path.join(worktreeRoot(c), `night-finish-${night.replace(/[\\/]/g, '-')}`);
  // A worktree left by an interrupted finish is removed only when clean (no --force).
  if (worktreeAt(c, dir) && !gitOk(c, ['worktree', 'remove', dir])) refuse(`the finish worktree ${dir} from an earlier call has changes or submodules; look at it and remove it by hand, then run finish again`);
  git(c, ['worktree', 'add', '--detach', dir, `refs/remotes/${c.remote}/${night}`]);
  const bodyFile = path.join(c.tmpdir, `superflow-night-body-${process.pid}-${Date.now()}.md`);
  try {
    // 1. A moved target is merged into the night branch (merge commit); a conflict is aborted.
    const moved = !gitOk(c, ['merge-base', '--is-ancestor', `refs/remotes/${c.remote}/${target}`, 'HEAD'], dir);
    let merged = false;
    let conflict = false;
    if (moved) {
      try {
        git(c, ['merge', '--no-ff', '--no-edit', '-m', `Merge ${target} into ${night}`, `refs/remotes/${c.remote}/${target}`], dir);
      } catch (err) {
        // Only unmerged paths are a conflict; any other failure (identity, hook) is an error.
        let unmerged = '';
        try {
          unmerged = git(c, ['ls-files', '--unmerged'], dir);
        } catch {
          // nothing to tell
        }
        gitOk(c, ['merge', '--abort'], dir);
        git(c, ['reset', '--hard', '--quiet', `refs/remotes/${c.remote}/${night}`], dir);
        if (!unmerged) throw new NightError(`merging ${target} into ${night} failed: ${String(err.stderr || err.message).trim()}`, 2);
        conflict = true;
      }
      if (!conflict) {
        try {
          git(c, ['push', '--quiet', c.remote, `HEAD:refs/heads/${night}`], dir);
        } catch (err) {
          throw new NightError(`could not push the merge of ${target} into ${night}: ${String(err.stderr || err.message).trim()}`, 2);
        }
        merged = true;
      }
    }
    own((s) => {
      s.nightBranch = night;
      s.target = target;
      // A resumed finish after the target merge was pushed sees nothing to merge: keep that record.
      const earlier = s.finish?.target;
      s.finish = { ...(s.finish ?? {}), target: !moved && earlier?.merged ? earlier : { moved, merged, conflict } };
    });

    // 2. The full gate as for T3 on the night head, with --post-status.
    const head = git(c, ['rev-parse', 'HEAD'], dir);
    if (state.finish?.gate?.head !== head) {
      runSetup(c, dir);
      const t0 = Date.now();
      const code = await c.runGate({ tier: 'T3', base: `${c.remote}/${target}`, postStatus: true }, { cwd: dir, log: c.log });
      const seconds = Math.round((Date.now() - t0) / 1000);
      own((s) => {
        s.finish = { ...(s.finish ?? {}), gate: { head, result: code === 0 ? 'success' : 'failure', seconds } };
        // Only a passed gate ran in full: a failure after a minute says nothing about D22's window.
        if (code === 0) s.lastFullGateSeconds = seconds;
      });
    }

    // The PR shows what the gate saw: a night branch another clone moved meanwhile is gated again.
    const remoteNow = fetchBranch(c, night);
    if (remoteNow !== head) refuse(`${night} moved on ${c.remote} during finish (${head.slice(0, 7)} was gated, ${remoteNow.slice(0, 7)} is there now); run finish again`);

    // 3. Exactly one PR night -> target, created or updated; ready unless draft is asked or forced.
    const fresh = readRun(c).state;
    const draft = wantFinalDraft || fresh.finish?.gate?.result !== 'success' || Boolean(fresh.finish?.target?.conflict);
    fs.writeFileSync(bodyFile, renderBody({ tasks, state: fresh, night, target }));
    // Only a PR from this repository: a fork can open one from a branch of the same name.
    const open = JSON.parse(gh(c, ['pr', 'list', '--head', night, '--base', target, '--state', 'open', '--json', 'number,url,isDraft,title,isCrossRepository'])).filter(
      (p) => p.isCrossRepository === false,
    );
    const title = `Night run ${night}`;
    // Where GitHub has no drafts (a private repository on the free plan), the PR stays ready with a
    // title that says not to merge it.
    const holdTitle = `Do not merge: ${title}`;
    const noDrafts = (err) => /draft pull requests? (are|is) not (supported|available)/i.test(String(err?.stderr || err?.message));
    let finalPr;
    if (open.length) {
      const p = open[0];
      let held = false;
      gh(c, ['pr', 'edit', String(p.number), '--body-file', bodyFile]);
      if (p.isDraft !== draft) {
        try {
          gh(c, draft ? ['pr', 'ready', String(p.number), '--undo'] : ['pr', 'ready', String(p.number)]);
        } catch (err) {
          // A PR that should be a draft and cannot become one (no drafts here, or any other failure)
          // is held by its title instead.
          if (!draft) throw err;
          held = true;
        }
      }
      if (held) gh(c, ['pr', 'edit', String(p.number), '--title', holdTitle]);
      else if (!draft && p.title === holdTitle) gh(c, ['pr', 'edit', String(p.number), '--title', title]);
      finalPr = { number: p.number, url: p.url, draft: draft && !held, ...(held ? { held } : {}) };
    } else {
      const create = (t, asDraft) => gh(c, ['pr', 'create', '--base', target, '--head', night, '--title', t, '--body-file', bodyFile, ...(asDraft ? ['--draft'] : [])]);
      let out;
      let held = false;
      try {
        out = create(title, draft);
      } catch (err) {
        if (!draft || !noDrafts(err)) throw err;
        out = create(holdTitle, false);
        held = true;
      }
      const url = out.trim().split(/\r?\n/).pop();
      const number = Number(/\/pull\/(\d+)/.exec(url)?.[1]) || null;
      finalPr = { number, url, draft: draft && !held, ...(held ? { held } : {}) };
    }
    own((s) => {
      s.finalPr = finalPr;
    });
  } finally {
    fs.rmSync(bodyFile, { force: true });
    gitOk(c, ['worktree', 'remove', '--force', dir]);
  }

  // 4. Release this run's marker (sleep lock and marker), then mark the finish done.
  const done = releaseAndClose();
  return { done: true, already: false, night, target, finish: done.finish, finalPr: done.finalPr };
}

// ---------------------------------------------------------------------------
// window (D22)

/** The last full gate time in seconds: from the newest run state next to the queue (archives included) that has one. */
export function lastFullGateSeconds(stateFile) {
  const dir = path.dirname(stateFile);
  let best = null;
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => /^night-state(\..+)?\.json$/.test(n));
  } catch {
    return null;
  }
  for (const n of names) {
    try {
      const file = path.join(dir, n);
      const v = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')).lastFullGateSeconds;
      const at = fs.statSync(file).mtimeMs;
      if (Number.isFinite(v) && v >= 0 && (!best || at > best.at)) best = { v, at };
    } catch {
      // unreadable: skip
    }
  }
  return best ? best.v : null;
}

export function windowCheck(ctx) {
  const c = resolveCtx(ctx);
  const marker = liveNight(c);
  const gateSeconds = lastFullGateSeconds(c.stateFile);
  const needMin = gateSeconds === null ? WINDOW_UNKNOWN_MIN : Math.ceil(gateSeconds / 60) + WINDOW_MARGIN_MIN;
  const leftMin = Math.floor((Date.parse(marker.end) - c.now) / 60000);
  return { start: leftMin >= needMin, leftMinutes: leftMin, needMinutes: needMin, lastFullGateSeconds: gateSeconds };
}

// ---------------------------------------------------------------------------
// CLI

const HELP = 'Usage: node night-branch.mjs start | task <id> | merge <pr> [--proof <text>] | finish | body | window';

export async function run(argv, ctx = {}) {
  const [cmd, ...rest] = argv;
  const print = (v) => console.log(JSON.stringify(v, null, 2));
  switch (cmd) {
    case 'start':
      print(start(ctx));
      return 0;
    case 'task':
      if (!rest[0]) throw new NightError('task needs a task id', 2);
      print(task(rest[0], ctx));
      return 0;
    case 'merge': {
      const i = rest.indexOf('--proof');
      const proof = i > -1 ? rest[i + 1] : undefined;
      if (i > -1 && proof === undefined) throw new NightError('--proof needs a value', 2);
      print(merge(rest[0], { proof }, ctx));
      return 0;
    }
    case 'finish':
      print(await finish(ctx));
      return 0;
    case 'body':
      process.stdout.write(body(ctx));
      return 0;
    case 'window': {
      const w = windowCheck(ctx);
      print(w);
      if (!w.start) console.error(`night-branch: no new task: ${w.needMinutes} minutes needed, ${w.leftMinutes} left`);
      return w.start ? 0 : 1;
    }
    case '--help':
    case '-h':
      console.log(HELP);
      return 0;
    default:
      throw new NightError(HELP, 2);
  }
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (err) {
    console.error(`night-branch: ${err.message}`);
    process.exitCode = err instanceof NightError ? err.code : 2;
  }
}

