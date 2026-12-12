#!/usr/bin/env bash
# Workspace for the nextjs trigger eval: a small Next.js App Router site (no dependencies installed)
# whose about page has no metadata.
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
