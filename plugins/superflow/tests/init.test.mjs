// init.mjs (spec criterion 27, task 4.3): deterministic writes from a preset, a dry run that lists
// conflicts, no overwrite without the caller naming the file, output that validates against the
// schema; and every skill's stop message points to /superflow:init.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateProject } from '../scripts/config.mjs';
import { InitError, SLINT_RECOMMEND, applyInit, ignoreLines, planInit, presetNames, projectId, usesSlint } from '../scripts/init.mjs';
import { anyGlob, readJson } from '../scripts/lib/config.mjs';
import { denyList, denyPattern, unquote, yamlProblem } from './helpers.mjs';

const TESTS = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(TESTS, '..');
const SCRIPT = path.join(PLUGIN, 'scripts', 'init.mjs');
const FIXTURES = path.join(TESTS, 'fixtures', 'init');
const PRESET = path.join(FIXTURES, 'presets', 'fixture.json');

/** The plugin's own AGENTS.md and CLAUDE.md templates plus the fixture project skill, in a temp folder. */
let templatesDir;
function templates() {
  if (templatesDir) return templatesDir;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-templates-'));
  for (const f of ['agents.md', 'claude.md']) fs.copyFileSync(path.join(PLUGIN, 'templates', f), path.join(dir, f));
  fs.cpSync(path.join(FIXTURES, 'skills'), path.join(dir, 'skills'), { recursive: true });
  return (templatesDir = dir);
}
const VERSION = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json')).version;
const SCHEMA_URL = 'https://raw.githubusercontent.com/czekanskyy/superflow/main/plugins/superflow/schema/workflow.schema.json';

/** An empty project folder (a fake git repo) named demo-app. */
function project() {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-init-')), 'demo-app');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  return dir;
}

/** Every file under dir except .git, relative path to content. */
function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p).replaceAll('\\', '/')] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

/** Writes text to rel under root, making its folders. */
function write(root, rel, text) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}

const plan = (root, opts = {}) => planInit({ root, preset: PRESET, templatesDir: templates(), ...opts });
const run = (root, ...args) => spawnSync(process.execPath, [SCRIPT, '--preset', PRESET, '--templates', templates(), ...args], { cwd: root, encoding: 'utf8' });
const actions = (p) => Object.fromEntries(p.files.map((f) => [f.path, f.action]));

