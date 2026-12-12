---
name: init
description: Sets up Superflow in a project from a preset (workflow config, plugin pin, AGENTS.md and CLAUDE.md skeletons, project skills, ignore lines). Lists conflicts first, never overwrites without asking.
disable-model-invocation: true
argument-hint: "[preset] [--project <name>]"
---

# Set up Superflow in this project

Request: $ARGUMENTS

`<init>` below is `node "${CLAUDE_PLUGIN_ROOT}/scripts/init.mjs"`.

This is the one skill that runs without a project config: it writes it. It writes only what
`<init>` plans, never overwrites a file the user did not agree to replace, and never commits or
pushes. Answer in English until the config names `languages.chat`.

## 1. Look at the project

- `git rev-parse --show-toplevel`; not a git repository: stop and say `git init` comes first.
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" --validate`: exit 0 means Superflow is already
  set up. Say so and stop unless the user asked to set it up again. Exit 1 (the config does not
  validate, or holds a removed key) or 2 (it cannot be read): show its lines, point to
  `MIGRATION.md` for removed keys, and stop; replacing that config is offered only when the user
  asks for it. A missing config is the case this skill is for.
- The stack, from the files: `package.json` with `next` and `payload` (preset `nextjs-payload`),
  `src-tauri/tauri.conf.json`, `src-tauri/tauri.conf.json5` or `src-tauri/Tauri.toml` (`tauri`),
  `Cargo.toml` (`rust`).
- The presets there are: `<init> --list` (`nextjs-payload`, `rust`, `tauri`). A preset can also be
  a path to a preset JSON file.

## 2. Pick the preset

The preset named in the request (a name from `--list` or a path) wins. Otherwise the one the stack
points to; when none or several fit, ask once with `AskUserQuestion`: the presets from `--list`, the
one the stack points to first, labelled "(Recommended)". Each preset is a starting point: its
commands, branches and risk paths are adapted to the project after the write (step 5).

## 3. Dry run, then ask once

Run `<init> --preset <preset> [--project <name>] --dry-run`. Each line is an action and a path,
then a `recommend` line for each plugin to suggest:
- `create`: the file does not exist; it will be written.
- `same`: it already holds what init would write; nothing happens.
- `conflict`: it exists and differs. Show the user what is there (its first lines, or a short
  summary of the differences) next to what init would write.
- `merge`: `.claude/settings.json` exists without the plugin pin; writing it adds the Superflow
  marketplace and plugin keys and keeps every other key.
- `append`: `.gitignore` exists and lacks the lines for local state; show the lines.
- `link`: the file is a symbolic link or junction, or a link on its way leads outside the project;
  init never writes it.
  Name it in the reply, with what the user adds by hand.
- `recommend`: a plugin the preset suggests (the official Payload plugin for `nextjs-payload`), or
  the official Slint plugin, which init names when it finds a `.slint` file or a `slint`
  dependency in a `Cargo.toml`. Pass each on in the reply with its warnings; never install one.

With any `conflict`, `merge` or `append`, ask once with `AskUserQuestion` (multi-select): which
files to replace or merge and whether to add the ignore lines. The recommended answer keeps every
existing file (the settings too) and adds the ignore lines; a file the user does not pick is kept as
it is. A `CLAUDE.md` or `AGENTS.md` the project already has is usually better kept: offer to merge
by hand instead (step 6).

## 4. Write

`<init> --preset <preset> [--project <name>] [--overwrite <path>]... [--gitignore]`, with exactly
the files the user picked (`--overwrite` also writes a `merge`). Exit 1 means the preset's config
does not validate: report the problems and stop (nothing was written). Exit 2: report the message
and stop.

Then `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" --validate` must exit 0. Not 0: report its
lines; never edit the config to make it pass without telling the user.

## 5. What the files are for

- `.claude/workflow.json`: the project config every skill reads; fill in `commands`, `riskPaths`,
  `docs` and `stage` where the preset left placeholders.
- `.claude/settings.json`: the marketplace and the plugin pinned to this version's tag; updating
  Superflow later is a normal pull request that moves the `ref`. Kept without the pin: say that
  the plugin is not pinned, and show the two keys (`extraKnownMarketplaces.superflow` and
  `enabledPlugins["superflow@superflow"]`) to add by hand.
- `AGENTS.md` and `CLAUDE.md`: the map, budgets and protocol skeleton with the four principles.
  Fill in the map. A Next.js project: `next dev` writes its own block between
  `BEGIN:nextjs-agent-rules` and `END:nextjs-agent-rules` in `AGENTS.md`; never edit between those
  markers, and commit the block.
- `.claude/skills/<name>/`: the project skills of the preset, with the project name and branches
  filled in, and `write-tests` holding a section for each test runner the preset names; adapt them
  to the project (the URLs, environments and smoke checks `deploy` lists).
- The branches: every preset integrates into `dev` and protects `main`. Check both with
  `git ls-remote --heads <remote> refs/heads/dev refs/heads/main`. One is missing, or there is no remote: tell the user,
  who either creates it (`git push <remote> <default branch>:refs/heads/dev`; this skill never
  pushes) or sets `branches.integration` and `branches.protected` to the branches the project has
  (a `master` project protects `master`).
- `rust` and `tauri`: the gate runs Cargo with `--locked`, so `Cargo.lock` (`src-tauri/Cargo.lock`
  for `tauri`) is committed and not ignored. An older library crate lists it in `.gitignore`: tell
  the user to drop that line. There is no `Cargo.lock`: tell the user to run `cargo
  generate-lockfile` once (with `--manifest-path src-tauri/Cargo.toml` for `tauri`); an existing
  one is kept as it is. Either way it is committed (step 6).
- `tauri`: the gate runs `npm run lint` and `npm test`, which fail on a missing script (the
  create-tauri-app templates have neither). Read `package.json`; for each one missing, tell the user
  to add the script or to drop its gate step.
- `nextjs-payload`: the e2e step sets `CI=1`; Playwright's `webServer` takes
  `reuseExistingServer: !process.env.CI`, so the gate never tests a dev server another checkout
  started.
- `.gitignore`: gate results, agent worktrees, and the night state and archives next to the queue.
  Proof evidence ignores itself (`prove` writes its own `.gitignore`).

## 6. Reply

```
Preset: <preset>   Project: <name>
Wrote: <paths>   Kept: <paths>   Same: <paths>   Links: <paths, or none>
Ignore lines: added | kept | already there
Config: --validate OK | <problems>
Recommended: <each recommend line, or none>
```

Then the steps for the user: commit `.claude/workflow.json`, `.claude/settings.json`, `AGENTS.md`,
`CLAUDE.md`, `.gitignore`, the project skills and, for `rust` and `tauri`, `Cargo.lock` on a branch
(night task worktrees and gates read the committed config; an uncommitted one is missing there);
merge any kept `AGENTS.md` or `CLAUDE.md` with the skeleton by hand; each teammate installs the
plugin once.

**Next step:** size the first task with the new setup.
Prompt: `/superflow:triage <describe the first task>`
