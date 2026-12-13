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
import { REMOVED_KEYS, anyGlob } from '../scripts/lib/config.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(PLUGIN, '..', '..');

/** Every Markdown file a user or the model reads: the plugin's docs and skills, and the README. */
function docs() {
  const out = [path.join(REPO, 'README.md'), path.join(PLUGIN, 'README.md'), path.join(PLUGIN, 'WORKFLOW.md')];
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
    for (const file of [path.join(PLUGIN, 'WORKFLOW.md'), path.join(PLUGIN, 'skills', 'queue', 'SKILL.md')]) {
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
/** The docs a user reads to learn the workflow, and the guide skill that answers from them. */
const USER_DOCS = [README, PLUGIN_README, WORKFLOW, GUIDE];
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

  test('the Mermaid diagram of WORKFLOW.md names every skill', () => {
    const diagrams = [...read(WORKFLOW).matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);
    assert.equal(diagrams.length, 1, 'WORKFLOW.md has one Mermaid diagram');
    assert.deepEqual(SKILL_NAMES.filter((s) => !word(s).test(diagrams[0])), []);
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
        const m = line.match(/^\| `\/superflow:([a-z-]+)[^|]*` \| (you|you or Claude) \|/);
        if (!m) continue;
        if (file === WORKFLOW) seen.add(m[1]);
        if ((m[2] === 'you') !== flagged(m[1])) wrong.push(`${rel(file)}: ${m[1]} says "${m[2]}"`);
      }
    }
    assert.deepEqual(wrong, []);
    assert.deepEqual(SKILL_NAMES.filter((s) => !seen.has(s)), [], 'every skill has a row in the WORKFLOW.md catalog');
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
    for (const file of USER_DOCS) {
      for (const s of sentences(read(file))) {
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
    for (const file of USER_DOCS) {
      for (const span of ticked(read(file))) {
        for (const m of span.matchAll(/\b([a-z][a-z-]*\.mjs)\b"?((?:\s+[^\s`]+)*)/g)) {
          const [, script, rest] = m;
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
    for (const file of USER_DOCS) {
      const text = read(file);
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
