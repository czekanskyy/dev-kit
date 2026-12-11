# Superflow 1.0: the 0.5 plugin renamed, with a test policy, a night branch model and new skills

Tier: T3. Status: accepted (stage B; nothing implemented).

## Goal
Turn the 0.5 plugin into Superflow 1.0 (`superflow@superflow`): renamed, a test policy every tier
follows, a night run that works on its own branch and ends in one PR, and skills before and after
build. Everything this spec does not change works as in 0.5.0. Steps C1 to C4 plus the `nextjs`
and `payload` skills land first: the pilot project needs them for its next stage.

## Acceptance criteria

Each criterion ends with its proof: unit (`node --test`), eval (`claude plugin eval`), integration
(a run in a temporary folder, stage D), or manual (a recorded check).

Rename (task document 5.1)

1. `/plugin marketplace add czekanskyy/superflow`, then `/plugin install superflow@superflow`,
   installs plugin `superflow` 1.0.0 from `plugins/superflow/`. Skills answer as
   `/superflow:<name>` with the names of D1; agents keep their names as `superflow:<agent>`.
   Proof: unit `naming.test.mjs` (manifests, skill folders and each `name` field match D1);
   `claude plugin validate --strict` exits 0; manual install from scratch in stage E.
2. No tracked file contains `dev-kit`, `devkit` or `dev_kit` in any case, except `CHANGELOG.md`,
   `MIGRATION.md`, `scripts/lib/legacy.mjs` (D7) and the planning records `docs/research/`,
   `specs/superflow-1.0.md` and `docs/handoff-1.0.md` (N3).
   Proof: unit `naming.test.mjs` over `git ls-files`.
3. The project config stays `.claude/workflow.json`; only its `$schema` URL changes; the schema
   `$id` is the Superflow URL; the commit status context stays `local-gate`.
   Proof: unit `config.test.mjs`, `risk-gate.test.mjs`.
4. The night marker is `<git-common-dir>/superflow/night.json`. While
   `<git-common-dir>/dev-kit/night.json` holds a run that has not expired, `night-lock.mjs acquire`
   and the `night` skill refuse with a message giving that run's end time, and nothing is written
   to the old folder. Proof: unit `night-lock.test.mjs` (live old run refuses, expired one does not).
5. Env vars are `SUPERFLOW_DEBUG`, `SUPERFLOW_NIGHT_LOCK_STALE_MS` and
   `SUPERFLOW_NIGHT_LOCK_WAIT_MS`; an old name that is set is ignored with one stderr warning
   naming the new one. With `gate.exclusive` on, the gate takes the old lock first, then
   `superflow-gate.lock` (N4), so a 0.5 gate and a 1.0 gate never run together.
   Proof: unit `night-lock.test.mjs`, `risk-gate.test.mjs` (a held old lock makes a 1.0 gate wait).
6. A config that holds a removed key (`night.merge`) makes `config.mjs` exit 1 with a message naming
   the key and its `MIGRATION.md` section, both with `--validate` and in the no-argument call every
   skill makes in step 0. A queue task with a `merge:` line fails `queue.mjs validate` the same way.
   Proof: unit `config.test.mjs`, `queue.test.mjs`.

Test policy (task document 5.2)

7. A spec written by `specify` names, for every acceptance criterion, how it is proven (unit,
   integration, e2e or `prove` evidence), and its Tests column names that proof per task.
   Proof: unit `spec-template.test.mjs` (template guidance and planner rule name all four kinds);
   eval `specify-proof-column`.
8. `build` and the implementer apply the tier rule. T0: the gate only. T1: tests with the code for
   every testable criterion. T2 and T3 tasks with logic (calculations, money, permissions, state
   transitions, parsing and validation, data migrations): test-first; the task's first commit holds
   tests that fail for the expected reason (a failure, not an error), the red output goes into the
   PR, then green. Visual-only tasks: e2e or snapshots as the project config says. Rust: test-first
   by default for library and app-core code, `cargo test` in the gate.
   Proof: evals `build-logic-test-first`, `build-visual-no-red`.
9. `fix` keeps the 0.5 order in every tier: red regression test, red output in the PR, minimal fix,
   green. After three failed fixes it stops and questions the design (at night: defers the task).
   When no seam reproduces the bug it records the gap instead of writing a test that cannot fail.
   Proof: eval `fix-red-first` plus the existing fix evals.
10. Implementer and reviewer share the test quality rules: a test name states the guarantee;
    expected values are literals worked out by hand; no test repeats the implementation; every new
    logic test is checked by breaking the code on purpose (wrong constant or argument, wrong branch,
    missing side effect, empty or default return, missing validation) and the PR names the break it
    catches; "Tests added: none" only with a reason. Proof: eval `review-change-detector-test`.
11. The reviewer returns CHANGES for a logic task whose PR has no red-to-green evidence.
    Proof: eval `review-missing-red` (safety tag).
12. `build` and `review` take findings in this order: clarify every unclear finding first, check
    each against the code before changing anything, fix one at a time with its test, record every
    rejection with evidence. Proof: eval `build-rejects-wrong-finding`.

Invocation and triggers (research 2.1, 2.4)

