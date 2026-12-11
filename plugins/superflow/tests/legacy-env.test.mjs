// 0.5 env var names: ignored, with one stderr warning naming the 1.0 variable (spec criterion 5, D8).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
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
