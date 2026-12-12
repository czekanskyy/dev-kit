---
name: nextjs
description: Guides work on a Next.js app (routes, layouts, metadata, caching, proxy, next.config) from the docs of the installed version, checked through the dev server. Use when editing Next.js files.
paths:
  - "next.config.*"
  - "app/**"
  - "src/app/**"
  - "pages/**"
  - "src/pages/**"
  - "proxy.*"
  - "middleware.*"
---

# Next.js in this project

This skill holds no framework knowledge: the docs of the installed version do, and they change
between minor versions. It holds the order of work, the checks and the traps, for any work on a
Next.js project, also inside `build`, `specify` or `fix`. The project's own skills and `AGENTS.md`
come first where they say more.

## 1. The version and its docs, before any code

- Version: read `version` in `node_modules/next/package.json` (no such file: the dependencies are
  not installed; say so, and use https://nextjs.org/docs for the major version in `package.json`).
- `AGENTS.md` holds a block between `<!-- BEGIN:nextjs-agent-rules -->` and
  `<!-- END:nextjs-agent-rules -->` (`next dev` writes it from 16.5 on, unless `agentRules: false`
  in the config): follow it. Never edit between the markers, since `next dev` rewrites them; the
  block is committed like any doc.
- No block: the docs ship in `node_modules/next/dist/docs/` (16.2 on), with an `llms.txt` index.
  Grep it for each API before using it, and read the page; no `llms.txt` there, grep the `.md`
  files. Older than 16.2, or no such folder: https://nextjs.org/docs for that major version.
- Never write an API from memory of another version: 16 renamed `middleware` to `proxy`, made
  Cache Components a top-level `cacheComponents` flag (no more `experimental.ppr` or `dynamicIO`)
  and changed `revalidateTag`. A codemod the docs name (`npx @next/codemod@<installed version> ...`)
  is proposed to the user, never run on your own.

## 2. Rendering and data

- Server Components by default. `'use client'` goes on the smallest leaf that needs state, effects
  or browser APIs: everything it imports ships to the browser.
- Keep pages static where they can be: reading cookies, headers or search params, or uncached data,
  makes a route dynamic. After changing a page that was static, check the route table `next build`
  prints (the gate's build step) and say when a route changed kind.
- Cache Components on (`cacheComponents: true`): uncached data sits inside `<Suspense>`, cached work
  is marked with `'use cache'`, `cacheLife` and `cacheTag`, and a mutation expires its tags
  (`updateTag` in a Server Action, `revalidateTag` elsewhere). Off: the caching rules of the
  installed version's docs. Never mix the two models in one change.
- Server Actions and Route Handlers are public endpoints: each one checks the session and validates
  its input itself. A hidden button is no access control.
- Only `NEXT_PUBLIC_*` variables reach the browser, inlined at build time; a secret never gets the
  prefix, and a value that must change without a rebuild is read on the server.

## 3. Metadata and the page basics

- Each public page has a title and a description: a `metadata` export, or `generateMetadata` when
  it depends on data, in its `page` or `layout` (Server Components only, never both in one segment).
  The root layout sets `metadataBase` so Open Graph URLs resolve; `app/robots.ts` and
  `app/sitemap.ts` where search matters.
- `next/image` with `width` and `height` (or `fill` and `sizes`) and `next/font`: both keep CLS
  down. Docs: https://nextjs.org/docs/app/api-reference/functions/generate-metadata.

## 4. Check it runs, cheapest first

1. The gate (`commands` in `.claude/workflow.json`): lint, types, tests, build.
2. A dev server already running for this checkout: `.next/dev/lock` names it. Never start a second
   one on top, and never stop one you did not start.
3. next-dev-loop when installed (`npx skills add vercel/next.js --skill next-dev-loop`; Next 16.3 or
   later with Turbopack, `agent-browser` 0.31.1 or later): `/_next/mcp` first (routes, errors,
   compile issues, logs), the browser only for "behaves as intended". Otherwise `playwright-cli`.
   Neither: say what was not checked. Never install a tool from here; name it for the user.
4. T2 and T3: `prove` takes the same order and puts the evidence into the PR.
