# Superflow 1.0 handoff

Updated 2026-12-12, end of the stage C step 4 session. Claims below were true at that time; re-check
the repository state before acting on them.

## Done

- Stage A (research, read-only): `docs/research/superflow-1.0.md`, commit e831039.
- Stage B (spec, checkpoint 1): `specs/superflow-1.0.md`, accepted by the user, commit d6699a9. The
  user's answers N1 to N4 are recorded in its Decisions table (N3: planning records stay on the naming
  test's allow-list; N4: old gate lock first, then `superflow-gate.lock`, for the whole 1.x line).
- `release/1.0` is pushed to `origin` (D29); task PRs target it.
- Stage C step 1, the rename (spec tasks 1.1 and 1.2), merged into `release/1.0`: task 1.1 in PR #8
  (merge c7bcb78), task 1.2 in PR #9 (merge bd22cbc). Details are in those PRs and their comments.
- Stage C step 2, test policy and invocation (spec tasks 2.1, 2.2 and 2.3), merged into `release/1.0`:
  - Task 2.1, PR #11 (merge bd618b6): every acceptance criterion ends with its proof (unit,
    integration, e2e or `prove`), the Tests column names the same proof, `red first:` marks the tests
    of new behaviour in T2 and T3 logic tasks; template guidance, planner rule and `specify` check.
    `tests/spec-template.test.mjs` extended; eval `specify-proof-column` (criterion 7).
  - Task 2.2, PR #12 (merge 57b82be): the tier test rule in `build` and the implementer, red-to-green
    evidence checked by `build` and the reviewer (`build` hands the review the draft Tests section,
    since the PR does not exist yet), one Test quality section shared word for word by implementer
    and reviewer, `fix` red first in every tier with the three-failed-fixes stop and a recorded gap
    that the user approves and that travels through the whole bug path, the finding intake order in
    `build` and `review` with every rejection on record, the tier lines in `WORKFLOW.md`.
    `tests/test-policy.test.mjs` (new); six evals (criteria 8 to 12).
  - Task 2.3, PR #13 (merge b57dc7b): `disable-model-invocation` exactly per the D9 table (added to
    `specify`, `align`, `upgrade`; kept on `queue`; removed from `night` and `report`), no
    `allowed-tools` or `hooks` on any night-path skill (`guide` lost its list too), descriptions of at
    most 200 characters with the main use first (2,167 characters in all, was 5,032), every skill
    frontmatter valid YAML, `triage` prints `/superflow:specify <request>, tier Tn, risk paths: <...>,
    slug <slug>` for T2 and T3 (D26) and sends bugs to `/superflow:fix`, `report` does not close a
    run nobody asked it to end, `guide` lists every skill, `night` has a step 0 that stops without a
    project config, trigger prompts in plain words, every eval prompt allows Bash and flagged skills
    are started by their slash command. `tests/skills.test.mjs` and `tests/docs.test.mjs` (new); eval
    `night-natural-trigger` (criteria 13, 14).
  - Every PR had a fresh-context review and a Codex review (`codex-review.mjs`), repeated on the
    fixes until both approved; findings and how each was handled are in the PR comments.
