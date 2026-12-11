// Invocation guarantees of every skill (spec criterion 13): `disable-model-invocation` exactly as
// decision D9 marks it, no `allowed-tools` or `hooks` on a skill that runs in a night session, and a
// description of at most 200 characters that starts with the skill's main use (D11).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = path.join(PLUGIN, 'skills');

// The D9 table of specs/superflow-1.0.md. flag: `disable-model-invocation: true`. night: the skill
// runs in a night session. mainUse: how the description starts, for every skill that exists.
const D9 = {
  triage: { flag: false, night: true, mainUse: 'Classifies a request into tier' },
  tweak: { flag: false, night: true, mainUse: 'Applies a T0 change' },
  build: { flag: false, night: true, mainUse: 'Builds one T1 task' },
  fix: { flag: false, night: true, mainUse: 'Fixes a reported bug' },
  review: { flag: false, night: true, mainUse: 'Reviews a PR or branch diff' },
  prove: { flag: false, night: true },
  delegate: { flag: false, night: true },
  night: { flag: false, night: true, mainUse: 'Works the planned night queue' },
  report: { flag: false, night: true, mainUse: 'Writes the report that ends a night run' },
  launch: { flag: false, night: false },
  guide: { flag: false, night: false, mainUse: 'Shows where the work stands' },
  nextjs: { flag: false, night: false },
  payload: { flag: false, night: false },
  rust: { flag: false, night: false },
  tauri: { flag: false, night: false },
  specify: { flag: true, night: false, mainUse: 'Writes the spec for a T2 or T3 feature' },
  align: { flag: true, night: false, mainUse: "Checks a repo's docs and agent setup" },
  upgrade: { flag: true, night: false, mainUse: 'Plans dependency updates' },
  queue: { flag: true, night: false, mainUse: 'Plans an unattended night run' },
  init: { flag: true, night: false },
  grill: { flag: true, night: false },
  decide: { flag: true, night: false },
  research: { flag: true, night: false },
  design: { flag: true, night: false },
  audit: { flag: true, night: false },
  handoff: { flag: true, night: false },
  learn: { flag: true, night: false },
};

/** The frontmatter of a SKILL.md as a map of top-level keys to their raw values. */
function frontmatter(file) {
  const block = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(block, `${file} has no frontmatter`);
  const fields = new Map();
  for (const line of block[1].split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (m) fields.set(m[1], m[2].trim());
  }
  return fields;
}

const skills = fs
  .readdirSync(SKILLS, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(SKILLS, d.name, 'SKILL.md')))
  .map((d) => ({ name: d.name, fields: frontmatter(path.join(SKILLS, d.name, 'SKILL.md')) }));

describe('the D9 table itself', () => {
  test('flags 12 skills and lists 15, as D9 decides', () => {
    const flagged = Object.keys(D9).filter((s) => D9[s].flag);
    assert.equal(flagged.length, 12);
    assert.equal(Object.keys(D9).length - flagged.length, 15);
  });

  test('marks night, report, triage, tweak, build, fix, review, prove and delegate as night-path skills', () => {
    assert.deepEqual(
      Object.keys(D9).filter((s) => D9[s].night).sort(),
      ['build', 'delegate', 'fix', 'night', 'prove', 'report', 'review', 'triage', 'tweak'],
    );
  });

  test('finds the skills folder and reads every SKILL.md in it', () => {
    assert.ok(skills.length >= 12, `only ${skills.length} skills found`);
  });
});

