// Night mode marker: <git-common-dir>/superflow/night.json, shared by all worktrees, never tracked.
// Fields: runId, start, end, expiry (end + 30 minutes), resumable, sessions (registered session ids), lockPid.
// An expired or malformed marker means "no night". Night mode only ever makes the guard stricter.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findRepoRoot, normalizePath } from './config.mjs';
import { LEGACY_MARKER_DIR, envValue } from './legacy.mjs';

export const EXPIRY_GRACE_MS = 30 * 60 * 1000;

const toMs = (v) => (typeof v === 'number' ? v : Date.parse(v));

/** Shared git dir for a directory (main checkout or any linked worktree), read from the files, or null. */
export function commonGitDir(cwd) {
  const root = findRepoRoot(path.resolve(cwd || process.cwd()));
  if (!root) return null;
  const dotGit = path.join(root, '.git');
  try {
    if (fs.statSync(dotGit).isDirectory()) return dotGit;
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!m) return null;
    const gitDir = path.resolve(root, m[1]);
    try {
      const rel = fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim();
      if (rel) return path.resolve(gitDir, rel);
    } catch {
      // No commondir file: fall back to the .git/worktrees/<name> layout.
    }
    const parent = path.dirname(gitDir);
    return path.basename(parent) === 'worktrees' ? path.dirname(parent) : gitDir;
  } catch {
    return null;
  }
}

/** The main checkout of the repository a directory is in (also from a linked worktree), or null. */
export function mainCheckout(cwd) {
  const dir = commonGitDir(cwd);
  return dir && path.basename(dir) === '.git' ? path.dirname(dir) : null;
}

/** Path of the marker file for a directory, or null outside a repository. */
export function markerPath(cwd) {
  const dir = commonGitDir(cwd);
  return dir ? path.join(dir, 'superflow', 'night.json') : null;
}

/** Path of the 0.5 marker for a directory, or null outside a repository. Read only, never written. */
export function legacyMarkerPath(cwd) {
  const dir = commonGitDir(cwd);
  return dir ? path.join(dir, LEGACY_MARKER_DIR, 'night.json') : null;
}

/** Builds a marker. start and end are ms or ISO strings; expiry is end plus 30 minutes. */
export function buildMarker({ runId, start, end, resumable = false, sessions = [], lockPid = null }) {
  const endMs = toMs(end);
  return {
    runId,
    start: new Date(toMs(start)).toISOString(),
    end: new Date(endMs).toISOString(),
    expiry: new Date(endMs + EXPIRY_GRACE_MS).toISOString(),
    resumable: Boolean(resumable),
    sessions: [...sessions],
    lockPid,
  };
}

/** True for a well-formed marker (shape only, not expiry). */
export function isWellFormed(m) {
  return (
    m !== null &&
    typeof m === 'object' &&
    !Array.isArray(m) &&
    typeof m.runId === 'string' &&
    m.runId !== '' &&
    Number.isFinite(toMs(m.start)) &&
    Number.isFinite(toMs(m.end)) &&
    Number.isFinite(toMs(m.expiry)) &&
    Array.isArray(m.sessions) &&
    m.sessions.every((s) => typeof s === 'string')
  );
}

/** Reads the marker. Returns null when missing, malformed or expired (opts.now in ms for tests). */
export function readMarker(file, { now = Date.now() } = {}) {
  if (!file) return null;
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    if (!isWellFormed(m)) return null;
    if (now > Math.min(toMs(m.expiry), toMs(m.end) + EXPIRY_GRACE_MS)) return null;
    return m;
  } catch {
    return null;
  }
}

/**
 * Writes the marker atomically, creating its directory. On Windows a rename over a file that another
 * process has open fails with EPERM/EBUSY/EACCES (the guard reads the marker on every call), so the
 * rename is retried briefly.
 */
