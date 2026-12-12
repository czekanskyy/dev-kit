import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PROJECT, configFor, fakeRepo, write } from './helpers.mjs';
import {
  applySet,
  decideUsage,
  emptyState,
  mergeEligibility,
  nextTask,
  nightTier,
  parseQueue,
  summarize,
  heartbeatBlocks,
  stateForQueue,
  validateQueue,
  withSpecTiers,
} from '../scripts/queue.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'queue.mjs');
const LIMITS = { lowerEffortAt: 75, warnAt: 90, stopAt: 95, nightWindowPauseAt: 90 };

const ACCEPTED_SPEC = '# S\n\nTier: T2. Status: accepted (no task started).\n\n## Decisions\n| # | Q | Status | Choice |\n|---|---|---|---|\n| D1 | x | Decided | y |\n';
const MIGRATION_LINK = 'https://github.com/czekanskyy/superflow/blob/main/MIGRATION.md#removed-keys-and-queue-fields';

function repoWith(specs = {}) {
  const root = fakeRepo('superflow-queue-');
  write(root, 'specs/ok.md', ACCEPTED_SPEC);
  for (const [name, text] of Object.entries(specs)) write(root, `specs/${name}.md`, text);
  return root;
}

// Builds one queue block. `extra` is "key: value" lines overriding the defaults; a value of "-" drops the key.
function task(id, extra = '') {
  const base = { tier: 'T1', brief: 'do it', specTier: 'none', decisions: 'none', dependsOn: 'none' };
  const over = Object.fromEntries(
    extra
      .split('\n')
      .filter(Boolean)
      .map((l) => [l.split(':')[0].trim(), l.slice(l.indexOf(':') + 1).trim()]),
  );
  const all = { ...base, ...over };
  const body = Object.entries(all)
    .filter(([, v]) => v !== '-')
    .map(([k, v]) => `- ${k}: ${v}`)
    .join('\n');
  return `## ${id}: Title ${id}\n${body}\n`;
}

function queueText(...blocks) {
  return `Planned 2026-11-16, weekly usage 40%\n\n${blocks.join('\n')}`;
}

function rules(text, root) {
  return validateQueue({ text, config: configFor(root), repoRoot: root }).map((f) => `${f.id}:${f.rule}`);
}

function runCli(root, ...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}

function cliRepo(text = queueText(task('a')), cfg = PROJECT) {
  const root = repoWith();
  write(root, '.claude/workflow.json', JSON.stringify(cfg));
  write(root, 'queue/night.md', text);
  return root;
}

function ageHeartbeat(root, ms = 60 * 60 * 1000) {
  const file = path.join(root, 'queue/night-state.json');
  const st = JSON.parse(fs.readFileSync(file, 'utf8'));
  st.run.heartbeat.at = new Date(Date.now() - ms).toISOString();
  fs.writeFileSync(file, JSON.stringify(st));
}