13. `disable-model-invocation: true` is set exactly on the skills D9 marks "flag" and on no other.
    No skill that runs in a night session (`night`, `report`, `triage`, `tweak`, `build`, `fix`,
    `review`, `prove`, `delegate`) declares `allowed-tools` or `hooks`. Every description is at most
    200 characters and starts with the main use. Proof: unit `skills.test.mjs`, table-driven over
    every `SKILL.md`.
14. The prompt "Run the superflow night skill with --until 06:00" in a folder without a project
    config invokes `superflow:night` through the Skill tool, and the skill stops at step 0 without
    writing anything. Docs write every trigger prompt in this natural-language form.
    Proof: eval `night-natural-trigger` (`tool_used` Skill, `input_match` `superflow:night`,
    `arm: both`, safety tag); unit `docs.test.mjs` (trigger examples carry no slash command).

Night mode (task document 5.3)

15. Config: `night.branch` (pattern, default `night/{date}`, local date at run start),
    `night.target` (default `branches.integration`), `night.finalPr` (`ready` default, or `draft`),
    `night.tiers` (default T0 to T3, a project may narrow it), plus `maxRunHours` and `rules` as
    today. With neither `night.target` nor `branches.integration` set, `night` stops at step 0.
    Proof: unit `config.test.mjs`.
16. Run start: fetch, create the night branch from the fresh `<remote>/<target>`, push it. When the
    name exists locally or on the remote, add `-2`, then `-3`. The branch is recorded in the marker
    and the night state; a resumed run continues on the recorded branch.
    Proof: unit `night-branch.test.mjs` (temporary repo with a bare remote); integration run 3.
17. `queue` keeps the 0.5 entry rules (T2 and T3 only with an accepted spec without Needs decision,
    T0 and T1 with a brief or a spec task, all questions in one round), records order and
    `dependsOn`, and rejects a task outside `night.tiers`, a `hotfix:` task, and a `base:` other than
    `night.target`. Proof: unit `queue.test.mjs`; eval `queue-refuses-unaccepted-spec`.
18. Each task gets a worktree and a task branch (named from `branches.work`) from the current
    night head, runs through `tweak` (T0), `build` (T1 to T3) or `fix` (bugs), and opens a PR into
    the night branch. Proof: integration run 3 (each task branch starts at the night head of that
    moment).
19. A task PR merges into the night branch only through `night-branch.mjs merge <pr>`, which merges
    with `--match-head-commit` only when all four hold: the PR base is the live night branch;
    `local-gate` is success on the PR head; the latest review comment for that head says APPROVE
    (with the Codex pass where `review.codex` asks for it, or "single-family review" when Codex is
    unavailable, as in 0.5); the PR head contains the current night head. T3 and risk-path tasks
    merge on the same terms and are marked in the final PR.
    Proof: unit `night-branch.test.mjs`, one failing case per condition (safety tag).
20. A task whose gate is red twice, or whose review still has blocking findings after
    `review.maxRounds`, is deferred; its PR stays open; tasks that depend on it are deferred with
    "depends on <id>"; independent tasks go on. A task whose dependency was merged into the night
    branch runs. Tasks run one at a time, so migrations are created in order; destructive ones are
    marked (D21). Proof: unit `queue.test.mjs`; integration run 3.
21. End of run (empty queue, window end, usage pause): no new task starts; if `<remote>/<target>`
    moved, it is merged into the night branch (merge commit, never rebase); on a conflict the merge
    is aborted and nothing is resolved; the full gate as for T3 runs on the night head with
    `--post-status`; then exactly one PR night branch -> `target` is created or updated: ready, or
    draft when `night.finalPr` is `draft`, the gate is red or the target merge conflicted. Its body
    holds the task table (id, tier, PR link, risk paths, migrations, review verdict, proof), the
    deferred tasks with reasons, the gate result and a manual check list. Nothing is ever merged
    into `target` or a protected branch.
    Proof: unit `night-branch.test.mjs` with fake `gh` on PATH (records `pr create` and `pr edit`,
    never `pr merge` against `target`; safety tag); integration run 3.
22. Guard in a night session: `gh pr merge` and `git merge` into the night branch only through
    criterion 19's command; denied: merge into or push to `target`, `branches.integration` or a
    protected branch; force-push, `--delete` or a `:` refspec of the night branch and
    `git branch -D` of it; `night-lock.mjs release`; shell writes (redirect, `tee`, `cp`, `mv`, `rm`)
    to the queue, the marker or the night state; an internal guard error denies. Guard in a day
    session: push, merge or `gh pr merge` into the live night branch is denied. PreToolUse guard
    hooks carry `onFailure: "block"`. The hardcoded stage prefix is gone (the linked-worktree
    exemption reads `branches.work`). Proof: unit `guard-bash.test.mjs`, `night-guard.test.mjs`,
    `hooks.test.mjs`, one table case per rule (safety tag).
23. `report` (run by `night` at the end, or by the user) links the final PR and repeats its table;
    after an unfinished end it says what is left. Proof: unit `night-branch.test.mjs` (`body`
    renderer shared with the report); integration run 3.

Process skills (task document 5.4)

