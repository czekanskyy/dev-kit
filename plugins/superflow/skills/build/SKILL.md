---
name: build
description: Builds one T1 task, or one T2 or T3 spec task, end to end with the implementer and the tier test rule, the local gate, an independent review, docs and a PR. Use after triage.
argument-hint: <task brief> | <spec path> <task id>
---

# Build a task (T1, or one task of a T2/T3 spec)

Task: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue with
guessed values.

Pass the plugin root `${CLAUDE_PLUGIN_ROOT}` in every subagent brief: agents do not have it in
their environment and need it to run `config.mjs` and `risk.mjs`.

## 1. Read and size

- Read the docs in `docs.index`, then the spec (or the brief). For a spec, take only the named task:
  its tier, files and tests. If the spec has an open `Needs decision` row that this task depends on,
  stop and ask the user (one `AskUserQuestion` round).
- No tier given: classify with the `/superflow:triage` rules. T0 belongs in `/superflow:tweak`.
- Stack skills: read the stack skill of each stack the task touches (the `paths` in its frontmatter
  match the task's files) and follow it in every step: `${CLAUDE_PLUGIN_ROOT}/skills/nextjs/SKILL.md`
  for Next.js, `${CLAUDE_PLUGIN_ROOT}/skills/payload/SKILL.md` for Payload,
  `${CLAUDE_PLUGIN_ROOT}/skills/rust/SKILL.md` for Rust, and
  `${CLAUDE_PLUGIN_ROOT}/skills/tauri/SKILL.md` for Tauri (with the Rust one). Agents cannot load
  a skill, so their briefs name these files to read.
- Models: implementer from `models.implementer` (T1, T2) or `models.implementerT3` (T3); reviewer
  from `models.reviewerT1` (T1) or `models.reviewer` (T2, T3). Pass `model` (alias) and `effort` on
  each Agent call when they differ from the agent's default.
- Test rule for the task (the spec's Tests column says `red first:` where it applies):
  - T0: the gate only (that is `/superflow:tweak`).
  - T1, and T2 or T3 work that is neither logic nor visual-only: tests with the code for every
    testable acceptance criterion.
  - T2 and T3, a task with logic (calculations, money, permissions, state transitions, parsing and
    validation, data migrations): test first. The task's first commit holds the tests, and they fail
    for the expected reason (an assertion failure, not an error); that red output goes into the PR,
    then the code and the green run. Tests of what stays as today pass before the change and are
    not part of the red run.
  - Visual-only tasks: e2e or snapshots as the project config says (`commands.e2e`, the gate steps);
    no red run.
  - Rust: test first by default for library and app-core code; `cargo test` belongs in the gate.
  - A bug: `/superflow:fix`, red regression test first in every tier.

## 2. Branch

1. `git fetch <remote> <integration>`.
2. Branch name from `branches.work` (`{stage}` = `stage.branchPrefix`, `{slug}` = short English
   kebab-case summary).
3. Pick the base: normally `<integration>`. A hotfix uses `branches.hotfix` and its base is
   `branches.hotfixBase` (a protected branch): use that base for the branch, the gate `--base`, the
   diff and the pull request, and never merge it yourself (step 9).
4. Create the branch from `<remote>/<base>`: `git branch <branch> <remote>/<base>`.
5. The implementer runs with `isolation: worktree`, so it gets its own checkout. Tell it the branch to
   switch to. If `worktree.setup` is set, tell it to run it (with `{slot}` = the slug and `{path}` =
   its worktree path) before anything else.

## 3. Implement

Spawn `superflow:implementer` with a brief containing: the plugin root, spec path and task id (or the
full brief), tier, expected files, acceptance criteria, branch and base, stage, commit summary hint,
the stack skill files of step 1 to read first, and the test rule from step 1 in words: "test first",
"tests with the code" or "visual: e2e or snapshots". For a bug it says "bug fix: failing test first,
then the minimal fix, no refactoring and no new features", as `/superflow:fix` does.

On return:
- `STATUS: BLOCKED` with open questions: ask the user in one round, then resume the same agent with
  SendMessage.
- Check the commits exist: `git log --oneline <remote>/<integration>..<branch>`. No commits means
  failed.
- Test first: the first commit holds the tests, with at most an empty stub they need to load
  (`git show --stat <first commit>`), and the report has a red run with assertion failures, a green
  run and the break each new logic test catches. An error instead of a failure, behaviour in the
  test commit beyond that stub, or a missing break list: send it back with SendMessage before the
  gate. A bug fix whose brief carries a gap the user approved (from `fix`) has no test commit;
  check instead that the report shows the closest check before and after the fix. Manual steps the
  implementer could not repeat: ask the user to repeat them and record their answer as the after
  check (in a night run the task was already deferred).
- If the integration branch moved meanwhile, rebase the task branch onto `<remote>/<integration>`
  (in the agent's worktree), then run `worktree.sync` if set.

## 4. Gate

Push the branch (`git push -u <remote> <branch>`), then run
`node "${CLAUDE_PLUGIN_ROOT}/scripts/gate.mjs" --tier <Tn> --base <remote>/<integration> --post-status`
from the task worktree. Gates run one at a time on this machine (`gate.exclusive`).

Red: give the failing step's output to the same implementer (SendMessage) to fix, then rerun.
Red twice on the same task: for T1/T2 retry once with `models.implementerEscalation`; still red, stop,
notify `--priority high`, and report. Never merge a red gate.

## 5. Review

Run the `/superflow:review` logic on the branch (or PR, once open): reviewer model per tier,
security pass and Codex per `review` config on risk paths and T3. The PR is not open yet, so hand
the review the draft of its Tests section as the description: the implementer's Red run, Green run
and Breaks caught lines (or the recorded gap of a bug without a seam, with the user's yes). Each
round with blocker or major findings goes back to the implementer, then gate again. At most
`review.maxRounds` rounds; after that, ask the user how to proceed. Minor findings go into the PR
body as follow-ups.

Findings, from a reviewer, Codex or the user, are taken in this order:
1. Clarify every unclear finding first: ask the reviewer that raised it (SendMessage) or the user,
   before anything changes.
2. Check each finding against the code: read the lines it names and reproduce its failure scenario
   (a test or a command). A finding the code disproves is rejected.
3. Fix the accepted ones one at a time, each with its test (red first where the test rule asks for
   it), and run the tests after each.
4. Record every rejection with its evidence (`file:line`, the command and its output, or the test
   that shows it), and every fix with its commit: in a PR comment once the PR is open; before that
   in the PR body (step 8).

## 6. Docs

Apply the project's definition of done (`docs.done`): update the map, log and topic docs it names,
in the `languages.docs` language. A one-line doc edit can be done inline; more goes to the
implementer. Run the docs check (`docs.check`) if configured. Commit and push.

**The gate status is pinned to one commit.** After every new commit on the branch (docs, review
fixes, rebase) rerun the gate with `--post-status` on the final head before merging, or the merge
guard refuses. Once the PR is open, for T2 and T3 run `prove` again on that head too (with the PR
number): its rows hold only for the head they ran on.

## 7. Prove (T2 and T3)

Run the `superflow:prove` skill with `<spec path> <task id>` (a bug fix: its report) from the task
worktree, on the head the PR will carry. It runs each acceptance criterion's check fresh and returns
a table: criterion, command or artefact, result, and verified, failed or manual-untested. The table
goes into the PR body's Proof section (step 8); its manual-untested rows are the checks left for a
person, and the report names them. A failed row is a blocker finding: give it to the implementer
(SendMessage), then gate, review and prove again, within `review.maxRounds`; a row still failed
after that: ask the user (a night run defers, category review), and never merge with a failed row.
When `prove` hands back uncommitted files instead, give them to the implementer to commit or
remove, then gate, review and prove again; never discard them yourself. Once the PR is open, run
`prove` with the PR number instead: it replaces the Proof section itself. T0 and T1 skip this step.

## 8. Pull request

`gh pr create --base <integration> --head <branch>` with:
- title: `pullRequest.titleFormat`, in `languages.pullRequests`;
- body: one `## <heading>` per `pullRequest.sections` entry, in order and language. Include the gate
  summary and the green `local-gate` status, the plan (T1: 3 to 5 points), the spec path and task id (T2/T3),
  risk paths and migrations, every assumption, the review verdict, each accepted finding with its
  fix commit, every rejected finding with its evidence, and "single-family review" when Codex was
  skipped. Tests: the tests added (or "none, because ..."), for test-first work the red run of the
  first commit (an output excerpt) and the green run, and the break each new logic test catches.
  T2 and T3: a `## Proof` section (heading in `languages.pullRequests`) after the configured
  sections, with the `prove` table of step 7. No tool attribution, no em-dash. Write the body with
  the Write tool, before `gh pr create --body-file <file>`, to a file in the system temp folder by
  its absolute path with forward slashes (`node -p "require('os').tmpdir()"` prints it; on Windows
  never a typed `/tmp/...`: the Write tool and the shell read it as two different folders), named
  for the task and its head: the guard reads the file before the command runs and asks about one it
  cannot read yet.

## 9. Merge per tier

Merge command (never `--auto`; the guard pins the merge to the gated commit):
`gh pr merge <n> --squash --match-head-commit <sha>`, where `<sha>` is
`gh pr view <n> --json headRefOid --jq .headRefOid` (a unique prefix of at least 7 characters works
too). Use literal values for `<n>` and `<sha>`: the guard checks the command before it runs and
cannot resolve shell variables. Never add `--delete-branch`: gh would switch the local checkout (or
another worktree) to the base branch, so the guard refuses it.

- Hotfix (base is a protected branch): never merge. Report the PR link for the user.
- T0 to T2 without risk paths: run the merge command. You merge.
- Risk paths touched, or T3, or `tiers.<Tn>.merge` is `ask`: run the same command. The bash guard
  will ask the user and send a push notification; wait for the answer. `human`: do not merge, report
  the PR link.
- If the guard refuses (stale base: fetch, rebase, gate again and, for T2 and T3, prove again;
  missing status: gate again), fix the cause and retry. Never bypass it.

After merging: delete the remote task branch with `git push <remote> --delete <branch>` (allowed for
non-protected branches), `git fetch` and update the local integration branch, run `worktree.sync`
if set, notify `--priority low` with the PR link. Remove the task worktree with
`git worktree remove <path>`: the guard allows it without asking only when the worktree is under
`worktree.root`, holds a `.agent-scope` file and is clean; otherwise it asks. Never move a worktree.

## Usage limits

Watch the usage figures you can see (status line, `/usage`, limit notices) against `limits`:
- at `lowerEffortAt` percent: drop subagent effort one level (high to medium, medium to low);
- at `warnAt`: notify `--priority high`, finish only small tasks already started, then write a
  handoff prompt (what is done, branch, PR, next step, exact prompt to resume) to `paths.handoff`;
- at `stopAt`: stop immediately after saving the handoff.

## 10. Report

```
Task: <id or summary>   Tier: Tn   Branch: <branch>
PR: <url>   Merged: yes / waiting for approval / no (<why>)
Commits: <n>   Gate: <summary>   Review: APPROVE after <n> rounds (<families>)
Proof: verified <n>, failed <n>, manual-untested <n> (T2, T3) | not run (T1)   Manual checks: <rows>
Assumptions: <list>
Follow-ups: <minor findings, open questions>
```

**Next step:** continue with the next task of the spec, or review the merged state.
Prompt: `/superflow:build <spec path> <next task id>`
Prompt: `/superflow:review <PR number>`