describe('every SKILL.md (criterion 13)', () => {
  for (const { name, fields } of skills) {
    describe(name, () => {
      test('is a skill the D9 table decides', () => {
        assert.ok(Object.hasOwn(D9, name), `${name} is not in D9: add it to the spec and to this table`);
        assert.equal(fields.get('name'), name, 'frontmatter name matches the folder');
      });

      test(D9[name]?.flag ? 'carries disable-model-invocation: true' : 'does not carry disable-model-invocation', () => {
        assert.ok(D9[name], `${name} is not in D9`);
        const value = fields.get('disable-model-invocation');
        if (D9[name].flag) assert.equal(value, 'true');
        else assert.equal(value, undefined, `${name} must stay invocable by Claude`);
      });

      if (D9[name]?.night) {
        test('declares neither allowed-tools nor hooks, so a night session never stops at a permission question', () => {
          assert.equal(fields.has('allowed-tools'), false);
          assert.equal(fields.has('hooks'), false);
        });
      }

      test('has a description of at most 200 characters that starts with its main use', () => {
        assert.ok(D9[name], `${name} is not in D9`);
        const description = fields.get('description') ?? '';
        assert.ok(description.length > 0, 'description is missing');
        assert.ok(description.length <= 200, `${description.length} characters`);
        assert.ok(D9[name].mainUse, `${name} exists, so the table names its main use`);
        assert.ok(description.startsWith(D9[name].mainUse), `starts with "${description.slice(0, 50)}"`);
      });
    });
  }
});

describe('guide', () => {
  test('declares no allowed-tools, so it never asks for a permission rule (D23)', () => {
    const guide = skills.find((s) => s.name === 'guide');
    assert.ok(guide);
    assert.equal(guide.fields.has('allowed-tools'), false);
  });

  test('names every skill with its command', () => {
    const text = fs.readFileSync(path.join(SKILLS, 'guide', 'SKILL.md'), 'utf8');
    for (const { name } of skills) assert.ok(text.includes(`/superflow:${name}`), `guide does not name /superflow:${name}`);
  });
});

describe('triage routes', () => {
  const triage = fs.readFileSync(path.join(SKILLS, 'triage', 'SKILL.md'), 'utf8');

  test('prints /superflow:specify <slug> for T2 and T3 instead of spawning the planner (D26)', () => {
    assert.match(triage, /- T2 or T3: \*\*Next step:\*\*[^\n]*\n\s*Prompt: `\/superflow:specify [^`]*<slug>`/);
    assert.doesNotMatch(triage, /Spawn superflow:planner/);
  });

  test('sends a bug to /superflow:fix, red first in every tier', () => {
    assert.match(triage, /- A bug, in any tier: \*\*Next step:\*\*[^\n]*\n\s*Prompt: `\/superflow:fix </);
    assert.match(triage, /^Route: tweak \| build \| fix \| specify first$/m);
  });
});

describe('night', () => {
  test('loads the config at step 0 and stops without one, before it arms or claims anything (criterion 14)', () => {
    const night = fs.readFileSync(path.join(SKILLS, 'night', 'SKILL.md'), 'utf8');
    const step0 = night.indexOf('## 0. Load the config first');
    assert.ok(step0 >= 0, 'night has no step 0');
    assert.ok(step0 < night.indexOf('## 1. Arm'), 'step 0 comes before arming');
    assert.match(night.slice(step0, night.indexOf('## 1. Arm')).replace(/\s+/g, ' '), /Arm nothing, claim nothing and write nothing/);
  });
});

describe('eval prompts (D23)', () => {
  const EVALS = path.join(PLUGIN, 'evals');
  const cases = fs
    .readdirSync(EVALS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(EVALS, d.name, 'prompt.md')))
    .map((d) => {
      const text = fs.readFileSync(path.join(EVALS, d.name, 'prompt.md'), 'utf8');
      const head = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
      return { name: d.name, tools: head.match(/^allowed_tools:\s*\[(.*)\]/m)?.[1].split(',').map((t) => t.trim()) ?? [], body: text.slice(text.indexOf('---', 3) + 3).trim() };
    });

  test('finds the eval cases', () => {
    assert.ok(cases.length >= 15, `only ${cases.length} cases`);
  });

  for (const c of cases) {
    test(`${c.name} allows Bash, so the skill's step 0 can load the config`, () => {
      assert.ok(c.tools.includes('Bash'), `allowed_tools: ${c.tools.join(', ')}`);
    });

    const flagged = Object.keys(D9).find((s) => D9[s].flag && new RegExp(`superflow:${s}\\b`).test(c.body));
    if (flagged) {
      test(`${c.name} starts ${flagged} with its slash command, since Claude cannot invoke a flagged skill`, () => {
        assert.ok(c.body.startsWith(`/superflow:${flagged}`), c.body.slice(0, 80));
      });
    }
  }
});
