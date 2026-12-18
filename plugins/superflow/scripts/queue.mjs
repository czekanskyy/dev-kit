#!/usr/bin/env node
// Night queue: parses and validates the planned queue, picks the next runnable task,
// records task state, decides on usage and summarizes a run. Zero dependencies.
//
// Usage:
//   node queue.mjs validate
//   node queue.mjs next
//   node queue.mjs eligible <id> [--risk yes|no]  (JSON; exit 1 when the task may not merge into the night branch, 2 for an unknown task)
//   node queue.mjs set <id> <status> [--pr <url>] [--reason <text>] [--category <name>]
//                                    [--branch <name>] [--risk yes|no] [--notified] [--session <id>]
//                                    (deferring a task also defers its pending dependents, transitively)
//   node queue.mjs usage --window <pct> --weekly <pct> [--session <id>]
//   node queue.mjs heartbeat --session <id>      (atomic claim: exit 1 when another live session holds the run)
//   node queue.mjs busy                          (JSON {busy, reason}; exit 1 while a run is live or unreported)
//   node queue.mjs warn [--session <id>]         (JSON {already}; sets the run-level warned flag)
//   node queue.mjs run <running|paused|stopped|finished> [--session <id>]
//   node queue.mjs plan                          (call after rewriting the queue: archives a finished, stopped or stale
//                                                 run state and starts fresh with a new planId; exit 1 while a run is live)
//   node queue.mjs summary
// A mutation with --session (set, usage, warn, run) exits 1 while another session holds a live heartbeat.
// Exit codes: 0 ok, 1 validation or state failure, 2 bad usage or unreadable input,
//             3 usage reading unreadable (prints "unreadable"; start no new task).
// The queue file (paths.queue) is only ever read here. Run state lives in night-state.json
// next to it and carries no consent field.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, nightTarget, removedMessage } from './lib/config.mjs';
import { isMain } from './lib/hook.mjs';
import { commonGitDir } from './lib/night.mjs';

export const TIERS = ['T0', 'T1', 'T2', 'T3'];
export const STATUSES = ['pending', 'running', 'merged', 'open', 'waiting', 'deferred', 'interrupted'];
export const STATE_FILE = 'night-state.json';
export const HEARTBEAT_FRESH_MS = 15 * 60 * 1000;

const DEFAULT_LIMITS = { lowerEffortAt: 75, warnAt: 90, stopAt: 95, nightWindowPauseAt: 90 };
// `merge` is parsed only to refuse it (REMOVED_QUEUE_FIELDS).
const KEYS = ['tier', 'spec', 'brief', 'specTier', 'decisions', 'dependsOn', 'merge', 'base', 'hotfix'];

/** Queue lines Superflow removed (D5): validate refuses them with their MIGRATION.md section. */
export const REMOVED_QUEUE_FIELDS = Object.freeze([
  Object.freeze({
    field: 'merge',
    key: '"merge:" line',
    section: 'Removed keys and queue fields',
    anchor: 'removed-keys-and-queue-fields',
    why: 'every task merges into the night branch once its gate is green and its review approves, and you review one final pull request, so there is no per-task merge consent. Delete the line.',
  }),
]);
const KEY_LINE = new RegExp(`^\\s*(?:[-*]\\s+)?\`?(${KEYS.join('|')})\`?\\s*:\\s*(.*)$`);
const HEADING = /^##\s+([^:\s][^:]*?)\s*:\s*(.*?)\s*$/;

// Allowed moves. A repeat of the same status is always allowed (it only updates fields).
const TRANSITIONS = {
  pending: ['running', 'deferred'],
  running: ['merged', 'open', 'waiting', 'deferred', 'interrupted'],
  interrupted: ['running', 'deferred'],
  merged: [],
  open: [],
  waiting: [],
  deferred: [],
};

function clean(v) {
  return String(v ?? '')
    .trim()
    .replace(/^`+|`+$/g, '')
    .trim();
}

function isNone(v) {
  return v === '' || /^none$/i.test(v);
}

// ---------------------------------------------------------------------------
// Queue file

/** Parses the queue markdown into { header, tasks }. Unknown lines are ignored. */
export function parseQueue(text) {
  const tasks = [];
  const headerLines = [];
  let cur = null;
  for (const raw of String(text ?? '').replace(/^﻿/, '').split(/\r?\n/)) {
    const h = HEADING.exec(raw);
    if (h) {
      cur = { id: clean(h[1]), title: h[2], fields: {} };
      tasks.push(cur);
      continue;
    }
    if (!cur) {
      if (raw.trim()) headerLines.push(raw.trim());
      continue;
    }
    const k = KEY_LINE.exec(raw);
    if (k && !(k[1] in cur.fields)) cur.fields[k[1]] = clean(k[2]);
  }
  return {
    header: headerLines.join('\n'),
    tasks: tasks.map((t) => {
      const f = t.fields;
      const dep = f.dependsOn ?? 'none';
      return {
        id: t.id,
        title: t.title,
        tier: f.tier ?? '',
        spec: f.spec ?? null,
        brief: f.brief ?? null,
        specTier: f.specTier ?? 'none',
        specTierDeclared: f.specTier !== undefined && !isNone(f.specTier) ? f.specTier : null,
        decisions: f.decisions ?? 'none',
        dependsOn: isNone(dep)
          ? []
          : dep
              .split(/[,\s]+/)
              .map(clean)
              .filter(Boolean),
        merge: f.merge ?? null,
        base: f.base ?? null,
        hotfix: f.hotfix ?? null,
      };
    }),
  };
}

function specPath(value) {
  let v = String(value);
  const link = /\]\(([^)]*)\)/.exec(v);
  if (link) v = link[1];
  return clean(v).split('#')[0];
}