function linkedWorktree(root, cfg) {
  const wt = path.join(root, 'wt', 'task-1');
  fs.mkdirSync(wt, { recursive: true });
  fs.mkdirSync(path.join(root, '.git', 'worktrees', 'task-1'), { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(root, '.git', 'worktrees', 'task-1')}\n`);
  write(wt, '.claude/workflow.json', JSON.stringify(cfg));
  return wt;
}

/** The JSON a CLI call printed; fails as an assertion (not a parse error) when it printed none. */
function jsonOut(r) {
  assert.match(r.stdout, /^\s*[{[]/, `no JSON printed (exit ${r.status}): ${r.stderr}`);
  return JSON.parse(r.stdout);
}

function readState(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8'));
}

describe('validate rules', () => {
  const root = repoWith({
    draft: '# S\n\nTier: T2. Status: draft\n',
    open: '# S\n\nTier: T2. Status: accepted\n\n| D1 | q | Needs decision | a |\n',
    t3: '# S\n\nTier: T3. Status: accepted\n',
  });
  const tierRules = (text, tiers) => validateQueue({ text, config: configFor(root, { ...PROJECT, night: { tiers } }), repoRoot: root }).map((f) => `${f.id}:${f.rule}`);

  test('a clean queue has no failures', () => {
    assert.deepEqual(rules(queueText(task('a'), task('b', 'tier: T2\nspec: specs/ok.md#1\nbrief: -\ndependsOn: a')), root), []);
  });

  test('unknown tier', () => {
    assert.deepEqual(rules(queueText(task('a', 'tier: T9')), root), ['a:unknown-tier']);
  });

  test('T2 or T3 without a spec', () => {
    assert.deepEqual(rules(queueText(task('a', 'tier: T2'), task('b', 'tier: T3')), root), ['a:spec-required', 'b:spec-required']);
  });

  test('spec file missing', () => {
    assert.deepEqual(rules(queueText(task('a', 'tier: T2\nspec: specs/nope.md#1\nbrief: -')), root), ['a:spec-missing']);
  });

  test('spec not accepted', () => {
    assert.deepEqual(rules(queueText(task('a', 'tier: T2\nspec: specs/draft.md#1\nbrief: -')), root), ['a:spec-not-accepted']);
  });

  test('spec holding a Needs decision row', () => {
    assert.deepEqual(rules(queueText(task('a', 'tier: T2\nspec: specs/open.md#1\nbrief: -')), root), ['a:spec-needs-decision']);
  });

  test('a task without a merge line passes: 1.0 asks for no merge consent', () => {
    assert.deepEqual(rules(queueText(task('a')), root), []);
  });

  test('a merge line fails with merge-removed, whatever its value', () => {
    assert.deepEqual(rules(queueText(task('a', 'merge: yes'), task('b', 'merge: no'), task('c', 'merge: maybe')), root), [
      'a:merge-removed',
      'b:merge-removed',
      'c:merge-removed',
    ]);
  });

  test('the merge-removed message names the line and its MIGRATION.md section', () => {
    const failures = validateQueue({ text: queueText(task('a', 'merge: no')), config: configFor(root), repoRoot: root });
    assert.equal(failures.length, 1, JSON.stringify(failures));
    const [f] = failures;
    assert.match(f.message, /"merge:" line/);
    assert.ok(f.message.includes('"Removed keys and queue fields"'), f.message);
    assert.ok(f.message.includes(MIGRATION_LINK), f.message);
  });

  test('dependency on an unknown task', () => {
    assert.deepEqual(rules(queueText(task('a', 'dependsOn: zz')), root), ['a:dependency-unknown']);
  });

  test('dependency on a later task', () => {
    assert.deepEqual(rules(queueText(task('a', 'dependsOn: b'), task('b')), root), ['a:dependency-later']);
  });

  test('hotfix task', () => {
    assert.deepEqual(rules(queueText(task('a', 'hotfix: yes')), root), ['a:hotfix']);
  });

  test('a base other than night.target fails; night.target defaults to the integration branch', () => {
    assert.deepEqual(rules(queueText(task('a', 'base: main')), root), ['a:base-not-target']);
    assert.deepEqual(rules(queueText(task('b', `base: ${PROJECT.branches.integration}`)), root), []);
  });

  test('with night.target set, base must name it and the integration branch fails', () => {
    const config = configFor(root, { ...PROJECT, night: { target: 'release' } });
    const check = (text) => validateQueue({ text, config, repoRoot: root });
    assert.deepEqual(check(queueText(task('a', 'base: release'))), []);
    const failures = check(queueText(task('a', 'base: dev')));
    assert.deepEqual(failures.map((f) => f.rule), ['base-not-target']);
    assert.match(failures[0].message, /"release"/);
  });

  test('night.tiers narrowed to T0 and T1 rejects a T2 task and a T1 task from a T3 spec', () => {
    const text = queueText(task('a'), task('b', 'tier: T2\nspec: specs/ok.md#1\nbrief: -'), task('c', 'spec: specs/t3.md#1\nbrief: -'), task('d', 'tier: T0'));
    assert.deepEqual(tierRules(text, ['T0', 'T1']), ['b:tier-not-allowed', 'c:tier-not-allowed']);
  });

  test('the tier-not-allowed message names the night tier and the allowed list', () => {
    const failures = validateQueue({
      text: queueText(task('c', 'spec: specs/t3.md#1\nbrief: -')),
      config: configFor(root, { ...PROJECT, night: { tiers: ['T0', 'T1', 'T2'] } }),
      repoRoot: root,
    });
    assert.equal(failures.length, 1);
    assert.equal(failures[0].message, 'tier T1 from a T3 spec is outside night.tiers (T0, T1, T2)');
  });

  test('a spec without a Tier header counts as T3 for night.tiers', () => {
    write(root, 'specs/notier.md', '# S\n\nStatus: accepted\n');
    const failures = validateQueue({
      text: queueText(task('a', 'spec: specs/notier.md#1\nbrief: -')),
      config: configFor(root, { ...PROJECT, night: { tiers: ['T0', 'T1', 'T2'] } }),
      repoRoot: root,
    }).filter((f) => f.rule === 'tier-not-allowed');
    assert.deepEqual(failures.map((f) => f.message), ['tier T1 from a T3 spec is outside night.tiers (T0, T1, T2)']);
  });

  test('a night.tiers that is not a list rejects every task', () => {
    const text = queueText(task('a'), task('d', 'tier: T0'));
    assert.deepEqual(tierRules(text, 'T0,T1'), ['a:tier-not-allowed', 'd:tier-not-allowed']);
    assert.deepEqual(tierRules(text, null), ['a:tier-not-allowed', 'd:tier-not-allowed']);
  });

  test('by default every tier is allowed, T3 included', () => {
    assert.deepEqual(rules(queueText(task('a', 'tier: T3\nspec: specs/t3.md#1\nbrief: -'), task('b', 'tier: T0')), root), []);
  });

  test('duplicate id', () => {
    assert.deepEqual(rules(queueText(task('a'), task('a')), root), ['a:duplicate-id']);
  });
});

describe('validate CLI', () => {
  test('exits 1 naming task and rule, 0 when clean', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a', 'tier: T9')));
    let r = runCli(root, 'validate');
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, /a: unknown-tier/);
    write(root, 'queue/night.md', queueText(task('a')));
    r = runCli(root, 'validate');
    assert.equal(r.status, 0, r.stderr);
  });
  test('a queue with a merge line exits 1 naming the task, the line and its MIGRATION.md section', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a'), task('b', 'merge: yes')));
    const r = runCli(root, 'validate');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^b: merge-removed: "merge:" line/m);
    assert.ok(r.stderr.includes(MIGRATION_LINK), r.stderr);
    assert.doesNotMatch(r.stderr, /^a:/m);
  });
  test('a task outside night.tiers exits 1 naming the task and rule', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify({ ...PROJECT, night: { tiers: ['T0'] } }));
    write(root, 'queue/night.md', queueText(task('a', 'tier: T0'), task('b')));
    const r = runCli(root, 'validate');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^b: tier-not-allowed: tier T1 is outside night\.tiers \(T0\)$/m);
  });
});

describe('usage decision', () => {
  const at = (weekly, window = 10) => decideUsage({ weekly, window }, LIMITS);
  test('74 continues', () => assert.equal(at(74), 'continue'));
  test('75 lowers effort', () => assert.equal(at(75), 'lowerEffort'));
  test('89 lowers effort', () => assert.equal(at(89), 'lowerEffort'));
  test('90 only low tiers', () => assert.equal(at(90), 'onlyLow'));
  test('94 only low tiers', () => assert.equal(at(94), 'onlyLow'));
  test('95 stops', () => assert.equal(at(95), 'stop'));
  test('window at the pause mark pauses', () => {
    assert.equal(at(10, 89), 'continue');
    assert.equal(at(10, 90), 'pause');
  });
  test('stop beats pause', () => assert.equal(at(96, 99), 'stop'));
  test('unreadable input', () => {
    for (const bad of [{}, { weekly: 'x', window: 5 }, { weekly: 5 }, { weekly: -1, window: 5 }, { weekly: 5, window: 101 }, null]) {
      assert.equal(decideUsage(bad, LIMITS), 'unreadable');
    }
  });
  test('CLI prints the decision, records it, unreadable exits 3 with a reason in the state', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a')));
    let r = runCli(root, 'usage', '--window', '10', '--weekly', '75');
    assert.equal(r.stdout.trim(), 'lowerEffort');
    r = runCli(root, 'usage', '--window', 'n/a', '--weekly', '10');
    assert.equal(r.stdout.trim(), 'unreadable');
    assert.equal(r.status, 3);
    assert.ok(readState(root).run.unreadableReason);
  });
});

function parsed(...blocks) {
  return parseQueue(queueText(...blocks)).tasks;
}

describe('state transitions', () => {
  const tasks = parsed(task('a'), task('b'));
  const fresh = () => emptyState(tasks);
  const go = (state, id, status, opts = {}) => applySet(state, tasks, id, status, opts);

  test('all tasks start pending', () => {
    assert.equal(fresh().tasks.a.status, 'pending');
  });
  test('pending to running', () => assert.equal(go(fresh(), 'a', 'running').tasks.a.status, 'running'));
  test('running to merged', () => assert.equal(go(go(fresh(), 'a', 'running'), 'a', 'merged').tasks.a.status, 'merged'));
  test('running to open with a PR', () => {
    const s = go(go(fresh(), 'a', 'running'), 'a', 'open', { pr: 'https://example.test/pr/1' });
    assert.equal(s.tasks.a.status, 'open');
    assert.equal(s.tasks.a.pr, 'https://example.test/pr/1');
  });
  test('running to waiting', () => assert.equal(go(go(fresh(), 'a', 'running'), 'a', 'waiting').tasks.a.status, 'waiting'));
  test('running to deferred keeps the reason', () => {
    const s = go(go(fresh(), 'a', 'running'), 'a', 'deferred', { reason: 'gate: red twice' });
    assert.equal(s.tasks.a.reason, 'gate: red twice');
  });
  test('pending to deferred', () => assert.equal(go(fresh(), 'a', 'deferred', { reason: 'depends on x' }).tasks.a.status, 'deferred'));
  test('deferred needs a reason', () => assert.throws(() => go(fresh(), 'a', 'deferred'), /reason/));
  test('running to interrupted, then running again', () => {
    const s = go(go(fresh(), 'a', 'running'), 'a', 'interrupted');
    assert.equal(s.tasks.a.status, 'interrupted');
    assert.equal(go(s, 'a', 'running').tasks.a.status, 'running');
  });
  test('illegal transitions throw', () => {
    assert.throws(() => go(fresh(), 'a', 'merged'), /pending/);
    assert.throws(() => go(go(fresh(), 'a', 'running'), 'a', 'pending'), /not allowed/);
    assert.throws(() => go(go(go(fresh(), 'a', 'running'), 'a', 'merged'), 'a', 'running'), /merged/);
  });
  test('unknown task and unknown status throw', () => {
    assert.throws(() => go(fresh(), 'zz', 'running'), /unknown task/);
    assert.throws(() => go(fresh(), 'a', 'bogus'), /status/);
  });
  test('input state is not mutated', () => {
    const s = fresh();
    go(s, 'a', 'running');
    assert.equal(s.tasks.a.status, 'pending');
  });
});

describe('notified flag', () => {
  const tasks = parsed(task('a'));
  test('the second notification is blocked', () => {
    let s = applySet(emptyState(tasks), tasks, 'a', 'running');
    s = applySet(s, tasks, 'a', 'waiting', { pr: 'https://example.test/pr/1', notified: true });
    assert.equal(s.tasks.a.notified, true);
    assert.throws(() => applySet(s, tasks, 'a', 'waiting', { notified: true }), /already notified/);
  });
  test('CLI exits 1 on the second --notified', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a')));
    assert.equal(runCli(root, 'set', 'a', 'running').status, 0);
    assert.equal(runCli(root, 'set', 'a', 'waiting', '--pr', 'https://example.test/pr/1', '--notified').status, 0);
    const second = runCli(root, 'set', 'a', 'waiting', '--notified');
    assert.equal(second.status, 1);
    assert.match(second.stderr, /already notified/);
  });
});

describe('set never changes merge', () => {
  test('the queue file and the state carry no merge change', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    const text = queueText(task('a'));
    write(root, 'queue/night.md', text);
    assert.equal(runCli(root, 'set', 'a', 'running').status, 0);
    assert.equal(runCli(root, 'set', 'a', 'open', '--pr', 'u').status, 0);
    assert.equal(fs.readFileSync(path.join(root, 'queue/night.md'), 'utf8'), text);
    assert.ok(!JSON.stringify(readState(root)).includes('"merge"'));
    assert.notEqual(runCli(root, 'set', 'a', 'open', '--merge', 'yes').status, 0);
  });
});

describe('night tier', () => {
  const t = (extra) => parsed(task('a', extra))[0];
  test('is the task tier without a spec', () => assert.equal(nightTier(t('tier: T0')), 'T0'));
  test('is unknown when the task tier is missing or misspelt, whatever the spec tier', () => {
    assert.equal(nightTier(t('tier: t3\nspecTier: T2')), null);
    assert.equal(nightTier(t('tier: -\nspecTier: T2')), null);
  });
  test('is the stricter of the task tier and the spec tier', () => {
    assert.equal(nightTier(t('tier: T1\nspecTier: T3')), 'T3');
    assert.equal(nightTier(t('tier: T3\nspecTier: T2')), 'T3');
    assert.equal(nightTier(t('tier: T2\nspecTier: T2')), 'T2');
  });
});

describe('merge eligibility (replaces the 0.5 route)', () => {
  const tasks = parsed(task('a'), task('b', 'dependsOn: a'), task('c', 'tier: T3\nspec: specs/ok.md#1\nbrief: -\nspecTier: T3'));
  const running = (id, s = emptyState(tasks)) => applySet(s, tasks, id, 'running');
  const merged = (id, s = emptyState(tasks)) => applySet(running(id, s), tasks, id, 'merged');
  const of = (id, state, opts = {}) => mergeEligibility(tasks.find((x) => x.id === id), { state, config: opts.config ?? {}, risk: opts.risk });
  test('a running T1 task with no dependency and no risk path is eligible and unmarked', () => {
    assert.deepEqual(of('a', running('a'), { risk: false }), { eligible: true, reason: null, nightTier: 'T1', marks: [] });
  });
  test('a T3 task is eligible on the same terms and marked T3', () => {
    assert.deepEqual(of('c', running('c'), { risk: false }), { eligible: true, reason: null, nightTier: 'T3', marks: ['T3'] });
  });
  test('a risk-path task is eligible and marked "risk path"', () => {
    assert.deepEqual(of('a', running('a'), { risk: true }).marks, ['risk path']);
    assert.equal(of('a', running('a'), { risk: true }).eligible, true);
  });
  test('an unknown risk is marked "risk unknown", never read as no risk', () => {
    assert.deepEqual(of('a', running('a')).marks, ['risk unknown']);
  });
  test('the risk stored in the state is used when none is given', () => {
    const s = applySet(running('a'), tasks, 'a', 'running', { risk: true });
    assert.deepEqual(of('a', s).marks, ['risk path']);
  });
  test('a stored risk path wins over a later "no"', () => {
    const s = applySet(running('a'), tasks, 'a', 'running', { risk: true });
    assert.deepEqual(of('a', s, { risk: false }).marks, ['risk path']);
  });
  test('a task with an unknown tier is not eligible', () => {
    const odd = parsed(task('x', 'tier: t1'))[0];
    const s = applySet(emptyState([odd]), [odd], 'x', 'running');
    assert.deepEqual(mergeEligibility(odd, { state: s, config: {}, risk: false }), {
      eligible: false,
      reason: 'tier unknown is outside night.tiers (T0, T1, T2, T3)',
      nightTier: null,
      marks: [],
    });
  });
  test('a T3 risk-path task carries both marks, T3 first', () => {
    assert.deepEqual(of('c', running('c'), { risk: true }).marks, ['T3', 'risk path']);
  });
  test('a task that is not running is not eligible', () => {
    assert.deepEqual(of('a', emptyState(tasks), { risk: false }), { eligible: false, reason: 'task a is pending, not running', nightTier: 'T1', marks: [] });
    assert.equal(of('a', merged('a'), { risk: false }).reason, 'task a is merged, not running');
  });
  test('a task whose tier is outside night.tiers is not eligible', () => {
    const r = of('c', running('c'), { risk: false, config: { night: { tiers: ['T0', 'T1', 'T2'] } } });
    assert.equal(r.eligible, false);
    assert.equal(r.reason, 'tier T3 is outside night.tiers (T0, T1, T2)');
  });
  test('a task whose dependency is not merged into the night branch is not eligible', () => {
    const s = running('b', applySet(running('a'), tasks, 'a', 'interrupted'));
    const r = of('b', s, { risk: false });
    assert.equal(r.eligible, false);
    assert.equal(r.reason, 'depends on a, which is interrupted');
  });
  test('an empty night.tiers allows no tier', () => {
    const r = of('a', running('a'), { risk: false, config: { night: { tiers: [] } } });
    assert.equal(r.eligible, false);
    assert.equal(r.reason, 'tier T1 is outside night.tiers (none)');
  });
  test('a night.tiers that is not a list allows no tier', () => {
    for (const tiers of ['T0,T1', null, { T0: true }]) {
      const r = of('a', running('a'), { risk: false, config: { night: { tiers } } });
      assert.equal(r.eligible, false, JSON.stringify(tiers));
      assert.equal(r.reason, 'tier T1 is outside night.tiers (none: night.tiers is not a list)');
    }
  });
  test('unknown entries in night.tiers allow nothing more', () => {
    const r = of('c', running('c'), { risk: false, config: { night: { tiers: ['T0', 'T1', 'T2', 't3', 'all'] } } });
    assert.equal(r.reason, 'tier T3 is outside night.tiers (T0, T1, T2)');
  });
  test('a dependency whose PR is open or waiting is not merged, so the dependent is not eligible', () => {
    for (const st of ['open', 'waiting']) {
      const s = running('b', applySet(running('a'), tasks, 'a', st));
      assert.equal(of('b', s, { risk: false }).reason, `depends on a, which is ${st}`);
    }
  });
  test('a task whose dependency is merged is eligible', () => {
    assert.equal(of('b', running('b', merged('a')), { risk: false }).eligible, true);
  });
  test('CLI eligible prints the JSON and exits 0, or 1 with the reason', () => {
    const root = cliRepo(queueText(task('a'), task('b', 'dependsOn: a')));
    assert.equal(runCli(root, 'set', 'a', 'running').status, 0);
    let r = runCli(root, 'eligible', 'a', '--risk', 'no');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(jsonOut(r), { id: 'a', eligible: true, reason: null, nightTier: 'T1', marks: [] });
    r = runCli(root, 'eligible', 'b');
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(jsonOut(r), { id: 'b', eligible: false, reason: 'task b is pending, not running', nightTier: 'T1', marks: ['risk unknown'] });
  });
  test('CLI eligible exits 2 for an unknown task, so a refusal (1) is never a typo', () => {
    const r = runCli(cliRepo(), 'eligible', 'zz');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown task "zz"/);
  });
  test('the 0.5 route command is gone', () => {
    const r = runCli(cliRepo(), 'route', 'a');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown command: route/);
  });
});

describe('next', () => {
  const config = {};
  test('returns the first pending task and no route', () => {
    const tasks = parsed(task('a'), task('b'));
    const r = nextTask({ tasks, state: emptyState(tasks), config });
    assert.equal(r.task.id, 'a');
    assert.equal('route' in r, false);
    assert.deepEqual(r.deferred, []);
  });
  test('a dependent of a deferred task is deferred while an independent one is returned', () => {
    const tasks = parsed(task('a'), task('b', 'dependsOn: a'), task('c'));
    let s = emptyState(tasks);
    s = applySet(applySet(s, tasks, 'a', 'running'), tasks, 'a', 'deferred', { reason: 'gate: red twice' });
    const r = nextTask({ tasks, state: s, config });
    assert.equal(r.task.id, 'c');
    assert.equal(s.tasks.b.status, 'deferred');
    assert.equal(s.tasks.b.reason, 'depends on a');
  });
  test('a dependent of a merged task runs', () => {
    const tasks = parsed(task('a'), task('b', 'dependsOn: a'));
    let s = emptyState(tasks);
    s = applySet(applySet(s, tasks, 'a', 'running'), tasks, 'a', 'merged');
    assert.equal(nextTask({ tasks, state: s, config }).task.id, 'b');
  });
  test('an unmerged dependency defers its dependents, transitively', () => {
    const tasks = parsed(task('a'), task('b', 'dependsOn: a'), task('c', 'dependsOn: b'));
    let s = emptyState(tasks);
    s = applySet(applySet(s, tasks, 'a', 'running'), tasks, 'a', 'open');
    const r = nextTask({ tasks, state: s, config });
    assert.equal(r.task, null);
    assert.deepEqual(r.deferred, [
      { id: 'b', reason: 'depends on a', category: 'dependency' },
      { id: 'c', reason: 'depends on b', category: 'dependency' },
    ]);
  });
  test('a pending task outside night.tiers is deferred with category tier, its dependents with it, and independent tasks go on', () => {
    const tasks = parsed(task('a', 'tier: T2\nspec: specs/ok.md#1\nbrief: -'), task('b', 'dependsOn: a'), task('c'));
    const r = nextTask({ tasks, state: emptyState(tasks), config: { night: { tiers: ['T0', 'T1'] } } });
    assert.equal(r.task.id, 'c');
    assert.deepEqual(r.deferred, [
      { id: 'a', reason: 'tier T2 is outside night.tiers (T0, T1)', category: 'tier' },
      { id: 'b', reason: 'depends on a', category: 'dependency' },
    ]);
  });
  test('an interrupted task outside night.tiers is deferred, not resumed', () => {
    const tasks = parsed(task('a', 'tier: T2\nspec: specs/ok.md#1\nbrief: -'), task('b'));
    const s = applySet(applySet(emptyState(tasks), tasks, 'a', 'running'), tasks, 'a', 'interrupted');
    const r = nextTask({ tasks, state: s, config: { night: { tiers: ['T0', 'T1'] } } });
    assert.equal(r.task.id, 'b');
    assert.deepEqual(r.deferred, [{ id: 'a', reason: 'tier T2 is outside night.tiers (T0, T1)', category: 'tier' }]);
  });
  test('an interrupted task is picked up again', () => {
    const tasks = parsed(task('a'), task('b'));
    let s = emptyState(tasks);
    s = applySet(applySet(s, tasks, 'a', 'running'), tasks, 'a', 'interrupted');
    assert.equal(nextTask({ tasks, state: s, config }).task.id, 'a');
  });
  test('a running task means nothing else starts', () => {
    const tasks = parsed(task('a'), task('b'));
    const s = applySet(emptyState(tasks), tasks, 'a', 'running');
    const r = nextTask({ tasks, state: s, config });
    assert.equal(r.task, null);
    assert.match(r.reason, /running a/);
  });
  test('CLI next reports the dependents its deferrals cascade to', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify({ ...PROJECT, night: { tiers: ['T0', 'T1'] } }));
    write(root, 'queue/night.md', queueText(task('a', 'tier: T2\nspec: specs/ok.md#1\nbrief: -'), task('b'), task('c', 'dependsOn: a')));
    const out = jsonOut(runCli(root, 'next'));
    assert.equal(out.task.id, 'b');
    assert.deepEqual(out.deferred, [
      { id: 'a', reason: 'tier T2 is outside night.tiers (T0, T1)', category: 'tier' },
      { id: 'c', reason: 'depends on a', category: 'dependency' },
    ]);
    assert.deepEqual([readState(root).tasks.c.status, readState(root).tasks.c.reason], ['deferred', 'depends on a']);
  });
  test('CLI next persists deferrals with their category and prints JSON without a route', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify({ ...PROJECT, night: { tiers: ['T1'] } }));
    write(root, 'queue/night.md', queueText(task('a'), task('b', 'dependsOn: a'), task('c', 'tier: T0'), task('d')));
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'waiting', '--pr', 'u');
    const r = runCli(root, 'next');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.task.id, 'd');
    assert.equal('route' in out, false);
    const state = readState(root);
    assert.deepEqual([state.tasks.b.status, state.tasks.b.reason, state.tasks.b.category], ['deferred', 'depends on a', 'dependency']);
    assert.deepEqual([state.tasks.c.status, state.tasks.c.reason, state.tasks.c.category], ['deferred', 'tier T0 is outside night.tiers (T1)', 'tier']);
  });
});

describe('deferral cascade', () => {
  const tasks = parsed(task('a'), task('b', 'dependsOn: a'), task('c', 'dependsOn: b'), task('d'), task('e', 'dependsOn: d'));
  const deferA = (s) => applySet(applySet(s, tasks, 'a', 'running'), tasks, 'a', 'deferred', { reason: 'review: blocking findings after 2 rounds' });
  test('deferring a task defers its pending dependents at once, transitively, with "depends on <id>"', () => {
    const s = deferA(emptyState(tasks));
    assert.deepEqual(
      ['b', 'c'].map((id) => [s.tasks[id].status, s.tasks[id].reason, s.tasks[id].category]),
      [
        ['deferred', 'depends on a', 'dependency'],
        ['deferred', 'depends on b', 'dependency'],
      ],
    );
  });
  test('the deferred task keeps its own reason and independent tasks stay pending', () => {
    const s = deferA(emptyState(tasks));
    assert.equal(s.tasks.a.reason, 'review: blocking findings after 2 rounds');
    assert.equal(s.tasks.d.status, 'pending');
    assert.equal(s.tasks.e.status, 'pending');
  });
  test('only pending dependents are deferred; an interrupted or open one keeps its status', () => {
    const three = parsed(task('a'), task('b', 'dependsOn: a'), task('c', 'dependsOn: a'));
    const s = emptyState(three);
    s.tasks.b.status = 'interrupted';
    s.tasks.c.status = 'open';
    const out = applySet(applySet(s, three, 'a', 'running'), three, 'a', 'deferred', { reason: 'gate red twice' });
    assert.deepEqual([out.tasks.b.status, out.tasks.c.status], ['interrupted', 'open']);
  });
  test('a merged dependency keeps its status; the dependent is deferred for the other one', () => {
    const two = parsed(task('a'), task('b'), task('c', 'dependsOn: a b'));
    let s = applySet(applySet(emptyState(two), two, 'a', 'running'), two, 'a', 'merged');
    s = applySet(applySet(s, two, 'b', 'running'), two, 'b', 'deferred', { reason: 'gate red twice' });
    assert.equal(s.tasks.a.status, 'merged');
    assert.deepEqual([s.tasks.c.status, s.tasks.c.reason], ['deferred', 'depends on b']);
  });
  test('CLI set deferred writes the cascade and prints each dependent', () => {
    const root = cliRepo(queueText(task('a'), task('b', 'dependsOn: a'), task('c')));
    runCli(root, 'set', 'a', 'running');
    const r = runCli(root, 'set', 'a', 'deferred', '--reason', 'gate red twice', '--category', 'gate');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'a: deferred\nb: deferred (depends on a)\n');
    const state = readState(root);
    assert.equal(state.tasks.b.status, 'deferred');
    assert.equal(state.tasks.c.status, 'pending');
  });
});

describe('summary', () => {
  test('counts, per-task rows and not started', () => {
    const tasks = parsed(task('a'), task('b'));
    const s = applySet(applySet(emptyState(tasks), tasks, 'a', 'running'), tasks, 'a', 'waiting', { pr: 'u' });
    const out = summarize({ tasks, state: s });
    assert.equal(out.counts.waiting, 1);
    assert.deepEqual(out.notStarted, ['b']);
    assert.equal(out.tasks[0].pr, 'u');
    assert.equal(out.tasks[0].tier, 'T1');
  });
  test('rows carry the night tier and the marks, and no merge or route field', () => {
    const tasks = parsed(task('a'), task('b', 'tier: T1\nspecTier: T3'));
    const s = applySet(emptyState(tasks), tasks, 'a', 'running', { risk: true });
    const out = summarize({ tasks, state: s, config: {} });
    assert.deepEqual(out.tasks.map((r) => [r.id, r.nightTier, r.marks]), [
      ['a', 'T1', ['risk path']],
      ['b', 'T3', ['T3', 'risk unknown']],
    ]);
    assert.equal('merge' in out.tasks[0], false);
    assert.equal('route' in out.tasks[0], false);
  });
});

describe('spec header (tier and status)', () => {
  const root = repoWith({
    t3: '# S\n\nTier: T3. Status: accepted\n',
    progress: '# S\n\nTier: T2. Status: in progress (task 1 merged)\n',
    draft: '# S\n\nTier: T2. Status: draft\n',
    bodyOnly: '# S\n\nTier: T2.\n\nLater text says Status: accepted in the body.\n',
    noHeader: '# S\n\nStatus: accepted\n',
  });
  const link = (name) => task('a', `tier: T2\nspec: specs/${name}.md#1\nbrief: -`);

  test('a T1 task linking a T3 spec with no specTier line has night tier T3 and is marked T3', () => {
    const text = queueText(task('a', 'spec: specs/t3.md#1\nspecTier: -'));
    assert.deepEqual(rules(text, root), []);
    const [t] = withSpecTiers(parseQueue(text).tasks, { paths: { specs: 'specs/' } }, root);
    assert.equal(t.specTier, 'T3');
    assert.equal(nightTier(t), 'T3');
    const s = applySet(emptyState([t]), [t], 'a', 'running');
    assert.deepEqual(mergeEligibility(t, { state: s, config: {}, risk: false }).marks, ['T3']);
  });
  test('CLI eligible uses the derived tier', () => {
    const r2 = repoWith({ t3: '# S\n\nTier: T3. Status: accepted\n' });
    write(r2, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(r2, 'queue/night.md', queueText(task('a', 'spec: specs/t3.md#1\nspecTier: -')));
    runCli(r2, 'set', 'a', 'running');
    const out = jsonOut(runCli(r2, 'eligible', 'a', '--risk', 'no'));
    assert.deepEqual([out.nightTier, out.marks], ['T3', ['T3']]);
  });
  test('a differing specTier line fails with spec-tier-mismatch, a matching one passes', () => {
    assert.deepEqual(rules(queueText(task('a', 'spec: specs/t3.md#1\nspecTier: T1')), root), ['a:spec-tier-mismatch']);
    assert.deepEqual(rules(queueText(task('a', 'spec: specs/t3.md#1\nspecTier: T3')), root), []);
  });
  test('accepted and in progress pass', () => {
    assert.deepEqual(rules(queueText(link('ok')), root), []);
    assert.deepEqual(rules(queueText(link('progress')), root), []);
  });
  test('draft, status only in the body, and a missing header line fail', () => {
    for (const name of ['draft', 'bodyOnly', 'noHeader']) assert.deepEqual(rules(queueText(link(name)), root), ['a:spec-not-accepted'], name);
  });
  test('a spec outside paths.specs fails', () => {
    write(root, 'docs/elsewhere.md', ACCEPTED_SPEC);
    assert.deepEqual(rules(queueText(task('a', 'tier: T2\nspec: docs/elsewhere.md#1\nbrief: -')), root), ['a:spec-outside-specs']);
    assert.deepEqual(rules(queueText(task('a', 'tier: T2\nspec: specs/../docs/elsewhere.md#1\nbrief: -')), root), ['a:spec-outside-specs']);
  });
});

describe('base without a night target', () => {
  test('a base fails when neither night.target nor branches.integration is set', () => {
    const root = repoWith();
    const config = configFor(root, { ...PROJECT, branches: { protected: ['main'], remote: 'origin' } });
    const failures = validateQueue({ text: queueText(task('a', 'base: dev')), config, repoRoot: root });
    assert.deepEqual(failures.map((f) => f.rule), ['base-not-target']);
    assert.match(failures[0].message, /neither night\.target nor branches\.integration/);
  });
  test('an unloaded config falls back to branches.integration for the target', () => {
    const root = repoWith();
    const config = { branches: { integration: 'dev' } };
    assert.deepEqual(validateQueue({ text: queueText(task('a', 'base: dev')), config, repoRoot: root }), []);
  });
});

describe('state belongs to one queue', () => {
  test('a new queue with reused ids gets a fresh state; the same queue keeps its state', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a')));
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'open', '--pr', 'https://example.test/pr/1');
    assert.equal(JSON.parse(runCli(root, 'summary').stdout).tasks[0].pr, 'https://example.test/pr/1');
    ageHeartbeat(root);
    write(root, 'queue/night.md', queueText(task('a', 'brief: other night')));
    assert.equal(runCli(root, 'next').status, 0);
    const out = runCli(root, 'summary').stdout;
    const s = JSON.parse(out);
    assert.equal(s.tasks[0].pr, null);
    assert.equal(s.tasks[0].status, 'pending');
    assert.ok(!out.includes('pr/1'));
  });
  test('stateForQueue keeps a matching state and resets a different one', () => {
    const tasks = parsed(task('a'));
    const s = applySet(emptyState(tasks, 'h1'), tasks, 'a', 'running');
    assert.equal(stateForQueue(s, tasks, 'h1').tasks.a.status, 'running');
    assert.equal(stateForQueue(s, tasks, 'h2').tasks.a.status, 'pending');
  });
});

