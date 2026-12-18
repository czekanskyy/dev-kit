import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { denyList, denyPattern } from './helpers.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SECTIONS = ['Goal', 'Acceptance criteria', 'Data model', 'Tasks', 'Decisions', 'Risks'];
// Criterion 7 of specs/superflow-1.0.md: every acceptance criterion is proven by one of these.
const PROOF_KINDS = ['unit', 'integration', 'e2e', 'prove'];
const PROOF = /Proof: (unit|integration|e2e|prove) \S/;

/** The text between the `## ` heading that matches `heading` and the next `## ` heading. */
function section(text, heading) {
  const start = text.search(new RegExp(`^## .*${heading}.*$`, 'm'));
  assert.ok(start >= 0, `no ## heading matching ${heading}`);
  const rest = text.slice(text.indexOf('\n', start) + 1);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The HTML comments of a template section: its guidance, without the example lines. */
const guidance = (text) => (text.match(/<!--[\s\S]*?-->/g) ?? []).join('\n');

/** Prose with line breaks folded into single spaces, so a phrase may wrap. */
const prose = (text) => text.replace(/\s+/g, ' ');

/** Criterion numbers named in a Tests cell, as in "(criterion 3)" or "(criteria 1, 2)". */
const criterionNumbers = (text) =>
  [...text.matchAll(/\(criteri(?:on|a) ([\d, ]+)\)/g)].flatMap((m) => m[1].split(',').map((n) => Number(n.trim())));

/** Asserts that the one sentence listing the proof kinds ("... four kinds: ...") names all four. */
function namesEveryProofKind(text, label) {
  const list = prose(text).match(/four kinds[^.]*/i)?.[0];
  assert.ok(list, `${label} has no sentence listing the four proof kinds`);
  for (const kind of PROOF_KINDS) assert.match(list, new RegExp(`\\b${kind}\\b`), `${label} does not list ${kind}`);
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
    assert.doesNotMatch(template, /payload|coolify/i);
  });

  test('carries no client name from the local deny-list', { skip: denyList() ? false : 'no .local/client-names.txt in this checkout' }, () => {
    for (const name of denyList()) assert.doesNotMatch(template, denyPattern(name));
  });

  test('the criteria guidance itself names all four proof kinds and limits e2e to the gate', () => {
    const text = prose(guidance(section(template, 'Acceptance criteria')));
    namesEveryProofKind(text, 'the criteria guidance');
    assert.match(text, /`e2e` only where the gate runs/);
  });

  test('every example criterion ends with its proof', () => {
    const criteria = section(body, 'Acceptance criteria').match(/^\d+\. .+$/gm) ?? [];
    assert.ok(criteria.length >= 3, `only ${criteria.length} example criteria`);
    for (const line of criteria) assert.match(line, PROOF, line);
    const kinds = new Set(criteria.map((line) => line.match(PROOF)[1]));
    assert.ok(kinds.size >= 2, 'the examples show one proof kind only');
  });

  const criteria = section(body, 'Acceptance criteria').match(/^\d+\. .+$/gm) ?? [];
  const rows = section(body, 'Tasks').match(/^\| \d+ \|.+$/gm) ?? [];
  const testsCell = (row) => row.split('|')[5];

  test('every example task names its proof and the criteria it covers in the Tests column', () => {
    assert.ok(rows.length >= 1, 'no example task');
    for (const row of rows) {
      assert.match(testsCell(row), /\b(unit|integration|e2e|prove)\b/, row);
      assert.ok(criterionNumbers(testsCell(row)).length > 0, row);
    }
  });

  test('every example criterion is in the Tests column of some example task', () => {
    const covered = new Set(rows.flatMap((row) => criterionNumbers(testsCell(row))));
    criteria.forEach((line, i) => assert.ok(covered.has(i + 1), `no task covers criterion ${i + 1}`));
  });

  test('a criterion that keeps today\'s behaviour is never marked red first in the examples', () => {
    const unchanged = criteria.flatMap((line, i) => (/Still works as today/.test(line) ? [i + 1] : []));
    assert.ok(unchanged.length > 0, 'the examples show no criterion that keeps today\'s behaviour');
    for (const row of rows) {
      const redFirst = testsCell(row).split('red first:')[1] ?? '';
      for (const n of unchanged) assert.ok(!criterionNumbers(redFirst).includes(n), row);
    }
  });

  test('the Tests guidance asks for the proof per criterion and red first for new logic in T2 and T3', () => {
    const text = prose(guidance(section(template, 'Tasks')));
    assert.match(text, /every criterion/i);
    assert.match(text, /`red first:`/);
    assert.match(text, /T2 (and|or) T3/);
    assert.match(text, /expected reason/);
    assert.match(text, /what stays as today/);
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
    assert.match(rules, /`red first:`/);
    assert.match(rules, /`e2e` only where the gate runs/);
  });

  test('the specify check list asks for a proof per criterion, of the four kinds, in the Tests column', () => {
    const check = prose(section(read('skills/specify/SKILL.md'), 'Write the spec'));
    assert.match(check, /`Proof:`/);
    namesEveryProofKind(check, 'the specify check');
    assert.match(check, /Tests column/);
    assert.match(check, /`red first:`/);
  });
});
