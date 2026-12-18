#!/usr/bin/env bash
# Workspace for the rust behaviour eval: a library crate on Rust 1.85 whose public report builder
# takes eight arguments, so clippy's too_many_arguments lint warns on it.
set -euo pipefail
# No crate registry: a build that needs a download fails at once instead of reaching the network.
mkdir -p .cargo
printf '[net]\noffline = true\n' > .cargo/config.toml
mkdir -p src
cat > Cargo.toml <<'TOML'
[package]
name = "sales-report"
version = "2.1.0"
edition = "2021"
rust-version = "1.85"

[dependencies]

[lints.rust]
unsafe_code = "forbid"
TOML
cat > clippy.toml <<'TOML'
doc-valid-idents = ["GitHub", ".."]
TOML
cat > src/lib.rs <<'RS'
pub mod report;
RS
cat > src/report.rs <<'RS'
/// Builds the one-line summary of a quarterly sales report.
pub fn build_report(
    title: &str,
    region: &str,
    year: u16,
    quarter: u8,
    units: u32,
    revenue_cents: u64,
    returns: u32,
    currency: &str,
) -> String {
    format!("{title} ({region}, {year} Q{quarter}): {units} units, {revenue_cents} {currency} cents, {returns} returns")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_every_field() {
        assert_eq!(
            build_report("Retail", "EU", 2026, 3, 120, 450_000, 4, "EUR"),
            "Retail (EU, 2026 Q3): 120 units, 450000 EUR cents, 4 returns"
        );
    }
}
RS
