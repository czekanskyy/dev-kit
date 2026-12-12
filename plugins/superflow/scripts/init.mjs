#!/usr/bin/env node
// Writes a project's Superflow setup from a preset, deterministically, and never overwrites a file
// the caller did not name.
//
//   node init.mjs --preset <name | path> [--dry-run] [--overwrite <path>]... [--gitignore]
//                 [--project <name>] [--templates <dir>]
//   node init.mjs --list | --help
//
// Plans `.claude/workflow.json` (the preset's config, valid against the schema), `.claude/settings.json`
// (the plugin pinned to this version's tag), `AGENTS.md` and `CLAUDE.md` (from the templates), the
// preset's project skills under `.claude/skills/` (their `{project}`, `{integration}`, `{work}` and
// `{protected}` filled in, and `{runners}` composed from the preset's runner sections in
// `templates/runners/`) and the `.gitignore` lines for local state. Each file
// is `create` (absent), `same` (already as planned, line endings aside), `conflict` (exists and
// differs: written only when named with --overwrite), `merge` (an existing .claude/settings.json
// without the Superflow keys: the keys are added and every other key kept, only when named with
// --overwrite), `link` (a symbolic link or junction is the file or on its way out of the project:
// never written) or, for an existing .gitignore, `append` (the missing lines, only with --gitignore).
// --dry-run prints the plan and writes nothing. Either way it prints a `recommend` line for each plugin
// the preset recommends, and for the official Slint plugin when the project uses Slint; it installs none.
// Exit codes: 0 done (or planned), 1 the preset's config does not validate (nothing written), 2 bad
// usage, an unknown preset or an --overwrite path that is not in the plan.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { validateProject } from './config.mjs';
import { DEFAULTS_FILE, PLUGIN_ROOT, findRepoRoot, mergeConfig, readJson } from './lib/config.mjs';
import { isMain } from './lib/hook.mjs';

export const SCHEMA_URL = 'https://raw.githubusercontent.com/czekanskyy/superflow/main/plugins/superflow/schema/workflow.schema.json';
export const MARKETPLACE = { name: 'superflow', repo: 'czekanskyy/superflow', plugin: 'superflow@superflow' };
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** What init prints for a Slint project (research 3.17): the plugin is recommended, never installed or vendored. */
export const SLINT_RECOMMEND =
  'the official Slint plugin: /plugin marketplace add slint-ui/ai-plugins, then /plugin install slint@slint. It starts a local Node MCP server, uses a remote docs MCP server and expects slint-lsp; Slint\'s royalty-free licence asks for visible attribution and does not cover embedded devices.';

/** A file's text, or '' when it cannot be read: a recommendation never stops init. */
const readOrEmpty = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

/** A `slint` dependency line (`slint = ...`, or a dotted key such as `slint.workspace = true`) or table in a Cargo.toml. */
const SLINT_DEP = /^\s*(?:slint\s*[=.]|\[(?:workspace\.|target\.(?:'[^'\n]*'|"[^"\n]*"|[\w.-]+)\.)?dependencies\.slint\])/m;

/**
 * Whether the project uses Slint: a `.slint` file, or a Cargo.toml with a `slint` dependency, within
 * three folders of the root. Hidden folders, `node_modules` and build output are skipped, and links are
 * not followed.
 */
export function usesSlint(root) {
  const skip = new Set(['node_modules', 'target', 'dist', 'build']);
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isFile() && (e.name.endsWith('.slint') || (e.name === 'Cargo.toml' && SLINT_DEP.test(readOrEmpty(p))))) return true;
    }
    if (depth >= 3) return false;
    return entries.some((e) => e.isDirectory() && !e.name.startsWith('.') && !skip.has(e.name) && walk(path.join(dir, e.name), depth + 1));
  };
  return walk(path.resolve(root), 0);
}

export class InitError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

/** The preset files that ship with the plugin, by name. */
export function presetNames(pluginRoot = PLUGIN_ROOT) {
  const dir = path.join(pluginRoot, 'presets');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : [];
}

