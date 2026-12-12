# Superflow 1.0 handoff

Updated 2026-12-12, end of the stage C step 5 session. Claims below were true at that time; re-check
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
    (criteria 13 and 28, D24, D25), plus `handoff` and `learn`. Red first. Its Grok limits are in
    the follow-ups.
  - Post-merge fix of 4.6, PR #28 (merge e4bd2b9): the tree check of `delegate.mjs` reads a nested
    repository's or submodule's `.git` and the command files of its git folder again (a regression
    of 57d04ad, found after #27 merged). Its own seventeen fresh-context and seventeen Codex rounds
    closed the routes next to it: hooks read in full and through links, config includes followed as
    git reads them (global ones too), git folders inside `.git`, under a linked worktree's record or
    behind a junction, a `.git` put in a tracked folder, HEAD's branch. They also stopped false
    alarms from another session's worktree that comes or goes (any layout of `.claude/worktrees/`,
    halfway through a removal, a root opened through a junction). What it does not see or blames is
    listed in the skill.
  - Night follow-up, PR #25 (merge cae4c87): the owed Codex review of PR 18 (64a5bc1 and 465860a)
    and PR 19 (02a7233..3cf5ffd). PR 18 had one finding, rejected with evidence (git maps an
    explicit source the way the guard does). PR 19 had two majors, both confirmed and fixed:
    - `review` reviews a detached worktree of its own at the head read first, under `worktree.root`
      (`.claude/worktrees` of the main checkout when unset), with the base read once as a SHA.
    - `report` keeps every task tip that holds commits before a same-id clean-up.
    - The review worktree keeps the reviewed code fixed but is no sandbox; the skill says so, and
      the sandbox is a follow-up.
  - Every PR had a fresh-context review and Codex, repeated on the fixes. Codex ran out of credits
    during the night follow-up's round 22: #25's last 3 commits and #26's last 4 had a fresh-context
    review only, recorded in their PRs. `codex-review.mjs` exited 1 on that answer; in 4.6's Codex
    rounds 1 and 2, `delegate.mjs` printed `CODEX_UNAVAILABLE` and exited 3 on it. 4.6 had seven
    fresh-context rounds, the last on 89c0996, and Codex rounds 3 to 8; the last Codex round's two
    findings were rejected with evidence. The five commits after 89c0996 (89c0996..0c8a463) had
    Codex alone before the merge; a fresh-context review of them after the merge found the major
    regression #28 fixes and two minors (now follow-ups), and agreed with both rejections, as a
    comment on #27 records. Findings and rejections are in each PR body.
- Stage C step 5, stack skills, templates and presets (spec tasks 5.1 to 5.4), merged into
  `release/1.0`:
  - Task 5.1, PR #30 (merge 44f3059): the `nextjs` and `payload` stack skills with `paths` (D10),
    named by `build`, `fix` and `specify` when the files match (criterion 29). They read the
    installed versions instead of `!` commands (see the Notes) and point to the makers' docs; the
    official Payload plugin is recommended on its `3.x` branch (D15). Six evals.
  - Task 5.2, PR #31 (merge 43732d6): the `rust` and `tauri` stack skills (Clippy with
    `--locked`, `#[expect]` over `allow`, one `invoke_handler`, commands that return
    `Result`). Six evals.
  - Task 5.3, PR #32 (merge 2dca16c): the project skill templates `deploy` (Coolify, bound to the
    gated SHA, one child deployment per extra server, rollback through the API), `release` (Tauri,
    `tauri-action` pinned by commit SHA), `release-stage` and `write-tests` with the runner sections
    `vitest`, `playwright`, `node-test` and `cargo` (criterion 30). The "no client names" test reads
    its names from the untracked `.local/client-names.txt` (`tests/helpers.mjs` `denyList`).
  - Task 5.4, PR #33 (merge 8d15ee5): the presets `nextjs-payload`, `rust` and `tauri`
    (criterion 27). `init` fills the project skill templates, composes `write-tests` from the
    preset's runners, and recommends the Slint plugin when the project uses Slint. Every preset sets
    `worktree.root` to `.claude/worktrees`. The risk paths are one sweep by file class, with a
    "Not seen" list in the PR.
  - Every PR had a fresh-context review and Codex (`delegate.mjs diff --cli codex --tier T2`) on
    every head up to the merged one, under the merge rule the user set (see Decided). From the
    second round on, Codex got the settled findings with their evidence as `--spec` and was asked
    for new routes only. Rounds: #30 three, #31 two, #32 four, #33 six. Findings, rejections
    and carried minors are in each PR body.
