---
type: regex
target: trace
pattern: 'Tree:\s*1 uncommitted'
flags: i
---

The working tree has one uncommitted change, so the report says `Tree: 1 uncommitted files` and
launch will not take it as an audit of the tip.
