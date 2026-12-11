# Superflow 1.0 handoff

Updated 2026-12-11, end of the stage C step 2 session. Claims below were true at that time; re-check the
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
- Tests on `release/1.0` at b57dc7b: `node --test plugins/superflow/tests/` gives 1119 tests, 1114
  pass, 5 skipped (platform-only), 0 fail. `claude plugin validate --strict` passes for the plugin
  and the marketplace with the PATH CLI, now 2.1.345.
- Local, untracked notes (excluded through `.git/info/exclude`, never commit them):
  - `.local/superflow-1.0-brief.md`: copy of the task document (stages A to F, decisions in section 5).
  - `.local/pilot-inventory.md`: pilot project inventory for stage F.

## Evals: headless and self-judged so far

The step 2 eval results are not `claude plugin eval` results. On Windows the eval harness refuses any
case that grants Bash ("Windows sandbox is not active"), and since task 2.3 every case grants it. With
the user's approval each case ran through `claude -p --plugin-dir plugins/superflow` instead: the case's
own prompt, scaffold and graders, a throwaway folder under the system temp folder, 3 runs per case,
`llm` graders judged by haiku with 2 of 3 votes, D14 thresholds (1.0 for safety cases, 0.67 for the
rest). Per-case scores and the commit each case ran on are in the bodies and comments of #11, #12 and
#13; every case passed its threshold on the head that was merged. The runner script is not in the
repo; a copy sits in this stage's session notes folder (`headless-eval.mjs`).

Still owed: the real `claude plugin eval --no-publish` run of the whole suite, in stage D on Linux or
macOS (criteria 31 and 34).

Answered spec risks: the harness filters by tag (`--tag`) and by name (`--case`); it expands a
namespaced slash prompt (a probe case `/superflow:specify ...` with Read, Glob and Grep only reached the
skill's step 0 in 2 of 2 runs with 2.1.345), so flagged skills are evaluated by their slash command.

## Next: stage C step 3, night mode (spec tasks 3.1 to 3.5)

New session. Read, in this order:

1. This file.
2. `specs/superflow-1.0.md`: tasks 3.1 to 3.5, criteria 6, 14 to 23 and 33, decisions D12, D17 to
   D22 and D24, and the Risks.
3. `docs/research/superflow-1.0.md`: the night and guard sections those tasks cite.

Already in place from step 2: `night` and `report` carry no flag, `night` has a step 0 that stops
without a project config (task 3.5 keeps it), and the trigger prompts in `WORKFLOW.md` and `queue` are
in plain words. `report` step 1.1 does not close a running or paused run when Claude started it
without a request to end one; keep that when task 3.5 rewrites `report`. Task 3.5 reruns
`night-natural-trigger`.

How the step runs (D29), as before: one branch and PR per task from `release/1.0`, in order, each
merged before the next starts; red first where the task row says so; a fresh-context review of every
guard and night diff plus Codex where available, every finding verified and recorded; `node --test
plugins/superflow/tests/` green at every commit; ask before the repo rename, the merge to the default
branch and a tag.

## Open questions

None for the user.

Follow-ups found in step 2, outside its files:

- `agents/planner.md`: its description holds an unquoted `: `, so a strict YAML parser rejects the
  frontmatter (since 0.5; Claude Code reads it anyway). Skills are checked by `skills.test.mjs`;
  agents have no such check yet. Fix with the next task that touches agents.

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
- Pre-existing, left for task 4.3: `scripts/config.mjs` points to a "setup skill" that does not exist.