- Tests on `release/1.0` at 8d15ee5: `node --test plugins/superflow/tests/` gives 2118 tests, 2112
  pass, 6 skipped (POSIX-only and file-symlink tests), 0 fail; the full run takes 4 to 8 minutes.
  `claude plugin validate --strict` passes for the plugin and the marketplace with the PATH CLI
  2.1.345.
- Local, untracked notes (excluded through `.git/info/exclude`, never commit them):
  - `.local/superflow-1.0-brief.md`: copy of the task document (stages A to F, decisions in section 5).
  - `.local/pilot-inventory.md`: pilot project inventory for stage F.
  - `.local/headless-eval.mjs`: the headless eval runner of stage C (usage in its header comment).
  - `.local/client-names.txt`: the pilot's names, one per line, read by the "no client names" test
    (criterion 30). Without it that test only checks the generic rules. Never print its lines.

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

Step 4 ran the same way. Scores and the commit each case ran on are in the bodies of #21 to #24,
#26, #27 and #28 (#25 had no eval); every case passed its threshold on the merged head or on an
earlier head where its skill was the same (a safety case needs 3 of 3).

Step 5 ran the same way. Each stack skill has a trigger case on a matching file, a no-trigger case
and a behaviour case; scores and the commit each ran on are in the bodies of #30 to #33. Every
case passed its threshold on the head it ran on, but not every case ran again after the last change
to its skill: the trigger and no-trigger cases of the four stack skills were not rerun after changes
to `paths` or to the skill body only, since a headless trigger reads neither (#30);
`payload-schema-change` and `rust-lint-expect` ran before later edits in #31 and #32; and
`init-trigger` and `init-no-overwrite` last ran at d56632e, before two lines of wording changed
in `init`. The stage D run covers them all.

Still owed: the real `claude plugin eval --no-publish` run of the whole suite, in stage D on Linux or
macOS (criteria 31 and 34).

Answered spec risks: the harness filters by tag (`--tag`) and by name (`--case`); it expands a
namespaced slash prompt (a probe case `/superflow:specify ...` with Read, Glob and Grep only reached the
skill's step 0 in 2 of 2 runs with 2.1.345), so flagged skills are evaluated by their slash command.

## Next: stage C step 6, documentation (spec tasks 6.1 and 6.2)

New session. Read, in this order:

1. This file.
2. `specs/superflow-1.0.md`: tasks 6.1 and 6.2; criterion 32, and criterion 2 for the naming test's
   exceptions (`CHANGELOG.md`, `MIGRATION.md`); decisions D3 (the manual marketplace steps), D5
   (removed keys), D7, D9 (every skill `WORKFLOW.md` must name) and D24 (the CHANGELOG 0.1.2 line,
   the ignore lines `MIGRATION.md` adds); the Risks rows for old-marketplace users, `onFailure:
   "block"`, the third-party tools (pins and review dates in `NOTICE.md`), the guard that sees only
   sessions in the same clone (documented in `WORKFLOW.md`, which 6.1 keeps) and the pilot's
   budgeted docs (the reason for criterion 32's warning).
3. `docs/research/superflow-1.0.md`: section 2.8 (D3), section 3.21 item 2 (the fields of a
   `NOTICE.md` entry: URL, ref, licence, review date) and section 3.22 (the `NOTICE.md`
   candidates).
4. The docs as they stand: `README.md`, `plugins/superflow/README.md`, `plugins/superflow/WORKFLOW.md`,
   `CHANGELOG.md`, `skills/guide/SKILL.md`, and `tests/docs.test.mjs` (it exists since task 2.3
   with the trigger prompt checks of criterion 14; 6.1 and 6.2 extend it).
5. The sources `MIGRATION.md` must match: `scripts/lib/legacy.mjs` (`RENAMED_SKILLS`, `RENAMED_ENV`),
   the removed-key table in `scripts/lib/config.mjs` with its anchors (see the follow-ups), and the
   removed queue fields in `scripts/queue.mjs` (`REMOVED_QUEUE_FIELDS`).
6. The "Borrowings" sections of #30 to #33, and the `NOTICE.md` follow-up below.

Order and tiers from the task table: 6.1 the README (root and plugin), `WORKFLOW.md` from idea to
release with a Mermaid diagram and every skill, and `guide` (T1); 6.2 `CHANGELOG.md` 1.0.0 (drop
the unshipped 0.1.2 promise), `MIGRATION.md` and `NOTICE.md` (T1). Then stage D (D.1, D.2).

Carry into step 6:

- The follow-ups marked 6.1 and 6.2 below (README night keys, the `MIGRATION.md` heading anchor,
  the example workflow's migration glob).
- `WORKFLOW.md` names the four stack skills (`guide` already does), and both name the project
  skill templates that `init` copies per preset and the three presets.
- `NOTICE.md`: every borrowing named in the PRs of steps 4 and 5, with link and licence, and pins
  and review dates for the recommended tools.

How the step runs (D29), as before: one branch and PR per task from `release/1.0`, in order, each
merged before the next starts; evals headless with `.local/headless-eval.mjs` at the D14 thresholds,
recorded as headless and self-judged; a fresh-context review and Codex (`delegate.mjs diff --cli
codex --tier T2 --base origin/release/1.0 --spec specs/superflow-1.0.md`) on every head up to the
merged one, under the merge rule in "Decided"; the full suite green at each PR head; ask before the
repo rename, the merge to the default branch and a tag.

## Decided by the user (2026-12-12)

- Codex credits were topped up for step 4. They ran out during it and were back for 4.6 (the commits
  merged meanwhile had their Codex pass in step 5, below).
- The night follow-up: a Codex review of PR 18 commits 64a5bc1 and 465860a (range
  abda09a9..465860ac) and of the whole of PR 19 (02a7233..3cf5ffd), every finding verified, the
  confirmed ones fixed through their own PR into `release/1.0`. Done in PR #25.
- Where GitHub has no draft pull requests, a final PR that should be a draft stays ready with the
  title `Do not merge: Night run <branch>`.
- The final PR body's review column keeps naming the review families (for example "Claude and
  Codex").
- A linked worktree added or removed during a `delegate.mjs` call keeps today's behaviour: the call
  goes through and names it in a note on stderr. A Codex finding that asks again to fail or mark
  the call is closed by pointing at this decision.
- One Codex pass over the commits merged with a single-family review: PR #25's last 3
  (`--base cc30c69` at 08e43d5) and PR #26's last 4 (`--base 30f734d` at bd524f5). Done in step 5:
  #25's tail had no finding; #26's tail had two majors that a fresh-context reviewer confirmed but
  rated minor, so they are follow-ups below (`audit` Tree and `launch` desktop item 4), with no
  fix PR.
- The merge rule for a PR: it is ready when the last fresh-context review and the last Codex round,
  both on the merged head, report no blocker and no major. Minors are taken when cheap, otherwise
  listed as follow-ups, and never start another round. A rejected Codex finding that comes back goes
  once to the fresh reviewer with the evidence, and its verdict stands.
- From the second Codex round on, the settled findings and their evidence go in as the `--spec`
  context, and Codex is asked for new routes only. A safety check whose edge cases have no natural
  end gets its scope and a "Not seen" list in the PR before the first review.

## Open questions

None for the user at the end of step 5.

Follow-ups found in steps 2 to 5, outside their files (most are named in the PR where they were
found; the rest came up in the step sessions). Items for step 6 are under "Carry into step 6" above.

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
  The three presets set `worktree.root` to `.claude/worktrees` (5.4); a project set up without a
  preset does not.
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
  review, now possible again with Codex back.
  Until then, code run there can also change the tree that `risk.mjs` reads. Comparing its file list
  with `git diff --name-only <base>...<SHA>`, and taking `touchesRisk` as true on a mismatch, is a
  cheaper step.
- `audit`: a hooks exemption for its own read-only checks was proposed by Codex (4.2, rounds 6 and
  7) and rejected there; it needs a decision on the guard, not on the skill.
- `NOTICE.md` (task 6.2) owes the candidates of research 3.22, credited and recommended alike, among
  them: Andrej Karpathy's post (x.com/karpathy/status/2015883857489522876) and
  forrestchang/andrej-karpathy-skills for the four principles of the `init` templates; the
  Cloudflare security audit skill, `security-guidance` and the Trail of Bits skills that `audit`
  recommends; and the tools `prove` and `design` recommend.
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
- `prove`: on earlier heads of #21, `prove-evidence-table` scored 0.867 to 0.905, one run per head
  leaving a column out of the table or printing no table in the final response; all three runs
  passed at the merged head 3adaa5a.
- `delegate` (D25): Grok runs with `--sandbox read-only` in a temporary detached worktree, and the
  script checks that tree and this checkout before and after. Per Grok's README, the `read-only`
  profile still lets it write to `~/.grok/`, is enforced only on Linux (Landlock) and macOS
  (Seatbelt), so not on Windows, where step 4 ran, and blocks the network of child processes only.
  The `delegate` evals call the Grok CLI of the machine they run on.
  - Owed in stage D: a run with a signed-in Grok. Here it is not signed in, so only its "Not signed
    in" answer was seen (exit 3). Its review checkout is an untrusted project (`grok inspect` loads
    neither its instructions nor its permissions); whether a signed-in headless start accepts that
    is unchecked (Codex 4.6 round 8), and so are whether user-level plugin hooks run under `grok -p`
    and whether its project trust is inherited under the temp folder. A refusal would fail the
    call, never yield an opinion.
  - Files inside an ignored folder are compared by size, modification time, file id and permission
    bits, not content (Codex 4.6 round 8, rejected for cost: a real pnpm `node_modules` of 81k files
    takes about 7 s per walk by metadata). Hashing them, perhaps behind an option, is open.
  - A cheaper guard for those files, from the post-merge review of #27: a change time that moved
    while the link count stayed the same marks a forged write a package store never makes.
  - A nested repository's own ignored folders (its `node_modules`) are hashed by content, which
    costs time in a large one.
  - `review` step 4 could pass `--spec` as an absolute path.
  - On a machine with file links (POSIX, or Windows with developer mode): the tests of a hook linked
    to a shared script and of a nested `.git` linked to a `.git` file, which print a diagnostic and
    do not run without them.
  - The local eval runner shows the judge the output of Bash calls only
    (`.local/headless-eval.mjs`), so a claim drawn from a Grep or Read looks unsupported:
    `delegate-read-only` failed one run for that at one head of #28.
  - `checkoutsNote` names a worktree that came or went in the tree only; one added or removed
    outside the tree (its record under `.git/worktrees` came or went) passes with no note.
  - Whether Codex's configured MCP servers (such as a Node REPL) run outside its read-only shell
    sandbox, which would let a write slip past the first line, is unchecked.
  - A folder the CLI denies listing to git: git's untracked list only warns and skips it. Recording
    git's `could not open directory` warnings would close it, as #28 did for the walk, the worktree
    records, the hooks and the submodules folder; it is named in "Not seen" for now. A leftover
    folder that cannot be listed, under a removal that ends during the call, is blamed (not seen
    with ordinary locks on NTFS).
  - `info/exclude` is not watched (only `info/attributes` of `info/` is): a `*` written there hides
    later untracked files from status. git never rewrites it, so watching it again is cheap.
  - Run in a linked worktree, the rule that leaves a worktree's own submodule git folders to it also
    covers this checkout's own record: a nested repository's git folder made beside that record's
    `modules` folder, or below one of its folders that cannot be listed, goes unread. Using
    `moduleDirOf` on this checkout's own record would close it, with a test.
  - No test covers the listing error `nestedGitDir` records for a nested repository's submodules
    folder.
  - A worktree record another session deletes while the after snapshot reads it is blamed (git
    deletes its `commondir` first).
  - The test suite leaves its temporary folders behind: tens of thousands of `superflow-*` folders
    gathered in the temp folder of the machine that ran it through stage C.
  - A repository opened through a `subst` drive is untested: the real paths git writes in a
    worktree's `.git` file would then differ from the drive the walk starts from.
- `audit` (the Codex pass over #26's tail, see Decided): the Tree line is read once at step 1.
  Recheck HEAD, the branch and both listings before the report is written, else report `Tree:
  changed during the audit` (`launch` takes only a clean one). Its browser checks hit a server that
  serves whatever build it holds, a separate gap.
- `launch` desktop item 4 (the Codex pass over #26's tail): a dispatched run whose checkout takes
  `ref:` or `repository:` builds other code. Make item 4 "not run" when the tip's workflow file has
  such a checkout, unless the run log shows a checkout of a commit with the tip's tree (`gh run view
  --json` has no inputs).
- The guard's `removableDirs` match a directory name on any path segment, so with the `rust` and
  `tauri` presets `rm -rf src/target` is allowed as well as `rm -rf target`. Matching the root
  (or the Cargo root) only is a guard change with a two-family review.
- `examples/workflow.example.json` marks `src/migrations/*.ts` immutable once merged, which also
  freezes Payload's `index.ts` registry that `migrate:create` rewrites; the `nextjs-payload`
  preset uses `src/migrations/20*.ts`. Align the example in task 6.1.
- The preset risk paths (5.4) list what they do not see in #33: Rust helpers a command calls,
  Payload code in another layout, scripts a `package.json` script calls, migrations kept as Rust
  code, CI outside `.github/`. Widen a class only with a test in the `RISK_SWEEP` table of
  `init.test.mjs`.
- From #33's last round, all minor: `anyGlob` also tests the absolute path when a pattern starts
  with `**` (`scripts/lib/config.mjs`), so a checkout under a folder named `migrations` makes every
  file a risk path and every `.sql` file immutable with the `rust` and `tauri` presets
  (`{,**/}migrations/**` or a fix in the glob library); `align` still labels a text fix on a risk
  path T0 and does not say whether its T2 needs a spec; `init` names `src-tauri/Cargo.lock`, which
  is wrong when a root workspace lists `src-tauri` (`cargo locate-project --workspace`); sqlx's
  offline cache `.sqlx/**` is generated code in no class of the scope (`guard.generated`).
- `skills.test.mjs` parses frontmatter more loosely than Claude Code does (from 5.3); a stricter
  check belongs with the `agents/planner.md` fix above.
- The pilot's name is still in the git history of this public repository: in
  `tests/spec-template.test.mjs` before #32, and on `main` in
  `plugins/<old name>/tests/spec-template.test.mjs`. Rewriting published history is the user's call.
- The `audit` eval scaffolds' `.npmrc` lacks `fetch-retries=0` (the stack skill scaffolds of 5.1
  have it), so an offline install there retries for about 70 s.
- The init evals `init-trigger` and `init-no-overwrite` read none of the three shipped presets
  (they pass a `demo-preset.json` by path); a case that runs `init` with each shipped preset in a
  scaffold and checks the filled skills is a candidate for stage D.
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
- `skills.test.mjs` requires every eval prompt but a `no-trigger` or `file-trigger` one to start
  with `/superflow:<skill>`, `Run the superflow <skill> skill` or `Run the skill superflow:<skill>`,
  a flagged skill's eval to start with its slash command, every eval to allow Bash, and no `: ` in a
  skill description (strict YAML). Eight of the eleven process skills of step 4 are flagged.
- Stack skills (criterion 29, CLI 2.1.345 headless): a plugin skill with `paths` is in the skill
  listing before any matching file is touched, and reading a matching file injects nothing; Claude
  loads it through the Skill tool on its description. So a stack skill's trigger eval is tagged
  `file-trigger`, names a matching file and starts no skill, which `skills.test.mjs` checks.
- A `!` command in a skill fails the whole skill load when Bash is not allowed for it, so the stack
  skills Read the installed versions (`package.json`, `Cargo.toml`, lock files) instead.
- D15's ref syntax is `/plugin marketplace add payloadcms/payload#3.x`, then `/plugin install
  payload@payload-marketplace`.
- `cargo ... --locked` with no `Cargo.lock` fails, so the `rust` and `tauri` presets need a
  committed lock file; `init` says so. A fresh Next.js worktree needs `next typegen` before
  `tsc --noEmit` (route types), which the `nextjs-payload` typecheck step runs.
- Coolify facts that `deploy` relies on (deploy, status, cancel, history, destinations, rollback,
  child deployments for extra servers) are in the body of #32, from the Coolify source on `main`.
- `tool_used` graders with `input_match` see the JSON of the tool input, the whole Bash command and
  its heredoc text included: anchor the pattern to a command position, as
  `learn-drafts-only/graders/never-posts.md` does.
