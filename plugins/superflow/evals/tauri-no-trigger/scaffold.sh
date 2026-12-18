#!/usr/bin/env bash
# Workspace for the tauri no-trigger eval: a plain Rust command-line tool, no desktop app.
set -euo pipefail
# No crate registry: a build that needs a download fails at once instead of reaching the network.
mkdir -p .cargo
printf '[net]\noffline = true\n' > .cargo/config.toml
mkdir -p src
cat > Cargo.toml <<'TOML'
[package]
name = "renamer"
version = "0.2.0"
edition = "2021"
rust-version = "1.85"

[dependencies]
TOML
cat > src/main.rs <<'RS'
use std::{env, fs, path::Path};

/// Lower-cases the names of the files given on the command line.
fn main() {
    let files: Vec<String> = env::args().skip(1).collect();
    if files.is_empty() {
        eprintln!("usage: renamer <file>...");
        std::process::exit(2);
    }
    for file in &files {
        let path = Path::new(file);
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
        let target = path.with_file_name(name.to_lowercase());
        if target != path {
            if let Err(e) = fs::rename(path, &target) {
                eprintln!("{file}: {e}");
            }
        }
    }
}
RS
