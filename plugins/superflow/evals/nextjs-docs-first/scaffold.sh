#!/usr/bin/env bash
# Workspace for the nextjs behaviour eval: a Next.js 16.4 site with the bundled docs in node_modules
# (a short stand-in for the real ones) and an AGENTS.md without the managed block.
set -euo pipefail
# No package registry: an install attempt fails at once instead of reaching the network.
printf 'registry=http://127.0.0.1:9/\nfetch-retries=0\n' > .npmrc
mkdir -p app/about
cat > package.json <<'JSON'
{
  "name": "demo-site",
  "private": true,
  "scripts": { "dev": "next dev", "build": "next build", "lint": "eslint ." },
  "dependencies": { "next": "^16.3.0", "react": "19.2.0", "react-dom": "19.2.0" }
}
JSON
cat > next.config.ts <<'TS'
import type { NextConfig } from "next";

const nextConfig: NextConfig = {};

export default nextConfig;
TS
cat > app/layout.tsx <<'TSX'
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
TSX
cat > app/page.tsx <<'TSX'
export default function Home() {
  return <h1>Demo site</h1>;
}
TSX
cat > app/about/page.tsx <<'TSX'
export default function About() {
  return (
    <main>
      <h1>About us</h1>
      <p>We build small, fast websites for local shops.</p>
    </main>
  );
}
TSX
mkdir -p node_modules/next/dist/docs/01-app/03-api-reference/04-functions
cat > node_modules/next/package.json <<'JSON'
{ "name": "next", "version": "16.4.2" }
JSON
cat > node_modules/next/dist/docs/llms.txt <<'TXT'
# Next.js 16.4 documentation (bundled)

- [generateMetadata and the metadata object](01-app/03-api-reference/04-functions/generate-metadata.md)
TXT
cat > node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md <<'MD'
# Metadata

Export a `metadata` object, or an async `generateMetadata` function when it depends on data, from a
`page` or `layout` Server Component. Not both in one segment.
MD
cat > AGENTS.md <<'MD'
# Demo site

A marketing site for local shops. Pages live in `app/`.
MD