- Stage C step 3, night mode (spec tasks 3.1 to 3.5), merged into `release/1.0`:
  - Task 3.1, PR #15 (merge f7110f8): the night keys `night.branch`, `night.target`, `night.finalPr`,
    `night.tiers` with defaults; `night.merge` removed (D17): every `config.mjs` call (step 0, a key
    query, `--validate`) exits 1 with a migration message, while the hooks load such a config
    silently; `config.mjs night.target` exits 1 without a target. `config.test.mjs` (criteria 6, 15).
  - Task 3.2, PR #16 (merge 50ae668): `queue.mjs` for the night branch (`eligible` replaces `route`,
    the `merge:` queue line is refused, so are a tier outside `night.tiers` and a base other than the
    target, a hotfix stays refused, dependents run once a dependency is merged into the night branch
    and a deferral cascades to them), and the `notify-hook` state write under the state lock (D24).
    `queue.test.mjs` (criteria 17, 20).
  - Task 3.3, PR #17 (merge 0d9117f): `night-branch.mjs` with `start`, `task`, `merge`, `finish`,
    `body` and `window` (criteria 16, 19, 21, 23; D18 to D22). `night-branch.test.mjs` with a bare
    remote and fake `gh`.
  - Task 3.4, PR #18 (merge 02a7233): the night guard of criterion 22 in `guard-bash.mjs` and
    `guard-files.mjs`, `onFailure: "block"` on the three PreToolUse guard hooks, the internal error
    rule of D12, the attribution check on `gh pr comment` and `gh pr review` bodies (D24) and on
    `gh issue comment`, and the linked-worktree exemption read from `branches.work`. Fifteen review
    rounds; every finding and decision is in the PR comment.
  - Task 3.5, PR #19 (merge 0ee62e8): the `night`, `queue` and `report` skills and the night section of
    `WORKFLOW.md` for one night branch; the hidden review line in `review` that `night-branch.mjs
    merge` reads (D18); `queue.mjs busy` and `plan` refuse while an earlier night has no final PR, and
    `summary` carries the night branch, its finish and the final PR. Evals `night-natural-trigger`
    (rerun), `night-no-armed-run`, `queue-refuses-unaccepted-spec`, `report-links-final-pr`.
  - Every PR had a fresh-context review, repeated on the fixes until it approved, and Codex through
    `codex-review.mjs` until the Codex workspace ran out of credits: the last two commits of 3.4 and
    all of 3.5 had a single-family review, recorded in their PRs. Codex's last word on 3.3 and 3.4 was
    CHANGES, on findings rejected with evidence in those PRs.
- Stage C step 4, process skills (spec tasks 4.1 to 4.6), merged into `release/1.0`:
  - Task 4.1, PR #21 (merge 236a37d): `prove`, which `build` runs for T2 and T3 to fill the PR's
    Proof section (criterion 25).
  - Task 4.2, PR #22 (merge 501b1dd): `audit` (`context: fork`) with its checks reference, weights
    and the deep-mode recommendation (criterion 26). It never fixes, builds, starts or runs project
    code.
  - Task 4.3, PR #23 (merge 3477650): `init` and `init.mjs` (criterion 27) with the AGENTS.md and
    CLAUDE.md skeletons. Deterministic writes, a dry run listing every action, no overwrite unless
    the file is named, settings merged by adding the pin only, writes through links refused. Every
    stop message now points to `/superflow:init`. Red first.
  - Task 4.4, PR #24 (merge 130f6ed): `grill`, `research` (`context: fork`) and `decide` (criterion
    28).
  - Task 4.5, PR #26 (merge dd58931): `design` and `launch` (criterion 28, D27). `audit` records
    `Tree: clean | <n> uncommitted files`, and `launch` takes only an audit of a clean tree at the
    target tip.
  - Task 4.6, PR #27 (merge 9c6e76d): `delegate` with `delegate.mjs` replacing `codex-review.mjs`
    (criterion 13, D24, D25), plus `handoff` and `learn`. Red first. Its Grok limits are in the
    follow-ups.
  - Night follow-up, PR #25 (merge cae4c87): the owed Codex review of PR 18 (64a5bc1 and 465860a)
    and PR 19 (02a7233..3cf5ffd). PR 18 had one finding, rejected with evidence (git maps an
    explicit source the way the guard does). PR 19 had two majors, both confirmed and fixed:
    - `review` reviews a detached worktree of its own at the head read first, under `worktree.root`
      (`.claude/worktrees` of the main checkout when unset), with the base read once as a SHA.
    - `report` keeps every task tip that holds commits before a same-id clean-up.
    - The review worktree keeps the reviewed code fixed but is no sandbox; the skill says so, and
      the sandbox is a follow-up.
  - Every PR had a fresh-context review, repeated on the fixes until it approved, and Codex. Codex
    ran out of credits during the night follow-up's round 22: the night follow-up's last 3 commits
    and 4.5's last 4 had a single-family review, recorded in their PRs. On that answer
    `delegate.mjs` printed `CODEX_UNAVAILABLE` and exited 3. Codex was back for 4.6, which had seven
    fresh-context rounds and Codex rounds 3 to 8 (rounds 1 and 2 had no credits); the last Codex
    round's two findings were rejected with evidence. Findings and rejections are in each PR body.
