// Naming guarantees of the 1.0 rename: manifests, skill and agent names, references, and no old
// plugin name outside the files allowed to keep it (spec criteria 1 and 2).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RENAMED_SKILLS as LEGACY_RENAMED_SKILLS } from '../scripts/lib/legacy.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(PLUGIN, '..', '..');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The `name` field of a markdown file's frontmatter, or null. */
function frontmatterName(file) {
  const block = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const name = block && block[1].match(/^name:\s*(.+?)\s*$/m);
  return name ? name[1] : null;
}

// Decision D1: every 0.5 skill and its 1.0 name.
const RENAMED_SKILLS = {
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
};
const AGENTS = ['dep-researcher', 'explorer', 'implementer', 'planner', 'quick-fixer', 'reviewer'];

// Criterion 2 and decisions D7, N3: the only tracked files that may carry the old plugin name.
const OLD_NAME = /dev[-_]?kit/i;
const KEEPS_OLD_NAME = ['CHANGELOG.md', 'MIGRATION.md', 'plugins/superflow/scripts/lib/legacy.mjs', 'specs/superflow-1.0.md', 'docs/handoff-1.0.md'];
const mayKeepOldName = (file) => KEEPS_OLD_NAME.includes(file) || file.startsWith('docs/research/');

const skillDirs = () =>
  fs.readdirSync(path.join(PLUGIN, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

/** Tracked files that exist in the working tree, as repository-relative paths with forward slashes. */
function trackedFiles() {
  const out = execFileSync('git', ['-C', REPO, 'ls-files', '-z'], { encoding: 'utf8' });
  return out.split('\0').filter((f) => f && fs.existsSync(path.join(REPO, f)));
}

describe('manifests', () => {
  test('the marketplace is superflow and lists plugin superflow 1.0.0 from plugins/superflow', () => {
    const market = readJson(path.join(REPO, '.claude-plugin', 'marketplace.json'));
    assert.equal(market.name, 'superflow');
    assert.equal(market.metadata.version, '1.0.0');
    assert.equal(market.plugins.length, 1);
    assert.equal(market.plugins[0].name, 'superflow');
    assert.equal(market.plugins[0].source, './plugins/superflow');
    assert.equal(market.plugins[0].version, '1.0.0');
  });

  test('the plugin manifest names superflow 1.0.0 and the superflow repository', () => {
    const plugin = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json'));
    assert.equal(plugin.name, 'superflow');
    assert.equal(plugin.version, '1.0.0');
    assert.equal(plugin.homepage, 'https://github.com/czekanskyy/superflow');
    assert.equal(plugin.repository, 'https://github.com/czekanskyy/superflow');
  });

  test('the plugin needs Claude Code 2.1.329 or later (D13)', () => {
    const plugin = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json'));
    assert.deepEqual(plugin.engines, { 'claude-code': '>=2.1.329' });
  });
});

describe('skills and agents', () => {
  for (const [oldName, newName] of Object.entries(RENAMED_SKILLS)) {
    test(`${oldName} is now the skill ${newName}`, () => {
      const file = path.join(PLUGIN, 'skills', newName, 'SKILL.md');
      assert.ok(fs.existsSync(file), `missing skills/${newName}/SKILL.md`);
      assert.equal(frontmatterName(file), newName);
      assert.ok(!fs.existsSync(path.join(PLUGIN, 'skills', oldName)), `skills/${oldName} still exists`);
    });
  }

  test('the legacy module lists the same renames, for the migration guide', () => {
    assert.deepEqual(LEGACY_RENAMED_SKILLS, RENAMED_SKILLS);
  });

  test('every skill folder holds a SKILL.md whose name is the folder name', () => {
    for (const dir of skillDirs()) assert.equal(frontmatterName(path.join(PLUGIN, 'skills', dir, 'SKILL.md')), dir, dir);
  });

  test('the six agents keep their names', () => {
    const files = fs.readdirSync(path.join(PLUGIN, 'agents')).filter((f) => f.endsWith('.md'));
    assert.deepEqual(files.map((f) => f.slice(0, -3)).sort(), [...AGENTS].sort());
    for (const agent of AGENTS) assert.equal(frontmatterName(path.join(PLUGIN, 'agents', `${agent}.md`)), agent);
  });

  test('every superflow:<name> reference in a tracked file names an existing skill or agent', () => {
    const known = new Set([...skillDirs(), ...AGENTS]);
    const broken = [];
    for (const file of trackedFiles().filter((f) => !mayKeepOldName(f))) {
      const text = fs.readFileSync(path.join(REPO, file), 'utf8');
      for (const m of text.matchAll(/(?<![\w.-])\/?superflow:([a-z][a-z0-9-]*)/g)) {
        if (!known.has(m[1])) broken.push(`${file}: ${m[0]}`);
      }
    }
    assert.deepEqual(broken, []);
  });
});

describe('old plugin name', () => {
  test('the pattern catches every spelling and case', () => {
    // Built from parts so this file does not carry the name it looks for.
    for (const sep of ['-', '_', '']) {
      for (const s of [`dev${sep}kit`, `Dev${sep}Kit`, `DEV${sep}KIT_NIGHT_LOCK_WAIT_MS`]) assert.match(s, OLD_NAME, s);
    }
    assert.doesNotMatch('dev kit', OLD_NAME);
  });

  test('no tracked file outside the allow-list carries it in its path', () => {
    assert.deepEqual(trackedFiles().filter((f) => OLD_NAME.test(f) && !mayKeepOldName(f)), []);
  });

  test('no tracked file outside the allow-list carries it in its content', () => {
    const hits = [];
    for (const file of trackedFiles().filter((f) => !mayKeepOldName(f))) {
      const lines = fs.readFileSync(path.join(REPO, file), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (OLD_NAME.test(line)) hits.push(`${file}:${i + 1}`);
      });
    }
    assert.deepEqual(hits, []);
  });

  test('only the changelog, the migration guide, the legacy module and the planning records may keep it', () => {
    const allowed = ['CHANGELOG.md', 'MIGRATION.md', 'plugins/superflow/scripts/lib/legacy.mjs', 'docs/research/superflow-1.0.md', 'specs/superflow-1.0.md', 'docs/handoff-1.0.md'];
    for (const file of allowed) assert.ok(mayKeepOldName(file), file);
    const refused = ['README.md', 'docs/other.md', 'specs/other.md', 'plugins/superflow/MIGRATION.md', 'plugins/superflow/scripts/lib/night.mjs', 'plugins/superflow/scripts/gate.mjs'];
    for (const file of refused) assert.ok(!mayKeepOldName(file), file);
  });
});
