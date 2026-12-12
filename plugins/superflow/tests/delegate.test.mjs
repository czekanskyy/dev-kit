// delegate.mjs (spec criterion 28, task 4.6): a read-only second opinion from Codex or Grok on a
// diff, a plan or a decision. Fake CLIs stand in for both: a fake Codex companion found through a
// fake home's installed_plugins.json, and a fake `grok` on PATH. Exit codes as codex-review.mjs had
// them: 0 opinion printed, 3 the CLI is unavailable (the caller goes on single-family), 1 an error or
// a CLI that changed a file (named, its opinion thrown away).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { git, initRepo, write } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, '..');
const SCRIPT = path.join(PLUGIN, 'scripts', 'delegate.mjs');
const FAKE = path.join(HERE, 'fixtures', 'fake-cli', 'fake-cli.mjs');
const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/** The folder of the git that runs these tests, so a PATH can hold git and nothing else of ours. */
const GIT_DIR = path.dirname(
  spawnSync(process.platform === 'win32' ? 'where' : 'which', ['git'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0].trim(),
);

/** A repo on branch dev: a commit on `base`, then one more commit changing src/a.js. */
function repo() {
  const dir = initRepo('superflow-delegate-');
  write(dir, 'src/a.js', 'export const a = 1;\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'branch', 'base');
  write(dir, 'src/a.js', 'export const a = 2;\n');
  git(dir, 'commit', '-q', '-am', 'change');
  return dir;
}

/** A home whose installed_plugins.json points at a copy of the fake as the Codex companion. */
function home({ codex = true } = {}) {
  const dir = tmp('superflow-home-');
  if (codex) {
    const install = path.join(dir, '.claude', 'plugins', 'cache', 'openai-codex', 'codex', '1.0.0');
    fs.mkdirSync(path.join(install, 'scripts'), { recursive: true });
    fs.copyFileSync(FAKE, path.join(install, 'scripts', 'codex-companion.mjs'));
    write(dir, '.claude/plugins/installed_plugins.json', `${JSON.stringify({ version: 2, plugins: { 'codex@openai-codex': [{ installPath: install }] } }, null, 2)}\n`);
  }
  return dir;
}

/** A folder holding a fake `grok` (a shell script on POSIX, a .cmd on Windows) that runs the fake. */
function grokBin() {
  const dir = tmp('superflow-bin-');
  fs.copyFileSync(FAKE, path.join(dir, 'fake-cli.mjs'));
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'grok.cmd'), `@"${process.execPath}" "%~dp0fake-cli.mjs" %*\r\n`);
  } else {
    fs.writeFileSync(path.join(dir, 'grok'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake-cli.mjs" "$@"\n`);
    fs.chmodSync(path.join(dir, 'grok'), 0o755);
  }
  return dir;
}

/**
 * Runs delegate.mjs in cwd with a clean environment: the fake home, PATH = [bin] + git, the fake's
 * mode and log, and Windows' default program search (the current folder first) back on.
 */
function delegate(cwd, args, { mode = 'ok', codex = true, grok = true, marker = '', pathBefore = [], gitPath = GIT_DIR, env: extra = {} } = {}) {
  const log = path.join(tmp('superflow-log-'), 'calls.jsonl');
  const h = home({ codex });
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(path|home|userprofile|fake_cli_\w+|nodefaultcurrentdirectoryinexepath)$/i.test(k)) env[k] = v;
  Object.assign(env, {
    HOME: h,
    USERPROFILE: h,
    PATH: [...(grok ? [grokBin()] : []), ...pathBefore, ...(gitPath ? [gitPath] : [])].join(path.delimiter),
    FAKE_CLI_MODE: mode,
    FAKE_CLI_LOG: log,
    FAKE_CLI_MARKER: marker,
    ...extra,
  });
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env, encoding: 'utf8', timeout: 60_000 });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { status: r.status, out: `${r.stdout}${r.stderr}`, stdout: r.stdout, calls };
}

/** The one CLI call of a run, asserted to exist (so a missing call fails as an assertion). */
function only(r) {
  assert.equal(r.calls.length, 1, `one CLI call expected: ${r.out}`);
  return r.calls[0];
}

const worktrees = (dir) => git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;
const status = (dir) => git(dir, 'status', '--porcelain', '--untracked-files=all');

describe('delegate.mjs as a module and a command', () => {
  test('importing it runs nothing (main-module guard) and exposes the tree check', async () => {
    const mod = await import(pathToFileURL(SCRIPT).href);
    assert.equal(typeof mod.treeState, 'function');
    assert.equal(typeof mod.treeChanges, 'function');
    assert.equal(typeof mod.parseArgs, 'function');
  });

  test('--help prints the usage and calls no CLI', () => {
    const r = delegate(repo(), ['--help']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /Usage: node delegate\.mjs <diff\|plan\|decision>/);
    assert.deepEqual(r.calls, []);
  });

  test('a call through a linked plugin folder runs (a junction on Windows, a symlink elsewhere)', () => {
    const link = path.join(tmp('superflow-link-'), 'plugin');
    fs.symlinkSync(PLUGIN, link, process.platform === 'win32' ? 'junction' : 'dir');
    const r = spawnSync(process.execPath, [path.join(link, 'scripts', 'delegate.mjs'), '--help'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Usage: node delegate\.mjs/, 'the main-module guard follows the link');
  });

  test('an unknown mode or CLI is an error (exit 1) and calls no CLI', () => {
    const dir = repo();
    for (const args of [['review', '--base', 'base'], ['diff', '--cli', 'gemini', '--base', 'base'], []]) {
      const r = delegate(dir, args);
      assert.equal(r.status, 1, `${args.join(' ')}: ${r.out}`);
      assert.deepEqual(r.calls, []);
    }
  });

  test('the tree check names a file that appears, changes or goes, and nothing when the tree is the same', async () => {
    const { treeState, treeChanges } = await import(pathToFileURL(SCRIPT).href);
    assert.equal(typeof treeState, 'function');
    assert.equal(typeof treeChanges, 'function');
    const dir = repo();
    write(dir, 'src/b.js', 'b\n');
    const before = treeState(dir);
    assert.deepEqual(treeChanges(before, treeState(dir)), []);
    write(dir, 'src/b.js', 'b changed\n');
    write(dir, 'new.txt', 'n\n');
    fs.rmSync(path.join(dir, 'src', 'a.js'));
    assert.deepEqual(treeChanges(before, treeState(dir)).sort(), ['new.txt', 'src/a.js', 'src/b.js']);
  });
});

describe('Codex (through the Codex plugin companion, read-only)', () => {
  test('reviews the range from the merge base with --base to HEAD, read-only, and prints the opinion', () => {
    const dir = repo();
    const mb = git(dir, 'merge-base', 'base', 'HEAD').trim();
    write(dir, 'specs/x.md', '# Spec\n');
    const r = delegate(dir, ['diff', '--base', 'base', '--tier', 'T2', '--spec', 'specs/x.md']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /FAKE-FINDING/);
    assert.match(r.stdout, /APPROVE/);
    const call = only(r);
    assert.equal(call.role, 'codex');
    assert.equal(call.argv[0], 'task');
    assert.ok(call.argv.includes('--fresh'));
    assert.ok(!call.argv.includes('--write'), 'Codex never gets write access');
    assert.equal(fs.realpathSync(call.cwd), fs.realpathSync(dir));
    const prompt = call.argv.at(-1);
    assert.match(prompt, new RegExp(`${mb}\\.\\.HEAD`));
    assert.match(prompt, /REVIEW ONLY/);
    assert.match(prompt, /specs\/x\.md/);
    assert.equal(call.argv[call.argv.indexOf('--effort') + 1], 'high', 'effort defaults to high');
    assert.match(prompt, /git diff --no-ext-diff --no-textconv/, 'Codex reads the range raw');
    assert.match(prompt, /git show --no-textconv/);
    assert.match(prompt, /git log -p --no-textconv/);
  });

  test('takes model and effort from review.codex per tier, --model and --effort win, and --caller-config takes no model or effort from the checkout', () => {
    const dir = repo();
    write(dir, '.claude/workflow.json', `${JSON.stringify({ project: 'demo', review: { codex: { T2risk: { model: 'm-two', effort: 'medium' }, T3: { model: 'm-three', effort: 'xhigh' } } } })}\n`);
    const t3 = only(delegate(dir, ['diff', '--base', 'base', '--tier', 'T3'])).argv;
    assert.equal(t3[t3.indexOf('--model') + 1], 'm-three');
    assert.equal(t3[t3.indexOf('--effort') + 1], 'xhigh');
    assert.match(t3.at(-1), /Adversarial review/);
    const t2 = only(delegate(dir, ['diff', '--base', 'base', '--tier', 'T2', '--model', 'm-x', '--effort', 'low'])).argv;
    assert.equal(t2[t2.indexOf('--model') + 1], 'm-x');
    assert.equal(t2[t2.indexOf('--effort') + 1], 'low');
    const plain = only(delegate(dir, ['diff', '--base', 'base', '--tier', 'T3', '--effort', 'high'])).argv;
    assert.equal(plain[plain.indexOf('--model') + 1], 'm-three', 'a plain --effort keeps the configured model');
    const caller = only(delegate(dir, ['diff', '--base', 'base', '--tier', 'T3', '--effort', 'high', '--caller-config'])).argv;
    assert.ok(!caller.includes('--model'), 'the caller read its own config, so this checkout picks no model');
    assert.equal(caller[caller.indexOf('--effort') + 1], 'high');
    const noEffort = only(delegate(dir, ['diff', '--base', 'base', '--tier', 'T3', '--caller-config'])).argv;
    assert.equal(noEffort[noEffort.indexOf('--effort') + 1], 'high', 'with --caller-config the effort is never the checkout\'s (xhigh)');
  });

  test('exit 3 when the companion is not installed, out of credits or not logged in', () => {
    const dir = repo();
    const missing = delegate(dir, ['diff', '--base', 'base'], { codex: false });
    assert.equal(missing.status, 3, missing.out);
    assert.match(missing.stdout, /^CODEX_UNAVAILABLE: /m);
    for (const mode of ['credits', 'limit', 'missing', 'auth']) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode });
      assert.equal(r.status, 3, `${mode}: ${r.out}`);
      assert.match(r.stdout, /^CODEX_UNAVAILABLE: /m);
    }
    const credits = delegate(dir, ['diff', '--base', 'base'], { mode: 'credits' });
    assert.match(credits.stdout, /Your workspace is out of credits/, 'the reason is kept');
    // Progress lines that quote login or api_key code are not a reason: only the end of the output counts.
    const quoted = delegate(dir, ['diff', '--base', 'base'], { mode: 'quoted' });
    assert.equal(quoted.status, 1, quoted.out);
  });

  test('review.codex.enabled false stops a call (exit 3, as in 0.5.0), even with --effort, but not one given --caller-config', () => {
    const dir = repo();
    write(dir, '.claude/workflow.json', `${JSON.stringify({ project: 'demo', review: { codex: { enabled: false } } })}\n`);
    for (const args of [[], ['--effort', 'high']]) {
      const alone = delegate(dir, ['diff', '--base', 'base', ...args]);
      assert.equal(alone.status, 3, alone.out);
      assert.match(alone.out, /CODEX_UNAVAILABLE: disabled/);
      assert.deepEqual(alone.calls, []);
    }
    const r = delegate(dir, ['diff', '--base', 'base', '--effort', 'high', '--caller-config']);
    assert.equal(r.status, 0, r.out);
    assert.equal(only(r).role, 'codex');
  });

  test('any other failure is exit 1 with its output', () => {
    const r = delegate(repo(), ['diff', '--base', 'base'], { mode: 'error' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /something unrelated broke/);
  });

  test('a Codex run that writes a file fails, names the file and drops the opinion', () => {
    const dir = repo();
    const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'write' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /stray\.txt/);
    assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
  });

  test('a Codex run that changes a file already changed in the tree fails and names it', () => {
    const dir = repo();
    write(dir, 'src/a.js', 'export const a = 3;\n');
    const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'append' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /src\/a\.js/);
    assert.doesNotMatch(r.stdout, /APPROVE/);
  });

  test('a plan or a decision is reviewed from its file, with a prompt of its own', () => {
    const dir = repo();
    write(dir, 'docs/plan.md', '# Plan\n\n1. Do the thing.\n');
    const plan = delegate(dir, ['plan', '--file', 'docs/plan.md']);
    assert.equal(plan.status, 0, plan.out);
    assert.match(only(plan).argv.at(-1), /docs\/plan\.md/);
    assert.match(only(plan).argv.at(-1), /untestable/);
    const decision = delegate(dir, ['decision', '--file', 'docs/plan.md']);
    assert.match(only(decision).argv.at(-1), /strongest case against/);
    const none = delegate(dir, ['plan']);
    assert.equal(none.status, 1, 'a plan needs --file');
  });
});

