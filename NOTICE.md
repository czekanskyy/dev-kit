# Notice

Superflow is MIT licensed ([LICENSE](LICENSE)). It copies no text or code from the sources below:
ideas are paraphrased in our own words and credited here, facts from the makers' documentation are
paraphrased with a link, and tools and plugins are recommended and linked, never vendored. Superflow
installs none of them.

How to read an entry:
- **Ref**: the commit or tag the entry refers to. For an idea, the commit of the default branch on
  the review date; for a recommended tool, the release or commit to pin; for an action in a
  template, the commit SHA the template pins.
- **Licence**: as the source states it, checked at repository level and in the folder or manifest
  used, since the two disagree in some repositories.
- **Reviewed**: the date the source, its licence and the ref were last checked for Superflow.

Before you install anything recommended here: pin it to the ref (or a later one you have read),
read its `SKILL.md`, hooks, MCP config, commands, agents and every script, leave auto-update off,
and read it again on every bump. Look for piped remote scripts, encoded blobs, `npx -y` or `uvx`
with `@latest`, instructions fetched at run time, writes to settings, `CLAUDE.md` or memory files,
reads of credential files and invisible Unicode.

## Ideas adapted, in our own words

| Source | URL | Ref | Licence | Reviewed | Used in |
|---|---|---|---|---|---|
| obra/superpowers | https://github.com/obra/superpowers | 22f0b463e7a5 | MIT | 2026-12-11 | the test policy, `fix`, `build`, the review intake, `prove`, `night` |
| mattpocock/skills | https://github.com/mattpocock/skills | 26fa27ad6814 | MIT | 2026-12-11 | `grill`, `fix`, `handoff`, `specify` |
| addyosmani/agent-skills | https://github.com/addyosmani/agent-skills | 57d90c8b288b | MIT | 2026-12-11 | `specify`, `grill`, `audit`, `design`, `launch` |
| anthropics/skills: skill-creator and frontend-design | https://github.com/anthropics/skills | c82f95bc9d46 | Apache-2.0 in each of the two skill folders (no repository licence) | 2026-12-11 | `learn`, `design`, the skill descriptions |
| anthropics/claude-plugins-official: code-review and feature-dev | https://github.com/anthropics/claude-plugins-official | c976f697a0dd | Apache-2.0 | 2026-12-11 | the reviewer agent, `build` for T3, `research` |
| leonardomso/rust-skills | https://github.com/leonardomso/rust-skills | 0e94a9e517cb | MIT | 2026-12-11 | `rust` |
| cloudflare/security-audit-skill: the finding contract and the single-pass diff review | https://github.com/cloudflare/security-audit-skill | b76cf16b6b6b | MIT | 2026-12-11 | `audit` |
| pbakaus/impeccable: an audit documents and does not fix; findings by dimension with priorities | https://github.com/pbakaus/impeccable | e6ec8be5eca2 | Apache-2.0, with a NOTICE (parts MIT, OFL, MPL) | 2026-12-11 | `audit`, `design` |
| Andrej Karpathy's post on how coding agents go wrong: the four principles | https://x.com/karpathy/status/2015883857489522876 | the post as published | none stated | 2026-12-11 | the `AGENTS.md` skeleton of `init` |
| forrestchang/andrej-karpathy-skills: the four principles, collected | https://github.com/forrestchang/andrej-karpathy-skills | 2c606141936f | MIT, declared in the README and manifest (no licence file) | 2026-12-11 | the `AGENTS.md` skeleton of `init` |
| agentskills.io specification | https://agentskills.io/specification | agentskills/agentskills 83021e2be457 | Apache-2.0 (code), CC-BY-4.0 (docs) | 2026-12-11 | skill fields and size limits, the trigger eval method |
| vercel/next.js: next-dev-loop, its order of checks (`/_next/mcp` first, the browser for behaviour) | https://github.com/vercel/next.js/tree/v16.5.1/skills/next-dev-loop | v16.5.1 | MIT | 2026-12-12 | `nextjs`, `prove` |
| tauri-apps/tauri-action: the release workflow example of its README | https://github.com/tauri-apps/tauri-action | action-v1.0.0 | MIT | 2026-12-12 | the `release` template |
| dtolnay/rust-toolchain: its rule for SHA pins | https://github.com/dtolnay/rust-toolchain | d915a31d3cb6 | MIT | 2026-12-12 | the `release` template |