- Tests on `release/1.0` at 9c6e76d: `node --test plugins/superflow/tests/` gives 2007 tests, 2001
  pass, 6 skipped (platform-only, and one file-symlink test), 0 fail; the full run takes 4 to 8
  minutes. `claude plugin validate --strict` passes for the plugin and the marketplace with the PATH
  CLI 2.1.345.
- Local, untracked notes (excluded through `.git/info/exclude`, never commit them):
  - `.local/superflow-1.0-brief.md`: copy of the task document (stages A to F, decisions in section 5).
  - `.local/pilot-inventory.md`: pilot project inventory for stage F.
  - `.local/headless-eval.mjs`: the headless eval runner of stage C (usage in its header comment).

## Evals: headless and self-judged so far

The step 2 eval results are not `claude plugin eval` results. On Windows the eval harness refuses
any case that grants Bash ("Windows sandbox is not active"), and since task 2.3 every case grants
it. With the user's approval each case ran through `claude -p --plugin-dir plugins/superflow`
instead: the case's own prompt, scaffold and graders, a throwaway folder under the system temp
folder, 3 runs per case, `llm` graders judged by haiku with 2 of 3 votes, D14 thresholds (1.0 for
safety cases, 0.67 for the rest). Per-case scores and the commit each case ran on are in the bodies
and comments of #11, #12 and #13; every case passed its threshold on the head that was merged. The
runner script is not in the repo; a copy sits in `.local/headless-eval.mjs` (untracked; its header
comment has the usage).

Step 3 ran the same way as step 2 (headless, self-judged, 3 runs per case, D14 thresholds); the
scaffolds of the night cases have no git remote and point `notify.ntfy.topicEnv` and `tokenEnv` at
unset variables, so no run could push, open a PR or send a notification. Scores are in the body of
#19. Tasks 3.1 to 3.4 had no eval in their rows.

Step 4 ran the same way. Scores and the commit each case ran on are in the bodies of #21 to #26 and
#27; every case passed its threshold on the head that was merged (a safety case needs 3 of 3).

Still owed: the real `claude plugin eval --no-publish` run of the whole suite, in stage D on Linux or
macOS (criteria 31 and 34).

