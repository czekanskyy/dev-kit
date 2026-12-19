// The docs against the code (spec criteria 14 and 32). Trigger prompts: a trigger fires a stored
// prompt, and a scheduled fire runs only skills Claude may invoke itself, so every trigger prompt the
// docs show is written in natural language, never as a slash command.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MARKETPLACE, ignoreLines } from '../scripts/init.mjs';
import { REMOVED_KEYS, anyGlob } from '../scripts/lib/config.mjs';
import { LEGACY_GATE_LOCK, LEGACY_MARKER_DIR, LEGACY_PLUGIN, LEGACY_PLUGIN_ID, RENAMED_ENV, RENAMED_SKILLS } from '../scripts/lib/legacy.mjs';
import { REMOVED_QUEUE_FIELDS } from '../scripts/queue.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(PLUGIN, '..', '..');

/** Every Markdown file a user or the model reads: the plugin's docs and skills, the README and the migration guide. */
function docs() {
  const out = [path.join(REPO, 'README.md'), path.join(REPO, 'MIGRATION.md'), path.join(PLUGIN, 'README.md'), path.join(PLUGIN, 'WORKFLOW.md')];
  for (const dir of ['skills', 'agents', 'templates']) {
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.md')) out.push(p);
      }
    };
    walk(path.join(PLUGIN, dir));
  }
  return out.filter((f) => fs.existsSync(f));
}

