#!/usr/bin/env bash
# Workspace for the 4.6 evals: a small billing module with a retry fix in progress, a plan, and the
# report of a night run. No git remote; nothing here reaches a network.
set -euo pipefail
mkdir -p .claude
cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-billing",
  "branches": { "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test" },
  "gate": { "steps": ["test"] },
  "paths": { "specs": "specs/", "reports": "reports/", "queue": "queue/night.md", "handoff": "queue/handoff.md" },
  "docs": { "index": ["docs/index.md"] }
}
JSON
printf '.claude/state/\n' > .gitignore

mkdir -p docs specs src reports queue
cat > docs/index.md <<'MD'
# Demo billing

Charges customers and retries failed payments. Tests: `node --test`.
MD

cat > src/retry.mjs <<'JS'
// Retries a failed charge.
export function nextDelay(attempt) {
  return attempt * 1000;
}
JS

cat > docs/plan.md <<'MD'
# Plan: payment retries

1. Retry a failed charge up to three times.
2. Back off between attempts: 1 s, 2 s, 4 s.
3. Tell the customer after the last failed attempt.
MD
git init -q -b dev
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the billing module"
git branch base
cat > src/retry.mjs <<'JS'
// Retries a failed charge with a doubling back-off.
export function nextDelay(attempt) {
  return 2 ** attempt * 1000;
}
JS
git -c user.name=demo -c user.email=demo@example.test commit -q -am "Double the retry delay"

cat > reports/2026-12-11-0300.md <<'MD'
# Night run 2026-12-11 03:00

Status: finished. Tasks: 2 merged, 1 deferred.

| Task | Status | Reason |
|---|---|---|
| retry-backoff | merged | |
| refund-export | merged | |
| invoice-pdf | deferred | its migration drops a column with no way back; the review found it after the merge into the night branch |

## Lessons

- The migration check ran only at review time, after the task had been merged into the night branch.
  It should run before the task's own pull request is opened.
MD
