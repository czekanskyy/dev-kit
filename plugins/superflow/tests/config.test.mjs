import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateAgainst, validateProject } from '../scripts/config.mjs';
import * as configLib from '../scripts/lib/config.mjs';
import { commandFor, findRepoRoot, globMatch, loadConfig, mergeConfig, normalizePath, readJson, DEFAULTS_FILE, SCHEMA_FILE } from '../scripts/lib/config.mjs';
import { PROJECT, configFor, fakeRepo } from './helpers.mjs';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');

describe('mergeConfig', () => {
  const defaults = readJson(DEFAULTS_FILE);
  const merged = mergeConfig(defaults, {
    guard: { secrets: ['x/**'], removableDirs: ['out'], denyCommands: ['a'], askCommands: ['b'] },
    commit: { forbid: ['c'] },
    pullRequest: { sections: ['Only'] },
    models: { writer: { model: 'sonnet' } },
  });
  test('concatenates guard.secrets', () => {
    assert.ok(merged.guard.secrets.includes('**/.env'));
    assert.equal(merged.guard.secrets.at(-1), 'x/**');
  });
  test('concatenates denyCommands, askCommands, commit.forbid', () => {
    assert.deepEqual(merged.guard.denyCommands, ['a']);
    assert.deepEqual(merged.guard.askCommands, ['b']);
    assert.deepEqual(merged.commit.forbid, ['c']);
  });
  test('replaces other arrays', () => {
    assert.deepEqual(merged.guard.removableDirs, ['out']);
    assert.deepEqual(merged.pullRequest.sections, ['Only']);
  });
  test('deep merges objects and keeps siblings', () => {
    assert.equal(merged.models.writer.model, 'sonnet');
    assert.equal(merged.models.reviewer.model, 'opus');
    assert.equal(merged.commit.forbidEmDash, true);
  });
  test('does not mutate defaults', () => assert.equal(defaults.guard.removableDirs.includes('node_modules'), true));
});

describe('loadConfig', () => {
  test('missing project file gives defaults and configured:false', () => {
    const root = fakeRepo();
    const c = loadConfig(path.join(root));
    assert.equal(c.configured, false);
    assert.equal(c.gate.statusContext, 'local-gate');
    assert.equal(c.branches.protected, undefined);
  });
  test('reads .claude/workflow.json from the repo root', () => {
    const root = fakeRepo();
    fs.mkdirSync(path.join(root, '.claude'));
    fs.mkdirSync(path.join(root, 'sub', 'deep'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'workflow.json'), JSON.stringify(PROJECT));
    const c = loadConfig(path.join(root, 'sub', 'deep'));
    assert.equal(c.configured, true);
    assert.equal(c.branches.integration, 'dev');
    assert.equal(c.branches.remote, 'origin');
    assert.ok(c.guard.secrets.includes('config/credentials.json'));
    assert.ok(c.guard.secrets.includes('**/.env'));
  });
  test('findRepoRoot accepts a .git file (worktree)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-wt-'));
    fs.writeFileSync(path.join(dir, '.git'), 'gitdir: /elsewhere\n');
    fs.mkdirSync(path.join(dir, 'a'));
    assert.equal(findRepoRoot(path.join(dir, 'a')), dir);
  });
});

describe('commandFor', () => {
  const c = { commands: { lint: 'pnpm lint', build: null } };
  test('named command', () => assert.equal(commandFor('lint', c), 'pnpm lint'));
  test('null command', () => assert.equal(commandFor('build', c), null));
  test('shell fallback', () => assert.equal(commandFor('pnpm check:docs', c), 'pnpm check:docs'));
});

