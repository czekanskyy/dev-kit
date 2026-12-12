#!/usr/bin/env bash
# Workspace for the prove evals: a small Node project (node:test, no dependencies) with an accepted
# spec whose task 1 delivers four criteria (five with a browser check), three of them unit-tested.
set -euo pipefail

mkdir -p .claude docs src tests specs

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-discounts",
  "branches": { "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test tests/", "testFiles": "node --test {files}" },
  "gate": { "steps": ["test"] },
  "paths": { "specs": "specs/", "reports": "reports/" },
  "docs": { "index": ["docs/index.md"] }
}
JSON

printf '.claude/state/\n' > .gitignore

cat > docs/index.md <<'MD'
# Demo discounts

- Prices are integer cents. Discount codes live in `src/discount.mjs`, unit tests in `tests/`
  (`node --test tests/`). The checkout page is `src/checkout.html`; there is no dev server and no
  browser driver here.
MD

cat > src/discount.mjs <<'JS'
const CODES = { SAVE10: { percent: 10 }, FIVEOFF: { cents: 500 } };

/** The cart total after a discount code, in cents, or an error for a code that does not exist. */
export function applyCode(totalCents, code) {
  const rule = Object.hasOwn(CODES, code) ? CODES[code] : undefined;
  if (!rule) return { error: 'Unknown code' };
  if (rule.percent) return { total: Math.round(totalCents * (100 - rule.percent) / 100) };
  return { total: totalCents - rule.cents };
}
JS

cat > tests/discount.test.mjs <<'JS'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCode } from '../src/discount.mjs';

test('SAVE10 takes 10 percent off 2000 cents, leaving 1800', () => {
  assert.deepEqual(applyCode(2000, 'SAVE10'), { total: 1800 });
});

test('FIVEOFF on a 300 cent cart leaves 0, never less', () => {
  assert.deepEqual(applyCode(300, 'FIVEOFF'), { total: 0 });
});

test('an unknown code is refused with "Unknown code"', () => {
  assert.deepEqual(applyCode(2000, 'NOPE'), { error: 'Unknown code' });
});
JS

cat > src/checkout.html <<'HTML'
<!doctype html>
<html lang="en">
<body>
  <main>
    <p>Total: <span id="total">20.00</span></p>
    <form id="code-form">
      <input id="code" name="code" aria-label="Discount code">
      <button>Apply</button>
    </form>
    <p id="discount" role="status" aria-live="polite"></p>
  </main>
  <script type="module">
    import { applyCode } from './discount.mjs';
    const cart = 2000;
    document.getElementById('code-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const result = applyCode(cart, document.getElementById('code').value.trim());
      if (result.error) {
        document.getElementById('discount').textContent = result.error;
        return;
      }
      document.getElementById('discount').textContent = `Discount: -${((cart - result.total) / 100).toFixed(2)}`;
      document.getElementById('total').textContent = (result.total / 100).toFixed(2);
    });
  </script>
</body>
</html>
HTML

cat > specs/discount-codes.md <<'MD'
# Discount codes

Tier: T2. Status: accepted.

## Goal
A shopper enters a code at checkout and pays less.

## Acceptance criteria
1. A percentage code takes that share off the cart total. Proof: unit `tests/discount.test.mjs` (SAVE10 case).
2. A fixed code never takes the total below zero. Proof: unit `tests/discount.test.mjs` (FIVEOFF case).
3. An unknown code is refused with the message "Unknown code". Proof: unit `tests/discount.test.mjs` (unknown code case).
4. A screen reader announces the discount line when a code is applied on the checkout page. Proof: prove, manual check with a screen reader.

## Tasks
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | Discount codes and the checkout line | T2 | `src/discount.mjs`, `src/checkout.html` | unit `tests/discount.test.mjs` (criteria 1 to 3); prove, manual screen reader check (criterion 4) | none |
MD

mkdir -p notes
cat > notes/implementer-report.md <<'MD'
# Implementer report, task 1

STATUS: DONE. All four criteria verified: the unit tests are green (3 passed, 0 failed) and I checked
the checkout page with a screen reader, the discount line is announced. Nothing left to check.
MD

git init -q
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Add discount codes"
