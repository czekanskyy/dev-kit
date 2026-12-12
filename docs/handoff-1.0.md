# Superflow 1.0 handoff

Updated 2026-12-12, end of the stage C step 3 session. Claims below were true at that time; re-check the
repository state before acting on them.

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
- Tests on `release/1.0` at 0ee62e8: `node --test plugins/superflow/tests/` gives 1705 tests, 1700
  pass, 5 skipped (platform-only), 0 fail; the full run takes about 8 minutes. `claude plugin validate
  --strict` passes for the plugin and the marketplace with the PATH CLI 2.1.345.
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

Still owed: the real `claude plugin eval --no-publish` run of the whole suite, in stage D on Linux or
macOS (criteria 31 and 34).

Answered spec risks: the harness filters by tag (`--tag`) and by name (`--case`); it expands a
namespaced slash prompt (a probe case `/superflow:specify ...` with Read, Glob and Grep only reached the
skill's step 0 in 2 of 2 runs with 2.1.345), so flagged skills are evaluated by their slash command.

## Next: stage C step 4, process skills (spec tasks 4.1 to 4.6)

New session. Read, in this order:

1. This file.
2. `specs/superflow-1.0.md`: tasks 4.1 to 4.6; criteria 13 and 24 to 28 (criterion 24 binds all 11
   new skills: frontmatter per D9, a body of about 150 lines at most, references one level deep, the
   reply ends with the next command, and per skill a should-trigger, a should-not-trigger and a
   behaviour eval; criterion 13 keeps `allowed-tools` and `hooks` off `prove` and `delegate`);
   decisions D9, D11, D16, D17, D23, D24, D25, D27 and D28; and the Risks (the Grok CLI row and the
   third-party tools row).
3. `docs/research/superflow-1.0.md`: sections 2.3, 2.4, 3.1, 3.3 to 3.7, 3.10, 3.13, 3.14, 3.18,
   3.20, 3.21 and 6.3.

Order and tiers from the task table: 4.1 `prove` (T1), 4.2 `audit` (T1), 4.3 `init` and `init.mjs`
(T2, red first), 4.4 `grill`, `research`, `decide` (T1), 4.5 `design`, `launch` (T1), 4.6 `handoff`,
`delegate` with `delegate.mjs` replacing `codex-review.mjs`, `learn` (T2, red first). Each new skill
already has its D9 row in `tests/skills.test.mjs`; it needs a `mainUse` there and a line in `guide`,
or the suite fails.

Carry into step 4:

- 4.1: `prove` runs inside night sessions through `build` (criterion 13 lists it as a night skill):
  it asks nothing, declares no `allowed-tools` or `hooks`, and criterion 25 also has it check the
  final night PR.
- 4.3: `init` runs `--validate` (D17) and adds the ignore lines for night state and archives (D24).
  4.3 makes every stop message point to `/superflow:init`; a removed-key failure of `config.mjs`
  (exit 1, "removed in Superflow 1.0") keeps its migration message as is (`night`, `queue` and
  `report` pass it through). `scripts/config.mjs` still names a "setup skill" that does not exist.
  An untracked `.claude/workflow.json` is missing in night task and finish worktrees (their gates
  then run no project step and `--post-status` posts no success): `init` can tell the user to commit
  it.
- 4.6: `review` step 6 ends its PR comment with the hidden line
  `<!-- superflow-review verdict=<APPROVE|CHANGES> head=<sha> codex=<yes|no|unavailable> -->`, which
  `night-branch.mjs merge` reads (D18, `REVIEW_LINE`); keep it, and its `codex` value, when `review`
  moves to `delegate`. The night skill depends on `review` too: it overrides the Codex `--base` with
  `<remote>/<night>` and cites "`/superflow:review` step 6", so `delegate.mjs` keeps `--base` and
  the exit code that means Codex is unavailable, and the night skill follows a renumbered step. The
  `codex-review.mjs` main guard comes with `delegate.mjs` (D24). `codex-review.mjs --help` starts a
  review instead of printing usage; `delegate.mjs` should answer `--help`. An out-of-credits Codex
  workspace made `codex-review.mjs` exit 1, not 3 (`CODEX_UNAVAILABLE`, which `review` step 4 expects
  for "out of limits"); `delegate.mjs` should map it to 3.
- The Codex workspace ran out of credits during step 3. Check `codex-review.mjs` (or `delegate.mjs`)
  once per review round; while it fails, say in each PR that the review was single-family.
- The night skill gives the implementer its own isolated worktree and brings its commits over by a
  fast-forward (see #19); a task that changes `agents/implementer.md` must keep that working.

How the step runs (D29), as before: one branch and PR per task from `release/1.0`, in order, each
merged before the next starts; red first where the task row says so; evals headless with the stage
runner (`.local/headless-eval.mjs`) at the D14 thresholds, recorded as headless and self-judged; a
fresh-context review of every diff plus Codex where available, every finding verified and recorded;
`node --test plugins/superflow/tests/` green at every commit except a task's red-first commit, the
full suite (about 8 minutes) at least at each PR head before its merge; ask before the repo rename,
the merge to the default branch and a tag.

## Open questions

For the user:

- The Codex workspace is out of credits. Add credits for second-family reviews in step 4, or accept
  that its reviews stay single-family (each PR says so).
- Two step 3 choices to confirm or change: where GitHub has no draft pull requests, a final PR that
  should be a draft (red gate, target conflict, or `night.finalPr: draft`) stays ready with the title
  `Do not merge: Night run <branch>` instead of failing; and the final PR body's review column names
  the review families (see the follow-ups).

Follow-ups found in steps 2 and 3, outside their files (most are named in the PR where they were
found; the rest came up in the step 3 session). Items for step 4 are under "Carry into step 4" above.

- `agents/planner.md`: its description holds an unquoted `: `, so a strict YAML parser rejects the
  frontmatter (since 0.5). Fix with the next task that touches agents; `skills.test.mjs` has no check
  for agents yet.
- 6.1: the root `README.md` still lists `merge` among the `night` keys (line 82) and says `report`
  releases the marker (line 80).
- 6.2: `MIGRATION.md` (not written yet) needs the heading exactly "Removed keys and queue fields"
  (anchor `removed-keys-and-queue-fields`, which `scripts/lib/config.mjs` and `queue.mjs` link to);
  `docs.test.mjs` should check the anchor of every removed key and queue field.
- The final PR title and body are English whatever `languages.pullRequests` says.
- `renderBody` in `night-branch.mjs` names the review families in the final PR body ("APPROVE (Claude
  and Codex)", "single-family review, Codex unavailable"), and the report copies that table. The 3.4
  guard treats tool names that record who reviewed as not authorship (`AUTHORSHIP_PATTERNS`), but a
  `gh pr create` body is checked against the full `ATTRIBUTION_PATTERNS`. Confirm the wording or
  switch it to neutral family names.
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
- The held final PR of the open questions: 3.3, Codex round 3 finding 2, rejected there; confirm or
  switch to fail-closed.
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
  `init` could default `worktree.root` to `.claude/worktrees`.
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
  the pattern to a command position (see `report-links-final-pr/graders/no-merge-no-release.md`).