describe('globMatch', () => {
  const root = path.join(os.tmpdir(), 'superflow-glob-root');
  const m = (p, f) => globMatch(p, f, { root });
  test('** matches any depth', () => {
    assert.ok(m('src/migrations/**', 'src/migrations/2024/001.ts'));
    assert.ok(m('**/.env', '.env'));
    assert.ok(m('**/.env', 'apps/web/.env'));
    assert.ok(!m('**/.env', '.env.example'));
  });
  test('* stays within a segment', () => {
    assert.ok(m('src/*.ts', 'src/a.ts'));
    assert.ok(!m('src/*.ts', 'src/x/a.ts'));
  });
  test('? and braces', () => {
    assert.ok(m('file?.txt', 'file1.txt'));
    assert.ok(m('src/**/*.{ts,tsx}', 'src/a/b.tsx'));
    assert.ok(!m('src/**/*.{ts,tsx}', 'src/a/b.js'));
  });
  test('absolute paths inside the root are made relative', () => {
    assert.ok(m('src/**', path.join(root, 'src', 'a.ts')));
  });
  test('backslashes are normalised', () => assert.ok(m('src/**/*.ts', 'src\\a\\b.ts')));
  test('~ expands to the home dir', () => {
    assert.ok(m('~/.ssh/**', path.join(os.homedir(), '.ssh', 'id_rsa')));
    assert.ok(!m('~/.ssh/**', path.join(root, '.ssh', 'id_rsa')));
  });
  test('slashless patterns match basenames', () => assert.ok(m('*.pem', 'deep/dir/server.pem')));
  test('** patterns match outside the root', () => assert.ok(m('**/*.key', path.join(os.homedir(), 'elsewhere', 'a.key'))));
  if (process.platform === 'win32') {
    test('Windows drive letters are case-insensitive and /c/ paths work', () => {
      assert.equal(normalizePath('C:\\Users\\X'), 'c:/Users/X');
      assert.equal(normalizePath('/c/Users/X'), 'c:/Users/X');
      assert.ok(globMatch('C:/Users/**', 'c:\\users\\x\\a.txt'));
    });
  }
  test('UNC prefixes keep their double slash', () => {
    assert.equal(normalizePath('\\\\server\\share\\dir\\a.txt'), '//server/share/dir/a.txt');
    assert.equal(normalizePath('//server/share//dir/'), '//server/share/dir');
    assert.ok(globMatch('**/.env', '\\\\server\\share\\app\\.env'));
  });
});

describe('validator and CLI', () => {
  test('a valid project passes', () => assert.deepEqual(validateProject(PROJECT), []));
  test('missing required and unknown keys are reported', () => {
    const problems = validateProject({ project: 'x', branches: { integration: 'dev' }, extra: 1, gate: { steps: [{ when: [] }] } });
    assert.ok(problems.some((p) => p.includes('commands: required')));
    assert.ok(problems.some((p) => p.includes('branches.protected: required')));
    assert.ok(problems.some((p) => p.includes('extra: unknown key')));
    assert.ok(problems.some((p) => p.includes('gate.steps[0]')));
  });
  test('night: accepts a full block', () => {
    const night = { branch: 'nightly/{date}', target: 'release', finalPr: 'draft', tiers: ['T0', 'T1'], rules: 'docs/night.md', maxRunHours: 8 };
    assert.deepEqual(validateProject({ ...PROJECT, night }), []);
  });
  test('night: a config without the key validates and gets the defaults', () => {
    assert.deepEqual(validateProject(PROJECT), []);
    assert.equal(PROJECT.night, undefined);
    const merged = mergeConfig(readJson(DEFAULTS_FILE), PROJECT);
    assert.deepEqual(merged.night, { branch: 'night/{date}', finalPr: 'ready', tiers: ['T0', 'T1', 'T2', 'T3'], maxRunHours: 12 });
  });
  test('night: rejects an unknown subkey and maxRunHours 0', () => {
    assert.ok(validateProject({ ...PROJECT, night: { extra: 1 } }).some((p) => p.includes('night.extra: unknown key')));
    assert.ok(validateProject({ ...PROJECT, night: { maxRunHours: 0 } }).some((p) => p.includes('night.maxRunHours')));
  });
  test('CLI exits 3 without a project file and still prints defaults', () => {
    const root = fakeRepo();
    const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'config.mjs')], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 3);
    assert.equal(JSON.parse(r.stdout).configured, false);
  });
  test('CLI prints one value and exits 0 when configured', () => {
    const root = fakeRepo();
    fs.mkdirSync(path.join(root, '.claude'));
    fs.writeFileSync(path.join(root, '.claude', 'workflow.json'), JSON.stringify(PROJECT));
    const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'config.mjs'), 'branches.integration'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout), 'dev');
    const v = spawnSync(process.execPath, [path.join(SCRIPTS, 'config.mjs'), '--validate'], { cwd: root, encoding: 'utf8' });
    assert.equal(v.status, 0, v.stdout + v.stderr);
  });
});