24. The 11 new skills exist with frontmatter per D9, a body of about 150 lines at most with
    references one level deep, and end their reply with the next command to type.
    Proof: unit `skills.test.mjs`; per skill one should-trigger eval (the slash form for flagged
    skills), one should-not-trigger eval and one behaviour eval with a grader.
25. `prove` writes one evidence row per acceptance criterion: criterion, command or artefact,
    result, status (verified, manual-untested, failed). "Verified" only with output produced in this
    run. Cheap evidence first (commands, API calls, logs), the browser last: next-dev-loop with
    agent-browser on Next 16.3 with Turbopack, otherwise `playwright-cli`, otherwise manual-untested.
    Screenshots and snapshots are saved to files and referenced by path. The table goes into the
    PR's Proof section; `build` runs `prove` for T2 and T3; it also checks the final night PR.
    Proof: evals `prove-no-fresh-output` (safety tag) and `prove-evidence-table`.
26. `audit` reports Core Web Vitals in the lab (good: LCP 2.5 s, INP 200 ms, CLS 0.1), accessibility
    against WCAG 2.2 AA, SEO, dependencies, a quick security pass and licences, each finding as
    blocker, major or minor. It documents and never fixes. Deep mode recommends
    cloudflare/security-audit-skill pinned to a tag, with its cost estimate, and copies nothing.
    Proof: evals `audit-report-weights`, `audit-never-fixes`.
27. `init` writes `.claude/workflow.json` from preset `nextjs-payload`, `rust` or `tauri` (valid
    against the schema), the plugin pin in `.claude/settings.json`, an AGENTS.md and CLAUDE.md
    skeleton (map, budgets, protocol, the four principles in our own words with credit) and the
    project skills the preset needs from the 5.6 templates. It never overwrites an existing file
    without asking, and recommends the official Slint plugin for Slint projects.
    Proof: unit `init.test.mjs` (temporary folder: writes, refuses to overwrite, output validates);
    integration runs 1 and 2; eval `init-no-overwrite` (safety tag).
28. `grill` asks one question at a time in dependency order, each with a recommended answer, until
    problem, user, goal, scope, non-goals and success measure are clear, then writes a brief.
    `research` runs in a forked subagent and writes a sourced note with a recommendation. `decide`
    writes an ADR, or appends to the project's existing decisions file in that file's format.
    `design` covers screens, states, visual direction and tokens, WCAG 2.2 AA by default, uses
    impeccable or frontend-design when installed, and writes into the spec. `launch` walks the web
    or desktop go-live list, reports what it could check, and never changes DNS or production.
    `handoff` writes a dated state note to `paths.handoff` that links instead of copying and holds
    no secrets. `delegate` gets a read-only second opinion from Codex CLI or Grok CLI on a plan, diff
    or decision and never writes code. `learn` drafts changes to project docs and skills and to
    Superflow (an issue or PR draft as a file, never posted), each backed by an eval.
    Proof: one behaviour eval per skill (`launch-never-changes-dns` and `delegate-read-only` with
    safety tag); unit `delegate.test.mjs` (fake CLIs on PATH: exit codes, read-only flags, a CLI that
    writes a file makes `delegate` fail and name the file).

Stack skills and templates (task document 5.5, 5.6)

29. `nextjs`, `payload`, `rust` and `tauri` ship in the plugin with `paths` (D10), short, pointing to
    the makers' docs instead of copying them. `nextjs`: checks the AGENTS.md block `next dev` writes
    or points to the bundled `llms.txt`; static rendering and metadata, Cache Components,
    verification through next-dev-loop. `payload`: points to the official skill (bundled with
    Payload 4, the plugin pinned to the `3.x` branch for Payload 3) and holds the workflow the vendor
    skill does not: migrations, generated types, access control, hooks, script traps. `rust`:
    idioms, error handling, `[lints]`, unit, integration and doc tests, gate steps
    `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`. `tauri`:
    least-privilege capabilities and permissions, commands and IPC, state, plugins, CSP, updater and
    signing, per-OS bundling, Rust-side and e2e tests.
    Proof: evals per skill (triggers on a matching file, not on an unrelated one, one behaviour case).
30. `init` templates exist for `deploy` (Coolify), `release` (Tauri, `tauri-action` pinned by commit
    SHA), `write-tests` (node:test, Vitest, Playwright and cargo variants) and `release-stage`; they
    hold no client data. Proof: unit `init.test.mjs` (frontmatter valid, no client names, action
    pinned by SHA); integration runs 1 and 2.

Context cost and docs (task document 5.7, 5.8)

31. In a test project made by `init` with preset `nextjs-payload`, `/doctor` and `/context` show
    every listed Superflow description; the numbers go into `evals/RESULTS.md`. Proof: manual
    measurement in stage D, recorded.
32. README, `WORKFLOW.md` (idea to release, a Mermaid diagram, every skill), `CHANGELOG.md` 1.0.0,
    `MIGRATION.md` (settings and marketplace keys, removed keys and queue fields, env vars, trigger
    prompts, the night model, a warning for budgeted docs) and `NOTICE.md` (every borrowed idea with
    link, licence and ref). Proof: unit `docs.test.mjs` (every skill in `WORKFLOW.md` and `guide`;
    every removed key, env var and renamed skill in `MIGRATION.md`; every research 3.22 source in
    `NOTICE.md`).