export function writeMarker(file, marker) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(marker, null, 2)}\n`);
  const deadline = Date.now() + 2000;
  for (;;) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      const transient = err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES';
      if (!transient || Date.now() > deadline) {
        fs.rmSync(tmp, { force: true });
        throw err;
      }
      sleep(15);
    }
  }
}

// Test knobs (milliseconds), read once per lock call. STALE applies only to a lock with no readable owner pid.
// Their 0.5 names are ignored with one warning (legacy.mjs).
function lockKnobs() {
  return {
    staleMs: Number(envValue('SUPERFLOW_NIGHT_LOCK_STALE_MS')) || 10 * 1000,
    waitMs: Number(envValue('SUPERFLOW_NIGHT_LOCK_WAIT_MS')) || 8 * 1000,
  };
}
// A lock whose owner is alive is only broken after this long (guards against pid reuse and hung owners).
// It must stay well above the longest critical section (acquire holds the lock across the 30 s launcher spawn).
const LOCK_HARD_STALE_MS = 5 * 60 * 1000;

/** Thrown when the marker lock cannot be taken in time. Callers must fail closed. */
export class MarkerLockError extends Error {}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * A lock is stale when its owner pid (written into the file) is dead, or when it has no readable pid
 * (crash between create and write) and is older than staleMs, or when it is older than
 * LOCK_HARD_STALE_MS. A live owner is never preempted earlier, so a slow critical section cannot lose its lock.
 */
// A lock must be at least this old before a dead owner pid makes it stale. A lock that was released and
// retaken between our read and our judgement is young, so a fresh lock is never mistaken for a dead one.
const DEAD_OWNER_MIN_AGE_MS = 250;

function lockIsStale(age, text, staleMs) {
  if (age > LOCK_HARD_STALE_MS) return true;
  const pid = Number.parseInt(text, 10);
  if (Number.isInteger(pid) && pid > 0) return age > DEAD_OWNER_MIN_AGE_MS && !pidAlive(pid);
  return age > staleMs;
}

/** Reads the lock text and its age from one open descriptor, so both describe the same file. */
function readLock(lock) {
  const fd = fs.openSync(lock, 'r');
  try {
    const age = Date.now() - fs.fstatSync(fd).mtimeMs;
    return { text: fs.readFileSync(fd, 'utf8'), age };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Removes a stale lock without clobbering a fresh one: the lock may have been released and retaken
 * between our check and the removal, so move it aside first and put it back if it is not the one we judged.
 */
function breakStale(lock, staleMs) {
  const { text, age } = readLock(lock);
  if (!lockIsStale(age, text, staleMs)) return;
  const aside = `${lock}.stale.${process.pid}`;
  fs.renameSync(lock, aside);
  try {
    if (fs.readFileSync(aside, 'utf8') !== text) fs.linkSync(aside, lock); // fails if someone retook it
  } catch {
    // best effort
  } finally {
    fs.rmSync(aside, { force: true });
  }
}

/**
 * Runs fn while holding an exclusive lock file next to the marker (create-exclusive, owner pid inside,
 * 8 s bounded wait). Not reentrant. Throws MarkerLockError when the lock cannot be taken in time.
 */
export function withMarkerLock(file, fn) {
  const lock = `${file}.lock`;
  const { staleMs, waitMs } = lockKnobs();
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = fs.openSync(lock, 'wx');
      try {
        fs.writeSync(fd, `${process.pid}\n`);
      } finally {
        fs.closeSync(fd);
      }
      break;
    } catch (err) {
      if (err.code !== 'EEXIST' && err.code !== 'EPERM' && err.code !== 'EACCES') throw err;
      try {
        breakStale(lock, staleMs);
      } catch {
        // gone already, retry
      }
      if (Date.now() > deadline) throw new MarkerLockError(`the night marker is locked (${lock}); try again`);
      sleep(20);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

/** Adds a session id to a valid marker. Returns true when it is registered afterwards. */
export function registerSession(file, sessionId, { now = Date.now() } = {}) {
  if (typeof sessionId !== 'string' || !sessionId) return false;
  if (!readMarker(file, { now })) return false;
  return withMarkerLock(file, () => {
    const m = readMarker(file, { now });
    if (!m) return false;
    if (!m.sessions.includes(sessionId)) writeMarker(file, { ...m, sessions: [...m.sessions, sessionId] });
    return true;
  });
}

/** Fallback (subagents): the directory is in a linked worktree whose .agent-scope names the run id (a `run: <id>` line). */
function worktreeNamesRun(cwd, runId) {
  const root = findRepoRoot(path.resolve(cwd));
  if (!root) return false;
  try {
    if (!fs.statSync(path.join(root, '.git')).isFile()) return false;
    const text = fs.readFileSync(path.join(root, '.agent-scope'), 'utf8');
    const esc = runId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^[ \\t]*run:[ \\t]*${esc}[ \\t]*\\r?$`, 'm').test(text);
  } catch {
    return false;
  }
}

