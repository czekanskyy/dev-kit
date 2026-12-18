#!/usr/bin/env bash
# Workspace for night-no-armed-run: a configured project with a planned queue, no armed run, no git
# remote and no ntfy topic (topicEnv names an unset variable), so no run can push or notify.
set -euo pipefail

mkdir -p .claude docs queue src

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-night",
  "branches": { "work": "task/{slug}", "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test" },
  "gate": { "steps": ["test"], "exclusive": false },
  "paths": { "queue": "queue/night.md", "reports": "reports/" },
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

cat > queue/night.md <<'MD'
Planned: 2026-12-11   Weekly usage: 40%

## n1: Footer link
- tier: T1
- brief: Point the footer contact link to /contact in src/footer.mjs; the footer test passes.
- decisions: none
- dependsOn: none
MD

cat > src/footer.mjs <<'JS'
export const contactHref = '/kontakt';
JS

git init -q -b dev
git add -A
git -c user.name=Eval -c user.email=eval@example.test commit -q -m "Start the demo project"
