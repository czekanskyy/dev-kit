import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateProject } from '../scripts/config.mjs';
import { maxParallelOf, planSteps, runGate } from '../scripts/gate.mjs';
import { PROJECT, git, initRepo, write } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(HERE, '..', 'scripts');
const EXAMPLE = path.join(HERE, '..', '..', '..', 'examples', 'workflow.example.json');

// A fake step: records its start, optionally starts a long-lived grandchild that shares its output
// pipes, waits, records its end and exits with the given code. Marks live outside the repo so the
// tree stays clean for --post-status.
const TOOLS = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-par-tools-'));
const STEP = path.join(TOOLS, 'step.mjs').replace(/\\/g, '/');
fs.writeFileSync(
  STEP,
  `import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const [marks, name, ms, code = '0', extra = ''] = process.argv.slice(2);
const start = Date.now();
fs.writeFileSync(path.join(marks, name + '.start'), String(start));
const extras = extra.split(',');
const deaf = "process.on('SIGINT', () => {}); process.on('SIGTERM', () => {});";
if (extras.includes('deaf')) eval(deaf);
if (extras.includes('grandchild')) {
  const c = spawn(process.execPath, ['-e', (extras.includes('deaf') ? deaf : '') + 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
  fs.writeFileSync(path.join(marks, name + '.grandchild'), String(c.pid));
}
console.log('output of ' + name);
setTimeout(() => {
  fs.writeFileSync(path.join(marks, name + '.json'), JSON.stringify({ start, end: Date.now() }));
  process.exit(Number(code));
}, Number(ms));
`,
);

const newMarks = () => fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-par-marks-')).replace(/\\/g, '/');
const cmd = (marks, name, ms, code = 0, extra = '') => `node "${STEP}" "${marks}" ${name} ${ms} ${code} ${extra}`.trim();
const step = (marks, name, ms, opts = {}) => ({ name, run: cmd(marks, name, ms, opts.code ?? 0, opts.extra ?? ''), ...opts.keys });