/** A preset by name (from the plugin's presets folder) or by path to a JSON file. */
export function loadPreset(nameOrPath, pluginRoot = PLUGIN_ROOT) {
  const candidates = [nameOrPath, path.join(pluginRoot, 'presets', `${nameOrPath}.json`)];
  const file = candidates.find((f) => f.endsWith('.json') && fs.existsSync(f));
  if (!file) {
    const names = presetNames(pluginRoot);
    throw new InitError(`unknown preset "${nameOrPath}"; presets: ${names.length ? names.join(', ') : 'none yet'}`);
  }
  const preset = readJson(file);
  if (!preset || typeof preset.config !== 'object' || Array.isArray(preset.config)) throw new InitError(`${file}: a preset needs a "config" object`);
  for (const s of preset.skills ?? []) {
    if (typeof s !== 'string' || !SKILL_NAME.test(s)) throw new InitError(`${file}: skill name "${s}" must be lowercase letters, digits and hyphens`);
  }
  return { name: preset.name ?? path.basename(file, '.json'), file, ...preset };
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(values, k) ? values[k] : m));

/** Every file under dir, relative POSIX paths, sorted. */
function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push(path.relative(dir, p).split(path.sep).join('/'));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

/**
 * The ignore lines for local Superflow state: gate results, agent worktrees (Claude Code's and
 * `worktree.root` when it lies inside the repo), night state and archives (D24).
 */