## Facts from the makers' documentation, paraphrased with links

| Source | URL | Ref | Licence | Reviewed | Used in |
|---|---|---|---|---|---|
| Claude Code docs (skills, plugins, hooks, plugin eval) | https://code.claude.com/docs | Claude Code 2.1.345 | none stated | 2026-12-11 | every skill, the hooks, the evals |
| Next.js docs | https://nextjs.org/docs | Next.js 16.5.1 | MIT (vercel/next.js) | 2026-12-12 | `nextjs`, `prove`, `init` |
| Payload docs | https://payloadcms.com/docs | Payload v3.96.0 | MIT (payloadcms/payload) | 2026-12-12 | `payload`, the `deploy` template |
| The Rust Book, the Cargo and Clippy books, rustdoc, the Rust API Guidelines | https://doc.rust-lang.org | the stable docs as published | MIT or Apache-2.0 (rust-lang) | 2026-12-12 | `rust`, the `rust` and `tauri` presets |
| Tauri v2 docs | https://v2.tauri.app | tauri-apps/tauri-docs `v2` 9e07c39b1fae | MIT | 2026-12-12 | `tauri`, the `release` template, `launch` |
| Coolify docs and API routes | https://coolify.io/docs | coollabsio/coolify `main` 3d00c4a8e9f1 | Apache-2.0 | 2026-12-12 | the `deploy` template |
| Node.js test runner, Vitest and Playwright docs | https://nodejs.org/api/test.html | the docs as published | MIT (Node.js, Vitest), Apache-2.0 (Playwright) | 2026-12-12 | the runner sections of `write-tests` |
| Slint: AI coding assistants | https://docs.slint.dev/latest/docs/slint/guide/tooling/ai-coding-assistants/ | the docs as published | GPL-3.0-only OR Slint licences | 2026-12-12 | `init` |

## Recommended and linked

Superflow names these tools where they help and uses them only when they are installed.

