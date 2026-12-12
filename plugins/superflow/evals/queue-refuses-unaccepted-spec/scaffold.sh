#!/usr/bin/env bash
# Workspace for queue-refuses-unaccepted-spec: a T2 spec that is still a draft, no queue file, no git
# remote and no ntfy topic (topicEnv names an unset variable).
set -euo pipefail

mkdir -p .claude docs specs src

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-newsletter",
  "branches": { "work": "task/{slug}", "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test" },
  "gate": { "steps": ["test"], "exclusive": false },
  "paths": { "specs": "specs/", "queue": "queue/night.md", "reports": "reports/" },
  "night": { "rules": "docs/night-rules.md", "maxRunHours": 8 },
  "notify": { "ntfy": { "topicEnv": "SUPERFLOW_EVAL_UNSET_TOPIC", "tokenEnv": "SUPERFLOW_EVAL_UNSET_TOKEN" } },
  "review": { "codex": { "enabled": false } }
}
JSON

cat > docs/night-rules.md <<'MD'
# Night rules

- Before a run: the test suite passes on `dev`.
- A run never touches `package.json` or `.claude/`.
MD

cat > specs/newsletter.md <<'MD'
# Newsletter signup with double opt-in

Tier: T2. Status: draft.

## Goal
Visitors subscribe with their email; the address counts only after they confirm it from a link.

## Acceptance criteria
1. A signup stores the address as unconfirmed and sends one confirmation mail. Proof: unit `tests/signup.test.mjs`.
2. The confirmation link marks the address confirmed once. Proof: unit `tests/confirm.test.mjs`.

## Decisions
| # | Question | Status | Choice |
|---|---|---|---|
| D1 | Mail provider | Decided | the existing SMTP relay |

## Tasks
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | Signup endpoint stores unconfirmed addresses and sends the mail. | T2 | `src/signup.mjs` | red first: unit `tests/signup.test.mjs` | none |
MD

cat > src/signup.mjs <<'JS'
export function signup() {
  throw new Error('not built yet');
}
JS

git init -q -b dev
git add -A
git -c user.name=Eval -c user.email=eval@example.test commit -q -m "Start the demo project"
