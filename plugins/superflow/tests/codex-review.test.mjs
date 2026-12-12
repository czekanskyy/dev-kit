// codex-review.mjs and review.codex.enabled: run alone, even with --effort, it keeps the 0.5.0 opt-out
// (exit 3) and the configured model; given --caller-config by review step 4, whose own config decided
// that the pass applies, the config of the checkout it runs in (a worktree of the head under review)
// can neither turn it off nor pick the model.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'codex-review.mjs');

/** A home whose installed plugins hold a fake Codex companion that logs its arguments. */
function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-codex-home-'));
  const plugin = path.join(dir, 'plugins', 'codex-fake');
  fs.mkdirSync(path.join(plugin, 'scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(plugin, 'scripts', 'codex-companion.mjs'),
    "import fs from 'node:fs';\nfs.writeFileSync(process.env.FAKE_LOG, JSON.stringify(process.argv.slice(2)));\nconsole.log('1. FAKE-FINDING');\nconsole.log('APPROVE');\n",
  );
  fs.mkdirSync(path.join(dir, '.claude', 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { codex: [{ installPath: plugin }] } }));
  return dir;
}

/** A repo with a base branch, one commit past it, and a config that turns Codex off (or on) and names a model. */
function repo(enabled = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-codex-repo-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd: dir });
  git('init', '-q');
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, '.claude', 'workflow.json'), `${JSON.stringify({ project: 'demo', review: { codex: { enabled, T3: { model: 'head-model', effort: 'low' } } } })}\n`);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('branch', 'base');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'b\n');
  git('commit', '-q', '-am', 'change');
  return dir;
}

function codexReview(args, { enabled = false } = {}) {
  const h = home();
  const log = path.join(h, 'calls.json');
  const env = { ...process.env, HOME: h, USERPROFILE: h, FAKE_LOG: log };
  const r = spawnSync(process.execPath, [SCRIPT, '--tier', 'T3', '--base', 'base', ...args], { cwd: repo(enabled), encoding: 'utf8', env });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, argv: fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : null };
}

describe('codex-review.mjs and review.codex.enabled', () => {
  test('run alone in a checkout that turns Codex off, with or without --effort, it exits 3 and calls nothing (as in 0.5.0)', () => {
    for (const args of [[], ['--effort', 'high']]) {
      const r = codexReview(args);
      assert.equal(r.status, 3, r.out);
      assert.match(r.out, /CODEX_UNAVAILABLE: disabled/);
      assert.equal(r.argv, null);
    }
  });

  test('run alone with --effort in a checkout that has Codex on, it keeps the configured model', () => {
    const r = codexReview(['--effort', 'high'], { enabled: true });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.argv[r.argv.indexOf('--model') + 1], 'head-model');
    assert.equal(r.argv[r.argv.indexOf('--effort') + 1], 'high');
  });

  test('given --caller-config, that checkout neither turns it off nor picks the model', () => {
    const r = codexReview(['--effort', 'high', '--caller-config']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /FAKE-FINDING/);
    assert.ok(!r.argv.includes('--model'), 'no model from the checkout');
    assert.equal(r.argv[r.argv.indexOf('--effort') + 1], 'high');
  });

  test('it tells Codex to read the range raw', () => {
    const r = codexReview(['--caller-config']);
    assert.equal(r.status, 0, r.out);
    assert.ok(r.argv.some((a) => a.includes('git diff --no-ext-diff --no-textconv') && a.includes('git show --no-textconv') && a.includes('git log -p --no-textconv')), r.argv.join(' '));
  });

  test('given --caller-config without --effort, the effort is high, never the checkout\'s', () => {
    const r = codexReview(['--caller-config']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.argv[r.argv.indexOf('--effort') + 1], 'high', 'the checkout names low');
  });
});
