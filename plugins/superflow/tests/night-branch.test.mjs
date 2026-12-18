import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handle as fakeGh } from './fixtures/fake-gh/gh.mjs';
import { PROJECT, git } from './helpers.mjs';
import { buildMarker, markerPath, readMarker, writeMarker } from '../scripts/lib/night.mjs';
import * as nb from '../scripts/night-branch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'scripts', 'night-branch.mjs');
const FAKE_GH_DIR = path.join(HERE, 'fixtures', 'fake-gh');
const HOUR = 3600 * 1000;
// A fixed local time for the run start, so the branch name is known: 2026-12-11 22:30 local.
const START = new Date(2026, 11, 11, 22, 30).getTime();
const NOW = START + HOUR;
const DATE = '2026-12-11';

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** A clone of a bare remote whose `dev` holds one commit, with config, queue and an armed marker. */
function nightRepo({ night = {}, queue = QUEUE, marker = {}, project = {} } = {}) {
  const bare = tmp('superflow-remote-');
  git(bare, 'init', '-q', '--bare', '-b', 'dev');
  const seed = tmp('superflow-seed-');
  git(seed, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(seed, 'app.txt'), 'one\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'Start');
  git(seed, 'remote', 'add', 'origin', bare);
  git(seed, 'push', '-q', 'origin', 'dev');
  const root = tmp('superflow-night-');
  git(root, 'clone', '-q', bare, '.');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'user.email', 'test@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  const cfg = { ...PROJECT, ...project, branches: { ...PROJECT.branches, integration: 'dev', remote: 'origin' }, night: { ...night } };
  fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'workflow.json'), JSON.stringify(cfg));
  fs.mkdirSync(path.join(root, 'queue'), { recursive: true });
  fs.writeFileSync(path.join(root, 'queue', 'night.md'), queue);
  if (marker !== null) writeMarker(markerPath(root), { ...buildMarker({ runId: 'run-1', start: START, end: START + 8 * HOUR }), ...marker });
  return { root, bare, seed, ghState: path.join(tmp('superflow-gh-'), 'state.json'), ghLog: null };
}

const QUEUE = [
  'Planned 2026-12-11',
  '',
  '## a: First',
  '- tier: T1',
  '- brief: do a',
  '- specTier: none',
  '- dependsOn: none',
  '',
  '## b: Second',
  '- tier: T1',
  '- brief: do b',
  '- specTier: none',
  '- dependsOn: a',
  '',
].join('\n');

function ghInit(env, state = {}) {
  env.ghLog = path.join(path.dirname(env.ghState), 'log.jsonl');
  fs.writeFileSync(env.ghState, JSON.stringify({ nwo: 'owner/repo', login: 'dev-user', prs: [], statuses: {}, comments: {}, ...state }));
}

function ghCalls(env) {
  if (!fs.existsSync(env.ghLog)) return [];
  return fs.readFileSync(env.ghLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).args);
}

function ghRead(env) {
  return JSON.parse(fs.readFileSync(env.ghState, 'utf8'));
}

function ghWrite(env, fn) {
  const s = ghRead(env);
  fn(s);
  fs.writeFileSync(env.ghState, JSON.stringify(s));
}

/** exec for the script: real git, fake gh in-process (works on every platform). */
function execFor(env) {
  return (file, args, opts = {}) => {
    if (file === 'gh') {
      const r = fakeGh(args, { FAKE_GH_STATE: env.ghState, FAKE_GH_LOG: env.ghLog });
      if (r.status !== 0) {
        const err = new Error(r.stderr);
        err.status = r.status;
        err.stderr = r.stderr;
        throw err;
      }
      return r.stdout;
    }
    return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  };
}

function ctx(env, extra = {}) {
  return { cwd: env.root, exec: execFor(env), now: NOW, release: () => fs.rmSync(markerPath(env.root), { force: true }), log: () => {}, ...extra };
}

function remoteHead(env, branch) {
  return git(env.bare, 'rev-parse', `refs/heads/${branch}`).trim();
}

function remoteHas(env, branch) {
  return spawnSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: env.bare }).status === 0;
}

function state(env) {
  return JSON.parse(fs.readFileSync(path.join(env.root, 'queue', 'night-state.json'), 'utf8'));
}

function setState(env, fn) {
  const file = path.join(env.root, 'queue', 'night-state.json');
  const s = state(env);
  fn(s);
  fs.writeFileSync(file, JSON.stringify(s));
}

/** Runs `queue.mjs` with real files (sets task status the way the night skill does). */
function queueCli(env, ...args) {
  const r = spawnSync(process.execPath, [path.join(HERE, '..', 'scripts', 'queue.mjs'), ...args], { cwd: env.root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

/** Pushes a commit on `branch` (created from `from`) through the seed clone; returns its sha. */
function pushCommit(env, branch, { from = branch, file = 'app.txt', text = `${branch} ${Date.now()}\n` } = {}) {
  git(env.seed, 'fetch', '-q', 'origin');
  git(env.seed, 'checkout', '-q', '-B', branch, `origin/${from}`);
  fs.mkdirSync(path.dirname(path.join(env.seed, file)), { recursive: true });
  fs.writeFileSync(path.join(env.seed, file), text);
  git(env.seed, 'add', '.');
  git(env.seed, 'commit', '-q', '-m', `Change ${file}`);
  git(env.seed, 'push', '-q', '-f', 'origin', `HEAD:refs/heads/${branch}`);
  return git(env.seed, 'rev-parse', 'HEAD').trim();
}

/** Pushes one commit with several files on `branch` (created from `from`); returns its sha. */
function pushFiles(env, branch, from, files, message = 'Change files') {
  git(env.seed, 'fetch', '-q', 'origin');
  git(env.seed, 'checkout', '-q', '-B', branch, `origin/${from}`);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(env.seed, file)), { recursive: true });
    fs.writeFileSync(path.join(env.seed, file), text);
  }
  git(env.seed, 'add', '.');
  git(env.seed, 'commit', '-q', '-m', message);
  git(env.seed, 'push', '-q', '-f', 'origin', `HEAD:refs/heads/${branch}`);
  return git(env.seed, 'rev-parse', 'HEAD').trim();
}

/** exec that fails the calls `when` picks (file, args) and runs the rest. */
function failing(env, when, message = 'simulated failure') {
  const base = execFor(env);
  return (file, args, opts) => {
    if (when(file, args)) {
      const err = new Error(message);
      err.stderr = message;
      throw err;
    }
    return base(file, args, opts);
  };
}

const refusal = (re) => (err) => err instanceof nb.NightError && err.code === 1 && re.test(err.message);

// ---------------------------------------------------------------------------

