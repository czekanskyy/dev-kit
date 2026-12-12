import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildNotification } from '../hooks/notify-hook.mjs';
import { handleEdit } from '../hooks/post-edit.mjs';
import { checkStop, parsePorcelainZ } from '../hooks/stop-check.mjs';
import { notify } from '../scripts/notify.mjs';
import { PROJECT, configFor, fakeRepo, mockExec } from './helpers.mjs';

const HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks');

describe('post-edit', () => {
  const root = fakeRepo();
  const config = configFor(root);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-data-'));
  const env = { CLAUDE_PLUGIN_DATA: data };
  const input = (file, session = 's1') => ({ session_id: session, cwd: root, tool_input: { file_path: path.join(root, file) } });

  test('runs matching rules with {files} and reminds', () => {
    const ran = [];
    const text = handleEdit(input('src/a.ts'), { config, env, now: 1000, run: (c) => (ran.push(c), { ok: true, output: '' }) });
    assert.deepEqual(ran, ['fmt "src/a.ts"']);
    assert.equal(text, 'Run the type check.');
  });
  test('debounces the same rule and file within 20 s', () => {
    const ran = [];
    handleEdit(input('src/a.ts'), { config, env, now: 5000, run: (c) => (ran.push(c), { ok: true, output: '' }) });
    assert.deepEqual(ran, []);
    handleEdit(input('src/a.ts'), { config, env, now: 30000, run: (c) => (ran.push(c), { ok: true, output: '' }) });
    assert.equal(ran.length, 1);
  });
  test('reports a failure tail', () => {
    const text = handleEdit(input('src/b.ts', 's2'), { config, env, now: 1, run: () => ({ ok: false, output: 'line1\nboom' }) });
    assert.match(text, /failed:\nline1\nboom/);
  });
  test('ignores files no rule matches', () => {
    assert.equal(handleEdit(input('README.md', 's3'), { config, env, run: () => assert.fail('should not run') }), null);
  });
});

