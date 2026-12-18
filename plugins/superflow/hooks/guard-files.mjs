#!/usr/bin/env node
// PreToolUse hook for file tools: secrets, generated files, merged migrations, Claude config.

import fs from 'node:fs';
import path from 'node:path';
import {
  anyGlob,
  defaultExec,
  findRepoRoot,
  globMatch,
  isInside,
  isSecretPath,
  loadConfig,
  normalizePath,
  relativeTo,
  toAbsolute,
} from '../scripts/lib/config.mjs';
import { combineVerdicts, emitPreToolUse, isMain, nightErrorVerdict, readHookInput } from '../scripts/lib/hook.mjs';
import { globNamesPath, isNightSession, nightFiles, pathWithin, sameFile, samePath } from '../scripts/lib/night.mjs';

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const CLAUDE_CONFIG_GLOBS = ['.claude/settings.json', '.claude/settings.local.json', '.claude/workflow.json', '.claude/hooks/**'];

const SECRET_SAMPLES = ['.env', '.env.local', '.env.production', 'id_rsa', 'id_ed25519', 'server.pem', 'server.key'];

/** True when a search glob could select a secret file: tested against sample secret names. */
export function globCanMatchSecret(glob, dir, config, root) {
  const names = [...SECRET_SAMPLES];
  for (const g of config.guard?.secrets ?? []) {
    const last = String(g).split('/').pop();
    if (last && !/[*?{[]/.test(last)) names.push(last);
  }
  const paths = names.flatMap((n) => [`${dir}/${n}`, `${dir}/sub/${n}`]);
  // Concrete examples of the configured secret globs themselves, e.g. config/credentials.json.
  for (const g of config.guard?.secrets ?? []) {
    if (String(g).startsWith('~')) continue;
    const concrete = String(g)
      .replace(/\*\*\//g, '')
      .replace(/\{([^,}]*)[^}]*\}/g, '$1')
      .replace(/[*?]/g, 'x');
    paths.push(`${root}/${concrete}`);
  }
  for (const p of paths) {
    if (globMatch(glob, p, { root: dir }) && isSecretPath(p, config, { cwd: dir, root })) return true;
  }
  return false;
}

function regenerateHint(config) {
  const keys = Object.keys(config.commands ?? {}).filter((k) => /gen|codegen|types/i.test(k) && config.commands[k]);
  if (keys.length) return keys.map((k) => `\`${config.commands[k]}\` (commands.${k})`).join(' or ');
  return "the project's generator command";
}

const SCOPE_NAME = /^(?:[a-z]:)?\.agent-scope[. ]*(:.*)?$/i;
const DRIVE_RELATIVE = /^[a-z]:(?![\\/])/i;

/** True when a path argument names a `.agent-scope` file (trailing dots/spaces and streams ignored, simple globs too). */
export function namesAgentScope(arg, cwd) {
  const s = String(arg ?? '');
  if (!s) return false;
  const last = normalizePath(s).split('/').pop() ?? '';
  if (SCOPE_NAME.test(last)) return true;
  if (/[*?[]/.test(last)) {
    try {
      const dir = path.dirname(toAbsolute(s, cwd || process.cwd()));
      return globMatch(s, toAbsolute('.agent-scope', dir), { root: cwd || dir });
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * The root of the session's own working tree when its `.agent-scope` already carries a `run:` line
 * (that file must stay as it is), else null. Only the own file is protected: a registered
 * orchestrator creates scope files in other worktrees, and creating one where none exists is fine.
 */
export function protectedScopeRoot(input) {
  try {
    const root = findRepoRoot(path.resolve(input?.cwd || process.cwd()));
    if (!root) return null;
    const text = fs.readFileSync(path.join(root, '.agent-scope'), 'utf8');
    return /^[ \t]*run:/m.test(text) ? root : null;
  } catch {
    return null;
  }
}

export function scopeProtected(input) {
  return protectedScopeRoot(input) !== null;
}

/** True when `arg` names the `.agent-scope` at `scopeRoot` (the session's own), resolved against `cwd`. */
export function namesOwnAgentScope(arg, cwd, scopeRoot) {
  if (!scopeRoot || !namesAgentScope(arg, cwd)) return false;
  try {
    const s = String(arg).replace(DRIVE_RELATIVE, '');
    const dir = path.dirname(toAbsolute(s, cwd || process.cwd()));
    return samePath(dir, scopeRoot);
  } catch {
    return true;
  }
}

export const SCOPE_DENY_REASON =
  'Night mode: .agent-scope ties this worktree to the night run and is not edited, deleted or overwritten by a run. Leave it as it is and note the task in the run report.';

/**
 * Which night file abs names ('the night marker', 'the night queue', 'the night state'), or null.
 * tree: abs also names what lies under it (a removed or moved directory). glob: abs is a shell glob.
 */
export function nightFileKind(abs, files, { tree = false, glob = false } = {}) {
  // A hard link to a night file (made before the night, or by a form the guard does not read) is the same file.
  const hit = (f) => Boolean(f) && (glob ? globNamesPath(abs, f, { tree }) : samePath(abs, f) || sameFile(abs, f) || (tree && pathWithin(f, abs)));
  if (hit(files.marker) || hit(files.markerLock)) return 'the night marker';
  if (files.queues.some(hit)) return 'the night queue';
  if (files.states.some(hit)) return 'the night state';
  if ((files.gitConfigs ?? []).some(hit)) return 'a git config file';
  return null;
}

/** Why a night run leaves its files alone; used by both guards. */
export const NIGHT_FILES_WAY =
  'a night run never writes it by hand: queue.mjs and night-branch.mjs keep the night state and the marker, and the queue changes only in the day';

/** Night mode: a night session may not write the queue, the night state or the marker. Returns a deny verdict or null. */
function nightWriteDeny(input, abs, target, { config, root, now }) {
  const nightOpts = now === undefined ? {} : { now };
  const kind = nightFileKind(abs, nightFiles(input.cwd || process.cwd(), { ...config, repoRoot: root }));
  if (!kind) return null;
  if (!isNightSession(input, nightOpts)) return null;
  return {
    decision: 'deny',
    reason: `Night mode: "${target}" is ${kind}; ${NIGHT_FILES_WAY}. Defer the task and note it in the run report.`,
  };
}

/**
 * Evaluates one file tool call. opts: { config, exec, env, pluginRoot }.
 * Returns null or {decision, reason}.
 */
export function evaluateFileTool(input, opts = {}) {
  const tool = input?.tool_name;
  if (!READ_TOOLS.has(tool) && !EDIT_TOOLS.has(tool)) return null;
  const ti = input.tool_input ?? {};
  const cwd = normalizePath(path.resolve(input.cwd || process.cwd()));
  const config = opts.config ?? loadConfig(cwd);
  const exec = opts.exec ?? defaultExec;
  const env = opts.env ?? process.env;
  const root = normalizePath(config.repoRoot ?? findRepoRoot(cwd) ?? cwd);
  const out = [];

  if (READ_TOOLS.has(tool)) {
    const candidates = [];
    if (ti.file_path) candidates.push(ti.file_path);
    if (ti.path) candidates.push(ti.path);
    const basePath = ti.path ? toAbsolute(ti.path, cwd) : cwd;
    if (tool === 'Glob' && ti.pattern) candidates.push(`${basePath}/${ti.pattern}`);
    if (tool === 'Grep' && ti.glob) candidates.push(`${basePath}/${ti.glob}`);
    for (const c of candidates) {
      if (isSecretPath(c, config, { cwd, root })) {
        out.push({
          decision: 'deny',
          reason: `${tool} of secret file "${c}" refused. Ask the user for the specific non-secret value you need, or read the example file (.env.example) instead.`,
        });
        break;
      }
    }
    if (tool === 'Grep' && !out.length) {
      let isDir = false;
      try {
        isDir = fs.statSync(basePath).isDirectory();
      } catch {
        isDir = false;
      }
      if (isDir && (ti.hidden === true || (ti.glob && globCanMatchSecret(ti.glob, basePath, config, root)))) {
        out.push({
          decision: 'ask',
          reason: `Grep over the directory "${ti.path ?? '.'}" ${ti.hidden === true ? 'includes hidden files' : `with glob "${ti.glob}"`}, which can reach secret files such as .env. Narrow the search, or confirm.`,
        });
      }
    }
    return combineVerdicts(out);
  }

  const target = ti.file_path ?? ti.notebook_path;
  if (!target) return null;
  const abs = toAbsolute(target, cwd);
  const globOpts = { root };
  const guard = config.guard ?? {};

  if (anyGlob(guard.generated, abs, globOpts)) {
    out.push({
      decision: 'deny',
      reason: `"${target}" is a generated file and is never edited by hand. Change its source and regenerate with ${regenerateHint(config)}.`,
    });
  }

  if (tool !== 'NotebookEdit' && anyGlob(guard.immutableOnceMerged, abs, globOpts) && fs.existsSync(abs) && isInside(abs, root)) {
    const br = config.branches ?? {};
    const remote = br.remote || 'origin';
    const refs = [br.integration, ...(br.protected ?? [])].filter(Boolean).map((b) => `${remote}/${b}`);
    const rel = relativeTo(abs, root);
    // The lookups stay inside the 30 s hook timeout, which blocks the call (onFailure "block"). A ref
    // left unchecked gives no verdict, as a timed-out 0.5 hook did.
    const deadline = Date.now() + 20000;
    let unsure = false;
    for (const ref of refs) {
      const left = deadline - Date.now();
      if (left <= 0) {
        unsure = true;
        break;
      }
      let exists = false;
      try {
        exec('git', ['cat-file', '-e', `${ref}:${rel}`], { cwd: root, timeout: Math.min(10000, left) });
        exists = true;
      } catch (err) {
        exists = false;
        // Only git's own exit code says the file is not there; a timeout, a kill or a spawn error
        // (ENOENT, EACCES) says nothing.
        if (typeof err?.status !== 'number') unsure = true;
      }
      if (exists) {
        out.push({
          decision: 'deny',
          reason: `"${rel}" is already merged on ${ref} and must not change. Add a new migration instead.`,
        });
        unsure = false;
        break;
      }
    }
    // A lookup that did not finish: at night that is a refusal (D12); in the day it allows, as in 0.5.
    if (unsure) {
      const v = nightErrorVerdict(input, new Error(`the lookup of "${rel}" on the merged branches did not finish`), { now: opts.now });
      if (v) out.push(v);
    }
  }

  if (namesOwnAgentScope(target, cwd, protectedScopeRoot(input))) {
    out.push({ decision: 'deny', reason: SCOPE_DENY_REASON });
  }

  try {
    const night = nightWriteDeny(input, abs, target, { config, root, now: opts.now });
    if (night) out.push(night);
  } catch (err) {
    // A failing night helper must not discard the other verdicts; for a night session it denies (D12).
    const v = nightErrorVerdict(input, err, { now: opts.now });
    if (v) out.push(v);
  }

  const pluginRoot = opts.pluginRoot ?? env.CLAUDE_PLUGIN_ROOT;
  const isClaudeConfig =
    anyGlob(CLAUDE_CONFIG_GLOBS, abs, globOpts) ||
    anyGlob(CLAUDE_CONFIG_GLOBS.map((g) => `**/${g}`), abs, globOpts) ||
    (pluginRoot && isInside(abs, toAbsolute(pluginRoot, cwd)));
  if (isClaudeConfig) {
    out.push({
      decision: 'ask',
      reason: `"${target}" is Claude Code configuration, a hook or part of the Superflow plugin. Confirm this change.`,
    });
  }
  return combineVerdicts(out);
}

/**
 * The verdict of the hook for one input. An internal error denies for a night session (D12) and
 * allows in the day, as in 0.5. deps: { evaluate, now } for tests.
 */
export function fileHookVerdict(input, deps = {}) {
  const evaluate = deps.evaluate ?? evaluateFileTool;
  try {
    return evaluate(input, deps.now === undefined ? {} : { now: deps.now });
  } catch (err) {
    return nightErrorVerdict(input, err, { now: deps.now });
  }
}

if (isMain(import.meta.url)) {
  try {
    const input = readHookInput();
    const v = fileHookVerdict(input);
    if (v) emitPreToolUse(v.decision, v.reason, input);
  } catch {
    // Unreadable input or a failing write: there is no session to refuse for.
  }
  process.exit(0);
}
