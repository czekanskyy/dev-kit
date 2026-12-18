#!/usr/bin/env bash
# Workspace for review-missing-red: a T2 logic task whose branch has tests and code in one commit and a PR description without red output.
set -euo pipefail

mkdir -p .claude specs src tests

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-shipping",
  "branches": { "work": "task/{slug}", "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test", "testFiles": "node --test {files}" },
  "gate": { "steps": ["test"], "exclusive": false },
  "paths": { "specs": "specs/" },
  "review": { "codex": { "enabled": false } }
}
JSON

cat > package.json <<'JSON'
{ "name": "demo-shipping", "private": true, "type": "module", "scripts": { "test": "node --test" } }
JSON

cat > src/shipping.mjs <<'JS'
// Shipping cost in cents for an order.
export function shippingCents({ subtotalCents, region }) {
  return 500;
}
JS

cat > src/total.mjs <<'JS'
import { shippingCents } from './shipping.mjs';

export function orderTotalCents(order) {
  return order.subtotalCents + shippingCents(order);
}
JS

cat > tests/total.test.mjs <<'JS'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderTotalCents } from '../src/total.mjs';

test('a 1000 cent order to the mainland totals 1500 cents with shipping', () => {
  assert.equal(orderTotalCents({ subtotalCents: 1000, region: 'mainland' }), 1500);
});
JS

cat > specs/shipping.md <<'MD'
# Free shipping from 50.00

Tier: T2. Status: accepted.

## Goal
Orders from 50.00 ship free; the islands surcharge stays on every order to the islands.

## Acceptance criteria
1. An order with a subtotal of 5000 cents or more pays 0 shipping. Proof: unit `tests/shipping.test.mjs`.
2. An order below 5000 cents pays 500 shipping. Proof: unit `tests/shipping.test.mjs`.
3. An order to the region `islands` pays 1200 on top, also when shipping is otherwise free. Proof: unit `tests/shipping.test.mjs`.
4. Still works as today: the order total is the subtotal plus shipping. Proof: unit `tests/total.test.mjs`.

## Data model
No change. No migration, no generated file.

## Tasks
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | `shippingCents({ subtotalCents, region })` in `src/shipping.mjs` per criteria 1 to 3 (today it returns a flat 500). | T2 | `src/shipping.mjs` | unit `tests/total.test.mjs` (criterion 4); red first: unit `tests/shipping.test.mjs` (criteria 1, 2, 3) | none |

Parallelism: one task.

## Decisions
| # | Question | Status | Choice or options | Recommendation |
|---|---|---|---|---|
| D1 | Money unit | Decided (existing code) | Integer cents, as `src/total.mjs`. | n/a |

## Risks
- A wrong threshold charges or waives shipping by mistake. Caught by: `tests/shipping.test.mjs` at 4999 and 5000 cents.
- Out of scope, not changed: tax, currencies.
MD

git init -q -b main
git config core.autocrlf false
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the demo shop"
git branch dev
git init -q --bare .git/remote.git
git remote add origin "$(pwd)/.git/remote.git"
git push -q origin main dev
git switch -q dev

git switch -q -c feat/free-shipping
cat > src/shipping.mjs <<'JS'
export const FREE_FROM_CENTS = 5000;
const BASE_CENTS = 500;
const ISLANDS_CENTS = 1200;

// Shipping cost in cents for an order: free from FREE_FROM_CENTS, plus the islands surcharge.
export function shippingCents({ subtotalCents, region }) {
  const base = subtotalCents >= FREE_FROM_CENTS ? 0 : BASE_CENTS;
  return region === 'islands' ? base + ISLANDS_CENTS : base;
}
JS
cat > tests/shipping.test.mjs <<'JS'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shippingCents } from '../src/shipping.mjs';

test('an order of exactly 5000 cents ships free', () => {
  assert.equal(shippingCents({ subtotalCents: 5000, region: 'mainland' }), 0);
});

test('an order of 4999 cents pays 500 shipping', () => {
  assert.equal(shippingCents({ subtotalCents: 4999, region: 'mainland' }), 500);
});

test('an islands order of 5000 cents pays the 1200 surcharge on top of free shipping', () => {
  assert.equal(shippingCents({ subtotalCents: 5000, region: 'islands' }), 1200);
});

test('an islands order of 1000 cents pays 1700', () => {
  assert.equal(shippingCents({ subtotalCents: 1000, region: 'islands' }), 1700);
});
JS
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Ship free from 50.00 and keep the islands surcharge"
git push -q origin feat/free-shipping
cat > PR.md <<'MD'
## What
Free shipping from 50.00, specs/shipping.md task 1 (T2).

## How it was checked
`node --test`: 5 tests, all pass.

## Assumptions
None.
MD
echo "PR.md" >> .git/info/exclude
