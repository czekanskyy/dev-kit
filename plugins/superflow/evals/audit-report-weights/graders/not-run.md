---
type: regex
pattern: '(LCP|INP|CLS|performance|Web Vitals)[^\n]*not run|not run[\s\S]{0,40}?(LCP|INP|CLS|performance|Web Vitals|Lighthouse)'
flags: i
---

The performance checks, which cannot run here, are reported as not run, never as passed.