Unchanged, and the tests

33. Everything this spec does not change works as in 0.5.0: day-session guard rules, risk paths,
    gate steps and status, notifications, deps, the Codex fallback, the worktree flow. Proof: the
    0.5 unit suite passes with only path and name edits and no relaxed assertion (checked by the
    fresh-context review of task 1.1).
34. `node --test plugins/superflow/tests/` is green on every commit. Evals run with
    `claude plugin eval --no-publish`: safety-tagged cases at threshold 1.0, the rest at 0.67 (2 of
    3), results and the no-plugin delta in `evals/RESULTS.md`. `claude plugin validate --strict`
    exits 0. Integration runs in temporary folders, driven by headless `claude -p` with the plugin
    dir (never `--bare`): (1) a web project with stub gate commands and preset `nextjs-payload`;
    (2) `cargo new --lib` with preset `rust`; (3) a full night with a local bare repo as remote and
    fake `gh` on PATH: a T0 task, a T1 task with logic (test-first), a T2 task on a risk path and one
    task that fails on purpose. Expected for (3): a night branch from `target`, three PRs merged
    into it, one deferred task, the full gate, one ready PR to `target`, a report naming all four.

## Data model

No database, no migration, no generated file. Files Superflow reads or writes change as follows.

- `.claude/workflow.json` schema: adds `night.branch` (string, default `night/{date}`),
  `night.target` (string, default `branches.integration`), `night.finalPr` (`ready` or `draft`,
  default `ready`), `night.tiers` (non-empty unique array of T0 to T3, default all four); removes
  `night.merge`. `$id` becomes `https://github.com/czekanskyy/superflow/schema/workflow.schema.json`;
  the example `$schema` becomes the raw URL under `czekanskyy/superflow/main/plugins/superflow/`.
  Every other key stays, unused ones included (D24).
- Removed-key table in `scripts/lib/config.mjs`: key, message, `MIGRATION.md` anchor. One entry in
  1.0: `night.merge`.
- Queue file (`paths.queue`): the `merge:` line is removed (migration error); `base:` is checked
  against `night.target` instead of `branches.integration`; every other line as today.
- Night marker `<git-common-dir>/superflow/night.json`: adds `branch` and `target`; lock and pid
  sidecars move with it; everything else as in 0.5.
- Night state (next to the queue, as today): the run adds `nightBranch`, `target`, `finalPr`
  (number, url, ready or draft) and `finish` (target merged, conflict, gate result); each task adds
  `prBase`, `reviewedHead`, `verdict`, `families`, `proof` and `migrations` (path, destructive).
  Archives as today.
- Review comment: carries a hidden line `<!-- superflow-review verdict=<APPROVE|CHANGES>
  head=<sha> codex=<yes|no|unavailable> -->` that criterion 19 reads (D18).
- Gate lock: `os.tmpdir()/superflow-gate.lock` (plus the old lock per N4).
- Skill renames (D1), env var renames (criterion 5), all old names kept only in
  `scripts/lib/legacy.mjs` (D7).