describe('init in an empty project (criterion 27)', () => {
  test('plans to create the config, the settings pin, AGENTS.md, CLAUDE.md, the preset skills and .gitignore', () => {
    assert.deepEqual(actions(plan(project())), {
      '.claude/workflow.json': 'create',
      '.claude/settings.json': 'create',
      'AGENTS.md': 'create',
      'CLAUDE.md': 'create',
      '.claude/skills/write-tests/SKILL.md': 'create',
      '.gitignore': 'create',
    });
  });

  test('writes them, and the config validates against the schema with the Superflow $schema', () => {
    const root = project();
    const r = run(root);
    assert.equal(r.status, 0, r.stderr);
    const config = readJson(path.join(root, '.claude', 'workflow.json'));
    assert.equal(config.$schema, SCHEMA_URL);
    assert.equal(config.project, 'demo-app');
    assert.equal(config.branches.integration, 'develop');
    assert.deepEqual(validateProject(config), []);
    const v = spawnSync(process.execPath, [path.join(PLUGIN, 'scripts', 'config.mjs'), '--validate'], { cwd: root, encoding: 'utf8' });
    assert.equal(v.status, 0, v.stdout + v.stderr);
  });

  test('pins the plugin to the tag of this version in .claude/settings.json', () => {
    const root = project();
    run(root);
    assert.deepEqual(readJson(path.join(root, '.claude', 'settings.json')), {
      extraKnownMarketplaces: { superflow: { source: { source: 'github', repo: 'czekanskyy/superflow', ref: `v${VERSION}` } } },
      enabledPlugins: { 'superflow@superflow': true },
    });
  });

  test('AGENTS.md holds the map, budgets, protocol and the four principles with their credit; CLAUDE.md imports it', () => {
    const root = project();
    run(root);
    const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
    for (const h of ['## Map', '## Budgets', '## Protocol', '## Principles']) assert.ok(agents.includes(h), h);
    assert.match(agents, /^# demo-app$/m);
    assert.match(agents, /from `develop`/);
    assert.match(agents, /https:\/\/x\.com\/karpathy\/status\/\d+/);
    assert.match(agents, /https:\/\/github\.com\/forrestchang\/andrej-karpathy-skills/);
    assert.equal((agents.match(/^\d\. /gm) ?? []).length >= 4, true);
    const principles = agents.slice(agents.indexOf('## Principles'));
    assert.ok(principles.split(/\s+/).length <= 160, 'the principles stay short');
    assert.match(agents, /in a night run, where nobody answers, record the assumption/);
    assert.ok(!agents.includes('``'), 'each protected branch is one code span');
    assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /^@AGENTS\.md$/m);
  });

  test('copies each preset skill from the templates', () => {
    const root = project();
    run(root);
    assert.equal(fs.readFileSync(path.join(root, '.claude', 'skills', 'write-tests', 'SKILL.md'), 'utf8'), fs.readFileSync(path.join(FIXTURES, 'skills', 'write-tests', 'SKILL.md'), 'utf8'));
  });

  test('ignores the gate results, agent worktrees, and the night state and archives next to the queue (D24)', () => {
    const root = project();
    run(root);
    const lines = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split('\n');
    for (const l of ['/.claude/state/', '/.claude/worktrees/', '/queue/night-state*.json', '/queue/night-state.lock']) assert.ok(lines.includes(l), l);
  });

  test('puts the night state lines next to the configured queue', () => {
    const lines = ignoreLines({ paths: { queue: 'ops/queue/night.md' } });
    assert.ok(lines.includes('/ops/queue/night-state*.json') && lines.includes('/ops/queue/night-state.lock'));
    assert.ok(!lines.some((l) => l.startsWith('/queue/')));
    assert.ok(ignoreLines({ paths: { queue: 'night.md' } }).includes('/night-state*.json'));
  });

  test('also ignores worktree.root when it lies inside the repo, never a path outside it', () => {
    assert.ok(ignoreLines({ worktree: { root: 'worktrees' } }).includes('/worktrees/'));
    assert.ok(ignoreLines({ worktree: { root: './agents/wt/' } }).includes('/agents/wt/'));
    for (const outside of ['../wt', '/tmp/wt', 'C:/wt', '..']) {
      assert.deepEqual(ignoreLines({ worktree: { root: outside } }), ignoreLines({}), outside);
    }
    // Claude Code's own implementer worktrees stay ignored whatever the root.
    assert.ok(ignoreLines({ worktree: { root: 'worktrees' } }).includes('/.claude/worktrees/'));
  });

  test('lists files behind a link that leaves the project as link in the dry run, and never writes them', () => {
    const root = project();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-outside-'));
    fs.symlinkSync(outside, path.join(root, '.claude'), process.platform === 'win32' ? 'junction' : 'dir');
    const dry = run(root, '--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /^link \.claude\/workflow\.json \(a link on its way leads to .*outside the project: never written/m);
    assert.match(dry.stdout, /^create AGENTS\.md$/m);
    const r = run(root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^link \.claude\/settings\.json \(not written\)$/m);
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.ok(fs.existsSync(path.join(root, 'AGENTS.md')), 'the files outside the link are written');
    assert.equal(run(root, '--overwrite', '.claude/workflow.json').status, 2, 'a link is never overwritten');
    assert.deepEqual(fs.readdirSync(outside), []);
  });

  test('a link made after the plan stops the run before anything is written', () => {
    const root = project();
    const p = plan(root);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-outside-'));
    fs.symlinkSync(outside, path.join(root, '.claude'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => applyInit(p, { root }), (e) => e instanceof InitError && /outside the project; nothing was written/.test(e.message));
    assert.deepEqual(fs.readdirSync(outside), []);
    for (const f of ['AGENTS.md', 'CLAUDE.md', '.gitignore']) assert.ok(!fs.existsSync(path.join(root, f)), f);
  });

  test('a planned file that is a junction inside the project is a link and is never written through', () => {
    const root = project();
    fs.mkdirSync(path.join(root, 'notes'));
    fs.symlinkSync(path.join(root, 'notes'), path.join(root, 'CLAUDE.md'), 'junction');
    assert.equal(actions(plan(root))['CLAUDE.md'], 'link');
    const r = run(root, '--overwrite', 'CLAUDE.md');
    assert.equal(r.status, 2, r.stdout);
    assert.deepEqual(fs.readdirSync(path.join(root, 'notes')), []);
  });

  test('a link inside the project is kept as it is, not written through (CLAUDE.md pointing to AGENTS.md)', (t) => {
    const root = project();
    fs.writeFileSync(path.join(root, 'AGENTS.md'), 'ours\n');
    try {
      fs.symlinkSync('AGENTS.md', path.join(root, 'CLAUDE.md'), 'file');
    } catch {
      t.skip('this account cannot create file symlinks');
      return;
    }
    assert.equal(actions(plan(root))['CLAUDE.md'], 'link');
    const r = run(root, '--overwrite', 'AGENTS.md');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.lstatSync(path.join(root, 'CLAUDE.md')).isSymbolicLink());
  });

  test('takes the project id from the folder name without its accents, and asks for --project when nothing is left', () => {
    assert.equal(projectId('Żółw App'), 'zolw-app');
    assert.equal(projectId('Café_Øst'), 'cafe-ost');
    assert.equal(projectId('日本'), '');
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-init-')), '日本');
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    assert.throws(() => plan(dir), (e) => e instanceof InitError && e.code === 2 && /--project/.test(e.message));
    assert.equal(plan(dir, { project: 'nihon' }).project, 'nihon');
  });

  test('writes the same bytes for the same preset and folder name (deterministic)', () => {
    const a = project();
    const b = project();
    run(a);
    run(b);
    assert.ok(Object.keys(tree(a)).includes('.claude/workflow.json'), 'the run wrote the config');
    assert.deepEqual(tree(a), tree(b));
  });
});

describe('init never overwrites without being told which file (criterion 27)', () => {
  test('a dry run lists the conflict and writes nothing', () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Ours\n');
    const before = tree(root);
    const r = run(root, '--dry-run');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^conflict AGENTS\.md/m);
    assert.match(r.stdout, /^create \.claude\/workflow\.json/m);
    assert.deepEqual(tree(root), before);
  });

  test('an existing file that differs stays byte for byte as it was, and is reported as kept', () => {
    const root = project();
    fs.mkdirSync(path.join(root, '.claude'));
    fs.writeFileSync(path.join(root, '.claude', 'settings.json'), '{ "permissions": {} }\n');
    const r = run(root);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'), '{ "permissions": {} }\n');
    assert.match(r.stdout, /^kept \.claude\/settings\.json/m);
    assert.ok(fs.existsSync(path.join(root, 'AGENTS.md')), 'the other files are still written');
  });

  test('--overwrite replaces only the file it names', () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Ours\n');
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Ours too\n');
    const r = run(root, '--overwrite', 'AGENTS.md');
    assert.equal(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), /## Principles/);
    assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), '# Ours too\n');
  });

  test('a file with the planned content already is left alone, not a conflict', () => {
    const root = project();
    run(root);
    const p = plan(root);
    for (const f of p.files) assert.equal(f.action, 'same', f.path);
  });

  test('lines appended to a .gitignore with CRLF endings keep CRLF', () => {
    const root = project();
    fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules/\r\n');
    run(root, '--gitignore');
    const text = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    assert.match(text, /# Superflow local state\r\n/);
    assert.doesNotMatch(text, /[^\r]\n/, 'no bare LF line ending');
  });

  test('an existing .gitignore gets only the missing lines, and only with --gitignore', () => {
    const root = project();
    fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules/\n/.claude/state/\n');
    assert.equal(actions(plan(root))['.gitignore'], 'append');
    run(root);
    assert.equal(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), 'node_modules/\n/.claude/state/\n');
    run(root, '--gitignore');
    const text = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    assert.ok(text.startsWith('node_modules/\n/.claude/state/\n'), 'the old lines stay first');
    assert.equal(text.split('\n').filter((l) => l === '/.claude/state/').length, 1, 'no line twice');
    assert.ok(text.includes('/.claude/worktrees/\n'));
  });

  test('--overwrite takes a path with backslashes', () => {
    const root = project();
    write(root, '.claude/workflow.json', '{}\n');
    const r = run(root, '--overwrite', '.claude\\workflow.json');
    assert.equal(r.status, 0, r.stderr);
    assert.notEqual(fs.readFileSync(path.join(root, '.claude', 'workflow.json'), 'utf8'), '{}\n');
  });

  test('a file that differs only in CRLF line endings is the same, not a conflict', () => {
    const root = project();
    run(root);
    for (const f of ['AGENTS.md', 'CLAUDE.md', '.claude/workflow.json']) {
      const abs = path.join(root, f);
      fs.writeFileSync(abs, fs.readFileSync(abs, 'utf8').replace(/\n/g, '\r\n'));
    }
    const a = actions(plan(root));
    for (const f of ['AGENTS.md', 'CLAUDE.md', '.claude/workflow.json']) assert.equal(a[f], 'same', f);
  });

  test('an existing .claude/settings.json gets only the Superflow keys, and only when named', () => {
    const root = project();
    const own = { permissions: { allow: ['Bash(npm test)'] }, enabledPlugins: { 'other@market': true } };
    write(root, '.claude/settings.json', `${JSON.stringify(own)}\n`);
    assert.equal(actions(plan(root))['.claude/settings.json'], 'merge');
    assert.match(run(root, '--dry-run').stdout, /^merge \.claude\/settings\.json \(exists: adds the Superflow marketplace and plugin keys and keeps every other key/m);
    run(root);
    assert.equal(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'), `${JSON.stringify(own)}\n`, 'kept unless named');
    const r = run(root, '--overwrite', '.claude/settings.json');
    assert.equal(r.status, 0, r.stderr);
    const got = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
    assert.deepEqual(got.permissions, own.permissions);
    assert.equal(got.enabledPlugins['other@market'], true);
    assert.equal(got.enabledPlugins['superflow@superflow'], true);
    assert.equal(got.extraKnownMarketplaces.superflow.source.ref, `v${VERSION}`);
    assert.equal(actions(plan(root))['.claude/settings.json'], 'same', 'the keys in place, nothing more to do');
  });

  test('a .claude/settings.json whose Superflow keys hold other values is a conflict, never a merge', () => {
    const root = project();
    const own = { extraKnownMarketplaces: { superflow: { source: { source: 'directory', path: '../superflow' } } }, enabledPlugins: { 'superflow@superflow': false } };
    write(root, '.claude/settings.json', `${JSON.stringify(own)}\n`);
    const f = plan(root).files.find((x) => x.path === '.claude/settings.json');
    assert.equal(f.action, 'conflict');
    assert.match(f.note, /holds other Superflow keys/);
  });

  test('--overwrite on such a conflict pins both Superflow keys and keeps every other key', () => {
    const root = project();
    run(root);
    const pinned = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
    const other = project();
    write(other, '.claude/settings.json', `${JSON.stringify({ enabledPlugins: { 'superflow@superflow': false, 'x@y': true }, permissions: { allow: ['Bash(ls)'] } })}\n`);
    const r = run(other, '--overwrite', '.claude/settings.json');
    assert.equal(r.status, 0, r.stderr);
    const got = JSON.parse(fs.readFileSync(path.join(other, '.claude', 'settings.json'), 'utf8'));
    assert.deepEqual(got.extraKnownMarketplaces, pinned.extraKnownMarketplaces);
    assert.deepEqual(got.enabledPlugins, { 'superflow@superflow': true, 'x@y': true });
    assert.deepEqual(got.permissions, { allow: ['Bash(ls)'] });
  });

  test('a .claude/settings.json saved with a byte order mark still merges', () => {
    const root = project();
    write(root, '.claude/settings.json', `\uFEFF${JSON.stringify({ permissions: { allow: [] } })}\n`);
    assert.equal(actions(plan(root))['.claude/settings.json'], 'merge');
  });

  test('a .claude/settings.json that is not JSON is a conflict', () => {
    const root = project();
    write(root, '.claude/settings.json', '{ not json');
    assert.equal(actions(plan(root))['.claude/settings.json'], 'conflict');
  });

  test('--overwrite of a path init does not write is refused before anything is written', () => {
    const root = project();
    const r = run(root, '--overwrite', 'src/index.ts');
    assert.equal(r.status, 2);
    assert.deepEqual(tree(root), {});
  });
});

