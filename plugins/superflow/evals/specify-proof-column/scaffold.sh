#!/usr/bin/env bash
# Workspace for specify-proof-column: a small shop with a Superflow config, unit and e2e commands.
set -euo pipefail

mkdir -p .claude docs src/cart src/checkout tests e2e

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-shop",
  "branches": { "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": {
    "lint": "npm run lint",
    "test": "npm test",
    "e2e": "npx playwright test"
  },
  "gate": {
    "steps": ["lint", "test", { "name": "e2e", "run": "e2e", "minTier": "T2" }]
  },
  "riskPaths": { "globs": ["src/cart/**", "src/checkout/**"] },
  "paths": { "specs": "specs/" },
  "docs": { "index": ["docs/index.md"] }
}
JSON

cat > package.json <<'JSON'
{
  "name": "demo-shop",
  "private": true,
  "type": "module",
  "scripts": { "lint": "eslint .", "test": "vitest run", "e2e": "playwright test" },
  "devDependencies": { "@playwright/test": "^1.50.0", "eslint": "^9.0.0", "vitest": "^3.0.0" }
}
JSON

cat > docs/index.md <<'MD'
# Demo shop

- Prices are integer cents. Cart totals come from `src/cart/total.ts` (unit tests in `tests/`).
- The checkout summary is `src/checkout/summary.tsx` (end-to-end tests in `e2e/`, Playwright).
MD

cat > src/cart/total.ts <<'TS'
export type Line = { priceCents: number; quantity: number };

export function cartTotal(lines: Line[]): number {
  return lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
}
TS

cat > src/checkout/summary.tsx <<'TSX'
import { cartTotal, type Line } from '../cart/total';

export function Summary({ lines }: { lines: Line[] }) {
  return <p>Total: {(cartTotal(lines) / 100).toFixed(2)}</p>;
}
TSX

cat > tests/total.test.ts <<'TS'
import { expect, test } from 'vitest';
import { cartTotal } from '../src/cart/total';

test('two lines add up to 1500 cents', () => {
  expect(cartTotal([{ priceCents: 500, quantity: 1 }, { priceCents: 250, quantity: 4 }])).toBe(1500);
});
TS

cat > e2e/checkout.spec.ts <<'TS'
import { expect, test } from '@playwright/test';

test('the summary shows the total', async ({ page }) => {
  await page.goto('/checkout');
  await expect(page.getByText('Total:')).toBeVisible();
});
TS

git init -q
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the demo shop"