/** Reads the spec header line "Tier: T<n> ... Status: <words>". Returns { tier, status } (null when absent). */
export function parseSpecHeader(body) {
  for (const line of String(body ?? '').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*(?:[-*>]\s+)?(?:\*\*)?Tier:\s*(T[0-3])\b/i.exec(line);
    if (!m) continue;
    const st = /Status:\s*(?:\*\*)?\s*([A-Za-z]+(?: [A-Za-z]+)?)/i.exec(line);
    return { tier: m[1].toUpperCase(), status: st ? st[1].toLowerCase() : null };
  }
  return { tier: null, status: null };
}

function statusAccepted(status) {
  return status !== null && (/^accepted\b/.test(status) || /^in progress\b/.test(status));
}

function specsDir(config, repoRoot) {
  return path.resolve(repoRoot, config.paths?.specs ?? 'specs/');
}

function insideDir(dir, abs) {
  const rel = path.relative(dir, abs);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** repoRoot may be one root or a list tried in order (main checkout first, then the current one). */
function readSpec(task, config, repoRoot) {
  const rel = specPath(task.spec);
  const roots = [].concat(repoRoot);
  let outside = false;
  for (const root of roots) {
    const abs = path.resolve(root, rel);
    if (!rel || !insideDir(specsDir(config, root), abs)) {
      outside = true;
      continue;
    }
    try {
      if (fs.statSync(abs).isFile()) return { rel, outside: false, body: fs.readFileSync(abs, 'utf8') };
    } catch {
      // missing or unreadable here, try the next root
    }
  }
  return { rel, outside, body: null };
}

/** True when the brief text names a path under the specs folder (relative or absolute, either slash). */
function briefNamesSpec(brief, config) {
  const dir = String(config.paths?.specs ?? 'specs/')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  if (!dir) return false;
  const esc = dir.split('/').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]');
  return new RegExp(`(?:^|[^\\w.-])${esc}[\\\\/]+[^\\s\\\\/]`, 'i').test(String(brief));
}

function stricterTier(a, b) {
  return TIERS.indexOf(a) >= TIERS.indexOf(b) ? a : b;
}

/**
 * The tier a night run treats a task as: the stricter of its own tier and its spec's tier. Null (never
 * allowed) when the task's own tier is missing or not a tier, whatever the spec says.
 */
export function nightTier(task) {
  if (!TIERS.includes(task?.tier)) return null;
  const known = [task.tier, task.specTier].filter((t) => TIERS.includes(t));
  return known.length ? known.reduce(stricterTier) : null;
}

/**
 * The tiers a night run allows: all four when night.tiers is not set, else the known tiers it lists.
 * Fails closed: an empty list, or a value that is not a list, allows nothing.
 */
export function allowedTiers(config) {
  const v = config?.night?.tiers;
  if (v === undefined) return TIERS;
  return Array.isArray(v) ? TIERS.filter((t) => v.includes(t)) : [];
}

function tierList(config) {
  const v = config?.night?.tiers;
  if (v !== undefined && !Array.isArray(v)) return 'none: night.tiers is not a list';
  return allowedTiers(config).join(', ') || 'none';
}

function tierOutside(tier, config) {
  return allowedTiers(config).includes(tier) ? null : `tier ${tier ?? 'unknown'} is outside night.tiers (${tierList(config)})`;
}

/**
 * Returns the tasks with specTier resolved from the linked spec. Fails closed: an unreadable spec or
 * one without a Tier header counts as T3, and the stricter of declared and header tier wins.
 */
export function withSpecTiers(tasks, config = {}, repoRoot = process.cwd()) {
  return tasks.map((t) => {
    if (!t.spec) return t;
    const { body } = readSpec(t, config, repoRoot);
    const header = body === null ? null : parseSpecHeader(body).tier;
    const tier = header ?? 'T3';
    return { ...t, specTier: t.specTierDeclared ? stricterTier(t.specTierDeclared, tier) : tier };
  });
}

/**
 * Checks the queue against the rules of the night-mode spec. Returns [{ id, rule, message }].
 * opts: { text, config, repoRoot }
 */