/**
 * True only for a hook input whose session_id is registered in a valid marker, or (fallback)
 * whose working directory is a worktree naming the run id. Never throws.
 */
export function isNightSession(input, { now = Date.now(), markerFile } = {}) {
  try {
    const cwd = input?.cwd || process.cwd();
    const m = readMarker(markerFile ?? markerPath(cwd), { now });
    if (!m) return false;
    if (typeof input?.session_id === 'string' && input.session_id && m.sessions.includes(input.session_id)) return true;
    return worktreeNamesRun(cwd, m.runId);
  } catch {
    return false;
  }
}

/** Canonical form for comparing paths: no trailing dots, spaces or streams (win32), real parent, case folded. */
function canonicalPath(p) {
  let x = normalizePath(path.resolve(p));
  const win = process.platform === 'win32';
  if (win) {
    // Windows ignores trailing dots and spaces in each component and treats `name:stream` as the file.
    // Long-path (`//?/`) and device (`//./`) prefixes name the same file as the plain form.
    if (/^\/\/[?.]\/UNC\//i.test(x)) x = `//${x.slice(8)}`;
    else if (/^\/\/[?.]\/[a-zA-Z]:(\/|$)/.test(x)) x = x.slice(4);
    const drive = /^[a-zA-Z]:/.test(x) ? x.slice(0, 2) : '';
    x = drive + x.slice(drive.length).replace(/:[^/]*(?=\/|$)/g, '').replace(/[. ]+(?=\/|$)/g, '');
  }
  try {
    // Existing file: expands 8.3 short names and file symlinks.
    x = normalizePath(fs.realpathSync.native(x));
  } catch {
    const dir = path.posix.dirname(x);
    const base = path.posix.basename(x);
    try {
      x = path.posix.join(normalizePath(fs.realpathSync.native(dir)), base);
    } catch {
      // Parent does not exist: compare the lexical path.
    }
  }
  return win || process.platform === 'darwin' ? x.toLowerCase() : x;
}

/**
 * True when a and b are one existing file under two names: a hard link has its own path but the
 * device and file index (NTFS too) of the file it links to.
 */
export function sameFile(a, b) {
  try {
    const sa = fs.statSync(a, { bigint: true });
    const sb = fs.statSync(b, { bigint: true });
    return sa.isFile() && sa.ino !== 0n && sa.dev === sb.dev && sa.ino === sb.ino;
  } catch {
    return false;
  }
}

/** Same path, ignoring slash style, trailing dots/spaces and streams (win32), symlinked parents, and case (win32, darwin). */
export function samePath(a, b) {
  const ca = canonicalPath(a);
  const cb = canonicalPath(b);
  if (ca === cb) return true;
  if (process.platform === 'win32') {
    // Fail closed: a UNC or device path (admin share such as \\host\C$, \\.\) cannot be resolved
    // reliably to a local path, so one whose basename matches the other side counts as the same file.
    const unc = (s) => s.startsWith('//');
    if (unc(ca) !== unc(cb) && path.posix.basename(ca) === path.posix.basename(cb)) return true;
  }
  return false;
}

/** True when inner is outer or lies under it; both are compared as samePath compares them. */
export function pathWithin(inner, outer) {
  const ci = canonicalPath(inner);
  const co = canonicalPath(outer);
  return ci === co || ci.startsWith(co.endsWith('/') ? co : `${co}/`);
}

/** A shell glob (`*`, `?` and `[...]` inside one path component) as a regex over normalized paths. */
function globRegex(glob) {
  const g = normalizePath(glob);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    // ** (globstar) may cross directories; read it so, which is the safe side.
    if (c === '*' && g[i + 1] === '*') {
      re += '.*';
      while (g[i + 1] === '*') i++;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '[' && g.indexOf(']', i + 2) !== -1) {
      const end = g.indexOf(']', i + 2);
      let cls = g.slice(i + 1, end);
      if (cls[0] === '!' || cls[0] === '^') cls = `^${cls.slice(1)}`;
      re += `[${cls.replace(/[\\\]]/g, '\\$&')}]`;
      i = end;
    } else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, process.platform === 'win32' || process.platform === 'darwin' ? 'i' : '');
}