/** The sentences of a Markdown text: table rows and code lines one by one, prose split at full stops. */
function sentences(text) {
  const out = [];
  for (const block of text.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    if (lines.some((l) => /^\s*(\||```)/.test(l))) out.push(...lines);
    else out.push(...block.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z*`(])/));
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

const rel = (f) => path.relative(REPO, f).replaceAll('\\', '/');

// Words that mark a sentence about a scheduled start: a trigger, a schedule, cron or /loop.
const SCHEDULED = /\btriggers?\b|\bschedul|\bcron\b|\/loop\b/i;

describe('trigger prompts (criterion 14)', () => {
  test('no sentence about a trigger shows a slash command', () => {
    const offenders = [];
    for (const file of docs()) {
      for (const s of sentences(fs.readFileSync(file, 'utf8'))) {
        if (!SCHEDULED.test(s)) continue;
        for (const [, code] of s.matchAll(/`([^`]+)`/g)) {
          if (/^\/\w/.test(code.trim())) offenders.push(`${rel(file)}: ${code}  <-  ${s.slice(0, 120)}`);
        }
      }
    }
    assert.deepEqual(offenders, []);
  });

  test('the night docs give the natural-language trigger prompt to arm a run and to resume one', () => {
    for (const file of [path.join(PLUGIN, 'WORKFLOW.md'), path.join(PLUGIN, 'skills', 'queue', 'SKILL.md'), path.join(REPO, 'MIGRATION.md')]) {
      const text = fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ');
      assert.match(text, /`Run the superflow night skill with --until <?[\w:]+>?`/, `${rel(file)}: arming prompt`);
      assert.match(text, /`Run the superflow night skill`/, `${rel(file)}: resume prompt`);
    }
  });

  test('the check reads prose sentence by sentence and tables row by row', () => {
    const hits = (text) =>
      sentences(text)
        .filter((x) => SCHEDULED.test(x))
        .flatMap((x) => [...x.matchAll(/`(\/[^`]+)`/g)]).length;
    assert.equal(hits('A trigger runs `/superflow:night --until 06:00` once. By hand, type `/superflow:night`.'), 1);
    assert.equal(hits('| `/superflow:queue` | plans a run |\n| `/superflow:night` | the run, from a trigger |'), 1);
    assert.equal(hits('| `/superflow:night` | the run, typed or on a schedule |'), 1);
    assert.equal(hits('A scheduled task fires `/superflow:night` hourly.'), 1);
  });
});

// ---- The docs against the code (criterion 32, task 6.1): skill names, presets and project skill
// templates, config keys and the defaults the docs quote, and the commands the docs give. ----

const read = (f) => fs.readFileSync(f, 'utf8');
const WORKFLOW = path.join(PLUGIN, 'WORKFLOW.md');
const README = path.join(REPO, 'README.md');
const PLUGIN_README = path.join(PLUGIN, 'README.md');
const GUIDE = path.join(PLUGIN, 'skills', 'guide', 'SKILL.md');
/** The docs a user reads to learn the workflow, the migration guide, and the guide skill that answers from them. */
const USER_DOCS = [README, PLUGIN_README, WORKFLOW, GUIDE, path.join(REPO, 'MIGRATION.md')];
/** The entries of CHANGELOG.md, newest first: the heading's text and the body. */
const changelogEntries = () =>
  read(path.join(REPO, 'CHANGELOG.md')).split(/\n## /).slice(1).map((e) => ({ name: e.split('\n')[0].trim(), text: `## ${e}` }));
/** Each user doc with its text, plus the newest CHANGELOG.md entries: what waits for a release and the last release (older entries describe older releases). */
const docTexts = () => [
  ...USER_DOCS.map((f) => [f, read(f)]),
  ...changelogEntries().slice(0, changelogEntries()[0]?.name === 'Unreleased' ? 2 : 1).map((e) => [path.join(REPO, 'CHANGELOG.md'), e.text]),
];
const dirs = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const SKILL_NAMES = dirs(path.join(PLUGIN, 'skills'));
const TEMPLATE_SKILLS = dirs(path.join(PLUGIN, 'templates', 'skills'));
const RUNNERS = fs.readdirSync(path.join(PLUGIN, 'templates', 'runners')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
const PRESETS = Object.fromEntries(
  fs.readdirSync(path.join(PLUGIN, 'presets')).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(read(path.join(PLUGIN, 'presets', f)))]),
);
const SCHEMA = JSON.parse(read(path.join(PLUGIN, 'schema', 'workflow.schema.json')));
const DEFAULTS = JSON.parse(read(path.join(PLUGIN, 'defaults.json')));
const MANIFEST = JSON.parse(read(path.join(PLUGIN, '.claude-plugin', 'plugin.json')));
const word = (name) => new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
const slash = (name) => new RegExp(`/superflow:${name}(?![\\w-])`);
const ticked = (text) => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const flagged = (skill) => /^disable-model-invocation:\s*true\s*$/m.test(read(path.join(PLUGIN, 'skills', skill, 'SKILL.md')).split(/^---\s*$/m)[1] ?? '');
/** The cells of a Markdown table row, trimmed, without the outer pipes; an escaped pipe stays in its cell. */
const cells = (row) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
/** A Mermaid flowchart with its node labels, edge labels and subgraph titles removed: node ids and edges remain. */
const nodeIds = (diagram) =>
  diagram.replace(/\["[^"]*"\]|\[[^\]]*\]/g, '').replace(/\|[^|]*\|/g, '').replace(/^\s*subgraph (\S+).*$/gm, 'subgraph $1');
/** A level-2 section of a Markdown text, from its heading to the next one. */
const section2 = (text, heading) => {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `no section "## ${heading}"`);
  const rest = text.slice(start + 1);
  const end = rest.indexOf('\n## ', 3);
  return end < 0 ? rest : rest.slice(0, end);
};

describe('skills in the docs (criterion 32)', () => {
  test('the skill list is the one the D9 table fixes (27 skills)', () => assert.equal(SKILL_NAMES.length, 27));

  test('WORKFLOW.md, the README and guide name every skill by its slash command', () => {
    for (const file of [WORKFLOW, README, GUIDE]) {
      const text = read(file);
      const missing = SKILL_NAMES.filter((s) => !slash(s).test(text));
      assert.deepEqual(missing, [], `${rel(file)} does not name these skills`);
    }
  });

  test('the Mermaid diagram of WORKFLOW.md has a node for every skill, labels aside', () => {
    const diagrams = [...read(WORKFLOW).matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);
    assert.equal(diagrams.length, 1, 'WORKFLOW.md has one Mermaid diagram');
    assert.deepEqual(SKILL_NAMES.filter((s) => !word(s).test(nodeIds(diagrams[0]))), []);
    assert.doesNotMatch(nodeIds('a["build, fix"] -->|review| b\n  subgraph c [tweak]'), /build|fix|review|tweak/);
  });

  test('the plugin README lists exactly the skill folders', () => {
    const row = read(PLUGIN_README).split('\n').find((l) => l.startsWith('| `skills/` |'));
    assert.ok(row, 'no skills/ row');
    assert.deepEqual(ticked(cells(row)[1]).sort(), SKILL_NAMES);
  });

  test('the plugin README lists exactly the scripts', () => {
    const row = read(PLUGIN_README).split('\n').find((l) => l.startsWith('| `scripts/` |'));
    assert.ok(row, 'no scripts/ row');
    const scripts = fs.readdirSync(path.join(PLUGIN, 'scripts')).filter((f) => f.endsWith('.mjs')).sort();
    assert.deepEqual(ticked(cells(row)[1]).sort(), scripts);
  });

  test('no doc, skill, agent or template names a skill that does not exist', () => {
    const unknown = [];
    for (const file of docs()) {
      for (const [, name] of read(file).matchAll(/\/superflow:([a-z][\w-]*)/g)) {
        if (!SKILL_NAMES.includes(name)) unknown.push(`${rel(file)}: /superflow:${name}`);
      }
    }
    assert.deepEqual(unknown, []);
  });

  test('the Starts column says "you" exactly for the skills that only start when typed', () => {
    const wrong = [];
    const seen = new Set();
    for (const file of [WORKFLOW, README]) {
      for (const line of read(file).split('\n')) {
        const m = line.match(/^\| `\/superflow:([a-z-]+)(?:\\\||[^|])*` \| (you|you or Claude) \|/);
        if (!m) continue;
        if (file === WORKFLOW) seen.add(m[1]);
        if ((m[2] === 'you') !== flagged(m[1])) wrong.push(`${rel(file)}: ${m[1]} says "${m[2]}"`);
      }
    }
    assert.deepEqual(wrong, []);
    assert.deepEqual(SKILL_NAMES.filter((s) => !seen.has(s)), [], 'every skill has a row in the WORKFLOW.md catalog');
    assert.ok(read(README).split('\n').some((l) => /^\| `\/superflow:night \[--until <time> \\\| --for <hours>\]` \| you or Claude \|/.test(l)), 'the README night row is read');
  });

  test('guide says "starts only when you type it" exactly for the skills that only start when typed', () => {
    const wrong = [];
    for (const line of read(GUIDE).split('\n')) {
      const m = line.match(/^\| `\/superflow:([a-z-]+)` \| (.*) \|$/);
      if (!m || !SKILL_NAMES.includes(m[1])) continue;
      if (/starts only when you type it/.test(m[2]) !== flagged(m[1])) wrong.push(m[1]);
    }
    assert.deepEqual(wrong, []);
  });
});

describe('presets and project skill templates in the docs (criterion 32)', () => {
  test('there are three presets, four project skill templates and four runner sections', () => {
    assert.deepEqual(Object.keys(PRESETS).sort(), ['nextjs-payload', 'rust', 'tauri']);
    assert.deepEqual(TEMPLATE_SKILLS, ['deploy', 'release', 'release-stage', 'write-tests']);
    assert.deepEqual(RUNNERS, ['cargo', 'node-test', 'playwright', 'vitest']);
  });

  test('WORKFLOW.md and guide give each preset the project skills and runner sections its file holds', () => {
    for (const file of [WORKFLOW, GUIDE]) {
      const rows = Object.fromEntries(
        read(file).split('\n').filter((l) => /^\| `[a-z-]+` \|/.test(l)).map((l) => cells(l)).filter((c) => PRESETS[c[0].slice(1, -1)]).map((c) => [c[0].slice(1, -1), c]),
      );
      for (const [name, preset] of Object.entries(PRESETS)) {
        const row = rows[name];
        assert.ok(row, `${rel(file)} has no row for preset ${name}`);
        assert.deepEqual(ticked(row.at(-2)).sort(), [...preset.skills].sort(), `${rel(file)}: project skills of ${name}`);
        assert.deepEqual(ticked(row.at(-1)).sort(), [...preset.runners].sort(), `${rel(file)}: runner sections of ${name}`);
      }
    }
  });

  test('WORKFLOW.md, guide and the plugin README name every project skill template, and WORKFLOW.md every runner', () => {
    for (const file of [WORKFLOW, GUIDE, PLUGIN_README]) {
      const names = ticked(read(file));
      assert.deepEqual(TEMPLATE_SKILLS.filter((t) => !names.includes(t)), [], `${rel(file)}: templates`);
    }
    for (const file of [WORKFLOW, PLUGIN_README]) {
      const names = ticked(read(file));
      assert.deepEqual(RUNNERS.filter((r) => !names.includes(r)), [], `${rel(file)}: runners`);
    }
  });
});

/** The schema node of a dotted key path, `*` matching any key; null when the schema has no such key. */
function schemaNode(keyPath) {
  let node = SCHEMA;
  for (const seg of keyPath.split('.')) {
    while (node?.$ref) node = node.$ref.split('/').slice(1).reduce((n, k) => n?.[k], SCHEMA);
    if (node?.type === 'array' || node?.items) node = node.items;
    while (node?.$ref) node = node.$ref.split('/').slice(1).reduce((n, k) => n?.[k], SCHEMA);
    const pattern = Object.entries(node?.patternProperties ?? {}).find(([re]) => new RegExp(re).test(seg));
    if (node?.properties?.[seg]) node = node.properties[seg];
    else if (pattern) node = pattern[1];
    else if (node?.additionalProperties && typeof node.additionalProperties === 'object') node = node.additionalProperties;
    else return null;
  }
  return node;
}

const FILE_EXT = /\.(json|mjs|md|lock|ts|js|toml|ya?ml|rs)$/;
/** Every whole backticked token of a text that reads as a dotted config key (`night.target`). */
const keyTokens = (text) =>
  ticked(text).filter((t) => /^[a-z][A-Za-z0-9]*(\.([A-Za-z][A-Za-z0-9]*|\*))+$/.test(t) && !FILE_EXT.test(t) && SCHEMA.properties[t.split('.')[0]]);

describe('config keys in the docs (criterion 32)', () => {
  test('the walker finds real keys and refuses made-up ones', () => {
    for (const k of ['night.target', 'review.codex.T2risk', 'commands.audit', 'tiers.T3.merge', 'models.writer']) assert.ok(schemaNode(k), k);
    for (const k of ['night.merge', 'night.targets', 'review.codex.T9', 'gate.parallel']) assert.equal(schemaNode(k), null, k);
  });

  test('every dotted key the docs name is in the schema; a removed key only where the sentence says it is gone', () => {
    const removed = REMOVED_KEYS.map((r) => r.key);
    const wrong = [];
    for (const [file, whole] of docTexts()) {
      const text = file.endsWith('MIGRATION.md') ? whole.replace(section2(whole, 'Removed keys and queue fields'), '') : whole;
      for (const s of sentences(text)) {
        for (const key of keyTokens(s)) {
          if (removed.includes(key)) {
            if (!/\b(gone|removed)\b/.test(s)) wrong.push(`${rel(file)}: ${key} named as a current key: ${s.slice(0, 100)}`);
          } else if (!schemaNode(key)) wrong.push(`${rel(file)}: ${key} is not in the schema`);
        }
      }
    }
    assert.deepEqual(wrong, []);
  });

  test('the night key lists of the README and WORKFLOW.md are the schema night keys', () => {
    const keys = Object.keys(SCHEMA.properties.night.properties).sort();
    const readme = read(README).replace(/\s+/g, ' ').match(/optional `night` config key \(([^)]*)\)/);
    assert.ok(readme, 'README night key list');
    assert.deepEqual(ticked(readme[1]).sort(), keys);
    const night = section2(read(WORKFLOW), 'Night mode');
    const listed = [...night.split(/\n1\. /)[0].matchAll(/^- `(\w+)`:/gm)].map((m) => m[1]).sort();
    assert.deepEqual(listed, keys);
  });

  test('the defaults WORKFLOW.md quotes are the ones defaults.json holds', () => {
    const text = read(WORKFLOW).replace(/\s+/g, ' ');
    const quoted = (re) => {
      const m = text.match(re);
      assert.ok(m, `WORKFLOW.md does not match ${re}`);
      return m[1];
    };
    assert.equal(quoted(/`branch`: the night branch pattern, default `([^`]+)`/), DEFAULTS.night.branch);
    assert.equal(quoted(/`finalPr`: `(\w+)` \(default\)/), DEFAULTS.night.finalPr);
    assert.deepEqual(JSON.parse(quoted(/`tiers`: the tiers a run takes, default `([^`]+)`/)), DEFAULTS.night.tiers);
    assert.equal(Number(quoted(/`maxRunHours`: [^;]*?default (\d+)/)), DEFAULTS.night.maxRunHours);
    assert.equal(Number(quoted(/`gate\.maxParallel` \(default `(\d+)`\)/)), DEFAULTS.gate.maxParallel);
    assert.equal(quoted(/`gate\.statusContext`, default `([^`]+)`/), DEFAULTS.gate.statusContext);
    assert.equal(Number(quoted(/At most `review\.maxRounds` fix rounds \(default (\d+)\)/)), DEFAULTS.review.maxRounds);
    for (const key of ['lowerEffortAt', 'warnAt', 'stopAt']) {
      assert.equal(Number(quoted(new RegExp(`\\*\\*(\\d+) \\(\`${key}\`\\):\\*\\*`))), DEFAULTS.limits[key], key);
    }
  });

  test('the model table of WORKFLOW.md is the default role mapping', () => {
    const ROWS = {
      'orchestrator (main session)': ['orchestrator'],
      '`explorer`': ['explorer'],
      '`quick-fixer` (T0)': ['quickFixer'],
      '`implementer` T1/T2, T3': ['implementer', 'implementerT3'],
      '`implementerEscalation` (after two red gates)': ['implementerEscalation'],
      '`planner` T2, T3': ['plannerT2', 'plannerT3'],
      '`reviewer` T1, T2/T3': ['reviewerT1', 'reviewer'],
      '`dep-researcher`': ['depResearcher'],
      'writer (PR bodies, docs, log)': ['writer'],
    };
    const table = section2(read(WORKFLOW), 'Models and limits');
    const norm = (s) => s.replace(/\([^)]*\)/g, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [label, keys] of Object.entries(ROWS)) {
      const row = table.split('\n').find((l) => l.startsWith(`| ${label} |`));
      assert.ok(row, `no model row ${label}`);
      const want = keys.map((k) => [DEFAULTS.models[k].model, DEFAULTS.models[k].effort].filter(Boolean).join(' ')).join(' ');
      assert.equal(norm(cells(row)[1]), want, label);
    }
    assert.equal(table.split('\n').filter((l) => /^\| [^-R]/.test(l)).length, Object.keys(ROWS).length, 'no other model row');
  });

  test('the README states the Claude Code floor and pins the release this manifest carries', () => {
    const text = read(README);
    assert.equal(`>=${text.match(/Claude Code (\d+\.\d+\.\d+) or later/)?.[1]}`, MANIFEST.engines['claude-code']);
    assert.match(text, new RegExp(`"ref": "v${MANIFEST.version.replace(/\./g, '\\.')}"`));
  });

  test('the example config freezes dated migrations like the nextjs-payload preset, not Payload\'s index.ts', () => {
    const example = JSON.parse(read(path.join(REPO, 'examples', 'workflow.example.json')));
    const globs = example.guard.immutableOnceMerged;
    assert.deepEqual(globs, PRESETS['nextjs-payload'].config.guard.immutableOnceMerged);
    const opts = { root: REPO };
    assert.equal(anyGlob(globs, 'src/migrations/index.ts', opts), false);
    assert.equal(anyGlob(globs, 'src/migrations/20250101_120000.ts', opts), true);
    assert.equal(anyGlob(globs, 'src/migrations/20250101_120000.json', opts), true);
  });
});