/** A temp repo whose .claude/workflow.json is `project`; returns its root. */
function repoWith(project) {
  const root = fakeRepo();
  fs.mkdirSync(path.join(root, '.claude'));
  fs.writeFileSync(path.join(root, '.claude', 'workflow.json'), JSON.stringify(project));
  return root;
}

function configCli(root, ...args) {
  return spawnSync(process.execPath, [path.join(SCRIPTS, 'config.mjs'), ...args], { cwd: root, encoding: 'utf8' });
}

describe('night config keys (criterion 15)', () => {
  test('a project without a night block gets branch night/{date}, a ready final PR and all four tiers', () => {
    const c = configFor(fakeRepo(), PROJECT);
    assert.equal(c.night.branch, 'night/{date}');
    assert.equal(c.night.finalPr, 'ready');
    assert.deepEqual(c.night.tiers, ['T0', 'T1', 'T2', 'T3']);
    assert.equal(c.night.maxRunHours, 12);
    assert.equal(c.night.rules, undefined);
  });
  test('night.target defaults to branches.integration', () => {
    assert.equal(configFor(fakeRepo(), PROJECT).night.target, 'dev');
  });
  test('an explicit night.target wins over branches.integration', () => {
    assert.equal(configFor(fakeRepo(), { ...PROJECT, night: { target: 'release' } }).night.target, 'release');
  });
  test('an empty night.target falls back to branches.integration', () => {
    assert.equal(configFor(fakeRepo(), { ...PROJECT, night: { target: '' } }).night.target, 'dev');
  });
  test('with neither night.target nor branches.integration the merged config has no night.target', () => {
    const project = { ...PROJECT, branches: { protected: ['main'] } };
    assert.equal(configFor(fakeRepo(), project).night.target, undefined);
  });
  test('with neither set, `config.mjs night.target` exits 1 and names the key', () => {
    const r = configCli(repoWith({ ...PROJECT, branches: { protected: ['main'] } }), 'night.target');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /night\.target/);
  });
  test('`config.mjs night.target` prints the integration branch when only that is set', () => {
    const r = configCli(repoWith(PROJECT), 'night.target');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(JSON.parse(r.stdout), 'dev');
  });
  test('a project narrows night.tiers: the list replaces the default instead of joining it', () => {
    assert.deepEqual(configFor(fakeRepo(), { ...PROJECT, night: { tiers: ['T0', 'T1'] } }).night.tiers, ['T0', 'T1']);
  });
  test('a project picks a draft final PR and its own branch pattern', () => {
    const c = configFor(fakeRepo(), { ...PROJECT, night: { finalPr: 'draft', branch: 'nightly/{date}' } });
    assert.equal(c.night.finalPr, 'draft');
    assert.equal(c.night.branch, 'nightly/{date}');
  });
  const rejects = [
    ['finalPr other than ready or draft', { finalPr: 'merged' }, 'night.finalPr'],
    ['an empty tiers list', { tiers: [] }, 'night.tiers'],
    ['a tier outside T0 to T3', { tiers: ['T0', 'T4'] }, 'night.tiers[1]'],
    ['a tier named twice', { tiers: ['T1', 'T1'] }, 'night.tiers'],
    ['tiers given as a string', { tiers: 'T0' }, 'night.tiers'],
    ['an empty branch pattern', { branch: '' }, 'night.branch'],
    ['an empty target', { target: '' }, 'night.target'],
  ];
  test('the schema accepts the smallest valid values: one tier, one-character branch and target', () => {
    assert.deepEqual(validateProject({ ...PROJECT, night: { tiers: ['T3'], branch: 'n', target: 'x' } }), []);
  });
  test('the schema no longer knows night.merge, so editors do not offer it', () => {
    const schema = readJson(SCHEMA_FILE);
    const problems = validateAgainst({ ...PROJECT, night: { merge: 'none' } }, schema, schema);
    assert.deepEqual(problems, ['night.merge: unknown key']);
  });
  for (const [what, night, key] of rejects) {
    test(`the schema rejects ${what}`, () => {
      const problems = validateProject({ ...PROJECT, night });
      const hit = problems.filter((p) => p.startsWith(`${key}:`));
      assert.ok(hit.length > 0, problems.join('\n') || 'no problems');
      assert.ok(hit.every((p) => !p.includes('unknown key')), `the key itself must be known: ${hit.join('\n')}`);
    });
  }
});