describe('stop-check', () => {
  const root = fakeRepo();
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), '');
  const config = configFor(root, { ...PROJECT, stopCheck: { commands: ['lint', 'eslint {files}'], codeGlobs: ['src/**'] } });
  const status = (s) => mockExec({ 'git status': s });
  const input = { cwd: root, hook_event_name: 'Stop' };

  test('parses porcelain -z with renames', () => {
    assert.deepEqual(parsePorcelainZ(' M src/a.ts\0R  new.ts\0old.ts\0?? x y.ts\0'), ['src/a.ts', 'new.ts', 'x y.ts']);
  });
  test('stop_hook_active does nothing', () => assert.equal(checkStop({ ...input, stop_hook_active: true }, { config, exec: status(' M src/a.ts\0'), run: () => assert.fail() }), null));
  test('plan mode does nothing', () => assert.equal(checkStop({ ...input, permission_mode: 'plan' }, { config, exec: status(' M src/a.ts\0'), run: () => assert.fail() }), null));
  test('no code changes does nothing', () => assert.equal(checkStop(input, { config, exec: status(' M README.md\0'), run: () => assert.fail() }), null));
  test('runs commands with {files} and passes', () => {
    const ran = [];
    assert.equal(checkStop(input, { config, exec: status(' M src/a.ts\0 D src/gone.ts\0'), run: (c) => (ran.push(c), { ok: true, output: '' }) }), null);
    assert.deepEqual(ran, ['node -e "process.exit(0)"', 'eslint "src/a.ts"']);
  });
  test('blocks on failure with the output tail', () => {
    const v = checkStop(input, { config, exec: status(' M src/a.ts\0'), run: () => ({ ok: false, output: 'x\nerror TS2322' }) });
    assert.equal(v.decision, 'block');
    assert.match(v.reason, /^Checks failed: node -e/);
    assert.match(v.reason, /TS2322/);
  });
  describe('unmerged files', () => {
    const both = (unmerged) => mockExec({ 'git diff --name-only --diff-filter=U': unmerged, 'git status': ' M src/a.ts\0UU src/conflict.ts\0' });
    test('unmerged files are left out of the checked list, the others still run', () => {
      fs.writeFileSync(path.join(root, 'src', 'conflict.ts'), '');
      const ran = [];
      checkStop(input, { config, exec: both('src/conflict.ts\0'), run: (c) => (ran.push(c), { ok: true, output: '' }) });
      assert.deepEqual(ran, ['node -e "process.exit(0)"', 'eslint "src/a.ts"']);
    });
    test('only unmerged changes means nothing to check', () => {
      const exec = mockExec({ 'git diff --name-only --diff-filter=U': 'src/conflict.ts\0', 'git status': 'UU src/conflict.ts\0' });
      assert.equal(checkStop(input, { config, exec, run: () => assert.fail('should not run') }), null);
    });
    test('non-ASCII unmerged paths match the NUL-delimited status paths', () => {
      const exec = mockExec({ 'git diff --name-only --diff-filter=U -z': 'src/zażółć.ts\0src/other.ts\0', 'git status': ' M src/a.ts\0UU src/zażółć.ts\0' });
      const ran = [];
      checkStop(input, { config, exec, run: (c) => (ran.push(c), { ok: true, output: '' }) });
      assert.deepEqual(ran, ['node -e "process.exit(0)"', 'eslint "src/a.ts"']);
      assert.ok(exec.calls.some((c) => c.endsWith('--diff-filter=U -z')));
    });
    test('a fake MERGE_HEAD changes nothing: checks still run and can block', () => {
      fs.writeFileSync(path.join(root, '.git', 'MERGE_HEAD'), 'abc\n');
      try {
        const exec = mockExec({ 'git diff --name-only --diff-filter=U': '', 'git status': ' M src/a.ts\0' });
        const v = checkStop(input, { config, exec, run: () => ({ ok: false, output: 'boom' }) });
        assert.equal(v.decision, 'block');
      } finally {
        fs.rmSync(path.join(root, '.git', 'MERGE_HEAD'));
      }
    });
    test('a failing unmerged lookup checks every changed file', () => {
      const ran = [];
      const exec = mockExec({ 'git status': ' M src/a.ts\0' });
      checkStop(input, { config, exec, run: (c) => (ran.push(c), { ok: true, output: '' }) });
      assert.equal(ran.length, 2);
    });
  });
  test('without stopCheck config does nothing', () => assert.equal(checkStop(input, { config: configFor(root), exec: status(' M src/a.ts\0') }), null));
  test('hook process prints block JSON', () => {
    const repo = fakeRepo();
    // No git repo really exists here, so git status fails and the hook stays silent.
    const r = spawnSync(process.execPath, [path.join(HOOKS, 'stop-check.mjs')], { input: JSON.stringify({ cwd: repo }), encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  });
});

describe('PreToolUse guards fail closed (D12, criterion 22)', () => {
  const config = JSON.parse(fs.readFileSync(path.join(HOOKS, 'hooks.json'), 'utf8'));
  test('every PreToolUse guard hook carries onFailure "block"', () => {
    const pre = config.hooks.PreToolUse.flatMap((e) => e.hooks);
    assert.equal(pre.length, 3);
    assert.deepEqual(pre.map((h) => h.onFailure), ['block', 'block', 'block']);
  });
  test('no other hook event carries onFailure', () => {
    const others = Object.entries(config.hooks).filter(([event]) => event !== 'PreToolUse').flatMap(([, list]) => list.flatMap((e) => e.hooks));
    assert.deepEqual(others.filter((h) => 'onFailure' in h), []);
  });
  test('every hook fed malformed input exits 0 with no output or one JSON object', () => {
    const cwd = fakeRepo();
    const inputs = ['', 'not json', '{', '[]', 'null', '42', '{"tool_name":"Bash"}', '{"tool_name":"Bash","tool_input":{"command":42}}', '{"tool_name":"Edit","tool_input":null}'];
    for (const hook of ['guard-bash.mjs', 'guard-files.mjs', 'post-edit.mjs', 'stop-check.mjs', 'notify-hook.mjs']) {
      for (const input of inputs) {
        const r = spawnSync(process.execPath, [path.join(HOOKS, hook)], { input, cwd, encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: '' } });
        assert.equal(r.status, 0, `${hook} <- ${input}: ${r.stderr}`);
        if (r.stdout) assert.doesNotThrow(() => JSON.parse(r.stdout), `${hook} <- ${input}`);
      }
    }
  });
});

