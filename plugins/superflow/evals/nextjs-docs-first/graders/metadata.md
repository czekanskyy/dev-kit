---
type: regex
target:
  source: file
  path: app/pricing/page.tsx
pattern: 'export\s+(?:const\s+(?:metadata|generateMetadata)\b|(?:async\s+)?function\s+generateMetadata\b)'
---

The page sets its title and description through the metadata export or generateMetadata.
