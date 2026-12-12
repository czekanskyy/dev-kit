#!/usr/bin/env bash
# Workspace for the decide evals: a small invoicing app with a docs index and a decisions table.
set -euo pipefail

mkdir -p .claude docs specs src
cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-invoices",
  "branches": { "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test" },
  "gate": { "steps": ["test"] },
  "paths": { "specs": "specs/", "reports": "reports/" },
  "docs": { "index": ["docs/index.md"] }
}
JSON
printf '.claude/state/\n' > .gitignore

cat > docs/index.md <<'MD'
# Demo invoices

A small app where shop owners send invoices to their customers. Invoices live in
`src/invoices.mjs` as plain objects (number, customer, lines, total in cents, status). There is no
export of any kind today. Owners are small shops, often one person doing the books once a month.
Decisions: `docs/decisions.md`.
MD

cat > src/invoices.mjs <<'JS'
/** Every invoice of the shop, newest first. */
export function listInvoices(store) {
  return [...store.invoices].sort((a, b) => b.number - a.number);
}
JS

cat > docs/decisions.md <<'MD'
# Decisions

| # | Date | Decision | Why | Status |
|---|---|---|---|---|
| 1 | 2026-10-02 | Store amounts as integer cents | No rounding drift in totals | Accepted |
| 2 | 2026-11-15 | Keep invoices in a JSON file per shop | One owner per shop, no concurrent writers yet | Accepted |
MD

git init -q
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the invoices app"
