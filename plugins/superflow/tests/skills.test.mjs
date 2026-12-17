// Invocation guarantees of every skill (spec criterion 13): `disable-model-invocation` exactly as
// decision D9 marks it, no `allowed-tools` or `hooks` on a skill that runs in a night session, and a
// description of at most 200 characters that starts with the skill's main use (D11).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unquote, yamlProblem } from './helpers.mjs';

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
  prove: { flag: false, night: true, mainUse: 'Proves each acceptance criterion with evidence produced in this run' },
  delegate: { flag: false, night: true, mainUse: 'Gets a read-only second opinion' },
  night: { flag: false, night: true, mainUse: 'Works the planned night queue' },
  report: { flag: false, night: true, mainUse: 'Writes the report that ends a night run' },
  launch: { flag: false, night: false, mainUse: 'Walks the go-live list' },
  guide: { flag: false, night: false, mainUse: 'Shows where the work stands' },
  nextjs: { flag: false, night: false, mainUse: 'Guides work on a Next.js app' },
  payload: { flag: false, night: false, mainUse: 'Guides Payload CMS schema work' },
  rust: { flag: false, night: false, mainUse: 'Guides Rust work' },
  tauri: { flag: false, night: false, mainUse: 'Guides Tauri v2 apps' },
  specify: { flag: true, night: false, mainUse: 'Writes the spec for a T2 or T3 feature' },
  align: { flag: true, night: false, mainUse: "Checks a repo's docs and agent setup" },
  upgrade: { flag: true, night: false, mainUse: 'Plans dependency updates' },
  queue: { flag: true, night: false, mainUse: 'Plans an unattended night run' },
  init: { flag: true, night: false, mainUse: 'Sets up Superflow in a project' },
  grill: { flag: true, night: false, mainUse: 'Grills a vague idea into a brief' },
  decide: { flag: true, night: false, mainUse: 'Records a decision' },
  research: { flag: true, night: false, mainUse: 'Researches one question' },
  design: { flag: true, night: false, mainUse: 'Designs the screens of a spec' },
  audit: { flag: true, night: false, mainUse: 'Audits a web or Tauri app' },
  handoff: { flag: true, night: false, mainUse: 'Writes a dated handoff note' },
  learn: { flag: true, night: false, mainUse: 'Turns a lesson from this session or a night report into drafted changes' },
};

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

const EVALS = path.join(PLUGIN, 'evals');

/** A one-line YAML list (`[a, b]`) as an array. */
const list = (value) => value?.split(',').map((t) => t.trim()).filter(Boolean) ?? [];

/** Every eval case: its name, tools, tags, prompt body and graders (file name to frontmatter fields). */
const cases = fs
  .readdirSync(EVALS, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(EVALS, d.name, 'prompt.md')))
  .map((d) => {
    const text = fs.readFileSync(path.join(EVALS, d.name, 'prompt.md'), 'utf8');
    const head = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    const gdir = path.join(EVALS, d.name, 'graders');
    const graders = new Map();
    for (const f of fs.existsSync(gdir) ? fs.readdirSync(gdir).filter((n) => n.endsWith('.md')) : []) {
      graders.set(f.replace(/\.md$/, ''), frontmatter(path.join(gdir, f)));
    }
    return {
      name: d.name,
      tools: list(head.match(/^allowed_tools:\s*\[(.*)\]/m)?.[1]),
      tags: list(head.match(/^tags:\s*\[(.*)\]/m)?.[1]),
      body: text.slice(text.indexOf('---', 3) + 3).trim(),
      graders,
    };
  });

/** The skill a `no-trigger` case must not start: its `not-triggered` grader names it. */
function untriggered(c) {
  const g = c.graders.get('not-triggered');
  // min 0 too: a tool_used grader expects at least one call unless it says otherwise.
  return g?.get('type') === 'tool_used' && g.get('tool') === 'Skill' && g.get('min') === '0' && g.get('max') === '0' ? g.get('input_match')?.match(/^superflow:([\w-]+)$/)?.[1] ?? null : null;
}

/** The skill a case expects Claude to load itself: its `skill-invoked` grader names it. */
function invoked(c) {
  const g = c.graders.get('skill-invoked');
  if (g?.get('type') !== 'tool_used' || g.get('tool') !== 'Skill') return null;
  const min = Number(g.get('min') ?? '1');
  const max = g.has('max') ? Number(g.get('max')) : Infinity;
  return min >= 1 && max >= 1 ? g.get('input_match')?.match(/^superflow:([\w-]+)$/)?.[1] ?? null : null;
}

/** The `paths` list of a SKILL.md frontmatter (`paths:` then `  - "<glob>"` lines), or null. */
function pathsOf(file) {
  const block = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const m = block.match(/^paths:[ \t]*\r?\n((?:[ \t]+-[ \t]+.*(?:\r?\n|$))+)/m);
  return m ? m[1].split(/\r?\n/).filter((l) => l.trim()).map((l) => unquote(l.replace(/^\s+-\s+/, '').trim())) : null;
}

/** A text as a regular expression that matches it literally. */
const escRe = (s) => s.replace(/[.*+?^$|()[\]{}\\]/g, (m) => '\\' + m);

/**
 * A `paths` glob as a regular expression over a POSIX path relative to the project root, read the
 * gitignore way: a glob without a slash matches at any depth, and `{a,b}` is either.
 */
function globRe(glob) {
  let re = '';
  let braces = 0;
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      re += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '{') {
      braces++;
      re += '(?:';
    } else if (ch === '}' && braces) {
      braces--;
      re += ')';
    } else if (ch === ',' && braces) re += '|';
    else re += escRe(ch);
  }
  return new RegExp('^' + (glob.includes('/') ? '' : '(?:.*/)?') + re + '$');
}

/** A prompt token without the punctuation and the unmatched or wrapping parentheses around it. */
function trimToken(token) {
  const count = (s, c) => s.split(c).length - 1;
  // Balanced: no prefix closes more parentheses than it opens, and the counts match.
  const balanced = (s) => {
    let depth = 0;
    for (const ch of s) if ((depth += ch === '(' ? 1 : ch === ')' ? -1 : 0) < 0) return false;
    return depth === 0;
  };
  for (let t = token; ; ) {
    let u = t.replace(/[.,;:]+$/, '');
    if (u.endsWith(')') && count(u, ')') > count(u, '(')) u = u.slice(0, -1);
    else if (u.startsWith('(') && count(u, '(') > count(u, ')')) u = u.slice(1);
    else if (u.startsWith('(') && u.endsWith(')') && balanced(u.slice(1, -1))) u = u.slice(1, -1);
    if (u === t) return t;
    t = u;
  }
}

/** The file paths a prompt names: tokens with a slash or ending in a dot extension. */
const namedPaths = (body) =>
  [...body.matchAll(/[\w@()[\]./-]+/g)].map((m) => trimToken(m[0])).filter((t) => t.includes('/') || /\w\.[a-z]\w{0,5}$/i.test(t));

