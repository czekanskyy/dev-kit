### cargo test

- Unit tests in `#[cfg(test)] mod tests` next to the code; integration tests in `tests/` through the
  public API; examples in doc comments run as doctests.
- `assert_eq!(actual, literal)` with a message when the reason is not obvious;
  `#[should_panic(expected = "...")]` only for a documented panic, else test the `Err` value.
- Temporary files through `std::env::temp_dir()` or the `tempfile` crate when the project has it.
- Run with `cargo test` (`--workspace` in a workspace, `--locked` where `Cargo.lock` is committed).
- Docs: https://doc.rust-lang.org/book/ch11-00-testing.html