/**
 * The glob with its leading directories (those before the first part with a glob character) resolved
 * as the file system resolves them, so a symlink or a junction to the queue folder is seen through.
 */
function canonicalGlob(glob) {
  const parts = normalizePath(glob).split('/');
  const i = parts.findIndex((p) => /[*?[]/.test(p));
  if (i <= 0) return normalizePath(glob);
  try {
    return `${normalizePath(fs.realpathSync.native(parts.slice(0, i).join('/') || '/')).replace(/\/$/, '')}/${parts.slice(i).join('/')}`;
  } catch {
    return normalizePath(glob);
  }
}

/**
 * True when the absolute shell glob names file, or with tree one of the directories file lies in
 * (`rm -r q*` removes queue/night.md). Matched lexically and against the canonical path, with the
 * glob's leading directories read as written and resolved.
 */
export function globNamesPath(glob, file, { tree = false } = {}) {
  const res = [...new Set([normalizePath(glob), canonicalGlob(glob)])].map(globRegex);
  for (const form of new Set([normalizePath(path.resolve(file)), canonicalPath(file)])) {
    for (let f = form; ; ) {
      if (res.some((re) => re.test(f))) return true;
      const up = path.posix.dirname(f);
      if (!tree || up === f) break;
      f = up;
    }
  }
  return false;
}

/** The night state next to the queue (queue.mjs STATE_FILE) and the lock queue.mjs takes for it. */
export const NIGHT_STATE_FILES = ['night-state.json', 'night-state.lock'];

/**
 * Files a night run never writes by hand (criterion 22): the queue (`paths.queue`, in this checkout
 * and in the main checkout), the night state and its lock next to each, the marker, and the git
 * config files (the repository's, the user's and the XDG one).
 */
export function nightFiles(cwd, config = {}) {
  const queueRel = config.paths?.queue ?? 'queue/night.md';
  const roots = new Set();
  const here = config.repoRoot ?? findRepoRoot(path.resolve(cwd || process.cwd()));
  if (here) roots.add(path.resolve(here));
  const main = mainCheckout(cwd);
  if (main) roots.add(path.resolve(main));
  const queues = [...roots].map((r) => path.resolve(r, queueRel));
  const states = queues.flatMap((q) => NIGHT_STATE_FILES.map((n) => path.join(path.dirname(q), n)));
  // The git config files: a hand edit could add a push refspec, a mirror or an alias.
  const common = commonGitDir(cwd);
  const home = os.homedir();
  const gitConfigs = [
    ...(common ? [path.join(common, 'config'), path.join(common, 'config.worktree')] : []),
    path.join(home, '.gitconfig'),
    path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'git', 'config'),
  ];
  // The marker's lock (withLock): removing it while held lets two writers overwrite each other.
  return { queues, states, marker: markerPath(cwd), markerLock: `${markerPath(cwd)}.lock`, gitConfigs };
}