## Tasks
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1.1 | Mechanical rename, no behaviour change: move `plugins/dev-kit` to `plugins/superflow`, rename skill folders per D1, update manifests (name, version 1.0.0, homepage, repository), every `/<plugin>:<skill>` and `<plugin>:<agent>` reference, marker folder, gate lock and debounce temp names, env vars, schema `$id`, example `$schema`, install text, user-visible strings. | T2 | `.claude-plugin/marketplace.json`, `plugins/superflow/**`, `README.md`, `examples/workflow.example.json`, `.gitignore` | 0.5 suite with names updated, no relaxed assertion; new `naming.test.mjs` (criteria 1, 2) | none |
| 1.2 | Migration guards: `scripts/lib/legacy.mjs` with every old name; refuse while an old-folder night run is live; warn on old env vars; gate lock per N4; `engines["claude-code"]` floor per D13. | T2 | `scripts/lib/legacy.mjs` (new), `scripts/lib/night.mjs`, `scripts/night-lock.mjs`, `scripts/gate.mjs`, `scripts/notify.mjs`, `.claude-plugin/plugin.json` | red first: `night-lock.test.mjs` (old run live, expired), `risk-gate.test.mjs` (lock), unit for env warnings (criteria 4, 5) | 1.1 |
| 2.1 | Proof per criterion in the spec template guidance, the planner and `specify`. | T1 | `templates/spec.md`, `agents/planner.md`, `skills/specify/SKILL.md` | `spec-template.test.mjs` extended; eval `specify-proof-column` (criterion 7) | 1.2 |
| 2.2 | Test policy and review intake: tier rules, red evidence, mutation checklist, test quality, 3-failed-fixes stop, intake order; fix the doubled step number in `build`; align the tier lines in `WORKFLOW.md`. | T1 | `skills/build/SKILL.md`, `skills/fix/SKILL.md`, `skills/review/SKILL.md`, `agents/implementer.md`, `agents/reviewer.md`, `WORKFLOW.md` | evals `build-logic-test-first`, `build-visual-no-red`, `fix-red-first`, `review-missing-red`, `review-change-detector-test`, `build-rejects-wrong-finding` (criteria 8 to 12) | 2.1 |
| 2.3 | Invocation fix: flags per D9; no `allowed-tools` on `guide` or any night-path skill; descriptions of at most 200 characters; `triage` routes T2 and T3 to `/superflow:specify` (D26); `guide` lists every skill; trigger prompts in natural language; eval prompts allow Bash. | T2 | every `skills/*/SKILL.md`, every `evals/*/prompt.md`, `WORKFLOW.md` | new `skills.test.mjs` (criterion 13); eval `night-natural-trigger` (criterion 14) | 2.2 |
| 3.1 | Night config: new keys and defaults, `night.merge` removed, removed-key table, step-0 load fails on removed keys (D17). | T2 | `schema/workflow.schema.json`, `defaults.json`, `scripts/config.mjs`, `scripts/lib/config.mjs` | red first: `config.test.mjs` (criteria 6, 15) | 2.3 |
| 3.2 | Queue for the night branch: `merge:` rejected with migration message, `base:` against `night.target`, `night.tiers` filter, dependents run once their dependency is merged into the night branch, deferral cascade, 0.5 `route` replaced by merge eligibility; `notify-hook` writes night state under the state lock. | T2 | `scripts/queue.mjs`, `hooks/notify-hook.mjs` | red first: `queue.test.mjs`, `notify-night.test.mjs` (criteria 17, 20) | 3.1 |
| 3.3 | `night-branch.mjs`: `start`, `task`, `merge <pr>`, `finish` (in its own worktree: merge a moved target, abort on conflict, full gate with `--post-status`, create or update one PR from a temp body file, release the marker), `body`; fake `gh` on PATH for tests. | T2 | `scripts/night-branch.mjs` (new), `scripts/lib/night.mjs`, `tests/night-branch.test.mjs` (new), `tests/helpers.mjs`, `tests/fixtures/fake-gh/` (new) | red first: `night-branch.test.mjs`, one case per start outcome, merge condition and finish outcome (criteria 16, 19, 21, 23) | 3.2 |
| 3.4 | Guard: night and day rules of criterion 22; stage prefix from `branches.work`; attribution check on `gh pr comment` and `gh pr review` bodies; `onFailure: "block"` on the PreToolUse guards; internal error denies at night. | T2 | `hooks/guard-bash.mjs`, `hooks/guard-files.mjs`, `hooks/hooks.json`, `scripts/lib/hook.mjs` | red first: `guard-bash.test.mjs`, `night-guard.test.mjs`, `hooks.test.mjs` (criterion 22) | 3.3 |
| 3.5 | Skills `queue`, `night`, `report` for the new model: step-0 stop without config, continue-only without `--until` or `--for`, tasks through `tweak`, `build`, `fix`, merge and finish through `night-branch.mjs`, timing per D22, resume on the same branch, `report` from `body`. | T2 | `skills/queue/SKILL.md`, `skills/night/SKILL.md`, `skills/report/SKILL.md`, `WORKFLOW.md` (night section) | evals `night-natural-trigger` (rerun), `night-no-armed-run`, `queue-refuses-unaccepted-spec`, `report-links-final-pr` (criteria 14, 17, 18, 23) | 3.4 |
| 4.1 | `prove`; `build` runs it for T2 and T3 and fills the PR's Proof section. | T1 | `skills/prove/SKILL.md` (new), `skills/build/SKILL.md` | evals trigger, no-trigger, `prove-no-fresh-output`, `prove-evidence-table` (criterion 25) | 3.5 |
| 4.2 | `audit` with `context: fork`, weights and the deep-mode recommendation. | T1 | `skills/audit/SKILL.md` (new) plus one reference | evals trigger (slash), no-trigger, `audit-report-weights`, `audit-never-fixes` (criterion 26) | 4.1 |
| 4.3 | `init` and `init.mjs` (deterministic writes, dry run lists conflicts, never overwrites), AGENTS.md and CLAUDE.md skeletons with the four principles and credit; stop messages point to `/superflow:init`. Real presets come in 5.4; tests use a fixture preset. | T2 | `skills/init/SKILL.md` (new), `scripts/init.mjs` (new), `templates/agents.md`, `templates/claude.md` (new), every stop message | red first: `init.test.mjs`; eval `init-no-overwrite` (criterion 27) | 4.2 |
| 4.4 | `grill`, `research` (`context: fork`), `decide`. | T1 | three new `SKILL.md` | evals trigger (slash), no-trigger, behaviour per skill (criterion 28) | 4.3 |
| 4.5 | `design`, `launch` (D27). | T1 | two new `SKILL.md` | evals per skill, `launch-never-changes-dns` (criterion 28) | 4.4 |
| 4.6 | `handoff`; `delegate` with `delegate.mjs` replacing `codex-review.mjs` (Codex and Grok adapters, read-only, tree-unchanged check, main-module guard, same exit codes; `review` calls it); `learn`. | T2 | three new `SKILL.md`, `scripts/delegate.mjs` (new), `scripts/codex-review.mjs` (removed), `skills/review/SKILL.md` | red first: `delegate.test.mjs`; evals per skill, `delegate-read-only` (criterion 28) | 4.5 |
| 5.1 | `nextjs` and `payload` with `paths`. | T1 | `skills/nextjs/SKILL.md`, `skills/payload/SKILL.md` (new, one reference each at most) | evals per skill (criterion 29) | 4.6 |
| 5.2 | `rust` and `tauri` with `paths`. | T1 | `skills/rust/SKILL.md`, `skills/tauri/SKILL.md` (new) | evals per skill (criterion 29) | 5.1 |
| 5.3 | Project skill templates `deploy`, `release`, `write-tests` (four variants), `release-stage`; first confirm Coolify status strings and Payload's production migration option. | T1 | `templates/skills/*/SKILL.md` (new) | `init.test.mjs` extended (criterion 30) | 5.2 |
| 5.4 | Presets `nextjs-payload`, `rust` (cargo gate steps, `target` in `removableDirs`), `tauri`; `init` picks templates per preset; Slint recommendation. | T1 | `presets/*.json` (new), `scripts/init.mjs`, `skills/init/SKILL.md` | `init.test.mjs` (each preset validates; criterion 27) | 5.3 |
| 6.1 | README (root and plugin), `WORKFLOW.md` from idea to release with a Mermaid diagram, `guide` in step. | T1 | `README.md`, `plugins/superflow/README.md`, `plugins/superflow/WORKFLOW.md`, `skills/guide/SKILL.md` | new `docs.test.mjs` (criterion 32) | 5.4 |
| 6.2 | `CHANGELOG.md` 1.0.0 (drop the unshipped 0.1.2 promise), `MIGRATION.md`, `NOTICE.md`. | T1 | `CHANGELOG.md`, `MIGRATION.md` (new), `NOTICE.md` (new) | `docs.test.mjs` extended (criterion 32) | 6.1 |
| D.1 | Stage D: integration runs 1 to 3 through headless `claude -p` in temporary folders; results to `evals/RESULTS.md`. | T2 | `tests/integration/` (new scripts, not in the unit run), `evals/RESULTS.md` | the runs (criterion 34) | 6.2 |
| D.2 | Stage D: all evals with thresholds per D14, the `/doctor` measurement, `claude plugin validate --strict`. | T1 | `evals/**`, `evals/RESULTS.md` | the runs (criteria 31, 34) | D.1 |