describe('init refuses a bad preset', () => {
  test('a preset whose config does not validate writes nothing and names the problem', () => {
    const root = project();
    const r = spawnSync(process.execPath, [SCRIPT, '--preset', path.join(FIXTURES, 'presets', 'invalid.json'), '--templates', templates()], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, /night\.finalPr/);
    assert.deepEqual(tree(root), {});
  });

  test('an unknown preset name exits 2 and lists the presets there are', () => {
    const root = project();
    const r = spawnSync(process.execPath, [SCRIPT, '--preset', 'no-such-preset'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no-such-preset/);
    assert.match(r.stderr, /presets: /);
    assert.deepEqual(tree(root), {});
  });

  test('a preset skill name that leaves the templates folder is refused', () => {
    assert.throws(() => planInit({ root: project(), preset: path.join(FIXTURES, 'presets', 'escape.json'), templatesDir: templates() }), /skill name/);
  });

  test('applyInit writes nothing a plan did not list', () => {
    const root = project();
    const p = plan(root);
    p.files.push({ path: '../outside.txt', action: 'create', content: 'x' });
    assert.throws(() => applyInit(p, { root }), /outside/);
    assert.deepEqual(tree(root), {}, 'nothing is written before the check');
    assert.ok(!fs.existsSync(path.join(root, '..', 'outside.txt')));
  });
});

describe('the init skill (task 4.3)', () => {
  const file = path.join(PLUGIN, 'skills', 'init', 'SKILL.md');
  const skill = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ') : '';
  test('stops on a config that does not validate instead of offering to replace it', () => {
    assert.match(skill, /Exit 1 \(the config does not validate, or holds a removed key\) or 2 \(it cannot be read\): show its lines, point to `MIGRATION\.md` for removed keys, and stop; replacing that config is offered only when the user asks for it/);
  });
  test('explains merge and link, and recommends keeping every existing file', () => {
    assert.match(skill, /`merge`: `\.claude\/settings\.json` exists without the plugin pin; writing it adds the Superflow marketplace and plugin keys and keeps every other key/);
    assert.match(skill, /`link`: the file is a symbolic link or junction, or a link on its way leads outside the project; init never writes it/);
    assert.match(skill, /The recommended answer keeps every existing file \(the settings too\) and adds the ignore lines/);
    assert.match(skill, /Kept without the pin: say that the plugin is not pinned, and show the two keys/);
  });
});

describe('stop messages point to /superflow:init (task 4.3)', () => {
  const SKILLS = path.join(PLUGIN, 'skills');
  for (const name of fs.readdirSync(SKILLS)) {
    const file = path.join(SKILLS, name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('## 0. Load the config first')) continue;
    test(`${name} tells the user to run /superflow:init when the config is missing`, () => {
      const step0 = text.slice(text.indexOf('## 0. Load the config first'), text.indexOf('\n## 1'));
      assert.match(step0.replace(/\s+/g, ' '), /run `\/superflow:init`/i);
      assert.doesNotMatch(step0, /examples\/workflow\.example\.json/);
    });
  }

  test('config.mjs --validate without a config names /superflow:init', () => {
    const root = project();
    const r = spawnSync(process.execPath, [path.join(PLUGIN, 'scripts', 'config.mjs'), '--validate'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 3);
    assert.match(r.stderr, /\/superflow:init/);
    assert.doesNotMatch(r.stderr, /setup skill/);
  });
});

// The project skill templates of task 5.3 (criterion 30): `init` copies them into a project's
// `.claude/skills/`, so each must be a valid skill, hold no client data, and pin every action it
// runs by commit SHA.
const TEMPLATES = path.join(PLUGIN, 'templates');
/** Each template skill and whether it carries the flag (side effects: Claude may not start it). */
const TEMPLATE_SKILLS = { deploy: true, release: true, 'release-stage': true, 'write-tests': false };
/** The write-tests runner fragments init picks from (task 5.4), and the docs each one points to. */
const RUNNERS = {
  'node-test': 'https://nodejs.org/api/test.html',
  vitest: 'https://vitest.dev/',
  playwright: 'https://playwright.dev/',
  cargo: 'https://doc.rust-lang.org/',
};
/** Placeholders init fills (task 5.4), and the two that `gh api` fills itself in a `repos/` path. */
const PLACEHOLDERS = new Set(['project', 'integration', 'work', 'protected', 'runners', 'owner', 'repo']);
/** Hosts a template may name: placeholders under example.com, and the makers' docs. */
const HOSTS = /^(?:(?:[\w-]+\.)*example\.com|nodejs\.org|vitest\.dev|playwright\.dev|doc\.rust-lang\.org|v2\.tauri\.app|coolify\.io|payloadcms\.com|nextjs\.org)$/;

/** Every file under a templates folder that a project receives, relative path to text. */
function templateFiles() {
  const out = {};
  for (const dir of [path.join(TEMPLATES, 'skills'), path.join(TEMPLATES, 'runners'), path.join(PLUGIN, 'presets')]) {
    if (!fs.existsSync(dir)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else out[path.relative(dir === path.join(PLUGIN, 'presets') ? PLUGIN : TEMPLATES, p).replaceAll('\\', '/')] = fs.readFileSync(p, 'utf8');
      }
    };
    walk(dir);
  }
  return out;
}

/** A SKILL.md frontmatter of one-line `key: value` pairs: keys to raw values, or null without one. Throws on any other line or a repeated key. */
function templateFrontmatter(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!block) return null;
  const fields = new Map();
  for (const line of block[1].split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):[ \t]*(\S.*)$/);
    if (!m) throw new Error(`not a one-line key: value: ${JSON.stringify(line)}`);
    if (fields.has(m[1])) throw new Error(`repeated key: ${m[1]}`);
    fields.set(m[1], m[2].trim());
  }
  return fields;
}

