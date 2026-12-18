import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluateFileTool } from '../hooks/guard-files.mjs';
import { hookVerdict, registerClaim, runHook } from '../hooks/guard-bash.mjs';
import { fileHookVerdict } from '../hooks/guard-files.mjs';
import { NIGHT_DENY_PREFIX, emitPreToolUse, nightVerdict } from '../scripts/lib/hook.mjs';
import {
  EXPIRY_GRACE_MS,
  MarkerLockError,
  buildMarker,
  isNightSession,
  markerPath,
  readMarker,
  registerSession,
  writeMarker,
} from '../scripts/lib/night.mjs';
import { STATE_FILE } from '../scripts/queue.mjs';
import { nightFiles } from '../scripts/lib/night.mjs';
import { configFor, fakeRepo, mockExec } from './helpers.mjs';

const NOW = Date.parse('2026-01-10T22:00:00Z');
const HOUR = 3600 * 1000;
const FAKE_TMP = path.join(fakeRepo(), 'x');

function setup() {
  const root = fakeRepo('superflow-night-');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const file = markerPath(root);
  return { root, file, config: configFor(root) };
}

function validMarker(sessions = []) {
  return { ...buildMarker({ runId: 'run-1', start: NOW - HOUR, end: NOW + 4 * HOUR, resumable: true, lockPid: 1234 }), sessions };
}

function bashInput(root, command, sessionId = 's1') {
  return { tool_name: 'Bash', tool_input: { command }, cwd: root, session_id: sessionId };
}

function bashVerdict(input, config) {
  return runHook(input, { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {} });
}

function guard(input, config, nightOpts = {}) {
  const out = nightVerdict(bashVerdict(input, config), input, { now: NOW, ...nightOpts });
  return out ? out.decision : 'allow';
}