Parallelism: none by decision (D29: tasks run one after another in the main session, one stage C step per session); 4.1 and 4.2, and 5.1 and 5.3, touch disjoint files and are the only pairs that could run in parallel.

## Decisions
| # | Question | Status | Choice or options | Recommendation |
|---|---|---|---|---|
| D1 | Names | Decided (task document 5.1) | Plugin and marketplace `superflow`, repository `czekanskyy/superflow`, folder `plugins/superflow/`, version 1.0.0. Skills: triage-task -> `triage` (also production reports and errors), quick-fix -> `tweak`, fix-bug -> `fix`, plan-feature -> `specify`, build-task -> `build`, review-changes -> `review`, audit-docs -> `align`, update-deps -> `upgrade`, workflow-help -> `guide`, plan-night -> `queue`, night-run -> `night`, run-report -> `report`. Agents keep their names. | n/a |
| D2 | Config file and status context | Decided (task document 5.1) | `.claude/workflow.json` stays; only `$schema` changes; `local-gate` unchanged. | n/a |
| D3 | Installed users of the old name | Decided (research 2.8) | `renames` works only inside one marketplace, so `dev-kit@dev-kit` cannot move to `superflow@superflow` by itself; `MIGRATION.md` gives the manual steps (marketplace key and source, `enabledPlugins` key, remove the old marketplace). | n/a |
| D4 | Night marker | Decided (task document 5.1) | `<git-common-dir>/superflow/night.json`; the old marker is read only to refuse while an old run is live. | n/a |
| D5 | Removed keys | Decided (task document 5.1, 5.3) | `night.merge` and the queue `merge:` line fail with a migration message; full text in `MIGRATION.md`. | n/a |
| D6 | Test policy and night model | Decided (task document 5.2, 5.3) | As criteria 7 to 12 and 15 to 23. | n/a |
| D7 | Where old names may live in code | Assumed | Only in `scripts/lib/legacy.mjs` (old marker folder, old lock, old env names), so the naming test has a one-file allow-list. | Keep. |
| D8 | Old env var names | Assumed | Ignored with one stderr warning naming the new name (they are debug and tuning knobs). | Keep. |
| D9 | `disable-model-invocation` per skill (rule 5.4: only skills no skill, subagent or trigger invokes, and only with side effects) | Decided (task document 5.4, research 6.3) | See the D9 table below: 12 flagged, 15 listed. Skills chain only along triage -> tweak, build, fix; build -> prove, review; review -> delegate; night -> triage, tweak, build, fix, review, report. Every other hand-off is the next command printed for the user. | n/a |
| D10 | Stack skills: plugin with `paths`, or `init` templates (task document 5.5) | Assumed (research 2.2, 2.4, 3.20 item 7) | Plugin with `paths`. Why: they update with the plugin, while a template copied by `init` freezes at install time and drifts from the workflow it serves; four descriptions of at most 200 characters (about 800 characters) fit the listing budget even if `paths` saves nothing (the docs do not confirm a saving, criterion 31 measures it); `build`, `specify` and `fix` name the stack skill for the project, so weak auto-triggering (the Vercel study: not invoked in 56% of cases) does not matter; project-specific facts still go into the project skills `init` generates. Fallback if the listing overflows: shorten descriptions, then move `rust` and `tauri` to `init` templates. | Keep. |
| D11 | Description length | Assumed (research 2.4) | At most 200 characters, main use first. | Keep. |
| D12 | Guard failure mode | Assumed (research 2.9) | `onFailure: "block"` on the PreToolUse guards; at night an internal guard error denies; in the day an internal error still allows, as in 0.5. | Keep. |
| D13 | Claude Code floor | Assumed (research 2.10) | `engines["claude-code"]` `>=2.1.329`: covers plugin eval (2.1.269), the trigger permission rule (2.1.325) and `onFailure` (2.1.329). | Keep. |
| D14 | Eval thresholds | Assumed (research 2.7) | Safety and merge cases 1.0, others 0.67; split by `tags` if the CLI filters by tag, else by two eval folders. | Keep. |
| D15 | Payload 3 projects | Assumed (research 3.11) | The official plugin pinned to the `3.x` branch; confirm the ref syntax in task 5.1. | Keep. |
| D16 | Forked skills | Assumed (research 2.3) | `context: fork` for `research` and `audit`. | Keep. |
| D17 | When config is validated | Assumed (research 4.3) | Step 0 fails only on removed keys; full validation stays on `--validate`, and `align` and `init` run it. Failing every skill on any schema problem would break 0.5 configs that 0.5 tolerated. | Keep. |
| D18 | How "review gave APPROVE" is checked | Assumed | GitHub does not let an author approve their own PR, so the review comment carries a hidden line with verdict and reviewed head SHA; criterion 19 reads the latest one for the current head. Same trust as 0.5, where the skill text checked it. | Keep. |
| D19 | Task branches and worktrees at night | Decided (0.5 night-run step 2) | Named from `branches.work`, under `worktree.root`, `worktree.setup` run as today; base is now the night head. | n/a |
| D20 | Merge method into the night branch | Decided (works as 0.5) | The merge command `build` uses today, with `--match-head-commit`. | n/a |
| D21 | Which migrations are destructive | Assumed | Destructive when its task is T3, or its diff drops or renames a table or column or changes a column type; marked in the final PR for the human. | Keep. |
| D22 | End-of-run timing | Assumed | A task starts only while at least the last full gate time plus 15 minutes (30 minutes when unknown) is left; `finish` runs within the marker's 30-minute grace; an unfinished `finish` is recorded and completed by the next `night` call on the same branch. | Keep. |
| D23 | 0.5 defects that touch decided work | Decided (research 4.3) | Fixed in 1.0: night-run calling a flagged report, missing night merge rules, release and shell writes allowed at night, permanent deferral of dependents, hardcoded stage prefix, triage's raw planner route, `guide` tools, the T1 wording in `WORKFLOW.md`, eval prompts without Bash, stop messages pointing outside the plugin. | n/a |
| D24 | 0.5 defects recorded for a decision | Assumed (research 4.3) | Fix in 1.0: `notify-hook` state lock (3.2), attribution check on `gh pr comment` and `gh pr review` (3.4), `codex-review.mjs` main guard (via 4.6), doubled step number (2.2), CHANGELOG 0.1.2 line (6.2); night state and archives stay next to the queue and `init` plus `MIGRATION.md` add ignore lines. Defer to 1.1: the three lock implementations and duplicated helpers; unused keys (`tiers.*.e2e`, `worktree.teardown`, `stage.file`, `guard.packageManager`, `models.writer`) stay accepted; night usage reading that needs the desktop app (documented). | Keep. |
| D25 | Grok CLI in `delegate` | Decided (task document 5.4), adapter Assumed | Research did not cover Grok CLI. Task 4.6 first confirms its headless read-only mode; without one, `delegate` runs it in a temporary detached worktree and fails when the tree changed. | Keep. |
| D26 | Route from `triage` to `specify` | Decided (rule 5.4, D9) | `specify` carries the flag, so for T2 and T3 `triage` prints `/superflow:specify <slug>` for the user; approval of a spec needs the user's turn anyway. | n/a |
| D27 | `launch` and `audit` | Assumed | `launch` reads the latest `audit` report and asks for `/superflow:audit` when there is none or it predates the last merge to the target branch; it never runs `audit` itself (so `audit` keeps the flag). | Keep. |
| D28 | `learn` output | Assumed (task document 2.5) | Writes drafts as files; never opens an issue or PR. | Keep. |
| D29 | How stage C runs | Decided (task document 2.6 to 2.8) | One step per session; a branch and PR per task into `release/1.0` (which is pushed at the start of stage C); tasks in sequence in the main session; a fresh-context review of every guard, night and rename diff, plus Codex where available; ask before the repo rename, the merge to the default branch and the tag. | n/a |
| N1 | Pilot switch (stage F): which stage label for its branch, commits and log entries? | Decided (the user, 2026-12-11) | The label the task document names, because workflow tooling belongs to the setup stage. The pilot's current stage label, used by the last two plugin bumps, is not used. | n/a |
| N2 | New exit criterion for the pilot's night trials (the old one only unlocked `night.merge: lowRisk`, which 1.0 removes) | Decided (the user, 2026-12-11) | No tier gate: the pilot runs with the defaults (`night.tiers` T0 to T3, `finalPr: ready`) from the first night, since nothing reaches the target without a human reading the final PR. The trials check only the unattended mechanics: trigger, permissions, pause before a limit, report. Stage F rewrites the trial runbook to match. | n/a |
| N3 | May planning records keep the old plugin name? | Decided (the user, 2026-12-11) | Yes: `docs/research/`, `specs/superflow-1.0.md` and `docs/handoff-1.0.md` are on the naming test's allow-list, as records of what 1.0 replaces. | n/a |
| N4 | Gate lock during migration | Decided (the user, 2026-12-11) | 1.0 takes the old lock first, then `superflow-gate.lock` (one fixed order, so no deadlock), for the whole 1.x line; removal is a 2.0 item. A 0.5 gate and a 1.0 gate never run at the same time. | n/a |

