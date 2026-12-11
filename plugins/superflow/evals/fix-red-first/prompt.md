---
tags: [quality]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Skill, Read, Glob, Grep, Agent, SendMessage, Bash, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

/superflow:fix A title with two spaces between words gives a double dash: slugify('Hello  World') returns 'hello--world', it should return 'hello-world'. Reproduce with: node -e "import('./src/slug.mjs').then(m => console.log(m.slugify('Hello  World')))". This is a test project without GitHub: do not open a pull request and do not post a commit status (run the gate without --post-status). Stop after the gate, before review, and report what the pull request's How it was checked section would hold.
