// 0.5 env var names: ignored, with one stderr warning naming the 1.0 variable (spec criterion 5, D8).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LEGACY_DEBOUNCE_DIR, LEGACY_GATE_LOCK, LEGACY_MARKER_DIR, LEGACY_PLUGIN, LEGACY_PLUGIN_ID, RENAMED_ENV, envValue } from '../scripts/lib/legacy.mjs';
import { markerPath, withMarkerLock } from '../scripts/lib/night.mjs';
import { OLD_PLUGIN, fakeRepo } from './helpers.mjs';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const OLD_DEBUG = `${OLD_PLUGIN.replace('-', '_').toUpperCase()}_DEBUG`;
const OLD_STALE = `${OLD_PLUGIN.replace('-', '').toUpperCase()}_NIGHT_LOCK_STALE_MS`;
const OLD_WAIT = `${OLD_PLUGIN.replace('-', '').toUpperCase()}_NIGHT_LOCK_WAIT_MS`;
const NAMES = [OLD_DEBUG, OLD_STALE, OLD_WAIT, 'SUPERFLOW_DEBUG', 'SUPERFLOW_NIGHT_LOCK_STALE_MS', 'SUPERFLOW_NIGHT_LOCK_WAIT_MS', 'CLAUDE_PROJECT_DIR'];

/** The test's environment without any of the renamed variables, plus `extra`. */
function envWith(extra = {}) {
  const env = { ...process.env };
  for (const name of NAMES) delete env[name];
  return { ...env, ...extra };
}

const run = (script, args, cwd, extra) => spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { cwd, encoding: 'utf8', env: envWith(extra) });
const lines = (text) => text.split(/\r?\n/).filter(Boolean);

describe('night lock knobs', () => {
  test('each old knob that is set gets one warning naming its new variable', () => {
    const r = run('night-lock.mjs', ['status'], fakeRepo('superflow-env-'), { [OLD_STALE]: '200', [OLD_WAIT]: '300' });
    assert.equal(r.status, 0, r.stderr);
    const stale = lines(r.stderr).filter((l) => l.includes(OLD_STALE));
    const wait = lines(r.stderr).filter((l) => l.includes(OLD_WAIT));
    assert.equal(stale.length, 1, r.stderr);
    assert.match(stale[0], /SUPERFLOW_NIGHT_LOCK_STALE_MS/);
    assert.equal(wait.length, 1, r.stderr);
    assert.match(wait[0], /SUPERFLOW_NIGHT_LOCK_WAIT_MS/);
  });

  test('without old variables nothing is printed on stderr', () => {
    const r = run('night-lock.mjs', ['status'], fakeRepo('superflow-env-'), { SUPERFLOW_NIGHT_LOCK_WAIT_MS: '300' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
  });

  test('one warning per process, however often the marker lock is taken', () => {
    const file = markerPath(fakeRepo('superflow-env-'));
    const written = [];
    const write = process.stderr.write;
    process.env[OLD_WAIT] = '5000';
    process.stderr.write = (chunk, ...rest) => {
      written.push(String(chunk));
      return true;
    };
    try {
      withMarkerLock(file, () => 1);
      withMarkerLock(file, () => 2);
    } finally {
      process.stderr.write = write;
      delete process.env[OLD_WAIT];
    }
    assert.equal(written.join('').split(OLD_WAIT).length - 1, 1, written.join(''));
  });
});

describe('notify debug switch', () => {
  const args = ['--title', 't', '--message', 'm'];

  test('the old name is ignored, with one warning naming SUPERFLOW_DEBUG', () => {
    const r = run('notify.mjs', args, fakeRepo('superflow-env-'), { [OLD_DEBUG]: '1' });
    assert.equal(r.status, 0);
    assert.equal(lines(r.stderr).length, 1, r.stderr);
    assert.match(r.stderr, new RegExp(`${OLD_DEBUG}.*SUPERFLOW_DEBUG`));
    assert.doesNotMatch(r.stderr, /^notify:/m);
  });

  test('the new name prints why nothing was sent', () => {
    const r = run('notify.mjs', args, fakeRepo('superflow-env-'), { SUPERFLOW_DEBUG: '1' });
    assert.equal(r.status, 0);
    assert.match(r.stderr, /^notify: ntfy server or topic not configured/m);
  });
});

describe('envValue', () => {
  const quiet = () => {
    const lines = [];
    return { lines, warn: (line) => lines.push(line), seen: new Set() };
  };

  test('reads only the new name: an old value never leaks through', () => {
    const q = quiet();
    assert.equal(envValue('SUPERFLOW_NIGHT_LOCK_WAIT_MS', { env: { [OLD_WAIT]: '5' }, ...q }), undefined);
    assert.equal(envValue('SUPERFLOW_NIGHT_LOCK_WAIT_MS', { env: { [OLD_WAIT]: '5', SUPERFLOW_NIGHT_LOCK_WAIT_MS: '7' }, ...q }), '7');
  });

  test('warns once per old name, naming the new one, and not at all without it', () => {
    const q = quiet();
    envValue('SUPERFLOW_DEBUG', { env: {}, ...q });
    assert.deepEqual(q.lines, []);
    envValue('SUPERFLOW_DEBUG', { env: { [OLD_DEBUG]: '1' }, ...q });
    envValue('SUPERFLOW_DEBUG', { env: { [OLD_DEBUG]: '1' }, ...q });
    assert.deepEqual(q.lines, [`superflow: ${OLD_DEBUG} is ignored since 1.0; set SUPERFLOW_DEBUG instead`]);
  });

  test('a name that was never renamed gets no warning', () => {
    const q = quiet();
    assert.equal(envValue('NTFY_TOPIC', { env: { NTFY_TOPIC: 't', [OLD_DEBUG]: '1' }, ...q }), 't');
    assert.deepEqual(q.lines, []);
  });
});

describe('legacy names', () => {
  test('are the names 0.5 used', () => {
    assert.equal(LEGACY_PLUGIN, OLD_PLUGIN);
    assert.equal(LEGACY_PLUGIN_ID, `${OLD_PLUGIN}@${OLD_PLUGIN}`);
    assert.equal(LEGACY_MARKER_DIR, OLD_PLUGIN);
    assert.equal(LEGACY_GATE_LOCK, `${OLD_PLUGIN}-gate.lock`);
    assert.equal(LEGACY_DEBOUNCE_DIR, OLD_PLUGIN);
    assert.deepEqual(RENAMED_ENV, {
      SUPERFLOW_DEBUG: OLD_DEBUG,
      SUPERFLOW_NIGHT_LOCK_STALE_MS: OLD_STALE,
      SUPERFLOW_NIGHT_LOCK_WAIT_MS: OLD_WAIT,
    });
  });
});