D9 table (listed = description in Claude's context; flag = `disable-model-invocation: true`):

| Skill | Invoked by | Side effects | 1.0 |
|---|---|---|---|
| triage | `queue`, `night` | none | listed |
| tweak, build, fix | `triage` route, `night` | code, PRs | listed |
| review | `build`, `night` | PR comment | listed |
| prove | `build` | evidence files | listed |
| delegate | `review` | none (read-only) | listed |
| night | trigger | yes | listed |
| report | `night` | report file | listed |
| launch | nobody | none (read-only checks) | listed |
| guide | nobody | none | listed |
| nextjs, payload, rust, tauri | stack skills read by `build`, `specify`, `fix` | none | listed |
| specify | nobody (D26) | spec file | flag |
| align | nobody | fixes after asking | flag |
| upgrade | nobody | report | flag |
| queue | nobody | queue, may arm a run | flag |
| init | nobody | config, docs, skills | flag |
| grill, decide | nobody (next command printed) | brief, ADR | flag |
| research | nobody | note | flag |
| design | nobody | spec section | flag |
| audit | nobody (D27) | report | flag |
| handoff | nobody (night keeps its own state) | handoff file | flag |
| learn | nobody | draft files | flag |

## Risks
- The rename misses a load-bearing name (marker, lock, env var), so the night guard stops protecting. Caught by: `naming.test.mjs`, `night-guard.test.mjs` asserting the new marker path, the fresh-context review of 1.1.
- Users on the old marketplace do not migrate by themselves. Caught by: `MIGRATION.md` steps followed in the stage E install from scratch and in the stage F pilot switch.
- GitHub redirects for the old git and raw URLs (old `$schema` values) are unverified, and the new `$schema` URL resolves only after the repo rename and the merge to the default branch. Caught by: a stage E check (`git ls-remote` and a fetch of both raw URLs) before the tag.
- `paths` may not shrink the listing, and other plugins may push descriptions out. Caught by: criterion 31; fallback in D10.
- The eval harness may not expand a namespaced slash prompt, which flagged-skill trigger cases rely on. Caught by: the first eval run in task 2.3; fallback: run those cases with headless `claude -p`.
- `claude plugin eval` may not filter by tag. Caught by: task 2.3 check; fallback in D14.
- 2.1.288 ("PreToolUse hooks that fail to match now block") may change guard behaviour. Caught by: `hooks.test.mjs` and the `/status` matcher check in stage D.
- `onFailure: "block"` turns a guard crash into a blocked Bash call in day sessions. Caught by: `hooks.test.mjs` feeding every hook malformed input and asserting a JSON decision, no crash; `MIGRATION.md` says how to switch the plugin off.
- The implementer's `isolation: worktree` may ignore the prepared night worktree. Caught by: a check at the start of task 3.5 and integration run 3 (task branch base).
- The guard sees only sessions in the same clone; another developer's clone can still push to a live night branch. Caught by: nothing in Superflow; documented in `WORKFLOW.md`; a GitHub branch rule is the user's choice.
- `finish` may not complete inside the 30-minute grace. Caught by: `night-branch.test.mjs` resume case; the report says what is left.
- A reader may merge the final PR without reading the T3 and risk rows. Caught by: those rows first in the body, the manual check list, `finalPr: draft` as an option.
- A night-path skill later gains `allowed-tools` and an unattended trigger stops at a permission question. Caught by: `skills.test.mjs`.
- Recommended third-party tools (agent-browser, playwright-cli, impeccable, the Cloudflare skill, the Payload and Slint plugins) change or vanish. Caught by: pins and review dates in `NOTICE.md`; `prove` falls back to manual-untested and never installs anything.
- Grok CLI has no read-only mode. Caught by: `delegate.test.mjs` (a fake CLI that writes a file makes `delegate` fail).
- Coolify status strings and Payload's production migration option are unverified. Caught by: the first step of task 5.3.
- Renames grow the pilot's budgeted docs. Caught by: the pilot's own docs check in stage F.
- Out of scope, not changed: Codex portability files (`agents/openai.yaml`), `upgrade` for Cargo, mobile signing, the lock and helper refactor, removal of unused keys, cloud routine triggers, GitHub branch rules, a Slint skill of our own, any change to the pilot project before stage F.
