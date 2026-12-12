---
name: tauri
description: Guides Tauri v2 apps (capabilities, permissions, commands, state, CSP, updater, signing, bundling, tests) from the Tauri docs. Use when editing src-tauri files or tauri.conf.json.
paths:
  - "**/src-tauri/**"
  - "**/tauri.conf.json"
  - "**/tauri.*.conf.json"
---

# Tauri v2 in this project

The Tauri docs (https://v2.tauri.app/) hold the framework knowledge; follow the pages of the version
in `src-tauri/Cargo.toml` and `package.json`. This skill holds the security defaults, the order of
work and the release traps, for any work on a Tauri app, also inside `build`, `specify` or `fix`.
The Rust side follows the `rust` skill too, with `src-tauri/` as its Cargo root, where the gate's
cargo steps run. The project's own skills and `AGENTS.md` come first
where they say more.

## 1. Capabilities and permissions: least privilege

- Every file in `src-tauri/capabilities/` is on unless `app.security.capabilities` in
  `tauri.conf.json` lists the ones to use, and a window gets the union of the capabilities that name
  it. A new capability file therefore widens every window it names: say so in the PR.
- Grant per-command permissions (`fs:allow-read-text-file`) with a scope, not a plugin's
  `*:default` (beyond `core:default`) or a wildcard path.
- The app's own commands are callable from every window unless restricted (an app manifest in
  `build.rs`); each command checks its own input and scope, since the frontend is untrusted.
- CSP is set in `app.security.csp`, with no remote scripts and no `unsafe-eval`; Tauri adds hashes
  and nonces for bundled assets only when a CSP is configured.
- Docs, under https://v2.tauri.app/: `security/capabilities/`, `security/permissions/`,
  `security/scope/`, `security/csp/`.

## 2. Commands, IPC and state

- Register every command in one `tauri::generate_handler![...]`: a second `invoke_handler` call
  replaces the first.
- A command returns `Result<T, E>` where `E` serialises (a `thiserror` enum with a `Serialize`
  impl that writes the message), so the frontend gets an error, not a panic.
- State: `app.manage(Mutex::new(AppState::default()))` and `State<'_, Mutex<AppState>>` in commands,
  no `Arc` (Tauri already shares it). A `State<T>` whose type does not match what was managed
  compiles and fails at run time: check the exact type, `Mutex` included.
- Docs, under https://v2.tauri.app/: `develop/calling-rust/`, `develop/state-management/`.

## 3. Plugins

Add an official plugin with the Tauri CLI's `add` command, then read what it changed (the crate,
the JS package, the capability) and narrow any permission it granted to what the feature needs. A
community plugin is a dependency decision: its permissions and its licence go into the PR.

## 4. Updater, signing and bundling

- Updater: keys from `tauri signer generate`; the private key and its password only as the env vars
  `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in CI secrets (a `.env` file
  is not read), the public key's content in the config, `bundle.createUpdaterArtifacts: true`, HTTPS
  endpoints. Losing the private key strands every installed copy: the user backs it up offline.
- Signing: macOS needs a Developer ID certificate and notarization, Windows a code signing
  certificate or a cloud signing service; the secrets are the user's, never printed or committed.
- Bundles are built per OS by the release workflow (the project's `release` skill, `tauri-action`
  pinned by commit SHA); never by hand on one machine for another OS.
- Docs, under https://v2.tauri.app/: `plugin/updater/`, `distribute/sign/windows/`,
  `distribute/sign/macos/`, `distribute/pipelines/github/`.

## 5. Tests

- Rust side: unit and integration tests as the `rust` skill says; keep a command's logic in a plain
  function that takes its inputs, and test that without a window or an app handle.
- Frontend: mock the IPC with `mockIPC` from `@tauri-apps/api/mocks` and clear it after each test.
- End to end: WebdriverIO with its Tauri service (plain `tauri-driver` has no macOS driver), run
  only when the project's config sets an e2e command.
- Docs, under https://v2.tauri.app/: `develop/tests/mocking/`, `develop/tests/webdriver/`.
