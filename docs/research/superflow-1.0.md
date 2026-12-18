# Superflow 1.0 research

Stage A of the Superflow 1.0 plan, written 2026-12-11. Read-only research: what the 1.0 spec
(`specs/superflow-1.0.md`) builds on. Every new or changed rule in a Superflow skill must cite a
row of this document, the official docs, another author's skill or a test result.

## 1. Method

- Sources were read by read-only subagents on 2026-12-11. GitHub content came through the
  authenticated `gh api` (no clones, no installs, no scripts run from other repositories). Web pages
  came through a fetch tool that returns model-summarised text, so re-check exact wording before
  quoting any page.
- Licences were checked at repo level (GitHub licence API) and again per skill folder or manifest,
  because the two disagree in several repos.
- Claude Code changelog coverage: 2.1.287 (2026-10-01) to 2.1.345 (2026-12-10). Not retrieved:
  2.1.313, 2.1.324, 2.1.338, 2.1.342 to 2.1.344.
- This document paraphrases; it copies no text from the sources.
- Facts about the pilot project (the client project that moves to Superflow in stage F) are kept
  out of this public repository; only the generalised findings are here.

## 2. Facts confirmed in the Claude Code docs (A4)

### 2.1 `disable-model-invocation` and night triggers

| Fact | Source |
|---|---|
| The flag removes the skill from Claude's context. The user can still run `/name`; Claude cannot call it through the Skill tool, and the skill is not preloaded into subagents. | https://code.claude.com/docs/en/skills |
| A scheduled fire (session `/loop`, CronCreate) runs only skills Claude may invoke itself; a skill with the flag reaches Claude as plain text. Stated under `/loop`; CronCreate uses the same mechanism (inference). | https://code.claude.com/docs/en/scheduled-tasks |
| Desktop scheduled tasks: the docs do not say whether a slash command in a saved prompt expands. The saved prompt is stored as the body of `~/.claude/scheduled-tasks/<task>/SKILL.md`. Allow rules from `~/.claude/settings.json` apply to those sessions. | https://code.claude.com/docs/en/desktop-scheduled-tasks |
| Cloud routines: the docs do not say either way. | https://code.claude.com/docs/en/routines |
| Since 2.1.325 (2026-11-13), scheduled tasks and `/loop` ask before running a skill that declares `allowed-tools` or `hooks`, unless `Skill(<name>)` is in `permissions.allow`. | Claude Code changelog |
| Headless `claude -p`: a prompt starting with `/skill-name` runs a user-invocable skill. The namespaced form is not mentioned. `--bare` skips hooks, so a night run must never use it. | https://code.claude.com/docs/en/headless |
| Whether another skill or a subagent can call a flagged skill: the docs do not say. Inference: no, because the block sits on the Skill tool. | skills page |

Consequences for 1.0:

1. Drop the flag from `night` and from `report`. 0.5 `night-run` tells the model to run `run-report`,
   which carries the flag (`skills/night-run/SKILL.md`), so that step can never run as written.
2. `night` and `report` must not declare `allowed-tools` or `hooks`, or an unattended trigger stops at
   a permission question (2.1.325).
3. Trigger prompts are written in natural language, for example "Run the superflow night skill with
   --until 06:00", never as a slash command.
4. Protection against an accidental run stays where 0.5 already has it: `night` without `--until` or
   `--for` only continues a run that is armed and valid (`night-lock.mjs status`), and the guard
   registers a night session only through `night-lock.mjs claim`.
5. Eval: a natural-language trigger prompt in an empty folder, graded with `tool_used: Skill`
   (`input_match` on `superflow:night`, `arm: both`). Without a project config the skill stops at its
   first step, so the case has no side effects.

### 2.2 `paths`

- Glob patterns for files that activate the skill; the frontmatter table applies to plugin skills
  too. Patterns are relative to the primary working directory, so a subagent working elsewhere may
  not match. Source: https://code.claude.com/docs/en/skills
- The docs say the listing always contains every skill name. They do not say that a `paths` skill's
  description stays out of the listing until a matching file is touched. No saving is assumed:
  measure it with `/context` and `/skill-doctor` in stage D.

### 2.3 Other skill frontmatter

| Field | Meaning | Note for 1.0 |
|---|---|---|
| `context: fork` | Runs the skill in a forked subagent | `research`; candidates `audit`, `release` |
| `agent` | Subagent type for the fork | |
| `allowed-tools` | Tools usable without asking while the skill runs | Never on skills fired by triggers (2.1.325) |
| `model` | Model for the turn when run with `/name` | |
| `effort` | Effort for the rest of the turn | |
| `user-invocable: false` | Only Claude may invoke it | |
| `argument-hint` | Autocomplete hint | May be rejected by claude.ai uploads |

- Plugin skills are not affected by `skillOverrides`, so users cannot shrink Superflow's listing
  that way.
- 2.1.340: skills whose frontmatter is over 64 KB are not loaded.

### 2.4 Listing budget

- The listing budget is 1% of the model's context window. Description plus `when_to_use` is capped
  at 1,536 characters per skill (`skillListingMaxDescChars`). Over budget, descriptions are dropped
  starting with the least-invoked skills; names always stay. Levers: `skillListingBudgetFraction`,
  `SLASH_COMMAND_TOOL_CHAR_BUDGET`. Source: https://code.claude.com/docs/en/skills
- `/doctor` estimates the listing's cost and its biggest contributors; `/context` shows the Skills
  row after the budget; `/skill-doctor` (2.1.252 or later) shows cost and usage per skill and
  excludes bundled and enterprise skills.