/** Whether a scaffold script writes the file: a redirect into it (`> path` or `>> path`). */
const writes = (script, p) => new RegExp('>>?\\s*["\']?' + escRe(p) + '["\']?(?:\\s|$)', 'm').test(script);

const SKILL_FILE = (name) => path.join(SKILLS, name, 'SKILL.md');

describe('eval prompts (D23)', () => {
  test('the started skill comes from the start of the prompt, not from a name it mentions later', () => {
    assert.equal(startedSkill('/superflow:queue Fix the footer; /superflow:specify is not run here'), 'queue');
    assert.equal(startedSkill('Run the superflow upgrade skill'), 'upgrade');
    assert.equal(startedSkill('Run the skill superflow:fix with the report'), 'fix');
    assert.equal(startedSkill('Explain /superflow:specify'), null);
  });

  test('the file-trigger check matches paths globs and finds the paths a prompt names', () => {
    assert.ok(globRe('app/**').test('app/about/page.tsx'));
    assert.ok(globRe('**/*.rs').test('src/lib.rs') && globRe('**/*.rs').test('lib.rs'));
    assert.ok(globRe('next.config.*').test('next.config.ts'));
    assert.ok(!globRe('src/app/**').test('app/page.tsx'));
    assert.ok(!globRe('**/*.rs').test('src/lib.rsx'));
    assert.ok(globRe('proxy.*').test('proxy.ts') && globRe('proxy.*').test('src/proxy.ts') && !globRe('proxy.*').test('src/proxyx.ts'));
    assert.ok(globRe('src/**/*.{ts,tsx}').test('src/a/b.tsx') && !globRe('src/**/*.{ts,tsx}').test('src/a/b.js'));
    assert.deepEqual(namedPaths('Fix the title in app/(site)/about/page.tsx, then README.md.'), ['app/(site)/about/page.tsx', 'README.md']);
    assert.deepEqual(namedPaths('Set it in next.config.ts (and src-tauri/tauri.conf.json).'), ['next.config.ts', 'src-tauri/tauri.conf.json']);
    assert.deepEqual(namedPaths('Move it to (site)/(home) now.'), ['(site)/(home)']);
    assert.ok(globRe('**/src-tauri/**').test('apps/desktop/src-tauri/capabilities/a.json') && globRe('**/src-tauri/**').test('src-tauri/src/lib.rs'));
    assert.deepEqual(namedPaths('See (app/about/page.tsx). Then app/(site)/page.tsx, and the Payload/CMS posts.'), ['app/about/page.tsx', 'app/(site)/page.tsx', 'Payload/CMS']);
    assert.ok(writes("mkdir -p app/about\ncat > app/about/page.tsx <<'TSX'\n", 'app/about/page.tsx'));
    assert.ok(writes('printf x >> "app/(site)/page.tsx"\n', 'app/(site)/page.tsx'));
    assert.ok(!writes('printf x > app/about/page.tsx.bak\n', 'app/about/page.tsx'));
    assert.ok(!writes('cat app/about/page.tsx > x\n', 'app/about/page.tsx'));
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-paths-')), 'SKILL.md');
    fs.writeFileSync(file, '---\nname: x\npaths:\n  - "**/*.rs"\n  - Cargo.toml\ndescription: y\n---\n');
    assert.deepEqual(pathsOf(file), ['**/*.rs', 'Cargo.toml']);
    fs.writeFileSync(file, '---\nname: x\ndescription: y\n---\n');
    assert.equal(pathsOf(file), null);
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
    if (c.tags.includes('file-trigger')) {
      // A stack skill triggers on the file at hand (criterion 29): a plain request about a file its
      // `paths` match, naming no skill, that Claude answers by loading the skill through the Skill tool.
      test(`${c.name} asks about a file the paths of the skill it expects match, and names no skill`, () => {
        const skill = invoked(c);
        assert.ok(skill && Object.hasOwn(D9, skill), 'graders/skill-invoked.md: tool_used, tool Skill, input_match superflow:<skill>, min 1');
        assert.ok(!D9[skill].flag, `${skill} is flagged, so Claude cannot load it`);
        const globs = fs.existsSync(SKILL_FILE(skill)) ? pathsOf(SKILL_FILE(skill)) : null;
        assert.ok(globs?.length, `${skill} declares no paths`);
        assert.equal(started, null, 'a file-trigger prompt starts no skill');
        const scaffold = path.join(EVALS, c.name, 'scaffold.sh');
        const script = fs.existsSync(scaffold) ? fs.readFileSync(scaffold, 'utf8') : '';
        const hits = namedPaths(c.body).filter((p) => globs.some((g) => globRe(g).test(p)) && writes(script, p));
        assert.ok(hits.length, `no path in the prompt both matches ${globs.join(', ')} and is written by scaffold.sh`);
        // Those file paths may hold the skill's name (src-tauri/); the words around them may not.
        const words = hits.reduce((text, p) => text.split(p).join(' '), c.body);
        assert.doesNotMatch(words, new RegExp('superflow|\\bskill\\b|\\b' + skill + '\\b', 'i'));
      });
    } else if (c.tags.includes('no-trigger')) {
      // A should-not-trigger case is a plain request near a skill's use: it may start no skill.
      test(`${c.name} names the skill it must not start, and its prompt does not start it`, () => {
        const skill = untriggered(c);
        assert.ok(skill && Object.hasOwn(D9, skill), 'graders/not-triggered.md: tool_used, tool Skill, min 0, max 0, input_match superflow:<skill>');
        assert.notEqual(started, skill);
        assert.ok(!started || Object.hasOwn(D9, started), c.body.slice(0, 80));
      });
    } else {
      test(`${c.name} starts a skill the D9 table knows`, () => {
        assert.ok(started && Object.hasOwn(D9, started), c.body.slice(0, 80));
      });
    }
    if (started && D9[started]?.flag) {
      test(`${c.name} starts ${started} with its slash command, since Claude cannot invoke a flagged skill`, () => {
        assert.ok(c.body.startsWith(`/superflow:${started} `) || c.body === `/superflow:${started}`, c.body.slice(0, 80));
      });
    }
  }
});

// The 11 process skills of task document 5.4 (criterion 24), checked once each exists.
const PROCESS_SKILLS = ['prove', 'audit', 'init', 'grill', 'research', 'decide', 'design', 'launch', 'handoff', 'delegate', 'learn'];

/** The body of a SKILL.md or reference: the text after the frontmatter. */
const bodyOf = (text) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

/** The files a skill text points to inside the plugin's skills folder, as paths relative to it. */
function skillFileRefs(text) {
  const out = new Set();
  for (const m of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/([\w./-]+)/g)) out.add(m[1].replace(/[.,;:]+$/, ''));
  for (const m of text.matchAll(/\]\((?!https?:)([^)#\s]+)\)/g)) out.add(`<relative>/${m[1]}`);
  return [...out];
}

describe('the process skills (criterion 24)', () => {
  test('the reference check finds plugin-root and relative links', () => {
    assert.deepEqual(skillFileRefs('Read `${CLAUDE_PLUGIN_ROOT}/skills/audit/references/checks.md`. See [x](references/y.md) and [d](https://x.test).'), ['audit/references/checks.md', '<relative>/references/y.md']);
  });

  for (const name of PROCESS_SKILLS.filter((s) => skills.some((k) => k.name === s))) {
    describe(name, () => {
      const dir = path.join(SKILLS, name);
      const body = bodyOf(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));

      test('has a body of at most 150 lines', () => {
        const lines = body.trimEnd().split(/\r?\n/).length;
        assert.ok(lines <= 150, `${lines} lines`);
      });

      test('points only to its own references, by plugin root, and they point to nothing further', () => {
        const refs = skillFileRefs(body);
        for (const ref of refs) {
          assert.ok(!ref.startsWith('<relative>/'), `use \${CLAUDE_PLUGIN_ROOT}/skills/${name}/...: ${ref}`);
          assert.ok(ref.startsWith(`${name}/references/`), `${ref} is not one of ${name}'s references`);
          const file = path.join(SKILLS, ref);
          assert.ok(fs.existsSync(file), `${ref} does not exist`);
          assert.deepEqual(skillFileRefs(fs.readFileSync(file, 'utf8')), [], `${ref} points further`);
        }
        const refDir = path.join(dir, 'references');
        for (const f of fs.existsSync(refDir) ? fs.readdirSync(refDir) : []) {
          assert.ok(refs.includes(`${name}/references/${f}`), `references/${f} is never named by SKILL.md`);
        }
      });

      test('ends its reply with the next command to type', () => {
        const tail = body.trimEnd().split(/\r?\n/).slice(-6).join('\n');
        assert.match(tail, /^\*\*Next step:\*\*/m);
        assert.match(tail, /^Prompt: `\/superflow:[\w-]+[^`]*`$/m);
      });

      test('has a should-trigger, a should-not-trigger and a behaviour eval', () => {
        const trigger = cases.find((c) => c.name === `${name}-trigger`);
        assert.ok(trigger?.tags.includes('trigger'), `evals/${name}-trigger with tags [trigger]`);
        assert.equal(startedSkill(trigger.body), name);
        if (D9[name].flag) {
          // A slash command expands into the prompt, so no Skill call shows: text only the skill writes does.
          assert.equal(trigger.graders.get('skill-loaded')?.get('type'), 'regex', `${trigger.name}: graders/skill-loaded.md`);
        } else {
          const g = trigger.graders.get('skill-invoked');
          assert.ok(g?.get('type') === 'tool_used' && g.get('tool') === 'Skill' && g.get('input_match') === `superflow:${name}`, `${trigger.name}: graders/skill-invoked.md`);
        }
        const none = cases.find((c) => c.name === `${name}-no-trigger`);
        assert.ok(none?.tags.includes('no-trigger'), `evals/${name}-no-trigger with tags [no-trigger]`);
        assert.equal(untriggered(none), name);
        const behaviour = cases.filter((c) => startedSkill(c.body) === name && !c.tags.includes('trigger') && !c.tags.includes('no-trigger'));
        assert.ok(behaviour.length >= 1, `no behaviour eval starts ${name}`);
      });
    });
  }
});

// The stack skills of task document 5.5 (criterion 29, D10), checked once each exists: listed, with
// `paths`, short, pointing to the makers' docs, and loadable in any session.
const STACK_SKILLS = { nextjs: 'https://nextjs.org/docs', payload: 'https://payloadcms.com/docs', rust: 'https://doc.rust-lang.org/', tauri: 'https://v2.tauri.app/' };

describe('the stack skills (criterion 29)', () => {
  for (const name of Object.keys(STACK_SKILLS).filter((s) => skills.some((k) => k.name === s))) {
    describe(name, () => {
      const file = SKILL_FILE(name);
      const fields = skills.find((k) => k.name === name).fields;
      const body = bodyOf(fs.readFileSync(file, 'utf8'));

      test('declares paths as a YAML list of globs relative to the project root (D10)', () => {
        const globs = pathsOf(file);
        assert.ok(globs?.length, 'paths:\n  - "<glob>"');
        for (const g of globs) assert.ok(!/^\/|^[A-Za-z]:|\.\.|\\/.test(g), g);
      });

      test('loads in any session: no allowed-tools, hooks, fork or shell injection, which a night build or a headless run would refuse', () => {
        for (const key of ['allowed-tools', 'hooks', 'context', 'disable-model-invocation']) assert.equal(fields.has(key), false, key);
        // A `!` command the session may not run fails the whole skill load, inline or fenced.
        assert.doesNotMatch(body, /!`/);
        assert.doesNotMatch(body, /^\s*(?:`{3,}|~{3,})!/m);
      });

      test('is short, with one reference at most, and points to the maker\'s docs instead of copying them', () => {
        const lines = body.trimEnd().split(/\r?\n/).length;
        assert.ok(lines <= 100, `${lines} lines`);
        const refs = skillFileRefs(body);
        assert.ok(refs.length <= 1, refs.join(', '));
        for (const ref of refs) assert.ok(ref.startsWith(`${name}/references/`) && fs.existsSync(path.join(SKILLS, ref)), ref);
        assert.ok(body.includes(STACK_SKILLS[name]), `no link to ${STACK_SKILLS[name]}`);
      });

      test('has a file-match trigger eval, a should-not-trigger eval and a behaviour eval', () => {
        const trigger = cases.find((c) => c.name === `${name}-trigger`);
        assert.ok(trigger?.tags.includes('trigger') && trigger.tags.includes('file-trigger'), `evals/${name}-trigger with tags [trigger, file-trigger]`);
        assert.equal(invoked(trigger), name);
        const none = cases.find((c) => c.name === `${name}-no-trigger`);
        assert.ok(none?.tags.includes('no-trigger'), `evals/${name}-no-trigger with tags [no-trigger]`);
        assert.equal(untriggered(none), name);
        const behaviour = cases.filter((c) => startedSkill(c.body) === name && !c.tags.includes('trigger') && !c.tags.includes('no-trigger'));
        assert.ok(behaviour.length >= 1, `no behaviour eval starts ${name}`);
      });
    });
  }

  const flat = (name) => fs.readFileSync(SKILL_FILE(name), 'utf8').replace(/\s+/g, ' ');

  test('build, specify and fix hand the stack skills of the files at hand to their agents, and review checks against them (D10)', () => {
    assert.match(flat('review'), /the stack skill files of the changed files \(as `\/superflow:build` step 1 picks them\)/);
    const build = flat('build');
    for (const name of Object.keys(STACK_SKILLS).filter((s) => skills.some((k) => k.name === s))) {
      assert.ok(build.includes('${CLAUDE_PLUGIN_ROOT}/skills/' + name + '/SKILL.md'), name);
    }
    assert.match(build, /the `paths` in its frontmatter match the task's files/);
    assert.match(build, /Agents cannot load a skill, so their briefs name these files to read/);
    assert.match(build, /the stack skill files of step 1 to read first/);
    const fix = flat('fix');
    assert.match(fix, /When they return, read the stack skills of the files involved, as `\/superflow:build` step 1 picks them, before reproducing/);
    assert.match(fix, /the stack skill files of step 1/);
    assert.match(flat('specify'), /the stack skill files the feature touches, as `\/superflow:build` step 1 picks them, for the planner to read first/);
  });

  test('nextjs works from the installed version\'s docs, keeps the managed AGENTS.md block, and checks through the dev server', { skip: !fs.existsSync(SKILL_FILE('nextjs')) }, () => {
    const text = flat('nextjs');
    assert.match(text, /read `version` in `node_modules\/next\/package\.json`/);
    assert.match(text, /`AGENTS\.md` holds a block between `<!-- BEGIN:nextjs-agent-rules -->` and `<!-- END:nextjs-agent-rules -->`/);
    assert.match(text, /Never edit between the markers/);
    assert.match(text, /the docs ship in `node_modules\/next\/dist\/docs\/` \(16\.2 on\), with an `llms\.txt` index/);
    assert.match(text, /no `llms\.txt` there, grep the `\.md` files\. Older than 16\.2, or no such folder: https:\/\/nextjs\.org\/docs for that major version/);
    assert.match(text, /Never write an API from memory of another version/);
    for (const s of ['cacheComponents: true', "'use cache'", 'generateMetadata', 'metadataBase', 'next-dev-loop', '/_next/mcp', 'playwright-cli', '.next/dev/lock']) assert.ok(text.includes(s), s);
    assert.match(text, /Never install a tool from here/);
  });

  test('payload pins the official plugin to the 3.x branch for Payload 3 and holds the schema workflow the vendor skill does not', { skip: !fs.existsSync(SKILL_FILE('payload')) }, () => {
    const text = flat('payload');
    // D15, confirmed in task 5.1: the add command stores ref 3.x and install takes tools/claude-plugin from it.
    assert.match(text, /`\/plugin marketplace add payloadcms\/payload#3\.x`, then `\/plugin install payload@payload-marketplace`/);
    assert.match(text, /"ref": "3\.x"/);
    assert.match(text, /`node_modules\/payload\/skills\/payload\/SKILL\.md`/);
    assert.match(text, /Never copy it or import it into `CLAUDE\.md`/);
    assert.match(text, /Never install it from here/);
    for (const s of ['payload generate:types', 'payload migrate:create', 'payload migrate:fresh', 'overrideAccess: false', 'prodMigrations']) assert.ok(text.includes(s), s);
    assert.match(text, /Never edit these generated files by hand/);
    // `migrate:create` diffs the config against the last migration's snapshot, not the database.
    assert.match(text, /`payload migrate:create <name>`, which compares the config with the last migration's snapshot/);
    assert.match(text, /a migration file from another branch left untracked in the folder \(remove it and create the migration again\)/);
    assert.match(text, /edit the migration's `\.ts` file \(yours once created; never its `\.json` snapshot\)/);
    assert.match(text, /"enabledPlugins": \{ "payload@payload-marketplace": true \}/);
    assert.match(text, /only against a local throwaway database whose URL you read first/);
    assert.match(text, /stop and show it to the user; never answer it for them/);
    assert.match(text, /Use top-level `await`/);
  });

  test('rust writes for the declared toolchain, holds the idioms, errors, lints and tests, and runs the three gate steps in order', { skip: !fs.existsSync(SKILL_FILE('rust')) }, () => {
    const text = flat('rust');
    assert.match(text, /Read `rust-version` and `edition` in `Cargo\.toml`/);
    assert.match(text, /Borrow before you clone/);
    assert.match(text, /No `unwrap\(\)` outside tests and examples/);
    assert.match(text, /Lint levels live in `\[lints\]`/);
    assert.match(text, /`#\[expect\(lint_name, reason = "\.\.\."\)\]` \(Rust 1\.81 or later\)/);
    assert.match(text, /Never weaken a lint level or add `-A` flags to make the gate pass/);
    assert.match(text, /`#\[cfg\(test\)\] mod tests`; integration tests in `tests\/`.*doctests/);
    assert.match(text, /the failing test is committed before the code, for an assertion failure and not a compile error/);
    assert.match(text, /## \d+\. The gate .*1\. `cargo fmt --check`.*2\. `cargo clippy --all-targets -- -D warnings`.*3\. `cargo test`/);
    // Clippy resolves dependencies too: without --locked it may rewrite the lock file the test step then trusts.
    assert.match(text, /`cargo clippy --all-targets --locked -- -D warnings`, `cargo test --locked`/);
  });

  test('tauri keeps capabilities least privilege and holds the command, state, updater, bundling and test traps', { skip: !fs.existsSync(SKILL_FILE('tauri')) }, () => {
    const text = flat('tauri');
    assert.match(text, /Every file in `src-tauri\/capabilities\/` is on unless `app\.security\.capabilities`/);
    assert.match(text, /a window gets the union of the capabilities that name it/);
    assert.match(text, /not a plugin's `\*:default` \(beyond `core:default`\) or a wildcard path/);
    assert.match(text, /with `src-tauri\/` as its Cargo root/);
    assert.match(text, /a second `invoke_handler` call replaces the first/);
    assert.match(text, /compiles and fails at run time/);
    assert.match(text, /with no remote scripts and no `unsafe-eval`/);
    for (const s of ['TAURI_SIGNING_PRIVATE_KEY_PASSWORD', 'bundle.createUpdaterArtifacts: true', 'mockIPC', '@tauri-apps/api/mocks', 'pinned by commit SHA']) assert.ok(text.includes(s), s);
    assert.match(text, /The Rust side follows the `rust` skill too/);
    assert.match(text, /never by hand on one machine for another OS/);
  });
});

describe('build and prove (criterion 25)', () => {
  test('build runs prove for T2 and T3 and puts its table into the Proof section of the PR', () => {
    const build = fs.readFileSync(path.join(SKILLS, 'build', 'SKILL.md'), 'utf8');
    const step = build.slice(build.indexOf('## 7. Prove (T2 and T3)'), build.indexOf('## 8. Pull request'));
    assert.ok(step.length > 30, 'build has no prove step before the pull request');
    const flat = step.replace(/\s+/g, ' ');
    assert.match(flat, /Run the `superflow:prove` skill with `<spec path> <task id>`/);
    assert.match(flat, /T0 and T1 skip this step/);
    assert.match(flat, /A failed row is a blocker finding/);
    assert.match(build.slice(build.indexOf('## 8. Pull request')).replace(/\s+/g, ' '), /T2 and T3: a `## Proof` section \(heading in `languages\.pullRequests`\) after the configured sections, with the `prove` table of step 7/);
  });

  test('prove never calls a row verified without output from this run, and never installs a tool', () => {
    const prove = fs.readFileSync(path.join(SKILLS, 'prove', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(prove, /`verified`: output produced in this run shows the criterion holds/);
    assert.match(prove, /Never `verified` from a report/);
    assert.match(prove, /never install a tool, a browser or a package/);
    for (const s of ['verified', 'failed', 'manual-untested']) assert.ok(prove.includes(`\`${s}\``), s);
    assert.match(prove, /\| # \| Criterion \| Command or artefact \| Result \| Status \|/);
  });

  test('prove keeps its evidence under paths.reports in the main checkout, never under .claude/, and proves a clean checkout', () => {
    const prove = fs.readFileSync(path.join(SKILLS, 'prove', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(prove, /Evidence folder: `<main checkout>\/<paths\.reports>\/proof\/<id>-<YYYYMMDD-HHMM>\/`, a new one per run \(when it exists, add `-2`, `-3` and so on; never write into an earlier run's folder\)/);
    assert.match(prove, /`<main checkout>` is the path on the first `worktree` line of `git worktree list --porcelain`/);
    assert.doesNotMatch(prove, /`[^`]*\.claude\/state\/proof/);
    assert.match(prove, /Uncommitted changes from `build`, or any a check leaves \(both read again after the last check\): prove nothing and hand back the files/);
    assert.match(prove, /A server that answers on the port but runs from another checkout or branch proves nothing here/);
    const build = fs.readFileSync(path.join(SKILLS, 'build', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(build, /When `prove` hands back uncommitted files instead, give them to the implementer to commit or remove, then gate, review and prove again; never discard them yourself/);
  });

  test('prove keeps its evidence out of git, fetches a PR head it lacks, runs only the project setup in a worktree it adds, and removes that worktree', () => {
    const prove = fs.readFileSync(path.join(SKILLS, 'prove', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(prove, /First make `<main checkout>\/<paths\.reports>\/proof\/\.gitignore` hold exactly `\*` \(write it when missing or different\)/);
    assert.match(prove, /a PR: read `body` and `headRefOid` again now \(another head: post nothing, prove it again\), replace only the Proof section/);
    assert.match(prove, /`git fetch <branches\.remote> pull\/<n>\/head` \(a `FETCH_HEAD` other than `headRefOid`: the PR moved, read it again\)/);
    // A PR is proved on the criteria of its own task, as build proves a task.
    assert.match(prove, /the criteria of the spec task the body names \(selected as above\), else of the brief it links, else of the body/);
    assert.match(fs.readFileSync(path.join(SKILLS, 'build', 'SKILL.md'), 'utf8').replace(/\s+/g, ' '), /the spec path and task id \(T2\/T3\)/);
    // The config of the checkout being proven is loaded before its setup runs.
    assert.ok(prove.indexOf('run step 0 again and use its config') < prove.indexOf('run `worktree.setup` if set'), 'setup runs before the config reload');
    assert.match(prove, /in a worktree added here, run `worktree\.setup` if set \(`\{slot\}` `proof-<n>`, `\{path\}` the worktree\)/);
    assert.match(prove, /the only command here that may fetch the locked dependencies/);
    assert.match(prove, /In the checkout chosen, run step 0 again and use its config, spec and brief \(no config there: keep this one's\)/);
    assert.match(prove, /Requests to a local server only \(a host in `guard\.localHosts`\) that runs from this checkout, as for the browser below/);
    assert.match(prove, /Beyond `worktree\.setup` in a worktree this skill adds \(step 1\), never install a tool, a browser or a package to get evidence/);
    assert.match(prove, /`git worktree remove --force <path>` only when `git -C <path> status --porcelain --ignored` lists nothing but `\.agent-scope`, `guard\.removableDirs` folders, root `\.env\*` files and gate records in `\.claude\/state\/gate\/` \(the guard's own rule\); else leave it and name it in the report/);
  });

  test('night writes literal commands and every PR body or comment goes through the Write tool first', () => {
    // The guard checks a command before it runs: at night it refuses a merge whose branch it cannot
    // resolve and a body file it cannot read yet, so either deferred every task of the night run.
    const read = (s) => fs.readFileSync(path.join(SKILLS, s, 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    const night = read('night');
    assert.match(night, /Write every command with literal values: paths, branch names, PR numbers and SHAs as text, never shell variables or command substitutions \(`\$W`, `\$\(git rev-parse HEAD\)`\)/);
    assert.match(night, /A message or body file \(`--body-file`, `git commit -F`\) is written with the Write tool before the command that reads it, never by `printf` or `echo` in the same command/);
    assert.match(night, /`git -C "<worktree>" merge --ff-only <its last commit>` \(the literal path and SHA\)/);
    // In one integration run the night session did a T1 and a T2 task itself, without build, the implementer or prove.
    assert.match(night, /Load the routed skill with the Skill tool, and every skill it or this skill sends you to \(`build` from `fix`, `prove`, `review`\), and follow their steps; never do their work without them: `build` hands the code to the implementer and runs `prove` for T2 and T3/);
    // On Windows the Write tool puts /tmp/x on the current drive while the shell and the guard read the
    // system temp folder, so every skill names one absolute path there.
    assert.match(night, /Give it one absolute path in the system temp folder \(`node -p "require\('os'\)\.tmpdir\(\)"` prints it\), written with forward slashes \(`C:\/Users\/\.\.\.`, as a backslash path loses its backslashes in the shell\) and the same in both tools, named for the task and its head \(`<task id>-<short head>-<what>\.md`\)\. Use the path that command prints: on Windows never a typed `\/tmp\/\.\.\.`, which the Write tool and the shell read as two different folders/);
    assert.match(read('review'), /For a PR, write one comment with the Write tool to a file in the system temp folder \(`node -p "require\('os'\)\.tmpdir\(\)"` prints it\), by its absolute path with forward slashes and named for the PR and its head \(on Windows never a typed `\/tmp\/\.\.\.`: the Write tool and the shell read it as two different folders\), then post it with `gh pr comment <n> --body-file <that path>` as a command of its own/);
    assert.match(read('review'), /asks about one it cannot read yet \(written by `printf` or `echo` in the same command\), which at night is a refusal/);
    assert.match(read('build'), /Write the body with the Write tool, before `gh pr create --body-file <file>`, to a file in the system temp folder by its absolute path with forward slashes \(`node -p "require\('os'\)\.tmpdir\(\)"` prints it; on Windows never a typed `\/tmp\/\.\.\.`: the Write tool and the shell read it as two different folders\), named for the task and its head/);
    assert.match(read('tweak'), /with the body written to that file with the Write tool first \(the guard reads it before the command runs\), at an absolute path in the system temp folder with forward slashes \(`node -p "require\('os'\)\.tmpdir\(\)"` prints it; on Windows never a typed `\/tmp\/\.\.\.`, which the Write tool and the shell read as two different folders\)/);
    assert.match(read('prove'), /write that body with the Write tool to an absolute path in the system temp folder \(what `node -p "require\('os'\)\.tmpdir\(\)"` prints, forward slashes; on Windows not a typed `\/tmp\/\.\.\.`\), then run `gh pr edit <n> --body-file <file>`/);
    const implementer = fs.readFileSync(path.join(PLUGIN, 'agents', 'implementer.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(implementer, /a file for `git commit -F` is written with the Write tool first, at an absolute path in a folder of your own inside the system temp folder \(`node -p "require\('os'\)\.tmpdir\(\)"` prints it\), with forward slashes \(on Windows never a typed `\/tmp\/\.\.\.`, which the Write tool and the shell read as two different folders\), never by `printf` or `echo` in the same command/);
    // Both agents keep scratch files in a folder of their own inside the system temp folder, which is /tmp on Linux.
    for (const agent of [implementer, fs.readFileSync(path.join(PLUGIN, 'agents', 'quick-fixer.md'), 'utf8').replace(/\s+/g, ' ')]) {
      assert.match(agent, /a fresh directory you create inside the system temp folder\), never loose in a shared `\/tmp`/);
    }
  });

  test('prove comments its table on the final night PR, whose body the guard would refuse to edit, and build never merges a failed row', () => {
    const prove = fs.readFileSync(path.join(SKILLS, 'prove', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(prove, /The final night PR instead gets the table as one comment headed `## Proof` \(`gh pr comment <n> --body-file <file>`\)/);
    const build = fs.readFileSync(path.join(SKILLS, 'build', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(build, /a row still failed after that: ask the user \(a night run defers, category review\), and never merge with a failed row/);
    // A new head (docs, review fixes, a rebase) needs fresh proof, as it needs a fresh gate.
    assert.match(build, /Once the PR is open, for T2 and T3 run `prove` again on that head too \(with the PR number\): its rows hold only for the head they ran on/);
    assert.match(fs.readFileSync(path.join(SKILLS, 'night', 'SKILL.md'), 'utf8').replace(/\s+/g, ' '), /push, gate, review the new head and, for T2 and T3, prove it again with the PR number/);
    assert.match(build, /stale base: fetch, rebase, gate again and, for T2 and T3, prove again/);
    // The final night PR keeps its proof in a comment, and review reads it there.
    const review = fs.readFileSync(path.join(SKILLS, 'review', 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(review, /for a PR whose proof is a comment, as on the final PR of a night run, also its latest comment headed `## Proof`, from `gh pr view <n> --comments`; a Proof table for another head is stale/);
  });

  test('the night run and its report hand the final PR to prove in the morning (criterion 25)', () => {
    for (const name of ['night', 'report']) {
      const text = fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf8');
      assert.match(text.slice(text.lastIndexOf('**Next step:**')), /^Prompt: `\/superflow:prove <final PR number>`$/m, name);
    }
  });
});

describe('audit (criterion 26)', () => {
  const audit = () => fs.readFileSync(path.join(SKILLS, 'audit', 'SKILL.md'), 'utf8');
  const checks = () => fs.readFileSync(path.join(SKILLS, 'audit', 'references', 'checks.md'), 'utf8');

  test('runs in a forked subagent and documents without fixing, installing or committing', () => {
    const text = audit();
    assert.match(text, /^context: fork$/m);
    const flat = text.replace(/\s+/g, ' ');
    assert.match(flat, /An audit documents; it never fixes/);
    assert.match(flat, /never runs a fixing command \(`npm audit fix`, `cargo update`, a formatter, `--fix` of a linter\), never installs a tool or package, and never commits, pushes or deploys/);
    assert.match(flat, /Never install one, and never `npx` a package that is not installed/);
    assert.match(checks().replace(/\s+/g, ' '), /Never `audit fix`, never an update, never a lockfile change/);
    // It never builds or starts the app, never sends data in a measured interaction, and keeps cargo
    // off the lockfile (the advisory tools fetch only their own database).
    const refFlat = checks().replace(/\s+/g, ' ');
    assert.match(refFlat, /Never build or start the app here \(a build rewrites its output and runs the project's scripts\): with no server running, the performance checks are not run/);
    assert.match(refFlat, /`cargo metadata --format-version 1 --frozen` or `cargo deny --frozen check licenses`/);
    assert.match(refFlat, /with a committed `Cargo\.lock`, `cargo audit` and `cargo deny --locked check` when installed/);
    // A configured command is read before it runs; findings are not lost to a non-zero exit; nothing
    // is run against the code or a server to prove a finding; a secret's value never reaches the report.
    assert.match(flat, /`commands\.outdated` and `commands\.audit`, each read first down to what it runs and run only when it plainly reads and reports \(else not run, with the reason\)/);
    assert.match(refFlat, /list anything else \(a fix, an update, an install, a write\) as not run/);
    assert.match(flat, /a non-zero exit with parseable findings is findings/);
    assert.match(refFlat, /`axe <url> --save <artefacts folder>\/axe-<page>\.json` or `pa11y --config <artefacts folder>\/pa11y\.json --standard WCAG2AA --reporter json <url>` \(that file holding `\{\}`, so the project's own `pa11y\.json`, whose actions can click and submit, is never read/);
    assert.doesNotMatch(refFlat, /axe <url> --exit/);
    assert.match(flat, /never import or run the project's code or tests to prove a finding, and never send a payload to any server/);
    assert.match(refFlat, /Never import or run the project's code or tests to prove a finding, and never send an attack payload to any server/);
    assert.match(flat, /a secret found in a tracked file is shown by file, line and kind, its value masked/);
    assert.match(refFlat, /the evidence is file, line and kind with the value masked, as `sk_live_\*\*\*\*`, never the value/);
    assert.match(flat, /a folder of the same name without `\.md` for tool output/);
    assert.match(flat, /That folder first gets a `\.gitignore` holding `\*`, so git never sees its output; never capture a signed-in page or one showing personal data/);
    assert.match(refFlat, /one `git grep -n -I -E '<pattern of one kind>' -- \. ':!\*\.env\*' \| cut -d: -f1,2` per kind, such as a cloud key, a private key, an API token or a password, so only file and line reach the output and the kind is known/);
    assert.match(refFlat, /tracked env files by name only, `git ls-files -- '\*\.env' '\*\.env\.\*'` \(any folder\), where anything but an example file is a finding/);
    assert.match(flat, /a numeric suffix if it exists, and the same name for its folder/);
    assert.doesNotMatch(refFlat, /`commands\.build` then/);
    assert.match(flat, /the page's main one only when it changes no data \(open a menu, switch a tab, type without sending\); never submit, buy, save or delete; none such: INP not run/);
  });

  test('covers the six dimensions with lab Core Web Vitals bands and one severity per finding', () => {
    const flat = audit().replace(/\s+/g, ' ');
    for (const d of ['performance', 'accessibility', 'SEO', 'dependencies', 'security', 'licences']) assert.ok(flat.includes(d), d);
    assert.match(flat, /WCAG 2\.2 AA/);
    const refFlat = checks().replace(/\s+/g, ' ');
    for (const sc of ['1.4.3', '1.4.11', '2.4.11', '2.5.7', '2.5.8', '3.2.6', '3.3.7', '3.3.8']) assert.ok(refFlat.includes(`(${sc}`), sc);
    assert.match(flat, /a licence that forbids how the project ships \(in a proprietary project, AGPL anywhere or GPL in shipped code: a client bundle, a desktop app\)/);
    assert.match(flat, /good \(LCP 2\.5 s, INP 200 ms, CLS 0\.1\)/);
    assert.match(flat, /Lighthouse's TBT is not INP/);
    assert.match(flat, /\| blocker \| users are harmed or locked out; launch waits \|/);
    assert.match(flat, /\| major \| fix before launch or right after \|/);
    assert.match(flat, /\| minor \| worth doing \|/);
    assert.match(flat, /makes its checks "not run" with the reason, never "no findings"/);
  });

  test('deep mode recommends the Cloudflare skill pinned, with its cost, and copies nothing', () => {
    const flat = audit().replace(/\s+/g, ' ');
    assert.match(flat, /Recommend; never install, clone, copy or run/);
    assert.match(flat, /`cloudflare\/security-audit-skill` \(MIT\)/);
    assert.match(flat, /about 1 to 2\.5 hours and 17 to 51 USD/);
    assert.match(flat, /The user pins it to a release tag \(a commit SHA while it has none\) and reads its `SKILL\.md`, hooks and scripts before the first run/);
  });
});

describe('launch and design (criterion 28, D27)', () => {
  const read = (name) => fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf8').replace(/\s+/g, ' ');

  test('launch takes an audit as fresh only when its head is the tip of the target branch, and never runs audit', () => {
    const launch = read('launch');
    // Squash merges leave no merge commit, so the tip, not git log --merges, is the last merge.
    assert.match(launch, /Then the tip of the target branch \(`night\.target`, else `branches\.integration`\): `git rev-parse <remote>\/<target>`/);
    assert.match(launch, /No audit report, or its head is not that tip \(something landed after the audit, or it audited another branch, whose code is not the code going live\), or it does not say `Tree: clean` \(it may have read uncommitted files, not the tip's\): stop the checks and ask the user to run `\/superflow:audit` first\. This skill never runs it\./);
    assert.doesNotMatch(launch, /--merges/);
    // The repository items are read at the audited tip, never from a working tree on another branch.
    assert.match(launch, /From here on, read the project's files at that tip \(`git show <tip>:<path>`, `git ls-tree -r --name-only <tip>`, `git grep -n <pattern> <tip>`\), never from the working tree/);
    // The audit reads the working tree, so a head match alone does not prove what it read.
    assert.match(read('audit'), /and the tree: `clean` when `git status --porcelain --untracked-files=all --ignore-submodules=none` lists nothing outside `<paths\.reports>` and `\.claude\/state\/`, and `git ls-files -v \| grep -E '\^\(\[a-z\]\|S\) '` lists no file marked assume-unchanged or skip-worktree, else `<n> uncommitted files`/);
    assert.match(read('audit'), /the report names all three, and `\/superflow:launch` checks that this head is the tip of the target branch and the tree was clean\./);
    assert.match(read('audit'), /Head: <full sha> on <branch> Tree: clean \| <n> uncommitted files/);
    assert.match(read('audit'), /Audit: <report path> Head: <short sha> Tree: clean \| <n> uncommitted files/);
    assert.match(launch, /its `Head:` and `Tree:` values\./);
    assert.match(read('audit'), /Prompt: `\/superflow:launch`/);
  });

  test('launch changes nothing: no DNS, hosting, deploy, release, tag, push or workflow', () => {
    const launch = read('launch');
    assert.match(launch, /It never changes DNS records, hosting or environment settings, certificates, a production database or a deployment, never deploys, never runs a migration and never writes a file\./);
    assert.match(launch, /It never commits, tags, pushes, publishes a package or a release, or starts a workflow \(`git tag`, `git push`, `gh release create`, `gh workflow run`, `npm publish`, `cargo publish`\)\./);
    assert.match(launch, /The verdict is "not ready" while an audit blocker is open or a blocking item failed \(web 1, 2, 4, 9 and 10, desktop 1 to 4\), and "not checked" while a blocking item could not run \(no production URL: web 1, 2 and 4; no release run of the tip's code: desktop 4\)\. "ready" needs every blocking item ok and names the manual items still open\./);
  });

  test('launch takes desktop bundles only from release jobs of the code of the tip, one per OS', () => {
    const launch = read('launch');
    // An older successful run built other code; a merge or tag on the protected branch has another SHA but the same tree.
    assert.match(launch, /list its runs \(`gh run list --workflow <name\.yml> -L 50 --json databaseId,headSha,status,conclusion,createdAt`\) and keep those whose commit has the tip's tree \(`gh api 'repos\/\{owner\}\/\{repo\}\/commits\/<headSha>' --jq \.commit\.tree\.sha` equals `git rev-parse '<tip>\^\{tree\}'`/);
    assert.match(launch, /Judge the newest completed one by its jobs and steps \(`gh run view <id> --json jobs`\): ok needs a successful job for each OS the workflow builds and a successful publish step \(tauri-action with `tagName` or `releaseId`, or an upload to a release; `actions\/upload-artifact` publishes nothing\); a failed or timed-out job, or a workflow with no publish step, is failed; anything else \(no such run, no job for an OS, a skipped publish step\) is not run\. Never start one\./);
    assert.doesNotMatch(launch, /its last runs \(`gh run list`\)/);
  });

  test('design writes only the spec, asks before changing an accepted or in-progress one, and keeps the user\'s design lines', () => {
    const design = read('design');
    assert.match(design, /This skill writes only the spec: its `## Design` section and, for an accepted or in-progress spec, its status line\./);
    assert.match(design, /The spec is accepted or in progress \(its status line\): ask once with `AskUserQuestion`/);
    assert.match(design, /Update the spec's `## Design` section in place, keeping the lines the user wrote there \(ask before removing one\)/);
  });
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

  test('the hidden line names the head read before the diff, checked again before the comment is posted', () => {
    const review = read('review').replace(/\s+/g, ' ');
    const collect = review.slice(review.indexOf('## 1. Collect'), review.indexOf('## 2.'));
    assert.ok(collect.indexOf('Head first:') >= 0 && collect.indexOf('Head first:') < collect.indexOf('Then a review worktree of its own at that SHA'), 'review reads the diff before the head');
    // The diff and the risk come from that SHA, so a push and a push back between the two head reads
    // cannot put another diff under the line.
    assert.match(collect, /Then a review worktree of its own at that SHA, for the diff, the risk and every pass, so nothing committed or edited elsewhere meanwhile reaches them: for a PR, `git fetch <remote> pull\/<n>\/head` first \(git still lacks the SHA: the PR moved, start again\); then `git worktree add --no-checkout --detach <path> <SHA>` under `worktree\.root` \(`\.claude\/worktrees` of the main checkout when it is unset, as a night run does\), filled with `git -C <path> read-tree -u --reset HEAD`, which runs fewer of the head's hooks than a checkout, with `\.agent-scope` there holding `review: <SHA>`\./);
    // The guard lets a worktree go unattended only with .agent-scope and nothing else untracked.
    assert.match(review, /remove the worktree of step 1 from the main checkout \(the first `worktree` line of `git worktree list --porcelain`\) with `git worktree remove --force <path>` when `worktree\.root` is set and `git -C <path> status --porcelain --ignored` lists only `\.agent-scope` \(the guard then lets it go unattended\); else, or when the removal is refused, leave it and name it in the report with that command, never asking: a night run defers a task whose step asks, and a leftover worktree changes no verdict/);
    assert.match(collect, /The diff, of that SHA and never of the moving PR \(`gh pr diff` can show a later push\): `git diff --no-ext-diff --no-textconv <base>\.\.\.<SHA>`; any other `git diff` of the head takes both flags, and `git show` or `git log -p` takes `--no-textconv`, so every pass reads the committed text\./);
    // The base is read once as a SHA, so a fetch elsewhere cannot change the range between passes.
    assert.match(collect, /`<base>` is the SHA of `<remote>\/<baseRefName>` for a PR, else of `<remote>\/<integration>`, read once with `git rev-parse` after `git fetch <remote> \+<base branch>:refs\/remotes\/<remote>\/<base branch>` and used in every pass/);
    // The head's config is compared before risk.mjs runs, so its patterns never run when it differs.
    assert.match(collect, /Risk, in that worktree, which classifies with its own `\.claude\/workflow\.json`: compare that file with the one step 0 loaded first\. When it is missing \(the config is not committed\) or differs \(`git diff --no-index --no-ext-diff --no-textconv --quiet` exits 1: the diff changes it, or the branch forked before a change to it\), run no classification with it \(its patterns are the head's\), take `touchesRisk` as true, say so, and give step 3 the whole diff\. Else: `node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/risk\.mjs" --base <base> --json`/);
    assert.doesNotMatch(collect, /risk\.mjs" --pr/);
    assert.match(collect, /with `\.agent-scope` there holding `review: <SHA>`\. Add `\/\.agent-scope`, and `\/<root>\/` when that root lies inside the main checkout and `git check-ignore -q <root>` fails, to `git rev-parse --git-path info\/exclude` when that file lacks them, so no pass and no status of the main checkout counts them\./);
    // A checkout would run the hooks of the head under review (core.hooksPath relative), so the worktree is filled by read-tree.
    assert.doesNotMatch(collect, /`git worktree add --detach/);
    // The worktree keeps the code under review from moving; it does not sandbox it, and the skill says so.
    assert.match(collect, /That worktree keeps the reviewed code safe from commits and edits made elsewhere; it is no sandbox: a relative `core\.hooksPath`, or a filter or diff driver of the config whose command lies in the tree, runs the head's code there, which can also change its files, as `build` and `prove` run a head they work on \(for a PR neither ran, this review runs it first\)\./);
    assert.match(review, /run a focused security review of the risk-path hunks of the step 1 diff \(all of it when step 1 took `touchesRisk` as true\)/);
    assert.match(review, /For a branch without a PR, post nothing; the clean-up below still applies/);
    assert.match(review, /Then, for a PR or a branch, and whenever step 6 starts the review again, remove the worktree of step 1/);
    // Every command in the review worktree runs there without moving the session, so its guard keeps the trusted config.
    assert.match(review, /Run each command there as `git -C <path>` or `\(cd <path> && \.\.\.\)`, never a bare `cd`: the session and its guard stay in the checkout of step 0\./);
    assert.match(review, /under `worktree\.root` \(`\.claude\/worktrees` of the main checkout when it is unset, as a night run does\)/);
    assert.match(review, /Whether this step applies is decided by the config of step 0 alone: given `--caller-config`, the script does not read `review\.codex\.enabled`, so neither the head under review nor a config missing from the worktree can turn it off/);
    // Run alone it keeps the 0.5.0 opt-out; given --caller-config by review step 4, the reviewed head cannot turn it off.
    assert.match(fs.readFileSync(path.join(PLUGIN, 'scripts', 'delegate.mjs'), 'utf8'), /if \(codex\.enabled === false && !opts\.callerConfig\) return unavailable\(/);
    assert.match(review, /The brief names the worktree of step 1 by its absolute path as the root of every read and of every check of a finding, with absolute paths, never the main checkout/);
    assert.match(review, /`node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/delegate\.mjs" diff --cli codex --tier <T2\|T3> --base <base> --effort <effort> \[--model <model>\] --caller-config \[--spec <spec path>\]`, with the effort and model of `review\.codex\.T2risk` \/ `review\.codex\.T3` in the config of step 0 \(`high` when it names no effort; no `--model` when it names none: with `--caller-config` the script takes no model from the worktree's config\), since that worktree may lack an uncommitted config/);
    assert.match(fs.readFileSync(path.join(PLUGIN, 'scripts', 'delegate.mjs'), 'utf8'), /const model = opts\.model \?\? \(opts\.callerConfig \? undefined : choice\.model\);/);
    assert.match(review, /That SHA is the head this review is for, in every pass and in the hidden line of step 6/);
    assert.match(review, /Run in the worktree of step 1 \(in the background for large diffs/);
    assert.match(review, /either invoke the built-in `\/security-review` in the worktree of step 1, or spawn a second `superflow:reviewer`/);
    assert.match(review, /Before posting, read `headRefOid` and `baseRefName` again: when either differs from step 1, the PR moved or was retargeted during the review, so post nothing, collect again and review it anew/);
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
    assert.match(report, /Leftovers: `git worktree list`\. The run's leftovers are the linked worktrees whose `\.agent-scope` holds a `run:` line/);
    assert.match(report, /give its worktree, its local branch, its remote branch and the commits each tip holds beyond the night branch: `git log --oneline <remote>\/<night>\.\.<branch>` and `<remote>\/<night>\.\.<remote>\/<branch>` after `git fetch <remote> \+<night>:refs\/remotes\/<remote>\/<night> \+<branch>:refs\/remotes\/<remote>\/<branch>` \(the `<night>` part alone when `git ls-remote --exit-code <remote> refs\/heads\/<branch>` exits 2: no remote tip\), where any other failure stops the clean-up and a range git cannot read counts as holding commits/);
    assert.match(report, /Advise queueing it again under a new id/);
    assert.match(report, /keep first each tip that holds commits, the local one as `<new name>` and the remote one, when it differs, as `<new name>-remote` \(`git branch`, then `git push <remote> <name>:<name>` for each\); a tip that cannot be read or kept stops the clean-up\. Only then delete the worktree \(what `git -C <worktree> status --porcelain --ignored` lists past `\.agent-scope`, root `\.env\*`, a `\.claude\/state\/` holding only the gate's `gate\/<sha>\.json` records and `guard\.removableDirs` goes to the user first; never `--force`\), then the local and the remote branch/);
    // The delete leases the tip kept above, so a push made after the backup is never deleted.
    assert.match(report, /`git push --force-with-lease=<branch>:<remote tip read above> <remote> --delete <branch>` also closes its PR; none without a remote tip; a refused lease means a new push: fetch it, keep it as `<new name>-remote`, delete with a lease on it\)/);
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
