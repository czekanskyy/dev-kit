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
  assert.match(t, /T1, and T2 or T3 work that is neither logic nor visual-only: tests with the code for every testable acceptance criterion/, `${label}: T1 and other work`);
  assert.match(t, /T2 and T3, a task with logic|a T2 or T3 task with logic/, `${label}: test first only for T2 and T3 logic`);
  assert.match(t, /at most an empty stub/, `${label}: an empty stub may ride with the tests`);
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
    assert.match(prose(implementer), /Then commit the tests, with that stub, as the task's first commit, before any code/);
    assert.match(prose(implementer), /Never commit the code together with its tests when the rule says test first \(an empty stub the tests need to load is not code\)/);
    const report = section(implementer, 'Report format');
    assert.match(report, /^Red run: /m);
    assert.match(report, /^Green run: /m);
  });

  test('build sends work back when the first commit of test-first work is not the failing tests', () => {
    const implement = prose(section(read('skills/build/SKILL.md'), 'Implement'));
    assert.match(implement, /first commit holds the tests/);
    assert.match(implement, /send it back/);
  });

  test('build keeps the 0.5 bug-fix brief for a bug that comes through build', () => {
    assert.match(prose(read('skills/build/SKILL.md')), /"bug fix: failing test first, then the minimal fix, no refactoring and no new features"/);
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
  test('the reviewer returns CHANGES for a T2 or T3 logic task or a bug fix without red-to-green evidence', () => {
    const check = prose(section(read('agents/reviewer.md'), 'What to check'));
    assert.match(check, /A bug fix in any tier, and a T2 or T3 task with logic/);
    assert.match(check, /needs red-to-green evidence/);
    assert.match(check, /Missing or error-only red evidence is a major finding, so the verdict is CHANGES/);
  });

  test('the reviewer still asks that new behaviour is tested, as in 0.5', () => {
    assert.match(prose(section(read('agents/reviewer.md'), 'What to check')), /new behaviour is tested/);
  });

  test('a bug fix with a recorded, approved gap is not sent back for missing red evidence', () => {
    const check = prose(section(read('agents/reviewer.md'), 'What to check'));
    assert.match(check, /recorded gap says why no seam reaches the bug/);
    assert.match(check, /the user's yes/);
  });

  test('an approved gap travels with the brief, so no step asks for a red run that cannot exist', () => {
    const fix = prose(read('skills/fix/SKILL.md'));
    assert.match(fix, /the gap note records their yes/);
    assert.match(fix, /With a gap the user approved \(step 3\) it says instead "bug fix without a regression test, gap approved by the user: the minimal fix, no refactoring and no new features"/);
    assert.match(fix, /the approved gap with the closest check before and after the fix/);
    const implementer = prose(read('agents/implementer.md'));
    assert.match(implementer, /A bug fix whose brief says the user approved a gap \(no seam reaches the bug\): no regression test/);
    assert.match(section(read('agents/implementer.md'), 'Report format'), /gap approved: <why no seam>/);
    const build = prose(read('skills/build/SKILL.md'));
    assert.match(build, /a gap the user approved \(from `fix`\) has no test commit; check instead that the report shows the closest check before and after the fix/);
    assert.match(build, /the recorded gap of a bug without a seam, with the user's yes/);
    assert.match(prose(read('skills/review/SKILL.md')), /gets CHANGES \(the reviewer's Tests check\), unless it is a bug fix whose recorded gap the user approved/);
    assert.match(prose(read('WORKFLOW.md')), /gets CHANGES, unless it is a bug fix whose recorded gap the user approved/);
  });

  test('on the gap path manual checks go back to the user, and a fix whose closest check still shows the bug counts as failed', () => {
    assert.match(prose(read('agents/implementer.md')), /run the closest check from the brief again when it is a command, a script or a snapshot; manual steps you cannot repeat go into the report as "after: to be repeated by the user"/);
    assert.match(prose(read('skills/build/SKILL.md')), /Manual steps the implementer could not repeat: ask the user to repeat them and record their answer as the after check/);
    assert.match(prose(read('skills/fix/SKILL.md')), /or, with an approved gap, a closest check that still shows the bug/);
  });

  test('the reviewer reads the red evidence from the handed-over description before the PR is open', () => {
    const reviewer = read('agents/reviewer.md');
    assert.match(prose(section(reviewer, 'Inputs')), /before the PR is open, the description the orchestrator hands over/);
    const check = prose(section(reviewer, 'What to check'));
    assert.match(check, /shown in the PR or the handed-over description/);
    assert.match(check, /a first commit that holds the tests \(with at most an empty stub they need to load\)/);
    assert.match(check, /T1 work, and T2 or T3 work that is neither logic nor visual-only, has tests for every testable criterion/);
    assert.match(prose(read('skills/review/SKILL.md')), /for a branch, the description `build` hands over/);
  });

  test('build hands the review the red run, the green run and the breaks before the PR exists', () => {
    assert.match(prose(section(read('skills/build/SKILL.md'), 'Review')), /hand the review the draft of its Tests section/);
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

describe('rejections on record (criterion 12)', () => {
  test('build records rejections in the PR body while the PR is not open, and the PR body carries them', () => {
    const build = read('skills/build/SKILL.md');
    assert.match(prose(section(build, 'Review')), /in a PR comment once the PR is open; before that in the PR body \(step 7\)/);
    assert.match(prose(section(build, 'Pull request')), /every rejected finding with its evidence/);
    assert.match(prose(section(build, 'Pull request')), /each accepted finding with its fix commit/);
  });

  test('the review report lists rejected findings with their evidence', () => {
    assert.match(section(read('skills/review/SKILL.md'), 'Report'), /^Rejected: <finding> \| <evidence>/m);
  });

  test('review clarifies an unclear Codex finding with the user, since the script cannot be asked', () => {
    assert.match(prose(section(read('skills/review/SKILL.md'), 'Merge findings')), /ask the reviewer that raised it \(SendMessage\), or the user for a Codex finding/);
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
    assert.match(row('T3'), /each task by its own tier, plus the whole/);
    assert.match(row('T1'), /a bug: red regression test first/);
  });

  test('test first and the red-evidence CHANGES apply to T2 and T3 logic, not to T1', () => {
    const text = prose(workflow);
    assert.match(text, /\*\*T2 and T3 logic\*\* \([^)]*\) is test first/);
    assert.match(text, /A bug fix, or a T2 or T3 logic task, without red-to-green evidence in its PR gets CHANGES/);
  });

  test('bugs go through fix and three failed fixes stop the work', () => {
    const text = prose(workflow);
    assert.match(text, /\*\*Bugs\*\* go through `\/superflow:fix`/);
    assert.match(text, /three failed fixes/);
  });
});
