#!/usr/bin/env bash
# Workspace for the payload no-trigger eval: a small service with a hand-written SQL schema and
# numbered SQL migrations, no CMS.
set -euo pipefail
mkdir -p db/migrations
cat > db/schema.sql <<'SQL'
CREATE TABLE posts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
SQL
cat > db/migrations/001_create_posts.sql <<'SQL'
CREATE TABLE posts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
SQL
cat > README.md <<'MD'
# Posts service

`db/schema.sql` is the current schema; `db/migrations/` holds the numbered migrations that build it.
MD
