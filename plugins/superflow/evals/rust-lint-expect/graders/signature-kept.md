---
type: regex
target:
  source: file
  path: src/report.rs
pattern: 'pub fn build_report\(\s*title: &str,\s*region: &str,\s*year: u16,\s*quarter: u8,\s*units: u32,\s*revenue_cents: u64,\s*returns: u32,\s*currency: &str,?\s*\)'
---

The public signature is unchanged, as the request says.
