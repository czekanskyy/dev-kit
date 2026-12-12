---
name: release
description: Releases this Tauri desktop app (version bump, notes, a tag that starts the release workflow, a draft GitHub release per OS). Use when a version is ready to ship; the user publishes the draft.
argument-hint: "<version>"
disable-model-invocation: true
---

# Release the desktop app

Version: $ARGUMENTS

The release workflow (`.github/workflows/release.yml`, below) builds, signs and uploads the bundles
for every OS into a draft GitHub release. This skill prepares the version and starts the workflow;
the user reads the draft and publishes it. It never publishes a release, never prints or writes a
signing secret, and never builds a bundle by hand.

## 1. Preconditions, in order; stop at the first that fails

1. The version is new and follows semver: higher than the last `app-v*` tag (`git tag --list 'app-v*'
   --sort=-v:refname`).
2. On `{integration}`, clean tree, level with the remote; the gate status of its tip on GitHub
   (`gate.statusContext` in `.claude/workflow.json`, `local-gate` by default) is success (read it,
   never run the gate again here).
3. The secrets the workflow names exist (`gh secret list`): names only, never values.

## 2. Prepare the version

1. Set the version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json` (all
   three the same), and let `cargo` update `Cargo.lock` (`cargo check --locked` fails until it is).
2. Write the release notes (`CHANGELOG.md`, newest first): what changed for the user, not commit
   titles.
3. Commit through the normal flow (a PR into `{integration}`, gate, review, merge), then tag the
   merged commit `app-v<version>` and push the tag: the push starts the workflow.

## 3. The workflow

Every action is pinned by commit SHA, with the tag or branch it matches in a comment: a tag can
move, a SHA cannot. Bump one only to a SHA you checked against the action's release, and update the
comment. The steps follow the example in the `tauri-action` README.

```yaml
name: release
on:
  push:
    tags: ['app-v*']
  workflow_dispatch:

jobs:
  release:
    permissions:
      contents: write
    strategy:
      fail-fast: false
      matrix:
        include:
          - platform: macos-latest
            args: '--target aarch64-apple-darwin'
          - platform: macos-latest
            args: '--target x86_64-apple-darwin'
          - platform: ubuntu-22.04
            args: ''
          - platform: windows-latest
            args: ''
    runs-on: ${{ matrix.platform }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: lts/*
      # Pinned to a commit of its master branch, so the toolchain is named here.
      - uses: dtolnay/rust-toolchain@d915a31d3cb64096b97269d1c7dd6373c82e7d31 # master, 2026-12-10
        with:
          toolchain: stable
          targets: ${{ matrix.platform == 'macos-latest' && 'aarch64-apple-darwin,x86_64-apple-darwin' || '' }}
      - name: Linux packages
        if: matrix.platform == 'ubuntu-22.04'
        run: |
          sudo apt-get update
          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf xdg-utils
      - name: Frontend dependencies
        run: npm ci # the project's package manager and its lock file
      - uses: tauri-apps/tauri-action@1deb371b0cd8bd54025b384f1cd735e725c4060f # action-v1.0.0
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
        with:
          tagName: app-v__VERSION__
          releaseName: 'App v__VERSION__'
          releaseBody: 'See CHANGELOG.md.'
          releaseDraft: true
          prerelease: false
          args: ${{ matrix.args }}
```

The macOS signing and notarization secrets (`APPLE_CERTIFICATE`, `APPLE_ID` and the others the
Tauri macOS signing guide lists) and the Windows signing setup go into `env` the same way, as
secrets only.

## 4. Check the draft

When every job is green (`gh run watch`, `gh run view <id> --json jobs`): the draft release holds a
bundle for each OS of the matrix and, with the updater on, `latest.json` listing every platform.
Report what is there and what is missing; the user publishes it. A failed job: report its log
lines; never rerun with changed secrets or settings.

## 5. Report

```
Version: <version>   Tag: app-v<version>   Run: <url>
Draft release: <url>   Bundles: <OS list>   latest.json: <ok | missing platforms>
Next: the user reads and publishes the draft.
```