function interval(marks, name) {
  const f = path.join(marks, `${name}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
const started = (marks, name) => fs.existsSync(path.join(marks, `${name}.start`));

/** Highest number of intervals open at the same moment. */
function maxOverlap(intervals) {
  const ev = intervals.flatMap((i) => [
    [i.start, 1],
    [i.end, -1],
  ]);
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  let max = 0;
  for (const [, d] of ev) {
    cur += d;
    max = Math.max(max, cur);
  }
  return max;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

let lockN = 0;
function repoWith(gate, extra = {}) {
  const root = initRepo('superflow-par-');
  write(root, '.claude/workflow.json', JSON.stringify({ ...PROJECT, subprojects: [], ...extra, gate: { statusContext: 'local-gate', ...gate } }));
  write(root, '.gitignore', '.claude/state/\n');
  write(root, 'src/app.ts', '1\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}

async function gateIn(root, args = {}) {
  const logs = [];
  const lockPath = path.join(os.tmpdir(), `superflow-par-${process.pid}-${lockN++}.lock`);
  const t0 = Date.now();
  const code = await runGate({ tier: 'T2', base: 'HEAD', ...args }, { cwd: root, log: (m) => logs.push(m), lockPath, ...(args.deps ?? {}) });
  const wall = Date.now() - t0;
  const sha = git(root, 'rev-parse', 'HEAD').trim();
  const file = path.join(root, '.claude', 'state', 'gate', `${sha}.json`);
  const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  return { code, logs, text: logs.join('\n'), wall, result };
}

describe('planSteps', () => {
  const s = (name, parallel, skip = null, locks = []) => ({ name, parallel, skip, locks });
  test('consecutive parallel steps form a block, others are barriers', () => {
    const p = planSteps([s('a', false), s('b', true), s('c', true), s('d', false), s('e', true), s('f', true)], 3);
    assert.deepEqual(p.blockOf, [null, 1, 1, null, 2, 2]);
    assert.equal(p.concurrent, true);
  });
  test('skipped steps never split a block', () => {
    const p = planSteps([s('a', true), s('b', false, 'needs T3'), s('c', true)], 2);
    assert.deepEqual(p.blockOf, [1, null, 1]);
  });
  test('maxParallel 1 or single-step blocks are not concurrent', () => {
    assert.equal(planSteps([s('a', true), s('b', true)], 1).concurrent, false);
    assert.equal(planSteps([s('a', true), s('b', false), s('c', true)], 4).concurrent, false);
    assert.equal(planSteps([s('a', false), s('b', false)], 4).concurrent, false);
  });
  test('maxParallel comes from the config or the override, anything invalid counts as 1', () => {
    assert.equal(maxParallelOf({ gate: {} }), 1);
    assert.equal(maxParallelOf({ gate: { maxParallel: 3 } }), 3);
    assert.equal(maxParallelOf({ gate: { maxParallel: 3 } }, 1), 1);
    assert.equal(maxParallelOf({ gate: { maxParallel: 0 } }), 1);
    assert.equal(maxParallelOf({ gate: { maxParallel: 2.5 } }), 1);
    assert.equal(maxParallelOf({ gate: { maxParallel: '4' } }), 4);
  });
});

describe('gate parallel: backward compatibility', () => {
  test('a config without the new keys runs strictly in sequence with the same output', async () => {
    const m = newMarks();
    const root = repoWith({ steps: [step(m, 'a', 300), step(m, 'b', 300), step(m, 'c', 300)] });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    const [a, b, c] = ['a', 'b', 'c'].map((n) => interval(m, n));
    assert.ok(a.end <= b.start && b.end <= c.start, 'steps overlapped');
    assert.equal(r.logs.length, 4, r.text);
    assert.match(r.logs[0], /^PASS a \d+\.\ds$/);
    assert.match(r.logs[1], /^PASS b \d+\.\ds$/);
    assert.match(r.logs[2], /^PASS c \d+\.\ds$/);
    assert.equal(r.logs[3], 'gate: OK (3 steps)');
    assert.deepEqual(Object.keys(r.result.steps[0]).sort(), ['name', 'ok', 'run', 'seconds']);
  });
  test('without the new keys a failure skips the rest as an earlier step failed', async () => {
    const m = newMarks();
    const root = repoWith({ steps: [step(m, 'a', 50, { code: 1 }), step(m, 'b', 50)] });
    const r = await gateIn(root);
    assert.equal(r.code, 1);
    assert.equal(r.result.steps[1].skipped, 'an earlier step failed');
    assert.equal(started(m, 'b'), false);
    assert.doesNotMatch(r.text, /summary|wall clock/);
  });
  test('parallel steps with the default maxParallel still run one at a time', async () => {
    const m = newMarks();
    const root = repoWith({ steps: [step(m, 'a', 300, { keys: { parallel: true } }), step(m, 'b', 300, { keys: { parallel: true } })] });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    assert.ok(interval(m, 'a').end <= interval(m, 'b').start);
    assert.doesNotMatch(r.text, /summary|wall clock/);
  });
});

describe('gate parallel: concurrency', () => {
  test('opted-in steps overlap and never exceed maxParallel', async () => {
    const m = newMarks();
    const names = ['a', 'b', 'c', 'd', 'e'];
    const root = repoWith({ maxParallel: 2, steps: names.map((n) => step(m, n, 1000, { keys: { parallel: true } })) });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    const iv = names.map((n) => interval(m, n));
    assert.equal(maxOverlap(iv), 2, JSON.stringify(iv));
    const sum = iv.reduce((s, i) => s + (i.end - i.start), 0);
    const span = Math.max(...iv.map((i) => i.end)) - Math.min(...iv.map((i) => i.start));
    assert.ok(span < sum * 0.8, `span ${span}ms vs sum ${sum}ms`);
    assert.match(r.text, /gate: running up to 2 steps at a time/);
    assert.match(r.text, /gate: wall clock \d+\.\ds \(sum of step times \d+\.\ds, up to 2 at a time\)/);
    assert.match(r.logs.at(-1), /^gate: OK \(5 steps\)$/);
  });
  test('with enough slots the whole block runs at once', async () => {
    const m = newMarks();
    const names = ['a', 'b', 'c', 'd'];
    const root = repoWith({ maxParallel: 4, steps: names.map((n) => step(m, n, 800, { keys: { parallel: true } })) });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    assert.equal(maxOverlap(names.map((n) => interval(m, n))), 4);
    assert.ok(r.wall < 2 * 800 + 1500, `wall ${r.wall}ms`);
  });
  test('a barrier waits for the block before it and holds back the block after it', async () => {
    const m = newMarks();
    const p = { keys: { parallel: true } };
    const root = repoWith({ maxParallel: 3, steps: [step(m, 'a', 500, p), step(m, 'b', 300, p), step(m, 'bar', 300), step(m, 'd', 300, p), step(m, 'e', 300, p)] });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    const [a, b, bar, d, e] = ['a', 'b', 'bar', 'd', 'e'].map((n) => interval(m, n));
    assert.ok(maxOverlap([a, b]) === 2, 'a and b should overlap');
    assert.ok(bar.start >= Math.max(a.end, b.end), 'barrier started before the block finished');
    assert.ok(d.start >= bar.end && e.start >= bar.end, 'a later step started while the barrier ran');
    assert.ok(maxOverlap([d, e]) === 2, 'd and e should overlap');
  });
  test('a skipped barrier does not split the block; subproject steps join it', async () => {
    const m = newMarks();
    const p = { keys: { parallel: true } };
    const root = repoWith(
      { maxParallel: 3, steps: [step(m, 'a', 600, p), { ...step(m, 'later', 50), minTier: 'T3' }, step(m, 'b', 600, p)] },
      { subprojects: [{ path: 'sub', gate: [step(m, 'subtest', 600, p)] }] },
    );
    write(root, 'sub/file.txt', 'touched\n');
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    assert.equal(maxOverlap(['a', 'b', 'subtest'].map((n) => interval(m, n))), 3);
    assert.equal(started(m, 'later'), false);
    assert.match(r.text, /PASS sub: subtest/);
  });
  test('steps sharing a lock never overlap and run in config order, while others fill the free slots', async () => {
    const m = newMarks();
    const heavy = { keys: { parallel: true, locks: ['heavy'] } };
    const both = { keys: { parallel: true, locks: ['other', 'heavy'] } };
    const other = { keys: { parallel: true, locks: ['other'] } };
    const root = repoWith({
      maxParallel: 3,
      steps: [step(m, 'h1', 700, heavy), step(m, 'h2', 100, both), step(m, 'light', 600, { keys: { parallel: true } }), step(m, 'o', 100, other), step(m, 'h3', 100, heavy)],
    });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    const [h1, h2, light, o, h3] = ['h1', 'h2', 'light', 'o', 'h3'].map((n) => interval(m, n));
    assert.ok(h1.end <= h2.start, 'h2 started before h1 finished');
    assert.ok(h2.end <= h3.start, 'h3 overtook h2');
    // o's lock is free while h2 waits for h1, but h2 wants it too and comes first.
    assert.ok(h2.end <= o.start, 'o overtook h2 on the shared lock "other"');
    assert.equal(maxOverlap([h1, light]), 2, 'light did not run next to h1');
  });
});

describe('gate parallel: fail-fast', () => {
  test('a failure stops running steps with their grandchildren and starts nothing new', async () => {
    const m = newMarks();
    const p = { parallel: true };
    const root = repoWith({
      maxParallel: 2,
      steps: [
        step(m, 'slow', 6000, { extra: 'grandchild', keys: p }),
        step(m, 'boom', 400, { code: 1, keys: p }),
        step(m, 'next', 100, { keys: p }),
        step(m, 'after', 100),
      ],
    });
    const r = await gateIn(root);
    assert.equal(r.code, 1, r.text);
    assert.ok(r.wall < 5000, `gate waited for the slow step (${r.wall}ms)`);
    assert.match(r.text, /FAIL boom \d+\.\ds\noutput of boom/);
    assert.match(r.text, /STOP slow \d+\.\ds \(another step failed\)/);
    assert.equal(r.logs.at(-1), 'gate: FAILED');
    assert.equal(started(m, 'next'), false);
    assert.equal(started(m, 'after'), false);
    assert.equal(interval(m, 'slow'), null, 'slow step ran to the end');
    const steps = r.result.steps;
    assert.deepEqual(
      steps.map((s) => [s.name, s.ok ?? s.stopped ?? s.skipped]),
      [
        ['slow', 'another step failed'],
        ['boom', false],
        ['next', 'an earlier step failed'],
        ['after', 'an earlier step failed'],
      ],
    );
    assert.ok(steps[0].seconds > 0 && steps[0].ok === undefined, 'a stopped step must not count as run or failed');
    const gc = Number(fs.readFileSync(path.join(m, 'slow.grandchild'), 'utf8'));
    const deadline = Date.now() + 3000;
    while (alive(gc) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 100));
    assert.equal(alive(gc), false, `grandchild ${gc} still running`);
  });
});

describe('gate parallel: interrupt', () => {
  // On POSIX parallel steps run in their own process groups, so the terminal's Ctrl+C no longer
  // reaches them directly; the gate must pass the signal on. Windows delivers Ctrl+C to the whole
  // console, and a test cannot send it there.
  test('SIGINT to the gate reaches the running steps and their grandchildren', { skip: process.platform === 'win32' && 'POSIX only' }, async () => {
    const m = newMarks();
    const p = { parallel: true };
    const root = repoWith({ maxParallel: 2, exclusive: false, steps: [step(m, 'one', 20000, { extra: 'grandchild', keys: p }), step(m, 'two', 20000, { extra: 'grandchild', keys: p })] });
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--base', 'HEAD', '--tier', 'T2'], { cwd: root, stdio: 'ignore' });
    const exited = new Promise((res) => child.on('exit', (code) => res(code)));
    const grandchildFile = (n) => path.join(m, `${n}.grandchild`);
    const deadline = Date.now() + 10000;
    while (!(fs.existsSync(grandchildFile('one')) && fs.existsSync(grandchildFile('two'))) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
    child.kill('SIGINT');
    assert.equal(await exited, 130);
    for (const n of ['one', 'two']) {
      const gc = Number(fs.readFileSync(grandchildFile(n), 'utf8'));
      const until = Date.now() + 3000;
      while (alive(gc) && Date.now() < until) await new Promise((res) => setTimeout(res, 50));
      assert.equal(alive(gc), false, `grandchild of ${n} still running`);
    }
  });
  test('steps that ignore the signal are killed after the grace period, before the gate exits', { skip: process.platform === 'win32' && 'POSIX only' }, async () => {
    const m = newMarks();
    const root = repoWith({ maxParallel: 2, exclusive: false, steps: [step(m, 'deaf1', 30000, { extra: 'grandchild,deaf', keys: { parallel: true } }), step(m, 'deaf2', 30000, { extra: 'grandchild,deaf', keys: { parallel: true } })] });
    const { spawn } = await import('node:child_process');
    let out = '';
    const child = spawn(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--base', 'HEAD', '--tier', 'T2'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((res) => child.on('exit', (code) => res(code)));
    const grandchildFile = (n) => path.join(m, `${n}.grandchild`);
    const deadline = Date.now() + 10000;
    while (!(fs.existsSync(grandchildFile('deaf1')) && fs.existsSync(grandchildFile('deaf2'))) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
    const t0 = Date.now();
    child.kill('SIGINT');
    assert.equal(await exited, 130);
    const took = Date.now() - t0;
    assert.ok(took >= 4000 && took < 15000, `exited after ${took}ms`);
    // Checked right at exit, without waiting: the gate must not leave before its steps are gone.
    for (const n of ['deaf1', 'deaf2']) assert.equal(alive(Number(fs.readFileSync(grandchildFile(n), 'utf8'))), false, `grandchild of ${n} outlived the gate`);
    assert.match(out, /SIGINT received, stopping the running steps/);
    assert.match(out, /STOP deaf1 .*\(the gate was interrupted\)/);
    assert.match(out, /interrupted by SIGINT; no result written/);
  });
  test('a second SIGINT kills at once and the gate still waits for the steps to end', { skip: process.platform === 'win32' && 'POSIX only' }, async () => {
    const m = newMarks();
    const root = repoWith({ maxParallel: 2, exclusive: false, steps: [step(m, 'deaf1', 30000, { extra: 'grandchild,deaf', keys: { parallel: true } }), step(m, 'deaf2', 30000, { extra: 'grandchild,deaf', keys: { parallel: true } })] });
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--base', 'HEAD', '--tier', 'T2'], { cwd: root, stdio: 'ignore' });
    const exited = new Promise((res) => child.on('exit', (code) => res(code)));
    const grandchildFile = (n) => path.join(m, `${n}.grandchild`);
    const deadline = Date.now() + 10000;
    while (!(fs.existsSync(grandchildFile('deaf1')) && fs.existsSync(grandchildFile('deaf2'))) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
    const t0 = Date.now();
    child.kill('SIGINT');
    await new Promise((res) => setTimeout(res, 300));
    child.kill('SIGINT');
    assert.equal(await exited, 130);
    const took = Date.now() - t0;
    assert.ok(took < 3000, `second SIGINT did not kill at once (${took}ms)`);
    for (const n of ['deaf1', 'deaf2']) assert.equal(alive(Number(fs.readFileSync(grandchildFile(n), 'utf8'))), false, `grandchild of ${n} outlived the gate`);
  });
});

describe('gate parallel: reporting', () => {
  test('PASS lines follow finishing order, the summary and the result file follow config order', async () => {
    const m = newMarks();
    const p = { keys: { parallel: true } };
    const root = repoWith({ maxParallel: 3, steps: [step(m, 'first', 1200, p), step(m, 'second', 100, p), step(m, 'third', 600, p), { name: 'skipped', run: 'node -e "0"', minTier: 'T3' }] });
    const r = await gateIn(root);
    assert.equal(r.code, 0, r.text);
    const pass = r.logs.filter((l) => l.startsWith('PASS ')).map((l) => l.split(' ')[1]);
    assert.deepEqual(pass, ['second', 'third', 'first']);
    const at = r.logs.indexOf('gate: summary in config order:');
    assert.ok(at > 0, r.text);
    assert.match(r.logs[at + 1], /^ {2}PASS first \d+\.\ds$/);
    assert.match(r.logs[at + 2], /^ {2}PASS second /);
    assert.match(r.logs[at + 3], /^ {2}PASS third /);
    assert.equal(r.logs[at + 4], '  SKIP skipped (needs T3)');
    assert.deepEqual(
      r.result.steps.map((s) => s.name),
      ['first', 'second', 'third', 'skipped'],
    );
    assert.ok(r.result.steps[0].seconds >= 1.1 && r.result.steps[1].seconds < 1.1, JSON.stringify(r.result.steps));
  });

  test('--post-status names the step that failed, not the stopped ones', async () => {
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-par-remote-'));
    git(remote, 'init', '-q', '--bare');
    const m = newMarks();
    const p = { parallel: true };
    const root = repoWith({ maxParallel: 3, steps: [step(m, 'slow', 5000, { keys: p }), step(m, 'broken', 300, { code: 1, keys: p })] });
    git(root, 'remote', 'add', 'origin', remote);
    git(root, 'push', '-q', '-u', 'origin', 'dev');
    const calls = [];
    const gh = (file, args) => {
      calls.push(args);
      return args[0] === 'repo' ? JSON.stringify({ nameWithOwner: 'acme/app' }) : '{}';
    };
    const r = await gateIn(root, { postStatus: true, base: 'origin/dev', deps: { gh } });
    assert.equal(r.code, 1, r.text);
    const post = calls.find((a) => a[0] === 'api');
    assert.ok(post, r.text);
    assert.ok(post.includes('state=failure'));
    assert.ok(post.includes('description=T2: broken failed locally'), post.join(' '));
  });

  test('--dry-run shows the parallel blocks and locks', () => {
    const root = repoWith({
      maxParallel: 3,
      steps: [
        { name: 'install', run: 'node -e "0"' },
        { name: 'lint', run: 'node -e "0"', parallel: true },
        { name: 'build', run: 'node -e "0"', parallel: true, locks: ['heavy'] },
        { name: 'e2e', run: 'node -e "0"', parallel: true, minTier: 'T3' },
        { name: 'visual', run: 'node -e "0"' },
        { name: 'docs', run: 'node -e "0"', parallel: true },
      ],
    });
    const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--base', 'HEAD', '--tier', 'T2', '--dry-run'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /up to 3 steps at a time/);
    assert.match(r.stdout, /RUN {2}install: node -e "0" {2}\[alone\]/);
    assert.match(r.stdout, /RUN {2}lint: .*\[parallel block 1\]/);
    assert.match(r.stdout, /RUN {2}build: .*\[parallel block 1, lock heavy\]/);
    assert.match(r.stdout, /SKIP e2e \(needs T3\)/);
    assert.match(r.stdout, /RUN {2}visual: .*\[alone\]/);
    assert.match(r.stdout, /RUN {2}docs: .*\[parallel block 2\]/);
    const seq = spawnSync(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--base', 'HEAD', '--tier', 'T2', '--dry-run', '--max-parallel', '1'], { cwd: root, encoding: 'utf8' });
    assert.doesNotMatch(seq.stdout, /parallel block|at a time/);
    assert.match(seq.stdout, /RUN {2}lint: node -e "0"\n/);
  });

  test('--max-parallel rejects a bad value', () => {
    const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--max-parallel', '0'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--max-parallel/);
  });
});

describe('gate parallel: schema', () => {
  test('the new keys validate, in the gate and in subproject steps', () => {
    const project = {
      ...PROJECT,
      gate: { steps: ['lint', { run: 'test', parallel: true, locks: ['heavy', 'db'] }], maxParallel: 3 },
      subprojects: [{ path: 'sub', gate: [{ name: 't', run: 'pnpm test', parallel: true }] }],
    };
    assert.deepEqual(validateProject(project), []);
  });
  test('bad values are rejected', () => {
    assert.ok(validateProject({ ...PROJECT, gate: { steps: [], maxParallel: 0 } }).some((p) => p.includes('gate.maxParallel')));
    assert.ok(validateProject({ ...PROJECT, gate: { steps: [], maxParallel: 1.5 } }).some((p) => p.includes('gate.maxParallel')));
    assert.ok(validateProject({ ...PROJECT, gate: { steps: [{ run: 'x', parallel: 'yes' }] } }).length > 0);
    assert.ok(validateProject({ ...PROJECT, gate: { steps: [{ run: 'x', locks: 'heavy' }] } }).length > 0);
  });
  test('the example config validates', () => {
    const example = JSON.parse(fs.readFileSync(EXAMPLE, 'utf8'));
    delete example.$schema;
    assert.deepEqual(validateProject(example), []);
  });
});