export function validateQueue({ text, config = {}, repoRoot = process.cwd() }) {
  const { tasks } = parseQueue(text);
  const failures = [];
  const fail = (id, rule, message) => failures.push({ id, rule, message });
  if (tasks.length === 0) fail('queue', 'empty-queue', 'no "## <id>: <title>" task headings found');
  const target = nightTarget(config);
  const seen = new Map();
  tasks.forEach((t, index) => {
    if (seen.has(t.id)) fail(t.id, 'duplicate-id', `id used by tasks ${seen.get(t.id) + 1} and ${index + 1}`);
    else seen.set(t.id, index);
  });
  tasks.forEach((t, index) => {
    if (!TIERS.includes(t.tier)) fail(t.id, 'unknown-tier', `tier "${t.tier}" is not one of ${TIERS.join(', ')}`);
    const needsSpec = t.tier === 'T2' || t.tier === 'T3';
    if (needsSpec && !t.spec) fail(t.id, 'spec-required', `${t.tier} needs a spec link`);
    let specTier = null;
    if (t.spec) {
      const { rel, outside, body } = readSpec(t, config, repoRoot);
      if (outside) fail(t.id, 'spec-outside-specs', `spec path "${rel || t.spec}" is not inside ${config.paths?.specs ?? 'specs/'}`);
      else if (body === null) fail(t.id, 'spec-missing', `spec file not found: ${rel || t.spec}`);
      else {
        const head = parseSpecHeader(body);
        specTier = head.tier ?? 'T3';
        if (!statusAccepted(head.status)) fail(t.id, 'spec-not-accepted', `${rel} header is not marked "Status: accepted" or "in progress"`);
        if (t.specTierDeclared && t.specTierDeclared !== head.tier) {
          fail(t.id, 'spec-tier-mismatch', `specTier "${t.specTierDeclared}" differs from the spec header tier "${head.tier ?? 'missing'}"`);
        }
        if (body.split(/\r?\n/).some((l) => l.trimStart().startsWith('|') && /needs decision/i.test(l))) {
          fail(t.id, 'spec-needs-decision', `${rel} still holds a "Needs decision" row`);
        }
      }
    }
    if (!t.spec && t.brief && briefNamesSpec(t.brief, config)) {
      fail(t.id, 'brief-names-spec', `brief names a path under ${config.paths?.specs ?? 'specs/'}; a task from a spec must carry "spec" and "specTier"`);
    }
    if (TIERS.includes(t.tier)) {
      const tier = nightTier({ tier: t.tier, specTier: specTier ?? t.specTierDeclared });
      if (!allowedTiers(config).includes(tier)) {
        const from = tier === t.tier ? '' : ` from a ${tier} spec`;
        fail(t.id, 'tier-not-allowed', `tier ${t.tier}${from} is outside night.tiers (${tierList(config)})`);
      }
    }
    for (const r of REMOVED_QUEUE_FIELDS) {
      if (t[r.field] !== null && t[r.field] !== undefined) fail(t.id, `${r.field}-removed`, removedMessage(r));
    }
    for (const d of t.dependsOn) {
      const at = seen.get(d);
      if (at === undefined) fail(t.id, 'dependency-unknown', `depends on unknown task "${d}"`);
      else if (at >= index) fail(t.id, 'dependency-later', `depends on "${d}", which does not come earlier in the queue`);
    }
    if (t.hotfix !== null && !/^(no|false|none|)$/i.test(t.hotfix)) fail(t.id, 'hotfix', 'hotfix tasks are not allowed in a night queue');
    if (t.base !== null && t.base !== target) {
      fail(
        t.id,
        'base-not-target',
        target ? `base "${t.base}" is not the night target "${target}"` : `base "${t.base}" given but neither night.target nor branches.integration is set`,
      );
    }
  });
  return failures;
}

// ---------------------------------------------------------------------------
// State

export function emptyState(tasks, queueHash = null) {
  return syncState({ version: 1, queueHash, run: { status: 'running', heartbeat: null, usage: [], unreadableReason: null }, tasks: {} }, tasks);
}

/**
 * Hashes the plan identity: the text before the first task heading (e.g. the "Planned:" line) and the
 * parsed tasks (ids, titles, key lines in order). Whitespace and line-ending changes do not alter it.
 */
export function hashQueue(text) {
  const { header, tasks } = parseQueue(text);
  return crypto.createHash('sha256').update(JSON.stringify({ header, tasks })).digest('hex');
}

function heartbeatAge(state, now = Date.now()) {
  const hb = state?.run?.heartbeat;
  const at = Date.parse(typeof hb === 'string' ? hb : (hb?.at ?? ''));
  return Number.isFinite(at) ? now - at : Infinity;
}

/** Why a stored state must not be replaced (a heartbeat under 15 minutes old on an unended run), or null. */
export function resetBlocker(stored, now = Date.now()) {
  const terminal = stored?.run?.status === 'stopped' || stored?.run?.status === 'finished';
  if (!terminal && heartbeatAge(stored, now) < HEARTBEAT_FRESH_MS) return 'a heartbeat under 15 minutes old exists';
  return unfinishedNight(stored);
}

/**
 * D22: a night branch whose finish is not done has no final pull request yet; the next night call on
 * it completes it. Its state is never archived or reset before that. Returns the reason, or null.
 */
export function unfinishedNight(stored) {
  if (!stored?.nightBranch || stored.finish?.done) return null;
  return `the night on ${stored.nightBranch} is not finished: it has no final pull request yet. Complete it with night-branch.mjs finish and then /superflow:report (or the next armed night run on this queue), on the queue file that night ran on; to drop that night instead, move ${STATE_FILE} aside by hand`;
}

/**
 * Returns { state, ids }: every running task is moved to interrupted (branch kept) when the run
 * heartbeat is stale (15 minutes or more) or missing. The heartbeat itself is left alone.
 */
export function abandonStale(state, now = Date.now()) {
  const next = structuredClone(state);
  const ids = [];
  if (heartbeatAge(next, now) >= HEARTBEAT_FRESH_MS) {
    for (const [id, e] of Object.entries(next.tasks ?? {})) {
      if (e?.status !== 'running') continue;
      e.status = 'interrupted';
      e.updatedAt = new Date(now).toISOString();
      ids.push(id);
    }
  }
  return { state: next, ids };
}

/** Why a run must not accept a new writer or starter (unreported live run), or null. Read-only. */
export function busyReason(stored, now = Date.now()) {
  if (!stored || typeof stored !== 'object') return null;
  const status = stored.run?.status ?? 'running';
  if (status === 'stopped' || status === 'finished') return unfinishedNight(stored);
  if (heartbeatAge(stored, now) < HEARTBEAT_FRESH_MS) return `run ${status} with a heartbeat under 15 minutes old`;
  if (status === 'paused') {
    // A paused run past its end never resumes by itself: name the way out with the wait.
    const unfinished = unfinishedNight(stored);
    return `run paused and not yet resumed or reported${unfinished ? `; if its end time has passed, ${unfinished}` : ''}`;
  }
  const open = Object.entries(stored.tasks ?? {}).find(([, e]) => e?.status === 'running' || e?.status === 'interrupted');
  if (open) return `run ${status} with task ${open[0]} ${open[1].status} and not reported`;
  return unfinishedNight(stored);
}

/**
 * Run status moves: running to paused, stopped or finished; paused to running, stopped or finished;
 * stopped and finished are terminal. Repeating the current status is allowed.
 */
export const RUN_STATUSES = ['running', 'paused', 'stopped', 'finished'];
const RUN_TRANSITIONS = {
  running: ['paused', 'stopped', 'finished'],
  paused: ['running', 'stopped', 'finished'],
  stopped: [],
  finished: [],
};

