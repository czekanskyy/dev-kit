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
    assert.equal(nb.task('b', ctx(env)).base, later);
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
function withPr({ project = {}, queue, review = 'APPROVE', codex = 'yes', gate = 'success', files, diff } = {}) {
  const env = started({ project, queue });
  queueCli(env, 'set', 'a', 'running');
  const t = nb.task('a', ctx(env));
  assert.ok(t?.branch, 'task returns its branch');
  const sha = pushCommit(env, t.branch, { from: `night/${DATE}`, file: 'src/a.txt' });
  ghWrite(env, (s) => {
    s.prs.push({
      number: 7,
      url: 'https://github.example.test/owner/repo/pull/7',
      baseRefName: `night/${DATE}`,
      headRefName: t.branch,
      headRefOid: sha,
      state: 'OPEN',
      isDraft: false,
      files: (files ?? ['src/a.txt']).map((p) => ({ path: p })),
      diff: diff ?? 'diff --git a/src/a.txt b/src/a.txt\n+++ b/src/a.txt\n@@ -0,0 +1 @@\n+a\n',
    });
    if (gate) s.statuses[sha] = [{ context: 'local-gate', state: gate }];
    if (review) s.comments[7] = [{ user: { login: 'dev-user' }, body: `Verdict: ${review}\n<!-- superflow-review verdict=${review} head=${sha} codex=${codex} -->`, created_at: '2026-12-11T23:00:00Z' }];
  });
  return { env, sha, branch: t.branch };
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
  });

  test('2. a green gate on an older commit does not count', () => {
    const { env, sha } = withPr({ gate: null });
    ghWrite(env, (s) => {
      s.statuses['0'.repeat(40)] = [{ context: 'local-gate', state: 'success' }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(new RegExp(`${sha.slice(0, 12)} is missing`)));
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
  });

  test('3. an APPROVE for an older head does not count', () => {
    const { env } = withPr({ review: null });
    ghWrite(env, (s) => {
      s.comments[7] = [{ user: { login: 'dev-user' }, body: `<!-- superflow-review verdict=APPROVE head=${'1'.repeat(40)} codex=yes -->` }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no review comment for head/));
  });

  test('3. an APPROVE line posted by another account does not count', () => {
    const { env, sha } = withPr({ review: null });
    ghWrite(env, (s) => {
      s.comments[7] = [{ user: { login: 'someone-else' }, body: `<!-- superflow-review verdict=APPROVE head=${sha} codex=yes -->` }];
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no review comment for head/));
  });

  test('3. a T3 task whose review had no Codex pass is refused where review.codex asks for it', () => {
    const { env } = withPr({ queue: QUEUE.replace('## a: First\n- tier: T1', '## a: First\n- tier: T3'), codex: 'no' });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/asks for a Codex pass/));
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
  });

  test('a PR of no task of this run is refused', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.prs[0].headRefName = 'someone/else';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/no task of this run has branch someone\/else/));
  });

  test('a refused gh pr merge is a refusal and records nothing', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      s.failMerge = 'Head branch was modified';
    });
    assert.throws(() => nb.merge('7', {}, ctx(env)), refusal(/Head branch was modified/));
    assert.equal(state(env).tasks.a.status, 'running');
  });
});

describe('merge: marks and migrations (D21)', () => {
  const project = { riskPaths: { globs: ['src/auth/**'] }, guard: { ...PROJECT.guard, immutableOnceMerged: ['migrations/**'] } };
  test('risk paths and a destructive migration are recorded for the final PR', () => {
    const { env } = withPr({
      project,
      files: ['src/auth/login.ts', 'migrations/002_drop.sql', 'migrations/003_add.sql'],
      diff: [
        'diff --git a/migrations/002_drop.sql b/migrations/002_drop.sql',
        '+++ b/migrations/002_drop.sql',
        '@@ -0,0 +1 @@',
        '+ALTER TABLE users DROP COLUMN nickname;',
        'diff --git a/migrations/003_add.sql b/migrations/003_add.sql',
        '+++ b/migrations/003_add.sql',
        '@@ -0,0 +1 @@',
        '+ALTER TABLE users ADD COLUMN age int;',
        '',
      ].join('\n'),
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
  });

  test('a risk the PR diff cannot tell is marked "risk unknown"', () => {
    const { env } = withPr();
    ghWrite(env, (s) => {
      delete s.prs[0].diff;
      s.prs[0].files = undefined;
    });
    const out = nb.merge('7', {}, ctx(env));
    assert.deepEqual(out.marks, ['risk unknown']);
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
  });

  test('a moved target is merged into the night branch with a merge commit, never rebased', async () => {
    const { env, sha } = finished();
    const moved = pushCommit(env, 'dev', { file: 'dev.txt' });
    await nb.finish(ctx(env, { runGate: gateSpy(0) }));
    const head = remoteHead(env, `night/${DATE}`);
    assert.deepEqual(git(env.bare, 'rev-list', '--parents', '-n', '1', head).trim().split(' ').slice(1), [sha, moved]);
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
  });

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
