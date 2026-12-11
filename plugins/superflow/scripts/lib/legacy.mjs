// Names the 0.5 plugin used, kept only to migrate from it (spec decision D7). This is the one code
// file that may carry the old plugin name; everything else imports the old names from here.

/** The 0.5 plugin and marketplace name, and its plugin id in `enabledPlugins`. */
export const LEGACY_PLUGIN = 'dev-kit';
export const LEGACY_PLUGIN_ID = 'dev-kit@dev-kit';

/** Night marker folder under the git common dir: `<git-common-dir>/dev-kit/night.json`. */
export const LEGACY_MARKER_DIR = 'dev-kit';

/** Machine-wide gate lock file name under `os.tmpdir()`. */
export const LEGACY_GATE_LOCK = 'dev-kit-gate.lock';

/** Fallback folder of the post-edit debounce state under `os.tmpdir()` (not read by 1.0). */
export const LEGACY_DEBOUNCE_DIR = 'dev-kit';

/** Each 1.0 env var and the 0.5 name it replaces (D8: the old name is ignored, with one warning). */
export const RENAMED_ENV = Object.freeze({
  SUPERFLOW_DEBUG: 'DEV_KIT_DEBUG',
  SUPERFLOW_NIGHT_LOCK_STALE_MS: 'DEVKIT_NIGHT_LOCK_STALE_MS',
  SUPERFLOW_NIGHT_LOCK_WAIT_MS: 'DEVKIT_NIGHT_LOCK_WAIT_MS',
});

/** Each 0.5 skill and its 1.0 name (D1). */
export const RENAMED_SKILLS = Object.freeze({
  'triage-task': 'triage',
  'quick-fix': 'tweak',
  'fix-bug': 'fix',
  'plan-feature': 'specify',
  'build-task': 'build',
  'review-changes': 'review',
  'audit-docs': 'align',
  'update-deps': 'upgrade',
  'workflow-help': 'guide',
  'plan-night': 'queue',
  'night-run': 'night',
  'run-report': 'report',
});

const warned = new Set();

/**
 * Value of a renamed env var. When its 0.5 name is set, that value is ignored and one warning per
 * process names the new variable. deps for tests: { env, warn, seen (the old names already warned about) }.
 */
export function envValue(name, { env = process.env, warn = (line) => process.stderr.write(`${line}\n`), seen = warned } = {}) {
  const old = RENAMED_ENV[name];
  if (old && env[old] !== undefined && !seen.has(old)) {
    seen.add(old);
    warn(`superflow: ${old} is ignored since 1.0; set ${name} instead`);
  }
  return env[name];
}
