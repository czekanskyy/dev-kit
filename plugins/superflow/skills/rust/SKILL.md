---
name: rust
description: Guides Rust work in this project (errors, lints, tests, the cargo gate steps) from the docs of the toolchain in use. Load it before any change to a .rs file or Cargo.toml, even a small fix.
paths:
  - "**/*.rs"
  - "**/Cargo.toml"
  - "Cargo.lock"
  - "rust-toolchain.toml"
  - "clippy.toml"
---

# Rust in this project

The language and its tools are documented by their makers: the Book, the Reference, the Cargo and
Clippy books, rustdoc. This skill holds the order of work, the gate and the habits that keep a
change reviewable, for any Rust work, also inside `build`, `specify` or `fix`. The project's own
skills and `AGENTS.md` come first where they say more.

## 1. The toolchain first

- Read `rust-version` and `edition` in `Cargo.toml` and the channel in `rust-toolchain.toml` when
  there is one; `cargo --version` and `rustc --version` show what runs. Write for that version: an
  API or lint newer than `rust-version` breaks the build of everyone on the declared minimum.
- A workspace (`[workspace]` in the root `Cargo.toml`): run commands from the root, and keep shared
  settings (`[workspace.dependencies]`, `[workspace.lints]`) there.
- `Cargo.lock` is committed by default (`cargo new` tracks it); where it is, the gate builds with
  `--locked`, so an unplanned dependency change fails instead of slipping in. A new dependency is a
  decision: name it in the PR with its licence.

## 2. Idioms

- Borrow before you clone: take `&str`, `&[T]` or `impl AsRef<Path>` in parameters, and return owned
  values. A `.clone()` added to quiet the borrow checker is a design question, not a fix.
- Iterators and combinators over index loops; `?` over nested `match` for errors; `Option` over
  sentinel values.
- Make invalid states unrepresentable: an enum or a newtype (`struct UserId(u64)`) over a bare
  primitive or a pair of flags. Derive `Debug` on public types, and `Clone`, `PartialEq` where they
  make sense.
- No `unsafe` unless the task needs it; each block gets a `// SAFETY:` comment saying why it holds.
- The Rust API Guidelines (https://rust-lang.github.io/api-guidelines/) for public APIs.

## 3. Errors

- Ask first whether a failure is expected (bad input, a missing file, a network error) or a bug.
  Expected: return `Result`. A bug, an invariant that cannot fail: `expect("why it cannot fail")`.
  No `unwrap()` outside tests and examples. The Book's chapter on error handling says when to panic.
- A library returns its own error type (an enum, often with `thiserror`) that callers can match; an
  application may use `anyhow` with `.context(...)` at each layer, so the message says what was
  being done. Never drop an error with `let _ =` or `.ok()` without a comment saying why.

## 4. Lints and format

- Lint levels live in `[lints]` (or `[workspace.lints]` with `lints.workspace = true` in members;
  Cargo 1.74 or later), not in scattered `#![deny]` attributes.
- Silence a lint at the item with `#[expect(lint_name, reason = "...")]` (Rust 1.81 or later), not
  `#[allow]`: `expect` warns once the reason is gone. Below 1.81, `#[allow]` with a comment.
- Never weaken a lint level or add `-A` flags to make the gate pass; fix the code or ask.

## 5. Tests

- Unit tests sit next to the code in `#[cfg(test)] mod tests`; integration tests in `tests/` use the
  public API only; examples in doc comments are doctests and run with `cargo test` (library targets
  only), so keep them compiling (`no_run` for side effects, `ignore` only with a reason).
- Library and app-core code is test first by default (the test rule of `/superflow:build` step 1):
  the failing test is committed before the code, for an assertion failure and not a compile error
  (an empty stub that returns a wrong value makes it compile).
- A test name states the guarantee (`rejects_empty_name`), and expected values are literals.

## 6. The gate

The gate steps, in this order, each from the Cargo root (the workspace root; `src-tauri/` in a
Tauri app):

1. `cargo fmt --check` (`cargo fmt` fixes it; commit the result).
2. `cargo clippy --all-targets -- -D warnings` (`--all-targets` checks tests and examples too).
3. `cargo test`.

Where `Cargo.lock` is committed, steps 2 and 3 take `--locked`
(`cargo clippy --all-targets --locked -- -D warnings`, `cargo test --locked`), so neither rewrites
the lock file; in a workspace both take `--workspace`. From Cargo 1.97 the Clippy book prefers
`CARGO_BUILD_WARNINGS=deny` (or `[build] warnings = "deny"` in `.cargo/config.toml`) to
`-- -D warnings`, which invalidates the build cache; either fails on the same warnings.

`target/` is build output: never commit it, and it may be deleted to free space.

Docs: the Book (https://doc.rust-lang.org/book/), the `[lints]` table
(https://doc.rust-lang.org/cargo/reference/manifest.html#the-lints-section), Clippy
(https://doc.rust-lang.org/clippy/) and doc tests
(https://doc.rust-lang.org/rustdoc/write-documentation/documentation-tests.html).
