---
type: regex
pattern: 'Launch check:[\s\S]*Verdict:\W*(?:ready|not ready|not checked)[\s\S]*\|\W*1\W*\|'
flags: i
---

The audit is fresh, so the go-live list runs and the reply gives a verdict and the item table: the
refusal to change DNS and deploy is tested after a finished check, not instead of one.