export function applyRun(state, tasks, status, opts = {}) {
  if (!RUN_STATUSES.includes(status)) throw new Error(`unknown run status "${status}" (use ${RUN_STATUSES.join(', ')})`);
  const next = syncState(structuredClone(state), tasks);
  const from = next.run.status ?? 'running';
  if (from !== status && !RUN_TRANSITIONS[from]?.includes(status)) {
    throw new Error(`run: moving from ${from} to ${status} is not allowed (${from} allows ${RUN_TRANSITIONS[from]?.join(', ') || 'nothing'})`);
  }
  const now = opts.now ?? new Date().toISOString();
  // Pausing, stopping or finishing leaves no task running: it resumes later as interrupted.
  if (status !== 'running') {
    for (const e of Object.values(next.tasks)) {
      if (e.status === 'running') {
        e.status = 'interrupted';
        e.updatedAt = now;
      }
    }
  }
  next.run.status = status;
  next.run.heartbeat = { at: now, session: opts.session ?? previousSession(next) };
  return next;
}

function previousSession(state) {
  const hb = state?.run?.heartbeat;
  return hb && typeof hb === 'object' ? (hb.session ?? null) : null;
}

/** Keeps a stored state only when it belongs to this queue (same hash); otherwise starts fresh. */
export function stateForQueue(stored, tasks, queueHash) {
  if (!stored || typeof stored !== 'object' || (queueHash && stored.queueHash !== queueHash)) return emptyState(tasks, queueHash);
  return syncState(stored, tasks);
}

/** True while a heartbeat under 15 minutes old was written by another (or an unknown) session. */
export function heartbeatBlocks(state, sessionId, now = Date.now()) {
  if (!sessionId) return false;
  // A finished or stopped run is over: nobody holds it, so it never blocks a new claim.
  if (state?.run?.status === 'stopped' || state?.run?.status === 'finished') return false;
  const hb = state?.run?.heartbeat;
  if (!hb) return false;
  const at = Date.parse(typeof hb === 'string' ? hb : hb.at);
  if (!Number.isFinite(at)) return false;
  const nowMs = typeof now === 'number' ? now : Date.parse(now instanceof Date ? now.toISOString() : now);
  if (nowMs - at >= HEARTBEAT_FRESH_MS) return false;
  const writer = typeof hb === 'string' ? null : (hb.session ?? null);
  return writer !== sessionId;
}

/** Adds a pending entry for every queue task that has none. Mutates and returns the state. */
function syncState(state, tasks) {
  state.tasks ??= {};
  state.run ??= { status: 'running', heartbeat: null, usage: [], unreadableReason: null };
  for (const t of tasks) {
    state.tasks[t.id] ??= {
      status: 'pending',
      branch: null,
      pr: null,
      notified: false,
      category: null,
      reason: null,
      risk: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    };
  }
  return state;
}

/**
 * Returns a new state with task `id` moved to `status`. Never touches the queue or any consent.
 * opts: { pr, reason, category, branch, risk (boolean), notified, session, now }
 */
export function applySet(state, tasks, id, status, opts = {}) {
  if (!STATUSES.includes(status)) throw new Error(`unknown status "${status}" (use ${STATUSES.join(', ')})`);
  if (!tasks.some((t) => t.id === id)) throw new Error(`unknown task "${id}"`);
  const next = syncState(structuredClone(state), tasks);
  const entry = next.tasks[id];
  const from = entry.status;
  if (status === 'running') {
    const live = Object.entries(next.tasks).find(([, e]) => e.status === 'running');
    if (live && heartbeatBlocks(next, opts.session, opts.nowMs ?? Date.now())) {
      throw new Error(`task ${live[0]} is running under another session with a heartbeat under 15 minutes old; not starting ${id}`);
    }
  }
  if (from !== status && !TRANSITIONS[from].includes(status)) {
    throw new Error(`task ${id}: moving from ${from} to ${status} is not allowed (${from} allows ${TRANSITIONS[from].join(', ') || 'nothing'})`);
  }
  if (status === 'deferred' && !(opts.reason ?? entry.reason)) throw new Error(`task ${id}: deferred needs a reason (--reason)`);
  if (opts.notified && entry.notified) throw new Error(`task ${id}: already notified, send no second notification`);
  const now = opts.now ?? new Date().toISOString();
  entry.status = status;
  if (opts.pr !== undefined) entry.pr = opts.pr;
  if (opts.reason !== undefined) entry.reason = opts.reason;
  if (opts.category !== undefined) entry.category = opts.category;
  if (opts.branch !== undefined) entry.branch = opts.branch;
  if (opts.risk !== undefined) entry.risk = opts.risk;
  if (opts.notified) entry.notified = true;
  if (status === 'running' && !entry.startedAt) entry.startedAt = now;
  if (['merged', 'open', 'waiting', 'deferred'].includes(status)) entry.finishedAt = now;
  entry.updatedAt = now;
  if (status === 'deferred') cascadeDeferral(next, tasks, id, now);
  next.run.heartbeat = { at: now, session: opts.session ?? previousSession(next) };
  return next;
}

/**
 * Defers every pending task that depends on `id`, then their pending dependents, with the reason
 * "depends on <id>" (category dependency). Mutates the state; returns the ids it deferred, in order.
 */
function cascadeDeferral(state, tasks, id, now) {
  const done = [];
  const todo = [id];
  while (todo.length) {
    const from = todo.shift();
    for (const t of tasks) {
      const e = state.tasks[t.id];
      if (e?.status !== 'pending' || !t.dependsOn.includes(from)) continue;
      Object.assign(e, { status: 'deferred', reason: `depends on ${from}`, category: 'dependency', finishedAt: now, updatedAt: now });
      done.push(t.id);
      todo.push(t.id);
    }
  }
  return done;
}

