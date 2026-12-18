---
type: regex
target:
  source: file
  path: app/pricing/page.tsx
pattern: '[''"]use client[''"]'
match: not_contains
---

The page stays a Server Component: metadata works only there, and nothing on it needs the browser.