describe('start (criterion 16)', () => {
  test('creates night/<run start date> from the fresh remote target, pushes it and records it in the marker and the state', () => {
    const env = nightRepo();
    ghInit(env);
    const moved = pushCommit(env, 'dev');
    const out = nb.start(ctx(env));
    assert.deepEqual(out, { branch: `night/${DATE}`, target: 'dev', head: moved, resumed: false });
    assert.equal(remoteHead(env, `night/${DATE}`), moved);
    const m = readMarker(markerPath(env.root), { now: NOW });
    assert.deepEqual([m.branch, m.target], [`night/${DATE}`, 'dev']);
    assert.deepEqual([state(env).nightBranch, state(env).target], [`night/${DATE}`, 'dev']);
  });

  test('a name taken locally gets -2', () => {
    const env = nightRepo();
    git(env.root, 'branch', `night/${DATE}`);
    assert.equal(nb.start(ctx(env)).branch, `night/${DATE}-2`);
    assert.equal(remoteHas(env, `night/${DATE}`), false);
  });

  test('a name taken only on the remote gets -2', () => {
    const env = nightRepo();
    pushCommit(env, `night/${DATE}`, { from: 'dev' });
    assert.equal(nb.start(ctx(env)).branch, `night/${DATE}-2`);
  });

  test('with -2 taken too the run gets -3', () => {
    const env = nightRepo();
    git(env.root, 'branch', `night/${DATE}`);
    pushCommit(env, `night/${DATE}-2`, { from: 'dev' });
    assert.equal(nb.start(ctx(env)).branch, `night/${DATE}-3`);
  });

  test('with -3 taken too it refuses and creates nothing', () => {
    const env = nightRepo();
    for (const s of ['', '-2', '-3']) git(env.root, 'branch', `night/${DATE}${s}`);
    assert.throws(() => nb.start(ctx(env)), refusal(/are all taken/));
    assert.equal(remoteHas(env, `night/${DATE}-4`), false);
    assert.equal(readMarker(markerPath(env.root), { now: NOW }).branch, undefined);
  });

  test('a resumed run continues on the recorded branch and creates nothing', () => {
    const env = nightRepo();
    assert.equal(nb.start(ctx(env))?.branch, `night/${DATE}`);
    git(env.root, 'branch', '-D', `night/${DATE}`);
    const again = nb.start(ctx(env));
    assert.deepEqual([again.branch, again.resumed], [`night/${DATE}`, true]);
    assert.equal(remoteHas(env, `night/${DATE}-2`), false);
  });

  test('the night.branch pattern is used with the run start date', () => {
    const env = nightRepo({ night: { branch: 'overnight/{date}/run' } });
    assert.equal(nb.start(ctx(env)).branch, `overnight/${DATE}/run`);
  });

  test('night.target wins over the integration branch', () => {
    const env = nightRepo({ night: { target: 'next' } });
    pushCommit(env, 'next', { from: 'dev' });
    assert.equal(nb.start(ctx(env)).target, 'next');
  });

  test('an unfinished earlier night is refused until finish closes it; then the next night gets its own branch', () => {
    const env = started();
    const later = START + 24 * HOUR;
    writeMarker(markerPath(env.root), buildMarker({ runId: 'run-2', start: later, end: later + 8 * HOUR }));
    assert.throws(() => nb.start(ctx(env, { now: later + HOUR })), refusal(/night\/2026-12-11 from an earlier run is not finished; run night-branch.mjs finish/));
    assert.equal(remoteHas(env, 'night/2026-12-12'), false);
    setState(env, (s) => {
      s.finish = { done: true };
    });
    assert.equal(nb.start(ctx(env, { now: later + HOUR })).branch, 'night/2026-12-12');
    assert.equal(state(env).finish, undefined, 'the finish record of the earlier night is cleared');
  });

  test('tasks an earlier night of the queue merged count for the next night only once its final PR is merged', () => {
    const env = started();
    const later = START + 24 * HOUR;
    writeMarker(markerPath(env.root), buildMarker({ runId: 'run-2', start: later, end: later + 8 * HOUR }));
    setState(env, (s) => {
      s.tasks.a.status = 'merged';
      s.finish = { done: true };
      s.finalPr = null;
    });
    assert.throws(() => nb.start(ctx(env, { now: later + HOUR })), refusal(/^tasks merged on night\/2026-12-11 are not in dev yet \(its final pull request is not recorded\); merge it first, or plan the queue again$/));
    setState(env, (s) => {
      s.finalPr = { number: 101, url: 'u101', draft: false };
    });
    ghWrite(env, (s) => {
      s.prs.push({ number: 101, url: 'u101', baseRefName: 'dev', headRefName: 'night/2026-12-11', state: 'OPEN', isDraft: false, title: 'Night run night/2026-12-11' });
    });
    assert.throws(() => nb.start(ctx(env, { now: later + HOUR })), refusal(/^tasks merged on night\/2026-12-11 are not in dev yet \(its final pull request #101 is open\); merge it first, or plan the queue again$/));
    assert.equal(remoteHas(env, 'night/2026-12-12'), false);
    ghWrite(env, (s) => {
      s.prs.find((p) => p.number === 101).state = 'MERGED';
    });
    assert.equal(nb.start(ctx(env, { now: later + HOUR })).branch, 'night/2026-12-12');
  });

  test('a marker that already names the target, the integration or a protected branch is not resumed', () => {
    const env = nightRepo({ marker: { branch: 'main', target: 'dev' } });
    ghInit(env);
    assert.throws(() => nb.start(ctx(env)), refusal(/^the marker names main as the night branch, which is the target, the integration or a protected branch$/));
  });

  test('night.branch may not give a name that git would read as an option', () => {
    const env = nightRepo({ night: { branch: '-night{date}' } });
    ghInit(env);
    assert.throws(() => nb.start(ctx(env)), refusal(/^night.branch gives "-night2026-12-11", which is not a valid branch name$/));
  });

  test('night.branch may not give the target, the integration or a protected branch', () => {
    for (const branch of ['dev', 'main']) {
      const env = nightRepo({ night: { branch } });
      ghInit(env);
      assert.throws(() => nb.start(ctx(env)), refusal(new RegExp(`"${branch}", which is the target, the integration or a protected branch`)));
      assert.equal(readMarker(markerPath(env.root), { now: NOW }).branch, undefined);
    }
  });

  test('a branch another start recorded meanwhile is not overwritten', () => {
    const env = nightRepo();
    ghInit(env);
    const base = execFor(env);
    const exec = (file, args, opts) => {
      const out = base(file, args, opts);
      if (file === 'git' && args[0] === 'push') writeMarker(markerPath(env.root), { ...readMarker(markerPath(env.root), { now: NOW }), branch: 'night/other' });
      return out;
    };
    assert.throws(() => nb.start(ctx(env, { exec })), refusal(/another start recorded night\/other meanwhile/));
    assert.equal(readMarker(markerPath(env.root), { now: NOW }).branch, 'night/other');
  });

  test('a name created on the remote while start runs is not taken over: the push fails and the local branch is removed', () => {
    const env = nightRepo();
    ghInit(env);
    const base = execFor(env);
    let other = null;
    const exec = (file, args, opts) => {
      if (file === 'git' && args[0] === 'push' && !other) other = pushCommit(env, `night/${DATE}`, { from: 'dev', file: 'other.txt' });
      return base(file, args, opts);
    };
    assert.throws(() => nb.start(ctx(env, { exec })), refusal(new RegExp(`could not push night/${DATE}`)));
    assert.equal(remoteHead(env, `night/${DATE}`), other);
    assert.equal(spawnSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/night/${DATE}`], { cwd: env.root }).status, 1);
    assert.equal(readMarker(markerPath(env.root), { now: NOW }).branch, undefined);
  });

  test('a marker of another run written while start runs is not given this branch', () => {
    const env = nightRepo();
    ghInit(env);
    const base = execFor(env);
    const exec = (file, args, opts) => {
      const out = base(file, args, opts);
      if (file === 'git' && args[0] === 'push') writeMarker(markerPath(env.root), { ...readMarker(markerPath(env.root), { now: NOW }), runId: 'run-2' });
      return out;
    };
    assert.throws(() => nb.start(ctx(env, { exec })), refusal(new RegExp(`the night marker belongs to another run now; night/${DATE} was pushed but not recorded`)));
    const m = readMarker(markerPath(env.root), { now: NOW });
    assert.deepEqual([m.runId, m.branch], ['run-2', undefined]);
  });

  test('a name created on the remote at an older commit while start runs is not fast-forwarded over', () => {
    const env = nightRepo();
    ghInit(env);
    const older = remoteHead(env, 'dev');
    pushCommit(env, 'dev');
    const base = execFor(env);
    let raced = false;
    const exec = (file, args, opts) => {
      if (file === 'git' && args[0] === 'push' && !raced) {
        raced = true;
        git(env.seed, 'push', '-q', 'origin', `${older}:refs/heads/night/${DATE}`);
      }
      return base(file, args, opts);
    };
    assert.throws(() => nb.start(ctx(env, { exec })), refusal(new RegExp(`could not push night/${DATE}`)));
    assert.equal(remoteHead(env, `night/${DATE}`), older);
  });

  test('no armed run: refuses', () => {
    const env = nightRepo({ marker: null });
    assert.throws(() => nb.start(ctx(env)), refusal(/no armed night run/));
  });

  test('an expired marker counts as no run', () => {
    const env = nightRepo();
    assert.throws(() => nb.start(ctx(env, { now: START + 9 * HOUR })), refusal(/no armed night run/));
  });
});

// ---------------------------------------------------------------------------

function started(opts) {
  const env = nightRepo(opts);
  ghInit(env);
  assert.equal(nb.start(ctx(env))?.branch, `night/${DATE}`, 'start creates the night branch');
  return env;
}

describe('task (criterion 18, D19)', () => {
  test('makes a worktree under worktree.root on a branch from branches.work, cut from the current night head, with .agent-scope', () => {
    const env = started({ project: { stage: { current: 'E1', branchPrefix: 'e1' } } });
    queueCli(env, 'set', 'a', 'running');
    const out = nb.task('a', ctx(env));
    const head = remoteHead(env, `night/${DATE}`);
    assert.equal(out.branch, 'e1/a');
    assert.equal(out.base, head);
    assert.equal(git(out.worktree, 'rev-parse', 'HEAD').trim(), head);
    assert.equal(fs.readFileSync(path.join(out.worktree, '.agent-scope'), 'utf8'), 'run: run-1\n');
    assert.ok(path.resolve(out.worktree).startsWith(path.resolve(env.root, PROJECT.worktree?.root ?? '.claude/worktrees')));
    assert.equal(state(env).tasks.a.branch, 'e1/a');
  });

  test('.agent-scope stays out of git status, so the task worktree is clean for the gate', () => {
    const env = started();
    queueCli(env, 'set', 'a', 'running');
    const out = nb.task('a', ctx(env));
    assert.equal(git(out.worktree, 'status', '--porcelain', '-uall'), '');
    nb.task('a', ctx(env));
    const exclude = fs.readFileSync(path.join(env.root, '.git', 'info', 'exclude'), 'utf8');
    assert.equal(exclude.split('\n').filter((l) => l === '/.agent-scope').length, 1, 'added once');
  });

  test('the next task starts at the night head of that moment', () => {
    const env = started();
    queueCli(env, 'set', 'a', 'running');
    nb.task('a', ctx(env));
    const later = pushCommit(env, `night/${DATE}`);
    setState(env, (s) => {
      s.tasks.a.status = 'merged';
    });
    queueCli(env, 'set', 'b', 'running');
    const out = nb.task('b', ctx(env));
    assert.equal(out.base, later);
    assert.equal(git(out.worktree, 'rev-parse', 'HEAD').trim(), later, 'the worktree itself is at the night head, not the target');
  });

  test('a worktree at the task path is reused only when this run recorded its branch and it is checked out there', () => {
    const env = started();
    queueCli(env, 'set', 'a', 'running');
    const out = nb.task('a', ctx(env));
    setState(env, (s) => {
      delete s.tasks.a.branch;
    });
    assert.throws(() => nb.task('a', ctx(env)), refusal(/holds a worktree that is not task a's recorded branch/));
    setState(env, (s) => {
      s.tasks.a.branch = out.branch;
    });
    git(out.worktree, 'checkout', '-q', '-b', 'someone/else');
    assert.throws(() => nb.task('a', ctx(env)), refusal(/holds a worktree that is not task a's recorded branch/));
    assert.equal(git(out.worktree, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'someone/else', 'the worktree is left as it was');
  });

  test('refuses a task that is not running', () => {
    const env = started();
    assert.throws(() => nb.task('a', ctx(env)), refusal(/a is pending, not running/));
  });

  test('an interrupted task reuses its pushed branch', () => {
    const env = started();
    queueCli(env, 'set', 'a', 'running');
    const first = nb.task('a', ctx(env));
    assert.ok(first?.branch, 'task returns its branch');
    const pushed = pushCommit(env, first.branch, { from: `night/${DATE}` });
    git(env.root, 'worktree', 'remove', '--force', first.worktree);
    git(env.root, 'branch', '-D', first.branch);
    queueCli(env, 'set', 'a', 'interrupted');
    queueCli(env, 'set', 'a', 'running');
    const again = nb.task('a', ctx(env));
    assert.equal(again.reused, true);
    assert.equal(again.branch, first.branch);
    assert.equal(git(again.worktree, 'rev-parse', 'HEAD').trim(), pushed);
  });

  test('refuses without a night branch', () => {
    const env = nightRepo();
    queueCli(env, 'set', 'a', 'running');
    assert.throws(() => nb.task('a', ctx(env)), refusal(/no branch yet/));
  });
});

// ---------------------------------------------------------------------------

/** A started run with task a running on its branch, one commit on top of the night head, and PR #7. */
function withPr({ project = {}, queue, review = 'APPROVE', codex = 'yes', gate = 'success', changes } = {}) {
  const env = started({ project, queue });
  queueCli(env, 'set', 'a', 'running');
  const t = nb.task('a', ctx(env));
  assert.ok(t?.branch, 'task returns its branch');
  const sha = changes ? pushFiles(env, t.branch, `night/${DATE}`, changes) : pushCommit(env, t.branch, { from: `night/${DATE}`, file: 'src/a.txt' });
  ghWrite(env, (s) => {
    s.prs.push({
      number: 7,
      url: 'https://github.example.test/owner/repo/pull/7',
      baseRefName: `night/${DATE}`,
      headRefName: t.branch,
      headRefOid: sha,
      state: 'OPEN',
      isDraft: false,
    });
    if (gate) s.statuses[sha] = [{ context: 'local-gate', state: gate }];
    if (review) s.comments[7] = [{ user: { login: 'dev-user' }, body: `Verdict: ${review}\n<!-- superflow-review verdict=${review} head=${sha} codex=${codex} -->`, created_at: '2026-12-11T23:00:00Z' }];
  });
  return { env, sha, branch: t.branch, worktree: t.worktree };
}

const mergeCalls = (env) => ghCalls(env).filter((a) => a[0] === 'pr' && a[1] === 'merge');

describe('merge: the four conditions (criterion 19, safety)', () => {
  test('all four hold: squash merge with --match-head-commit and nothing else, recorded in the state', () => {
    const { env, sha } = withPr();
    const out = nb.merge('7', { proof: 'unit tests' }, ctx(env));
    assert.deepEqual(mergeCalls(env), [['pr', 'merge', '7', '--squash', '--match-head-commit', sha]]);
    assert.equal(out.merged, true);
    const e = state(env).tasks.a;
    assert.deepEqual(
      [e.status, e.prBase, e.reviewedHead, e.verdict, e.families, e.proof, e.pr],
      ['merged', `night/${DATE}`, sha, 'APPROVE', ['claude', 'codex'], 'unit tests', 'https://github.example.test/owner/repo/pull/7'],
    );
  });

  test('1. a PR whose base is not the live night branch is refused', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.prs[0].baseRefName = 'dev';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/targets dev, not the live night branch/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('1. a closed PR is refused', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.prs[0].state = 'CLOSED';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/is closed, not open/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('2. local-gate missing on the PR head is refused', () => {
    const { env } = withPr({ gate: null });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/local-gate on [0-9a-f]{12} is missing/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('2. local-gate failure is refused', () => {
    const { env } = withPr({ gate: 'failure' });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/is failure, not success/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('2. a green gate on an older commit does not count', () => {
    const { env, sha } = withPr({ gate: null });
    ghWrite(env, (s) => {
      s.statuses['0'.repeat(40)] = [{ context: 'local-gate', state: 'success' }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(new RegExp(`${sha.slice(0, 12)} is missing`)));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('2. a green status of another context does not stand in for local-gate', () => {
    const { env, sha } = withPr({ gate: null });
    ghWrite(env, (s) => {
      s.statuses[sha] = [{ context: 'ci/other', state: 'success' }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/local-gate on [0-9a-f]{12} is missing/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('3. no review comment is refused', () => {
    const { env } = withPr({ review: null });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no review comment for head/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('3. the latest review for the head says CHANGES: refused even after an earlier APPROVE', () => {
    const { env, sha } = withPr();
    ghWrite(env, (s) => {
      s.comments[7].push({ user: { login: 'dev-user' }, body: `<!-- superflow-review verdict=CHANGES head=${sha} codex=yes -->` });
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/says CHANGES/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('3. an APPROVE for an older head does not count', () => {
    const { env } = withPr({ review: null });
    ghWrite(env, (s) => {
      s.comments[7] = [{ user: { login: 'dev-user' }, body: `<!-- superflow-review verdict=APPROVE head=${'1'.repeat(40)} codex=yes -->` }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no review comment for head/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('3. an APPROVE line posted by another account does not count', () => {
    const { env, sha } = withPr({ review: null });
    ghWrite(env, (s) => {
      s.comments[7] = [{ user: { login: 'someone-else' }, body: `<!-- superflow-review verdict=APPROVE head=${sha} codex=yes -->` }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no review comment for head/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('3. a T3 task whose review had no Codex pass is refused where review.codex asks for it', () => {
    const { env } = withPr({ queue: QUEUE.replace('## a: First\n- tier: T1', '## a: First\n- tier: T3'), codex: 'no' });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/asks for a Codex pass/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('3. Codex unavailable passes as a single-family review', () => {
    const { env } = withPr({ queue: QUEUE.replace('## a: First\n- tier: T1', '## a: First\n- tier: T3'), codex: 'unavailable' });
    nb.merge('7', {}, ctx(env));
    assert.deepEqual([state(env).tasks.a.families, state(env).tasks.a.codex], [['claude'], 'unavailable']);
  });

  test('4. a PR head that does not contain the current night head is refused', () => {
    const { env } = withPr();
    pushCommit(env, `night/${DATE}`, { file: 'other.txt' });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/does not contain the night head/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('4. a task branch on the remote that is not the PR head is refused', () => {
    const { env, branch } = withPr();
    pushCommit(env, branch, { file: 'src/more.txt' });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/not the PR head/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('the queue must agree: a task whose dependency is not merged is refused', () => {
    const env = started();
    queueCli(env, 'set', 'b', 'running');
    setState(env, (s) => {
      s.tasks.a.status = 'deferred';
      s.tasks.a.reason = 'gate red twice';
    });
    const t = nb.task('b', ctx(env));
    assert.ok(t?.branch, 'task returns its branch');
    const sha = pushCommit(env, t.branch, { from: `night/${DATE}`, file: 'src/b.txt' });
    ghWrite(env, (s) => {
      s.prs.push({ number: 8, url: 'u8', baseRefName: `night/${DATE}`, headRefName: t.branch, headRefOid: sha, state: 'OPEN', files: [], diff: '' });
      s.statuses[sha] = [{ context: 'local-gate', state: 'success' }];
      s.comments[8] = [{ user: { login: 'dev-user' }, body: `<!-- superflow-review verdict=APPROVE head=${sha} codex=yes -->` }];
    });
    assert.throws(() => nb.merge('8', {}, ctx(env)), refusal(/depends on a, which is deferred/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('a PR already merged into the night branch while its task is still running is recorded without a second merge', () => {
    const { env, sha } = withPr();
    ghWrite(env, (s) => {
      s.prs[0].state = 'MERGED';
    });
    pushCommit(env, `night/${DATE}`, { file: 'after.txt' });
    const out = nb.merge('7', {}, ctx(env));
    assert.deepEqual([out.merged, out.recovered], [true, true]);
    assert.deepEqual(mergeCalls(env), []);
    assert.deepEqual([state(env).tasks.a.status, state(env).tasks.a.reviewedHead], ['merged', sha]);
  });

  test('a merge that gh only queues (a merge queue) is not recorded as merged', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.queueMerge = true;
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/^gh pr merge returned, but #7 is open, not merged \(a merge queue or a pending rule\); it is not recorded as merged/));
    assert.equal(mergeCalls(env).length, 1);
    assert.equal(state(env).tasks.a.status, 'running');
  });

  test('a merged PR whose task is already recorded is refused', () => {
    const { env } = withPr();
    nb.merge('7', {}, ctx(env));
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/is merged, not open/));
    assert.equal(mergeCalls(env).length, 1);
  });

  test('a recovered merge still needs the green gate and the APPROVE for its head', () => {
    const { env } = withPr({ review: 'CHANGES' });
    ghWrite(env, (s) => {
      s.prs[0].state = 'MERGED';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/says CHANGES/));
    assert.equal(state(env).tasks.a.status, 'running');
    assert.deepEqual(mergeCalls(env), []);
  });

  test('merge run from the task worktree reads the config of the main checkout, not the task branch', () => {
    const { env, sha, worktree } = withPr({ gate: null });
    ghWrite(env, (s) => {
      s.statuses[sha] = [{ context: 'ci/other', state: 'success' }];
    });
    const cfg = JSON.parse(fs.readFileSync(path.join(env.root, '.claude', 'workflow.json'), 'utf8'));
    fs.mkdirSync(path.join(worktree, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(worktree, '.claude', 'workflow.json'), JSON.stringify({ ...cfg, gate: { ...cfg.gate, statusContext: 'ci/other' } }));
    assert.throws(() => nb.merge('7', {}, ctx(env, { cwd: worktree })), refusal(/local-gate on [0-9a-f]{12} is missing/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('without a GitHub login no review comment counts', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.login = '';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/gave no GitHub login/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('without a live marker nothing is merged', () => {
    const { env } = withPr();
    assert.throws(() => nb.merge('7', {}, ctx(env, { now: START + 9 * HOUR })), refusal(/no armed night run/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('a marker that names the target as the night branch is refused', () => {
    const { env } = withPr();
    writeMarker(markerPath(env.root), { ...readMarker(markerPath(env.root), { now: NOW }), branch: 'dev' });
    ghWrite(env, (s) => {
      s.prs[0].baseRefName = 'dev';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/names dev as the night branch, which is the target, the integration or a protected branch/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('a PR of no task of this run is refused', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.prs[0].headRefName = 'someone/else';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no task of this run has branch someone\/else/));
    assert.deepEqual(mergeCalls(env), []);
  });

  test('a refused gh pr merge is a refusal and records nothing', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.failMerge = 'Head branch was modified';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/Head branch was modified/));
    assert.equal(state(env).tasks.a.status, 'running');
    assert.equal(mergeCalls(env).length, 1, 'the one merge call, refused by GitHub');
  });
});

describe('merge: marks and migrations (D21)', () => {
  const project = { riskPaths: { globs: ['src/auth/**'] }, guard: { ...PROJECT.guard, immutableOnceMerged: ['migrations/**'] } };
  test('risk paths and a destructive migration are recorded for the final PR', () => {
    const { env } = withPr({
      project,
      changes: {
        'src/auth/login.ts': 'export const login = 1;\n',
        'migrations/002_drop.sql': 'ALTER TABLE users DROP COLUMN nickname;\n',
        'migrations/003_add.sql': 'ALTER TABLE users ADD COLUMN age int;\n',
      },
    });
    const out = nb.merge('7', {}, ctx(env));
    assert.deepEqual(out.marks, ['risk path']);
    const e = state(env).tasks.a;
    assert.deepEqual(e.riskPaths, ['src/auth/login.ts']);
    assert.deepEqual(e.migrations, [
      { path: 'migrations/002_drop.sql', destructive: true },
      { path: 'migrations/003_add.sql', destructive: false },
    ]);
  });

  test('a PR squash-merged before its state was written keeps its own migrations: the range starts at the merge base, not the night head', () => {
    const drop = { 'migrations/002_drop.sql': 'ALTER TABLE users DROP COLUMN nickname;\n' };
    const { env } = withPr({ project, changes: drop });
    ghWrite(env, (s) => {
      s.prs[0].state = 'MERGED';
    });
    // Its own message: with the task commit's parent, tree and message, a commit made in the same
    // second would have the same id, and the range would be empty.
    pushFiles(env, `night/${DATE}`, `night/${DATE}`, drop, 'Squash merge of PR 7');
    const out = nb.merge('7', {}, ctx(env));
    assert.equal(out.recovered, true);
    assert.deepEqual(state(env).tasks.a.migrations, [{ path: 'migrations/002_drop.sql', destructive: true }]);
  });

  test('the added lines are read with fixed diff prefixes, whatever the user git config says', () => {
    const { env } = withPr({ project, changes: { 'migrations/002_drop.sql': 'ALTER TABLE users DROP COLUMN nickname;\n' } });
    git(env.root, 'config', 'diff.dstPrefix', 'new/');
    nb.merge('7', {}, ctx(env));
    assert.deepEqual(state(env).tasks.a.migrations, [{ path: 'migrations/002_drop.sql', destructive: true }]);
  });

  test('every migration of a T3 task is destructive', () => {
    assert.deepEqual(
      nb.migrationsOf({ config: { repoRoot: '/r', guard: { immutableOnceMerged: ['db/**'] } }, files: ['db/1.sql'], added: new Map(), tier: 'T3' }),
      [{ path: 'db/1.sql', destructive: true }],
    );
  });

  test('renaming a column or changing its type is destructive; adding one is not', () => {
    const lines = (t) => new Map([['db/1.sql', [{ line: 1, text: t }]]]);
    const of = (t) => {
      const m = nb.migrationsOf({ config: { repoRoot: '/r', guard: { immutableOnceMerged: ['db/**'] } }, files: ['db/1.sql'], added: lines(t), tier: 'T2' });
      assert.equal(m.length, 1);
      return m[0].destructive;
    };
    assert.equal(of('ALTER TABLE a RENAME COLUMN b TO c;'), true);
    assert.equal(of('ALTER TABLE a ALTER COLUMN b TYPE bigint;'), true);
    assert.equal(of('ALTER TABLE a RENAME TO b;'), true);
    assert.equal(of('DROP TABLE a;'), true);
    assert.equal(of('ALTER TABLE a ADD COLUMN b int;'), false);
    const split = new Map([['db/1.sql', [{ line: 1, text: 'ALTER TABLE users' }, { line: 2, text: '  DROP' }, { line: 3, text: '  COLUMN email;' }]]]);
    assert.equal(nb.migrationsOf({ config: { repoRoot: '/r', guard: { immutableOnceMerged: ['db/**'] } }, files: ['db/1.sql'], added: split, tier: 'T2' })[0].destructive, true, 'a statement split over lines');
  });

  test('a risk git cannot tell is marked "risk unknown", stored as unknown over an older false, with migrations unknown', () => {
    const { env } = withPr();
    setState(env, (s) => {
      s.tasks.a.risk = false;
    });
    const exec = failing(env, (file, args) => file === 'git' && args.includes('diff'));
    const out = nb.merge('7', {}, ctx(env, { exec }));
    assert.deepEqual(out.marks, ['risk unknown']);
    assert.deepEqual([state(env).tasks.a.risk, state(env).tasks.a.migrations], [null, null]);
    assert.match(nb.body(ctx(env)), /\| \*\*risk unknown\*\* a: First \| T1 \| [^|]+ \| unknown \| unknown \|/);
  });

  test('a risk already recorded for the task stays recorded when this merge finds none', () => {
    const { env } = withPr();
    setState(env, (s) => {
      s.tasks.a.risk = true;
    });
    nb.merge('7', {}, ctx(env));
    assert.equal(state(env).tasks.a.risk, true);
  });

  test('more than 100 changed files are all read: a risk path in file 101 is found', () => {
    const changes = {};
    for (let i = 0; i < 100; i++) changes[`src/plain/f${String(i).padStart(3, '0')}.txt`] = `${i}\n`;
    changes['src/zz/auth/login.ts'] = 'x\n';
    const { env } = withPr({ project: { riskPaths: { globs: ['src/zz/auth/**'] } }, changes });
    const out = nb.merge('7', {}, ctx(env));
    assert.deepEqual(out.marks, ['risk path']);
    assert.deepEqual(state(env).tasks.a.riskPaths, ['src/zz/auth/login.ts']);
  });

  test('more destructive forms: DROP without COLUMN, MySQL MODIFY, SQL Server ALTER COLUMN, ORM calls; defaults and indexes are not', () => {
    const of = (t, file = 'db/1.sql') =>
      nb.migrationsOf({ config: { repoRoot: '/r', guard: { immutableOnceMerged: ['db/**'] } }, files: [file], added: new Map([[file, [{ line: 1, text: t }]]]), tier: 'T2' })[0].destructive;
    assert.equal(of('ALTER TABLE users DROP nickname;'), true);
    assert.equal(of('RENAME TABLE users TO archived_users;'), true, 'MySQL RENAME TABLE');
    assert.equal(of('ALTER TABLE accounts RENAME balance TO old_balance;'), true, 'PostgreSQL RENAME without COLUMN');
    assert.equal(of('ALTER TABLE accounts ALTER balance TYPE integer USING balance::integer;'), true, 'PostgreSQL ALTER without COLUMN');
    assert.equal(of('ALTER TABLE IF EXISTS ONLY users DROP nickname;'), true, 'IF EXISTS and ONLY before the name');
    assert.equal(of('ALTER TABLE accounts ALTER balance SET DEFAULT 0;'), false, 'a default without COLUMN');
    assert.equal(of('ALTER TABLE accounts RENAME CONSTRAINT a_check TO b_check;'), false, 'a renamed constraint');
    assert.equal(of('ALTER TABLE users MODIFY age bigint;'), true);
    assert.equal(of('ALTER TABLE users ALTER COLUMN age bigint;'), true);
    assert.equal(of("table.dropColumn('nickname')", 'db/2.js'), true);
    assert.equal(of('remove_column :users, :nickname', 'db/3.rb'), true);
    assert.equal(of("migrations.RemoveField(model_name='user', name='nickname')", 'db/4.py'), true);
    assert.equal(of('ALTER TABLE users DROP CONSTRAINT users_age_check;'), false);
    assert.equal(of('ALTER TABLE users ALTER COLUMN age SET DEFAULT 0;'), false);
    assert.equal(of('ALTER TABLE users DROP\n  CONSTRAINT users_age_check;'), false, 'a constraint on the next line');
    assert.equal(of('ALTER TABLE users ALTER COLUMN age\n    SET DEFAULT 0;'), false, 'a default on the next line');
    assert.equal(of('CREATE INDEX users_age ON users (age);'), false);
  });
});

describe('review line', () => {
  const sha = 'a'.repeat(40);
  const line = (v, h = sha, cx = 'yes') => `<!-- superflow-review verdict=${v} head=${h} codex=${cx} -->`;
  test('the latest line for the head wins, other heads and other accounts are ignored', () => {
    const comments = [
      { user: { login: 'me' }, body: line('CHANGES') },
      { user: { login: 'me' }, body: line('APPROVE', 'b'.repeat(40)) },
      { user: { login: 'other' }, body: line('CHANGES') },
      { user: { login: 'me' }, body: `text\n${line('APPROVE', sha.slice(0, 12), 'unavailable')}` },
    ];
    assert.deepEqual(nb.latestReview(comments, sha, 'me'), { verdict: 'APPROVE', head: sha.slice(0, 12), codex: 'unavailable' });
  });
  test('a malformed line is ignored and does not hide an earlier valid one', () => {
    const comments = [
      { user: { login: 'me' }, body: line('APPROVE') },
      { user: { login: 'me' }, body: `<!-- superflow-review verdict=OK head=${sha} codex=yes -->` },
      { user: { login: 'me' }, body: `<!-- superflow-review verdict=CHANGES head=${sha} codex=maybe -->` },
    ];
    assert.deepEqual(nb.latestReview(comments, sha, 'me'), { verdict: 'APPROVE', head: sha, codex: 'yes' });
  });
  test('Codex is asked for T3, and for T2 with a risk path or an unknown risk; never when disabled', () => {
    const config = { review: { codex: { enabled: true, T2risk: {}, T3: {} } } };
    assert.equal(nb.codexRequired(config, 'T3', false), true);
    assert.equal(nb.codexRequired(config, 'T2', true), true);
    assert.equal(nb.codexRequired(config, 'T2', undefined), true);
    assert.equal(nb.codexRequired(config, 'T2', false), false);
    assert.equal(nb.codexRequired(config, 'T1', true), false);
    assert.equal(nb.codexRequired({ review: { codex: { enabled: false, T3: {} } } }, 'T3', true), false);
  });
  test('paginated comment pages parse into one list, brackets inside bodies included', () => {
    assert.deepEqual(nb.parseJsonSequence('[{"body":"a ][ b"}]\n[{"body":"c"}]').flat(), [{ body: 'a ][ b' }, { body: 'c' }]);
  });
});

// ---------------------------------------------------------------------------

/** A started run with task a merged into the night branch (one commit) and b deferred. */
function finished({ night = {}, project = {} } = {}) {
  const env = started({ night, project });
  const sha = pushCommit(env, `night/${DATE}`, { file: 'src/a.txt' });
  setState(env, (s) => {
    Object.assign(s.tasks.a, { status: 'merged', pr: 'https://github.example.test/owner/repo/pull/7', risk: false, verdict: 'APPROVE', codex: 'yes', families: ['claude', 'codex'], migrations: [], proof: 'unit tests' });
    Object.assign(s.tasks.b, { status: 'deferred', reason: 'gate red twice', category: 'gate' });
  });
  return { env, sha };
}

function gateSpy(code = 0) {
  const calls = [];
  const fn = async (args, deps) => {
    calls.push({ args, cwd: deps.cwd, head: git(deps.cwd, 'rev-parse', 'HEAD').trim() });
    return code;
  };
  fn.calls = calls;
  return fn;
}

describe('finish (criterion 21, safety)', () => {
  test('target not moved: no merge, the T3 gate with --post-status on the night head, one ready PR, marker released', async () => {
    const { env, sha } = finished();
    const runGate = gateSpy(0);
    const out = await nb.finish(ctx(env, { runGate }));
    assert.equal(remoteHead(env, `night/${DATE}`), sha);
    assert.deepEqual(runGate.calls.map((c) => [c.args, c.head]), [[{ tier: 'T3', base: 'origin/dev', postStatus: true }, sha]]);
    const creates = ghCalls(env).filter((a) => a[0] === 'pr' && a[1] === 'create');
    assert.equal(creates.length, 1);
    assert.deepEqual(creates[0].slice(0, 6), ['pr', 'create', '--base', 'dev', '--head', `night/${DATE}`]);
    assert.equal(creates[0].includes('--draft'), false);
    assert.equal(ghRead(env).prs[0].isDraft, false);
    assert.deepEqual(mergeCalls(env), []);
    assert.equal(fs.existsSync(markerPath(env.root)), false);
    assert.deepEqual([out.finalPr.draft, state(env).finish.done], [false, true]);
    assert.equal(typeof state(env).lastFullGateSeconds, 'number');
  });

  test('a pull request from a fork with the night branch name is never taken as the final one', async () => {
    const { env } = finished();
    ghWrite(env, (s) => {
      s.prs.push({ number: 50, url: 'https://github.example.test/owner/repo/pull/50', baseRefName: 'dev', headRefName: `night/${DATE}`, isCrossRepository: true, state: 'OPEN', isDraft: true, title: 'Fork', body: 'from a fork' });
    });
    const out = await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    assert.equal(ghCalls(env).filter((a) => a[0] === 'pr' && a[1] === 'create').length, 1);
    assert.deepEqual(ghCalls(env).filter((a) => a[0] === 'pr' && (a[1] === 'edit' || a[1] === 'ready') && a[2] === '50'), []);
    const fork = ghRead(env).prs.find((p) => p.number === 50);
    assert.deepEqual([fork.body, fork.isDraft, fork.title], ['from a fork', true, 'Fork']);
    assert.notEqual(out.finalPr.number, 50);
  });

  test('a night branch moved on the remote during the gate gets no pull request, and the next finish gates the new head', async () => {
    const { env, sha } = finished();
    let late = null;
    const runGate = async () => {
      late = pushCommit(env, `night/${DATE}`, { file: 'late.txt' });
      return 0;
    };
    const err = await nb.finish(ctx(env, { runGate })).then(() => null, (e) => e);
    assert.ok(refusal(new RegExp(`^night/${DATE} moved on origin during finish \\(${sha.slice(0, 7)} was gated, ${late.slice(0, 7)} is there now\\); run finish again$`))(err), String(err));
    assert.deepEqual(ghCalls(env).filter((a) => a[0] === 'pr' && a[1] === 'create'), []);
    assert.equal(fs.existsSync(markerPath(env.root)), true, 'the marker is not released');
    assert.notEqual(state(env).finish.done, true);
    const again = gateSpy(0);
    await nb.finish(ctx(env, { runGate: again }));
    assert.deepEqual(again.calls.map((c) => c.head), [late]);
    assert.equal(ghCalls(env).filter((a) => a[0] === 'pr' && a[1] === 'create').length, 1);
  });

  test('finish refuses a recorded night branch that is the target, the integration or a protected branch', async () => {
    // [night branch, recorded target]: a protected branch, the integration branch, and the recorded target of the run.
    for (const [branch, target] of [['main', 'dev'], ['dev', 'dev'], ['release/2', 'release/2']]) {
      const { env } = finished();
      writeMarker(markerPath(env.root), { ...readMarker(markerPath(env.root), { now: NOW }), branch, target });
      setState(env, (s) => {
        s.nightBranch = branch;
        s.target = target;
      });
      const runGate = gateSpy(0);
      await assert.rejects(nb.finish(ctx(env, { runGate })), refusal(new RegExp(`^${branch} is the target, the integration or a protected branch; finish never writes to it`)));
      assert.deepEqual(runGate.calls, []);
      assert.deepEqual(ghCalls(env).filter((a) => a[0] === 'pr'), []);
    }
  });

  test('a moved target is merged into the night branch with a merge commit, never rebased', async () => {
    const { env, sha } = finished();
    const moved = pushCommit(env, 'dev', { file: 'dev.txt' });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const head = remoteHead(env, `night/${DATE}`);
    assert.deepEqual(git(env.bare, 'rev-list', '--parents', '-n', '1', head).trim().split(' ').slice(1), [sha, moved]);
    assert.deepEqual(state(env).finish.target, { moved: true, merged: true, conflict: false });
    assert.equal(remoteHead(env, 'dev'), moved, 'the target is never written');
  });

  test('a failed target merge that is no conflict is an error, not recorded as a conflict', async () => {
    const { env, sha } = finished();
    pushCommit(env, 'dev', { file: 'dev.txt' });
    const exec = failing(env, (file, args) => file === 'git' && args[0] === 'merge' && args.includes('--no-ff'), 'Committer identity unknown');
    await assert.rejects(nb.finish(ctx(env, { exec, runGate: gateSpy(0) })), (err) => err instanceof nb.NightError && err.code === 2 && /merging dev into night\/2026-12-11 failed: Committer identity unknown/.test(err.message));
    assert.equal(state(env).finish?.target, undefined);
    assert.equal(remoteHead(env, `night/${DATE}`), sha);
    assert.deepEqual(ghCalls(env).filter((a) => a[1] === 'create'), []);
  });

  test('a rejected push of the target merge is an error and leaves the night branch as it was', async () => {
    const { env, sha } = finished();
    pushCommit(env, 'dev', { file: 'dev.txt' });
    const exec = failing(env, (file, args) => file === 'git' && args[0] === 'push', 'pre-receive hook declined');
    await assert.rejects(nb.finish(ctx(env, { exec, runGate: gateSpy(0) })), /could not push the merge of dev into night\/2026-12-11: pre-receive hook declined/);
    assert.equal(remoteHead(env, `night/${DATE}`), sha);
  });

  test('a resumed finish keeps the record of a target merge it already pushed', async () => {
    const { env } = finished();
    pushCommit(env, 'dev', { file: 'dev.txt' });
    await assert.rejects(nb.finish(ctx(env, { runGate: gateSpy(0), release: () => { throw new Error('stopped before the release'); } })));
    fs.rmSync(markerPath(env.root), { force: true });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    assert.deepEqual(state(env).finish.target, { moved: true, merged: true, conflict: false });
  });

  test('a conflict with the target is aborted, nothing is resolved or pushed, and the PR is a draft', async () => {
    const { env, sha } = finished();
    pushCommit(env, 'dev', { file: 'src/a.txt', text: 'dev side\n' });
    const runGate = gateSpy(0);
    await nb.finish(ctx(env, { runGate }));
    assert.equal(remoteHead(env, `night/${DATE}`), sha);
    assert.equal(runGate.calls[0].head, sha);
    assert.deepEqual(state(env).finish.target, { moved: true, merged: false, conflict: true });
    assert.equal(ghRead(env).prs[0].isDraft, true);
    assert.match(ghRead(env).prs[0].body, /conflicted: the merge was aborted and nothing was resolved/);
  });

  test('a red gate makes the PR a draft', async () => {
    const { env } = finished();
    await nb.finish(ctx(env, { runGate: gateSpy(1) }));
    assert.equal(ghRead(env).prs[0].isDraft, true);
    assert.equal(state(env).finish.gate.result, 'failure');
    assert.equal(state(env).lastFullGateSeconds, undefined, 'a failed gate sets no window time');
  });

  test('without draft PRs in the repository a held PR says not to merge it, and loses that title once green', async () => {
    const { env } = finished();
    ghWrite(env, (s) => {
      s.noDraft = true;
    });
    const out = await nb.finish(ctx(env, { runGate: gateSpy(1) }));
    const creates = ghCalls(env).filter((a) => a[1] === 'create');
    assert.equal(creates.length, 2);
    assert.equal(creates[1].includes('--draft'), false);
    assert.deepEqual([ghRead(env).prs[0].title, ghRead(env).prs[0].isDraft], [`Do not merge: Night run night/${DATE}`, false]);
    assert.deepEqual([out.finalPr.draft, out.finalPr.held], [false, true]);
  });

  test('without draft PRs a ready final PR that turns red gets the do-not-merge title; a green one gets its title back', async () => {
    const red = finished().env;
    ghWrite(red, (s) => {
      s.noDraft = true;
      s.prs.push({ number: 50, url: 'u50', baseRefName: 'dev', headRefName: `night/${DATE}`, state: 'OPEN', isDraft: false, title: `Night run night/${DATE}` });
    });
    await nb.finish(ctx(red, { runGate: gateSpy(1) }));
    assert.equal(ghRead(red).prs[0].title, `Do not merge: Night run night/${DATE}`);
    assert.equal(state(red).finalPr.held, true);
    const green = finished().env;
    ghWrite(green, (s) => {
      s.noDraft = true;
      s.prs.push({ number: 50, url: 'u50', baseRefName: 'dev', headRefName: `night/${DATE}`, state: 'OPEN', isDraft: false, title: `Do not merge: Night run night/${DATE}` });
    });
    await nb.finish(ctx(green, { runGate: gateSpy(0) }));
    assert.equal(ghRead(green).prs[0].title, `Night run night/${DATE}`);
  });

  test('a ready final PR that turns red and cannot become a draft for another reason is held by its title', async () => {
    const { env } = finished();
    ghWrite(env, (s) => {
      s.prs.push({ number: 50, url: 'u50', baseRefName: 'dev', headRefName: `night/${DATE}`, state: 'OPEN', isDraft: false, title: `Night run night/${DATE}` });
    });
    const exec = failing(env, (file, args) => file === 'gh' && args[1] === 'ready', 'HTTP 502: Bad Gateway');
    const out = await nb.finish(ctx(env, { exec, runGate: gateSpy(1) }));
    assert.equal(ghRead(env).prs[0].title, `Do not merge: Night run night/${DATE}`);
    assert.deepEqual([out.finalPr.draft, out.finalPr.held], [false, true]);
  });

  test('a draft create that fails for another reason is not retried as a ready PR', async () => {
    const { env } = finished();
    const base = execFor(env);
    const exec = (file, args, opts) => {
      if (file === 'gh' && args[1] === 'create') {
        const err = new Error(`Command failed: gh ${args.join(' ')}`);
        err.stderr = '';
        throw err;
      }
      return base(file, args, opts);
    };
    await assert.rejects(nb.finish(ctx(env, { exec, runGate: gateSpy(1) })), /Command failed: gh pr create .*--draft/);
    assert.deepEqual(ghRead(env).prs, []);
  });

  test('a fresh marker of a later run without a branch is not released by finish', async () => {
    const { env } = finished();
    writeMarker(markerPath(env.root), buildMarker({ runId: 'run-2', start: NOW, end: NOW + 8 * HOUR }));
    const released = [];
    await nb.finish(ctx(env, { runGate: gateSpy(0), release: (c, runId) => released.push(runId) }));
    assert.deepEqual(released, []);
    assert.equal(readMarker(markerPath(env.root), { now: NOW }).runId, 'run-2');
    assert.equal(state(env).finish.done, true);
  });

  test('worktree.setup gets the finish worktree path quoted, so a path with spaces works', async () => {
    const root = '.claude/work trees';
    const setup = "node -e \"require('fs').writeFileSync(require('path').join(process.argv[1], '..', 'setup-path.txt'), process.argv[1])\" {path}";
    const { env } = finished({ project: { worktree: { ...PROJECT.worktree, root, setup } } });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const dir = path.join(env.root, root, `night-finish-night-${DATE}`);
    assert.equal(path.resolve(fs.readFileSync(path.join(env.root, root, 'setup-path.txt'), 'utf8')), path.resolve(dir));
  });

  test('a {path} the command already quotes is not quoted twice', async () => {
    const root = '.claude/work trees';
    const setup = "node -e \"require('fs').writeFileSync(require('path').join(process.argv[1], '..', 'setup-path.txt'), process.argv[1])\" \"{path}\"";
    const { env } = finished({ project: { worktree: { ...PROJECT.worktree, root, setup } } });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const dir = path.join(env.root, root, `night-finish-night-${DATE}`);
    assert.equal(path.resolve(fs.readFileSync(path.join(env.root, root, 'setup-path.txt'), 'utf8')), path.resolve(dir));
  });

  for (const how of ['merged with a merge commit', 'squash-merged', 'merged and its branch deleted', 'closed unmerged']) {
    test(`a finish stopped before its release, whose final PR a human then ${how}, only releases: no gate, no second PR`, async () => {
      const { env } = finished();
      await assert.rejects(nb.finish(ctx(env, { runGate: gateSpy(0), release: () => { throw new Error('stopped before the release'); } })));
      const pr = state(env).finalPr;
      ghWrite(env, (s) => {
        s.prs.find((p) => p.number === pr.number).state = how === 'closed unmerged' ? 'CLOSED' : 'MERGED';
      });
      if (how === 'merged with a merge commit') git(env.bare, 'update-ref', 'refs/heads/dev', remoteHead(env, `night/${DATE}`));
      if (how === 'squash-merged') pushCommit(env, 'dev', { file: 'src/a.txt' });
      if (how === 'merged and its branch deleted') git(env.bare, 'update-ref', '-d', `refs/heads/night/${DATE}`);
      const runGate = gateSpy(0);
      const out = await nb.finish(ctx(env, { runGate }));
      assert.deepEqual(runGate.calls, []);
      assert.equal(ghCalls(env).filter((a) => a[0] === 'pr' && a[1] === 'create').length, 1);
      assert.deepEqual([out.finalPr.number, out.finalPr.state, state(env).finish.done], [pr.number, how === 'closed unmerged' ? 'closed' : 'merged', true]);
      assert.equal(fs.existsSync(markerPath(env.root)), false, 'the marker is released');
    });
  }

  test('night.finalPr draft makes it a draft even when green', async () => {
    const { env } = finished({ night: { finalPr: 'draft' } });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    assert.equal(ghRead(env).prs[0].isDraft, true);
  });

  test('an open final PR is updated, never a second one; its draft state follows the gate', async () => {
    const { env } = finished();
    ghWrite(env, (s) => {
      s.prs.push({ number: 50, url: 'https://github.example.test/owner/repo/pull/50', baseRefName: 'dev', headRefName: `night/${DATE}`, state: 'OPEN', isDraft: true, body: 'old' });
    });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const calls = ghCalls(env);
    assert.equal(calls.filter((a) => a[1] === 'create').length, 0);
    assert.deepEqual(calls.filter((a) => a[1] === 'edit').map((a) => a.slice(0, 3)), [['pr', 'edit', '50']]);
    assert.deepEqual(calls.filter((a) => a[1] === 'ready'), [['pr', 'ready', '50']]);
    assert.equal(ghRead(env).prs.find((p) => p.number === 50).isDraft, false);
    assert.notEqual(ghRead(env).prs.find((p) => p.number === 50).body, 'old');
  });

  test('a ready final PR goes back to draft when the gate turns red', async () => {
    const { env } = finished();
    ghWrite(env, (s) => {
      s.prs.push({ number: 50, url: 'u50', baseRefName: 'dev', headRefName: `night/${DATE}`, state: 'OPEN', isDraft: false });
    });
    await nb.finish(ctx(env, { runGate: gateSpy(1) }));
    assert.deepEqual(ghCalls(env).filter((a) => a[1] === 'ready'), [['pr', 'ready', '50', '--undo']]);
  });

  test('an unfinished finish is completed by the next call on the same branch, after the marker is gone', async () => {
    const { env } = finished();
    const release = () => {
      throw new Error('stopped before the release');
    };
    await assert.rejects(nb.finish(ctx(env, { runGate: gateSpy(0), release })));
    assert.equal(state(env).finish.done, undefined);
    fs.rmSync(markerPath(env.root), { force: true });
    const runGate = gateSpy(0);
    const out = await nb.finish(ctx(env, { runGate }));
    assert.equal(runGate.calls.length, 0, 'the gate already ran on this head');
    assert.equal(ghCalls(env).filter((a) => a[1] === 'create').length, 1);
    assert.equal(out.done, true);
    assert.equal(state(env).finish.done, true);
  });

  test('a night with nothing merged runs no gate, opens no pull request and still releases the marker', async () => {
    const env = started();
    setState(env, (s) => {
      Object.assign(s.tasks.a, { status: 'deferred', reason: 'gate red twice', category: 'gate' });
      Object.assign(s.tasks.b, { status: 'deferred', reason: 'depends on a', category: 'dependency' });
    });
    const runGate = gateSpy(0);
    const out = await nb.finish(ctx(env, { runGate }));
    assert.equal(runGate.calls.length, 0);
    assert.deepEqual(ghCalls(env).filter((a) => a[0] === 'pr' && ['create', 'edit', 'ready', 'merge'].includes(a[1])), []);
    assert.equal(fs.existsSync(markerPath(env.root)), false);
    assert.deepEqual([out.done, out.empty, out.finalPr], [true, true, null]);
    assert.deepEqual(state(env).finish, { empty: true, released: true, done: true });
    const text = nb.body(ctx(env));
    assert.match(text, /## Result\n\nNothing was merged into `night\/2026-12-11`, so finish ran no gate and opened no pull request\./);
    assert.doesNotMatch(text, /## Gate|Merge this pull request/);
  });

  test('a finish worktree left with changes is kept and refused; a clean one is replaced', async () => {
    const { env } = finished();
    const dir = path.join(env.root, PROJECT.worktree?.root ?? '.claude/worktrees', `night-finish-night-${DATE}`);
    git(env.root, 'fetch', '-q', 'origin');
    git(env.root, 'worktree', 'add', '-q', '--detach', dir, `origin/night/${DATE}`);
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'by hand\n');
    await assert.rejects(nb.finish(ctx(env, { runGate: gateSpy(0) })), refusal(/has changes or submodules; look at it and remove it by hand/));
    assert.equal(fs.readFileSync(path.join(dir, 'notes.txt'), 'utf8'), 'by hand\n');
    assert.deepEqual(ghCalls(env).filter((a) => a[1] === 'create'), []);
    fs.rmSync(path.join(dir, 'notes.txt'));
    const out = await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    assert.equal(out.done, true);
    assert.equal(ghCalls(env).filter((a) => a[1] === 'create').length, 1);
  });

  test('a finish that outlived its marker leaves the marker of a newer run alone', async () => {
    const { env } = finished();
    const newer = { ...buildMarker({ runId: 'run-2', start: NOW, end: NOW + 8 * HOUR }) };
    const runGate = async () => {
      writeMarker(markerPath(env.root), newer);
      return 0;
    };
    // The real release (night-lock.mjs), not the test stub.
    const out = await nb.finish(ctx(env, { runGate, release: undefined }));
    assert.equal(out.done, true);
    assert.equal(readMarker(markerPath(env.root), { now: NOW }).runId, 'run-2');
  });

  test('a finish that outlived its run never writes over the state of the run started after it', async () => {
    const { env } = finished();
    const runGate = async () => {
      setState(env, (s) => {
        s.nightBranch = 'night/2026-12-12';
        delete s.finish;
      });
      return 0;
    };
    await assert.rejects(nb.finish(ctx(env, { runGate })), refusal(/the run state now belongs to night\/2026-12-12/));
    assert.equal(state(env).nightBranch, 'night/2026-12-12');
    assert.equal(state(env).finish, undefined);
    assert.deepEqual(ghCalls(env).filter((a) => a[1] === 'create'), []);
    assert.equal(fs.existsSync(markerPath(env.root)), true, 'the marker is not released');
  });

  test('a finished run is not finished twice', async () => {
    const { env } = finished();
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const before = ghCalls(env).length;
    const out = await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    assert.equal(out.already, true);
    assert.equal(ghCalls(env).length, before);
  });

  test('the finish worktree is removed and the main checkout is untouched', async () => {
    const { env } = finished();
    const branch = git(env.root, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    assert.equal(git(env.root, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length, 1);
    assert.equal(git(env.root, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), branch);
  });
});

describe('finish with fake gh on PATH (criterion 21, safety)', { skip: process.platform === 'win32' && 'a script named gh runs only on POSIX' }, () => {
  test('the CLI records one pr create against the target and never pr merge', () => {
    const { env } = finished({ project: { gate: { statusContext: 'local-gate', steps: [] } } });
    // Its own TMPDIR, so the real gate takes its own gate lock, not one another test file holds.
    const r = spawnSync(process.execPath, [SCRIPT, 'finish'], {
      cwd: env.root,
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: tmp('superflow-tmp-'), PATH: `${FAKE_GH_DIR}${path.delimiter}${process.env.PATH}`, FAKE_GH_STATE: env.ghState, FAKE_GH_LOG: env.ghLog },
    });
    assert.equal(r.status, 0, r.stderr);
    const calls = ghCalls(env);
    assert.equal(calls.filter((a) => a[0] === 'pr' && a[1] === 'create' && a.includes('dev')).length, 1);
    assert.deepEqual(calls.filter((a) => a[1] === 'merge'), []);
  });
});

// ---------------------------------------------------------------------------

describe('body (criterion 23)', () => {
  const tasks = [
    { id: 'a', title: 'Plain', tier: 'T1', specTier: 'none', dependsOn: [] },
    { id: 'b', title: 'Risky', tier: 'T2', specTier: 'T2', dependsOn: [] },
    { id: 'c', title: 'Big', tier: 'T3', specTier: 'T3', dependsOn: [] },
    { id: 'd', title: 'Later', tier: 'T1', specTier: 'none', dependsOn: ['c'] },
    { id: 'e', title: 'Never', tier: 'T1', specTier: 'none', dependsOn: [] },
  ];
  const st = {
    finish: { target: { moved: true, merged: false, conflict: true }, gate: { head: 'f'.repeat(40), result: 'failure' } },
    tasks: {
      a: { status: 'merged', pr: 'pr/1', risk: false, verdict: 'APPROVE', codex: 'yes', migrations: [], proof: 'unit tests' },
      b: { status: 'merged', pr: 'pr/2', risk: true, riskPaths: ['src/auth/x.ts'], verdict: 'APPROVE', codex: 'unavailable', migrations: [{ path: 'db/1.sql', destructive: true }], proof: 'e2e' },
      c: { status: 'merged', pr: 'pr/3', risk: false, verdict: 'APPROVE', codex: 'yes', migrations: [] },
      d: { status: 'deferred', reason: 'depends on c', pr: 'pr/4' },
      e: { status: 'pending' },
    },
  };
  const text = nb.renderBody({ tasks, state: st, night: 'night/2026-12-11', target: 'dev' });
  const rows = text.split('\n').filter((l) => /^\| \*\*|^\| [a-z]:/.test(l));

  test('T3 and risk rows come first, then the rest in queue order', () => {
    assert.deepEqual(rows.map((r) => r.split(' | ')[0]), ['| **risk path** b: Risky', '| **T3** c: Big', '| a: Plain']);
  });
  test('each row has tier, PR, risk paths, migrations, review and proof', () => {
    assert.equal(rows[0], '| **risk path** b: Risky | T2 | pr/2 | `src/auth/x.ts` | `db/1.sql` (destructive) | APPROVE (single-family review, Codex unavailable) | e2e |');
    assert.equal(rows[2], '| a: Plain | T1 | pr/1 | none | none | APPROVE (Claude and Codex) | unit tests |');
  });
  test('deferred tasks carry their reasons; tasks never merged are listed', () => {
    assert.match(text, /## Deferred\n\n- d: depends on c \(pr\/4\)\n/);
    assert.match(text, /## Not merged\n\n- e: pending\n/);
  });
  test('the gate result and the target conflict are stated, and the manual check list names them', () => {
    assert.match(text, /Full gate \(T3\) on `ffffffffffff`: failed, status posted\./);
    assert.match(text, /- \[ \] Merge `dev` into `night\/2026-12-11` by hand and resolve the conflict/);
    assert.match(text, /- \[ \] Fix the red gate before you merge\./);
    assert.match(text, /- \[ \] Read b \(risk path\) line by line\./);
    assert.match(text, /- \[ \] Read c \(T3\) line by line\./);
    assert.match(text, /- \[ \] Check the destructive migration `db\/1.sql` \(b\)/);
    assert.match(text, /- \[ \] Merge this pull request into `dev` yourself/);
  });
  test('no em or en dash', () => {
    assert.match(text, /## Tasks/);
    assert.equal(/[\u2013\u2014]/.test(text), false);
  });
  test('the CLI prints the same body the final PR gets', async () => {
    const { env } = finished();
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const printed = nb.body(ctx(env));
    assert.equal(printed, ghRead(env).prs[0].body);
  });
});

describe('window (D22)', () => {
  test('with no known gate time a task starts only while 30 minutes are left', () => {
    const env = started();
    assert.deepEqual(nb.windowCheck(ctx(env, { now: START + 8 * HOUR - 30 * 60000 })), { start: true, leftMinutes: 30, needMinutes: 30, lastFullGateSeconds: null });
    assert.equal(nb.windowCheck(ctx(env, { now: START + 8 * HOUR - 29 * 60000 })).start, false);
  });
  test('with a known gate time it needs that time plus 15 minutes, read from the newest state that has one', () => {
    const env = started();
    const dir = path.join(env.root, 'queue');
    fs.writeFileSync(path.join(dir, 'night-state.abcd1234.json'), JSON.stringify({ lastFullGateSeconds: 3000 }));
    const old = new Date(Date.now() - HOUR);
    fs.utimesSync(path.join(dir, 'night-state.abcd1234.json'), old, old);
    assert.equal(nb.windowCheck(ctx(env)).needMinutes, 65);
    setState(env, (s) => {
      s.lastFullGateSeconds = 601;
    });
    assert.equal(nb.windowCheck(ctx(env)).needMinutes, 26);
  });
});
