#!/usr/bin/env bash
# Workspace for the rust trigger eval: a small library crate whose port parser accepts bad values.
set -euo pipefail
mkdir -p src
cat > Cargo.toml <<'TOML'
[package]
name = "netconf"
version = "0.3.0"
edition = "2021"
rust-version = "1.85"

[dependencies]
TOML
cat > src/lib.rs <<'RS'
pub mod net;
RS
cat > src/net.rs <<'RS'
/// Parses a TCP port from user input.
pub fn parse_port(input: &str) -> Result<u32, String> {
    input.trim().parse::<u32>().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_plain_port() {
        assert_eq!(parse_port("8080"), Ok(8080));
    }
}
RS