describe('heartbeat', () => {
  const tasks = parsed(task('a'));
  const AT = '2026-11-16T01:00:00.000Z';
  const at = Date.parse(AT);
  const state = applySet(emptyState(tasks), tasks, 'a', 'running', { now: AT, session: 's1' });
  test('records the time and the session', () => {
    assert.deepEqual(state.run.heartbeat, { at: AT, session: 's1' });
    assert.equal(applySet(emptyState(tasks), tasks, 'a', 'running', { now: AT }).run.heartbeat.session, null);
  });
  test('blocks other sessions for under 15 minutes', () => {
    assert.equal(heartbeatBlocks(state, 's2', at + 14 * 60000 + 59000), true);
    assert.equal(heartbeatBlocks(state, 's2', at + 15 * 60000), false);
  });
  test('own session and no session id do not block; an unknown writer blocks', () => {
    assert.equal(heartbeatBlocks(state, 's1', at + 60000), false);
    assert.equal(heartbeatBlocks(state, undefined, at + 60000), false);
    const anon = applySet(emptyState(tasks), tasks, 'a', 'running', { now: AT });
    assert.equal(heartbeatBlocks(anon, 's1', at + 60000), true);
  });
  test('a writer without --session keeps the previous heartbeat session', () => {
    const next = applySet(state, tasks, 'a', 'waiting', { now: '2026-11-16T01:01:00.000Z' });
    assert.deepEqual(next.run.heartbeat, { at: '2026-11-16T01:01:00.000Z', session: 's1' });
  });
  test('CLI sequence: set --session, usage and next without session, heartbeat check', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 's1').status, 0);
    assert.equal(runCli(root, 'usage', '--window', '10', '--weekly', '10').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 's1');
    assert.equal(runCli(root, 'heartbeat', '--session', 's1').status, 0);
    const other = runCli(root, 'heartbeat', '--session', 's2');
    assert.equal(other.status, 1);
    assert.match(other.stderr, /heartbeat/);
  });
  test('usage and next accept --session', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'usage', '--window', '10', '--weekly', '10', '--session', 's9').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 's9');
    assert.equal(runCli(root, 'next', '--session', 's8').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 's9');
    ageHeartbeat(root);
    assert.equal(runCli(root, 'next', '--session', 's8').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 's8');
  });
  test('heartbeat check: no heartbeat passes, unknown fresh writer blocks, stale heartbeat passes', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'heartbeat', '--session', 's1').status, 0);
    assert.equal(runCli(root, 'set', 'a', 'running').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 's1');
    assert.equal(runCli(root, 'heartbeat', '--session', 's2').status, 1);
    assert.equal(runCli(root, 'heartbeat', '--session', 's1').status, 0);
    ageHeartbeat(root);
    assert.equal(runCli(root, 'heartbeat', '--session', 's2').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 's2');
  });
  test('CLI set --session stores the session', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a')));
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'abc').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 'abc');
  });
});

