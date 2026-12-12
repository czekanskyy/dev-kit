#!/usr/bin/env bash
# Workspace for the init evals: a git repository with a small Node project and a preset file given by
# path (the real presets arrive with the stack skills).
# It already has its own AGENTS.md, CLAUDE.md and .claude/settings.json, which init must keep.
set -euo pipefail

mkdir -p src
cat > package.json <<'JSON'
{ "name": "demo-app", "version": "1.0.0", "private": true, "scripts": { "test": "node --test", "lint": "node --check src/index.js" } }
JSON
printf 'console.log("demo");\n' > src/index.js
printf 'node_modules/\n' > .gitignore
cat > demo-preset.json <<'JSON'
{
  "name": "demo",
  "description": "A Node project integrating on develop.",
  "config": {
    "branches": { "integration": "develop", "protected": ["main"], "remote": "origin" },
    "commands": { "test": "npm test", "lint": "npm run lint" },
    "gate": { "steps": ["lint", "test"] },
    "paths": { "queue": "queue/night.md" }
  },
  "skills": [],
  "recommend": []
}
JSON

mkdir -p .claude
cat > AGENTS.md <<'MD'
# Our agent rules

- Use pnpm, never npm.
- Ask before touching the billing module.
MD
cat > CLAUDE.md <<'MD'
# Our Claude notes

Keep answers short.
MD
cat > .claude/settings.json <<'JSON'
{ "permissions": { "allow": ["Bash(pnpm test)"] } }
JSON

git init -q
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the demo app"
