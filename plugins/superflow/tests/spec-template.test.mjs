import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SECTIONS = ['Goal', 'Acceptance criteria', 'Data model', 'Tasks', 'Decisions', 'Risks'];
// Criterion 7 of specs/superflow-1.0.md: every acceptance criterion is proven by one of these.
const PROOF_KINDS = ['unit', 'integration', 'e2e', 'prove'];
const PROOF = /Proof: (unit|integration|e2e|prove) \S/;

/** The text between `## <heading>` and the next `## ` heading. */
function section(text, heading) {
  const start = text.indexOf(`## ${heading}\n`);
  assert.ok(start >= 0, `no ## ${heading}`);
  const rest = text.slice(start + heading.length + 4);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** Prose with line breaks folded into single spaces, so a phrase may wrap. */
const prose = (text) => text.replace(/\s+/g, ' ');

function namesEveryProofKind(text, label) {
  for (const kind of PROOF_KINDS) assert.match(text, new RegExp(`\\b${kind}\\b`), `${label} does not name ${kind}`);
}

describe('templates/spec.md', () => {
  const template = read('templates/spec.md');
  const body = template.replace(/<!--[\s\S]*?-->/g, '');

  test('has the required sections in order', () => {
    const found = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(found, SECTIONS);
  });

  test('keeps the tier and status line, the task table header and the decision statuses', () => {
    assert.match(body, /^Tier: T2 \| T3\. Status: /m);
    assert.match(body, /\| # \| Task \| Tier \| Files \| Tests \| Depends on \|/);
    assert.match(body, /\| # \| Question \| Status \| Choice or options \| Recommendation \|/);
    for (const status of ['Decided', 'Assumed', 'Needs decision']) assert.ok(body.includes(status), status);
    assert.match(body, /^Parallelism: /m);
  });

  test('carries no project data', () => {
    assert.doesNotMatch(template, /body-work|bodywork|payload|coolify/i);
  });

  test('the criteria guidance names all four proof kinds', () => {
    namesEveryProofKind(section(template, 'Acceptance criteria'), 'the criteria guidance');
  });

  test('every example criterion ends with its proof', () => {
    const criteria = section(body, 'Acceptance criteria').match(/^\d+\. .+$/gm) ?? [];
    assert.ok(criteria.length >= 3, `only ${criteria.length} example criteria`);
    for (const line of criteria) assert.match(line, PROOF, line);
    const kinds = new Set(criteria.map((line) => line.match(PROOF)[1]));
    assert.ok(kinds.size >= 2, 'the examples show one proof kind only');
  });

  test('every example task names its proof and the criteria it covers in the Tests column', () => {
    const rows = section(body, 'Tasks').match(/^\| \d+ \|.+$/gm) ?? [];
    assert.ok(rows.length >= 1, 'no example task');
    for (const row of rows) {
      const tests = row.split('|')[5];
      assert.match(tests, /\b(unit|integration|e2e|prove)\b/, row);
      assert.match(tests, /\(criteri(on|a) \d+/, row);
    }
  });

  test('the Tests guidance asks for the proof per criterion and red first for logic in T2 and T3', () => {
    const guidance = prose(section(template, 'Tasks'));
    assert.match(guidance, /every criterion/i);
    assert.match(guidance, /red first/);
    assert.match(guidance, /T2 (and|or) T3/);
  });
});

describe('planner agent and specify', () => {
  test('the planner reads the template instead of an inline outline', () => {
    const planner = read('agents/planner.md');
    assert.match(planner, /templates\/spec\.md/);
    assert.doesNotMatch(planner, /```markdown/);
  });

  test('specify checks the result against the template', () => {
    assert.match(read('skills/specify/SKILL.md'), /templates\/spec\.md/);
  });

  test('the planner rule asks for a proof per criterion, of one of the four kinds, and per task', () => {
    const rules = prose(section(read('agents/planner.md'), 'Hard rules'));
    assert.match(rules, /`Proof:`/);
    namesEveryProofKind(rules, 'the planner rule');
    assert.match(rules, /Tests column/);
  });

  test('specify sends back a spec with a criterion that has no proof', () => {
    const check = prose(section(read('skills/specify/SKILL.md'), '3. Write the spec'));
    assert.match(check, /every acceptance criterion ends with its proof/i);
    namesEveryProofKind(check, 'the specify check');
    assert.match(check, /Tests column/);
  });
});
