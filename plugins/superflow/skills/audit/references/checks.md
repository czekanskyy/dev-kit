# Audit checks

Read this when `audit` runs its checks (step 3). Run only the checks whose tool is installed or that
need no tool; list the rest under "Not run" with the reason. Use the project's own commands from
`.claude/workflow.json` first.

## Performance (lab)

- Key pages: the home page, the page of the main flow (checkout, sign-up, the editor) and one
  content page. A running local dev or preview server only.
- next-dev-loop with `agent-browser` (Next.js 16.3 or later on Turbopack): Web Vitals per page, INP
  after the main interaction.
- `lighthouse <url> --output=json --output-path=<artefacts folder>/lighthouse-<page>.json
  --chrome-flags="--headless"`: LCP, CLS and TBT (not INP). A dev server inflates the numbers: say
  so, and prefer a production build the user already serves locally. Never build or start the app
  here (a build rewrites its output and runs the project's scripts): with no server running, the
  performance checks are not run, and the report names the command for the user.
- `playwright-cli`: a `PerformanceObserver` reading of LCP and CLS, and INP after a click.
- Bands: good LCP up to 2.5 s, INP up to 200 ms, CLS up to 0.1; poor over 4 s, 500 ms, 0.25.

## Accessibility (WCAG 2.2 AA)

- Automated: `axe <url> --exit` or `pa11y --standard WCAG2AA <url>`, Lighthouse's accessibility
  category, `impeccable detect --json` for design-level issues (count findings by rule). A tool that
  exits with an error or writes no parseable result: not run.
- Check each automated finding in the browser before it becomes a finding; drop a false positive
  with a note.
- Source checks without a browser: `lang` on `<html>`, `alt` on images, labels on form fields,
  buttons with a name, headings in order, `outline: none` without a focus style.
- Manual list (not run unless done in this session): keyboard only through the main flow, visible
  focus, 200% zoom without loss, `prefers-reduced-motion` honoured, target size at least 24 by 24
  CSS px (2.5.8), focus not obscured (2.4.11), no drag-only action (2.5.7), a screen reader reading
  the main flow.

## SEO

- Per key page: one `<title>`, a meta description, a canonical URL, `lang`, one `h1`, Open Graph
  title and image, a 200 status.
- Site: `robots.txt` (no `Disallow: /` in production), `sitemap.xml` listing the key pages, no
  `noindex` on a page meant to be found, redirects without chains, structured data that parses.
- Next.js: the Metadata API (`metadata` or `generateMetadata`) on each route, `app/sitemap.ts` and
  `app/robots.ts` when they exist.

## Dependencies

- `commands.outdated` and `commands.audit` as configured; without them `npm outdated --json` and
  `npm audit --json` (or the lockfile's package manager), `cargo audit` and `cargo deny --frozen
  check` when installed, only on a committed `Cargo.lock` (none: not run, since they would write
  one).
- Reachability: does the code import the affected package and call the affected function? An
  unreachable advisory drops one severity, with the reason.
- New dependencies since the last audit report (or the last tag): `git diff <ref> -- <lockfile>`;
  check each new name against the intended package (typosquats), its weekly downloads and its
  repository.
- Never `audit fix`, never an update, never a lockfile change.

## Security, quick pass

- Threat model in five minutes: what is valuable (accounts, payments, personal data, admin
  actions), where input enters (forms, API routes, webhooks, uploads, IPC), where trust changes
  (browser to server, server to database, webview to Rust).
- One pass over `riskPaths` and the changes since the last audit: access control on every route
  and server action, input validation, injection (SQL, HTML, shell), redirects built from input,
  secrets or tokens in tracked files (`git grep` for key-like strings; never open `.env` files),
  error pages that leak stack traces.
- Response headers: `Content-Security-Policy`, `Strict-Transport-Security`,
  `X-Content-Type-Options`, `frame-ancestors` or `X-Frame-Options`, cookies `Secure` and `HttpOnly`.
- Finding contract: attack path (who does what, step by step), impact, fix, and a check someone else
  can repeat (a request, a test, a command).

## Tauri checklist

- Capabilities and permissions: each window gets only the permissions it uses; no `*` scopes on
  `fs`, `shell` or `http`; remote URLs never get IPC access.
- `app.security.csp` is set and has no `unsafe-eval`; `dangerousDisableAssetCspModification` is off.
- Commands validate their arguments on the Rust side; no command runs a shell string built from
  input.
- Updater: signed updates, the public key in the config, an HTTPS endpoint.
- The rendered checks: only Windows WebView2 exposes a debugging port; on macOS and Linux they are
  not run.

## Licences

- Each dependency's licence (`license` in its `package.json` under `node_modules`, `cargo metadata
  --format-version 1 --frozen` or `cargo deny --frozen check licenses`; `--frozen` keeps the
  lockfile and the network out, and a failure is not run) against the project's own (`license` in
  `package.json` or `Cargo.toml`; `UNLICENSED` or none means proprietary).
- Flag: GPL or AGPL in a proprietary or permissively licensed project, LGPL statically linked, a
  missing or unknown licence, a licence that changed since the last audit.

## Supply-chain rules for the deep-mode recommendations

- Only the maker's own repository, named exactly; pinned to a tag or commit SHA; auto-update off.
- Before installing, read its `SKILL.md`, `hooks/hooks.json`, `.mcp.json`, commands, agents and
  every script. Flag piped remote scripts, base64 blobs, `npx -y` or `@latest`, fetching remote
  instructions at run time, writes to `settings*.json`, `CLAUDE.md` or memory files, reads of
  credential files, and invisible Unicode.
- Check the licence in the repository and in its manifests.