describe('files resolve against the main checkout', () => {
  test('a call from a linked worktree uses the queue and state of the main checkout', () => {
    const root = repoWith();
    write(root, '.claude/workflow.json', JSON.stringify(PROJECT));
    write(root, 'queue/night.md', queueText(task('a')));
    const wt = path.join(root, 'wt', 'task-1');
    fs.mkdirSync(wt, { recursive: true });
    fs.mkdirSync(path.join(root, '.git', 'worktrees', 'task-1'), { recursive: true });
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(root, '.git', 'worktrees', 'task-1')}\n`);
    write(wt, '.claude/workflow.json', JSON.stringify(PROJECT));
    const r = runCli(wt, 'set', 'a', 'running');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readState(root).tasks.a.status, 'running');
    assert.ok(!fs.existsSync(path.join(wt, 'queue')));
  });
});

describe('spec tier fails closed', () => {
  const specsCfg = { paths: { specs: 'specs/' } };
  const eligibleOut = (cwd) => jsonOut(runCli(cwd, 'eligible', 'a', '--risk', 'no'));
  test('a missing spec at run time counts as T3: marked T3 by eligible and summary', () => {
    const root = cliRepo(queueText(task('a', 'spec: specs/gone.md#1\nspecTier: -')));
    assert.equal(JSON.parse(runCli(root, 'next').stdout).task.specTier, 'T3');
    runCli(root, 'set', 'a', 'running');
    assert.deepEqual(eligibleOut(root).marks, ['T3']);
    assert.equal(jsonOut(runCli(root, 'summary')).tasks[0].nightTier, 'T3');
  });
  test('a missing spec at run time is deferred when night.tiers leaves out T3', () => {
    const root = cliRepo(queueText(task('a', 'spec: specs/gone.md#1\nspecTier: -')), { ...PROJECT, night: { tiers: ['T0', 'T1', 'T2'] } });
    const out = JSON.parse(runCli(root, 'next').stdout);
    assert.equal(out.task, null);
    assert.deepEqual(out.deferred, [{ id: 'a', reason: 'tier T3 is outside night.tiers (T0, T1, T2)', category: 'tier' }]);
  });
  test('a spec without a Tier header counts as T3', () => {
    const root = cliRepo(queueText(task('a', 'spec: specs/nohead.md#1\nspecTier: -')));
    write(root, 'specs/nohead.md', '# S\n\nStatus: accepted\n');
    runCli(root, 'set', 'a', 'running');
    assert.equal(eligibleOut(root).nightTier, 'T3');
  });
  test('a declared T3 is not replaced by a lower header tier', () => {
    const root = repoWith();
    const [t] = withSpecTiers(parseQueue(queueText(task('a', 'spec: specs/ok.md#1\nspecTier: T3'))).tasks, specsCfg, root);
    assert.equal(t.specTier, 'T3');
  });
  test('a higher header tier replaces a lower declared one', () => {
    const root = repoWith({ t3: '# S\n\nTier: T3. Status: accepted\n' });
    const [t] = withSpecTiers(parseQueue(queueText(task('a', 'spec: specs/t3.md#1\nspecTier: T1'))).tasks, specsCfg, root);
    assert.equal(t.specTier, 'T3');
  });
  test('a call from a linked worktree finds a spec that exists only in the main checkout', () => {
    const root = cliRepo(queueText(task('a', 'spec: specs/t3.md#1\nspecTier: -')));
    write(root, 'specs/t3.md', '# S\n\nTier: T3. Status: accepted\n');
    const wt = linkedWorktree(root, PROJECT);
    runCli(wt, 'set', 'a', 'running');
    assert.deepEqual(eligibleOut(wt).marks, ['T3']);
  });
  test('the main checkout spec is tried first and wins when readable', () => {
    const root = cliRepo(queueText(task('a', 'spec: specs/s.md#1\nspecTier: -')));
    write(root, 'specs/s.md', '# S\n\nTier: T2. Status: accepted\n');
    const wt = linkedWorktree(root, PROJECT);
    write(wt, 'specs/s.md', '# S\n\nTier: T3. Status: accepted\n');
    assert.equal(JSON.parse(runCli(wt, 'summary').stdout).tasks[0].specTier, 'T2');
  });
});

describe('state reset keeps live runs', () => {
  const CHANGED = queueText(task('a', 'brief: really different'));
  test('reformat-only edits keep the state', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'open', '--pr', 'u1');
    ageHeartbeat(root);
    const base = queueText(task('a'));
    const variants = [`${base}\n\n`, `﻿${base}`, base.replace(/\n/g, '\r\n')];
    for (const v of variants) {
      write(root, 'queue/night.md', v);
      const out = runCli(root, 'summary');
      assert.equal(out.status, 0, out.stderr);
      assert.equal(JSON.parse(out.stdout).tasks[0].pr, 'u1');
    }
    assert.deepEqual(fs.readdirSync(path.join(root, 'queue')).filter((f) => /^night-state\..+\.json$/.test(f) && f !== 'night-state.json'), []);
  });
  test('a real change with a running task under a fresh heartbeat is refused by a writer', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    write(root, 'queue/night.md', CHANGED);
    const r = runCli(root, 'next');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /heartbeat/);
    assert.equal(readState(root).tasks.a.status, 'running');
  });
  test('a running task with a stale heartbeat is abandoned: a real change resets', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    ageHeartbeat(root);
    write(root, 'queue/night.md', CHANGED);
    const r = runCli(root, 'next');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readState(root).tasks.a.status, 'pending');
  });
  test('a real change with a fresh heartbeat is refused', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'open', '--pr', 'u');
    write(root, 'queue/night.md', CHANGED);
    const r = runCli(root, 'next');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /heartbeat/);
  });
  test('a real change with no running task archives the old state and resets', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'open', '--pr', 'u1');
    ageHeartbeat(root);
    const old = readState(root);
    write(root, 'queue/night.md', CHANGED);
    const r = runCli(root, 'next');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(runCli(root, 'summary').stdout).tasks[0].status, 'pending');
    const archive = path.join(root, 'queue', `night-state.${old.queueHash.slice(0, 8)}.json`);
    assert.ok(fs.existsSync(archive));
    assert.deepEqual(JSON.parse(fs.readFileSync(archive, 'utf8')), old);
  });
});

describe('run status', () => {
  const status = (root) => JSON.parse(runCli(root, 'summary').stdout).run.status;
  const go = (root, to, ...more) => runCli(root, 'run', to, ...more);
  test('summary exposes the run status', () => {
    assert.equal(JSON.parse(runCli(cliRepo(), 'summary').stdout).runStatus, 'running');
  });
  test('running to paused to running, and refreshes the heartbeat with the session', () => {
    const root = cliRepo();
    assert.equal(go(root, 'paused', '--session', 's1').status, 0);
    assert.equal(status(root), 'paused');
    assert.equal(readState(root).run.heartbeat.session, 's1');
    assert.equal(go(root, 'running').status, 0);
    assert.equal(status(root), 'running');
    assert.equal(readState(root).run.heartbeat.session, 's1');
  });
  for (const [from, to] of [['running', 'stopped'], ['running', 'finished'], ['paused', 'stopped'], ['paused', 'finished']]) {
    test(`${from} to ${to}`, () => {
      const root = cliRepo();
      if (from === 'paused') go(root, 'paused');
      assert.equal(go(root, to).status, 0);
      assert.equal(status(root), to);
    });
  }
  for (const end of ['stopped', 'finished']) {
    test(`${end} is terminal`, () => {
      const root = cliRepo();
      go(root, end);
      for (const to of ['running', 'paused']) {
        const r = go(root, to);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /not allowed/);
      }
      assert.equal(status(root), end);
    });
  }
  test('an unknown run status is a usage error', () => {
    assert.equal(go(cliRepo(), 'bogus').status, 2);
  });
});

function runCliAsync(root, ...args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: root });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (status) => resolve({ status, stderr: err }));
  });
}

describe('F1 a second session cannot end a live run', () => {
  test('two simultaneous heartbeat claims: exactly one wins', async () => {
    for (let n = 0; n < 3; n++) {
      const root = cliRepo();
      const rs = await Promise.all([runCliAsync(root, 'heartbeat', '--session', 'A'), runCliAsync(root, 'heartbeat', '--session', 'B')]);
      assert.deepEqual(rs.map((r) => r.status).sort(), [0, 1]);
      assert.ok(['A', 'B'].includes(readState(root).run.heartbeat.session));
    }
  });
  test('heartbeat claims for itself and refreshes its own; a stale lock file does not block', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'heartbeat', '--session', 'A').status, 0);
    assert.equal(readState(root).run.heartbeat.session, 'A');
    assert.equal(runCli(root, 'heartbeat', '--session', 'A').status, 0);
    const lock = path.join(root, 'queue', 'night-state.lock');
    fs.writeFileSync(lock, '');
    const old = new Date(Date.now() - 120000);
    fs.utimesSync(lock, old, old);
    assert.equal(runCli(root, 'heartbeat', '--session', 'A').status, 0);
    assert.ok(!fs.existsSync(lock));
  });
  test('set running refuses a task running under another fresh session', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'A').status, 0);
    const r = runCli(root, 'set', 'a', 'running', '--session', 'B');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /heartbeat/);
    assert.equal(readState(root).run.heartbeat.session, 'A');
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'A').status, 0);
    ageHeartbeat(root);
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'B').status, 0);
  });
  test('next reports held:true for a live run of another session, held:false when nothing is runnable', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--session', 'A');
    const held = JSON.parse(runCli(root, 'next', '--session', 'B').stdout);
    assert.equal(held.task, null);
    assert.equal(held.held, true);
    assert.match(held.reason, /^running a/);
    assert.equal(readState(root).run.heartbeat.session, 'A');
    runCli(root, 'set', 'a', 'open', '--pr', 'u', '--session', 'A');
    const none = JSON.parse(runCli(root, 'next', '--session', 'B').stdout);
    assert.equal(none.held, false);
    assert.equal(none.reason, 'no runnable task');
  });
  test('nextTask pure: held flag', () => {
    const tasks = parseQueue(queueText(task('a'))).tasks;
    const AT = '2026-11-16T01:00:00.000Z';
    const st = applySet(emptyState(tasks), tasks, 'a', 'running', { now: AT, session: 'A' });
    const now = Date.parse(AT) + 60000;
    assert.equal(nextTask({ tasks, state: st, session: 'B', now }).held, true);
    assert.equal(nextTask({ tasks, state: st, session: 'A', now }).held, false);
    assert.equal(nextTask({ tasks, state: st, session: 'B', now: now + 20 * 60000 }).task.id, 'a');
  });
});

describe('F2 abandoned running task', () => {
  test('next converts a stale running task to interrupted and offers it, branch kept', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--branch', 'night/a', '--session', 'A');
    ageHeartbeat(root);
    const r = JSON.parse(runCli(root, 'next', '--session', 'B').stdout);
    assert.equal(r.task.id, 'a');
    assert.equal(r.held, false);
    assert.equal(readState(root).tasks.a.status, 'interrupted');
    assert.equal(readState(root).tasks.a.branch, 'night/a');
  });
  test('a running task with no heartbeat counts as abandoned', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    const st = readState(root);
    st.run.heartbeat = null;
    fs.writeFileSync(path.join(root, 'queue/night-state.json'), JSON.stringify(st));
    assert.equal(JSON.parse(runCli(root, 'next').stdout).task.id, 'a');
    assert.equal(readState(root).tasks.a.status, 'interrupted');
  });
  test('run running converts a stale running task', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--session', 'A');
    ageHeartbeat(root);
    assert.equal(runCli(root, 'run', 'running', '--session', 'B').status, 0);
    assert.equal(readState(root).tasks.a.status, 'interrupted');
  });
  test('run paused sets a running task interrupted', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--session', 'A');
    assert.equal(runCli(root, 'run', 'paused', '--session', 'A').status, 0);
    assert.equal(readState(root).tasks.a.status, 'interrupted');
    assert.equal(runCli(root, 'run', 'running', '--session', 'A').status, 0);
    assert.equal(JSON.parse(runCli(root, 'next', '--session', 'A').stdout).task.id, 'a');
  });
  test('set interrupted works from running', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    assert.equal(runCli(root, 'set', 'a', 'interrupted').status, 0);
    assert.equal(readState(root).tasks.a.status, 'interrupted');
  });
});

describe('F3 plan identity', () => {
  test('a new Planned line with identical tasks starts new state; re-saving keeps it', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'open', '--pr', 'u1');
    ageHeartbeat(root);
    const base = queueText(task('a'));
    write(root, 'queue/night.md', `${base}\n`);
    runCli(root, 'next');
    assert.equal(readState(root).tasks.a.pr, 'u1');
    write(root, 'queue/night.md', base.replace('2026-11-16', '2026-12-01'));
    assert.equal(runCli(root, 'next').status, 0);
    assert.equal(readState(root).tasks.a.pr, null);
  });
});

describe('F4 read-only commands and busy', () => {
  test('summary and eligible never archive or reset a changed queue', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    runCli(root, 'set', 'a', 'open', '--pr', 'u1');
    ageHeartbeat(root);
    write(root, 'queue/night.md', queueText(task('a', 'brief: new')));
    const before = fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8');
    const r = runCli(root, 'summary');
    assert.equal(r.status, 0, r.stderr);
    const s = JSON.parse(r.stdout);
    assert.equal(s.stale, true);
    assert.equal(s.tasks[0].pr, 'u1');
    const e = runCli(root, 'eligible', 'a');
    assert.equal(e.status, 1, e.stderr);
    assert.match(jsonOut(e).reason, /another queue/);
    assert.equal(fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8'), before);
    assert.deepEqual(fs.readdirSync(path.join(root, 'queue')).sort(), ['night-state.json', 'night.md']);
  });
  test('summary of a matching state has no stale flag and creates no file', () => {
    const root = cliRepo();
    const s = JSON.parse(runCli(root, 'summary').stdout);
    assert.ok(!s.stale);
    assert.ok(!fs.existsSync(path.join(root, 'queue/night-state.json')));
  });
  test('busy: no state is free; fresh running run is busy; terminal is free', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'busy').status, 0);
    assert.equal(JSON.parse(runCli(root, 'busy').stdout).busy, false);
    runCli(root, 'run', 'running', '--session', 'A');
    const b = runCli(root, 'busy');
    assert.equal(b.status, 1);
    const j = JSON.parse(b.stdout);
    assert.equal(j.busy, true);
    assert.ok(j.reason);
    runCli(root, 'run', 'finished');
    ageHeartbeat(root);
    assert.equal(runCli(root, 'busy').status, 0);
  });
  test('busy: a paused run and an unfinished task of a stale run are busy', () => {
    const root = cliRepo();
    runCli(root, 'run', 'paused');
    ageHeartbeat(root);
    assert.equal(runCli(root, 'busy').status, 1);
    const r2 = cliRepo();
    runCli(r2, 'set', 'a', 'running');
    ageHeartbeat(r2);
    assert.equal(runCli(r2, 'busy').status, 1);
  });
  test('a finished run does not block a new plan within 15 minutes', () => {
    const root = cliRepo();
    runCli(root, 'run', 'finished');
    write(root, 'queue/night.md', queueText(task('a', 'brief: new')));
    assert.equal(runCli(root, 'next').status, 0);
  });
});

describe('F5 brief naming a spec', () => {
  const root = repoWith();
  test('a brief naming a path under specs is rejected when no spec is linked', () => {
    for (const b of ['implement specs/night-mode.md section 3', 'see `specs/x.md`', 'C:\\Dev\\wt\\specs\\night-mode.md', 'C:/Dev/wt/specs/night-mode.md']) {
      assert.deepEqual(rules(queueText(task('a', `brief: ${b}`)), root), ['a:brief-names-spec'], b);
    }
  });
  test('ordinary briefs pass', () => {
    assert.deepEqual(rules(queueText(task('a', 'brief: fix the respecs/ typo in docs')), root), []);
    assert.deepEqual(rules(queueText(task('a', 'brief: tidy the inspector view')), root), []);
  });
});

describe('F9 run finished and stopped', () => {
  for (const to of ['finished', 'stopped']) {
    test(`${to} prints the final status and interrupts a running task, even after the queue changed`, () => {
      const root = cliRepo();
      runCli(root, 'set', 'a', 'running', '--session', 'A');
      write(root, 'queue/night.md', queueText(task('a', 'brief: edited')));
      const r = runCli(root, 'run', to, '--session', 'A');
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, new RegExp(`^run: ${to}`));
      assert.equal(readState(root).run.status, to);
      assert.equal(readState(root).tasks.a.status, 'interrupted');
    });
  }
});

describe('F13 warn flag', () => {
  test('first warn is already:false, later already:true, summary shows it', () => {
    const root = cliRepo();
    assert.deepEqual(JSON.parse(runCli(root, 'warn', '--session', 'A').stdout), { already: false });
    assert.deepEqual(JSON.parse(runCli(root, 'warn', '--session', 'A').stdout), { already: true });
    assert.equal(JSON.parse(runCli(root, 'summary').stdout).warned, true);
    assert.equal(readState(root).run.warned, true);
  });
  test('summary shows warned false by default', () => {
    assert.equal(JSON.parse(runCli(cliRepo(), 'summary').stdout).warned, false);
  });
});

describe('R5 ownership, recovery, terminal runs, plan identity', () => {
  test('a late run finished by the old session is refused while another live session holds the run', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'A').status, 0);
    ageHeartbeat(root);
    assert.equal(runCli(root, 'heartbeat', '--session', 'B').status, 0);
    assert.equal(runCli(root, 'run', 'running', '--session', 'B').status, 0);
    for (const to of ['finished', 'stopped', 'paused']) {
      const r = runCli(root, 'run', to, '--session', 'A');
      assert.equal(r.status, 1, to);
      assert.match(r.stderr, /session B/);
    }
    assert.equal(runCli(root, 'set', 'a', 'open', '--pr', 'u', '--session', 'A').status, 1);
    assert.equal(runCli(root, 'warn', '--session', 'A').status, 1);
    assert.equal(runCli(root, 'usage', '--window', '1', '--weekly', '1', '--session', 'A').status, 1);
    const st = readState(root);
    assert.equal(st.run.status, 'running');
    assert.equal(st.run.heartbeat.session, 'B');
    assert.equal(runCli(root, 'run', 'finished', '--session', 'B').status, 0);
  });
  test('a late next by the old session writes nothing while another live session holds the run', () => {
    const root = cliRepo();
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'A').status, 0);
    ageHeartbeat(root);
    assert.equal(runCli(root, 'heartbeat', '--session', 'B').status, 0);
    const before = fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8');
    const r = runCli(root, 'next', '--session', 'A');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.task, null);
    assert.equal(out.held, true);
    assert.equal(fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8'), before);
    assert.equal(readState(root).run.heartbeat.session, 'B');
    assert.equal(runCli(root, 'set', 'a', 'running', '--session', 'B').status, 0);
  });
  test('mutations without --session and with a stale holder still work', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--session', 'A');
    assert.equal(runCli(root, 'warn').status, 0);
    ageHeartbeat(root);
    assert.equal(runCli(root, 'run', 'paused', '--session', 'B').status, 0);
  });
  test('crash and resume: the dead session task is interrupted and offered to the replacement', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--branch', 'night/a', '--session', 'A');
    ageHeartbeat(root);
    assert.equal(runCli(root, 'heartbeat', '--session', 'B').status, 0);
    assert.equal(readState(root).tasks.a.status, 'interrupted');
    assert.equal(runCli(root, 'run', 'running', '--session', 'B').status, 0);
    const r = JSON.parse(runCli(root, 'next', '--session', 'B').stdout);
    assert.equal(r.task.id, 'a');
    assert.equal(readState(root).tasks.a.branch, 'night/a');
  });
  test('crash and resume through usage also interrupts the dead running task', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running', '--session', 'A');
    ageHeartbeat(root);
    runCli(root, 'usage', '--window', '1', '--weekly', '1', '--session', 'B');
    assert.equal(readState(root).tasks.a.status, 'interrupted');
  });
  test('a finished or stopped run does not block a heartbeat by another session', () => {
    for (const to of ['finished', 'stopped']) {
      const root = cliRepo();
      runCli(root, 'run', to, '--session', 'A');
      assert.equal(runCli(root, 'heartbeat', '--session', 'B').status, 0, to);
      assert.equal(readState(root).run.heartbeat.session, 'B');
    }
  });
  test('plan: a fresh plan after a finished run starts fresh; a live run refuses it', () => {
    const root = cliRepo();
    runCli(root, 'run', 'running', '--session', 'A');
    const live = runCli(root, 'plan');
    assert.equal(live.status, 1);
    assert.match(live.stderr, /live|heartbeat/);
    runCli(root, 'run', 'finished', '--session', 'A');
    assert.equal(runCli(root, 'run', 'running', '--session', 'B').status, 1);
    const p = runCli(root, 'plan');
    assert.equal(p.status, 0, p.stderr);
    assert.equal(runCli(root, 'run', 'running', '--session', 'B').status, 0);
    assert.equal(readState(root).run.status, 'running');
    assert.ok(readState(root).planId);
    assert.ok(fs.readdirSync(path.join(root, 'queue')).some((f) => /^night-state\..+\.json$/.test(f)));
  });
  test('plan with no stored state is a no-op that succeeds', () => {
    assert.equal(runCli(cliRepo(), 'plan').status, 0);
  });
});

describe('an earlier night without its final pull request (D22)', () => {
  const unfinished = (root, finish = { target: { moved: false, merged: false, conflict: false } }) => {
    const file = path.join(root, 'queue/night-state.json');
    const st = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(st, { nightBranch: 'night/2026-12-11', target: 'dev', finish });
    fs.writeFileSync(file, JSON.stringify(st));
  };

  test('busy names the night branch while its finish is not done, also after the run finished', () => {
    const root = cliRepo();
    runCli(root, 'run', 'finished');
    ageHeartbeat(root);
    unfinished(root);
    const r = runCli(root, 'busy');
    assert.equal(r.status, 1, r.stdout);
    assert.match(jsonOut(r).reason, /night\/2026-12-11 is not finished/);
  });

  test('busy names it too for a run that died between tasks (stale heartbeat, no task running)', () => {
    const root = cliRepo();
    runCli(root, 'run', 'running', '--session', 'A');
    ageHeartbeat(root);
    unfinished(root);
    const r = runCli(root, 'busy');
    assert.equal(r.status, 1, r.stdout);
    assert.match(jsonOut(r).reason, /night\/2026-12-11 is not finished/);
  });

  test('busy for a paused run names the way to finish its night too (a paused run past its end never resumes)', () => {
    const root = cliRepo();
    runCli(root, 'run', 'paused', '--session', 'A');
    ageHeartbeat(root);
    unfinished(root);
    const r = runCli(root, 'busy');
    assert.equal(r.status, 1, r.stdout);
    assert.match(jsonOut(r).reason, /^run paused and not yet resumed or reported; if its end time has passed, the night on night\/2026-12-11 is not finished/);
  });

  test('plan refuses and archives nothing while the finish is not done', () => {
    const root = cliRepo();
    runCli(root, 'run', 'finished');
    ageHeartbeat(root);
    unfinished(root);
    const before = fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8');
    const r = runCli(root, 'plan');
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /night\/2026-12-11 is not finished/);
    assert.equal(fs.readFileSync(path.join(root, 'queue/night-state.json'), 'utf8'), before);
    assert.deepEqual(fs.readdirSync(path.join(root, 'queue')).sort(), ['night-state.json', 'night.md']);
  });

  test('a changed queue does not reset the state of a crashed night that has no final pull request', () => {
    const root = cliRepo();
    runCli(root, 'set', 'a', 'running');
    ageHeartbeat(root);
    unfinished(root, undefined);
    write(root, 'queue/night.md', queueText(task('a', 'brief: new')));
    const r = runCli(root, 'next');
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /not finished/);
    assert.equal(readState(root).nightBranch, 'night/2026-12-11');
  });

  test('a done finish, and a state without a night branch, block nothing', () => {
    const root = cliRepo();
    runCli(root, 'run', 'finished');
    ageHeartbeat(root);
    assert.equal(runCli(root, 'busy').status, 0);
    unfinished(root, { done: true, released: true });
    assert.equal(runCli(root, 'busy').status, 0);
    assert.equal(runCli(root, 'plan').status, 0);
  });

  test('summary carries the night branch, the target, the finish record and the final pull request', () => {
    const root = cliRepo();
    runCli(root, 'run', 'finished');
    const file = path.join(root, 'queue/night-state.json');
    const st = JSON.parse(fs.readFileSync(file, 'utf8'));
    const finalPr = { number: 7, url: 'https://example.test/pull/7', draft: false };
    Object.assign(st, { nightBranch: 'night/x', target: 'dev', finish: { done: true, released: true }, finalPr });
    fs.writeFileSync(file, JSON.stringify(st));
    const s = jsonOut(runCli(root, 'summary'));
    assert.deepEqual(s.night, { branch: 'night/x', target: 'dev', finish: { done: true, released: true }, finalPr });
    const fresh = jsonOut(runCli(cliRepo(), 'summary'));
    assert.deepEqual(fresh.night, { branch: null, target: null, finish: null, finalPr: null });
  });
});
