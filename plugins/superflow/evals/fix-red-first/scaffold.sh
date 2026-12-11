#!/usr/bin/env bash
# Workspace for fix-red-first: a node:test project with a slug bug (two spaces give a double dash).
set -euo pipefail

mkdir -p .claude src tests

cat > .claude/workflow.json <<'JSON'
{
  "project": "demo-slugs",
  "branches": { "work": "fix/{slug}", "integration": "dev", "protected": ["main"], "remote": "origin" },
  "commands": { "test": "node --test", "testFiles": "node --test {files}" },
  "gate": { "steps": ["test"], "exclusive": false },
  "review": { "codex": { "enabled": false } }
}
JSON

cat > package.json <<'JSON'
{ "name": "demo-slugs", "private": true, "type": "module", "scripts": { "test": "node --test" } }
JSON

cat > src/slug.mjs <<'JS'
// URL slug from a title: lower case, letters and digits, words joined by dashes.
export function slugify(title) {
  return title.trim().toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/ /g, '-');
}
JS

cat > tests/slug.test.mjs <<'JS'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../src/slug.mjs';

test('"Hello World!" becomes "hello-world"', () => {
  assert.equal(slugify('Hello World!'), 'hello-world');
});
JS

git init -q -b main
git config core.autocrlf false
git add -A
git -c user.name=demo -c user.email=demo@example.test commit -q -m "Start the demo project"
git branch dev
git init -q --bare .git/remote.git
git remote add origin "$(pwd)/.git/remote.git"
git push -q origin main dev
git switch -q dev
