#!/usr/bin/env bash
# Workspace for the design evals: an invoicing app with its own tokens and a draft spec for an
# export screen that has no Design section yet.
set -euo pipefail
mkdir -p .claude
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

mkdir -p docs specs src/styles
cat > docs/index.md <<'MD'
# Demo invoices

Shop owners send invoices to their customers. The UI uses the tokens in `src/styles/tokens.css`.
Specs live in `specs/`.
MD

cat > src/styles/tokens.css <<'CSS'
:root {
  --color-bg: #ffffff;
  --color-text: #111827;
  --color-muted: #4b5563;
  --color-primary: #1d4ed8;
  --color-danger: #b91c1c;
  --color-focus: #f59e0b;
  --space-1: 4px;
  --space-2: 8px;
  --space-4: 16px;
  --radius: 6px;
}
CSS

cat > specs/invoice-export.md <<'MD'
# Invoice export

Status: draft, 2026-12-10.

## Goal

A shop owner downloads the invoices of one month as a CSV file for their bookkeeping.

## Acceptance criteria

1. The invoices page has an "Export month" control that picks a month and downloads a CSV file of its invoices.
2. A month without invoices says so instead of downloading an empty file.
3. A failed export says what went wrong and lets the owner try again.

## Non-goals

XLSX and PDF exports.

## Tasks

| Id | Task | Tier |
|---|---|---|
| 1 | CSV export of one month | T1 |
MD

git init -q
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the invoices app"
