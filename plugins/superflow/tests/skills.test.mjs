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

/**
 * Why a one-line YAML value would not parse, or null. Plain values may not hold `: ` or ` #` and may
 * not start with an indicator; quoted values close their quote at the end; a flow list closes too.
 */
function yamlProblem(value, key = '') {
  if (value === '') return null;
  if (['description', 'argument-hint'].includes(key) && value.startsWith('[')) return 'a list where a string belongs (quote it)';
  if (value.startsWith('"')) return /^"(?:[^"\\]|\\.)*"$/.test(value) ? null : 'unclosed double quote';
  if (value.startsWith("'")) return /^'(?:[^']|'')*'$/.test(value) ? null : 'unclosed single quote';
  if (value.startsWith('[')) return /^\[[^[\]{}]*\]$/.test(value) ? null : 'text after a flow list';
  if (/^[-?:,\]{}#&*!|>%@`]/.test(value)) return 'starts with a YAML indicator';
  if (/: |:$/.test(value)) return 'plain value holds ": " (quote it, or reword)';
  if (/ #/.test(value)) return 'plain value holds " #" (quote it)';
  return null;
}

/** A one-line YAML value without its quotes. */
function unquote(value) {
  if (/^".*"$/.test(value)) return JSON.parse(value);
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

/** The frontmatter of a SKILL.md: top-level keys to values, and the lines YAML would reject. */
function frontmatter(file) {
  const block = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(block, `${file} has no frontmatter`);
  const fields = new Map();
  const problems = [];
  for (const line of block[1].split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (!m) continue;
    const value = m[2].trim();
    const problem = yamlProblem(value, m[1]);
    if (problem) problems.push(`${m[1]}: ${problem}`);
    fields.set(m[1], unquote(value));
  }
  fields.problems = problems;
  return fields;
}

const skills = fs
  .readdirSync(SKILLS, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(SKILLS, d.name, 'SKILL.md')))
  .map((d) => ({ name: d.name, fields: frontmatter(path.join(SKILLS, d.name, 'SKILL.md')) }));

describe('the YAML check', () => {
  test('rejects a plain value with ": ", text after a flow list and an open quote, and accepts the rest', () => {
    assert.match(yamlProblem('Builds a task: end to end'), /": "/);
    assert.match(yamlProblem('[--until <HH:MM>] [--resumable]'), /flow list/);
    assert.match(yamlProblem('"open'), /double quote/);
    assert.match(yamlProblem('`code` first'), /indicator/);
    assert.match(yamlProblem('[focus area or folder]', 'argument-hint'), /a list where a string belongs/);
    assert.equal(yamlProblem('[Read, Grep]', 'tools'), null);
    for (const ok of ['Builds one T1 task, end to end.', '"[focus area or folder]"', '"<bug report: what happens>"', 'true', '<HH:MM>']) {
      assert.equal(yamlProblem(ok), null, ok);
    }
    assert.equal(unquote('"<a: b>"'), '<a: b>');
  });
});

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
      test('has frontmatter that parses as YAML', () => {
        assert.deepEqual(fields.problems, []);
      });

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
    assert.match(triage, /- T2 or T3: \*\*Next step:\*\*[^\n]*\n\s*Prompt: `\/superflow:specify [^`]*, tier Tn, risk paths: [^`]*<slug>`/);
    assert.doesNotMatch(triage, /Spawn superflow:planner/);
  });

  test('specify takes the slug triage chose', () => {
    const specify = fs.readFileSync(path.join(SKILLS, 'specify', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(specify, /Slug: the `slug <slug>` part of the request \(as `\/superflow:triage` prints it\), else/);
  });

  test('sends a bug to /superflow:fix, red first in every tier', () => {
    assert.match(triage, /- A bug, in any tier: \*\*Next step:\*\*[^\n]*\n\s*Prompt: `\/superflow:fix </);
    assert.match(triage, /^Route: tweak \| build \| fix \| specify first$/m);
    assert.match(triage, /^\| T1 \| [^|]* \| a bug: `\/superflow:fix`; anything else: `\/superflow:build`/m);
  });
});

describe('report', () => {
  const report = fs.readFileSync(path.join(SKILLS, 'report', 'SKILL.md'), 'utf8');

  test('says in its description when it runs, now that Claude may start it', () => {
    assert.match(skills.find((s) => s.name === 'report').fields.get('description'), /Run by night at the end of a run, or with --digest/);
  });

  test('does not close a running or paused run when it was started without a request to end one', () => {
    assert.match(report.replace(/\s+/g, ' '), /started this skill without a request to end a run[^.]*and the run is `running` or `paused`: do not close it/);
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

/** The skill an eval prompt starts: its leading slash command, or the skill it asks Claude to run. */
function startedSkill(body) {
  const m = body.match(/^\/superflow:([\w-]+)/) ?? body.match(/^Run the (?:skill superflow:([\w-]+)|superflow ([\w-]+) skill)/);
  return m ? m.slice(1).find(Boolean) : null;
}

describe('eval prompts (D23)', () => {
  test('the started skill comes from the start of the prompt, not from a name it mentions later', () => {
    assert.equal(startedSkill('/superflow:queue Fix the footer; /superflow:specify is not run here'), 'queue');
    assert.equal(startedSkill('Run the superflow upgrade skill'), 'upgrade');
    assert.equal(startedSkill('Run the skill superflow:fix with the report'), 'fix');
    assert.equal(startedSkill('Explain /superflow:specify'), null);
  });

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

    const loaded = path.join(EVALS, c.name, 'graders', 'skill-loaded.md');
    if (fs.existsSync(loaded)) {
      test(`${c.name} proves the skill ran with text its prompt does not already hold`, () => {
        const pattern = unquote(fs.readFileSync(loaded, 'utf8').match(/^pattern:\s*(.+)$/m)[1].trim());
        assert.doesNotMatch(c.body, new RegExp(pattern));
      });
    }

    const started = startedSkill(c.body);
    test(`${c.name} starts a skill the D9 table knows`, () => {
      assert.ok(started && Object.hasOwn(D9, started), c.body.slice(0, 80));
    });
    if (started && D9[started]?.flag) {
      test(`${c.name} starts ${started} with its slash command, since Claude cannot invoke a flagged skill`, () => {
        assert.ok(c.body.startsWith(`/superflow:${started} `) || c.body === `/superflow:${started}`, c.body.slice(0, 80));
      });
    }
  }
});

describe('night skills on one night branch (criteria 18, 19, 23)', () => {
  const read = (name) => fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf8');

  test('the hidden line review posts is the one night-branch.mjs merge reads, for each Codex value', async () => {
    const { latestReview } = await import('../scripts/night-branch.mjs');
    const template = read('review').match(/`(<!-- superflow-review [^`]*-->)`/)?.[1];
    assert.ok(template, 'review has no hidden review line');
    const head = 'a'.repeat(40);
    for (const codex of ['yes', 'no', 'unavailable']) {
      const body = `Verdict: APPROVE\n\n${template.replace('<APPROVE|CHANGES>', 'APPROVE').replace(/head=<[^>]+>/, `head=${head}`).replace('<yes|no|unavailable>', codex)}\n`;
      assert.deepEqual(latestReview([{ user: { login: 'dev' }, body }], head, 'dev'), { verdict: 'APPROVE', head, codex });
    }
  });

  test('night runs every step through night-branch.mjs and keeps none of the 0.5 merge route', () => {
    const night = read('night');
    for (const cmd of ['start', 'task <id>', 'window', 'merge <pr>', 'finish']) assert.ok(night.includes(`<nb> ${cmd}`), `night does not run night-branch.mjs ${cmd}`);
    assert.ok(night.includes('`<nb>` below is `node "${CLAUDE_PLUGIN_ROOT}/scripts/night-branch.mjs"`'));
    assert.doesNotMatch(night, /queue\.mjs" route|<q> route|night\.merge|--squash --match-head-commit <sha>`/);
    assert.match(night, /never `gh pr merge`/);
    assert.match(night, /`gh pr create --base <night>`/);
  });

  test('an armed call completes an earlier night that ended before its final PR, before it reopens the run (D22)', () => {
    const night = read('night');
    const step3 = night.slice(night.indexOf('## 3. Preconditions'), night.indexOf('## 4. Night branch'));
    const check = step3.indexOf('`night.finish.done` is not true');
    assert.ok(check > 0, 'step 3 does not look for an unfinished night');
    assert.ok(check < step3.indexOf('`<q> run running --session'), 'the check comes after run running, which refuses a finished run');
    const flat = step3.replace(/\s+/g, ' ');
    assert.match(flat, /`runStatus` is `finished` or `stopped`, or `paused` while this call armed the run in step 1/);
    assert.match(flat, /if it is `paused`, `<q> run finished --session \$\{CLAUDE_SESSION_ID\}` first; run `<nb> finish`/);
    assert.match(flat, /This night runs no task/);
  });

  test('the routed skills take the night branch as their base and never rebase', () => {
    const night = read('night').replace(/\s+/g, ' ');
    assert.match(night, /wherever those skills use `<remote>\/<integration>`[^.]*use `<remote>\/<night>`/);
    assert.match(night, /Never rebase the task branch/);
  });

  test('the isolated implementer starts from the task branch and its commits reach it by a fast-forward (spec risk)', () => {
    const night = read('night').replace(/\s+/g, ' ');
    assert.match(night, /run `git reset --hard <branch>` \(the task branch/);
    assert.match(night, /`git -C "<worktree>" merge --ff-only <its last commit>`/);
    assert.doesNotMatch(night, /no `isolation: worktree` for it/);
    // A later round by SendMessage resets only: the guard refuses a second .agent-scope write.
    assert.match(night, /A later round sent to the same implementer \(SendMessage[^)]*\) starts with `git reset --hard <branch>` only/);
    // Its worktree lives until the task ends; removals run from the main checkout and never defer.
    assert.match(night, /Keep its worktree until the task ends: step 7 removes it/);
    assert.match(night, /`cd "<main checkout>"` \(the guard refuses a removal from inside a task worktree\)/);
    assert.match(night, /A refused removal is never a deferral/);
    // The return checks run on the implementer's own commits, so a send-back can still rewrite them.
    assert.match(night, /run the routed skill's return checks \(commits, test first\) on its own commits/);
    // A deferral removes the implementer worktrees whose work came over; the report names what is left.
    const report = read('report').replace(/\s+/g, ' ');
    assert.match(report, /Leftovers: `git worktree list`\. The run's leftovers are the linked worktrees whose `\.agent-scope` reads `run: <runId>`/);
    assert.match(report, /give its worktree, its local branch and its remote branch/);
    assert.match(report, /`git push <remote> --delete <branch>` also closes its PR/);
    // The check comes before the set, so the reason can name the branch that holds the only copy.
    const defer = night.slice(night.indexOf('5. Defer.'));
    assert.ok(defer.indexOf('git merge-base --is-ancestor <its last commit> <branch>') < defer.indexOf('<q> set <id> deferred'), 'the ancestor check comes after the set');
    assert.match(defer, /holds the only copy of its work, so name its branch in the reason/);
    assert.match(defer, /Remove only those implementer worktrees whose last commit is on the task branch/);
  });

  test('report links the final pull request from the shared body and never releases the marker itself', () => {
    const report = read('report');
    assert.match(report, /night-branch\.mjs" body/);
    assert.match(report, /finalPr\.held/);
    assert.match(report, /finish\.empty/);
    assert.doesNotMatch(report, /^#+ .*Release/m);
    assert.match(report, /This skill never removes the marker or the sleep lock/);
  });

  test('queue writes no merge, base or hotfix line, which validate refuses', () => {
    const block = read('queue').match(/```\nPlanned:[\s\S]*?```/)?.[0];
    assert.ok(block, 'queue shows no queue format');
    assert.doesNotMatch(block, /^- (merge|base|hotfix):/m);
  });
});
