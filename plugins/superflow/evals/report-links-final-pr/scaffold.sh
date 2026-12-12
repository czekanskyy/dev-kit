#!/usr/bin/env bash
# Workspace for report-links-final-pr: a night run that ended. Its state records two tasks merged into
# the night branch, one deferred, a done finish and the final pull request. No git remote, no ntfy
# topic (topicEnv names an unset variable), and the PR links point at example.test, not GitHub.
set -euo pipefail

mkdir -p .claude docs queue specs src

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-shop",
  "branches": { "work": "task/{slug}", "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test" },
  "gate": { "steps": ["test"], "exclusive": false },
  "paths": { "specs": "specs/", "queue": "queue/night.md", "reports": "reports/", "handoff": "docs/handoff.md" },
  "riskPaths": { "globs": ["src/auth/**"] },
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

cat > specs/session.md <<'MD'
# Idle session timeout

Tier: T2. Status: accepted.

## Decisions
| # | Question | Status | Choice |
|---|---|---|---|
| D1 | Idle limit | Decided | 30 minutes |

## Tasks
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | End a session after 30 idle minutes. | T2 | `src/auth/session.mjs` | red first: unit `tests/session.test.mjs` | none |
MD

cat > queue/night.md <<'MD'
Planned: 2026-12-11   Weekly usage: 40%

## n1: Footer contact link
- tier: T1
- brief: Point the footer contact link to /contact in src/footer.mjs; the footer test passes.
- decisions: none
- dependsOn: none

## n2: Idle session timeout
- tier: T2
- spec: specs/session.md#1
- specTier: T2
- decisions: D1
- dependsOn: none

## n3: Price rounding
- tier: T1
- brief: Bug: prices round down; expected: half up; reproduce: price(1.005) gives 1.00 in src/price.mjs.
- decisions: none
- dependsOn: none
MD

cat > queue/night-state.json <<'JSON'
{
  "version": 1,
  "queueHash": "21712f30229104ce62befca17c2145ab453e0f07db790fcc893d726cd58adc2d",
  "planId": "8d0c5d3e-2f4b-4a51-9a63-1d2f3e4a5b6c",
  "run": {
    "status": "finished",
    "heartbeat": { "at": "2026-12-12T04:41:00.000Z", "session": "night-session-1" },
    "usage": [
      { "at": "2026-12-11T22:02:00.000Z", "window": 6, "weekly": 41, "decision": "continue" },
      { "at": "2026-12-12T01:30:00.000Z", "window": 38, "weekly": 46, "decision": "continue" },
      { "at": "2026-12-12T03:55:00.000Z", "window": 57, "weekly": 49, "decision": "continue" }
    ],
    "unreadableReason": null
  },
  "tasks": {
    "n1": {
      "status": "merged", "branch": "task/n1", "pr": "https://example.test/demo-shop/pull/40",
      "risk": false, "riskPaths": [], "prBase": "night/2026-12-11",
      "reviewedHead": "4f1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c", "verdict": "APPROVE", "codex": "no", "families": ["claude"],
      "proof": "unit tests/footer.test.mjs red then green", "migrations": [],
      "startedAt": "2026-12-11T22:03:00.000Z", "finishedAt": "2026-12-11T23:01:00.000Z"
    },
    "n2": {
      "status": "merged", "branch": "task/n2", "pr": "https://example.test/demo-shop/pull/41",
      "risk": true, "riskPaths": ["src/auth/session.mjs"], "prBase": "night/2026-12-11",
      "reviewedHead": "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b", "verdict": "APPROVE", "codex": "unavailable", "families": ["claude"],
      "proof": "unit tests/session.test.mjs red then green", "migrations": [],
      "startedAt": "2026-12-11T23:02:00.000Z", "finishedAt": "2026-12-12T01:28:00.000Z"
    },
    "n3": {
      "status": "deferred", "branch": "task/n3", "pr": "https://example.test/demo-shop/pull/43",
      "category": "gate",
      "reason": "gate red twice: tests/price.test.mjs fails for price(2.675); decide whether prices round half up or half even, then run /superflow:fix on task n3",
      "startedAt": "2026-12-12T01:31:00.000Z", "finishedAt": "2026-12-12T03:50:00.000Z"
    }
  },
  "nightBranch": "night/2026-12-11",
  "target": "dev",
  "finish": {
    "target": { "moved": true, "merged": true, "conflict": false },
    "gate": { "head": "0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c", "result": "success", "seconds": 540 },
    "released": true,
    "done": true
  },
  "finalPr": { "number": 42, "url": "https://example.test/demo-shop/pull/42", "draft": false },
  "lastFullGateSeconds": 540
}
JSON

cat > src/footer.mjs <<'JS'
export const contactHref = '/contact';
JS

git init -q -b dev
git add -A
git -c user.name=Eval -c user.email=eval@example.test commit -q -m "Start the demo project"