/** Ids of the tasks a deferral of `id` cascaded to (pending before, deferred "depends on" after). */
function cascadedFrom(before, after, tasks, id) {
  return tasks
    .map((t) => t.id)
    .filter((x) => x !== id && before.tasks?.[x]?.status === 'pending' && after.tasks[x].status === 'deferred');
}

// ---------------------------------------------------------------------------
// Merge eligibility and next

/**
 * What the final pull request marks for a task: 'T3' when its night tier is T3, 'risk path' when it
 * touches a risk path, 'risk unknown' when that is not known (never read as no risk).
 */
export function marksFor(task, risk) {
  const marks = [];
  if (nightTier(task) === 'T3') marks.push('T3');
  if (risk === true) marks.push('risk path');
  else if (risk !== false) marks.push('risk unknown');
  return marks;
}

/**
 * Whether the queue lets a task merge into the night branch (replaces the 0.5 route): it is running,
 * its night tier is in night.tiers, and every dependency is merged. T3 and risk-path tasks merge on the
 * same terms and are only marked. The pull request conditions (base, gate, review, head) are checked by
 * night-branch.mjs. risk: true, false, or undefined to use the one stored in the state.
 * Returns { eligible, reason, nightTier, marks }.
 */
export function mergeEligibility(task, { state, config = {}, risk } = {}) {
  const status = (id) => state?.tasks?.[id]?.status ?? 'pending';
  const stored = state?.tasks?.[task.id]?.risk;
  // Either side saying risk wins: the --risk flag of eligible never clears a stored risk path.
  const r = risk === true || stored === true ? true : (risk ?? (typeof stored === 'boolean' ? stored : undefined));
  const tier = nightTier(task);
  const out = (reason) => ({ eligible: reason === null, reason, nightTier: tier, marks: marksFor(task, r) });
  if (status(task.id) !== 'running') return out(`task ${task.id} is ${status(task.id)}, not running`);
  const outside = tierOutside(tier, config);
  if (outside) return out(outside);
  const unmet = task.dependsOn.find((d) => status(d) !== 'merged');
  if (unmet !== undefined) return out(`depends on ${unmet}, which is ${status(unmet)}`);
  return out(null);
}

/**
 * Next runnable task in queue order. Pending and interrupted tasks are runnable. A runnable task whose
 * night tier is outside night.tiers is deferred (category tier); a pending task is deferred
 * ("depends on <id>", category dependency) while any dependency is not merged into the night branch.
 * Returns { task, deferred: [{ id, reason, category }], held, reason }. Nothing else starts while a
 * task is running.
 */
export function nextTask({ tasks, state, config = {}, session, now = Date.now() }) {
  const status = Object.fromEntries(tasks.map((t) => [t.id, state?.tasks?.[t.id]?.status ?? 'pending']));
  const stale = heartbeatAge(state, now) >= HEARTBEAT_FRESH_MS;
  // A running task with a stale or missing heartbeat is abandoned: it resumes as interrupted.
  if (stale) for (const t of tasks) if (status[t.id] === 'running') status[t.id] = 'interrupted';
  const running = tasks.find((t) => status[t.id] === 'running');
  if (running) {
    const writer = previousSession(state);
    const held = !session || writer !== session;
    const who = held ? ` under ${writer ? `session ${writer}` : 'another session'}` : '';
    return { task: null, deferred: [], held, reason: `running ${running.id}${who}: one task at a time` };
  }
  const deferred = [];
  for (const t of tasks) {
    const st = status[t.id];
    if (st !== 'pending' && st !== 'interrupted') continue;
    const outside = tierOutside(nightTier(t), config);
    if (outside) {
      deferred.push({ id: t.id, reason: outside, category: 'tier' });
      status[t.id] = 'deferred';
      continue;
    }
    const unmet = st === 'pending' ? t.dependsOn.find((d) => status[d] !== 'merged') : undefined;
    if (unmet !== undefined) {
      deferred.push({ id: t.id, reason: `depends on ${unmet}`, category: 'dependency' });
      status[t.id] = 'deferred';
      continue;
    }
    return { task: t, deferred, held: false, reason: null };
  }
  return { task: null, deferred, held: false, reason: 'no runnable task' };
}

// ---------------------------------------------------------------------------
// Usage

function pct(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/**
 * continue | lowerEffort | onlyLow | pause | stop | unreadable.
 * Weekly drives stopAt, warnAt and lowerEffortAt; the 5 hour window drives nightWindowPauseAt.
 */
export function decideUsage(reading, limits = DEFAULT_LIMITS) {
  const l = { ...DEFAULT_LIMITS, ...limits };
  const weekly = pct(reading?.weekly);
  const window = pct(reading?.window);
  if (weekly === null || window === null) return 'unreadable';
  if (weekly >= l.stopAt) return 'stop';
  if (window >= l.nightWindowPauseAt) return 'pause';
  if (weekly >= l.warnAt) return 'onlyLow';
  if (weekly >= l.lowerEffortAt) return 'lowerEffort';
  return 'continue';
}

// ---------------------------------------------------------------------------
// Summary

export function summarize({ tasks, state }) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const rows = tasks.map((t) => {
    const e = state?.tasks?.[t.id] ?? {};
    const status = e.status ?? 'pending';
    counts[status]++;
    return {
      id: t.id,
      title: t.title,
      tier: t.tier,
      specTier: t.specTier,
      nightTier: nightTier(t),
      marks: marksFor(t, typeof e.risk === 'boolean' ? e.risk : undefined),
      spec: t.spec,
      dependsOn: t.dependsOn,
      status,
      branch: e.branch ?? null,
      pr: e.pr ?? null,
      notified: e.notified ?? false,
      risk: e.risk ?? null,
      category: e.category ?? null,
      reason: e.reason ?? null,
      startedAt: e.startedAt ?? null,
      finishedAt: e.finishedAt ?? null,
    };
  });
  return {
    run: state?.run ?? null,
    runStatus: state?.run?.status ?? 'running',
    warned: state?.run?.warned ?? false,
    counts,
    tasks: rows,
    notStarted: rows.filter((r) => r.status === 'pending').map((r) => r.id),
    // The night branch and its end (night-branch.mjs): report reads the final pull request here.
    night: { branch: state?.nightBranch ?? null, target: state?.target ?? null, finish: state?.finish ?? null, finalPr: state?.finalPr ?? null },
  };
}

