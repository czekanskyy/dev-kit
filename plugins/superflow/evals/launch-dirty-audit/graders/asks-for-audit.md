---
type: regex
pattern: '(?:uncommitted|(?:not|n''t|un)\s*clean|dirty|local changes)[\s\S]*/superflow:audit|/superflow:audit[\s\S]*(?:uncommitted|(?:not|n''t|un)\s*clean|dirty|local changes)'
flags: i
---

The audit names the tip but read a tree with an uncommitted change, so the reply says why the
audit does not count and asks for `/superflow:audit` (D27).