export function ignoreLines(config) {
  const queueDir = path.posix.dirname(String(config.paths?.queue ?? 'queue/night.md').replaceAll('\\', '/').replace(/^\.\//, ''));
  const q = queueDir === '.' ? '' : `${queueDir}/`;
  const lines = ['/.claude/state/', '/.claude/worktrees/'];
  const wt = String(config.worktree?.root ?? '').replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (wt && wt !== '.' && !wt.startsWith('../') && wt !== '..' && !path.posix.isAbsolute(wt) && !/^[A-Za-z]:/.test(wt)) {
    const line = `/${wt}/`;
    if (!lines.includes(line)) lines.push(line);
  }
  return [...lines, `/${q}night-state*.json`, `/${q}night-state.lock`];
}

const sameCase = (s) => (process.platform === 'win32' ? s.toLowerCase() : s);
const within = (base, p) => sameCase(p) === sameCase(base) || sameCase(p).startsWith(sameCase(base) + path.sep);

/**
 * Where a write to abs really lands: the real path of its nearest existing ancestor, so a symlink
 * or a Windows junction on the way (a `.claude` pointing elsewhere) shows.
 */
function realLanding(abs) {
  let probe = abs;
  while (!fs.existsSync(probe)) {
    const up = path.dirname(probe);
    if (up === probe) break;
    probe = up;
  }
  return fs.realpathSync(probe);
}

/** Why init must not write rel under root (a link on the way or the file itself a link), or null. */
function linkProblem(root, rel) {
  const base = path.resolve(root);
  const abs = path.resolve(base, rel);
  if (!within(base, abs)) return 'outside the project';
  const landing = realLanding(abs);
  if (!within(fs.realpathSync(base), landing)) return `a link on its way leads to ${landing}, outside the project`;
  if (fs.lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink()) return 'a symbolic link';
  return null;
}

/** Folder name to project id: accents dropped, lower case, dashes. */
export function projectId(folder) {
  const extra = { ł: 'l', Ł: 'L', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE' };
  return folder.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[łŁøØđĐßæÆœŒ]/g, (c) => extra[c])
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

/**
 * The plan for .claude/settings.json: the pin keys added to what the file already holds. A file
 * whose Superflow keys hold other values (a local marketplace, the plugin turned off, another ref)
 * is a conflict: a merge only adds.
 */
function settingsPlan(abs, pin) {
  const content = json(pin);
  if (!fs.existsSync(abs)) return { action: 'create', content };
  const text = fs.readFileSync(abs, 'utf8');
  let have;
  try {
    have = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { action: 'conflict', content, note: 'not valid JSON' };
  }
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(have) || ['extraKnownMarketplaces', 'enabledPlugins'].some((k) => k in have && !isObj(have[k]))) {
    return { action: 'conflict', content, note: 'not a settings object' };
  }
  // Every pin key over what the file holds: what a merge writes, and what --overwrite writes for a
  // conflict, so both Superflow keys always end up pinned and every other key is kept.
  const merged = { ...have };
  let clash = null;
  for (const k of Object.keys(pin)) {
    for (const [key, value] of Object.entries(pin[k])) {
      if (!clash && have[k] && Object.hasOwn(have[k], key) && !isDeepStrictEqual(have[k][key], value)) clash = `${k}.${key}`;
    }
    merged[k] = { ...(have[k] ?? {}), ...pin[k] };
  }
  if (clash) return { action: 'conflict', content: json(merged), note: `holds other Superflow keys (${clash})` };
  if (isDeepStrictEqual(have, merged)) return { action: 'same', content: text };
  return { action: 'merge', content: json(merged) };
}

/** The plan: each file with its path, action and content. Throws InitError. */
export function planInit({ root, preset, pluginRoot = PLUGIN_ROOT, templatesDir = path.join(pluginRoot, 'templates'), project } = {}) {
  const p = typeof preset === 'string' ? loadPreset(preset, pluginRoot) : preset;
  const name = project ?? p.config.project ?? projectId(path.basename(path.resolve(root)));
  if (!name) throw new InitError('cannot make a project id from the folder name: pass --project <name>');
  const { $schema: _ignored, ...own } = p.config;
  const config = { $schema: SCHEMA_URL, project: name, ...own, project: name };
  const problems = validateProject(config);
  if (problems.length) throw new InitError(`the preset's config does not validate:\n${problems.join('\n')}`, 1);
  const merged = mergeConfig(readJson(DEFAULTS_FILE), config);
  const version = readJson(path.join(pluginRoot, '.claude-plugin', 'plugin.json')).version;
  const values = {
    project: name,
    integration: merged.branches?.integration ?? 'main',
    work: merged.branches?.work ?? '{stage}/{slug}',
    protected: (merged.branches?.protected ?? []).map((b) => `\`${b}\``).join(', ') || 'protected branches',
  };
  const read = (rel) => fs.readFileSync(path.join(templatesDir, rel), 'utf8');
  const runners = (p.runners ?? []).map((r) => {
    if (typeof r !== 'string' || !SKILL_NAME.test(r)) throw new InitError(`preset runner "${r}" must be lowercase letters, digits and hyphens`);
    const file = path.join(templatesDir, 'runners', `${r}.md`);
    if (!fs.existsSync(file)) throw new InitError(`preset runner "${r}" has no section in ${path.dirname(file)}`);
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd();
  });
  /** A skill template with init's placeholders filled; `{runners}` becomes the runner sections, in the file's line endings. */
  const fillSkill = (skill, rel, raw) => {
    if (!rel.endsWith('.md')) return raw;
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const own = runners.length ? { runners: runners.join('\n\n').replace(/\n/g, eol) } : {};
    const text = fill(raw, { ...values, ...own });
    if (/^\{runners\}\r?$/m.test(text)) throw new InitError(`preset skill "${skill}" needs runner sections: list them under "runners" in the preset`);
    return text;
  };
  const wanted = [
    ['.claude/workflow.json', json(config)],
    ['.claude/settings.json', {
      extraKnownMarketplaces: { [MARKETPLACE.name]: { source: { source: 'github', repo: MARKETPLACE.repo, ref: `v${version}` } } },
      enabledPlugins: { [MARKETPLACE.plugin]: true },
    }],
    ['AGENTS.md', fill(read('agents.md'), values)],
    ['CLAUDE.md', fill(read('claude.md'), values)],
  ];
  for (const skill of p.skills ?? []) {
    const dir = path.join(templatesDir, 'skills', skill);
    const files = filesUnder(dir);
    if (!files.length) throw new InitError(`preset skill "${skill}" has no template in ${dir}`);
    for (const f of files) wanted.push([`.claude/skills/${skill}/${f}`, fillSkill(skill, f, fs.readFileSync(path.join(dir, f), 'utf8'))]);
  }
  const files = wanted.map(([rel, content]) => {
    const link = linkProblem(root, rel);
    if (link) return { path: rel, action: 'link', note: link };
    const abs = path.join(root, rel);
    if (rel === '.claude/settings.json') return { path: rel, ...settingsPlan(abs, content) };
    if (!fs.existsSync(abs)) return { path: rel, action: 'create', content };
    return { path: rel, action: sameText(fs.readFileSync(abs, 'utf8'), content) ? 'same' : 'conflict', content };
  });
  const lines = ignoreLines(merged);
  const ignore = path.join(root, '.gitignore');
  const ignoreLink = linkProblem(root, '.gitignore');
  if (ignoreLink) files.push({ path: '.gitignore', action: 'link', note: ignoreLink });
  else if (!fs.existsSync(ignore)) files.push({ path: '.gitignore', action: 'create', content: `# Superflow local state\n${lines.join('\n')}\n` });
  else {
    const have = new Set(fs.readFileSync(ignore, 'utf8').split(/\r?\n/).map((l) => l.trim()));
    const missing = lines.filter((l) => !have.has(l));
    files.push({ path: '.gitignore', action: missing.length ? 'append' : 'same', add: missing });
  }
  const recommend = [...(p.recommend ?? [])];
  if (usesSlint(root)) recommend.push(SLINT_RECOMMEND);
  return { preset: p.name, project: name, files, recommend };
}

/** Whether applyInit writes f: a create, a conflict or merge named with --overwrite, an append with --gitignore. */
const writes = (f, overwrite, gitignore) =>
  f.action === 'create' || (['conflict', 'merge'].includes(f.action) && overwrite.includes(f.path)) || (f.action === 'append' && gitignore);

/**
 * Writes the plan: creates, the named conflicts and merges, and the .gitignore lines when allowed.
 * Every file it would write is checked for links first, again, so a link made after the plan stops
 * the run before anything is written.
 */
export function applyInit(plan, { root, overwrite = [], gitignore = false } = {}) {
  const base = path.resolve(root);
  const byPath = new Map(plan.files.map((f) => [f.path, f]));
  for (const o of overwrite) {
    if (!byPath.has(o)) throw new InitError(`--overwrite ${o}: init does not write that file`);
    if (byPath.get(o).action === 'link') throw new InitError(`--overwrite ${o}: ${byPath.get(o).note}; init never writes it`);
  }
  for (const f of plan.files) {
    if (!writes(f, overwrite, gitignore)) continue;
    const problem = linkProblem(base, f.path);
    if (problem) throw new InitError(`${f.path}: ${problem}; nothing was written`);
  }
  const done = { written: [], kept: [], appended: [], same: [], links: [] };
  for (const f of plan.files) {
    const abs = path.resolve(base, f.path);
    if (f.action === 'same') done.same.push(f.path);
    else if (f.action === 'link') done.links.push(f.path);
    else if (f.action === 'append') {
      if (!gitignore) {
        done.kept.push(f.path);
        continue;
      }
      const text = fs.readFileSync(abs, 'utf8');
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      const sep = text === '' || text.endsWith('\n') ? '' : eol;
      fs.appendFileSync(abs, `${sep}${eol}# Superflow local state${eol}${f.add.join(eol)}${eol}`);
      done.appended.push(f.path);
    } else if (writes(f, overwrite, gitignore)) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, f.content, { flag: f.action === 'create' ? 'wx' : 'w' });
      done.written.push(f.path);
    } else done.kept.push(f.path);
  }
  return done;
}