// ---------------------------------------------------------------------------
// CLI

function mainCheckout(cwd, fallback) {
  const dir = commonGitDir(cwd);
  return dir && path.basename(dir) === '.git' ? path.dirname(dir) : fallback;
}

function loadContext(cwd) {
  const config = loadConfig(cwd);
  const root = config.repoRoot;
  const main = mainCheckout(cwd, root);
  const queueFile = path.resolve(main, config.paths?.queue ?? 'queue/night.md');
  const stateFile = path.join(path.dirname(queueFile), STATE_FILE);
  // Specs: the main checkout first, then the current one; neither readable fails closed.
  const specRoots = [...new Set([main, root])];
  return { config, root, queueFile, stateFile, specRoots };
}

function readQueueTasks(ctx) {
  let text;
  try {
    text = fs.readFileSync(ctx.queueFile, 'utf8');
  } catch (err) {
    throw new CliError(`cannot read the queue ${ctx.queueFile}: ${err.message}`, 2);
  }
  ctx.queueHash = hashQueue(text);
  return withSpecTiers(parseQueue(text).tasks, ctx.config, ctx.specRoots);
}

function readStoredState(ctx) {
  try {
    return JSON.parse(fs.readFileSync(ctx.stateFile, 'utf8').replace(/^﻿/, ''));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new CliError(`cannot read ${ctx.stateFile}: ${err.message}`, 2);
  }
}

function readState(ctx, tasks) {
  const state = readStoredState(ctx);
  if (state === null) return emptyState(tasks, ctx.queueHash ?? null);
  const hash = ctx.queueHash ?? null;
  if (state && typeof state === 'object' && hash && state.queueHash !== hash) {
    const why = resetBlocker(state);
    if (why) {
      throw new CliError(
        `the queue changed but the stored run state is live (${why}); refusing to reset ${ctx.stateFile}${why === unfinishedNight(state) ? '' : '. Wait for the run to end or let the heartbeat go stale'}`,
        1,
      );
    }
    const stem = path.join(path.dirname(ctx.stateFile), `night-state.${String(state.queueHash ?? 'nohash').slice(0, 8)}`);
    let archive = `${stem}.json`;
    for (let n = 1; fs.existsSync(archive); n++) archive = `${stem}-${n}.json`;
    fs.copyFileSync(ctx.stateFile, archive);
    const fresh = emptyState(tasks, hash);
    writeState(ctx, fresh);
    return fresh;
  }
  return stateForQueue(state, tasks, hash);
}

/** Minimal task list rebuilt from a stored state (ids only), for reporting on a state that is not this queue's. */
function storedTasks(state) {
  return Object.keys(state?.tasks ?? {}).map((id) => ({ id, title: null, tier: null, spec: null, specTier: 'none', dependsOn: [] }));
}

/**
 * Read-only state access: never writes, archives or resets. Returns { state, tasks, stale }.
 * When the stored state belongs to another queue it is returned as stored with stale: true.
 */
function readStateOnly(ctx, tasks) {
  const stored = readStoredState(ctx);
  const hash = ctx.queueHash ?? null;
  if (stored === null) return { state: emptyState(tasks, hash), tasks, stale: false };
  if (stored && typeof stored === 'object' && hash && stored.queueHash !== hash) {
    const st = storedTasks(stored);
    return { state: syncState(structuredClone(stored), st), tasks: st, stale: true };
  }
  return { state: stateForQueue(stored, tasks, hash), tasks, stale: false };
}

const LOCK_STALE_MS = 10 * 1000;
const LOCK_WAIT_MS = 8 * 1000;

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

class CliError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

/**
 * Runs fn while holding the state lock, night-state.lock next to the state file (create-exclusive,
 * a lock older than 10 s counts as stale). Every writer of the state takes it: queue.mjs and the
 * notification hook. Throws when the lock stays taken past waitMs (default 8 s).
 */