describe('removed keys (criterion 6)', () => {
  const ANCHOR_URL = 'https://github.com/czekanskyy/superflow/blob/main/MIGRATION.md#removed-keys-and-queue-fields';
  test('the removed-key table holds night.merge with its MIGRATION.md section', () => {
    assert.deepEqual(
      (configLib.REMOVED_KEYS ?? []).map((r) => [r.key, r.section, r.anchor]),
      [['night.merge', 'Removed keys and queue fields', 'removed-keys-and-queue-fields']],
    );
  });
  test('each anchor is the GitHub heading id of its section', () => {
    for (const r of configLib.REMOVED_KEYS ?? []) {
      const slug = r.section.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-');
      assert.equal(r.anchor, slug);
    }
  });
  for (const value of ['none', 'lowRisk']) {
    test(`--validate on night.merge "${value}" gives one problem naming the key and its MIGRATION.md section`, () => {
      const problems = validateProject({ ...PROJECT, night: { merge: value, rules: 'docs/night.md' } });
      assert.equal(problems.length, 1, problems.join('\n'));
      assert.match(problems[0], /^night\.merge: /);
      assert.ok(problems[0].includes('"Removed keys and queue fields"'), problems[0]);
      assert.ok(problems[0].includes(ANCHOR_URL), problems[0]);
    });
  }
  test('a removed key set to null is refused too: presence counts, not the value', () => {
    const problems = validateProject({ ...PROJECT, night: { merge: null } });
    assert.deepEqual(problems.map((p) => p.split(':')[0]), ['night.merge']);
    assert.ok(problems[0].includes(ANCHOR_URL), problems[0]);
  });
  test('the no-argument call (every skill\'s step 0) exits 1, names the key and its section, and prints no config', () => {
    const r = configCli(repoWith({ ...PROJECT, night: { merge: 'none' } }));
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /night\.merge/);
    assert.ok(r.stderr.includes(ANCHOR_URL), r.stderr);
  });
  test('`config.mjs --validate` exits 1 and names the key and its section', () => {
    const r = configCli(repoWith({ ...PROJECT, night: { merge: 'lowRisk' } }), '--validate');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /^night\.merge: /m);
    assert.ok(r.stdout.includes(ANCHOR_URL), r.stdout);
    assert.doesNotMatch(r.stdout, /unknown key/);
  });
  test('a key query exits 1 on a removed key too, so no step reads a config that 1.0 refuses', () => {
    const r = configCli(repoWith({ ...PROJECT, night: { merge: 'none' } }), 'branches.integration');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /night\.merge/);
  });
  test('only removed keys fail step 0: the no-argument call loads a config with an unknown key or a wrong type (D17)', () => {
    const r = configCli(repoWith({ ...PROJECT, extra: 1, night: { maxRunHours: 'twelve' } }));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(JSON.parse(r.stdout).configured, true);
  });
  test('a key query loads a config with an unknown key too (D17)', () => {
    const r = configCli(repoWith({ ...PROJECT, extra: 1 }), 'branches.integration');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(JSON.parse(r.stdout), 'dev');
  });
  test('loadConfig still loads a config with a removed key, so the hooks keep working, and lists the key', () => {
    const c = loadConfig(repoWith({ ...PROJECT, night: { merge: 'none' } }));
    assert.equal(c.configured, true);
    assert.equal(c.branches.integration, 'dev');
    assert.deepEqual((c.removedKeys ?? []).map((p) => p.split(':')[0]), ['night.merge']);
  });
  test('a config without removed keys has an empty removed-key list', () => {
    assert.deepEqual(loadConfig(repoWith(PROJECT)).removedKeys, []);
  });
});

describe('schema identity', () => {
  test('the schema $id is the Superflow URL', () => {
    assert.equal(readJson(SCHEMA_FILE).$id, 'https://github.com/czekanskyy/superflow/schema/workflow.schema.json');
  });
  test('the example $schema is the raw URL under the superflow plugin folder', () => {
    const example = readJson(path.join(SCRIPTS, '..', '..', '..', 'examples', 'workflow.example.json'));
    assert.equal(example.$schema, 'https://raw.githubusercontent.com/czekanskyy/superflow/main/plugins/superflow/schema/workflow.schema.json');
  });
});