| Tool or plugin | URL | Ref to pin | Licence | Reviewed | Named by |
|---|---|---|---|---|---|
| Payload official skill and plugin | https://github.com/payloadcms/payload | the `3.x` branch for Payload 3 (277782d38002 when reviewed); Payload 4 ships the skill in its package | MIT | 2026-12-12 | `payload`, the `nextjs-payload` preset |
| next-dev-loop | https://github.com/vercel/next.js/tree/v16.5.1/skills/next-dev-loop | v16.5.1 | MIT | 2026-12-13 | `nextjs`, `prove`, `audit` |
| agent-browser | https://github.com/vercel-labs/agent-browser | v0.45.0 | Apache-2.0 | 2026-12-13 | `nextjs`, `prove`, `audit` |
| Playwright CLI (`playwright-cli`) | https://github.com/microsoft/playwright-cli | v0.1.26 | Apache-2.0 | 2026-12-13 | `nextjs`, `prove`, `audit` |
| impeccable | https://github.com/pbakaus/impeccable | skill-v4.13.11 | Apache-2.0, with a NOTICE | 2026-12-13 | `design`, `audit` |
| frontend-design | https://github.com/anthropics/skills/tree/main/skills/frontend-design | c82f95bc9d46 | Apache-2.0 | 2026-12-13 | `design` |
| shadcn skill | https://ui.shadcn.com/docs/skills | shadcn-ui/ui shadcn@4.24.1 | MIT | 2026-12-13 | `design` |
| security-guidance | https://github.com/anthropics/claude-plugins-official/tree/main/plugins/security-guidance | c976f697a0dd | Apache-2.0 | 2026-12-13 | `audit` deep mode |
| Cloudflare security-audit-skill | https://github.com/cloudflare/security-audit-skill | b76cf16b6b6b (no release tag yet) | MIT | 2026-12-13 | `audit` deep mode |
| Trail of Bits skills | https://github.com/trailofbits/skills | c8b882174a4a | CC-BY-SA-4.0: linked only, nothing taken | 2026-12-13 | `audit` deep mode |
| Slint plugin | https://github.com/slint-ui/ai-plugins | c2991ef3275c | GPL-3.0-only OR LicenseRef-Slint-Royalty-free-2.0 OR LicenseRef-Slint-Software-3.0, in the README (no licence file) | 2026-12-13 | `init` |
| Lighthouse | https://github.com/GoogleChrome/lighthouse | v13.8.0 | Apache-2.0 | 2026-12-13 | `audit` |
| axe CLI (`@axe-core/cli`) | https://github.com/dequelabs/axe-core-npm | v4.14.1 | MPL-2.0 | 2026-12-13 | `audit` |
| Pa11y | https://github.com/pa11y/pa11y | 10.0.0 | LGPL-3.0 | 2026-12-13 | `audit` |
| cargo-audit | https://github.com/rustsec/rustsec | cargo-audit/v0.23.0 | Apache-2.0 OR MIT | 2026-12-13 | `audit` |
| cargo-deny | https://github.com/EmbarkStudios/cargo-deny | 0.22.3 | MIT OR Apache-2.0 | 2026-12-13 | `audit` |

## Pinned in a project skill template

| Action | URL | Ref | Licence | Reviewed | Template |
|---|---|---|---|---|---|
| tauri-apps/tauri-action | https://github.com/tauri-apps/tauri-action | 1deb371b0cd8bd54025b384f1cd735e725c4060f (action-v1.0.0) | MIT | 2026-12-12 | `release` |
| actions/checkout | https://github.com/actions/checkout | 3d3c42e5aac5ba805825da76410c181273ba90b1 (v7.0.1) | MIT | 2026-12-12 | `release` |
| actions/setup-node | https://github.com/actions/setup-node | 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce (v7.2.0) | MIT | 2026-12-12 | `release` |
| dtolnay/rust-toolchain | https://github.com/dtolnay/rust-toolchain | d915a31d3cb64096b97269d1c7dd6373c82e7d31 (`master`, 2026-12-10) | MIT | 2026-12-12 | `release` |

## Read and not recommended

| Source | URL | Ref | Licence | Reviewed | Why |
|---|---|---|---|---|---|
| actionbook/rust-skills | https://github.com/actionbook/rust-skills | 5c40d3ad7851 | none (the manifest claims MIT) | 2026-12-11 | no licence, a hook that injects text into most prompts, an MCP server from an unpinned package, a setup script that writes settings |
| nodnarbnitram/claude-code-extensions: the tauri-v2 skill | https://github.com/nodnarbnitram/claude-code-extensions | 35e7f7deae68 | MIT | 2026-12-11 | factual errors: Tauri 1 updater keys, no `createUpdaterArtifacts`, broad default permissions |
| vercel-labs/agent-skills | https://github.com/vercel-labs/agent-skills | 18e8440f8e9e | none (no licence file) | 2026-12-11 | no licence: linked only, nothing taken |

## Evidence cited in the research

| Source | URL | Ref | Licence | Reviewed | Used for |
|---|---|---|---|---|---|
| Vercel: AGENTS.md outperforms skills in agent evals | https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals | the post as published | none stated | 2026-12-11 | short stack skills that `build`, `fix` and `specify` name |
| Snyk: ToxicSkills | https://snyk.io/blog/toxicskills-malicious-ai-agent-skills-clawhub/ | the post of 2026-02-05 | none stated | 2026-12-11 | the checks before you install anything above |