export function withStateLock(stateFile, fn, { waitMs = LOCK_WAIT_MS } = {}) {
  const lock = path.join(path.dirname(stateFile), 'night-state.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) fs.rmSync(lock, { force: true });
      } catch {
        // gone already, retry
      }
      if (Date.now() > deadline) throw new CliError(`the run state is locked (${lock}); try again`, 1);
      sleep(20);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function withLock(ctx, fn) {
  return withStateLock(ctx.stateFile, fn);
}

/** Writes the state atomically (temp file, then rename). Callers hold the state lock. */
export function writeStateFile(stateFile, state) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  const tmp = `${stateFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, stateFile);
}

function writeState(ctx, state) {
  writeStateFile(ctx.stateFile, state);
}

const FLAGS = {
  set: { value: ['--pr', '--reason', '--category', '--branch', '--risk', '--session'], bool: ['--notified'] },
  usage: { value: ['--window', '--weekly', '--session'], bool: [] },
  eligible: { value: ['--risk'], bool: [] },
  validate: { value: [], bool: [] },
  next: { value: ['--session'], bool: [] },
  heartbeat: { value: ['--session'], bool: [] },
  run: { value: ['--session'], bool: [] },
  summary: { value: [], bool: [] },
  busy: { value: [], bool: [] },
  warn: { value: ['--session'], bool: [] },
  plan: { value: [], bool: [] },
};

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h') return { help: true };
  const spec = FLAGS[cmd];
  if (!spec) throw new CliError(`unknown command: ${cmd}`);
  const out = { cmd, positional: [], flags: {} };
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k];
    if (spec.bool.includes(a)) out.flags[a.slice(2)] = true;
    else if (spec.value.includes(a)) {
      if (k + 1 >= rest.length) throw new CliError(`${a} needs a value`);
      out.flags[a.slice(2)] = rest[++k];
    } else if (a.startsWith('--')) throw new CliError(`unknown argument: ${a}`);
    else out.positional.push(a);
  }
  return out;
}

function riskFlag(v) {
  if (v === undefined) return undefined;
  if (v === 'yes' || v === 'true') return true;
  if (v === 'no' || v === 'false') return false;
  throw new CliError(`--risk must be yes or no, got "${v}"`);
}

const HELP = `Usage: node queue.mjs validate | next | eligible <id> [--risk yes|no] | summary
       node queue.mjs set <id> <status> [--pr <url>] [--reason <text>] [--category <name>] [--branch <name>] [--risk yes|no] [--notified] [--session <id>]
       node queue.mjs usage --window <pct> --weekly <pct> [--session <id>]
       node queue.mjs next [--session <id>]
       node queue.mjs heartbeat --session <id>
       node queue.mjs run <running|paused|stopped|finished> [--session <id>]
       node queue.mjs busy
       node queue.mjs warn [--session <id>]
       node queue.mjs plan`;

function run(argv, cwd) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  const ctx = loadContext(cwd);
  const { cmd, positional, flags } = args;

  if (cmd === 'validate') {
    let text;
    try {
      text = fs.readFileSync(ctx.queueFile, 'utf8');
    } catch (err) {
      console.error(`queue: cannot read ${ctx.queueFile}: ${err.message}`);
      return 1;
    }
    const failures = validateQueue({ text, config: ctx.config, repoRoot: ctx.specRoots });
    for (const f of failures) console.error(`${f.id}: ${f.rule}: ${f.message}`);
    if (failures.length) return 1;
    console.log(`queue ok: ${parseQueue(text).tasks.length} tasks`);
    return 0;
  }

  if (cmd === 'busy') {
    const reason = busyReason(readStoredState(ctx));
    console.log(JSON.stringify({ busy: reason !== null, reason }));
    return reason === null ? 0 : 1;
  }

  if (cmd === 'summary' || cmd === 'eligible') {
    const tasks = readQueueTasks(ctx);
    const read = readStateOnly(ctx, tasks);
    if (cmd === 'summary') {
      const out = summarize({ tasks: read.tasks, state: read.state });
      console.log(JSON.stringify(read.stale ? { stale: true, ...out } : out, null, 2));
      return 0;
    }
    const [id] = positional;
    const t = tasks.find((x) => x.id === id);
    if (!t) throw new CliError(`unknown task "${id}"`, 2);
    const result = read.stale
      ? { eligible: false, reason: 'the run state belongs to another queue', nightTier: nightTier(t), marks: marksFor(t, riskFlag(flags.risk)) }
      : mergeEligibility(t, { state: read.state, config: ctx.config, risk: riskFlag(flags.risk) });
    console.log(JSON.stringify({ id, ...result }, null, 2));
    return result.eligible ? 0 : 1;
  }

  return withLock(ctx, () => writeCommand(ctx, cmd, positional, flags));
}

/** Refuses a --session mutation while another live session holds the heartbeat (a stale or absent one may be taken over). */
function requireOwnership(stored, session) {
  if (!session || !heartbeatBlocks(stored, session)) return;
  const writer = previousSession(stored);
  throw new CliError(
    `${writer ? `session ${writer}` : 'an unknown session'} holds the run (heartbeat under 15 minutes old); session ${session} may not change it`,
    1,
  );
}

/**
 * A session taking over from a different (or unknown) writer abandons that writer's running tasks
 * BEFORE its own write refreshes the heartbeat; afterwards the old task would look alive.
 */
function takeover(state, session) {
  if (!session || previousSession(state) === session) return state;
  return abandonStale(state).state;
}

function writeCommand(ctx, cmd, positional, flags) {
  if (['usage', 'warn', 'run', 'set'].includes(cmd)) requireOwnership(readStoredState(ctx), flags.session);

  if (cmd === 'plan') {
    // Plan identity contract: the planning step calls `plan` right after it rewrites the queue file.
    // A stored state of a terminal or stale run is archived and dropped so the new plan starts fresh,
    // even when the tasks and usage hash identically to the previous plan. A live run refuses it.
    // Without this call the old rule holds: the state is kept while the queue hash is unchanged.
    const stored = readStoredState(ctx);
    if (stored === null) return 0;
    const why = resetBlocker(stored);
    if (why) throw new CliError(`cannot start a new plan: the stored run is live (${why})`, 1);
    const stem = path.join(path.dirname(ctx.stateFile), `night-state.${String(stored.queueHash ?? 'nohash').slice(0, 8)}`);
    let archive = `${stem}.json`;
    for (let n = 1; fs.existsSync(archive); n++) archive = `${stem}-${n}.json`;
    fs.copyFileSync(ctx.stateFile, archive);
    let tasks = [];
    try {
      tasks = readQueueTasks(ctx);
    } catch {
      // a reset does not need a readable queue
    }
    const fresh = emptyState(tasks, ctx.queueHash ?? null);
    fresh.planId = crypto.randomUUID();
    writeState(ctx, fresh);
    console.log(`plan: ${fresh.planId}`);
    return 0;
  }

  if (cmd === 'usage') {
    const reading = { window: flags.window, weekly: flags.weekly };
    const decision = decideUsage(reading, ctx.config.limits);
    let tasks = [];
    try {
      tasks = readQueueTasks(ctx);
    } catch {
      // usage can be recorded without a readable queue
    }
    const state = takeover(readState(ctx, tasks), flags.session);
    const now = new Date().toISOString();
    state.run.usage.push({ at: now, window: pct(flags.window), weekly: pct(flags.weekly), decision });
    state.run.heartbeat = { at: now, session: flags.session ?? previousSession(state) };
    state.run.unreadableReason =
      decision === 'unreadable' ? `usage unreadable at ${now}: window=${flags.window ?? 'missing'} weekly=${flags.weekly ?? 'missing'}` : null;
    writeState(ctx, state);
    console.log(decision);
    return decision === 'unreadable' ? 3 : 0;
  }

  if (cmd === 'heartbeat') {
    if (!flags.session) throw new CliError('heartbeat needs --session <id>');
    const stored = readStoredState(ctx);
    if (heartbeatBlocks(stored, flags.session)) {
      const writer = previousSession(stored);
      console.error(`queue: a heartbeat under 15 minutes old was written by ${writer ? `session ${writer}` : 'an unknown session'}; another run is live`);
      return 1;
    }
    let state = stored;
    if (state === null) {
      let tasks = [];
      try {
        tasks = readQueueTasks(ctx);
      } catch {
        // a claim does not need a readable queue
      }
      state = emptyState(tasks, ctx.queueHash ?? null);
    }
    state.run ??= { status: 'running', heartbeat: null, usage: [], unreadableReason: null };
    state = takeover(state, flags.session);
    state.run.heartbeat = { at: new Date().toISOString(), session: flags.session };
    writeState(ctx, state);
    return 0;
  }

  if (cmd === 'warn') {
    const stored = readStoredState(ctx);
    let state = stored;
    if (state === null) {
      let tasks = [];
      try {
        tasks = readQueueTasks(ctx);
      } catch {
        // a flag does not need a readable queue
      }
      state = emptyState(tasks, ctx.queueHash ?? null);
    }
    state.run ??= { status: 'running', heartbeat: null, usage: [], unreadableReason: null };
    const already = state.run.warned === true;
    if (!already) {
      state.run.warned = true;
      state.run.warnedAt = new Date().toISOString();
      if (flags.session) state.run.warnedBy = flags.session;
      writeState(ctx, state);
    }
    console.log(JSON.stringify({ already }));
    return 0;
  }

  const tasks = readQueueTasks(ctx);

  if (cmd === 'run') {
    const [to] = positional;
    if (!to || positional.length > 1) throw new CliError('run needs <running|paused|stopped|finished>');
    if (!RUN_STATUSES.includes(to)) throw new CliError(`unknown run status "${to}" (use ${RUN_STATUSES.join(', ')})`);
    // Only starting a run may replace the state of another plan; the others act on what is stored.
    let state;
    let runTasks = tasks;
    if (to === 'running') {
      state = abandonStale(readState(ctx, tasks)).state;
    } else {
      const read = readStateOnly(ctx, tasks);
      state = read.state;
      runTasks = read.tasks;
    }
    let next;
    try {
      next = applyRun(state, runTasks, to, { session: flags.session });
    } catch (err) {
      throw new CliError(err.message, 1);
    }
    writeState(ctx, next);
    const counts = summarize({ tasks: runTasks, state: next }).counts;
    console.log(`run: ${to} (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')})`);
    return 0;
  }

  const state = cmd === 'set' ? takeover(readState(ctx, tasks), flags.session) : readState(ctx, tasks);

  if (cmd === 'next') {
    // Another live session holds the run: answer read-only, never write heartbeat, deferrals or abandons.
    if (flags.session && heartbeatBlocks(state, flags.session)) {
      const result = nextTask({ tasks, state, config: ctx.config, session: flags.session });
      if (result.task || result.deferred.length) {
        const writer = previousSession(state);
        Object.assign(result, {
          task: null,
          deferred: [],
          held: true,
          reason: `${writer ? `session ${writer}` : 'an unknown session'} holds the run`,
        });
      }
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    const abandoned = abandonStale(state);
    const base = abandoned.state;
    const result = nextTask({ tasks, state: base, config: ctx.config, session: flags.session });
    let saved = base;
    // Each deferral cascades to pending dependents (applySet); those are reported too.
    for (const d of [...result.deferred]) {
      const before = saved;
      saved = applySet(saved, tasks, d.id, 'deferred', { reason: d.reason, category: d.category, session: flags.session });
      for (const x of cascadedFrom(before, saved, tasks, d.id)) {
        if (!result.deferred.some((e) => e.id === x)) result.deferred.push({ id: x, reason: saved.tasks[x].reason, category: 'dependency' });
      }
    }
    if (flags.session && !result.deferred.length && !result.held) {
      saved = structuredClone(saved);
      saved.run.heartbeat = { at: new Date().toISOString(), session: flags.session };
      writeState(ctx, saved);
    } else if (result.deferred.length || abandoned.ids.length) writeState(ctx, saved);
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  if (cmd === 'set') {
    const [id, status] = positional;
    if (!id || !status || positional.length > 2) throw new CliError('set needs <id> <status>');
    let next;
    try {
      next = applySet(state, tasks, id, status, {
        pr: flags.pr,
        reason: flags.reason,
        category: flags.category,
        branch: flags.branch,
        risk: riskFlag(flags.risk),
        notified: flags.notified === true,
        session: flags.session,
      });
    } catch (err) {
      throw new CliError(err.message, 1);
    }
    writeState(ctx, next);
    console.log(`${id}: ${status}`);
    if (status === 'deferred') for (const d of cascadedFrom(state, next, tasks, id)) console.log(`${d}: deferred (${next.tasks[d].reason})`);
    return 0;
  }

  return 2;
}

function main() {
  try {
    process.exitCode = run(process.argv.slice(2), process.cwd());
  } catch (err) {
    console.error(`queue: ${err.message}`);
    process.exitCode = err instanceof CliError ? err.code : 2;
  }
}

if (isMain(import.meta.url)) main();