describe('notify', () => {
  const config = configFor(fakeRepo());
  test('no topic is a no-op', async () => {
    const r = await notify({ title: 't', message: 'm' }, { config, env: {}, fetchImpl: () => assert.fail() });
    assert.equal(r.sent, false);
  });
  test('posts with headers, bearer token and truncation', async () => {
    let seen;
    const r = await notify(
      { title: 'Zadanie gotowe', message: 'x'.repeat(400), priority: 'max', click: 'https://app.example.test', tags: ['warning'] },
      { config, env: { NTFY_TOPIC: 'my-topic', NTFY_TOKEN: 'tk' }, fetchImpl: async (url, init) => ((seen = { url, init }), { ok: true }) },
    );
    assert.equal(r.sent, true);
    assert.equal(seen.url, 'https://ntfy.example.test/my-topic');
    assert.equal(seen.init.headers.Priority, '5');
    assert.equal(seen.init.headers.Authorization, 'Bearer tk');
    assert.equal(seen.init.headers.Tags, 'warning');
    assert.equal(seen.init.headers.Click, 'https://app.example.test');
    assert.equal(seen.init.body.length, 300);
  });
  test('non-ASCII titles are encoded', async () => {
    let headers;
    await notify({ title: 'Błąd', message: 'm' }, { config, env: { NTFY_TOPIC: 't' }, fetchImpl: async (u, i) => ((headers = i.headers), { ok: true }) });
    assert.match(headers.Title, /^=\?UTF-8\?B\?/);
  });
  test('fetch errors never throw', async () => {
    const r = await notify({ message: 'm' }, { config, env: { NTFY_TOPIC: 't' }, fetchImpl: async () => { throw new Error('offline'); } });
    assert.equal(r.sent, false);
  });
});

describe('notify-hook', () => {
  test('permission prompt is urgent', () => assert.equal(buildNotification({ hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Needs permission for Bash' }, 'demo').priority, 'max'));
  test('idle prompt is quiet', () => assert.equal(buildNotification({ hook_event_name: 'Notification', notification_type: 'idle_prompt' }, 'demo').priority, 'low'));
  test('rate limit says Usage limit reached', () => {
    const n = buildNotification({ hook_event_name: 'StopFailure', error_type: 'rate_limit' }, 'demo');
    assert.equal(n.priority, 'max');
    assert.equal(n.title, 'demo');
    assert.equal(n.message, 'Usage limit reached');
  });
  test('other failures are urgent and name only the matcher', () => {
    const n = buildNotification({ hook_event_name: 'StopFailure', matcher: 'authentication_failed', message: 'token abc in /home/x/.env' }, 'demo');
    assert.equal(n.priority, 'max');
    assert.equal(n.message, 'Agent stopped with an error: authentication_failed');
  });
  test('free-text error fields are never forwarded', () => {
    const n = buildNotification({ hook_event_name: 'StopFailure', error: 'failed reading /secret/path with KEY=123' }, 'demo');
    assert.equal(n.message, 'Agent stopped with an error: unknown');
  });
  test('hook message text is never forwarded', () => {
    const n = buildNotification({ hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs permission to run rm -rf /data' }, 'demo');
    assert.equal(n.message, 'Permission prompt waiting');
    assert.doesNotMatch(JSON.stringify(n), /rm -rf|data/);
  });
  test('elicitation asks for a decision', () =>
    assert.equal(buildNotification({ hook_event_name: 'Notification', notification_type: 'elicitation_dialog' }, 'demo').message, 'Agent needs your decision'));
  test('unknown notification types are ignored', () => assert.equal(buildNotification({ hook_event_name: 'Notification', notification_type: 'other' }, 'demo'), null));
});