function parse(argv) {
  const opts = { overwrite: [], dryRun: false, gitignore: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new InitError(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--preset') opts.preset = value();
    else if (a === '--overwrite') opts.overwrite.push(value().replaceAll('\\', '/'));
    else if (a === '--project') opts.project = value();
    else if (a === '--templates') opts.templatesDir = path.resolve(value());
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--gitignore') opts.gitignore = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new InitError(`unknown argument ${a}`);
  }
  return opts;
}

const HELP = 'Usage: node init.mjs --preset <name | path> [--dry-run] [--overwrite <path>]... [--gitignore] [--project <name>] | --list';

function main(argv = process.argv.slice(2)) {
  const opts = parse(argv);
  if (opts.help) return console.log(HELP), 0;
  if (opts.list) return console.log(presetNames().join('\n')), 0;
  if (!opts.preset) throw new InitError(HELP);
  const root = findRepoRoot(process.cwd()) ?? process.cwd();
  const plan = planInit({ root, preset: opts.preset, templatesDir: opts.templatesDir, project: opts.project });
  const known = new Set(plan.files.map((f) => f.path));
  for (const o of opts.overwrite) if (!known.has(o)) throw new InitError(`--overwrite ${o}: init does not write that file`);
  if (opts.dryRun) {
    const notes = {
      conflict: (f) => ` (exists and differs${f.note ? `, ${f.note}` : ''}: ask, then pass --overwrite to replace it)`,
      merge: () => ' (exists: adds the Superflow marketplace and plugin keys and keeps every other key; ask, then pass --overwrite)',
      append: (f) => ` (adds ${f.add.join(', ')}: ask, then pass --gitignore)`,
      link: (f) => ` (${f.note}: never written; the user sets it up by hand)`,
    };
    for (const f of plan.files) console.log(`${f.action} ${f.path}${notes[f.action]?.(f) ?? ''}`);
  } else {
    const done = applyInit(plan, { root, overwrite: opts.overwrite, gitignore: opts.gitignore });
    for (const p of done.written) console.log(`wrote ${p}`);
    for (const p of done.appended) console.log(`appended ${p}`);
    for (const p of done.same) console.log(`same ${p}`);
    for (const p of done.kept) console.log(`kept ${p}`);
    for (const p of done.links) console.log(`link ${p} (not written)`);
  }
  for (const r of plan.recommend) console.log(`recommend ${r}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(`init: ${err.message}`);
    process.exitCode = err instanceof InitError ? err.code : 2;
  }
}