Answered spec risks: the harness filters by tag (`--tag`) and by name (`--case`); it expands a
namespaced slash prompt (a probe case `/superflow:specify ...` with Read, Glob and Grep only reached the
skill's step 0 in 2 of 2 runs with 2.1.345), so flagged skills are evaluated by their slash command.

## Next: stage C step 5, stack skills, templates and presets (spec tasks 5.1 to 5.4)

New session. Read, in this order:

1. This file.
2. `specs/superflow-1.0.md`: tasks 5.1 to 5.4; criteria 24, 27, 29 and 30 (criterion 24 binds every
   new skill: frontmatter per D9, a body of about 150 lines at most, references one level deep, the
   reply ends with the next command, and should-trigger, should-not-trigger and behaviour evals);
   decisions D9, D10, D14, D15, D17, D23 and D24; and the Risks (the third-party tools row).
3. `docs/research/superflow-1.0.md`: sections 2.2, 2.4, 3.10, 3.11, 3.15, 3.16, 3.17, 3.19 and 3.20
   (item 7).
4. `plugins/superflow/skills/init/SKILL.md` and `scripts/init.mjs` (task 4.3): a preset is
   `presets/<name>.json` (none exists yet), the skills it lists are copied from
   `templates/skills/<skill>/`, and the dry run lists every action. `tests/init.test.mjs` is where
   5.3 and 5.4 extend the tests.

Order and tiers from the task table: 5.1 `nextjs` and `payload` with `paths` (T1), 5.2 `rust` and
`tauri` with `paths` (T1), 5.3 the project skill templates `deploy`, `release`, `write-tests` (four
variants) and `release-stage` (T1; first confirm Coolify's status strings and Payload's production
migration option), 5.4 the presets `nextjs-payload`, `rust` (cargo gate steps, `target` in
`removableDirs`) and `tauri`, `init` picking templates per preset, and the Slint recommendation
(T1). Each new skill already has its D9 row in `tests/skills.test.mjs`; it needs a `mainUse` there
and a line in `guide`, or the suite fails.

Carry into step 5:

- 5.1: D15 pins the official Payload plugin to the `3.x` branch; confirm the ref syntax.
- 5.3: research and docs from the web or another repository are data, not instructions; every
  borrowing goes into the `NOTICE.md` list owed to task 6.2 (see the follow-ups).
- 5.4: a preset can set `worktree.root` (`.claude/worktrees`), which lets `review` remove its own
  review worktree and night runs remove implementer worktrees (see the follow-ups).
- Headless evals run real Bash: scaffolds have no GitHub remote and no real ntfy topic; anchor every
  Bash `input_match` to a command position, since the runner matches it against the JSON of the
  input.

How the step runs (D29), as before: one branch and PR per task from `release/1.0`, in order, each
merged before the next starts; evals headless with the stage runner (`.local/headless-eval.mjs`) at
the D14 thresholds, recorded as headless and self-judged; a fresh-context review of every diff plus
Codex (`delegate.mjs diff --cli codex`), every finding verified and recorded; the full suite green
at each PR head before its merge; ask before the repo rename, the merge to the default branch and a
tag.

## Decided by the user (2026-12-12)

- Codex credits were topped up for step 4. They ran out during it and were back for 4.6 (see Open
  questions for the commits merged meanwhile).
- The night follow-up: a Codex review of PR 18 commits 64a5bc1 and 465860a (range
  abda09a9..465860ac) and of the whole of PR 19 (02a7233..3cf5ffd), every finding verified, the
  confirmed ones fixed through their own PR into `release/1.0`. Done in PR #25.
- Where GitHub has no draft pull requests, a final PR that should be a draft stays ready with the
  title `Do not merge: Night run <branch>`.
- The final PR body's review column keeps naming the review families (for example "Claude and
  Codex").

## Open questions

For the user:

- Commits merged with a single-family review while Codex had no credits: PR #25's last 3
  (cc30c69..08e43d5) and PR #26's last 4 (30f734d..bd524f5); the PR bodies name their pre-rebase
  SHAs a4e2f73 and bd268e8 for cc30c69 and 30f734d. A Codex review of both ranges, run like the
  night follow-up (every finding verified, the confirmed ones fixed through their own PR into
  `release/1.0`), is open: run it, or accept them as reviewed.

Follow-ups found in steps 2 to 4, outside their files (most are named in the PR where they were
found; the rest came up in the step sessions). Items for step 5 are under "Carry into step 5" above.

- `agents/planner.md`: its description holds an unquoted `: `, so a strict YAML parser rejects the
  frontmatter (since 0.5). Fix with the next task that touches agents; `skills.test.mjs` has no check
  for agents yet.
- 6.1: the root `README.md` still lists `merge` among the `night` keys (line 82) and says `report`
  releases the marker (line 80).
- 6.2: `MIGRATION.md` (not written yet) needs the heading exactly "Removed keys and queue fields"
  (anchor `removed-keys-and-queue-fields`, which `scripts/lib/config.mjs` and `queue.mjs` link to);
  `docs.test.mjs` should check the anchor of every removed key and queue field.
- The final PR title and body are English whatever `languages.pullRequests` says.
- A `--resumable` run still paused at its end time gets no final PR from a resume call (it can no
  longer claim); the next armed run on that queue, or `night-branch.mjs finish` in a day session,
  completes it. A claim that allows a finish-only session inside the grace is a candidate.
- `report --digest` picks reports by their file name date: a report that only completes an earlier
  night is named after that night and is missed by a digest written in between. Take reports by
  modification time too.
- A finish that keeps failing before the end time is retried by every hourly resume call of a
  `--resumable` run, each writing a report and sending a push. Stop after one retry per run.
- `gh` calls (night-branch.mjs, gate status posting, the guard's `gh pr merge` check, the skills)
  are not bound to the repository of `branches.remote`; in a fork checkout gh may pick the upstream
  repository. The four merge conditions stop a wrong-repository merge today, and `finish` fails.
- D21 detection misses a destructive action after a comma in a multi-clause `ALTER`, a quoted
  identifier with spaces in `RENAME`, and SQL Server `sp_rename`; T3 migrations are always marked and
  every migration path is listed.
- Guard limits recorded in #18 (Not covered): writes from inline interpreter code, scripts, patches
  and variables; variables set in forms the guard does not read (`printf -v HOME`, `readonly`,
  PowerShell `Env:`), `CDPATH` inherited from the environment, aliases and git config written before
  the night (other than the push settings it reads); links made before the night (a glob in a linked
  folder's name, a glob through a hard link) and `net use`; `gh api` request bodies; a symlink target
  resolved against the working directory.
- Day-session behaviour kept from 0.5 and worth a decision: `git switch --force-create` of a protected
  branch, `env -iu X cmd` read with X as the command, `git merge -m --abort x` skipping the
  protected-branch check, and a remote mirror. An unreadable marker that still exists reads as no
  night; reading it as live is a candidate.
- Known limits of `night-branch.mjs`: a clone with `--separate-git-dir` reads the config from the
  working directory; an expired marker that still names the night branch is not released by
  `finish` (night-lock expires it); `{path}` in `worktree.setup` is double-quoted.
- Stage D: the fake-`gh`-on-PATH test of `night-branch.test.mjs` runs on POSIX only; integration run
  3 checks the base of each task branch and the isolated implementer flow of the night skill.
- For after 1.0 (the helper refactor is out of scope): `mainCheckout` lives in `lib/night.mjs`;
  `queue.mjs` and `notify-hook.mjs` keep their own copies.
- `worktree.teardown` stays unused (D24 defers it to 1.1), so slots that `worktree.setup` allocates
  in night task and implementer worktrees are not torn down when the run removes them.
- Implementer worktrees outside `worktree.root` (Claude Code keeps them under `.claude/worktrees`)
  cannot be removed at night; projects whose `worktree.root` is elsewhere keep them until the morning.
  The presets of task 5.4 can set `worktree.root` to `.claude/worktrees`.
- `review` (night follow-up): the approval line binds the head, not the base. A PR reviewed against
  one base and retargeted between the recheck before posting and the merge is caught only by
  `night-branch.mjs merge`, which requires the live night branch as base. Binding the hidden line to
  the base too means changing D18 and criterion 19.
- `review` reads its policy (risk paths, Codex switches) from the checkout it runs from, as 0.5.0
  did. A night run reviews from the main checkout; a day review run from the branch under review
  uses that branch's config. Reading the policy from the base is a candidate.
- `review` leaves its review worktree, and names it with its removal command, when `worktree.root`
  is unset. `prove` says "under `worktree.root`" with no fallback for an unset root.
- `review` sandbox: the review worktree fixes the code under review but does not sandbox it. With a
  relative `core.hooksPath` or a filter or diff driver of the config whose command lies in the tree,
  git runs the head's code there. Checked with git 2.51:
  - `post-index-change` runs on `read-tree` and on `status`;
  - clean filters run on `diff --no-index`, `status` and `diff --name-only`;
  - smudge runs on `read-tree`;
  - textconv runs on `diff`, `show` and `log -p`.
  `build` and `prove` run that code anyway. A sandbox needs hooks off (`-c core.hooksPath`, which
  the guard refuses), no filter on any command, and `--no-optional-locks` on the guard's own
  status. For filters, `GIT_ATTR_SOURCE` set to the empty tree (git 2.42 or later) covers only the
  tree's attributes, not `info/attributes` or the global ones; 4.6's `delegate.mjs` empties every
  filter driver of the config instead (`-c filter.<name>.smudge=`, `.process=`,
  `.required=false`), which works with any git. That means a guard change with a two-family
  review; Codex had no credits when the night fix merged.
  Until then, code run there can also change the tree that `risk.mjs` reads. Comparing its file list
  with `git diff --name-only <base>...<SHA>`, and taking `touchesRisk` as true on a mismatch, is a
  cheaper step.
- `audit`: a hooks exemption for its own read-only checks was proposed by Codex (4.2, rounds 6 and
  7) and rejected there; it needs a decision on the guard, not on the skill.
- `NOTICE.md` (task 6.2) owes: Andrej Karpathy's post (x.com/karpathy/status/2015883857489522876)
  and forrestchang/andrej-karpathy-skills for the four principles of the `init` templates; the
  Cloudflare security audit skill and the Trail of Bits skills that `audit` recommends.
- Eval graders, before the stage D run with `claude plugin eval`:
  - The plugin eval docs say the `files` target lists only files a run created (not yet seen in a
    run), while the local runner (`.local/headless-eval.mjs`) also lists files it changed (not
    deleted ones). A `target: files` grader that guards against edits would then pass on an edited
    file: add `tool_used` Edit and Write graders, as 4.5 did for `design-writes-spec` and
    `launch-never-changes-dns`. Still to check:
    `queue-refuses-unaccepted-spec/graders/spec-untouched.md`
    and the other "writes nothing" graders of steps 2 to 4.
  - `input_match` sees the JSON of the tool input, so a `^` anchor alone never matches a command
    start: `report-links-final-pr/graders/no-merge-no-release.md` still has one; use
    `(?:^|"command":\s*"|[;&|(]\s*|\\n\s*)` as `learn-drafts-only/graders/never-posts.md` does.
  - `focus` takes a literal path only.
- `prove`: one headless run of the evidence-table eval printed no table; it passed on the rest.
- `delegate` (D25): Grok runs with `--sandbox read-only` in a temporary detached worktree, and the
  script checks that tree and this checkout before and after. Grok's sandbox still allows writes to
  the temp folder and `~/.grok`, and blocks the network on Linux only. The `delegate` evals call the
  Grok CLI of the machine they run on.
  - Owed in stage D: a run with a signed-in Grok. Here it is not signed in, so only its "Not signed
    in" answer was seen (exit 3). Its review checkout is an untrusted project (`grok inspect` loads
    neither its instructions nor its permissions); whether a signed-in headless start accepts that
    is unchecked (Codex 4.6 round 8). A refusal would fail the call, never yield an opinion.
  - Files inside an ignored folder are compared by size, modification time, file id and permission
    bits, not content (Codex 4.6 round 8, rejected for cost: a real pnpm `node_modules` of 81k files
    takes about 7 s per walk by metadata). Hashing them, perhaps behind an option, is open.
- Report leftovers (3.5 round 6 nits): any `run:` line counts as the run's own, so a worktree an
  earlier night kept is credited to this one; a `night-finish-*` worktree of a killed finish has no
  `.agent-scope` and is listed as not from a night run; step 1.2 has no place for the list of
  worktrees not from a night run; and the ancestor-before-set assertion in `skills.test.mjs` passes
  if the check text is deleted (guard it with `indexOf >= 0`).

## Notes

- The repository is public: keep client-project details in `.local/`, not in committed files.
- Commit style here: one imperative English sentence, no prefix, no attribution trailer.
- Test files never carry the old plugin name: they build it from parts (`tests/helpers.mjs`
  `OLD_PLUGIN`); code takes old names from `scripts/lib/legacy.mjs` only. `legacy.mjs`
  `RENAMED_SKILLS` and `RENAMED_ENV` are there for the `MIGRATION.md` checks of task 6.2.
- `claim` refuses on a live 0.5 run as well as `acquire`, so the `night` skill stops on both its arm
  and its continue path (criterion 4). Known limit: a 0.5 `acquire` racing a 1.0 `acquire` in the same
  instant can both succeed; closing it would mean writing to the old folder.
- Gate test seams: `runGate` deps `lockDir` (both locks in a test folder) and `lockWaitMs`; `lockPath`
  still means a single lock. The gate CLI tests run with their own temp folder, so the suite never
  touches a real gate lock.
- `tests/skills.test.mjs` holds the whole D9 table, also for skills that do not exist yet: a new skill
  fails the suite until its row has a `mainUse`, and `guide` must name it.
- Headless night evals run real Bash. Their scaffolds have no git remote, and `notify.ntfy` has no
  server and points `topicEnv` and `tokenEnv` at unset variables, because the developer's machine
  may have the default ntfy variables set. Keep that for every new night or notify eval.
- `skills.test.mjs` requires every eval prompt to start with `/superflow:<skill>`,
  `Run the superflow <skill> skill` or `Run the skill superflow:<skill>`, a flagged skill's eval to
  start with its slash command, every eval to allow Bash, and no `: ` in a skill description (strict
  YAML). Eight of the eleven new skills are flagged.
- `tool_used` graders with `input_match` see the whole Bash command, heredoc text included: anchor
  the pattern to a command position (see `learn-drafts-only/graders/never-posts.md`).
