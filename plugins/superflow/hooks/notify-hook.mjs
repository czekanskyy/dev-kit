#!/usr/bin/env node
// Notification and StopFailure hook: pushes a phone notification through ntfy.

import fs from 'node:fs';
import path from 'node:path';
import { findRepoRoot, loadConfig } from '../scripts/lib/config.mjs';
import { isMain, readHookInput } from '../scripts/lib/hook.mjs';
import { commonGitDir, isNightSession } from '../scripts/lib/night.mjs';
import { notify } from '../scripts/notify.mjs';
import { STATE_FILE, applySet, hashQueue, parseQueue, stateForQueue, withSpecTiers, withStateLock, writeStateFile } from '../scripts/queue.mjs';

const URGENT_NOTIFICATIONS = new Set(['permission_prompt', 'agent_needs_input', 'elicitation_dialog']);
const QUIET_NOTIFICATIONS = new Set(['idle_prompt']);
const LIMIT_FAILURES = ['rate_limit', 'billing_error'];
// The hook runs with a 10 s timeout (hooks.json); waiting at most 3 s for the state lock leaves time for the push.
const HOOK_LOCK_WAIT_MS = 3000;

function kindOf(input) {
  const fields = [input.notification_type, input.matcher, input.error_type, input.error, input.reason, input.stop_reason, input.type];
  return fields
    .filter((v) => typeof v === 'string')
    .join(' ')
    .toLowerCase();
}

const SUMMARIES = {
  permission_prompt: 'Permission prompt waiting',
  agent_needs_input: 'Agent needs your decision',
  elicitation_dialog: 'Agent needs your decision',
  idle_prompt: 'Agent is waiting for you',
};

/** The error kind as a bare identifier (never free text from the hook input). */
function failureKind(input) {
  for (const v of [input.matcher, input.error_type, input.error, input.reason, input.stop_reason, input.type]) {
    if (typeof v === 'string' && /^[a-z_]{1,40}$/.test(v)) return v;
  }
  return 'unknown';
}

/**
 * Builds the notification for a hook input, or null when nothing should be sent.
 * Only fixed summaries and the project name are sent: never hook message text, commands, paths or error text.
 */
export function buildNotification(input, project) {
  const event = input?.hook_event_name;
  const kind = kindOf(input ?? {});
  const title = project || 'Claude Code';
  if (event === 'StopFailure') {
    const limit = LIMIT_FAILURES.find((k) => kind.includes(k));
    return {
      priority: 'max',
      title,
      message: limit ? 'Usage limit reached' : `Agent stopped with an error: ${failureKind(input)}`,
      tags: limit ? 'hourglass' : 'warning',
    };
  }
  if (event === 'Notification') {
    const type = [...URGENT_NOTIFICATIONS, ...QUIET_NOTIFICATIONS].find((t) => kind.includes(t));
    if (!type) return null;
    const urgent = URGENT_NOTIFICATIONS.has(type);
    return { priority: urgent ? 'max' : 'low', title, message: SUMMARIES[type], tags: urgent ? 'warning' : 'zzz' };
  }
  return null;
}

/** True for a StopFailure of kind rate_limit (not billing). */
function isRateLimit(input) {
  return input?.hook_event_name === 'StopFailure' && kindOf(input).includes('rate_limit');
}

/**
 * Marks the running task interrupted in the night state (queue and state files resolved against
 * the main checkout, like queue.mjs). Reads and writes under the state lock queue.mjs takes, so it
 * never overwrites a concurrent queue.mjs write; when the lock stays taken it changes nothing.
 * opts: { lockWaitMs } (default 3 s). Returns the task id, or null when nothing changed. Never throws.
 */
export function markRunningInterrupted(cwd, config, { lockWaitMs } = {}) {
  try {
    const dir = commonGitDir(cwd);
    const main = dir && path.basename(dir) === '.git' ? path.dirname(dir) : config.repoRoot;
    const queueFile = path.resolve(main, config.paths?.queue ?? 'queue/night.md');
    const stateFile = path.join(path.dirname(queueFile), STATE_FILE);
    if (!fs.existsSync(stateFile)) return null;
    return withStateLock(
      stateFile,
      () => {
        const text = fs.readFileSync(queueFile, 'utf8');
        const tasks = withSpecTiers(parseQueue(text).tasks, config, config.repoRoot);
        const stored = JSON.parse(fs.readFileSync(stateFile, 'utf8').replace(/^﻿/, ''));
        const state = stateForQueue(stored, tasks, hashQueue(text));
        const running = tasks.find((t) => state.tasks?.[t.id]?.status === 'running');
        if (!running) return null;
        writeStateFile(stateFile, applySet(state, tasks, running.id, 'interrupted', {}));
        return running.id;
      },
      { waitMs: lockWaitMs ?? HOOK_LOCK_WAIT_MS },
    );
  } catch {
    return null;
  }
}

/**
 * Handles one hook input: builds the notification, applies the night branch and sends it.
 * deps: { config, project, cwd, notifyFn, nightOpts, lockWaitMs } (injectable for tests). Never throws.
 */
export async function handleHook(input, { config, project, cwd, notifyFn = notify, nightOpts, lockWaitMs } = {}) {
  try {
    let n = buildNotification(input, project);
    if (n && isRateLimit(input) && isNightSession(input, nightOpts)) {
      markRunningInterrupted(cwd ?? input?.cwd ?? process.cwd(), config, { lockWaitMs });
      n = { ...n, priority: 'high', message: 'Usage limit reached, task interrupted' };
    }
    if (n) await notifyFn(n, { config });
  } catch {
    // Notifications are best effort.
  }
}

if (isMain(import.meta.url)) {
  try {
    const input = readHookInput();
    const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const config = loadConfig(cwd);
    const project = config.project || path.basename(findRepoRoot(cwd) ?? cwd);
    await handleHook(input, { config, project, cwd });
  } catch {
    // Notifications are best effort.
  }
  process.exit(0);
}
