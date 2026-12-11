import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// Criteria 8 to 12 of specs/superflow-1.0.md: the test policy the skills and agents share. Their
// behaviour is proven by evals; these tests keep the written rules present and in step.
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const prose = (text) => text.replace(/\s+/g, ' ');

/** The text under the `## ` heading that matches `heading`, up to the next `## ` heading. */
function section(text, heading) {
  const start = text.search(new RegExp(`^## .*${heading}.*$`, 'm'));
  assert.ok(start >= 0, `no ## heading matching ${heading}`);
  const rest = text.slice(text.indexOf('\n', start) + 1);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

const LOGIC = ['calculations', 'money', 'permissions', 'state transitions', 'parsing and validation', 'data migrations'];
const BREAKS = ['wrong constant or argument', 'wrong branch', 'missing side effect', 'empty or default return', 'missing validation'];

function statesTheTierRule(text, label) {
  const t = prose(text);
  assert.match(t, /T1: tests with the code for every testable acceptance criterion/, `${label}: T1`);
  for (const kind of LOGIC) assert.ok(t.includes(kind), `${label} does not count ${kind} as logic`);
  assert.match(t, /fail for the expected reason/, `${label}: red for the expected reason`);
  assert.match(t, /assertion failure[^.]*not an error/, `${label}: a failure, not an error`);
  assert.match(t, /Visual-only[^.]*e2e or snapshots?/i, `${label}: visual-only work`);
  assert.match(t, /Rust: test first by default for library and app-core code/, `${label}: Rust`);
  assert.match(t, /`cargo test`/, `${label}: cargo test in the gate`);
}

describe('tier rule (criterion 8)', () => {
  test('build states the tier rule, the gate only for T0 and red output into the PR', () => {
    const build = read('skills/build/SKILL.md');
    statesTheTierRule(build, 'build');
    assert.match(prose(build), /T0: the gate only/);
    assert.match(prose(section(build, 'Pull request')), /red run of the first commit/);
  });

  test('the implementer states the tier rule and reports the red run and the green run', () => {
    const implementer = read('agents/implementer.md');
    statesTheTierRule(implementer, 'implementer');
    const report = section(implementer, 'Report format');
    assert.match(report, /^Red run: /m);
    assert.match(report, /^Green run: /m);
  });

  test('build sends work back when the first commit of test-first work is not the failing tests', () => {
    const implement = prose(section(read('skills/build/SKILL.md'), 'Implement'));
    assert.match(implement, /first commit holds the tests/);
    assert.match(implement, /send it back/);
  });

  test('each numbered list in build counts up without a repeated step number', () => {
    for (const part of read('skills/build/SKILL.md').split(/^## /m)) {
      const body = part.slice(part.indexOf('\n') + 1);
      const numbers = [...body.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
      numbers.forEach((n, i) => assert.equal(n, i + 1, `step ${n} out of order in "## ${part.split('\n')[0]}"`));
    }
  });
});

describe('fix (criterion 9)', () => {
  const fix = prose(read('skills/fix/SKILL.md'));

  test('keeps red regression test, red output in the PR, minimal fix, green, in every tier', () => {
    assert.match(fix, /same in T1, T2 and T3: red regression test, red output in the PR, minimal fix, green/);
  });

  test('stops after three failed fixes, questions the design and defers at night', () => {
    assert.match(fix, /After three failed fixes, stop fixing and question the design/);
    assert.match(fix, /night run, defer the task with that reason/);
  });

  test('records the gap instead of a test that cannot fail when no seam reproduces the bug', () => {
    assert.match(fix, /When no seam reproduces the bug[^.]*never write a test that cannot fail/);
    assert.match(fix, /Record the gap/);
  });
});

describe('test quality shared by implementer and reviewer (criterion 10)', () => {
  const implementerRules = section(read('agents/implementer.md'), 'Test quality');
  const reviewerRules = section(read('agents/reviewer.md'), 'Test quality');

  test('the implementer and the reviewer carry the same test quality rules, word for word', () => {
    assert.equal(reviewerRules, implementerRules);
  });

  test('the rules name the guarantee, hand-worked literals, no repeated implementation and none only with a reason', () => {
    const rules = prose(implementerRules);
    assert.match(rules, /test name states the guarantee/);
    assert.match(rules, /literals worked out by hand/);
    assert.match(rules, /No test repeats the implementation/);
    assert.match(rules, /"Tests added: none" only with a reason/);
  });

  test('every new logic test is checked against the five breaks and the PR names the break it catches', () => {
    const rules = prose(implementerRules);
    for (const brk of BREAKS) assert.ok(rules.includes(brk), `missing break: ${brk}`);
    assert.match(rules, /PR names the break each test catches/);
  });
});

describe('red-to-green evidence in review (criterion 11)', () => {
  test('the reviewer returns CHANGES for a logic task or bug fix without red-to-green evidence', () => {
    const check = prose(section(read('agents/reviewer.md'), 'What to check'));
    assert.match(check, /needs red-to-green evidence/);
    assert.match(check, /Missing or error-only red evidence is a major finding, so the verdict is CHANGES/);
  });

  test('the review skill hands the reviewer the PR body and the commit list', () => {
    const review = prose(read('skills/review/SKILL.md'));
    assert.match(review, /git log --reverse --stat/);
    assert.match(review, /the PR body and the commit list/);
  });
});

describe('finding intake (criterion 12)', () => {
  const ORDER = [/Clarify every unclear finding first/, /Check each finding against the code/, /rejected/];

  for (const [label, file, heading] of [['build', 'skills/build/SKILL.md', 'Review'], ['review', 'skills/review/SKILL.md', 'Merge findings']]) {
    test(`${label} clarifies, then checks against the code, then rejects with evidence, in that order`, () => {
      const text = prose(section(read(file), heading));
      const at = ORDER.map((re) => text.search(re));
      at.forEach((pos, i) => assert.ok(pos >= 0, `${label}: missing ${ORDER[i]}`));
      assert.deepEqual([...at].sort((a, b) => a - b), at, `${label}: steps out of order`);
      assert.match(text, /evidence/);
    });
  }

  test('build fixes accepted findings one at a time, each with its test', () => {
    assert.match(prose(section(read('skills/build/SKILL.md'), 'Review')), /one at a time, each with its test/);
  });
});

describe('WORKFLOW.md tier lines', () => {
  const workflow = read('WORKFLOW.md');
  const row = (tier) => workflow.match(new RegExp(`^\\| ${tier} \\|.*$`, 'm'))?.[0] ?? '';

  test('the tier table matches the rule: T1 tests with the code, T2 logic test first, visual by e2e or snapshots', () => {
    assert.match(row('T0'), /gate only/);
    assert.match(row('T1'), /tests with the code for every testable criterion/);
    assert.doesNotMatch(row('T1'), /failing test first/);
    assert.match(row('T2'), /logic: test first, red output in the PR, then green; visual: e2e or snapshots per config/);
    assert.match(row('T3'), /as T2 for every task/);
  });

  test('bugs go through fix and three failed fixes stop the work', () => {
    const text = prose(workflow);
    assert.match(text, /\*\*Bugs\*\* go through `\/superflow:fix`/);
    assert.match(text, /three failed fixes/);
  });
});