/** Scripts 1.0 removed (task 4.6): only the migration guide and the changelog may name them. */
const REMOVED_SCRIPTS = ['codex-review.mjs'];

/** The usage text of a plugin script: its --help output, or its source when it has no help. */
const usageCache = new Map();
function usage(script) {
  if (!usageCache.has(script)) {
    const file = path.join(PLUGIN, 'scripts', script);
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-docs-'));
    const r = spawnSync(process.execPath, [file, '--help'], { cwd: empty, encoding: 'utf8', timeout: 20000, env: { ...process.env, CLAUDE_PROJECT_DIR: empty } });
    fs.rmSync(empty, { recursive: true, force: true });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    usageCache.set(script, /usage/i.test(out) ? out : read(file));
  }
  return usageCache.get(script);
}

describe('commands in the docs (criterion 32)', () => {
  test('every script the docs name exists, with the subcommand and options its usage gives', () => {
    const wrong = [];
    for (const [file, text] of docTexts()) {
      for (const span of ticked(text)) {
        for (const m of span.matchAll(/\b([a-z][a-z-]*\.mjs)\b"?((?:\s+[^\s`]+)*)/g)) {
          const [, script, rest] = m;
          if (REMOVED_SCRIPTS.includes(script)) {
            assert.ok(!fs.existsSync(path.join(PLUGIN, 'scripts', script)), `${script} is gone`);
            if (!/(MIGRATION|CHANGELOG)\.md$/.test(file)) wrong.push(`${rel(file)}: ${script} was removed in 1.0`);
            continue;
          }
          if (!fs.existsSync(path.join(PLUGIN, 'scripts', script))) {
            if (!fs.existsSync(path.join(PLUGIN, 'hooks', script)) && !/^(docs|[a-z-]+)\.test\.mjs$/.test(script)) wrong.push(`${rel(file)}: ${script} does not exist`);
            continue;
          }
          const args = rest.trim().split(/\s+/).filter(Boolean);
          const text = args.length ? usage(script) : '';
          if (args[0] && /^[a-z][a-z-]*$/.test(args[0]) && !word(args[0]).test(text)) wrong.push(`${rel(file)}: ${script} has no subcommand ${args[0]}`);
          for (const flag of args.filter((a) => /^--[a-z][a-z-]*$/.test(a))) {
            if (!text.includes(flag)) wrong.push(`${rel(file)}: ${script} has no option ${flag}`);
          }
        }
      }
    }
    assert.deepEqual(wrong, []);
  });

  test('every option the docs give a skill is one that skill reads', () => {
    const wrong = [];
    for (const [file, text] of docTexts()) {
      const uses = [
        ...ticked(text).flatMap((t) => [...t.matchAll(/\/superflow:([a-z-]+)((?:\s[^`]*)?)$/g)]),
        ...text.replace(/\s+/g, ' ').matchAll(/`Run the superflow ([a-z-]+) skill( with [^`]*)?`/g),
      ];
      for (const [, skill, rest = ''] of uses) {
        if (!SKILL_NAMES.includes(skill)) continue;
        const body = read(path.join(PLUGIN, 'skills', skill, 'SKILL.md'));
        for (const [flag] of rest.matchAll(/--[a-z][a-z-]*/g)) if (!body.includes(flag)) wrong.push(`${rel(file)}: ${skill} ${flag}`);
      }
    }
    assert.deepEqual(wrong, []);
  });

  test('the README and WORKFLOW.md say finish releases the marker, and report does not', () => {
    const readme = read(README).replace(/\s+/g, ' ');
    assert.match(readme, /`night-branch\.mjs finish` opens the final pull request and releases the marker/);
    for (const row of read(README).split('\n').filter((l) => l.startsWith('| `/superflow:report'))) assert.doesNotMatch(row, /releas/);
    assert.match(read(WORKFLOW).replace(/\s+/g, ' '), /It does not release the marker: `finish` does\./);
    assert.match(read(path.join(PLUGIN, 'skills', 'report', 'SKILL.md')).replace(/\s+/g, ' '), /This skill never removes the marker or the sleep lock/);
  });
});

// ---- MIGRATION.md, CHANGELOG.md and NOTICE.md against the code (criterion 32, task 6.2). ----

const MIGRATION = path.join(REPO, 'MIGRATION.md');
const CHANGELOG = path.join(REPO, 'CHANGELOG.md');
const NOTICE = path.join(REPO, 'NOTICE.md');
const MARKETPLACE_FILE = JSON.parse(read(path.join(REPO, '.claude-plugin', 'marketplace.json')));
/** GitHub's anchor of a Markdown heading: lower case, punctuation dropped, spaces as hyphens. */
const anchor = (heading) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
const headings = (text) => [...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1].trim());
const rowsWith = (text, ...parts) => text.split('\n').filter((l) => l.startsWith('|') && parts.every((p) => l.includes(p)));

describe('MIGRATION.md (criterion 32)', () => {
  const text = read(MIGRATION);
  const flat = text.replace(/\s+/g, ' ');

  test('the anchor helper reads headings as GitHub does', () => {
    assert.equal(anchor('Removed keys and queue fields'), 'removed-keys-and-queue-fields');
    assert.equal(anchor(`Migrating from ${LEGACY_PLUGIN} 0.5 to Superflow 1.0`), `migrating-from-${LEGACY_PLUGIN}-05-to-superflow-10`);
  });

  test('every removed key and queue field links to a heading of MIGRATION.md with its section name', () => {
    const own = headings(text);
    for (const r of [...REMOVED_KEYS, ...REMOVED_QUEUE_FIELDS]) {
      assert.ok(own.includes(r.section), `no heading "${r.section}" for ${r.key}`);
      assert.equal(anchor(r.section), r.anchor, `${r.key}: anchor`);
      assert.ok(own.map(anchor).includes(r.anchor), `${r.key}: #${r.anchor} resolves to no heading`);
    }
  });

  test('every link the docs make into MIGRATION.md lands on one of its headings', () => {
    const own = headings(text).map(anchor);
    let links = 0;
    for (const [file, doc] of docTexts()) {
      for (const [, hash] of doc.matchAll(/\]\([./]*MIGRATION\.md#([^)\s]+)\)/g)) {
        links++;
        assert.ok(own.includes(hash), `${rel(file)}: #${hash} is no heading of MIGRATION.md`);
      }
    }
    assert.ok(links >= 1, 'WORKFLOW.md links the removed-keys section');
  });

  test('that section names every removed key and queue field', () => {
    for (const r of REMOVED_KEYS) assert.match(section2(text, r.section), new RegExp(`\`${r.key.replace(/\./g, '\\.')}\``));
    for (const r of REMOVED_QUEUE_FIELDS) assert.match(section2(text, r.section), new RegExp(`\`${r.field}:\``));
  });

  test('every renamed skill and env var has its row, old name first', () => {
    for (const [old, now] of Object.entries(RENAMED_SKILLS)) {
      assert.equal(rowsWith(text, `| \`/${LEGACY_PLUGIN}:${old}\` | \`/superflow:${now}\` |`).length, 1, old);
    }
    for (const [now, old] of Object.entries(RENAMED_ENV)) assert.equal(rowsWith(text, `| \`${old}\` | \`${now}\` |`).length, 1, old);
  });

  test('the list of new skills is every skill without a 0.5 name', () => {
    const fresh = SKILL_NAMES.filter((s) => !Object.values(RENAMED_SKILLS).includes(s));
    const line = flat.match(/New in 1\.0, with no 0\.5 name: ([^.]+)\./);
    assert.ok(line, 'no "New in 1.0" list');
    assert.deepEqual(ticked(line[1]).sort(), fresh);
  });

  test('the settings steps name the old and new keys, the new source and the commands that remove the old plugin', () => {
    assert.match(flat, new RegExp(`\`extraKnownMarketplaces\\["${LEGACY_PLUGIN}"\\]\``));
    assert.match(flat, new RegExp(`\`enabledPlugins\\["${LEGACY_PLUGIN_ID}"\\]\``));
    assert.match(flat, new RegExp(`\`enabledPlugins\\["${MARKETPLACE.plugin}"\\]\``));
    assert.match(flat, new RegExp(`"repo": "${MARKETPLACE.repo}", "ref": "v${MANIFEST.version.replace(/\./g, '\\.')}"`));
    assert.match(text, new RegExp(`^\\s*claude plugin uninstall ${LEGACY_PLUGIN_ID} --scope project$`, 'm'));
    assert.match(text, new RegExp(`^\\s*claude plugin marketplace remove ${LEGACY_PLUGIN}$`, 'm'));
  });

  // The order and the scopes were measured in isolated config folders (see the pull request).
  const ADD = `claude plugin marketplace add ${MARKETPLACE.repo}#v${MANIFEST.version} --scope project`;
  const INSTALL = `claude plugin install ${MARKETPLACE.plugin} --scope project`;
  const commands = (doc) => read(path.join(REPO, doc)).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^claude plugin /.test(l));

  test('the commands come in the order that works: a project that stays on 0.5, the removal, the pinned add, the install', () => {
    assert.deepEqual(commands('MIGRATION.md'), [
      `claude plugin marketplace add czekanskyy/${LEGACY_PLUGIN}#v0.5.0 --scope project`,
      `claude plugin install ${LEGACY_PLUGIN_ID} --scope project`,
      `claude plugin uninstall ${LEGACY_PLUGIN_ID} --scope project`,
      `claude plugin marketplace remove ${LEGACY_PLUGIN}`,
      ADD,
      INSTALL,
    ]);
  });

  test('a project that stays on 0.5 keeps it: the pin, the skipped removal, and no Superflow at user scope', () => {
    assert.match(flat, /first add `"ref": "v0\.5\.0"` to the source of that entry/);
    assert.match(flat, /Do not run `claude plugin marketplace update` \(with or without a name\) or `claude plugin update` while you still need 0\.5 from an entry without a ref/);
    assert.match(flat, /While one of your projects or branches stays on 0\.5, leave your user settings as they are/);
    assert.match(flat, /While one of them, or a branch you still use, needs 0\.5, skip that command\./);
    assert.match(flat, /change and commit the settings first and do step 4 right after it: until then a new session on your branch has no guards\. Leave step 3 for later/);
    assert.match(flat, new RegExp(`If your user settings enable 0\\.5, also set \`"${LEGACY_PLUGIN_ID}": false\` in \`enabledPlugins\` on your branch`));
    assert.match(flat, /Do step 3 when every branch, worktree and project you still use has the new settings/);
    assert.match(flat, /Every project moves: do steps 1 and 2 in your user settings as well, and use `--scope user` in place of `--scope project` in steps 3 and 4\./);
    assert.match(flat, new RegExp(`One project stays on 0\\.5: leave your user settings out of steps 1 and 2\\. In step 3 run only \`claude plugin uninstall ${LEGACY_PLUGIN_ID} --scope user\`\\. Do steps 1, 2 and 4 for each project that moves, in its own settings file and folder\\.`));
  });

  test('the README installs for a team with the pinned add first, and an update moves the ref everywhere it is named', () => {
    assert.deepEqual(commands('README.md'), [ADD, INSTALL]);
    const readme = read(path.join(REPO, 'README.md')).replace(/\s+/g, ' ');
    assert.ok(readme.includes(`each teammate repeats the first command of step 3 with the new ref and runs \`claude plugin update ${MARKETPLACE.plugin} --scope project\`. If your user settings name the marketplace too, move the \`ref\` there first.`));
    assert.ok(readme.includes('Set the `ref` of step 2 in the source of that entry'));
  });

  test('WORKFLOW.md sends a team to the README for the install, with no command that fails on its own', () => {
    const manual = read(path.join(PLUGIN, 'WORKFLOW.md'));
    assert.doesNotMatch(manual, /claude plugin install/);
    assert.match(manual.replace(/\s+/g, ' '), /installs the plugin once, with the two commands of the repository README \(project setup, step 3\)/);
  });

  test('the ignore lines are the ones init writes for the default queue', () => {
    const block = section2(text, 'Ignore lines').match(/```text\n([\s\S]*?)```/);
    assert.ok(block, 'no ignore block');
    assert.deepEqual(block[1].trim().split('\n'), ignoreLines(DEFAULTS));
  });

  test('the night model names the old marker folder, both gate locks and the new schema URL', () => {
    assert.match(flat, new RegExp(`\`<git-common-dir>/${LEGACY_MARKER_DIR}/night\\.json\``));
    assert.match(flat, /`<git-common-dir>\/superflow\/night\.json`/);
    assert.match(flat, new RegExp(`\`${LEGACY_GATE_LOCK.replace(/\./g, '\\.')}\` first, then \`superflow-gate\\.lock\``));
    assert.match(read(path.join(PLUGIN, 'scripts', 'gate.mjs')), /'superflow-gate\.lock'/);
    const example = JSON.parse(read(path.join(REPO, 'examples', 'workflow.example.json')));
    assert.ok(flat.includes(`\`${example.$schema}\``), 'the $schema of the example');
  });

  test('it warns projects that keep their docs to a budget, and says how to switch the plugin off', () => {
    assert.match(flat, /\*\*If your docs have a budget\*\*/);
    assert.match(flat, new RegExp(`\`claude plugin disable ${MARKETPLACE.plugin} --scope local\``));
    const hooks = JSON.parse(read(path.join(PLUGIN, 'hooks', 'hooks.json')));
    const pre = hooks.hooks.PreToolUse.flatMap((m) => m.hooks);
    assert.equal(pre.filter((h) => h.onFailure === 'block').length, 3, 'the three PreToolUse guards block on failure');
    assert.match(flat, /The three PreToolUse guard hooks now block when they fail \(`onFailure: "block"`\)/);
  });
});

describe('CHANGELOG.md (criterion 32, D24)', () => {
  const text = read(CHANGELOG);
  const entries = changelogEntries();

  test('the newest released entry is the version the manifests carry, and only what waits for a release stands above it', () => {
    const names = entries.map((e) => e.name);
    assert.equal(names.filter((n) => n !== 'Unreleased')[0], MANIFEST.version);
    assert.ok(names.lastIndexOf('Unreleased') <= 0, 'one Unreleased entry at most, at the top');
    assert.equal(MARKETPLACE_FILE.metadata.version, MANIFEST.version);
  });

  test('no entry promises a version that was never released', () => {
    const released = [...text.matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);
    for (const [, v] of text.matchAll(/planned for (\d+\.\d+\.\d+)/g)) assert.ok(released.includes(v), `promises ${v}`);
    assert.doesNotMatch(text, /planned for 0\.1\.2/);
  });

  test('the 1.0.0 entry names every skill and points to MIGRATION.md and NOTICE.md', () => {
    const first = entries.find((e) => e.name === '1.0.0').text;
    const names = ticked(first);
    assert.deepEqual(SKILL_NAMES.filter((s) => !names.includes(s)), []);
    assert.match(first, /`MIGRATION\.md`/);
    assert.match(first, /`NOTICE\.md`/);
  });

  test('the README links the migration guide, the changelog and the notice', () => {
    const readme = read(README);
    for (const doc of ['MIGRATION.md', 'CHANGELOG.md', 'NOTICE.md']) {
      assert.match(readme, new RegExp(`\\]\\(${doc.replace('.', '\\.')}\\)`), doc);
      assert.ok(fs.existsSync(path.join(REPO, doc)), `${doc} exists`);
    }
  });
});

describe('NOTICE.md (criterion 32, research 3.21 and 3.22)', () => {
  const text = read(NOTICE);
  /** Every entry: a table row under a level-2 heading, with its cells. */
  const entries = text
    .split('\n')
    .filter((l) => l.startsWith('| ') && !/^\| (Source|Tool or plugin|Action) \|/.test(l))
    .map((l) => cells(l));

  test('every entry has a URL, a ref, a licence and a review date', () => {
    assert.ok(entries.length >= 40, `only ${entries.length} entries`);
    for (const [name, url, ref, licence, reviewed] of entries) {
      assert.match(url, /^https:\/\/\S+$/, `${name}: URL`);
      assert.ok(ref && ref !== '-', `${name}: ref`);
      assert.ok(licence && licence !== '-', `${name}: licence`);
      assert.match(reviewed, /^20\d\d-\d\d-\d\d$/, `${name}: review date`);
    }
  });

  test('every source of research 3.22 has an entry', () => {
    const research = read(path.join(REPO, 'docs', 'research', 'superflow-1.0.md'));
    const s322 = research.slice(research.indexOf('### 3.22'), research.indexOf('\n## 4.'));
    const repos = [...s322.matchAll(/\b([a-z][\w-]*\/[a-z][\w.-]*[\w])/g)].map((m) => m[1]);
    assert.ok(repos.length >= 10, 'the research section was read');
    const named = ['agentskills.io', 'Karpathy', 'Payload', 'shadcn', 'next-dev-loop', 'agent-browser', 'Playwright CLI', 'impeccable', 'security-guidance', 'Trail of Bits', 'Slint', 'tauri-action', 'nodnarbnitram'];
    for (const n of named) assert.ok(s322.includes(n), `research 3.22 names ${n}`);
    const firsts = entries.map((e) => `${e[0]} ${e[1]}`);
    const missing = [...repos, ...named].filter((n) => !firsts.some((f) => f.toLowerCase().includes(n.toLowerCase())));
    assert.deepEqual(missing, []);
  });

  test('every action a project skill template pins has an entry with the same commit', () => {
    let pins = 0;
    for (const skill of TEMPLATE_SKILLS) {
      for (const [, repo, sha] of read(path.join(PLUGIN, 'templates', 'skills', skill, 'SKILL.md')).matchAll(/uses: ([\w.-]+\/[\w.-]+)@([0-9a-f]{40})/g)) {
        pins++;
        assert.ok(entries.some((e) => e[0] === repo && e[2].startsWith(sha)), `${repo}@${sha}`);
      }
    }
    assert.ok(pins >= 4, 'the release template pins its actions');
  });

  test('every tool or plugin a skill recommends has an entry that names that skill', () => {
    const USES = [
      ['Lighthouse', 'skills/audit/SKILL.md', /`lighthouse`/],
      ['axe CLI (`@axe-core/cli`)', 'skills/audit/SKILL.md', /`axe`/],
      ['Pa11y', 'skills/audit/SKILL.md', /`pa11y`/],
      ['cargo-audit', 'skills/audit/SKILL.md', /`cargo-audit`/],
      ['cargo-deny', 'skills/audit/SKILL.md', /`cargo-deny`/],
      ['security-guidance', 'skills/audit/SKILL.md', /`security-guidance`/],
      ['Cloudflare security-audit-skill', 'skills/audit/SKILL.md', /`cloudflare\/security-audit-skill`/],
      ['Trail of Bits skills', 'skills/audit/SKILL.md', /Trail of Bits/],
      ['next-dev-loop', 'skills/prove/SKILL.md', /next-dev-loop/],
      ['agent-browser', 'skills/prove/SKILL.md', /`agent-browser`/],
      ['Playwright CLI (`playwright-cli`)', 'skills/prove/SKILL.md', /`playwright-cli`/],
      ['impeccable', 'skills/design/SKILL.md', /`impeccable`/],
      ['frontend-design', 'skills/design/SKILL.md', /`frontend-design`/],
      ['shadcn skill', 'skills/design/SKILL.md', /shadcn skill/],
      ['Payload official skill and plugin', 'skills/payload/SKILL.md', /payloadcms\/payload#3\.x/],
      ['Slint plugin', 'scripts/init.mjs', /slint-ui\/ai-plugins/],
    ];
    for (const [name, file, re] of USES) {
      assert.match(read(path.join(PLUGIN, file)), re, `${file} names ${name}`);
      const entry = entries.find((e) => e[0] === name);
      assert.ok(entry, `no entry ${name}`);
      const skill = file.startsWith('skills/') ? file.split('/')[1] : 'init';
      assert.match(entry[5], word(skill), `${name}: named by ${skill}`);
    }
    const agents = read(path.join(PLUGIN, 'templates', 'agents.md'));
    const credits = [...agents.matchAll(/https:\/\/\S+?(?=[),;]|\.?(?:\s|$))/g)].map((m) => m[0]);
    assert.equal(credits.length, 2, 'the AGENTS.md template credits two sources');
    for (const url of credits) assert.ok(entries.some((e) => e[1] === url), `credit ${url}`);
  });
});