/** The `uses:` lines of a workflow text that are not pinned to a full commit SHA with its tag in a comment. */
const unpinned = (text) =>
  [...text.matchAll(/^\s*-?\s*uses:\s*(.+)$/gm)].map((m) => m[1].trim()).filter((u) => !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # \S+/.test(u));

describe('the project skill templates (criterion 30)', () => {
  const files = templateFiles();

  test('the pin, host and name checks catch what they are for', () => {
    assert.deepEqual(unpinned('      - uses: actions/checkout@v4\n      - uses: a/b@0123456789abcdef0123456789abcdef01234567\n'), ['actions/checkout@v4', 'a/b@0123456789abcdef0123456789abcdef01234567']);
    assert.deepEqual(unpinned('      - uses: a/b@0123456789abcdef0123456789abcdef01234567 # v1.2.3\n'), []);
    assert.deepEqual(unpinned('      - uses: a/b@0123456 # v1\n'), ['a/b@0123456 # v1']);
    assert.ok(HOSTS.test('staging.example.com') && HOSTS.test('nodejs.org'));
    assert.ok(!HOSTS.test('example.com.evil.test') && !HOSTS.test('client.pl'));
    assert.ok(denyPattern('acme-shop').test('the Acme Shop site') && denyPattern('acme-shop').test('acmeshop.pl') && denyPattern('acme shop').test('ACME_SHOP'));
    assert.ok(denyPattern('acme-shop').test('myAcmeShops2') && !denyPattern('acme-shop').test('acme and shop'));
    assert.throws(() => templateFrontmatter('---\nname: x\n  more\n---\n'), /one-line/);
    assert.throws(() => templateFrontmatter('---\nname: x\nname: y\n---\n'), /repeated/);
    assert.throws(() => templateFrontmatter('---\nname:\n---\n'), /one-line/);
  });

  for (const [name, flagged] of Object.entries(TEMPLATE_SKILLS)) {
    test(`${name} is a valid project skill whose frontmatter YAML parses`, () => {
      const text = files[`skills/${name}/SKILL.md`];
      assert.ok(text, `templates/skills/${name}/SKILL.md`);
      const fields = templateFrontmatter(text);
      assert.ok(fields, 'frontmatter');
      for (const key of fields.keys()) assert.ok(['name', 'description', 'argument-hint', 'disable-model-invocation'].includes(key), key);
      for (const [key, value] of fields) assert.equal(yamlProblem(value, key), null, `${key}: ${value}`);
      assert.equal(unquote(fields.get('name')), name);
      const description = unquote(fields.get('description') ?? '');
      assert.ok(description.length >= 40 && description.length <= 250, `${description.length} characters`);
      assert.equal(fields.get('disable-model-invocation') === 'true', flagged, 'disable-model-invocation: true exactly for a skill with side effects');
      assert.match(text, /\n# \S/, 'a title');
    });
  }

  test('every placeholder is one init fills or `gh api` fills', () => {
    // Presets hold the config's own placeholders ({files}, {stage}); init fills only skills and runners.
    for (const [rel, text] of Object.entries(files).filter(([rel]) => !rel.startsWith('presets/'))) {
      // Git's `<rev>^{tree}` is not a placeholder.
      for (const m of text.matchAll(/(?<!\^)\{(\w+)\}/g)) assert.ok(PLACEHOLDERS.has(m[1]), `${rel}: {${m[1]}}`);
    }
  });

  test('write-tests holds the common rules and one runner section per runner the project uses', () => {
    const skill = files['skills/write-tests/SKILL.md'];
    assert.match(skill, /^\{runners\}$/m);
    assert.match(skill, /Break the code on purpose once per new test/);
    for (const [runner, docs] of Object.entries(RUNNERS)) {
      const text = files[`runners/${runner}.md`];
      assert.ok(text, `templates/runners/${runner}.md`);
      assert.match(text, /^### \S/, 'starts with its section title');
      assert.ok(text.includes(docs), `${runner}: ${docs}`);
      assert.ok(text.trimEnd().split(/\r?\n/).length <= 15, `${runner} is a short section`);
    }
  });

  test('release pins tauri-action by commit SHA, and every action any template runs is pinned', () => {
    assert.match(files['skills/release/SKILL.md'], /uses: tauri-apps\/tauri-action@[0-9a-f]{40} # action-v\d+\.\d+\.\d+/);
    for (const [rel, text] of Object.entries(files)) assert.deepEqual(unpinned(text), [], rel);
  });

  test('no template names a client: hosts are placeholders or makers\' docs, and no e-mail address', () => {
    for (const [rel, text] of Object.entries(files)) {
      for (const m of text.matchAll(/https?:\/\/([^/\s)>'"`]+)/g)) assert.ok(HOSTS.test(m[1]), `${rel}: ${m[1]}`);
      for (const m of text.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)) assert.ok(/^(?:[\w-]+\.)*example\.com$/.test(m[1]), `${rel}: ${m[0]}`);
    }
  });

  test('no template holds a name from the local deny-list', { skip: denyList() ? false : 'no .local/client-names.txt in this checkout' }, () => {
    const names = denyList();
    assert.ok(names.length, '.local/client-names.txt lists no name');
    for (const [rel, text] of Object.entries(files)) for (const n of names) assert.doesNotMatch(text, denyPattern(n), `${rel}: ${n}`);
  });
});

const PRESETS = ['nextjs-payload', 'rust', 'tauri'];
/** The project skills and test runners each stack needs. */
const PRESET_PARTS = {
  'nextjs-payload': { skills: ['deploy', 'release-stage', 'write-tests'], runners: ['vitest', 'playwright'] },
  rust: { skills: ['release-stage', 'write-tests'], runners: ['cargo'] },
  tauri: { skills: ['release', 'release-stage', 'write-tests'], runners: ['vitest', 'cargo'] },
};
const DEFAULT_REMOVABLE = readJson(path.join(PLUGIN, 'defaults.json')).guard.removableDirs;
const INIT_PLACEHOLDER = /(?<!\^)\{(?:project|integration|work|protected|runners)\}/;
/** The plan for a preset with the plugin's own templates, in an empty project, and its parsed config. */
function presetPlan(name, root = project()) {
  const p = planInit({ root, preset: name });
  return { p, config: JSON.parse(p.files.find((f) => f.path === '.claude/workflow.json').content), preset: readJson(path.join(PLUGIN, 'presets', `${name}.json`)) };
}
/** The commands the gate runs, in order: a step names a command key, or an object step's run does. */
const gateCommands = (config) => config.gate.steps.map((s) => config.commands[typeof s === 'string' ? s : s.run]);

describe('the presets (criterion 27, task 5.4)', () => {
  test('the plugin ships exactly nextjs-payload, rust and tauri, and --list names them', () => {
    assert.deepEqual(presetNames(), PRESETS);
    const r = spawnSync(process.execPath, [SCRIPT, '--list'], { encoding: 'utf8' });
    assert.deepEqual(r.stdout.trim().split(/\r?\n/), PRESETS);
  });

  for (const name of PRESETS) {
    test(`${name}: the config validates, every gate step is a command, and agent worktrees go under .claude/worktrees`, () => {
      const { config, preset } = presetPlan(name);
      assert.equal(preset.name, name);
      assert.ok(preset.description.length >= 40 && preset.description.length <= 160, preset.description);
      assert.deepEqual(validateProject(config), []);
      assert.equal(config.$schema, SCHEMA_URL);
      for (const [i, cmd] of gateCommands(config).entries()) assert.equal(typeof cmd, 'string', `gate step ${i + 1} names a command`);
      assert.equal(config.worktree.root, '.claude/worktrees');
      assert.deepEqual(ignoreLines(config).filter((l) => l === '/.claude/worktrees/'), ['/.claude/worktrees/'], 'one ignore line, not two');
    });

    test(`${name}: init copies the skills it names with every init placeholder filled, and write-tests holds exactly its runners`, () => {
      const { p, preset } = presetPlan(name);
      assert.deepEqual({ skills: preset.skills, runners: preset.runners }, PRESET_PARTS[name]);
      const skills = [...new Set(p.files.filter((f) => f.path.startsWith('.claude/skills/')).map((f) => f.path.split('/')[2]))].sort();
      assert.deepEqual(skills, [...preset.skills].sort());
      for (const s of preset.skills) assert.ok(Object.hasOwn(TEMPLATE_SKILLS, s), s);
      for (const f of p.files.filter((x) => x.path.startsWith('.claude/skills/'))) {
        assert.doesNotMatch(f.content, INIT_PLACEHOLDER, f.path);
      }
      const writeTests = p.files.find((f) => f.path === '.claude/skills/write-tests/SKILL.md').content;
      for (const r of Object.keys(RUNNERS)) {
        const title = fs.readFileSync(path.join(TEMPLATES, 'runners', `${r}.md`), 'utf8').split(/\r?\n/)[0];
        assert.equal(writeTests.includes(title), preset.runners.includes(r), `${r}: ${title}`);
      }
    });
  }

  // One file per class that can change the build, the toolchain, runtime config, permissions,
  // generated code or migrations (the scope in the PR), and files outside every class.
  const COMMON_RISK = ['.claude/workflow.json', '.claude/settings.json', '.claude/skills/deploy/SKILL.md', '.github/workflows/ci.yml', '.gitattributes', '.gitmodules', '.husky/pre-commit', '.env.example'];
  const RUST_RISK = ['Cargo.toml', 'crates/core/Cargo.toml', 'Cargo.lock', 'build.rs', 'crates/core/build.rs', 'rust-toolchain', 'rust-toolchain.toml', '.cargo/config.toml', 'crates/core/.cargo/config.toml', 'clippy.toml', '.clippy.toml', 'deny.toml'];
  const RISK_SWEEP = {
    'nextjs-payload': {
      risk: [...COMMON_RISK, 'Dockerfile', 'docker/Dockerfile.prod', 'docker-compose.yml', 'compose.yaml', 'nixpacks.toml', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.nvmrc', '.node-version', 'tsconfig.json', 'eslint.config.mjs', '.eslintrc.json', 'vitest.config.ts', 'playwright.config.ts', 'next.config.mjs', 'middleware.ts', 'src/middleware.ts', 'proxy.ts', 'src/proxy.ts', 'instrumentation.ts', 'src/instrumentation-client.ts', 'src/app/api/health/route.ts', 'src/app/api/_lib/auth.ts', 'src/app/(frontend)/feed/route.ts', 'src/app/(payload)/admin/[[...segments]]/page.tsx', 'src/payload.config.ts', 'src/access/isAdmin.ts', 'src/collections/Users.ts', 'src/globals/Header.ts', 'src/fields/slug.ts', 'src/blocks/Hero.ts', 'src/hooks/revalidate.ts', 'src/endpoints/export.ts', 'src/migrations/20250101_120000.ts'],
      plain: ['src/components/Button.tsx', 'src/app/(frontend)/page.tsx', 'README.md', 'tailwind.config.ts'],
    },
    rust: {
      risk: [...COMMON_RISK, ...RUST_RISK, 'Dockerfile', 'docker-compose.yml', 'nixpacks.toml', 'migrations/20250101120000_init.sql', 'migrations/2025-01-01-120000_init/up.sql', 'crates/db/migrations/20250101120000_init.sql'],
      plain: ['src/lib.rs', 'src/parse.rs', 'tests/parse.rs', 'README.md', 'rustfmt.toml'],
    },
    tauri: {
      risk: [...COMMON_RISK, ...RUST_RISK.map((f) => (f.startsWith('crates/') ? f.replace('crates/core/', 'src-tauri/') : f)), 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src-tauri/build.rs', 'src-tauri/.cargo/config.toml', 'package.json', 'package-lock.json', '.npmrc', '.nvmrc', 'tsconfig.json', 'eslint.config.js', 'vitest.config.ts', 'vite.config.ts', 'src-tauri/tauri.conf.json', 'src-tauri/tauri.conf.json5', 'src-tauri/tauri.windows.conf.json', 'src-tauri/Tauri.toml', 'src-tauri/Tauri.macos.toml', 'src-tauri/capabilities/default.json', 'src-tauri/permissions/fs.toml', 'src-tauri/Info.plist', 'src-tauri/Entitlements.plist', 'src-tauri/app.entitlements', 'src-tauri/windows/hooks.nsh', 'src-tauri/wix/main.wxs', 'src-tauri/nsis/installer.nsi', 'src-tauri/gen/android/app/src/main/AndroidManifest.xml', 'src-tauri/gen/apple/project.yml', 'src-tauri/src/lib.rs', 'src-tauri/src/main.rs', 'src-tauri/src/commands.rs', 'src-tauri/src/commands/files.rs', 'src-tauri/migrations/0001_init.sql'],
      plain: ['src/App.tsx', 'src/main.ts', 'index.html', 'src-tauri/src/util/format.rs', 'src-tauri/icons/icon.png', 'README.md'],
    },
  };

  for (const [name, { risk, plain }] of Object.entries(RISK_SWEEP)) {
    test(`${name}: every file class in the risk scope is a risk path, and ordinary code is not`, () => {
      const { config } = presetPlan(name);
      const root = project();
      for (const f of risk) assert.ok(anyGlob(config.riskPaths.globs, f, { root }), `${name}: ${f} is a risk path`);
      for (const f of plain) assert.ok(!anyGlob(config.riskPaths.globs, f, { root }), `${name}: ${f} is not`);
    });
  }

  test('the presets agree on the classes they share: the common files everywhere, and the Rust build in rust and tauri', () => {
    const globs = Object.fromEntries(PRESETS.map((n) => [n, presetPlan(n).config.riskPaths.globs]));
    const common = ['.claude/**', '.github/**', '.gitattributes', '.gitmodules', '.husky/**', '.env.example'];
    for (const n of PRESETS) for (const g of common) assert.ok(globs[n].includes(g), `${n}: ${g}`);
    const rustBuild = globs.rust.filter((g) => /Cargo|build\.rs|rust-toolchain|\.cargo|clippy|deny\.toml|migrations/.test(g));
    assert.ok(rustBuild.length >= 10, rustBuild.join(' '));
    for (const g of rustBuild) assert.ok(globs.tauri.includes(g), `tauri: ${g}`);
    const nodeTools = ['package.json', '.npmrc', '.nvmrc', '.node-version', 'tsconfig*.json', 'eslint.config.*', '.eslintrc*', 'vitest.config.*'];
    for (const n of ['nextjs-payload', 'tauri']) for (const g of nodeTools) assert.ok(globs[n].includes(g), `${n}: ${g}`);
    const containers = ['**/Dockerfile*', '**/docker-compose*.y*ml', '**/compose*.y*ml', 'nixpacks.toml'];
    for (const n of ['nextjs-payload', 'rust']) for (const g of containers) assert.ok(globs[n].includes(g), `${n}: ${g}`);
  });

  test('migrations stay immutable once merged and generated files are never hand-edited, in each preset that has them', () => {
    const root = project();
    const rust = presetPlan('rust').config;
    for (const f of ['migrations/20250101120000_init.sql', 'migrations/2025-01-01-120000_init/up.sql', 'crates/db/migrations/20250101120000_init.sql']) assert.ok(anyGlob(rust.guard.immutableOnceMerged, f, { root }), f);
    const tauri = presetPlan('tauri').config;
    assert.ok(anyGlob(tauri.guard.immutableOnceMerged, 'src-tauri/migrations/0001_init.sql', { root }));
    assert.ok(anyGlob(tauri.guard.generated, 'src-tauri/gen/schemas/desktop-schema.json', { root }));
    assert.ok(!anyGlob(tauri.guard.generated, 'src-tauri/gen/android/app/build.gradle.kts', { root }), 'the mobile projects are edited by hand');
  });

  test('rust and tauri run rustfmt, Clippy with warnings denied and cargo test, locked, and may delete target', () => {
    for (const name of ['rust', 'tauri']) {
      const { config } = presetPlan(name);
      const cargo = gateCommands(config).filter((c) => c.startsWith('cargo '));
      assert.equal(cargo.length, 3, name);
      assert.match(cargo[0], /^cargo fmt .*--check/, name);
      assert.match(cargo[1], /^cargo clippy .*--all-targets .*--locked .*-- -D warnings$/, name);
      assert.match(cargo[2], /^cargo test .*--locked/, name);
      for (const c of Object.values(config.commands).filter((c) => /^cargo (?:clippy|test|build|doc)\b/.test(c ?? ''))) assert.match(c, /--locked/, `${name}: ${c}`);
      for (const d of [...DEFAULT_REMOVABLE, 'target']) assert.ok(config.guard.removableDirs.includes(d), `${name}: ${d}`);
    }
  });

  test('tauri builds the frontend before Clippy, since src-tauri compiles against it, and points Cargo at src-tauri', () => {
    const { config } = presetPlan('tauri');
    const cmds = gateCommands(config);
    assert.ok(cmds.indexOf('npm run build') < cmds.findIndex((c) => c.startsWith('cargo clippy')));
    for (const c of cmds.filter((c) => c.startsWith('cargo '))) assert.match(c, /--manifest-path src-tauri\/Cargo\.toml/);
  });

  test('tauri fails on a missing frontend test or lint script, and treats capabilities and permissions as risk', () => {
    const { config } = presetPlan('tauri');
    for (const key of ['lint', 'test']) assert.doesNotMatch(config.commands[key], /--if-present/, key);
    const root = project();
    for (const f of ['src-tauri/capabilities/default.json', 'src-tauri/permissions/fs.toml', 'src-tauri/tauri.conf.json', 'src-tauri/tauri.conf.json5', 'src-tauri/tauri.macos.conf.json', 'src-tauri/tauri.linux.conf.json5', 'src-tauri/Tauri.toml', 'src-tauri/Tauri.windows.toml', 'src-tauri/src/lib.rs', 'src-tauri/src/commands/files.rs']) assert.ok(anyGlob(config.riskPaths.globs, f, { root }), f);
    assert.ok(!anyGlob(config.riskPaths.globs, 'src-tauri/src/util/format.rs', { root }), 'a helper module is not a risk path by itself');
    const patterns = config.riskPaths.contentPatterns.map((p) => new RegExp(p));
    for (const line of ['#[tauri::command]', '#[tauri::command(rename_all = "snake_case")]', '.invoke_handler(tauri::generate_handler![greet, read_file])']) assert.ok(patterns.some((re) => re.test(line)), line);
    assert.ok(anyGlob(config.stopCheck.codeGlobs, 'src-tauri/src/lib.rs', { root }));
    assert.ok(config.stopCheck.commands.every((c) => /--check/.test(c)));
  });

  test('rust checks formatting at stop without rewriting files', () => {
    const { config } = presetPlan('rust');
    assert.ok(config.stopCheck.commands.length && config.stopCheck.commands.every((c) => /^cargo fmt .*--check/.test(c)));
    assert.ok(anyGlob(config.stopCheck.codeGlobs, 'crates/a/src/lib.rs', { root: project() }));
  });

  test('nextjs-payload deploys with Coolify, runs e2e from T2, and recommends the Payload plugin on its 3.x branch', () => {
    const { p, config, preset } = presetPlan('nextjs-payload');
    assert.ok(preset.skills.includes('deploy') && preset.skills.includes('release-stage'));
    const e2e = config.gate.steps.find((s) => typeof s === 'object' && s.run === 'e2e');
    assert.equal(e2e.minTier, 'T2');
    assert.deepEqual(e2e.env, { CI: '1' }, 'Playwright never reuses a dev server another checkout started');
    for (const name of ['typecheck', 'build', 'e2e']) {
      assert.deepEqual(config.gate.steps.find((s) => typeof s === 'object' && s.run === name).locks, ['next-output'], name);
    }
    assert.match(config.commands.typecheck, /^pnpm exec next typegen && pnpm exec tsc --noEmit$/, 'route types exist in a fresh worktree');
    const root = project();
    for (const f of ['src/payload-types.ts', 'src/app/(payload)/admin/importMap.js']) assert.ok(anyGlob(config.guard.generated, f, { root }), f);
    for (const f of ['src/migrations/20250101_120000.ts', 'src/migrations/20250101_120000_add_slug.json']) assert.ok(anyGlob(config.guard.immutableOnceMerged, f, { root }), f);
    assert.ok(!anyGlob(config.guard.immutableOnceMerged, 'src/migrations/index.ts', { root }), 'the migration registry stays editable');
    for (const f of ['src/fields/slug.ts', 'src/blocks/hero.ts', 'src/proxy.ts', 'next.config.mjs']) assert.ok(anyGlob(config.riskPaths.globs, f, { root }), f);
    assert.equal(p.recommend.length, 1);
    assert.match(p.recommend[0], /payloadcms\/payload#3\.x/);
    assert.match(p.recommend[0], /payload@payload-marketplace/);
  });

  test('a runner the templates lack, a runner name that leaves the folder, and a {runners} skill with no runners are refused', () => {
    const base = { name: 'x', config: { branches: { integration: 'dev', protected: ['main'] }, commands: { test: 'npm test' }, gate: { steps: ['test'] } } };
    const root = project();
    assert.throws(() => planInit({ root, preset: { ...base, skills: ['write-tests'], runners: ['jest'] } }), (e) => e instanceof InitError && /runner "jest" has no section/.test(e.message));
    assert.throws(() => planInit({ root, preset: { ...base, runners: ['../skills'] } }), (e) => e instanceof InitError && /lowercase/.test(e.message));
    assert.throws(() => planInit({ root, preset: { ...base, skills: ['write-tests'] } }), (e) => e instanceof InitError && /needs runner sections/.test(e.message));
  });

  test('init fills Markdown only: another file of a skill template is copied as it is', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-templates-'));
    for (const f of ['agents.md', 'claude.md']) fs.copyFileSync(path.join(TEMPLATES, f), path.join(dir, f));
    write(dir, 'skills/notes/SKILL.md', '# {project} on {integration}\n');
    write(dir, 'skills/notes/scripts/run.sh', 'echo {project} {integration}\n');
    const preset = { name: 'x', config: { branches: { integration: 'dev', protected: ['main'] }, commands: { test: 'npm test' }, gate: { steps: ['test'] } }, skills: ['notes'] };
    const files = Object.fromEntries(planInit({ root: project(), preset, templatesDir: dir }).files.map((f) => [f.path, f.content]));
    assert.equal(files['.claude/skills/notes/SKILL.md'], '# demo-app on dev\n');
    assert.equal(files['.claude/skills/notes/scripts/run.sh'], 'echo {project} {integration}\n');
  });

  test('the runner sections take the line endings of the skill they go into', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-templates-'));
    for (const f of ['agents.md', 'claude.md']) fs.copyFileSync(path.join(TEMPLATES, f), path.join(dir, f));
    write(dir, 'skills/write-tests/SKILL.md', '---\r\nname: write-tests\r\n---\r\n\r\n# Tests\r\n\r\n{runners}\r\n');
    write(dir, 'runners/one.md', '### One\n\nFirst.\n');
    write(dir, 'runners/two.md', '### Two\n');
    const preset = { name: 'x', config: { branches: { integration: 'dev', protected: ['main'] }, commands: { test: 'npm test' }, gate: { steps: ['test'] } }, skills: ['write-tests'], runners: ['one', 'two'] };
    const text = planInit({ root: project(), preset, templatesDir: dir }).files.find((f) => f.path === '.claude/skills/write-tests/SKILL.md').content;
    assert.equal(text, '---\r\nname: write-tests\r\n---\r\n\r\n# Tests\r\n\r\n### One\r\n\r\nFirst.\r\n\r\n### Two\r\n');
  });
});

describe('init recommends the official Slint plugin for a Slint project (criterion 27, task 5.4)', () => {
  test('finds a .slint file or a slint dependency within three folders, and nothing else', () => {
    const cases = [
      [{}, false],
      [{ 'ui/app.slint': 'export component App {}' }, true],
      [{ 'Cargo.toml': '[dependencies]\nslint = "1.9"\n' }, true],
      [{ 'src-tauri/Cargo.toml': '[dependencies.slint]\nversion = "1.9"\n' }, true],
      [{ 'Cargo.toml': '[dependencies]\nserde = "1"\n# slint later\n' }, false],
      [{ 'node_modules/x/ui.slint': '' }, false],
      [{ 'target/x/ui.slint': '' }, false],
      [{ 'dist/ui.slint': '' }, false],
      [{ 'build/ui.slint': '' }, false],
      [{ 'Cargo.toml': '[target.x86_64-pc-windows-msvc.dependencies.slint]\nversion = "1.9"\n' }, true],
      [{ 'Cargo.toml': "[target.'cfg(unix)'.dependencies.slint]\nversion = \"1.9\"\n" }, true],
      [{ 'Cargo.toml': '[target."cfg(windows)".dependencies.slint]\nversion = "1.9"\n' }, true],
      [{ 'Cargo.toml': '[dev-dependencies.slint]\nversion = "1.9"\n' }, false],
      [{ 'Cargo.toml': '[workspace.dependencies.slint]\nversion = "1.9"\n' }, true],
      [{ 'crates/ui/Cargo.toml': '[dependencies]\nslint.workspace = true\n' }, true],
      [{ 'Cargo.toml': '[dependencies]\nslint-build = "1.9"\n' }, false],
      [{ '.hidden/ui.slint': '' }, false],
      [{ 'a/b/c/d/ui.slint': '' }, false],
      [{ 'a/b/c/ui.slint': '' }, true],
    ];
    for (const [files, expected] of cases) {
      const root = project();
      for (const [rel, text] of Object.entries(files)) write(root, rel, text);
      assert.equal(usesSlint(root), expected, JSON.stringify(Object.keys(files)));
    }
  });

  test('does not follow a link out of the project', () => {
    const outside = project();
    write(outside, 'ui/app.slint', '');
    const root = project();
    fs.symlinkSync(path.join(outside, 'ui'), path.join(root, 'ui'), 'junction');
    assert.equal(usesSlint(root), false);
  });

  test('the dry run prints the Slint line with its warnings for a Slint project, and none otherwise', () => {
    const root = project();
    write(root, 'Cargo.toml', '[package]\nname = "demo"\n\n[dependencies]\nslint = "1.9"\n');
    const out = spawnSync(process.execPath, [SCRIPT, '--preset', 'rust', '--dry-run'], { cwd: root, encoding: 'utf8' }).stdout;
    assert.ok(out.split(/\r?\n/).includes(`recommend ${SLINT_RECOMMEND}`));
    assert.match(SLINT_RECOMMEND, /\/plugin marketplace add slint-ui\/ai-plugins/);
    assert.match(SLINT_RECOMMEND, /\/plugin install slint@slint/);
    assert.match(SLINT_RECOMMEND, /MCP server/);
    assert.match(SLINT_RECOMMEND, /attribution/);
    assert.match(SLINT_RECOMMEND, /embedded/);
    const plain = spawnSync(process.execPath, [SCRIPT, '--preset', 'rust', '--dry-run'], { cwd: project(), encoding: 'utf8' }).stdout;
    assert.doesNotMatch(plain, /^recommend /m);
    assert.deepEqual(fs.readdirSync(root).sort(), ['.git', 'Cargo.toml'], 'a dry run writes nothing');
  });

  test('the init skill passes each recommend line on and installs none', () => {
    const skill = fs.readFileSync(path.join(PLUGIN, 'skills', 'init', 'SKILL.md'), 'utf8');
    assert.match(skill, /`recommend`: a plugin the preset suggests/);
    assert.match(skill, /Slint plugin, which init names when it finds a `\.slint` file or a `slint`/);
    assert.match(skill, /never install one/);
  });
});