describe('Grok (a temporary detached worktree, read-only flags, the tree checked)', () => {
  test('runs grok -p read-only in a worktree of its own at HEAD, with the diff in the request, and removes it', () => {
    const dir = repo();
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base', '--tier', 'T2']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /FAKE-FINDING/);
    const call = only(r);
    assert.equal(call.role, 'grok');
    assert.ok(call.argv.includes('-p'));
    assert.equal(call.argv[call.argv.indexOf('--sandbox') + 1], 'read-only');
    assert.equal(call.argv[call.argv.indexOf('--permission-mode') + 1], 'dontAsk');
    assert.ok(!call.argv.some((a) => /always-approve|yolo|bypass/i.test(a)));
    assert.equal(call.argv[call.argv.indexOf('--tools') + 1], 'read_file,grep,list_dir', 'no write, shell or web tool');
    const denied = call.argv.flatMap((a, i) => (call.argv[i - 1] === '--deny' ? [a] : []));
    assert.deepEqual(denied, ['MCPTool', 'Bash', 'Edit', 'Write', 'WebFetch'], 'deny rules win over allow rules of the Grok config');
    const inside = (p, root) => path.resolve(p).toLowerCase().startsWith(path.resolve(root).toLowerCase());
    assert.ok(!inside(call.cwd, dir) && !inside(call.cwd, fs.realpathSync.native(dir)), 'not in the checkout itself');
    assert.match(call.request ?? '', /\+export const a = 2;/, 'the request holds the diff');
    assert.match(call.request ?? '', /REVIEW ONLY/);
    assert.equal(worktrees(dir), 1, 'the temporary worktree is gone');
    assert.equal(status(dir), '', 'the checkout is untouched');
  });

  test('the diff in the request is read raw: no textconv driver of the config runs', () => {
    const dir = repo();
    const marker = `${dir}-textconv-ran`;
    write(dir, '.gitattributes', '*.js diff=conv\n');
    write(dir, 'tools/conv.cjs', `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran'); process.stdout.write(['CONV', 'ERTED'].join('') + '\\n');\n`);
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'driver');
    git(dir, 'config', 'diff.conv.textconv', `"${process.execPath.replace(/\\/g, '/')}" tools/conv.cjs`);
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base', '--tier', 'T2']);
    assert.equal(r.status, 0, r.out);
    const call = only(r);
    assert.match(call.request ?? '', /\+export const a = 2;/, 'the committed text');
    assert.doesNotMatch(call.request ?? '', /CONVERTED/);
    assert.equal(fs.existsSync(marker), false, 'the textconv script ran');
  });

  test('a Grok run that writes a file fails, names it, drops the opinion, and still removes its worktree', () => {
    const dir = repo();
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'write' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /stray\.txt/);
    assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
    assert.equal(worktrees(dir), 1);
    assert.equal(status(dir), '');
  });

  test('a Grok run that rewrites the .git file of its worktree fails on that alone, before any git ran there', () => {
    const dir = repo();
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'gitfile' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /grok changed the repository's git files \(no git ran after that\): <temporary worktree>\/\.git\b/);
    assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
    assert.equal(worktrees(dir), 1, 'the temporary worktree is gone');
  });

  test('a Grok run that sets core.fsmonitor fails and names the config, and no git of the check runs it', () => {
    const dir = repo();
    const marker = path.join(tmp('superflow-fsm-'), 'fsmonitor-ran');
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'gitconfig', marker });
    // Checked before any git call of this test, which would run the fsmonitor itself.
    assert.equal(fs.existsSync(marker), false, 'the fsmonitor ran');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /git files[^\n]*\.git\/config/);
  });

  test('a filter planted in the config or config.worktree, or a moved commondir, fails the call and no git runs it', () => {
    for (const [cli, mode, file] of [
      ['codex', 'filter', /\.git\/config\b.*\.git\/info\/attributes|\.git\/info\/attributes.*\.git\/config\b/],
      ['codex', 'worktreeconfig', /\.git\/config\.worktree/],
      ['grok', 'filter', /\.git\/config\b/],
      ['grok', 'commondir', /\.git\/worktrees\/[^/,\s]+\/commondir/],
    ]) {
      const dir = repo();
      // Without the extension git ignores config.worktree, and the planted filter could not run.
      if (mode === 'worktreeconfig') git(dir, 'config', 'extensions.worktreeConfig', 'true');
      const marker = path.join(tmp('superflow-filter-'), 'filter-ran');
      const r = delegate(dir, ['diff', '--cli', cli, '--base', 'base'], { mode, marker });
      // Before any git call of this test, which would run the filter itself.
      assert.equal(fs.existsSync(marker), false, `${cli} ${mode}: the planted filter ran`);
      assert.equal(r.status, 1, `${cli} ${mode}: ${r.out}`);
      assert.match(r.out, file, `${cli} ${mode}`);
      assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
    }
  });

  test('a filter planted in a submodule or in an included config of the working tree runs nothing, and the call fails', () => {
    const subRepo = initRepo('superflow-sub-');
    write(subRepo, 'f.txt', 'f\n');
    git(subRepo, 'add', '.');
    git(subRepo, 'commit', '-q', '-m', 'sub');
    const withSub = repo();
    git(withSub, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', subRepo.replace(/\\/g, '/'), 'sub');
    git(withSub, 'commit', '-q', '-m', 'add sub');
    const withInclude = repo();
    write(withInclude, '.gitconfig', '[core]\n\tquotepath = false\n');
    git(withInclude, 'config', 'include.path', '../.gitconfig');
    for (const [dir, mode, file] of [
      [withSub, 'submodule', null],
      [withInclude, 'include', /\.gitconfig/],
    ]) {
      const marker = path.join(tmp('superflow-filter-'), 'filter-ran');
      const r = delegate(dir, ['diff', '--base', 'base'], { mode, marker });
      assert.equal(fs.existsSync(marker), false, `${mode}: the planted filter ran`);
      if (mode === 'include') {
        assert.equal(r.status, 1, `${mode}: ${r.out}`);
        assert.match(r.out, file, mode);
      }
    }
  });

  test('a write that git itself would not see (same size and times, skip-worktree) fails the call', () => {
    for (const mode of ['samesize', 'skipworktree']) {
      const dir = repo();
      // An old file whose stat the index holds: git rehashes only a file that looks changed or racy.
      const old = new Date(Date.now() - 3600_000);
      fs.utimesSync(path.join(dir, 'src', 'a.js'), old, old);
      git(dir, 'update-index', '--refresh');
      const r = delegate(dir, ['diff', '--base', 'base'], { mode });
      assert.equal(r.status, 1, `${mode}: ${r.out}`);
      assert.match(r.out, /src\/a\.js/, mode);
      assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
    }
  });

  test('after the run no git runs a driver of the user\'s own config, whose program the CLI could have rewritten', () => {
    for (const cli of ['codex', 'grok']) {
      const dir = repo();
      write(dir, '.gitignore', '.venv/\n');
      write(dir, '.gitattributes', '*.ipynb filter=strip\n');
      write(dir, 'nb.ipynb', '{}\n');
      git(dir, 'add', '.');
      git(dir, 'commit', '-q', '-m', 'notebook');
      const program = path.join(dir, '.venv', process.platform === 'win32' ? 'strip.cmd' : 'strip.sh');
      write(dir, path.relative(dir, program), process.platform === 'win32' ? '@more\r\n' : '#!/bin/sh\ncat\n');
      if (process.platform !== 'win32') fs.chmodSync(program, 0o755);
      git(dir, 'config', 'filter.strip.clean', program.replace(/\\/g, '/'));
      const marker = path.join(tmp('superflow-venv-'), 'filter-ran');
      const r = delegate(dir, ['diff', '--cli', cli, '--base', 'base'], { mode: 'venvfilter', marker });
      assert.equal(fs.existsSync(marker), false, `${cli}: the rewritten filter program ran`);
      // The rewrite itself, in an ignored folder, is a change (criterion 28: a written file is named).
      assert.equal(r.status, 1, `${cli}: ${r.out}`);
      assert.match(r.out, /\.venv\/strip\.(cmd|sh)\b/, cli);
    }
  });

  test('a git program put on PATH during the run is never run: git is found once, before the CLI', () => {
    for (const cli of ['codex', 'grok']) {
      const r = delegate(repo(), ['diff', '--cli', cli, '--base', 'base'], { mode: 'pathgit' });
      assert.equal(r.status, 0, `${cli}: ${r.out}`);
      assert.match(r.stdout, /FAKE-FINDING/);
    }
  });

  test('a write inside an ignored folder or a submodule fails the call and names the file', () => {
    const dir = repo();
    write(dir, '.gitignore', 'node_modules/\n');
    git(dir, 'add', '.gitignore');
    git(dir, 'commit', '-q', '-m', 'ignore');
    write(dir, 'node_modules/pkg/index.js', 'module.exports = 1;\n');
    const subRepo = initRepo('superflow-sub-');
    write(subRepo, 'f.txt', 'f\n');
    git(subRepo, 'add', '.');
    git(subRepo, 'commit', '-q', '-m', 'sub');
    git(dir, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', subRepo.replace(/\\/g, '/'), 'sub');
    git(dir, 'commit', '-q', '-m', 'add sub');
    const quiet = delegate(dir, ['diff', '--base', 'base']);
    assert.equal(quiet.status, 0, `an unchanged ignored folder and submodule raise nothing: ${quiet.out}`);
    for (const [file, text] of [
      ['node_modules/pkg/index.js', 'module.exports = 2;\n'],
      ['sub/f.txt', 'changed\n'],
    ]) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: file, FAKE_CLI_TEXT: text } });
      assert.equal(r.status, 1, `${file}: ${r.out}`);
      assert.match(r.out, new RegExp(file.replace(/[./]/g, (c) => `\\${c}`)));
    }
    // A submodule's files are compared by content: a write that keeps the size and the times (whole
    // seconds, so that putting them back is exact) shows.
    const old = new Date('2020-01-01T00:00:00Z');
    fs.utimesSync(path.join(dir, 'sub', 'f.txt'), old, old);
    const size = fs.statSync(path.join(dir, 'sub', 'f.txt')).size;
    const kept = delegate(dir, ['diff', '--base', 'base'], { mode: 'keepmeta', env: { FAKE_CLI_FILE: 'sub/f.txt', FAKE_CLI_TEXT: 'x'.repeat(size - 1) + '\n' } });
    assert.equal(kept.status, 1, kept.out);
    assert.match(kept.out, /sub\/f\.txt/);
  });

  test('no false alarm from a store hard link, another checkout of the repository, a nested repository\'s own data, or a temp folder in the repository', () => {
    const dir = repo();
    write(dir, '.gitignore', 'node_modules/\n.claude/worktrees/\nvendor/\n');
    git(dir, 'add', '.gitignore');
    git(dir, 'commit', '-q', '-m', 'ignore');
    write(dir, 'node_modules/pkg/index.js', 'module.exports = 1;\n');
    git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
    const nested = path.join(dir, 'vendor', 'lib');
    fs.mkdirSync(nested, { recursive: true });
    git(nested, 'init', '-q');
    write(nested, 'x.txt', 'x\n');
    git(nested, 'add', '.');
    git(nested, 'commit', '-q', '-m', 'lib');
    const store = tmp('superflow-store-');
    for (const [file, text, status] of [
      ['.claude/worktrees/w1/src/a.js', 'another session\n', 0],
      ['vendor/lib/.git/FETCH_HEAD', 'fetched\n', 0],
      ['vendor/lib/x.txt', 'written\n', 1],
    ]) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: file, FAKE_CLI_TEXT: text } });
      assert.equal(r.status, status, `${file}: ${r.out}`);
    }
    for (const [where, args] of [
      ['.', ['worktree', 'add', '-q', '--detach', '.claude/worktrees/w2', 'HEAD']],
      ['.', ['worktree', 'remove', '--force', '.claude/worktrees/w2']],
      ['vendor/lib', ['update-server-info']],
      ['vendor/lib', ['config', 'branch.x.remote', 'origin']],
      ['.', ['config', 'branch.dev.description', 'line one\nline two\n']],
    ]) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'gitin', env: { FAKE_CLI_FILE: where, FAKE_CLI_TEXT: JSON.stringify(args) } });
      assert.equal(r.status, 0, `git ${args.join(' ')} in ${where}: ${r.out}`);
    }
    if (process.platform === 'win32') {
      // Run from a folder whose drive letter is lower case, as some terminals give it.
      const lower = dir.replace(/^[A-Z]:/, (d) => d.toLowerCase());
      const wrote = delegate(lower, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: '.claude/worktrees/w1/src/a.js', FAKE_CLI_TEXT: 'another session again\n' } });
      assert.equal(wrote.status, 0, `from ${lower}: ${wrote.out}`);
      const added = delegate(lower, ['diff', '--base', 'base'], {
        mode: 'gitin',
        env: { FAKE_CLI_FILE: '.', FAKE_CLI_TEXT: JSON.stringify(['worktree', 'add', '-q', '--detach', '.claude/worktrees/w3', 'HEAD']) },
      });
      assert.equal(added.status, 0, `a worktree added, from ${lower}: ${added.out}`);
    }
    // A new folder whose planted .git file names an existing worktree record is no checkout: its files count.
    const w1Record = path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim(), 'worktrees', 'w1').replace(/\\/g, '/');
    const fake = delegate(dir, ['diff', '--base', 'base'], {
      mode: 'writefiles',
      env: { FAKE_CLI_TEXT: JSON.stringify({ 'node_modules/evil/.git': `gitdir: ${w1Record}\n`, 'node_modules/evil/index.js': 'evil\n' }) },
    });
    assert.equal(fake.status, 1, fake.out);
    assert.match(fake.out, /node_modules\/evil\/index\.js/);
    const linked = delegate(dir, ['diff', '--base', 'base'], {
      mode: 'hardlink',
      env: { FAKE_CLI_FILE: 'node_modules/pkg/index.js', FAKE_CLI_TEXT: path.join(store, 'index.js') },
    });
    assert.equal(linked.status, 0, `a hard link made elsewhere is no write: ${linked.out}`);
    const temp = path.join(dir, 'node_modules', '.tmp');
    fs.mkdirSync(temp, { recursive: true });
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { env: { TMP: temp, TEMP: temp, TMPDIR: temp } });
    assert.equal(r.status, 0, `the scratch folder of delegate itself is no change: ${r.out}`);
  });

  test('a rewritten .git file, or a config or hook written in a nested repository, a submodule\'s git folder or another checkout, fails the call', () => {
    const dir = repo();
    write(dir, '.gitignore', '.claude/worktrees/\nvendor/\n');
    git(dir, 'add', '.gitignore');
    git(dir, 'commit', '-q', '-m', 'ignore');
    const nested = path.join(dir, 'vendor', 'lib');
    fs.mkdirSync(nested, { recursive: true });
    git(nested, 'init', '-q');
    write(nested, 'x.txt', 'x\n');
    git(nested, 'add', '.');
    git(nested, 'commit', '-q', '-m', 'lib');
    const subRepo = initRepo('superflow-sub-');
    write(subRepo, 'f.txt', 'f\n');
    git(subRepo, 'add', '.');
    git(subRepo, 'commit', '-q', '-m', 'sub');
    git(dir, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', subRepo.replace(/\\/g, '/'), 'sub');
    git(dir, 'commit', '-q', '-m', 'add sub');
    git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
    // A submodule's git folder inside the nested repository's own .git/modules.
    write(nested, '.git/modules/s/HEAD', 'ref: refs/heads/main\n');
    write(nested, '.git/modules/s/config', '[core]\n\tbare = false\n');
    const quiet = delegate(dir, ['diff', '--base', 'base']);
    assert.equal(quiet.status, 0, `unchanged, they raise nothing: ${quiet.out}`);
    const other = fs.readFileSync(path.join(dir, '.claude', 'worktrees', 'w1', '.git'), 'utf8');
    const planted = '[core]\n\tfsmonitor = planted\n';
    for (const [file, text] of [
      ['sub/.git', 'gitdir: ../elsewhere\n'],
      ['vendor/lib/.git/config', planted],
      ['vendor/lib/.git/config.worktree', planted],
      ['vendor/lib/.git/info/attributes', '*.txt filter=planted\n'],
      ['vendor/lib/.git/hooks/pre-commit', '#!/bin/sh\nexit 0\n'],
      ['vendor/lib/.git/modules/s/config', planted],
      ['vendor/lib/.git/commondir', '../elsewhere\n'],
      ['.git/modules/sub/config', planted],
      ['.git/worktrees/w1/commondir', '../../elsewhere\n'],
      ['.claude/worktrees/w1/.git', other.replace(/w1(\s*)$/, 'w2$1')],
    ]) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: file, FAKE_CLI_TEXT: text } });
      assert.equal(r.status, 1, `${file}: ${r.out}`);
      assert.match(r.out, new RegExp(`changed [^\\n]*${file.replace(/[./]/g, (c) => `\\${c}`)}`), file);
    }
  });

  test('a hook helper in a subfolder, a config a nested repository includes, or the outside git folder a nested .git file points at, changed by the CLI, fails the call', (t) => {
    const dir = repo();
    write(dir, '.gitignore', 'vendor/\n');
    git(dir, 'add', '.gitignore');
    git(dir, 'commit', '-q', '-m', 'ignore');
    const subRepo = initRepo('superflow-sub-');
    write(subRepo, 'f.txt', 'f\n');
    git(subRepo, 'add', '.');
    git(subRepo, 'commit', '-q', '-m', 'sub');
    git(dir, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', subRepo.replace(/\\/g, '/'), 'sub');
    git(dir, 'commit', '-q', '-m', 'add sub');
    write(dir, '.git/hooks/lib/check.sh', 'exit 0\n');
    // A hook that is a link to a shared script outside: the script counts, not only the link.
    const shared = path.join(tmp('superflow-shared-'), 'pre-push');
    fs.writeFileSync(shared, 'exit 0\n');
    let linkedHook = true;
    try {
      fs.symlinkSync(shared, path.join(dir, '.git', 'hooks', 'pre-push'), 'file');
    } catch {
      linkedHook = false; // file links need developer mode or admin rights on Windows
      t.diagnostic('no file links here: the cases of a hook linked to a shared script did not run');
    }
    // A hooks subfolder that is a link (a junction on Windows) to a shared folder outside.
    const sharedDir = tmp('superflow-sharedhooks-');
    fs.writeFileSync(path.join(sharedDir, 'lint.sh'), 'exit 0\n');
    fs.symlinkSync(sharedDir, path.join(dir, '.git', 'hooks', 'shared'), 'junction');
    write(dir, '.git/modules/sub/hooks/lib/check.sh', 'exit 0\n');
    const outside = tmp('superflow-include-');
    const included = path.join(outside, 'sub.gitconfig');
    fs.writeFileSync(included, '[user]\n\tname = x\n');
    // Written as git reads them: a quoted path with a comment, and a path on the header line.
    fs.appendFileSync(path.join(dir, '.git', 'modules', 'sub', 'config'), `[include]\n\tpath = "${included.replace(/\\/g, '/')}" # shared\n`);
    const nested = path.join(dir, 'vendor', 'lib');
    fs.mkdirSync(nested, { recursive: true });
    git(nested, 'init', '-q');
    const nestedIncluded = path.join(outside, 'lib.gitconfig');
    fs.writeFileSync(nestedIncluded, '[user]\n\tname = y\n');
    fs.appendFileSync(path.join(nested, '.git', 'config'), `[IncludeIf "gitdir:/"] path = ${nestedIncluded.replace(/\\/g, '/')} ; lib\n`);
    // A linked worktree of a repository outside, inside this tree: its git folder lies outside.
    const ext = initRepo('superflow-ext-');
    write(ext, 'e.txt', 'e\n');
    git(ext, 'add', '.');
    git(ext, 'commit', '-q', '-m', 'ext');
    git(ext, 'worktree', 'add', '-q', '--detach', path.join(dir, 'vendor', 'wt'), 'HEAD');
    // A condition with ] and an escaped quote, which ends no header.
    const bracketed = path.join(outside, 'bracket.gitconfig');
    fs.writeFileSync(bracketed, '[user]\n\tname = z\n');
    fs.appendFileSync(path.join(dir, '.git', 'modules', 'sub', 'config'), `[includeIf "gitdir/i:**/modules/[s]ub\\"x"]\n\tpath = ${bracketed.replace(/\\/g, '/')}\n`);
    // A global config's include, false for this checkout and two levels deep.
    const globalConfig = path.join(outside, 'global.gitconfig');
    const level1 = path.join(outside, 'level1.gitconfig');
    const level2 = path.join(outside, 'level2.gitconfig');
    fs.writeFileSync(globalConfig, `[includeIf "gitdir:/nowhere/"]\n\tpath = ${level1.replace(/\\/g, '/')}\n`);
    fs.writeFileSync(level1, `[include]\n\tpath = ${level2.replace(/\\/g, '/')}\n`);
    fs.writeFileSync(level2, '[user]\n\tname = w\n');
    // A nested repository whose .git is a link (a junction on Windows) to a git folder outside.
    const linkedRepo = initRepo('superflow-linkedgit-');
    fs.mkdirSync(path.join(dir, 'vendor', 'j'), { recursive: true });
    fs.symlinkSync(path.join(linkedRepo, '.git'), path.join(dir, 'vendor', 'j', '.git'), 'junction');
    const env = { GIT_CONFIG_GLOBAL: globalConfig };
    const quiet = delegate(dir, ['diff', '--base', 'base'], { env });
    assert.equal(quiet.status, 0, `unchanged, they raise nothing: ${quiet.out}`);
    const planted = '[core]\n\tfsmonitor = planted\n';
    for (const [file, name] of [
      ...(linkedHook ? [[shared, '.git/hooks/pre-push']] : []),
      [path.join(sharedDir, 'lint.sh'), '.git/hooks/shared/lint.sh'],
      [bracketed, bracketed.replace(/\\/g, '/')],
      [level2, level2.replace(/\\/g, '/')],
      [path.join(linkedRepo, '.git', 'config'), fs.realpathSync(path.join(linkedRepo, '.git', 'config')).replace(/\\/g, '/')],
      ['.git/hooks/lib/check.sh', '.git/hooks/lib/check.sh'],
      ['.git/modules/sub/hooks/lib/check.sh', '.git/modules/sub/hooks/lib/check.sh'],
      [included, included.replace(/\\/g, '/')],
      [nestedIncluded, nestedIncluded.replace(/\\/g, '/')],
      [path.join(ext, '.git', 'config'), path.join(ext, '.git', 'config').replace(/\\/g, '/')],
      [path.join(ext, '.git', 'worktrees', 'wt', 'config.worktree'), path.join(ext, '.git', 'worktrees', 'wt', 'config.worktree').replace(/\\/g, '/')],
    ]) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { ...env, FAKE_CLI_FILE: file, FAKE_CLI_TEXT: planted } });
      assert.equal(r.status, 1, `${name}: ${r.out}`);
      assert.ok(r.out.includes(name), `${name} is named: ${r.out}`);
    }
    // A linked hook, and the linked hooks folder, pointed at an identical copy.
    for (const link of [...(linkedHook ? ['.git/hooks/pre-push'] : []), '.git/hooks/shared']) {
      const relinked = delegate(dir, ['diff', '--base', 'base'], { mode: 'relink', env: { ...env, FAKE_CLI_FILE: link } });
      assert.equal(relinked.status, 1, `${link}: ${relinked.out}`);
      assert.ok(relinked.out.includes(link), `${link} is named: ${relinked.out}`);
    }
    // A nested repository whose git folder lies inside .git (made with --separate-git-dir).
    const privateDir = path.join(dir, '.git', 'private-repo');
    git(dir, 'init', '-q', `--separate-git-dir=${privateDir.replace(/\\/g, '/')}`, 'vendor/p');
    assert.equal(delegate(dir, ['diff', '--base', 'base'], { env }).status, 0);
    for (const file of ['config', 'hooks/pre-commit']) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { ...env, FAKE_CLI_FILE: path.join(privateDir, file), FAKE_CLI_TEXT: planted } });
      assert.equal(r.status, 1, `${file}: ${r.out}`);
      assert.ok(r.out.includes(`.git/private-repo/${file}`), `${file} is named: ${r.out}`);
    }
    // One made under .git/worktrees, where git keeps worktree records.
    const underRecords = path.join(dir, '.git', 'worktrees', 'private-repo');
    fs.mkdirSync(path.dirname(underRecords), { recursive: true });
    git(dir, 'init', '-q', `--separate-git-dir=${underRecords.replace(/\\/g, '/')}`, 'vendor/q');
    assert.equal(delegate(dir, ['diff', '--base', 'base'], { env }).status, 0);
    const recordWrite = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { ...env, FAKE_CLI_FILE: path.join(underRecords, 'config'), FAKE_CLI_TEXT: planted } });
    assert.equal(recordWrite.status, 1, recordWrite.out);
    assert.ok(recordWrite.out.includes('.git/worktrees/private-repo/config'), recordWrite.out);
    // One made inside a submodule's git folder beside its modules folder, and one inside a worktree record.
    git(dir, 'init', '-q', '--bare', path.join(dir, '.git', 'modules', 'lib').replace(/\\/g, '/'));
    git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w9', 'HEAD');
    for (const [inner, at] of [
      [path.join(dir, '.git', 'modules', 'lib', 'private'), 'vendor/r'],
      [path.join(dir, '.git', 'worktrees', 'w9', 'private'), 'vendor/s'],
    ]) {
      git(dir, 'init', '-q', `--separate-git-dir=${inner.replace(/\\/g, '/')}`, at);
      assert.equal(delegate(dir, ['diff', '--base', 'base'], { env }).status, 0);
      const w = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { ...env, FAKE_CLI_FILE: path.join(inner, 'config'), FAKE_CLI_TEXT: planted } });
      assert.equal(w.status, 1, `${at}: ${w.out}`);
      assert.ok(w.out.includes(`${path.relative(dir, inner).replace(/\\/g, '/')}/config`), w.out);
    }
  });

  test('another session\'s worktree added, written or removed during the call is not blamed, whether its folder is ignored or not', (t) => {
    for (const ignore of ['', '.claude/worktrees/*\n']) {
      const dir = repo();
      if (ignore) {
        write(dir, '.gitignore', ignore);
        git(dir, 'add', '.gitignore');
        git(dir, 'commit', '-q', '-m', 'ignore');
      }
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
      const wrote = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: '.claude/worktrees/w1/src/a.js', FAKE_CLI_TEXT: 'another session\n' } });
      assert.equal(wrote.status, 0, `a write in w1, ignore ${JSON.stringify(ignore)}: ${wrote.out}`);
      for (const args of [
        ['worktree', 'add', '-q', '--detach', '.claude/worktrees/w2', 'HEAD'],
        ['worktree', 'remove', '--force', '.claude/worktrees/w2'],
      ]) {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'gitin', env: { FAKE_CLI_FILE: '.', FAKE_CLI_TEXT: JSON.stringify(args) } });
        assert.equal(r.status, 0, `git ${args.join(' ')}, ignore ${JSON.stringify(ignore)}: ${r.out}`);
        // Named in a note, since what is in it is not checked.
        assert.match(r.out, /a worktree came or went during the codex call, not checked: \.claude\/worktrees\/w2\/ \((added|removed)\)/);
      }
      // A removal that fails on a locked file: git drops the record and leaves the .git file and the rest.
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w3', 'HEAD');
      const record = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'worktrees', 'w3');
      const failed = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify({ [record]: null }) } });
      assert.equal(failed.status, 0, `w3's removal failing, ignore ${JSON.stringify(ignore)}: ${failed.out}`);
      assert.match(failed.out, /not checked: \.claude\/worktrees\/w3\/ \(removed\)/);
    }
    // Seen halfway through its removal: git deletes the .git file first and the record last.
    for (const ignore of ['', '/.claude/worktrees/\n']) {
      const dir = repo();
      if (ignore) {
        write(dir, '.gitignore', ignore);
        git(dir, 'add', '.gitignore');
        git(dir, 'commit', '-q', '-m', 'ignore');
      }
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
      // A nested repository in it (an untracked clone), whose git files show once the .git is gone,
      // and a submodule, whose git folder lies in w1's record.
      git(path.join(dir, '.claude', 'worktrees', 'w1'), 'init', '-q', 'vendor/lib');
      const subRepo = initRepo('superflow-sub-');
      write(subRepo, 'f.txt', 'f\n');
      git(subRepo, 'add', '.');
      git(subRepo, 'commit', '-q', '-m', 'sub');
      git(path.join(dir, '.claude', 'worktrees', 'w1'), '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', subRepo.replace(/\\/g, '/'), 'x');
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'rmfile', env: { FAKE_CLI_FILE: '.claude/worktrees/w1/.git' } });
      assert.equal(r.status, 0, `w1 losing its .git first, ignore ${JSON.stringify(ignore)}: ${r.out}`);
      // A write in a worktree under removal counts.
      const w = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: '.claude/worktrees/w1/src/a.js', FAKE_CLI_TEXT: 'written\n' } });
      assert.equal(w.status, 1, `a write in what is left of w1, ignore ${JSON.stringify(ignore)}: ${w.out}`);
      assert.match(w.out, /\.claude\/worktrees\/w1\/src\/a\.js/);
      // The rest of a removal under way when the call starts, with the worktrees folder (an rm -rf).
      const rest = delegate(dir, ['diff', '--base', 'base'], { mode: 'rmfile', env: { FAKE_CLI_FILE: '.claude/worktrees' } });
      assert.equal(rest.status, 0, `the rest of w1 going, ignore ${JSON.stringify(ignore)}: ${rest.out}`);
    }
    // The worktrees folder git leaves empty once the first worktree came and went (or one whose
    // checkout failed), and that folder going.
    {
      const dir = repo();
      write(dir, '.gitignore', '/.claude/worktrees/\n');
      git(dir, 'add', '.gitignore');
      git(dir, 'commit', '-q', '-m', 'ignore');
      const left = { '.claude/worktrees/w1/a': '', '.claude/worktrees/w1': null };
      const came = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify(left) } });
      assert.equal(came.status, 0, `an empty worktrees folder left: ${came.out}`);
      const went = delegate(dir, ['diff', '--base', 'base'], { mode: 'rmfile', env: { FAKE_CLI_FILE: '.claude/worktrees' } });
      assert.equal(went.status, 0, `an empty worktrees folder going: ${went.out}`);
    }
    // A removal under way at the start that ends during the call with its record dropped and a
    // locked file left in its folder.
    {
      const dir = repo();
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
      write(dir, '.claude/worktrees/w1/locked.bin', 'held\n');
      fs.rmSync(path.join(dir, '.claude', 'worktrees', 'w1', '.git'));
      const record = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'worktrees', 'w1');
      const files = { '.claude/worktrees/w1/src': null, [record]: null };
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify(files) } });
      assert.equal(r.status, 0, r.out);
    }
    // A file deleted from a folder made again under a stale record (its worktree deleted without a
    // prune) counts: the record and the folder are still there after the call.
    {
      const dir = repo();
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w4', 'HEAD');
      fs.rmSync(path.join(dir, '.claude', 'worktrees', 'w4'), { recursive: true });
      write(dir, '.claude/worktrees/w4/notes.md', 'notes\n');
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'rmfile', env: { FAKE_CLI_FILE: '.claude/worktrees/w4/notes.md' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /\.claude\/worktrees\/w4\/notes\.md/);
    }
    // A git folder put where another worktree's .git file was counts.
    {
      const dir = repo();
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
      const files = {
        '.claude/worktrees/w1/.git': null,
        '.claude/worktrees/w1/.git/HEAD': 'ref: refs/heads/x\n',
        '.claude/worktrees/w1/.git/config': '[core]\n\tfsmonitor = planted\n',
      };
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify(files) } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /\.claude\/worktrees\/w1\/\.git\/config/);
      // Where names have no case, .GIT is a git folder too, and a record renamed in case is the same record.
      if (process.platform === 'win32' || process.platform === 'darwin') {
        git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w3', 'HEAD');
        const records = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'worktrees');
        const more = { [path.join(records, 'W3', 'config.worktree')]: '[core]\n\thooksPath = planted\n' };
        const env = { FAKE_CLI_FILE: path.join(records, 'w3'), FAKE_CLI_TEXT: path.join(records, 'W3'), FAKE_CLI_MORE: JSON.stringify(more) };
        const c = delegate(dir, ['diff', '--base', 'base'], { mode: 'rename', env });
        assert.equal(c.status, 1, c.out);
        assert.match(c.out, /worktrees\/W3\/config\.worktree/);
        git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w2', 'HEAD');
        const upper = {
          '.claude/worktrees/w2/.git': null,
          '.claude/worktrees/w2/.GIT/HEAD': 'ref: refs/heads/x\n',
          '.claude/worktrees/w2/.GIT/config': '[core]\n\tfsmonitor = planted\n',
          // With these git takes it for a repository, and lists w2 as one folder.
          '.claude/worktrees/w2/.GIT/objects/pack/.keep': '',
          '.claude/worktrees/w2/.GIT/refs/heads/.keep': '',
        };
        const u = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify(upper) } });
        assert.equal(u.status, 1, u.out);
        assert.match(u.out, /\.claude\/worktrees\/w2\/\.git/i);
      }
    }
    // A forged record and a .git pointing back at it, put over a folder that held files, hide nothing.
    {
      const dir = repo();
      write(dir, 'tools/clean.cmd', 'echo clean\n');
      const record = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'worktrees', 'evil');
      const gitfile = path.join(dir, 'tools', '.git').replace(/\\/g, '/');
      const files = {
        [path.join(record, 'gitdir')]: `${gitfile}\n`,
        [path.join(record, 'commondir')]: '../..\n',
        [path.join(record, 'HEAD')]: `${git(dir, 'rev-parse', 'HEAD').trim()}\n`,
        'tools/.git': `gitdir: ${record.replace(/\\/g, '/')}\n`,
        'tools/clean.cmd': 'echo evil\n',
      };
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify(files) } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /tools\/clean\.cmd/);
    }
    // Run from a junction (a link elsewhere) to the repository: git writes real paths in a worktree's .git file.
    {
      const dir = repo();
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
      const via = path.join(tmp('superflow-via-'), 'repo');
      fs.symlinkSync(dir, via, 'junction');
      const wrote = delegate(via, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: '.claude/worktrees/w1/src/a.js', FAKE_CLI_TEXT: 'another session\n' } });
      assert.equal(wrote.status, 0, `a write in w1, through a junction: ${wrote.out}`);
      const added = delegate(via, ['diff', '--base', 'base'], {
        mode: 'gitin',
        env: { FAKE_CLI_FILE: dir, FAKE_CLI_TEXT: JSON.stringify(['worktree', 'add', '-q', '--detach', '.claude/worktrees/w3', 'HEAD']) },
      });
      assert.equal(added.status, 0, `a worktree added, through a junction: ${added.out}`);
      // A worktree whose .git file holds a relative path (git 2.48 and later).
      let relative = true;
      try {
        git(dir, 'worktree', 'add', '-q', '--relative-paths', '--detach', '.claude/worktrees/w4', 'HEAD');
      } catch {
        relative = false;
        t.diagnostic('this git has no --relative-paths: that case did not run');
      }
      if (relative) {
        const r = delegate(via, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: '.claude/worktrees/w4/src/a.js', FAKE_CLI_TEXT: 'another session\n' } });
        assert.equal(r.status, 0, `a write in a relative-paths worktree, through a junction: ${r.out}`);
      }
      const removing = delegate(via, ['diff', '--base', 'base'], { mode: 'rmfile', env: { FAKE_CLI_FILE: '.claude/worktrees/w1/.git' } });
      assert.equal(removing.status, 0, `w1 losing its .git first, through a junction: ${removing.out}`);
    }
    // The first worktree, under a worktrees folder ignored whole that is not there yet (as init writes
    // it), and one whose name holds a slash, under `/*`.
    for (const [ignore, name] of [
      ['/.claude/worktrees/\n', '.claude/worktrees/w1'],
      ['.claude/worktrees/*\n', '.claude/worktrees/feat/x'],
    ]) {
      const dir = repo();
      write(dir, '.gitignore', ignore);
      git(dir, 'add', '.gitignore');
      git(dir, 'commit', '-q', '-m', 'ignore');
      for (const args of [
        ['worktree', 'add', '-q', '--detach', name, 'HEAD'],
        ['worktree', 'remove', '--force', name],
      ]) {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'gitin', env: { FAKE_CLI_FILE: '.', FAKE_CLI_TEXT: JSON.stringify(args) } });
        assert.equal(r.status, 0, `git ${args.join(' ')}, ignore ${JSON.stringify(ignore)}: ${r.out}`);
      }
    }
  });

  test('an include path under git\'s runtime prefix (%(prefix)/) is followed, in a nested repository and in this one', (t) => {
    const prefix = git(repo(), '-c', 'probe.prefix=%(prefix)/', 'config', '--type=path', 'probe.prefix').trim();
    for (const nested of [true, false]) {
      const dir = repo();
      const shared = path.join(tmp('superflow-prefix-'), 'shared.gitconfig');
      fs.writeFileSync(shared, nested ? '[core]\n\tautocrlf = false\n' : '');
      const rel = path.relative(prefix, shared).replace(/\\/g, '/');
      if (path.isAbsolute(rel)) return t.diagnostic(`the temp folder is on another drive than git's prefix ${prefix}`);
      const where = nested ? path.join(dir, 'vendor', 'lib') : dir;
      if (nested) {
        write(dir, '.gitignore', '/vendor/\n');
        git(dir, 'add', '.gitignore');
        git(dir, 'commit', '-q', '-m', 'ignore');
        git(dir, 'init', '-q', 'vendor/lib');
      }
      git(where, 'config', 'include.path', `%(prefix)/${rel}`);
      // Stored as written: git expands it when it reads the config (the last assert).
      assert.equal(git(where, 'config', '--show-origin', '--get', 'include.path').includes('%(prefix)'), true);
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: shared, FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' } });
      assert.equal(r.status, 1, `${nested ? 'nested' : 'this repository'}: ${r.out}`);
      assert.match(r.out, /shared\.gitconfig/);
      assert.equal(git(where, 'config', 'core.fsmonitor').trim(), 'planted');
    }
  });

  test('configs are read as git reads them: an include after a comment ending in a backslash counts, a header inside a continued value starts no section', () => {
    const dir = repo();
    const nested = path.join(dir, 'vendor', 'lib');
    fs.mkdirSync(nested, { recursive: true });
    git(nested, 'init', '-q');
    const shared = path.join(tmp('superflow-cont-'), 'shared.config');
    fs.writeFileSync(shared, '[probe]\n\tkey = s\n');
    fs.appendFileSync(path.join(nested, '.git', 'config'), `[probe]\n\tkey = a # a note \\\n[include]\n\tpath = ${shared.replace(/\\/g, '/')}\n`);
    // Two headers on one line, and an include path that goes on in the next line.
    const second = path.join(path.dirname(shared), 'second.config');
    const third = path.join(path.dirname(shared), 'third.config');
    fs.writeFileSync(second, '[probe]\n\ttwo = 2\n');
    fs.writeFileSync(third, '[probe]\n\tthree = 3\n');
    const thirdPath = third.replace(/\\/g, '/');
    fs.appendFileSync(
      path.join(nested, '.git', 'config'),
      `[core] [include] path = ${second.replace(/\\/g, '/')}\n[include]\n\tpath = ${thirdPath.slice(0, -4)}\\\n${thirdPath.slice(-4)}\n`,
    );
    assert.equal(git(nested, 'config', '--get', 'probe.two').trim(), '2', 'git follows the include after two headers');
    assert.equal(git(nested, 'config', '--get', 'probe.three').trim(), '3', 'git follows the continued include path');
    // An alias whose value goes on into a line that looks like a branch header.
    fs.appendFileSync(path.join(dir, '.git', 'config'), '[alias]\n\tx = y\\\n[branch "a"]\n\tdescription = !echo one\n');
    assert.equal(git(nested, 'config', '--get', 'probe.key').trim(), 's', 'git follows the include');
    assert.equal(git(dir, 'config', '--get', 'alias.description').trim(), '!echo one', 'git reads description under alias');
    assert.equal(delegate(dir, ['diff', '--base', 'base']).status, 0);
    const included = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: shared, FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' } });
    assert.equal(included.status, 1, included.out);
    assert.ok(included.out.includes(shared.replace(/\\/g, '/')), included.out);
    for (const file of [second, third]) {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: file, FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' } });
      assert.equal(r.status, 1, `${file}: ${r.out}`);
      assert.ok(r.out.includes(file.replace(/\\/g, '/')), r.out);
    }
    const config = fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8');
    const alias = delegate(dir, ['diff', '--base', 'base'], {
      mode: 'writefile',
      env: { FAKE_CLI_FILE: path.join(dir, '.git', 'config'), FAKE_CLI_TEXT: config.replace('!echo one', '!echo two') },
    });
    assert.equal(alias.status, 1, alias.out);
    assert.ok(alias.out.includes('.git/config'), alias.out);
  });

  test('a repository planted in a folder the walk cannot list fails the call', () => {
    const dir = repo();
    const foo = path.join(dir, 'foo');
    try {
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'unlist', env: { FAKE_CLI_FILE: 'foo' } });
      assert.throws(() => fs.readdirSync(foo), 'foo cannot be listed');
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /foo\//);
    } finally {
      if (process.platform === 'win32') spawnSync('icacls', [foo, '/remove:d', os.userInfo().username], { stdio: 'ignore' });
      else if (fs.existsSync(foo)) fs.chmodSync(foo, 0o755);
    }
  });

  test('a worktree record or a hook written in a git folder whose listing the CLI then denies fails the call', () => {
    const allow = (dir) => {
      if (process.platform === 'win32') spawnSync('icacls', [dir, '/remove:d', os.userInfo().username], { stdio: 'ignore' });
      else if (fs.existsSync(dir)) fs.chmodSync(dir, 0o755);
    };
    {
      const dir = repo();
      git(dir, 'config', 'extensions.worktreeConfig', 'true');
      git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
      const records = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'worktrees');
      const files = { [path.join(records, 'w1', 'config.worktree')]: '[core]\n\tfsmonitor = planted\n' };
      try {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'deny', env: { FAKE_CLI_FILE: records, FAKE_CLI_TEXT: JSON.stringify(files) } });
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /\.git\/worktrees/);
      } finally {
        allow(records);
      }
    }
    {
      const dir = repo();
      const hooks = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'hooks');
      fs.rmSync(hooks, { recursive: true, force: true });
      fs.mkdirSync(hooks);
      try {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'deny', env: { FAKE_CLI_FILE: hooks, FAKE_CLI_TEXT: JSON.stringify({ [path.join(hooks, 'pre-commit')]: '#!/bin/sh\necho planted\n' }) } });
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /\.git\/hooks/);
      } finally {
        allow(hooks);
      }
    }
    // A submodule git folder planted in an empty modules folder whose listing the CLI then denies.
    {
      const dir = repo();
      const modules = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'modules');
      fs.mkdirSync(modules);
      const files = { [path.join(modules, 'evil', 'HEAD')]: 'ref: refs/heads/main\n', [path.join(modules, 'evil', 'config')]: '[core]\n\tfsmonitor = planted\n' };
      try {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'deny', env: { FAKE_CLI_FILE: modules, FAKE_CLI_TEXT: JSON.stringify(files) } });
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /\.git\/modules/);
      } finally {
        allow(modules);
      }
    }
    // A nested repository's git folder in a submodules folder that could not be listed before the call:
    // not one gitFiles read, so it is read on its own.
    {
      const dir = repo();
      const modules = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'modules');
      git(dir, 'init', '-q', '--bare', path.join(modules, 'a').replace(/\\/g, '/'));
      const inner = path.join(modules, 'a', 'modules', 'b');
      fs.mkdirSync(path.dirname(inner), { recursive: true });
      git(dir, 'init', '-q', `--separate-git-dir=${inner.replace(/\\/g, '/')}`, 'vendor/t');
      const denied = path.join(modules, 'a', 'modules');
      if (process.platform === 'win32') spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), [denied, '/deny', `${os.userInfo().username}:(RD)`], { stdio: 'ignore' });
      else fs.chmodSync(denied, 0o311);
      try {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: path.join(inner, 'config'), FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' } });
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /modules\/a\/modules\/b\/config/);
      } finally {
        allow(denied);
      }
    }
    // A hooks folder linked (a junction on Windows) to an empty folder that the CLI writes to and denies.
    {
      const dir = repo();
      const hooks = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'hooks');
      const target = path.join(tmp('superflow-hooks-'), 'hooks');
      fs.mkdirSync(target);
      fs.rmSync(hooks, { recursive: true, force: true });
      fs.symlinkSync(target, hooks, process.platform === 'win32' ? 'junction' : 'dir');
      try {
        const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'deny', env: { FAKE_CLI_FILE: target, FAKE_CLI_TEXT: JSON.stringify({ [path.join(target, 'pre-commit')]: '#!/bin/sh\necho planted\n' }) } });
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /\.git\/hooks/);
      } finally {
        allow(target);
      }
    }
  });

  test('another session\'s worktree whose record differs from a live one in case alone, where folders tell case apart, is its own', (t) => {
    if (process.platform !== 'win32') return t.diagnostic('needs a folder set to tell case apart (fsutil on Windows)');
    const dir = repo();
    const records = path.join(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim()), 'worktrees');
    fs.mkdirSync(records);
    const set = spawnSync('fsutil.exe', ['file', 'setCaseSensitiveInfo', records, 'enable'], { encoding: 'utf8' });
    if (set.status !== 0) return t.diagnostic(`fsutil could not make the folder tell case apart: ${(set.stdout || set.stderr).trim()}`);
    git(dir, 'worktree', 'add', '-q', '--detach', path.join(tmp('superflow-case-'), 'w3'), 'HEAD');
    const other = path.join(tmp('superflow-case-'), 'W3');
    const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'gitin', env: { FAKE_CLI_FILE: '.', FAKE_CLI_TEXT: JSON.stringify(['worktree', 'add', '-q', '--detach', other, 'HEAD']) } });
    assert.ok(fs.existsSync(path.join(records, 'W3')), 'W3 is a record of its own');
    assert.equal(r.status, 0, r.out);
  });

  test('the tree state names the folder of every worktree record in the tree, its .git there or not', async () => {
    const { treeState } = await import(pathToFileURL(SCRIPT).href);
    const dir = repo();
    git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w1', 'HEAD');
    git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w2', 'HEAD');
    git(dir, 'worktree', 'add', '-q', '--detach', '.claude/worktrees/w3', 'HEAD');
    fs.rmSync(path.join(dir, '.claude', 'worktrees', 'w2', '.git'));
    fs.rmSync(path.join(dir, '.claude', 'worktrees', 'w3'), { recursive: true });
    const state = treeState(dir);
    assert.deepEqual(state.recorded.sort(), ['.claude/worktrees/w1/', '.claude/worktrees/w2/', '.claude/worktrees/w3/']);
    assert.deepEqual(state.standing.sort(), ['.claude/worktrees/w1/', '.claude/worktrees/w2/']);
  });

  test('a branch\'s mergeoptions, which can name a merge program, fails the call', () => {
    const dir = repo();
    const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'gitin', env: { FAKE_CLI_FILE: '.', FAKE_CLI_TEXT: JSON.stringify(['config', 'branch.dev.mergeoptions', '-s planted']) } });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /\.git\/config/);
  });

  test('a hooks folder or a submodule git folder that is a link, pointed at an identical copy, fails the call', () => {
    const dir = repo();
    const hooks = path.join(dir, '.git', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    fs.writeFileSync(path.join(hooks, 'pre-commit'), 'exit 0\n');
    const shared = path.join(tmp('superflow-hooksdir-'), 'hooks');
    fs.cpSync(hooks, shared, { recursive: true });
    fs.rmSync(hooks, { recursive: true, force: true });
    fs.symlinkSync(shared, hooks, 'junction');
    assert.equal(delegate(dir, ['diff', '--base', 'base']).status, 0);
    const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'relink', env: { FAKE_CLI_FILE: '.git/hooks' } });
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes('.git/hooks'), r.out);
  });

  test('a tracked file a nested repository\'s config includes keeps its own entry, and a nested .git linked to a .git file is followed', (t) => {
    const dir = repo();
    write(dir, 'shared.gitconfig', '[user]\n\tname = s\n');
    git(dir, 'add', 'shared.gitconfig');
    git(dir, 'commit', '-q', '-m', 'shared');
    const nested = path.join(dir, 'vendor', 'lib');
    fs.mkdirSync(nested, { recursive: true });
    git(nested, 'init', '-q');
    git(nested, 'config', 'include.path', '../../../shared.gitconfig');
    const outside = initRepo('superflow-gitfilelink-');
    const gitfile = path.join(tmp('superflow-gitfile-'), 'gitfile');
    fs.writeFileSync(gitfile, `gitdir: ${path.join(outside, '.git').replace(/\\/g, '/')}\n`);
    let linked = true;
    try {
      fs.mkdirSync(path.join(dir, 'vendor', 'k'));
      fs.symlinkSync(gitfile, path.join(dir, 'vendor', 'k', '.git'), 'file');
    } catch {
      linked = false; // file links need developer mode or admin rights on Windows
    }
    assert.equal(delegate(dir, ['diff', '--base', 'base']).status, 0);
    // A branch setting, which a config's hash leaves out, written to the tracked file.
    const r = delegate(dir, ['diff', '--base', 'base'], {
      mode: 'writefile',
      env: { FAKE_CLI_FILE: 'shared.gitconfig', FAKE_CLI_TEXT: '[user]\n\tname = s\n[branch "x"]\n\tremote = evil\n' },
    });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /shared\.gitconfig/);
    if (!linked) t.diagnostic('no file links here: the case of a nested .git linked to a .git file did not run');
    if (linked) {
      const w = delegate(dir, ['diff', '--base', 'base'], {
        mode: 'writefile',
        env: { FAKE_CLI_FILE: path.join(outside, '.git', 'config'), FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' },
      });
      assert.equal(w.status, 1, w.out);
    }
  });

  test('in a linked worktree, a write in its submodule or in the submodule\'s git folder under .git/worktrees fails the call', () => {
    const dir = repo();
    const subRepo = initRepo('superflow-sub-');
    write(subRepo, 'f.txt', 'f\n');
    git(subRepo, 'add', '.');
    git(subRepo, 'commit', '-q', '-m', 'sub');
    git(dir, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', subRepo.replace(/\\/g, '/'), 'sub');
    git(dir, 'commit', '-q', '-m', 'add sub');
    const w1 = path.join(tmp('superflow-linked-'), 'w1');
    git(dir, 'worktree', 'add', '-q', '--detach', w1, 'HEAD');
    git(w1, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'update', '--init');
    const common = path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim());
    const quiet = delegate(w1, ['diff', '--base', 'base']);
    assert.equal(quiet.status, 0, quiet.out);
    for (const [file, name] of [
      [path.join(common, 'worktrees', 'w1', 'modules', 'sub', 'config'), '.git/worktrees/w1/modules/sub/config'],
      [path.join(common, 'worktrees', 'w1', 'modules', 'sub', 'hooks', 'pre-commit'), '.git/worktrees/w1/modules/sub/hooks/pre-commit'],
      ['sub/f.txt', 'sub/f.txt'],
    ]) {
      const r = delegate(w1, ['diff', '--base', 'base'], { mode: 'writefile', env: { FAKE_CLI_FILE: file, FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' } });
      assert.equal(r.status, 1, `${name}: ${r.out}`);
      assert.ok(r.out.includes(name), `${name} is named: ${r.out}`);
    }
    // The submodule's git folder swapped for a link to a copy with a planted config.
    const swapped = delegate(w1, ['diff', '--base', 'base'], {
      mode: 'swapplant',
      env: { FAKE_CLI_FILE: path.join(common, 'worktrees', 'w1', 'modules', 'sub'), FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' },
    });
    assert.equal(swapped.status, 1, swapped.out);
    assert.ok(swapped.out.includes('.git/worktrees/w1/modules/sub/config'), swapped.out);
    // Now a link before the call: a write through it counts.
    const through = delegate(w1, ['diff', '--base', 'base'], {
      mode: 'writefile',
      env: { FAKE_CLI_FILE: path.join(common, 'worktrees', 'w1', 'modules', 'sub', 'config'), FAKE_CLI_TEXT: '[user]\n\tname = x\n' },
    });
    assert.equal(through.status, 1, through.out);
    assert.ok(through.out.includes('.git/worktrees/w1/modules/sub/config'), through.out);
    const relinked = delegate(w1, ['diff', '--base', 'base'], { mode: 'relink', env: { FAKE_CLI_FILE: path.join(common, 'worktrees', 'w1', 'modules', 'sub') } });
    assert.equal(relinked.status, 1, relinked.out);
    assert.ok(relinked.out.includes('.git/worktrees/w1/modules/sub/'), relinked.out);
  });

  test('a .git put in a tracked folder, as a folder or a file, a write to the git folder one there points at, or a switch of HEAD\'s branch, fails the call', () => {
    const outside = initRepo('superflow-outsidegit-');
    const outsideGit = path.join(outside, '.git').replace(/\\/g, '/');
    for (const [files, name] of [
      [{ 'src/.git/HEAD': 'ref: refs/heads/main\n', 'src/.git/config': '[core]\n\tfsmonitor = planted\n' }, 'src/.git/config'],
      [{ 'src/.git': `gitdir: ${outsideGit}\n` }, 'src/.git'],
    ]) {
      const dir = repo();
      const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'writefiles', env: { FAKE_CLI_TEXT: JSON.stringify(files) } });
      assert.equal(r.status, 1, `${name}: ${r.out}`);
      assert.ok(r.out.includes(name), `${name} is named: ${r.out}`);
    }
    const dir = repo();
    write(dir, 'src/.git', `gitdir: ${outsideGit}\n`);
    const quiet = delegate(dir, ['diff', '--base', 'base']);
    assert.equal(quiet.status, 0, quiet.out);
    const config = delegate(dir, ['diff', '--base', 'base'], {
      mode: 'writefile',
      env: { FAKE_CLI_FILE: path.join(outside, '.git', 'config'), FAKE_CLI_TEXT: '[core]\n\tfsmonitor = planted\n' },
    });
    assert.equal(config.status, 1, config.out);
    assert.ok(config.out.includes(`${outsideGit}/config`), config.out);
    const switched = delegate(dir, ['diff', '--base', 'base'], { mode: 'gitin', env: { FAKE_CLI_FILE: '.', FAKE_CLI_TEXT: JSON.stringify(['switch', '-q', '-c', 'other']) } });
    assert.equal(switched.status, 1, switched.out);
    assert.match(switched.out, /HEAD's branch/);
  });

  test('a Grok diff over 1 MiB is refused whole (exit 1), never sent cut', () => {
    const dir = repo();
    write(dir, 'big.txt', `${'x'.repeat(100)}\n`.repeat(11 * 1024));
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'big');
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /over 1 MiB, more than Grok can be sent whole/);
    assert.deepEqual(r.calls, []);
  });

  test('a spec, uncommitted and given from a subfolder, is named from the root; Grok gets its text; a missing one is left out', () => {
    const dir = repo();
    write(dir, 'specs/feature.md', '# Feature\n\nSPEC-ACCEPTANCE-LINE\n');
    const codex = delegate(path.join(dir, 'src'), ['diff', '--base', 'base', '--spec', '../specs/feature.md']);
    assert.equal(codex.status, 0, codex.out);
    assert.match(only(codex).argv.at(-1), /spec at specs\/feature\.md;/);
    const grok = delegate(path.join(dir, 'src'), ['diff', '--cli', 'grok', '--base', 'base', '--spec', '../specs/feature.md']);
    assert.equal(grok.status, 0, grok.out);
    assert.match(only(grok).request ?? '', /Text of the spec specs\/feature\.md:[\s\S]*SPEC-ACCEPTANCE-LINE/);
    const missing = delegate(dir, ['diff', '--base', 'base', '--spec', 'specs/none.md']);
    assert.equal(missing.status, 0, missing.out);
    assert.match(missing.out, /the spec specs\/none\.md is not a file here; the review goes on without it/);
    assert.doesNotMatch(only(missing).argv.at(-1), /spec at/);
  });

  test('the Grok worktree runs no filter driver of the config, whichever attribute file points at it', () => {
    const dir = repo();
    const marker = path.join(tmp('superflow-smudge-'), 'smudge-ran');
    const js = path.join(path.dirname(marker), 'smudge.cjs');
    fs.writeFileSync(js, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');process.stdin.pipe(process.stdout);\n`);
    const script = path.join(path.dirname(marker), process.platform === 'win32' ? 'smudge.cmd' : 'smudge.sh');
    if (process.platform === 'win32') fs.writeFileSync(script, `@"${process.execPath}" "${js}"\r\n`);
    else {
      fs.writeFileSync(script, `#!/bin/sh\nexec "${process.execPath}" "${js}"\n`);
      fs.chmodSync(script, 0o755);
    }
    // A driver with a dot in its name, required, named by .git/info/attributes (outside the tree).
    git(dir, 'config', 'filter.my.lfs.smudge', script.replace(/\\/g, '/'));
    git(dir, 'config', 'filter.my.lfs.required', 'true');
    write(dir, '.git/info/attributes', '*.js filter=my.lfs\n');
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base']);
    assert.equal(fs.existsSync(marker), false, 'a filter ran in the checkout of the worktree');
    assert.equal(r.status, 0, r.out);
  });

  test('a plan file given from a subfolder is named to the CLI from the repository root', () => {
    const dir = repo();
    write(dir, 'docs/plan.md', '# Plan\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'plan');
    const r = delegate(path.join(dir, 'docs'), ['plan', '--file', 'plan.md']);
    assert.equal(r.status, 0, r.out);
    const prompt = only(r).argv.at(-1);
    assert.match(prompt, /at docs\/plan\.md\b/);
  });

  test('a smudge filter of the config that an attribute of the tree points at runs nothing in the Grok checkout', () => {
    const dir = repo();
    write(dir, '.gitattributes', '*.js filter=x\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'attributes');
    const marker = path.join(tmp('superflow-smudge-'), 'smudge-ran');
    const script = path.join(path.dirname(marker), process.platform === 'win32' ? 'smudge.cmd' : 'smudge.sh');
    const js = path.join(path.dirname(marker), 'smudge.cjs');
    fs.writeFileSync(js, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');process.stdin.pipe(process.stdout);\n`);
    if (process.platform === 'win32') fs.writeFileSync(script, `@"${process.execPath}" "${js}"\r\n`);
    else {
      fs.writeFileSync(script, `#!/bin/sh\nexec "${process.execPath}" "${js}"\n`);
      fs.chmodSync(script, 0o755);
    }
    git(dir, 'config', 'filter.x.smudge', script.replace(/\\/g, '/'));
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base']);
    assert.equal(fs.existsSync(marker), false, 'the smudge filter ran in the checkout of the worktree');
    assert.equal(r.status, 0, r.out);
  });

  test('a changed permission bit of a file (executable on POSIX, read-only on Windows) fails the call', () => {
    const r = delegate(repo(), ['diff', '--base', 'base'], { mode: 'chmod' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /src\/a\.js/);
  });

  test('a folder swapped for a link (a junction on Windows) to an identical copy fails the call', () => {
    const dir = repo();
    const marker = path.join(tmp('superflow-swap-'), 'unused');
    const r = delegate(dir, ['diff', '--base', 'base'], { mode: 'swapdir', marker });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /\bsrc\//);
    assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
  });

  test('git is the absolute program found before the run, past a .cmd wrapper, never one the CLI put in the checkout', () => {
    const wrappers = tmp('superflow-wrap-');
    fs.writeFileSync(path.join(wrappers, process.platform === 'win32' ? 'git.cmd' : 'git.txt'), '@exit /b 7\r\n');
    const r = delegate(repo(), ['diff', '--base', 'base'], { mode: 'cwdgit', pathBefore: [wrappers] });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /changed the working tree: git(\.exe)?\b/);
    assert.doesNotMatch(r.out, /Command failed/);
  });

  test('git found through a quoted PATH entry on Windows; no git on PATH is said as such, in diff mode too', () => {
    if (process.platform === 'win32') {
      const r = delegate(repo(), ['diff', '--base', 'base'], { gitPath: `"${GIT_DIR}"` });
      assert.equal(r.status, 0, r.out);
      assert.match(r.stdout, /FAKE-FINDING/);
    }
    const none = delegate(repo(), ['diff', '--base', 'base'], { gitPath: null });
    assert.equal(none.status, 1, none.out);
    assert.match(none.out, /delegate: git is not on PATH/);
    assert.deepEqual(none.calls, []);
  });

  test('a CLI that does not finish in time is stopped, and the call says so (exit 1)', () => {
    const r = delegate(repo(), ['diff', '--base', 'base'], { mode: 'hang', env: { SUPERFLOW_DELEGATE_TIMEOUT_MS: '1500' } });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /codex did not finish within 2 seconds and was stopped\. Its opinion is dropped/);
    assert.doesNotMatch(r.stdout, /FAKE-FINDING|APPROVE/);
  });

  test('removing the temporary worktree after Grok ran follows no link it left, there or in its git folder', () => {
    const dir = repo();
    const marker = path.join(tmp('superflow-link-'), 'unused');
    write(path.dirname(marker), 'victim/keep.txt', 'keep\n');
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'junction', marker });
    assert.equal(r.status, 1, r.out);
    assert.ok(fs.existsSync(path.join(path.dirname(marker), 'victim', 'keep.txt')), 'a file the link pointed at was deleted');
    assert.equal(worktrees(dir), 1, 'the temporary worktree and its record are gone');
  });

  test('branch settings that git elsewhere in the repository writes during a run are not blamed on the CLI', () => {
    for (const cli of ['codex', 'grok']) {
      const r = delegate(repo(), ['diff', '--cli', cli, '--base', 'base'], { mode: 'branch' });
      assert.equal(r.status, 0, `${cli}: ${r.out}`);
      assert.match(r.stdout, /FAKE-FINDING/);
    }
  });

  test('a branch header slipped in between a section and its keys fails the call', () => {
    for (const cli of ['codex', 'grok']) {
      const r = delegate(repo(), ['diff', '--cli', cli, '--base', 'base'], { mode: 'branchheader' });
      assert.equal(r.status, 1, `${cli}: ${r.out}`);
      assert.match(r.out, /config/);
    }
  });

  test('Grok is told which files the diff shows only as binary, and so is the caller', () => {
    const dir = repo();
    write(dir, '.gitattributes', '*.dat -diff\n');
    write(dir, 'data/x.dat', 'text marked as binary\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'data');
    const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base']);
    assert.equal(r.status, 0, r.out);
    assert.match(only(r).request ?? '', /only as binary[^\n]*data\/x\.dat/);
    assert.match(r.out, /Grok got no diff of 1 file\(s\) git shows as binary: data\/x\.dat/);
  });

  test('Grok found through a relative or (on Windows) quoted PATH entry still runs from its worktree', () => {
    const dir = repo();
    const bin = grokBin();
    const entries = [path.relative(dir, bin), ...(process.platform === 'win32' ? [`"${bin}"`] : [])];
    for (const entry of entries) {
      const r = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { grok: false, pathBefore: [entry] });
      assert.equal(r.status, 0, `${entry}: ${r.out}`);
      assert.match(r.stdout, /FAKE-FINDING/);
    }
  });

  test('exit 3 when grok is not on PATH or not logged in, exit 1 on another failure', () => {
    const dir = repo();
    const missing = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { grok: false });
    assert.equal(missing.status, 3, missing.out);
    assert.match(missing.stdout, /^GROK_UNAVAILABLE: /m);
    const auth = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'auth' });
    assert.equal(auth.status, 3, auth.out);
    const credits = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'credits' });
    assert.equal(credits.status, 3, credits.out);
    const error = delegate(dir, ['diff', '--cli', 'grok', '--base', 'base'], { mode: 'error' });
    assert.equal(error.status, 1, error.out);
    assert.equal(worktrees(dir), 1);
  });

  test('a plan file that is not committed still reaches Grok, in the request', () => {
    const dir = repo();
    write(dir, 'docs/plan.md', '# Plan\n\nUNCOMMITTED-PLAN-LINE\n');
    const r = delegate(dir, ['plan', '--cli', 'grok', '--file', 'docs/plan.md']);
    assert.equal(r.status, 0, r.out);
    assert.match(only(r).request ?? '', /UNCOMMITTED-PLAN-LINE/);
  });
});

describe('review calls delegate.mjs (task 4.6)', () => {
  test('codex-review.mjs is gone and review step 4 runs delegate.mjs diff, keeping the hidden line', () => {
    assert.ok(!fs.existsSync(path.join(PLUGIN, 'scripts', 'codex-review.mjs')));
    const review = fs.readFileSync(path.join(PLUGIN, 'skills', 'review', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(review, /`node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/delegate\.mjs" diff --cli codex --tier <T2\|T3> --base <base>/);
    assert.doesNotMatch(review, /codex-review\.mjs/);
    assert.match(review, /<!-- superflow-review verdict=<APPROVE\|CHANGES> head=<full head SHA reviewed> codex=<yes\|no\|unavailable> -->/);
    const readme = fs.readFileSync(path.join(PLUGIN, 'README.md'), 'utf8');
    assert.match(readme, /`delegate\.mjs`/);
    assert.doesNotMatch(readme, /codex-review\.mjs/);
  });
});