- The Agent Skills spec estimates 50 to 100 tokens per catalog entry (https://agentskills.io/specification).
- Arithmetic: 1% of a 200k window is about 2,000 tokens, roughly 8,000 characters including names.
  The 0.5 descriptions are 329 to 563 characters (5,014 in total; 3,465 listed, because the three
  night skills carry the flag). 1.0 has about 27 skills; at 0.5 lengths that is about 11,000
  characters before project skills and other plugins. A typical client project adds about 2,500
  characters of its own skills.
- Consequence: descriptions of at most 200 characters, main use first; the flag on every skill the
  5.4 rule allows (section 6.3); measurement with `/doctor` in stage D on the `nextjs-payload` preset.

### 2.5 Namespacing

- Plugin skills are `/superflow:<skill>`, agents `superflow:<agent>`. A project skill with the same
  name coexists with the plugin skill. Source: skills page and
  https://code.claude.com/docs/en/plugins/manifest-reference
- Two enabled plugins with the same manifest name: the hooks of one are left out. Never ship two
  copies named `superflow`.
- Reserved prefixes (`claude-`, `anthropic-`) are errors; `superflow` is fine. Claude Code has a
  built-in `/init`, so Superflow docs always write the namespaced `/superflow:init`.

### 2.6 `claude plugin validate`

`claude plugin validate <path> [--strict] [--json]`. Checks manifest types, paths that must exist
inside the plugin root, `userConfig`, kebab-case and reserved names, MCP entries and skill
frontmatter; warns on unknown fields, a `CLAUDE.md` at the plugin root and a missing `version`,
`description` or `author`. Exit 0 pass (with or without warnings), 1 failed (or any warning with
`--strict`), 2 unexpected error. Stage D runs it with `--strict`.

### 2.7 `claude plugin eval`

- Needs 2.1.269 or later. The layout `evals/<case>/prompt.md` plus `evals/<case>/graders/*.md` is
  the documented layout for new suites, so the 0.5 evals already conform.
- `prompt.md` frontmatter: `name`, `tags`, `plugins`, `runs`, `model`, `max_turns` (default 10),
  `timeout_seconds` (300), `allowed_tools`, `disallowed_tools`, `env` (keys start with `EVAL_`).
  Optional `case.yaml`: `schema_version: "1.1"`, `context.scaffold_script`, `history_file`, `add_dirs`.
- Graders: `regex`, `tool_used` (`tool`, `input_match`, `min`, `max`), `tool_order`, `file_exists`,
  `llm` (2 of 3 judge votes), `baseline`; frontmatter `weight` and `arm` (`with-only` or `both`);
  targets `last_message`, `trace`, `files`, a file path, `mock_calls`.
- Should trigger: `tool_used` on `Skill` with `min: 1`. Should not trigger: `min: 0` and `max: 0`.
  Skill graders count in a with/without run only with `arm: both`.
- Runs: 3 per arm by default. A case passes when its with-arm score is at least `--threshold`
  (default 1.0); any failing case exits 1. The delta against the no-plugin arm is reported but never
  changes the exit code; `--ablation none` skips that arm.
- Sandbox: fresh temporary home and workspace, no personal or project config. It is not a boundary
  against the plugin's own code.
- Results go to `<eval dir>/results/<timestamp>/` (`aggregate-result.json`, `report.html`).
  Publishing to claude.ai is automatic when the account can publish, so always pass `--no-publish`.
- Useful CI flags: `--trust-plugin --json <file> --threshold <n> --model <pinned> --no-publish
  --max-cost-usd <n>`.
- skill-creator's `evals.json` is a different format; neither tool reads the other's files.
- Source: the plugin eval reference on code.claude.com (as surfaced by the docs agent).

Consequences:

1. Safety and merge cases run with `--threshold 1.0`, the rest with 0.67 (2 of 3). Split them by
   `tags` if the CLI filters by tag (verify in stage D), otherwise by two eval directories.
2. The 0.5 evals give `allowed_tools` without Bash, so step 0 of every skill (`config.mjs`) cannot
   run in them. 1.0 evals allow Bash or use a scaffold.

### 2.8 Renaming plugin, marketplace and repository

| Change | Effect on installed users | Source |
|---|---|---|
| Plugin `name` | Breaks every `enabledPlugins` and `pluginConfigs` key. The fix is a `renames` map in `marketplace.json` (old name to new name or `null`); Claude Code rewrites user, project and local settings, not managed settings. | https://code.claude.com/docs/en/plugins/host-marketplace |
| Marketplace `name` | A marketplace is identified by its name; no rename or alias mechanism is documented. `renames` works only inside one marketplace. | same |
| Marketplace source in settings | Claude Code re-fetches from the new source. | same |
| GitHub repository | Claude Code docs say nothing. GitHub's docs describe web and git redirects after a rename, which stop if the old name is reused; not fetched in this session, confirm before stage E. | https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository |
| Pinned `ref` | Users stay on the tagged commit; a moving ref without a version change leaves them on the cached copy. 2.1.340: listing edits reach users only with a new version. 2.1.345 fixed plugins being uninstalled after a rename when the marketplace cannot be read. | host-marketplace page, changelog |

Consequence: decision 5.1 (rename plugin and marketplace together) stands, but `dev-kit@dev-kit`
cannot migrate to `superflow@superflow` automatically. `MIGRATION.md` gives the manual steps
(replace the `extraKnownMarketplaces` key and source, replace the `enabledPlugins` key, remove the
old marketplace). Projects pinned to the old tag keep working through the GitHub redirect until
they migrate. Also check whether raw `githubusercontent` URLs (old `$schema` values) redirect.

### 2.9 Hooks API and the guard

Current contract (https://code.claude.com/docs/en/hooks):

- Command hooks get JSON on stdin: `session_id`, `transcript_path`, `cwd`, `permission_mode`,
  `hook_event_name`, and `agent_id`/`agent_type` inside a subagent.
- PreToolUse `permissionDecision`: `allow`, `deny`, `ask`, `defer` (precedence deny, defer, ask,
  allow; `defer` only in `-p`). `permissionDecisionReason` goes to the user for ask, to Claude for
  deny. `updatedInput` replaces the whole input. Exit 2 blocks with stderr to Claude; top-level
  `decision`/`reason` are deprecated for PreToolUse.
- Default timeout 600 s. A timed-out PreToolUse hook does not block unless `onFailure: "block"`.
- Stop and SubagentStop: `decision: "block"` with a `reason`; check `stop_hook_active`; at most 8
  continuations (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`). Notification hooks cannot block.
- Matchers: `*` or empty for all; letters, digits, `_`, `-`, spaces, `,` and `|` are exact names;
  anything else is an unanchored regex. `if` takes one permission-rule string.
- Plugin hooks live in `hooks/hooks.json` under a top-level `hooks` key and merge with user and
  project hooks. `${CLAUDE_PLUGIN_ROOT}` is the installed version's folder; `${CLAUDE_PLUGIN_DATA}`
  survives updates. On Windows, exec-form paths keep backslashes; PowerShell is the default hook
  shell when Git Bash is missing.

Changes from 2026-10-01 to 2026-12-10 that touch PreToolUse or Bash guards:

| Version | Change | Effect on the 0.5 guard |
|---|---|---|
| 2.1.288 | PreToolUse hooks that fail to match now block instead of being skipped | Re-check the exact meaning in stage C |
| 2.1.292 | PreToolUse approvals no longer bypass the permission prompt | None: the guard never approves |
| 2.1.299, 2.1.310 | Windows PreToolUse hooks no longer fail open without Git Bash | Good for the guard |
| 2.1.300 | `updatedInput` is validated | None: not used |
| 2.1.309 | PowerShell hooks block on exit 2 | None: exit 2 not used |
| 2.1.321 | A PreToolUse `ask` is no longer lost when another hook's `defer` finishes first | None |
| 2.1.326 | `decision: "block"` holds in more cases | stop-check benefits |
| 2.1.327 | `/status` lists matchers that never match | Use in stage D |
| 2.1.329 | Code Mode: a PreToolUse error no longer refuses a call; set `onFailure: "block"` on hooks that must refuse | Relevant: see below |
| 2.1.339 | Warning when hooks edit tool input after auto mode's check | None |
| 2.1.340 | Windows Bash backslash handling matches Git Bash | Re-run guard tests on Windows |
| 2.1.341 | Bash refuses most commands whose backslashes a hook doubled | None: the guard does not rewrite input |
| 2.1.345 | Auto mode ignores approvals from hooks of skills, commands and agents; plugin hooks still approve | None: the guard never approves |

The 0.5 guard uses exec form, emits only `deny` and `ask`, never `updatedInput`, always exits 0 and
swallows internal errors, so it fails open on a crash or timeout. Nothing since 0.5.0 breaks it.
Candidate for 1.0: `onFailure: "block"` on `guard-bash` and `guard-files`, so a crash or timeout
refuses instead of allowing (at least in night sessions).

### 2.10 Plugin manifest

Source: https://code.claude.com/docs/en/plugins/manifest-reference and the plugin dependency docs.

- `dependencies` (name, `name@marketplace` or `{name, version, marketplace}`; cross-marketplace
  needs `allowCrossMarketplaceDependenciesOn`); `optionalDependencies` since 2.1.331.
- `userConfig` (string, number, boolean, directory, file; `sensitive: true` goes to the secure store).
- `relevance` suggestions work only when an admin lists the marketplace in
  `pluginSuggestionMarketplaces`, so they do not help Superflow recommend other plugins.
- `version` pins users to that version until it changes; auto-update is off by default for
  third-party marketplaces; `sha` pinning needs 2.1.324 or later.
- `engines["claude-code"]` (2.1.323 or later): plugins outside the range are not loaded. 1.0 sets a
  floor that covers 2.1.325 (trigger permission rule) and 2.1.269 (plugin eval).

## 3. Sources (A3)

### 3.1 Summary

| Source | Licence | Use in Superflow | Maps to |
|---|---|---|---|
| code.claude.com docs (skills, plugins, hooks, plugin eval) | Docs | Facts, section 2 | all |
| [agentskills.io](https://agentskills.io/specification) | Spec code Apache-2.0, docs CC-BY-4.0 | Field rules, size limits, trigger-eval method | all skills, `learn` |
| [obra/superpowers](https://github.com/obra/superpowers) | MIT | Paraphrase mechanisms | test policy, `fix`, `build`, `review`, `prove`, `night` |
| [mattpocock/skills](https://github.com/mattpocock/skills) | MIT | Paraphrase mechanisms | `grill`, `fix`, `handoff`, `specify` |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT | Paraphrase mechanisms | `specify`, `audit`, `design`, `launch`, `grill` |
| [anthropics/skills](https://github.com/anthropics/skills) | No repo licence; skill-creator and frontend-design are Apache-2.0 per folder | Paraphrase method | `learn`, `design`, description tuning |
| [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official) | Apache-2.0 (repo and per plugin) | Paraphrase; recommend security-guidance | `review`, reviewer agent, `audit` |
| [forrestchang/andrej-karpathy-skills](https://github.com/forrestchang/andrej-karpathy-skills) | No LICENSE file; README and manifest declare MIT | Own wording, credit Karpathy and the repo | `init` (AGENTS.md skeleton) |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | No LICENSE file; react-best-practices declares MIT in frontmatter only | Link only | structure ideas |
| [Vercel: AGENTS.md vs skills](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) | Blog | Evidence | `nextjs`, `payload`, `init` |
| [Next.js 16.3 AI improvements](https://nextjs.org/blog/next-16-3-ai-improvements), [AI agents guide](https://nextjs.org/docs/app/guides/ai-agents) | Docs; next-dev-loop is MIT | Recommend next-dev-loop | `nextjs`, `prove`, `init` |
| [Payload AI tooling](https://payloadcms.com/docs/beta/getting-started/ai-tooling) | MIT | Recommend official skill | `payload`, `init` |
| [shadcn skills](https://ui.shadcn.com/docs/skills) | MIT | Recommend when `components.json` exists | `design`, `init` |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 with NOTICE (parts MIT, OFL, MPL) | Recommend; call its detector if installed | `design`, `audit` |
| [Playwright agent CLI](https://playwright.dev/agent-cli/skills) | Apache-2.0 | Recommend as browser driver | `prove`, `init` |
| [leonardomso/rust-skills](https://github.com/leonardomso/rust-skills) | MIT | Paraphrase a few rules; optional recommendation | `rust` |
| [actionbook/rust-skills](https://github.com/actionbook/rust-skills) | None (manifest claims MIT) | Do not recommend | supply-chain warnings |
| [Tauri v2 docs](https://v2.tauri.app) | Makers' docs | Link, never copy | `tauri`, `release`, `launch` |
| [tauri-apps/tauri-action](https://github.com/tauri-apps/tauri-action) | MIT | Use pinned in the template | `release` |
| [nodnarbnitram/claude-code-extensions](https://github.com/nodnarbnitram/claude-code-extensions) tauri-v2 | MIT | Take two patterns; do not recommend (factual errors) | `tauri` |
| [Slint AI assistants](https://docs.slint.dev/latest/docs/slint/guide/tooling/ai-coding-assistants/), [slint-ui/ai-plugins](https://github.com/slint-ui/ai-plugins) | GPL-3.0 or Slint licences (manifest only) | Recommend, never vendor | `init` |
| [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) | MIT | Recommend for deep mode | `audit` |
| [trailofbits/skills](https://github.com/trailofbits/skills) | CC-BY-SA-4.0 | Recommend and link only; never copy | `audit` |
| [Snyk ToxicSkills](https://snyk.io/blog/toxicskills-malicious-ai-agent-skills-clawhub/) | Blog | Evidence for the supply-chain policy | `init`, `NOTICE.md`, docs |
| [Coolify docs](https://coolify.io/docs) | Docs | Facts for the template | `deploy` |

### 3.2 agentskills.io

Read: specification, best practices, optimizing descriptions, adding skills support; Codex skills
docs for portability.

- Take: `name` 1 to 64 characters, lowercase, digits and hyphens, equal to the folder name;
  `description` up to 1,024 characters (stricter than Claude Code's 1,536). Body under about 5,000
  tokens and 500 lines; references one level deep, each with an explicit "read this when" line.
  Include only what the agent would get wrong without it; one default plus an escape hatch; a
  gotchas section in the body; output templates instead of prose; validate, fix, repeat loops.
- Take (portability): Codex reads only `name` and `description` and limits its catalog to 2% of the
  window. Its equivalent of `disable-model-invocation` is `agents/openai.yaml` with
  `policy.allow_implicit_invocation: false`. Claude Code extensions (`context: fork`, `paths`,
  `hooks`, `model`, `effort`) must degrade gracefully when the skill runs inline elsewhere.
- Take (trigger evals): about 20 realistic queries, half near misses, 3 runs each, a fixed
  train/validation split, pick by validation score. Use only for the few auto-triggered skills.
- Reject: `allowed-tools` as a safety control (experimental, pre-approves rather than restricts);
  "pushy" descriptions, which mis-route in a catalog of 25 sibling workflow skills.

### 3.3 obra/superpowers

Read: `skills/test-driven-development`, `verification-before-completion`, `systematic-debugging`,
`receiving-code-review`, `writing-plans`, `subagent-driven-development` (with its fix-loop
reference), two design notes under `docs/superpowers/specs/`, `hooks/session-start`.

- Take -> test policy, `fix`, `build`: the red must be a failure (not an error) for the expected
  reason; a test that passes at once tests existing behaviour; run the whole suite and name failures
  you did not cause.
- Take -> "break the code on purpose": prove a regression test by reverting the fix and watching it
  fail; before writing a test, name the production change that would make it fail. Mutation
  checklist: wrong constant or argument, wrong branch, missing side effect, empty or default
  return, missing validation. Give the same list to the reviewer.
- Take -> test quality: expected values worked out by hand (an expected value computed with the code
  under test always passes); no change-detector tests; mock only at slow or external boundaries.
- Take -> `prove`: for each claim, the command that proves it, run fresh, read exit code and
  failure count, then state the claim with the evidence. "The subagent said it passed" is not
  evidence; check the diff.
- Take -> `review` intake (decision 5.2): read all findings, restate them, check each against the
  code, then answer or push back with technical reasons; clarify every unclear item before
  implementing any; implement one at a time with tests; before building something a reviewer asks
  for, check whether the code is used at all.
- Take -> `build`, `night`, implementer and reviewer agents: brief and diff passed as files; the
  implementer writes its full report to a file and returns a few lines; the reviewer gets the diff
  from a base recorded before dispatch; implementers never start reviewers; every dispatch names
  its model; a capped fix loop with recorded rulings. Their stop conditions for unattended work
  (irreversible operation, security-sensitive action, side effect outside the worktree, a plan too
  broken to follow) fit `night`.
- Take -> `fix`: after 3 failed fixes, stop and question the design; at night, defer the task.
- Take -> `specify`: global constraints copied from the spec into each task; an interfaces block per
  task; a short list of the inputs most likely to break with a test for each.
- Reject: all-caps "iron law" rhetoric and long rationalization tables (the TDD skill is about 1,500
  words plus a reference); a SessionStart hook that injects a meta-skill into every session (about
  490 words each time); per-task plus final review on the strongest model for every plan (too
  costly; keep per-task review for T3); Bash helper scripts (awkward on Windows).
- Evidence: one measured run cost about 13 USD, about half of it in the controller; review loops
  driven by plan ambiguity are the biggest cost variance; the cheapest models take 2 to 3 times the
  turns, so reviewers need a mid-tier floor.

### 3.4 mattpocock/skills

Read: `grill-me` (and its `agents/openai.yaml`), `grilling`, `handoff`, `diagnosing-bugs`, `to-spec`,
and the out-of-scope notes on question limits.

- Take -> packaging: a thin user-only wrapper with `disable-model-invocation` that hands off to a
  model-invocable skill, plus `agents/openai.yaml` for the same behaviour in Codex.
- Take -> `grill`: order questions as a decision tree (ask only once the decisions it depends on
  are settled); each question carries a recommended answer worded so "yes" accepts it; facts are
  looked up, decisions are asked; done when nothing is silently assumed.
- Take -> `fix`: first build a feedback loop that goes red on this exact symptom, is deterministic
  and fast; a ladder of loop types from failing test to bisect; shrink the repro; 3 to 5 ranked
  hypotheses with a falsifying prediction each; tagged debug logs so cleanup is one search; a
  regression test only counts at a seam that reproduces the real bug, otherwise record the gap.
- Take -> `handoff`: dated, says its claims were true at that time; links specs, plans and commits
  instead of copying; suggests the next skills; redacts secrets.
- Take -> `specify`: write from what was already discussed; agree the test seams first; an out of
  scope section; no file paths or code in the spec body (they go stale).
- Reject: batched question rounds with no cap (conflicts with one question at a time); very long
  user-story lists and publishing to an issue tracker; coupling to a glossary and setup skill.

### 3.5 addyosmani/agent-skills

Read: `spec-driven-development`, `performance-optimization`, `accessibility-engineering`,
`security-and-hardening`, `shipping-and-launch`, `interview-me`, `evals/README.md`,
`docs/skill-anatomy.md`.

- Take -> `specify`, `grill`: a numbered assumptions block the user can correct; vague asks turned
  into measurable criteria; boundaries as always, ask first, never; a deferred section that can
  feed `queue`; end the turn after writing the spec so approval comes in a later turn.
- Take -> `audit`, `prove` (performance): measure, find the bottleneck, fix, re-measure under the
  same conditions, guard against regression; lab and field data kept apart; Core Web Vitals "good"
  thresholds LCP 2.5 s, INP 200 ms, CLS 0.1.
- Take -> `design`, `audit` (accessibility): pinned tool versions; fail closed when a tool gives no
  valid report; check automated findings in the browser; manual checks (keyboard, 200% zoom,
  reduced motion, visible focus); WCAG 2.2 target size 24 by 24 CSS px; an unrun screen-reader check
  is reported as untested, never as verified.
- Take -> `audit`, `upgrade` (security): a five-minute threat model; dependency findings triaged by
  reachability; never run `audit fix --force` automatically; deferred findings get a reason and a
  date; review new dependencies and lockfile diffs for typosquats.
- Take -> `launch`: rollback plan with trigger conditions written before deploy; first-hour checks.
- Take -> Superflow CI: free structural lint and a word-frequency routing check that each test
  prompt ranks its own skill first; token-costing behaviour runs on demand.
- Reject: enterprise rollout material (canaries, error budgets); a human gate on every phase
  (conflicts with tiers and night runs); 1,800 to 2,600-word skills and a SessionStart hook of about
  1,345 words; their launch checklist cites WCAG 2.1, so use 2.2 AA everywhere.

### 3.6 anthropics/skills

Read: `skills/skill-creator` (SKILL.md, `scripts/run_eval.py`, LICENSE.txt), `skills/frontend-design`.

- Take -> `learn` and Superflow's own development: run each test prompt with and without the change
  in the same turn; grade with evidence per assertion; aggregate pass rate, time and tokens with the
  delta; look for assertions that pass regardless of the skill and for flaky cases.
- Take -> description tuning: realistic queries with near-miss negatives; one-step queries never
  trigger a skill whatever the description says.
- Take -> all skills: explain why instead of all-caps rules; read transcripts, not only outputs;
  bundle a script when every run reinvents the same helper; split references by variant so only
  one loads.
- Take -> `design`: a compact token plan before code (a few named colours, type roles, a layout
  sketch, principles); responsive layout, visible focus and reduced motion as a silent floor;
  screenshot self-review; UI copy rules (a button says what happens, the same verb carries through
  the flow, errors say how to fix).
- Reject: copying skill-creator (about 5,200 words plus a viewer); running the full description
  optimiser on every skill (about 60 headless calls per iteration); frontend-design's list of
  specific design tells.

### 3.7 anthropics/claude-plugins-official

Read: `plugins/code-review/commands/code-review.md`, `plugins/feature-dev` (command and
code-reviewer agent), `plugins/security-guidance` (README, hooks, patterns).

- Take -> reviewer agent: an explicit false-positive list (pre-existing issues, what a linter
  catches, pedantry, issues silenced in code); a rule violation quotes the exact rule; each
  finding checked before it is reported; confidence scoring with only high-confidence findings
  reported. This is the producer side of the 5.2 intake rule.
- Take -> `build` for T3, `research`: explorer agents return lists of key files, not contents;
  2 to 3 approaches with a recommendation; findings offered as fix now, later, or accept.
- Take -> `audit`, `launch`: recommend security-guidance as an optional companion; its layers
  (pattern warnings after edits, diff review at turn end, deeper review on commit or push) and its
  hourly cap show what a cost-bounded design looks like.
- Reject: rebuilding security-guidance (Python plus a large SDK install, an LLM review every turn);
  4 or more parallel reviewers on every PR (only for T3 or the final night PR); batched clarifying
  questions and three parallel architects.

### 3.8 forrestchang/andrej-karpathy-skills

Read: `skills/karpathy-guidelines/SKILL.md`, `CLAUDE.md`, `README.md`, `.claude-plugin/plugin.json`.

- The four principles, in our own words: think before coding (state assumptions, show competing
  readings, ask when confused); simplicity first (the least code that does the job, no speculative
  features); surgical changes (touch only what the task needs, match the style, every changed line
  traces to the request); goal-driven execution (turn each task into a check you can run).
- Take -> `init`: the four principles in the AGENTS.md skeleton in at most about 120 words, with a
  credit to Karpathy's post and to the repo. Take -> reviewer and `tweak`: "every changed line
  traces to the request".
- Reject: verbatim copying (no licence text); installing it as an auto-triggered skill (matches
  almost every coding prompt); "ask when uncertain" at night (record the assumption, take the
  conservative path or defer).

### 3.9 vercel-labs/agent-skills and the Vercel AGENTS.md study

Read: `skills/react-best-practices` (SKILL.md, metadata, sample rules), `skills/web-design-guidelines`,
root `AGENTS.md`; the blog post and https://nextjs.org/evals.

- Take -> skill structure: an index of one line per rule plus one file per rule loaded on demand;
  rule sets pinned to an upstream commit with a hash and read locally, never fetched at run time;
  terse `file:line` findings.
- Evidence: on Next.js 16 API tasks the docs skill was not invoked in 56% of cases; pass rates were
  53% baseline, 53% with the skill, 79% with explicit instructions to use it and 100% with a
  compressed docs index in AGENTS.md. Wording mattered: "explore the project first" beat "must invoke
  the skill". On nextjs.org/evals (8 Dec 2026) frontier models score 100% with or without the
  pointer, while cheaper and older models gain 10 to 30 points. Vendor-run, undisclosed case count.
- Reject: the 108 KB compiled AGENTS.md (about 27k tokens); copying 70 React rules (no clear
  licence, many micro-optimisations, Next ships its own docs); Vercel-platform skills.

### 3.10 Next.js 16.3 and the AI agents guide

Read: the 16.3 blog post, https://nextjs.org/docs/app/guides/ai-agents, `vercel/next.js`
`skills/next-dev-loop/SKILL.md` (MIT).

- Facts: docs ship in the package at `node_modules/next/dist/docs/` with an `llms.txt`; `next dev`
  writes a managed block of about 10 lines into AGENTS.md between `BEGIN:nextjs-agent-rules` and
  `END:nextjs-agent-rules` markers (default from 16.5, `agentRules: false` turns it off; content
  outside the markers is kept; Next says to commit it). Next retired its knowledge skills in favour
  of the bundled docs.
- Facts: next-dev-loop verifies through the built-in `/_next/mcp` endpoint (routes, errors,
  compilation issues, logs, metadata) plus agent-browser (DOM, console, network, Web Vitals, React
  tree). It needs Next 16.3 with Turbopack and a minimum agent-browser version, and refuses rather
  than degrading. `next dev` forwards browser errors to the terminal; `.next/dev/lock` records the
  running server.
- Take -> `nextjs`: no restated framework knowledge; check the managed block exists, otherwise point
  to the bundled `llms.txt`; spend the budget on project traps.
- Take -> `prove`: next-dev-loop's four failure modes (compiles, runs without errors, behaves as
  intended, React-level behaviour) as the checklist for web criteria; a cheap tier first (lock file,
  compile issues, terminal errors), the browser only for "behaves as intended".
- Take -> `init`: never edit between the markers; tell the user to commit the block.
- Reject: a Superflow Next.js knowledge skill; next-dev-loop as mandatory (needs Turbopack and a
  global install), so `prove` keeps a Playwright fallback.

### 3.11 Payload AI tooling

Read: the docs page, `payloadcms/payload` main (4.0 beta) and the `3.x` branch.

- Facts: Payload 4 ships its skill inside the npm package (`node_modules/payload/skills/payload/SKILL.md`,
  about 8,000 tokens plus on-demand references) and `create-payload-app` writes an AGENTS.md
  pointer. The Claude Code plugin (`/plugin marketplace add payloadcms/payload`, then
  `/plugin install payload@payload-marketplace`) tracks `main`, which is 4.x content. On 3.x the npm
  package does not include the skill; the same skill lives on the `3.x` branch under
  `tools/claude-plugin/skills/payload`.
- Take -> `payload`: Payload 4 gets a one-line AGENTS.md pointer; Payload 3 gets the plugin pinned to
  the `3.x` branch (verify the ref syntax) or the online docs. Superflow's own skill keeps only the
  workflow the vendor skill does not own: schema change, migration, generated types, access-control
  tests, migration in deploy, script pitfalls.
- Reject: copying the vendor skill; importing it into CLAUDE.md (8k tokens every session);
  installing the marketplace plugin unpinned on a 3.x project.

### 3.12 shadcn skills

- Facts: `skills add shadcn/ui`; the skill is about 5,500 tokens plus references, activates when
  `components.json` exists, injects live project facts with a `!` command, and ships its own evals.
- Take -> `nextjs`, `payload`, `init`: inject live facts (installed versions, dev server lock) with
  `!` commands instead of static prose, using local binaries only. Take -> `design`: defer to the
  shadcn skill when it is present.
- Reject: copying it; `@latest` inside injected commands (network fetch on every load).

### 3.13 pbakaus/impeccable

Read: tree, `.claude/skills/impeccable/SKILL.md`, `reference/audit.md`, manifests, README, NOTICE.

- Facts: one skill with about 24 sub-commands and a deterministic detector
  (`impeccable detect --json|--sarif`, about 62 rules; exit 2 means findings). Its plugin installs
  SessionStart, PostToolUse and Stop hooks that feed findings back after every UI edit.
- Take -> `audit`, `design`: call `impeccable detect --json` when installed and summarise counts;
  report by dimension with priority levels; "an audit documents, it does not fix"; `PRODUCT.md` and
  `DESIGN.md` as the design context files. Take -> `prove`/`audit` for Tauri: Windows WebView2
  exposes a debugging port; macOS and Linux webviews do not, so the rendered check is reported as
  not run.
- Reject: re-implementing its commands (Apache-2.0 with NOTICE duties, actively maintained); its
  hooks enabled by default on a limited plan; live mode.

### 3.14 Playwright agent CLI

Read: agent-cli skills, introduction and snapshots pages, the `microsoft/playwright-cli` README.

- Facts: `playwright-cli` keeps a browser daemon per session; snapshots are accessibility trees
  written to files with element refs; scoped and shallow snapshots and `find` are cheaper than a
  full capture; cross-browser; can generate real Playwright tests.
- Take -> `prove`: driver order Next 16.3 with Turbopack -> next-dev-loop plus agent-browser; other
  web apps -> `playwright-cli`; no webview -> CLI, API and log evidence. Snapshots stay in files;
  screenshots are saved and referenced by path; verified flows can become committed tests.
- Reject: Playwright MCP as default (large schemas); installing both browser CLIs; copying either
  vendor's skill.

### 3.15 Rust skills

- leonardomso/rust-skills (MIT): 268 rules in 26 categories; the index alone is about 38.7 KB.
  Take -> `rust`: index plus on-demand files, about 10 times smaller; `thiserror` for libraries and
  `anyhow` for apps, `expect` only for invariants, context on errors; lint levels in `[lints]` or
  `[workspace.lints]`; `#[expect(lint, reason = "...")]` instead of `#[allow]` (stable since 1.81);
  unit tests in `mod tests`, integration tests in `tests/`, runnable doctests; committed
  `Cargo.lock`, `--locked` in CI, `rust-version` declared. Reject: the large index, runtime fetching
  of rules from an unpinned raw URL, unverified "Rust 1.100" claims.
- actionbook/rust-skills (no licence): take only the idea "is this failure expected or a bug?" and
  `context: fork` for heavy procedures. Reject and do not recommend: a `UserPromptSubmit` hook that
  injects routing text into most prompts, an MCP server launched with `npx -y ...@latest`, and a
  setup script that writes `settings.local.json`.

### 3.16 Tauri v2 docs, tauri-action, the tauri-v2 skill

Read: v2.tauri.app security (overview, capabilities, permissions, scopes, CSP, lifecycle), calling
Rust, state management, updater, distribution, signing (Windows, macOS, Linux), GitHub pipelines,
mocking and WebDriver testing; `tauri-action` (`action.yml`, README, CHANGELOG, signing example);
`plugins/cce-tauri/skills/tauri-v2` in nodnarbnitram/claude-code-extensions.

- Take -> `tauri`: capabilities live in `src-tauri/capabilities/` and are all on unless the config
  lists them; the app's own commands are callable from every window unless restricted in `build.rs`;
  a window gets the union of its capabilities; prefer per-command permissions over `*:default`;
  deny overrides allow; commands must enforce their own scope; CSP only when configured, no remote
  scripts; register all commands in one `generate_handler!`; errors must serialize (a `thiserror`
  enum with a manual `Serialize`); `State<'_, Mutex<T>>` without `Arc`; a mismatched state type
  compiles but fails at run time.
- Take -> `tauri` tests: `mockIPC` and friends for the frontend, the `tauri::test` feature on the
  Rust side, WebdriverIO's Tauri service for e2e (plain `tauri-driver` has no macOS support).
- Take -> `release` template: `tauri-action` pinned by commit SHA with a version comment;
  v1.0.0 (2026-06-29) renamed `includeUpdaterJson` to `uploadUpdaterJson` and `assetNamePattern` to
  `releaseAssetNamePattern`; always set `tagName` (`app-v__VERSION__`); `releaseDraft: true`; the
  documented runner matrix; secrets only in GitHub Secrets.
- Take -> `launch` and `release`: updater keys from `tauri signer generate`, private key and password
  as env vars (not `.env`), `bundle.createUpdaterArtifacts: true`, public key content in config,
  TLS endpoints; `latest.json` needs every listed platform; losing the key strands every installed
  user, so back it up offline. macOS needs a Developer ID certificate and notarization; Windows
  OV or EV certificates or a cloud signing service; AppImage signing with gpg and a published key ID.
- Take -> from the tauri-v2 skill: a symptom, cause, fix table and a "last verified" date stamp.
  Reject and do not recommend: it uses v1 updater keys, omits `createUpdaterArtifacts`, cites a
  signing variable not in the official docs and suggests broad default permissions.
- Reject: copying config examples or per-format bundling pages; mobile signing in 1.0; paid or
  emulated CI setups as defaults.

### 3.17 Slint

- Facts: install with `/plugin marketplace add slint-ui/ai-plugins` then `/plugin install slint@slint`.
  The plugin starts a local Node MCP server and uses a remote docs MCP server, and expects
  `slint-lsp`. The royalty-free licence requires visible attribution and does not cover embedded.
- Take -> `init`: recommend the official plugin with those warnings; `launch`: the attribution item
  for closed-source desktop apps; skills point at Slint's `.md` doc pages and `llms.txt`.
- Reject: our own Slint skill; copying its guidance (licences incompatible with MIT).

### 3.18 Security audit sources and skill supply chain

- cloudflare/security-audit-skill (MIT): a full audit of a medium repo takes about 1 to 2.5 hours and
  costs about 17 to 51 USD; a diff review uses one agent. It asks before starting agents or fetching
  sources. Installed by cloning and copying, and it runs its bundled Node scripts. Take -> `audit`
  deep mode: recommend it, show the cost estimate first, have users check out a tag or SHA. Take ->
  quick mode: the idea of a single-pass diff review and a finding contract (attack path, impact, fix,
  independent check), in our own words. It has no Tauri coverage, so `audit` keeps its own Tauri
  checklist.
- trailofbits/skills (CC-BY-SA-4.0): recommend `insecure-defaults`, `differential-review`,
  `supply-chain-risk-auditor` (npm, PyPI, Go; not Cargo) and, for deep mode, `static-analysis`,
  `sharp-edges`, `rust-review`. Never copy text or structure: share-alike would force CC-BY-SA on
  the adapted material. Some of its plugins ship hooks or MCP servers; review before enabling.
- Snyk ToxicSkills (2026-02-05): 3,984 skills scanned, 36.8% with at least one flaw, 13.4% with a
  critical issue, 76 confirmed malicious. Patterns: obfuscated `curl | bash`, password-protected
  archives, credential theft, hidden or invisible-Unicode prompt injection, runtime loading of
  remote instructions, memory-file poisoning, typosquatting. Take -> supply-chain policy (section 3.21).

### 3.19 Coolify

Read: deployments overview, build and deployment model, deploy webhooks, API deploy and deployment
status endpoints, API authorization and permissions, pre and post-deployment commands, health checks,
rolling updates, rollbacks, environment variables (all under https://coolify.io/docs).

- Facts: deploys are triggered from the UI, Git webhooks, the deploy webhook or API
  (`POST /api/v1/deploy?uuid=...`, bearer token) or the CLI, and are queued; poll
  `GET /api/v1/deployments/{uuid}`. Token permissions include `read` (secrets redacted),
  `read:sensitive`, `deploy`, `write`; tokens can be scoped to resources. Pre-deployment commands run
  in the old container and abort on failure; post-deployment commands run in the new container and
  only log failures. Health checks run inside the container (the image needs curl or wget). Rolling
  updates need no published host port and no fixed container name. Rollback redeploys a kept image
  and never reverts migrations or storage.
- Take -> `deploy` template: a deploy-only token scoped to one resource, never `read:sensitive`; the
  agent handles the token only as an env reference; deploy, poll to a terminal status, health check
  and smoke test, rollback by commit on failure, each step recorded as evidence; migrations run at
  container start in the new image (inference) and are written expand and contract, because old and
  new code overlap and rollback keeps the schema.
- Reject: SSH or `docker` commands on the server; tag-wide webhooks; relying on post-deploy commands.
- Verify before the template ships: the literal deployment status strings and Payload's
  production-migration option.

### 3.20 Cross-source conclusions

1. **Test policy (5.2).** Red means a failure for the expected reason, recorded before the fix. A
   regression test is proven by reverting the fix. Each logic test names the break it catches, with
   the mutation checklist for both implementer and reviewer. Expected values are literals.
2. **`fix`.** Feedback loop first, then ranked hypotheses; stop after 3 failed fixes (defer at
   night); record the gap when no seam reproduces the bug.
3. **`prove`.** Output an evidence table: criterion, command or artefact, result, status (verified,
   manual-untested, failed). Never "verified" without fresh output. Cheap evidence first, browser
   last; snapshots and screenshots stay in files.
4. **Review on both sides.** Reviewer: false-positive list, exact rule quotes, each finding checked
   before reporting. Build and fix: verify each finding before fixing, clarify all unclear items
   first, record rejections with evidence.
5. **Subagent cost.** Briefs and diffs as files, reports to files with a few lines returned, a named
   model per dispatch, no nested reviewers, a mid-tier floor for reviewers.
6. **`grill`.** One question at a time, chosen by dependency order, each with a recommended answer
   that "yes" accepts; stop when answers become predictable, with a soft cap.
7. **Knowledge vs workflow.** Framework knowledge stays in the vendors' bundled docs, reached through
   a short AGENTS.md pointer; Superflow's stack skills hold only workflows and project traps, and
   inject live facts with local commands. Superflow's own flow invokes them, so auto-trigger
   weakness does not apply.
8. **Recommend, do not copy:** Payload skill (pinned per major version), shadcn skill,
   next-dev-loop with agent-browser or `playwright-cli`, impeccable (hooks off), security-guidance,
   Cloudflare security-audit, selected Trail of Bits plugins, the Slint plugin.
9. **Context budget.** No SessionStart injection; descriptions of at most 200 characters; bodies of
   about 150 lines with one level of references; no `@latest` in injected commands; third-party hooks
   that write into context after every edit stay off.
10. **Portability.** Spec fields plus Claude Code extensions that degrade gracefully; ship
    `agents/openai.yaml` only if Codex portability becomes a goal (not in 1.0 scope).

### 3.21 Supply-chain policy for third-party skills Superflow recommends

1. Only maker-official or reputable-org sources, named by exact repository (guards against typosquats).
2. Pin each to a tag or commit SHA; record URL, ref, licence and review date in `NOTICE.md`; re-review
   on every bump; leave auto-update off.
3. Before installing, read `SKILL.md`, `hooks/hooks.json`, `.mcp.json`, commands, agents and every
   script. Flag piped remote scripts, base64 blobs, `npx -y` or `uvx` with `@latest`, runtime fetching
   of remote instructions, writes to `settings*.json`, `CLAUDE.md` or memory files, reads of credential
   files, and invisible Unicode.
4. No auto-run: no prompt-injecting `UserPromptSubmit` hooks, no MCP servers from unpinned packages.
5. Licence check at repo level and in manifests (Slint and actionbook show they disagree).
6. Superflow itself ships no hooks that fetch remote content and no `@latest` installs.

### 3.22 `NOTICE.md` candidates

Adapted ideas, paraphrased, credited: obra/superpowers (MIT), mattpocock/skills (MIT),
addyosmani/agent-skills (MIT), anthropics/skills skill-creator and frontend-design (Apache-2.0),
anthropics/claude-plugins-official code-review and feature-dev (Apache-2.0), leonardomso/rust-skills
(MIT), cloudflare/security-audit-skill (MIT, finding contract idea), the four principles (Karpathy's
post and forrestchang/andrej-karpathy-skills, licence text missing), agentskills.io (CC-BY-4.0 if
quoted). Recommended and linked only: Payload, shadcn, next-dev-loop, agent-browser, Playwright CLI,
impeccable, security-guidance, Trail of Bits, Slint, tauri-action (used in a template, pinned).
Not recommended: actionbook/rust-skills, the nodnarbnitram tauri-v2 skill, vercel-labs/agent-skills
(no licence).

## 4. The 0.5 plugin as the 1.0 baseline (A1)

### 4.1 Inventory

- 12 skills, 6 agents, 8 hook entries (PreToolUse for Bash, PowerShell and file tools; PostToolUse;
  Stop; SubagentStop; Notification; StopFailure), 8 CLIs (`config`, `risk`, `gate`, `queue`,
  `night-lock`, `notify`, `codex-review`, `deps`), a JSON schema, `defaults.json`, `templates/spec.md`.
- Tests: 14 files on `node:test`, about 650 cases (512 `test()` sites plus table-driven guard cases).
  No `package.json`; the run command is `node --test plugins/<plugin>/tests/`. gh is always injected
  through an `exec` parameter; there is no fake `gh` on PATH yet (stage D needs one).
- Evals: 8 cases (fix, specify, upgrade and guide refusal paths), `llm` graders; no night evals
  (dropped because the flag blocked the harness).
- Description lengths: triage 329, tweak 348, build 342, review 396, align 448, specify 399, fix 366,
  upgrade 466, guide 371, queue 458, night 528, report 563 characters.

### 4.2 Load-bearing names for the rename (step C1)

1. `marketplace.json` (marketplace name, plugin name, source folder, versions) and `plugin.json`
   (name, homepage, repository).
2. The `plugins/<name>/` folder: marketplace source, README links, `.gitignore`, the schema path in
   every skill's stop message.
3. Every `/<plugin>:<skill>` and `<plugin>:<agent>` reference in skills, `WORKFLOW.md`, READMEs and
   eval prompts.
4. Night marker folder `<git-common-dir>/dev-kit/` (`scripts/lib/night.mjs`, asserted in
   `night-guard.test.mjs`).
5. Gate lock `os.tmpdir()/dev-kit-gate.lock` (`gate.mjs`, asserted in `risk-gate.test.mjs`): old and
   new versions on one machine would not share it.
6. post-edit debounce fallback `tmpdir/dev-kit`.
7. Env vars `DEV_KIT_DEBUG`, `DEVKIT_NIGHT_LOCK_STALE_MS`, `DEVKIT_NIGHT_LOCK_WAIT_MS` (two spellings).
8. Schema `$id` and the example's `$schema` raw URL.
9. Install text in both READMEs.
10. User-visible strings in `config.mjs`, `gate.mjs`, `guard-files.mjs`, `hooks.json`,
    `night-lock.mjs` (`--who=` of the Linux sleep inhibitor).
11. Unaffected: the `local-gate` status context and notification titles.

### 4.3 Defects and inconsistencies found

Fix in 1.0 (they touch decided work):

- `night-run` must run `run-report`, which has the flag (section 2.1).
- The guard has no night-specific merge rule. With `night.merge: none` a green T0 to T2 merge without
  risk paths is still allowed; only skill text and `queue route` stop it. A night session can run
  `night-lock.mjs release`; shell writes to the queue or marker are not blocked (only file tools are).
  The 5.3 guard rules replace this.
- `night-run` says the implementer runs without `isolation: worktree`, but the agent's frontmatter
  sets it; check whether a caller can override it.
- `nextTask` defers a task permanently when its dependency is not merged; with the night branch the
  dependency is merged into that branch, so dependents can proceed.
- `guard-bash.mjs` hardcodes a project stage prefix (`^etap/`) and a test relies on it;
  `night-run` names `test` and `main` instead of `branches.protected`.
- `triage-task` routes T2 and T3 to a raw planner prompt instead of `plan-feature`; `workflow-help`
  leaves out several skills and its `allowed-tools` includes `Bash(node:*)` despite "changes nothing".
- `WORKFLOW.md` says T1 is "failing test first" while build and implementer apply test-first only to
  bugs; 5.2 settles this.
- Eval prompts lack Bash (section 2.7).
- Skills point users to `examples/workflow.example.json`, which is outside the installed plugin folder.

Record, decide in the spec (fix or defer to 1.1):

- `notify-hook.mjs` writes `night-state.json` without the state lock; three different lock
  implementations; duplicated helpers (`pidAlive`, `sleep`, `commonGitDir`, `samePath`).
- `night-state.json` and archives land next to the queue and nothing tells users to ignore them.
- Dead config keys: `tiers.*.e2e`, `worktree.teardown`, `stage.file`, `guard.packageManager`,
  `models.writer`.
- `config --validate` checks only the project file and runs only on request; 5.1 needs removed keys
  to fail with a migration message, so validation must run on load or in step 0.
- `gh pr comment` and `gh pr review` text is not checked for attribution.
- `codex-review.mjs` has no main-module guard; build-task has two steps numbered 4; the CHANGELOG
  still promises a 0.1.2 that never shipped.
- Night usage readings depend on a desktop-only tool; without it the reading is "unreadable", which
  pauses the run.

### 4.4 Night mode today vs 5.3

| Today (0.5) | 1.0 (decision 5.3) |
|---|---|
| Each task PR targets the integration branch | Each task PR targets the night branch |
| `queue route` gives merge, open or waiting; T2 never merges at night; T3 and risk paths wait | Every task merges into the night branch after green gate, APPROVE and an up-to-date head; risk paths and T3 marked in the final PR |
| `night.merge: none` or `lowRisk`; queue tasks carry `merge: yes|no` | Key and queue field removed; validation gives a migration error |
| Dependent of an unmerged task is deferred permanently | Dependents run once the dependency is merged into the night branch |
| Guard: ask becomes deny, no merge rules of its own | Guard: merge only into the night branch on the 5.3 conditions; deny merges into target and protected branches, force-push and deletion of the night branch; day sessions cannot push or merge into a live night branch |
| `run-report` lists merged, waiting and open PRs | `report` links the final PR and its table |

## 5. The pilot project (A2), generalised

Details of the client project stay out of this public repository; the full inventory is kept
locally next to this checkout (see `docs/handoff-1.0.md`). What matters for Superflow design:

- The project already pins the 0.5.0 tag, not 0.4.0. Several of its docs still say 0.4.0 and point
  at a cached plugin folder that no longer exists, so doc version strings drift; `align` should
  check pinned versions against docs.
- The old plugin name appears about 166 times in 29 files; about 24 are live docs and config, the
  rest are history (old specs, workflow history, old log entries) that must not be rewritten.
- The project's doc budgets are tight: one doc is a single byte under its limit and the log is at its
  entry cap. Renames must not grow files; MIGRATION.md should warn that budgeted docs need trimming.
- Its gate wrapper resolves the plugin through the installed-plugins registry, the plugin key and
  the marketplace key, with an env var override. A rename changes all of them, and the change hits
  the project's risk patterns (`process.env`), so the switch is at least T2.
- No night run has ever happened there and no trigger exists; the trial exit criterion only unlocks
  the old `night.merge: lowRisk`, so it needs a new definition (section 6.1).
- Its project skills show the house style for Superflow skills: about 1.3 to 2.7 KB, no H1, short H2
  sections, each rule followed by its reason in the same sentence (often a real incident), dry and
  direct, descriptions that say what the skill prevents and then when to use it. Generalisable rules:
  - schema work: regenerate types and import map, create a migration, read the generated migration
    before committing (an unexpected DROP means a drifted database, fix the database not the
    migration), prove it replays on an empty database, never hand-edit generated files, stop on any
    destructive prompt, schema work is single-agent;
  - scripts: top-level await (an async main exits early and looks like a successful no-op), pass
    switches through env vars and print the active mode, report by default and write only behind an
    explicit switch, confirm the database URL before destructive runs;
  - tests: name the guarantee, test what you were about to explain in a comment, empty and
    whitespace inputs, assert by shape when the exact output is not ours, say so when something
    cannot be tested instead of faking it, break the code on purpose;
  - stage release: never merge or touch protected branches or production, preconditions checked in
    order and stop at the first failure, the gate status read from GitHub not re-run, destructive
    migrations flagged, the PR body written to a temp folder.

## 6. Inputs for stage B

### 6.1 Needs decision candidates

| # | Question | Evidence |
|---|---|---|
| N1 | Which stage label does the pilot switch use: E01 (task document) or the project's current stage (its config and the 0.4.1 and 0.5.0 bumps use a later stage)? | Local inventory |
| N2 | New exit criterion for the pilot's night trials; the old one only unlocks `night.merge: lowRisk`, which 1.0 removes. | Section 5 |
| N3 | Exception to "no old plugin name left in the repo" for planning records (`docs/research/`, `specs/superflow-1.0.md`, `docs/handoff-1.0.md`), which must name it. | This document |
| N4 | Gate lock during migration: new lock name only, or also honour the old lock file so a 0.5 project and a 1.0 project on one machine never run gates at the same time. | Section 4.2 item 5 |

### 6.2 Proposed as Assumed (with evidence)

- Knowledge skills (`nextjs`, `payload`, `rust`, `tauri`) ship in the plugin with `paths`, not as
  `init` templates: they update with the plugin, `paths` costs nothing if it saves nothing, and
  descriptions stay short. Measure in stage D (sections 2.2, 2.4, 3.20 item 7).
- Description limit 200 characters, main use first (section 2.4).
- `onFailure: "block"` on the guard hooks (section 2.9).
- `engines["claude-code"]` floor covering 2.1.325 (section 2.10).
- Eval thresholds: safety and merge cases 1.0, others 2 of 3, split by tag or directory (section 2.7).
- Payload 3 projects use the official plugin pinned to the `3.x` branch (section 3.11).
- `context: fork` for `research`; consider it for `audit` (section 2.3, 3.15).

### 6.3 Preliminary `disable-model-invocation` eligibility (rule 5.4)

The rule: the flag only on a skill that no skill, subagent or scheduled task invokes, and only when
it has side effects. Eligible does not mean required; the spec decides each one.

| Skill | Invoked by another skill, agent or trigger | Side effects | Eligible |
|---|---|---|---|
| triage | `queue` triages each request | none | no |
| tweak, build, fix | triage routes, `night` | yes | no |
| review | build, `night` | PR comment | no |
| prove | build (T2, T3) | evidence files | no |
| night | trigger | yes | no |
| report | night | yes | no |
| specify | none expected | writes spec | yes |
| align | none | applies fixes after asking | yes |
| upgrade | none | writes report | yes |
| queue | none | writes queue, may arm a run | yes |
| init | none | writes config and docs | yes |
| grill, decide | maybe from `init` or `specify` | writes brief or ADR | yes if not called |
| design | maybe from `specify` | writes to spec | yes if not called |
| research | maybe from `grill` or `decide` | writes note | yes if not called |
| audit | maybe from `launch` | writes report | yes if not called |
| launch | none | read-only checks | no |
| handoff | maybe from `night` on pause | writes handoff | yes if not called |
| delegate | review (second opinion) | read-only | no |
| learn | none | drafts changes | yes |
| guide, nextjs, payload, rust, tauri | various | none | no |

## 7. To verify in later stages

- 2.1.288 wording about PreToolUse hooks that fail to match.
- Whether `claude plugin eval` filters by tag.
- Whether a caller can override the implementer's `isolation: worktree`.
- GitHub redirect behaviour for git and raw URLs after the repository rename.
- The marketplace `ref` syntax for pinning Payload's plugin to the `3.x` branch.
- Coolify deployment status strings; Payload's production migration option.
- Whether a slash command in a desktop scheduled-task prompt expands (moot once triggers use
  natural language, but worth recording in the pilot's trial notes).