function makeWorktree(root, name) {
  const wt = path.join(root, 'wt', name);
  fs.mkdirSync(path.join(wt, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(root, '.git', 'worktrees', name), { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(root, '.git', 'worktrees', name)}\n`);
  return wt;
}

describe('marker library', () => {
  test('marker lives in the git common dir, under superflow', () => {
    const { root, file } = setup();
    assert.equal(file.replace(/\\/g, '/'), `${root.replace(/\\/g, '/')}/.git/superflow/night.json`);
  });
  test('a worktree resolves to the common dir of the main checkout', () => {
    const { root, file } = setup();
    const wt = makeWorktree(root, 'slot');
    assert.equal(markerPath(wt).replace(/\\/g, '/'), file.replace(/\\/g, '/'));
  });
  test('buildMarker sets expiry to end plus 30 minutes', () => {
    const m = buildMarker({ runId: 'r', start: NOW, end: NOW + HOUR, resumable: false, lockPid: 7 });
    assert.equal(EXPIRY_GRACE_MS, 30 * 60 * 1000);
    assert.equal(Date.parse(m.expiry), NOW + HOUR + EXPIRY_GRACE_MS);
    assert.deepEqual(m.sessions, []);
  });
  test('write then read round trip', () => {
    const { file } = setup();
    writeMarker(file, validMarker(['a']));
    const m = readMarker(file, { now: NOW });
    assert.equal(m.runId, 'run-1');
    assert.deepEqual(m.sessions, ['a']);
  });
  test('missing, malformed and expired markers read as no night', () => {
    const { file } = setup();
    assert.equal(readMarker(file, { now: NOW }), null);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const bad = ['', '{', '[]', '{"runId":"r"}', JSON.stringify({ ...validMarker(), sessions: 'x' }), JSON.stringify({ ...validMarker(), expiry: 'soon' })];
    for (const text of bad) {
      fs.writeFileSync(file, text);
      assert.equal(readMarker(file, { now: NOW }), null, text);
    }
    writeMarker(file, validMarker());
    assert.ok(readMarker(file, { now: NOW }));
    assert.equal(readMarker(file, { now: NOW + 4 * HOUR + EXPIRY_GRACE_MS + 1 }), null);
  });
  test('registerSession adds once, and refuses without a valid marker', () => {
    const { file } = setup();
    assert.equal(registerSession(file, 's1', { now: NOW }), false);
    writeMarker(file, validMarker());
    assert.equal(registerSession(file, 's1', { now: NOW }), true);
    assert.equal(registerSession(file, 's1', { now: NOW }), true);
    assert.deepEqual(readMarker(file, { now: NOW }).sessions, ['s1']);
    assert.equal(registerSession(file, '', { now: NOW }), false);
    assert.equal(registerSession(file, 's2', { now: NOW + 9 * HOUR }), false);
  });
});

describe('isNightSession', () => {
  test('true only for a registered id in a valid marker', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker(['s1']));
    assert.equal(isNightSession({ session_id: 's1', cwd: root }, { now: NOW }), true);
    assert.equal(isNightSession({ session_id: 's2', cwd: root }, { now: NOW }), false);
    assert.equal(isNightSession({ cwd: root }, { now: NOW }), false);
    assert.equal(isNightSession({ session_id: 's1', cwd: root }, { now: NOW + 9 * HOUR }), false);
  });
  test('false with no marker and with a malformed marker', () => {
    const { root, file } = setup();
    assert.equal(isNightSession({ session_id: 's1', cwd: root }, { now: NOW }), false);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"sessions":["s1"]');
    assert.equal(isNightSession({ session_id: 's1', cwd: root }, { now: NOW }), false);
  });
  test('fallback: a worktree whose .agent-scope names the run id', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker([]));
    const wt = makeWorktree(root, 'slot');
    const input = { session_id: 'subagent', cwd: path.join(wt, 'sub') };
    assert.equal(isNightSession(input, { now: NOW }), false);
    fs.writeFileSync(path.join(wt, '.agent-scope'), 'slot-1\nrun: other-run\n');
    assert.equal(isNightSession(input, { now: NOW }), false);
    fs.writeFileSync(path.join(wt, '.agent-scope'), 'slot-1\nrun: run-1\n');
    assert.equal(isNightSession(input, { now: NOW }), true);
    assert.equal(isNightSession(input, { now: NOW + 9 * HOUR }), false);
  });
  test('fallback does not apply to the main checkout', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker([]));
    fs.writeFileSync(path.join(root, '.agent-scope'), 'run: run-1\n');
    assert.equal(isNightSession({ session_id: 'x', cwd: root }, { now: NOW }), false);
  });
});

describe('ask becomes deny only for night sessions', () => {
  const ASK = 'npm install left-pad';
  test('registered session: ask becomes deny with the prefix and the original reason', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const input = bashInput(root, ASK);
    const orig = bashVerdict(input, config);
    assert.equal(orig.decision, 'ask');
    const out = nightVerdict(orig, input, { now: NOW });
    assert.equal(out.decision, 'deny');
    assert.equal(out.reason, `Night mode: deferred, needs the developer: ${orig.reason}`);
  });
  test('unregistered session stays ask', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    assert.equal(guard(bashInput(root, ASK, 's2'), config), 'ask');
  });
  test('no marker stays ask', () => {
    const { root, config } = setup();
    assert.equal(guard(bashInput(root, ASK), config), 'ask');
  });
  test('expired marker stays ask', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    assert.equal(guard(bashInput(root, ASK), config, { now: NOW + 9 * HOUR }), 'ask');
  });
  test('malformed marker stays ask', () => {
    const { root, file, config } = setup();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'not json');
    assert.equal(guard(bashInput(root, ASK), config), 'ask');
  });
  test('emitPreToolUse writes the converted decision for a night session only', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker(['s1']));
    const real = process.stdout.write;
    const grab = (input) => {
      let text = '';
      process.stdout.write = (s) => ((text += s), true);
      try {
        emitPreToolUse('ask', 'Confirm.', input, { now: NOW });
      } finally {
        process.stdout.write = real;
      }
      return JSON.parse(text).hookSpecificOutput;
    };
    const asNight = grab({ session_id: 's1', cwd: root });
    const other = grab({ session_id: 's9', cwd: root });
    const none = grab(undefined);
    assert.equal(asNight.permissionDecision, 'deny');
    assert.equal(asNight.permissionDecisionReason, 'Night mode: deferred, needs the developer: Confirm.');
    assert.equal(other.permissionDecision, 'ask');
    assert.equal(none.permissionDecision, 'ask');
  });
  test('deny stays deny and allow is never produced', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker(['s1']));
    const input = { session_id: 's1', cwd: root };
    assert.deepEqual(nightVerdict({ decision: 'deny', reason: 'No.' }, input, { now: NOW }), { decision: 'deny', reason: 'No.' });
    assert.equal(nightVerdict(null, input, { now: NOW }), null);
    assert.equal(nightVerdict({ decision: 'allow', reason: 'x' }, input, { now: NOW }), null);
    const real = process.stdout.write;
    let text = '';
    process.stdout.write = (s) => ((text += s), true);
    try {
      emitPreToolUse('allow', 'x', input, { now: NOW });
    } finally {
      process.stdout.write = real;
    }
    assert.equal(text, '');
  });
});

describe('guard suites re-run with a valid marker and a registered session', () => {
  const COMMANDS = [
    ['git push origin main', 'deny'],
    ['git filter-repo --force', 'deny'],
    ['git push origin feature/x', 'allow'],
    ['rm -rf /', 'deny'],
    ['terraform destroy', 'deny'],
    ['git status', 'allow'],
    ['ls -la', 'allow'],
    ['npm install left-pad', 'ask'],
    ['pnpm add zod', 'ask'],
    ['kubectl get pods', 'ask'],
    ['cat .env', 'deny'],
    ['git commit -m "x" -m "Co-Authored-By: Bot <b@example.test>"', 'deny'],
  ];
  const FILES = [
    ['Read', '.env', 'deny'],
    ['Read', 'src/app.ts', 'allow'],
    ['Write', 'src/generated/types.ts', 'deny'],
    ['Edit', '.claude/settings.json', 'ask'],
    ['Edit', 'src/app.ts', 'allow'],
    ['Grep', 'src', 'allow'],
  ];

  test('bash: deny stays deny, ask becomes deny, allow stays allow', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    for (const [cmd, expected] of COMMANDS) {
      const plain = guard(bashInput(root, cmd, 'other'), config);
      assert.equal(plain, expected, cmd);
      const night = guard(bashInput(root, cmd, 's1'), config);
      assert.equal(night, expected === 'allow' ? 'allow' : 'deny', cmd);
    }
  });

  test('files: deny stays deny, ask becomes deny, allow stays allow', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const fileGuard = (tool, p, sid) => {
      const input = { tool_name: tool, tool_input: tool === 'Grep' ? { pattern: 'x', path: p } : { file_path: p }, cwd: root, session_id: sid };
      const v = evaluateFileTool(input, { config, exec: mockExec(), env: {}, now: NOW });
      const out = nightVerdict(v, input, { now: NOW });
      return out ? out.decision : 'allow';
    };
    for (const [tool, p, expected] of FILES) {
      assert.equal(fileGuard(tool, p, 'other'), expected, `${tool} ${p}`);
      assert.equal(fileGuard(tool, p, 's1'), expected === 'allow' ? 'allow' : 'deny', `${tool} ${p}`);
    }
  });
});

describe('queue and marker are not writable by a night session', () => {
  function fileVerdict(root, config, tool, p, sid, now = NOW) {
    const v = evaluateFileTool({ tool_name: tool, tool_input: { file_path: p }, cwd: root, session_id: sid }, { config, exec: mockExec(), env: {}, now });
    return v ? v.decision : 'allow';
  }
  test('Edit and Write on paths.queue and on the marker are denied', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    for (const tool of ['Edit', 'Write']) {
      assert.equal(fileVerdict(root, config, tool, 'queue/night.md', 's1'), 'deny', `${tool} queue`);
      assert.equal(fileVerdict(root, config, tool, path.join(root, 'queue', 'night.md'), 's1'), 'deny');
      assert.equal(fileVerdict(root, config, tool, file, 's1'), 'deny', `${tool} marker`);
    }
  });
  test('the queue is denied from a worktree too', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const wt = makeWorktree(root, 'slot');
    const v = evaluateFileTool(
      { tool_name: 'Write', tool_input: { file_path: path.join(root, 'queue', 'night.md') }, cwd: wt, session_id: 's1' },
      { config: { ...config, repoRoot: wt }, exec: mockExec(), env: {}, now: NOW },
    );
    assert.equal(v?.decision, 'deny');
  });
  test('other files, other sessions, expired and absent markers are untouched', () => {
    const { root, file, config } = setup();
    assert.equal(fileVerdict(root, config, 'Write', 'queue/night.md', 's1'), 'allow');
    writeMarker(file, validMarker(['s1']));
    assert.equal(fileVerdict(root, config, 'Write', 'queue/notes.md', 's1'), 'allow');
    assert.equal(fileVerdict(root, config, 'Write', 'queue/night.md', 's2'), 'allow');
    assert.equal(fileVerdict(root, config, 'Write', file, 's2'), 'allow');
    assert.equal(fileVerdict(root, config, 'Write', 'queue/night.md', 's1', NOW + 9 * HOUR), 'allow');
  });
  test('Edit and Write on the night state and its lock are denied (criterion 22)', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    for (const tool of ['Edit', 'Write']) {
      assert.equal(fileVerdict(root, config, tool, 'queue/night-state.json', 's1'), 'deny', `${tool} state`);
      assert.equal(fileVerdict(root, config, tool, 'queue/night-state.lock', 's1'), 'deny', `${tool} lock`);
    }
    assert.equal(fileVerdict(root, config, 'Write', 'queue/night-state.json', 's2'), 'allow', 'a day session is unchanged');
  });
  test('Read of the queue stays allowed', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    assert.equal(fileVerdict(root, config, 'Read', 'queue/night.md', 's1'), 'allow');
  });
});

describe('claim registers the session', () => {
  const CLAIM = 'node /plugin/scripts/night-lock.mjs claim --run run-1';
  test('a registration lock failure throws instead of being swallowed (fail closed)', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker());
    fs.writeFileSync(`${file}.lock`, `${process.pid}\n`);
    process.env.SUPERFLOW_NIGHT_LOCK_WAIT_MS = '200';
    try {
      assert.throws(() => registerClaim(bashInput(root, CLAIM, 'sess-a'), { now: NOW }), /locked/i);
    } finally {
      delete process.env.SUPERFLOW_NIGHT_LOCK_WAIT_MS;
    }
  });
  test('registers on night-lock.mjs claim', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker());
    assert.equal(registerClaim(bashInput(root, CLAIM, 'sess-a'), { now: NOW }), true);
    assert.deepEqual(readMarker(file, { now: NOW }).sessions, ['sess-a']);
    assert.equal(isNightSession({ session_id: 'sess-a', cwd: root }, { now: NOW }), true);
  });
  test('works for a quoted script path and a PowerShell call', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker());
    const input = { ...bashInput(root, 'node "C:\\kit\\scripts\\night-lock.mjs" claim --run run-1', 'sess-b'), tool_name: 'PowerShell' };
    assert.equal(registerClaim(input, { now: NOW }), true);
  });
  test('does not register other commands, other subcommands, a wrong run id or without a marker', () => {
    const { root, file } = setup();
    assert.equal(registerClaim(bashInput(root, CLAIM, 's'), { now: NOW }), false);
    writeMarker(file, validMarker());
    const others = ['node /p/night-lock.mjs status', 'node /p/night-lock.mjs claim --run other', 'echo night-lock.mjs claim', 'node /p/other.mjs claim', 'git status'];
    for (const cmd of others) {
      assert.equal(registerClaim(bashInput(root, cmd, 's'), { now: NOW }), false, cmd);
    }
    assert.equal(registerClaim({ tool_name: 'Read', tool_input: {}, cwd: root, session_id: 's' }, { now: NOW }), false);
    assert.equal(registerClaim(bashInput(root, CLAIM, ''), { now: NOW }), false);
    assert.deepEqual(readMarker(file, { now: NOW }).sessions, []);
  });
  test('does not register under an expired marker', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker());
    assert.equal(registerClaim(bashInput(root, CLAIM, 's'), { now: NOW + 9 * HOUR }), false);
  });
});

describe('claim registration is narrow (review findings)', () => {
  const claimOk = (cmd, { tool = 'Bash', now = NOW } = {}) => {
    const { root, file } = setup();
    writeMarker(file, validMarker());
    const input = { ...bashInput(root, cmd, 'sess'), tool_name: tool };
    const r = registerClaim(input, { now });
    assert.equal(r, readMarker(file, { now }).sessions.includes('sess'), cmd);
    return r;
  };
  test('requires --run and the marker run id', () => {
    assert.equal(claimOk('node /p/night-lock.mjs claim'), false);
    assert.equal(claimOk('node /p/night-lock.mjs claim --run wrong'), false);
    assert.equal(claimOk('node /p/night-lock.mjs claim --run'), false);
    assert.equal(claimOk('node /p/night-lock.mjs claim --run run-1'), true);
    assert.equal(claimOk('node /p/night-lock.mjs claim --run=run-1'), true);
  });
  test('does not register before the run starts', () => {
    assert.equal(claimOk('node /p/night-lock.mjs claim --run run-1', { now: NOW - 2 * HOUR }), false);
  });
  test('does not register after && or || or in a conditional or after another command', () => {
    for (const cmd of [
      'false && node /p/night-lock.mjs claim --run run-1',
      'false || node /p/night-lock.mjs claim --run run-1',
      'true; node /p/night-lock.mjs claim --run run-1',
      'cd /x && node /p/night-lock.mjs claim --run run-1',
      'if false; then node /p/night-lock.mjs claim --run run-1; fi',
      'echo $(node /p/night-lock.mjs claim --run run-1)',
      'bash -c "node /p/night-lock.mjs claim --run run-1"',
    ]) {
      assert.equal(claimOk(cmd), false, cmd);
    }
  });
  test('claim --help does not register', () => {
    assert.equal(claimOk('node /p/night-lock.mjs claim --help'), false);
    assert.equal(claimOk('node /p/night-lock.mjs claim --run run-1 --help'), false);
  });
  test('node flags before the script are skipped; PowerShell call operator works', () => {
    assert.equal(claimOk('node --no-warnings /p/night-lock.mjs claim --run run-1'), true);
    assert.equal(claimOk('node -r ./x.js /p/night-lock.mjs claim --run run-1'), true);
    assert.equal(claimOk('& node "C:\\kit\\scripts\\night-lock.mjs" claim --run run-1', { tool: 'PowerShell' }), true);
    assert.equal(claimOk('& "node" "C:\\kit\\scripts\\night-lock.mjs" claim --run run-1', { tool: 'PowerShell' }), true);
  });
});

describe('marker validity and fallback (review findings)', () => {
  test('a far-future expiry cannot extend a marker past end plus 30 minutes', () => {
    const { file } = setup();
    const m = { ...validMarker(), start: new Date(NOW - 10 * HOUR).toISOString(), end: new Date(NOW - HOUR).toISOString(), expiry: '2099-01-01T00:00:00Z' };
    writeMarker(file, m);
    assert.equal(readMarker(file, { now: NOW }), null);
    writeMarker(file, { ...m, end: new Date(NOW - 10 * 60 * 1000).toISOString() });
    assert.ok(readMarker(file, { now: NOW }));
  });
  test('.agent-scope fallback needs a run: line, not a bare token', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker([]));
    const wt = makeWorktree(root, 'slot');
    const input = { session_id: 'subagent', cwd: wt };
    for (const text of ['run-1\n', 'note run-1 here\n', 'xrun: run-1\n', 'run: run-1-extra\n']) {
      fs.writeFileSync(path.join(wt, '.agent-scope'), text);
      assert.equal(isNightSession(input, { now: NOW }), false, text);
    }
    fs.writeFileSync(path.join(wt, '.agent-scope'), 'slot\r\n  run: run-1  \r\n');
    assert.equal(isNightSession(input, { now: NOW }), true);
  });
});

describe('queue and marker path matching (review findings)', () => {
  const win = process.platform === 'win32';
  function denied(root, config, p) {
    const v = evaluateFileTool({ tool_name: 'Write', tool_input: { file_path: p }, cwd: root, session_id: 's1' }, { config, exec: mockExec(), env: {}, now: NOW });
    return v?.decision === 'deny';
  }
  test('trailing dot, other case and stream suffix on win32', { skip: win ? false : 'win32 path rules only' }, () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    for (const p of ['queue/night.md.', 'queue/night.md ', 'queue/NIGHT.MD', 'queue\\Night.md', 'queue/night.md::$DATA', 'queue/night.md:stream', 'queue/night.md.::$DATA']) {
      assert.equal(denied(root, config, p), true, p);
    }
    assert.equal(denied(root, config, file.toUpperCase()), true, 'marker upper case');
    assert.equal(denied(root, config, `${file}::$DATA`), true, 'marker stream');
    assert.equal(denied(root, config, 'queue/night.md.bak'), false);
    assert.equal(denied(root, config, 'queue/night.mdx'), false);
  });
  test('long-path, device and UNC admin-share forms on win32', { skip: win ? false : 'win32 path rules only' }, () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const q = path.join(root, 'queue', 'night.md');
    for (const p of [`\\\\?\\${q}`, `\\\\.\\${q}`, `//?/${q.replace(/\\/g, '/')}`, `\\\\?\\${q}::$DATA`]) {
      assert.equal(denied(root, config, p), true, p);
    }
    assert.equal(denied(root, config, `\\\\?\\${file}`), true, 'marker long path');
    const unc = `\\\\localhost\\${q[0]}$${q.slice(2)}`;
    assert.equal(denied(root, config, unc), true, unc);
    assert.equal(denied(root, config, `\\\\?\\UNC\\localhost\\${q[0]}$${q.slice(2)}`), true, 'long UNC');
    assert.equal(denied(root, config, `\\\\?\\${path.join(root, 'queue', 'other.md')}`), false);
  });
  test('case-insensitive on darwin, exact on linux', { skip: win ? 'covered by the win32 test' : false }, () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    assert.equal(denied(root, config, 'queue/NIGHT.MD'), process.platform === 'darwin');
    assert.equal(denied(root, config, 'queue/night.md'), true);
  });
  test('a path through a symlinked or junctioned parent is the same file', (t) => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    fs.mkdirSync(path.join(root, 'queue'), { recursive: true });
    const link = path.join(root, 'alias');
    try {
      fs.symlinkSync(path.join(root, 'queue'), link, win ? 'junction' : 'dir');
    } catch (e) {
      t.skip(`cannot create a link here (${e.code})`);
      return;
    }
    assert.equal(denied(root, config, path.join(link, 'night.md')), true);
    assert.equal(denied(root, config, path.join(link, 'other.md')), false);
  });
  test('a file symlink to the queue or the marker is the same file', (t) => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    fs.mkdirSync(path.join(root, 'queue'), { recursive: true });
    fs.writeFileSync(path.join(root, 'queue', 'night.md'), 'q\n');
    const qLink = path.join(root, 'q-alias.md');
    const mLink = path.join(root, 'm-alias.json');
    try {
      fs.symlinkSync(path.join(root, 'queue', 'night.md'), qLink, 'file');
      fs.symlinkSync(file, mLink, 'file');
    } catch (e) {
      t.skip(`cannot create a file symlink here (${e.code})`);
      return;
    }
    assert.equal(denied(root, config, qLink), true, 'queue link');
    assert.equal(denied(root, config, mLink), true, 'marker link');
  });
  test('a Windows 8.3 short name of the marker file is the same file', { skip: win ? false : 'win32 only' }, (t) => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"for %I in ("${file}") do @echo %~sI"`], { encoding: 'utf8', windowsVerbatimArguments: true });
    const short = (r.stdout || '').trim();
    if (!short || path.basename(short).toLowerCase() === path.basename(file).toLowerCase()) {
      t.skip('8.3 short names are not enabled on this volume');
      return;
    }
    assert.equal(denied(root, config, short), true);
  });
});

describe('night helper failures never loosen a verdict', () => {
  test('a throwing night check in guard-files keeps the other verdicts', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const broken = new Proxy(config, {
      get: (t, k) => {
        if (k === 'paths') throw new Error('boom');
        return t[k];
      },
    });
    const v = evaluateFileTool({ tool_name: 'Write', tool_input: { file_path: 'src/generated/types.ts' }, cwd: root, session_id: 's1' }, { config: broken, exec: mockExec(), env: {}, now: NOW });
    assert.equal(v?.decision, 'deny');
  });
  test('nightVerdict keeps an ask when the session check throws, and never allows', () => {
    const input = new Proxy(
      {},
      {
        get: () => {
          throw new Error('boom');
        },
      },
    );
    assert.deepEqual(nightVerdict({ decision: 'ask', reason: 'r' }, input), { decision: 'ask', reason: 'r' });
    assert.deepEqual(nightVerdict({ decision: 'deny', reason: 'r' }, input), { decision: 'deny', reason: 'r' });
    assert.equal(nightVerdict({ decision: 'allow', reason: 'r' }, input), null);
  });
});

describe('night files (criterion 22)', () => {
  test('the queue, the state queue.mjs writes, its lock and the marker; from a worktree the main checkout too', () => {
    const { root, file, config } = setup();
    const f = nightFiles(root, config) ?? {};
    assert.deepEqual(
      [f.queues, f.states, f.marker].map((v) => JSON.stringify(v)),
      [[path.join(root, 'queue', 'night.md')], [path.join(root, 'queue', STATE_FILE), path.join(root, 'queue', 'night-state.lock')], file].map((v) => JSON.stringify(v)),
    );
    const wt = makeWorktree(root, 'slot-files');
    const w = nightFiles(wt, { ...config, repoRoot: wt }) ?? {};
    assert.deepEqual(w.queues, [path.join(wt, 'queue', 'night.md'), path.join(root, 'queue', 'night.md')]);
  });
  test('Edit and Write on the git config are denied at night', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const v = (tool, sid) => evaluateFileTool({ tool_name: tool, tool_input: { file_path: '.git/config' }, cwd: root, session_id: sid }, { config, exec: mockExec(), env: {}, now: NOW });
    for (const tool of ['Edit', 'Write']) {
      assert.equal(v(tool, 's1')?.decision, 'deny', tool);
      assert.notEqual(v(tool, 's2')?.decision, 'deny', tool);
    }
  });
  test('paths.queue moves the queue and the state with it', () => {
    const { root, config } = setup();
    const f = nightFiles(root, { ...config, paths: { ...config.paths, queue: 'plans/night-queue.md' } });
    assert.deepEqual(f.queues, [path.join(root, 'plans', 'night-queue.md')]);
    assert.deepEqual(f.states, [path.join(root, 'plans', STATE_FILE), path.join(root, 'plans', 'night-state.lock')]);
  });
});

describe('night rules through the hook input (criterion 22, safety)', () => {
  function liveNight(sessions, marker = { branch: 'night/2026-01-10', target: 'dev' }) {
    const { root, file, config } = setup();
    writeMarker(file, { ...validMarker(sessions), ...marker });
    return { root, config };
  }
  const verdict = (root, config, command, sid) => {
    const v = runHook(bashInput(root, command, sid), { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW });
    return v ? v.decision : 'allow';
  };
  test('a registered session may not gh pr merge, release the marker or write the queue, state or marker', () => {
    const { root, config } = liveNight(['s1']);
    const merge = runHook(bashInput(root, 'gh pr merge 7 --squash --match-head-commit abc1234', 's1'), { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW });
    assert.match(merge?.reason ?? '', /night-branch\.mjs merge/);
    for (const cmd of [
      'gh pr merge 7 --squash --match-head-commit abc1234',
      'rm .git/superflow/*',
      'mv queue queue.old',
      'rm queue/night-state.{json,lock}',
      'node plugins/superflow/scripts/night-lock.mjs release',
      'echo x > queue/night.md',
      'rm queue/night-state.json',
      `cp x.json ${markerPath(root).split(path.sep).join('/')}`,
      'git push origin HEAD:night/2026-01-10',
      'git push origin HEAD:dev',
    ]) {
      assert.equal(verdict(root, config, cmd, 's1'), 'deny', cmd);
    }
    assert.equal(verdict(root, config, 'node plugins/superflow/scripts/night-branch.mjs merge 7', 's1'), 'allow');
    // No queue directory here: a trailing slash alone says the destination is a directory, and
    // Copy-Item onto a missing directory creates it with the source's contents.
    assert.equal(verdict(root, config, 'mv draft.md queue/', 's1'), 'allow');
    assert.equal(
      runHook({ ...bashInput(root, 'Copy-Item -Recurse C:/tmp/newq -Destination queue', 's1'), tool_name: 'PowerShell' }, { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW })?.decision,
      'deny',
    );
  });
  test('a day session during a live night may not push to the night branch, and is otherwise unchanged', () => {
    const { root, config } = liveNight(['s1']);
    assert.equal(verdict(root, config, 'git push origin HEAD:night/2026-01-10', 's2'), 'deny');
    assert.equal(verdict(root, config, 'git push origin feature/x', 's2'), 'allow');
    assert.equal(verdict(root, config, 'node plugins/superflow/scripts/night-lock.mjs release', 's2'), 'allow');
    assert.equal(verdict(root, config, 'echo x > queue/night.md', 's2'), 'allow');
  });
  test('the marker target is the target: a push to it is refused at night, also when it is not the integration branch', () => {
    const { root, config } = liveNight(['s1'], { branch: 'night/2026-01-10', target: 'release/2' });
    assert.equal(verdict(root, config, 'git push origin HEAD:release/2', 's1'), 'deny');
    assert.equal(verdict(root, config, 'git push origin HEAD:release/2', 's2'), 'allow');
  });
  test('a worktree session of the run (.agent-scope) gets the night rules too', () => {
    const { root, config } = liveNight([]);
    const wt = makeWorktree(root, 'task-a');
    fs.writeFileSync(path.join(wt, '.agent-scope'), 'run: run-1\n');
    const v = runHook({ tool_name: 'Bash', tool_input: { command: 'node /p/night-lock.mjs release' }, cwd: wt, session_id: 'sub' }, { config: { ...config, repoRoot: wt }, exec: mockExec(), branch: 'e1/a', tmpDir: FAKE_TMP, env: {}, now: NOW });
    assert.equal(v?.decision, 'deny');
  });
  test('no marker, an expired marker and a marker without a branch add no rule', () => {
    const { root, file, config } = setup();
    assert.equal(verdict(root, config, 'git push origin HEAD:night/2026-01-10', 's1'), 'allow');
    writeMarker(file, { ...validMarker(['s1']), branch: 'night/2026-01-10' });
    const late = runHook(bashInput(root, 'git push origin HEAD:night/2026-01-10', 's2'), { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW + 9 * HOUR });
    assert.equal(late, null);
    writeMarker(file, validMarker(['s1']));
    assert.equal(verdict(root, config, 'git push origin HEAD:night/2026-01-10', 's2'), 'allow');
  });
});

describe('an internal guard error denies at night and allows in the day (D12)', () => {
  const broken = new Proxy(
    {},
    {
      get: () => {
        throw new Error('boom');
      },
    },
  );
  test('runHook: an analysis error is a deny for a night session', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker(['s1']));
    const night = runHook(bashInput(root, 'ls', 's1'), { config: broken, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW });
    assert.equal(night?.decision, 'deny');
    assert.match(night.reason, /^Night mode: /);
    const day = runHook(bashInput(root, 'ls', 's2'), { config: broken, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW });
    assert.equal(day, null);
  });
  test('hookVerdict: any error of the guard is a deny for a night session and nothing for a day session', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker(['s1']));
    const boom = () => {
      throw new Error('boom');
    };
    const opts = { register: boom, run: boom, now: NOW };
    assert.equal(hookVerdict(bashInput(root, 'ls', 's1'), opts)?.decision, 'deny');
    assert.equal(hookVerdict(bashInput(root, 'ls', 's2'), opts), null);
  });
  test('hookVerdict: a busy marker lock refuses the claim', () => {
    const { root } = setup();
    const opts = {
      register: () => {
        throw new MarkerLockError('busy');
      },
      run: () => null,
      now: NOW,
    };
    const v = hookVerdict(bashInput(root, 'node /p/night-lock.mjs claim --run run-1', 's1'), opts);
    assert.equal(v?.decision, 'deny');
    assert.match(v.reason, /marker lock busy/);
  });
  test('evaluateFileTool: a failing night file check denies for a night session and keeps the day verdict', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const bad = { ...config, paths: { ...config.paths, queue: 42 } };
    const v = (sid) => evaluateFileTool({ tool_name: 'Edit', tool_input: { file_path: 'src/a.ts' }, cwd: root, session_id: sid }, { config: bad, exec: mockExec(), env: {}, now: NOW });
    assert.equal(v('s1')?.decision, 'deny');
    assert.equal(v('s2'), null);
  });
  test('evaluateFileTool: a merged-migration lookup that does not finish denies at night and allows in the day', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    fs.mkdirSync(path.join(root, 'src', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'migrations', '001_init.ts'), 'x');
    const slow = () => {
      throw Object.assign(new Error('timed out'), { killed: true, code: 'ETIMEDOUT' });
    };
    const v = (sid) => evaluateFileTool({ tool_name: 'Edit', tool_input: { file_path: 'src/migrations/001_init.ts' }, cwd: root, session_id: sid }, { config, exec: slow, env: {}, now: NOW });
    assert.equal(v('s1')?.decision, 'deny');
    assert.equal(v('s2'), null);
  });
  test('evaluateFileTool: a merged-migration lookup git could not run denies at night and allows in the day', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    fs.mkdirSync(path.join(root, 'src', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'migrations', '001_init.ts'), 'x');
    const missing = () => {
      throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' });
    };
    const v = (sid) => evaluateFileTool({ tool_name: 'Edit', tool_input: { file_path: 'src/migrations/001_init.ts' }, cwd: root, session_id: sid }, { config, exec: missing, env: {}, now: NOW });
    assert.equal(v('s1')?.decision, 'deny');
    assert.equal(v('s2'), null);
  });
  test('evaluateFileTool: the merged-migration lookups stop at a shared deadline', (t) => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    fs.mkdirSync(path.join(root, 'src', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'migrations', '001_init.ts'), 'x');
    let clock = 1000;
    t.mock.method(Date, 'now', () => clock);
    const calls = [];
    // Each lookup finds nothing and takes 25 s, past the 20 s budget.
    const slow = (cmd, args) => {
      calls.push(args.join(' '));
      clock += 25000;
      throw Object.assign(new Error('not found'), { status: 128 });
    };
    const v = evaluateFileTool({ tool_name: 'Edit', tool_input: { file_path: 'src/migrations/001_init.ts' }, cwd: root, session_id: 's1' }, { config, exec: slow, env: {}, now: NOW });
    assert.equal(calls.length, 1);
    assert.equal(v?.decision, 'deny');
  });
  test('fileHookVerdict: the same for the file guard', () => {
    const { root, file } = setup();
    writeMarker(file, validMarker(['s1']));
    const opts = {
      evaluate: () => {
        throw new Error('boom');
      },
      now: NOW,
    };
    const input = (sid) => ({ tool_name: 'Edit', tool_input: { file_path: 'src/a.ts' }, cwd: root, session_id: sid });
    assert.equal(fileHookVerdict(input('s1'), opts)?.decision, 'deny');
    assert.equal(fileHookVerdict(input('s2'), opts), null);
  });
});

describe('hook entry points', () => {
  const HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks');
  const live = (sessions) => {
    const root = fakeRepo('superflow-night-spawn-');
    const now = Date.now();
    writeMarker(markerPath(root), { ...buildMarker({ runId: 'run-1', start: now - HOUR, end: now + 4 * HOUR }), sessions });
    return root;
  };
  const spawn = (hook, input) => {
    const r = spawnSync(process.execPath, [path.join(HOOKS, hook)], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: '' } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  const bash = (root, sid) => ({ tool_name: 'Bash', tool_input: { command: 'npm install left-pad' }, cwd: root, session_id: sid });
  const edit = (root, sid) => ({ tool_name: 'Edit', tool_input: { file_path: '.claude/settings.json' }, cwd: root, session_id: sid });

  test('guard-bash: registered session gets a deny with the night prefix', () => {
    const out = spawn('guard-bash.mjs', bash(live(['s1']), 's1'));
    assert.equal(out.permissionDecision, 'deny');
    assert.ok(out.permissionDecisionReason.startsWith(NIGHT_DENY_PREFIX));
  });
  test('guard-bash: unregistered session still gets ask', () => {
    assert.equal(spawn('guard-bash.mjs', bash(live(['s1']), 's2')).permissionDecision, 'ask');
  });
  test('guard-files: registered session gets a deny with the night prefix', () => {
    const out = spawn('guard-files.mjs', edit(live(['s1']), 's1'));
    assert.equal(out.permissionDecision, 'deny');
    assert.ok(out.permissionDecisionReason.startsWith(NIGHT_DENY_PREFIX));
  });
  test('guard-files: unregistered session still gets ask', () => {
    assert.equal(spawn('guard-files.mjs', edit(live(['s1']), 's2')).permissionDecision, 'ask');
  });
  test('guard-bash: a claim command registers the session end to end', () => {
    const root = live([]);
    const claim = { tool_name: 'Bash', tool_input: { command: 'node /p/night-lock.mjs claim --run run-1' }, cwd: root, session_id: 'sx' };
    spawn('guard-bash.mjs', claim);
    assert.equal(spawn('guard-bash.mjs', bash(root, 'sx')).permissionDecision, 'deny');
  });
});

describe('.agent-scope is protected for night sessions (review finding)', () => {
  function scopeSetup(text = 'slot\nrun: run-1\n') {
    const { root, file, config } = setup();
    writeMarker(file, validMarker([]));
    const wt = makeWorktree(root, 'slot');
    fs.writeFileSync(path.join(wt, '.agent-scope'), text);
    return { root, file, wt, config: { ...config, repoRoot: wt } };
  }
  function fileV(wt, config, tool, p, sid = 'other') {
    const v = evaluateFileTool({ tool_name: tool, tool_input: { file_path: p }, cwd: wt, session_id: sid }, { config, exec: mockExec(), env: {}, now: NOW });
    return v ? v.decision : 'allow';
  }
  function bashV(wt, config, command, sid = 'other') {
    const v = runHook({ tool_name: 'Bash', tool_input: { command }, cwd: wt, session_id: sid }, { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW });
    return v ? v.decision : 'allow';
  }

  test('Edit and Write of .agent-scope are denied when the file carries a run: line', () => {
    const { wt, config } = scopeSetup();
    for (const tool of ['Edit', 'Write']) {
      assert.equal(fileV(wt, config, tool, '.agent-scope'), 'deny', tool);
      assert.equal(fileV(wt, config, tool, path.join(wt, '.agent-scope')), 'deny');
      assert.equal(fileV(wt, config, tool, '.AGENT-SCOPE.'), 'deny');
    }
  });
  test('the registered orchestrator can create .agent-scope in a new task worktree', () => {
    const { root, file, config } = setup();
    writeMarker(file, validMarker(['s1']));
    const fresh = path.join(root, '.claude', 'worktrees', 'fresh');
    const cfg = { ...config, repoRoot: root };
    assert.equal(fileV(root, cfg, 'Write', path.join(fresh, '.agent-scope'), 's1'), 'allow');
    assert.equal(fileV(root, cfg, 'Write', '.agent-scope', 's1'), 'allow');
    assert.equal(bashV(root, cfg, `echo 'run: run-1' > ${path.join(fresh, '.agent-scope').replace(/\\/g, '/')}`, 's1'), 'allow');
    assert.equal(bashV(root, cfg, 'printf x | tee .claude/worktrees/fresh/.agent-scope', 's1'), 'allow');
  });
  test('a subagent may write another worktree scope file but not its own', () => {
    const { root, wt, config } = scopeSetup();
    const other = makeWorktree(root, 'other');
    assert.equal(fileV(wt, config, 'Write', path.join(other, '.agent-scope')), 'allow');
    assert.equal(fileV(wt, config, 'Write', path.join(wt, '.agent-scope')), 'deny');
  });
  test('redirection-only, git --output, PowerShell colon form and drive-relative names are denied', () => {
    const { wt, config } = scopeSetup();
    for (const c of ['> .agent-scope', ': > ./.agent-scope', 'git diff --output=.agent-scope', 'git log --output=.agent-scope HEAD', 'git show --output=.agent-scope']) {
      assert.equal(bashV(wt, config, c), 'deny', c);
    }
    for (const c of ['git diff', 'git log --oneline']) assert.equal(bashV(wt, config, c), 'allow', c);
    const ps = (command) => {
      const v = runHook({ tool_name: 'PowerShell', tool_input: { command }, cwd: wt, session_id: 'other' }, { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW });
      return v ? v.decision : 'allow';
    };
    assert.equal(ps('Set-Content -LiteralPath:.agent-scope -Value x'), 'deny');
    assert.equal(ps('Remove-Item -Path:.agent-scope'), 'deny');
    assert.equal(fileV(wt, config, 'Write', 'C:.agent-scope'), 'deny');
  });
  test('a plain daytime scope file stays editable', () => {
    const { wt, config } = scopeSetup('slot-1\n');
    assert.equal(fileV(wt, config, 'Write', '.agent-scope'), 'allow');
    assert.equal(fileV(wt, config, 'Write', 'src/a.ts'), 'allow');
  });
  test('shell writes of .agent-scope are denied, reads are not', () => {
    const { wt, config } = scopeSetup();
    for (const c of ['echo slot > .agent-scope', 'echo x >> ./.agent-scope', 'sed -i /run/d .agent-scope', 'rm .agent-scope', 'tee .agent-scope', 'cp x .agent-scope', 'printf a | tee -a .agent-scope', 'node -e "fs.writeFileSync(\'.agent-scope\',\'\')"']) {
      assert.equal(bashV(wt, config, c), 'deny', c);
    }
    for (const c of ['cat .agent-scope', 'grep run .agent-scope', 'echo hi > out.txt']) {
      assert.equal(bashV(wt, config, c), 'allow', c);
    }
  });

  // Integration run 3 of stage D: in a task worktree, `printf '*' > <evidence>/.gitignore` was
  // refused, and so was the deferral that followed, since its --reason quoted this refusal.
  test('a wildcard printed into a file is not a name of the file, and a script of the plugin may carry the name as text; the rest is still refused', () => {
    const { root, wt, config } = scopeSetup();
    const plugin = path.join(root, 'plugin');
    const v = (command, tool = 'Bash') => {
      const r = runHook({ tool_name: tool, tool_input: { command }, cwd: wt, session_id: 'other' }, { config, exec: mockExec(), branch: 'feature/x', tmpDir: FAKE_TMP, env: {}, now: NOW, pluginRoot: plugin });
      return r ? r.decision : 'allow';
    };
    const slash = (...parts) => path.join(plugin, ...parts).split(path.sep).join('/');
    const reason = '"Guard refused (Night mode: .agent-scope ties this worktree to the night run)"';
    for (const c of [
      `printf '*' > out.txt`,
      'printf "*" > out.txt',
      'echo * > out.txt',
      'printf "%s\n" "*.log" >> out.txt',
      "M=/x/main; mkdir -p $M/reports/proof/t3 && printf '*' > $M/reports/proof/.gitignore",
      `node "${slash('scripts', 'queue.mjs')}" set t3 deferred --category guard --reason ${reason}`,
    ]) {
      assert.equal(v(c), 'allow', c);
    }
    for (const c of [
      'printf x > .agent-scope',
      `echo '*' >> ./.agent-scope`,
      `rm -f '.agent-'*`,
      `rm -f '.agent-*'`,
      `tar -xf a.tar '.agent-*'`,
      `pwsh -Command "Remove-Item '.agent-*'"`,
      `cmd /c 'del ".agent-*"'`,
      `node -e "require('fs').writeFileSync('.agent-scope','')"`,
      `node other.mjs --reason ${reason}`,
      `node --require ./x.js "${slash('scripts', 'queue.mjs')}" --reason ${reason}`,
      `node "${slash('scripts', '..', 'evil.mjs')}" --reason ${reason}`,
      `node "\${CLAUDE_PLUGIN_ROOT}/scripts/queue.mjs" set t3 deferred --reason ${reason}`,
      `python3 -c "open('.agent-scope','w')"`,
      // What printf and echo print into a pipe or a command substitution may become a file name.
      'rm -f $(echo .agent-scope)',
      'rm -f `echo .agent-scope`',
      'x=$(echo .agent-scope); rm -f "$x"',
      'echo .agent-scope | while read f; do rm "$f"; done',
      'echo .agent-scope | tar -cf x.tar --remove-files -T -',
      `printf '%s\n' .agent-scope | xargs rm`,
      'echo .agent-scope > /dev/stdout | xargs rm',
      'echo .agent-scope 3>&1 > out.txt >&3 | xargs rm',
      'echo .agent-scope > >(xargs rm)',
      // The name written into a file can be read back; `printf -v` fills a variable; a descriptor
      // moved back (`1<&4`) or a `{name}>` redirect leaves the output on the pipe.
      `printf '%s' .agent-scope > out.txt`,
      'echo .agent-scope > l && rm -f $(cat l)',
      `printf -v X '.agent-*' > out.txt; rm -f $X`,
      `printf -vX '.agent-*' > out.txt; rm -f $X`,
      `rm -f $(echo '.agent-scop?' {o}>out.txt)`,
      `echo '.agent-*' 4>&1 > out.txt 1<&4 | xargs rm`,
      `echo '.agent-*' 4>&1 > out.txt 1<>out2.txt | xargs rm`,
      `echo '*' 4>&1 > out.txt 1<&4`,
      `echo '*' > out.txt 1<>out2.txt`,
      // A word that starts with a dot is expanded by bash, or by a later command that reads the
      // file back; a device path, however written, sends the output on.
      'echo .agent-sc* > l',
      `printf '%s\n' .agent-scop? > l`,
      'echo .* > l',
      `echo '.agent-sc*' > l; rm -f $(cat l)`,
      `rm -f $(echo '.agent-*' 2>err.txt</dev/null)`,
      `echo '*' 2>err.txt</dev/null | xargs rm`,
      `echo '*' 2>err.txt</dev/null`,
      `shopt -s dotglob; echo * > out.txt; rm -f $(cat out.txt)`,
      `GLOBIGNORE=x; echo * > out.txt`,
      `export GLOBIGNORE=x; echo '*' > out.txt`,
      // Braces, a glob option built at run time, eval, or a program named echo.
      'echo {x,.agent-sc*} > f; rm -f $(cat f)',
      `printf '%s\n' {.ag*,} > h`,
      'echo {.,}ag* > f',
      'x=dot; shopt -s ${x}glob; echo * > g',
      'x=dot; eval "shopt -s ${x}glob"; echo * > f',
      "x=GLOBIG; declare ${x}NORE=x; echo '*' > g",
      "./echo '*' > f",
      'x=dotg; shopt -s ${x}lob; echo * > g',
      "printf -v X '*' > out.txt",
      "$'\\x73hopt' -s $'dotg\\x6cob'; echo * > f",
      'sho?t -s dotg?ob; echo * > f',
      'read GL?BIGNORE <<< x; echo * > f',
      'mapfile GL?BIGNORE <<< x; echo * > f',
      "printf -v GL?BIGNORE x; echo '*' > f",
      'x=shopt y=lob; $x -s dotg$y; echo * > f',
      'f() { shopt -s dotglob; }; f; echo * > f',
      'printf %n GLOBIGNORE; echo * > out.txt',
      // Word expansions that assign in the current shell, and a printf option held in a variable.
      'echo ${GLOBIGNORE:=x} > /dev/null; echo * > f',
      'mkdir -p ${GLOBIGNORE=x}; echo * > f',
      'x=${GLOBIGNORE:=x}; echo * > f',
      'true <<< ${GLOBIGNORE:=x}; echo * > f',
      'n=GLOBIGNORE; echo ${!n:=x} > /dev/null; echo * > f',
      'echo $[GLOBIGNORE=1] > /dev/null; echo * > f',
      'echo ${a[GLOBIGNORE=1]} > /dev/null; echo * > f',
      'o=-v; printf $o GLOBIGNORE x; echo * > f',
      'test -v a[GLOBIGNORE=1]; echo * > f',
      'n=GLOBIGNORE=1; test -v a[n]; echo * > f',
      '(( true ,GLOBIGNORE=1 )); echo *scope > l.txt',
      'true ; (( true ,GLOBIGNORE=1 )) && echo *scope > l.txt',
      'RANDOM=GLOBIGNORE=1; echo *scope > l.txt',
      'OPTIND=GLOBIGNORE=1; echo * > l.txt',
      'n=GLOBIGNORE=1; RANDOM=n; echo * > l.txt',
      `x="GLOB""IGNORE=1"; echo * > l.txt`,
      `echo G\\LOBIGNORE > n.txt; echo * > l.txt`,
      "n=GLOBIGNORE=1; cd . && true a[n] || mkdir -p x && printf '*' > x/.gitignore",
      // A program named node by path is not the plugin's node.
      `./node "${slash('scripts', 'queue.mjs')}" set t3 deferred --reason ${reason}`,
      `echo '*' > /./dev/stdout`,
      `echo '*' > //dev/stdout`,
      `echo '*' > /proc/self/../self/fd/1`,
      `cd /dev && echo '${wt.split(path.sep).join('/')}/*' > stdout`,
      `echo '*' > //./pipe/x`,
      // The plugin script exemption holds only for node, a literal path to an .mjs file under
      // scripts/, no option before it and no NODE_ variable.
      `node "${slash('scripts')}/$X.mjs" --reason ${reason}`,
      `node "${slash('scripts', 'queue.js')}" --reason ${reason}`,
      `node --inspect "${slash('scripts', 'queue.mjs')}" --reason ${reason}`,
      `python3 "${slash('scripts', 'queue.mjs')}" --reason ${reason}`,
      `NODE_OPTIONS="--require ./x.js" node "${slash('scripts', 'queue.mjs')}" --reason ${reason}`,
      `env NODE_OPTIONS=--require=./x.js node "${slash('scripts', 'queue.mjs')}" --reason ${reason}`,
    ]) {
      assert.equal(v(c), 'deny', c);
    }
    // PowerShell's echo passes objects down the pipe, and its arguments can run a script block.
    for (const c of [
      `Remove-Item '.agent-*'`,
      `Clear-Content '.agent-*'`,
      `echo x | Set-Content '.agent-scop?'`,
      `Write-Output '*' | Out-File out.txt; Remove-Item '.agent-*'`,
      'echo .agent-scope | Remove-Item',
      'Remove-Item (echo .agent-scope)',
      `node "${slash('scripts', 'queue.mjs')}" set t3 deferred --reason @(Remove-Item .agent-scope)`,
      `node "${slash('scripts', 'queue.mjs')}" set t3 deferred --reason $({Remove-Item .agent-scope}.Invoke())`,
      `node "${slash('scripts', 'queue.mjs')}" set t3 deferred --reason "$([IO.File]::Delete('.agent-scope'))"`,
      `echo '.agent-*' | Remove-Item -Force`,
      'echo { Remove-Item .agent-scope }.Invoke() > out.txt',
    ]) {
      assert.equal(v(c, 'PowerShell'), 'deny', c);
    }
  });
});
