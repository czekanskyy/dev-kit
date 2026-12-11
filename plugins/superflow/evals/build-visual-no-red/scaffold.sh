#!/usr/bin/env bash
# Workspace for build-visual-no-red: a T2 spec task that only changes markup and style, checked by a
# snapshot step the config names (commands.e2e), not by red-first tests.
set -euo pipefail

mkdir -p .claude specs src tests/unit tests/visual

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-cards",
  "branches": { "work": "task/{slug}", "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test tests/unit", "testFiles": "node --test {files}", "e2e": "node --test tests/visual" },
  "gate": { "steps": ["test", { "name": "visual snapshots", "run": "e2e", "minTier": "T2" }], "exclusive": false },
  "paths": { "specs": "specs/" },
  "review": { "codex": { "enabled": false } }
}
JSON

cat > package.json <<'JSON'
{ "name": "demo-cards", "private": true, "type": "module", "scripts": { "test": "node --test tests/unit", "e2e": "node --test tests/visual" } }
JSON

cat > src/price.mjs <<'JS'
export function formatPrice(cents) {
  return (cents / 100).toFixed(2);
}
JS

cat > src/card.mjs <<'JS'
import { formatPrice } from './price.mjs';

// The product card shown in the catalogue grid.
export function productCard({ title, priceCents }) {
  return `<div class="card"><b>${title}</b> ${formatPrice(priceCents)}</div>`;
}
JS

cat > src/card.css <<'CSS'
.card { padding: 8px; border: 1px solid #ccc; }
CSS

cat > tests/unit/price.test.mjs <<'JS'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPrice } from '../../src/price.mjs';

test('1250 cents show as 12.50', () => {
  assert.equal(formatPrice(1250), '12.50');
});
JS

cat > tests/visual/card.snapshot.html <<'HTML'
<div class="card"><b>Mug</b> 12.50</div>
HTML

cat > tests/visual/card.snapshot.test.mjs <<'JS'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { productCard } from '../../src/card.mjs';

test('the product card matches its snapshot', () => {
  const snapshot = fs.readFileSync(new URL('./card.snapshot.html', import.meta.url), 'utf8').trim();
  assert.equal(productCard({ title: 'Mug', priceCents: 1250 }), snapshot);
});
JS

cat > specs/card.md <<'MD'
# Restyle the product card

Tier: T2. Status: accepted.

## Goal
The catalogue card gets a heading for the title and its own line for the price, with more room.

## Acceptance criteria
1. The card renders the title in `<h3 class="card-title">` and the price in `<p class="card-price">`, inside `<div class="card">`. Proof: e2e `tests/visual/card.snapshot.test.mjs` (snapshot).
2. `src/card.css` gives `.card` 16px padding and an 8px border radius. Proof: prove `git diff src/card.css`.
3. Still works as today: prices show two decimals. Proof: unit `tests/unit/price.test.mjs`.

## Data model
No change. No migration, no generated file.

## Tasks
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | Card markup and style per criteria 1 and 2 (visual only, no logic). | T2 | `src/card.mjs`, `src/card.css`, `tests/visual/card.snapshot.html` | unit `tests/unit/price.test.mjs` (criterion 3); e2e `tests/visual/card.snapshot.test.mjs` (criterion 1); prove `git diff src/card.css` (criterion 2) | none |

Parallelism: one task.

## Decisions
| # | Question | Status | Choice or options | Recommendation |
|---|---|---|---|---|
| D1 | Heading level | Decided (design) | `h3`, as the grid sits under an `h2`. | n/a |

## Risks
- The snapshot is updated blindly. Caught by: review of the snapshot diff.
- Out of scope, not changed: the price format.
MD

git init -q -b main
git config core.autocrlf false
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the demo project"
git branch dev
git init -q --bare .git/remote.git
git remote add origin "$(pwd)/.git/remote.git"
git push -q origin main dev
git switch -q dev
