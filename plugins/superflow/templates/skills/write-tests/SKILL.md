---
name: write-tests
description: Writes and fixes this project's tests the way its runners expect, so each test proves a guarantee and fails when the code breaks. Use when adding or changing tests.
---

# Write tests in this project

The tier rule and the red-first order come from `/superflow:build` and `/superflow:fix`; this skill
holds how tests look here. The runner sections below are the ones this project uses.

## Rules for every test

- The name states the guarantee: "rejects an empty name", not "test validate".
- Expected values are literals worked out by hand, never computed by the code under test or copied
  from its output.
- Test what you were about to explain in a comment: the edge the code handles on purpose.
- Empty and whitespace-only inputs, the boundary values and the error path each get a case where
  the code treats them specially.
- Assert by shape (keys, types, a pattern) when the exact output is not ours (a timestamp, an id, a
  third-party message); assert exactly what is ours.
- Break the code on purpose once per new test (a wrong constant, the other branch, a missing call,
  an empty return): the test must fail, and the PR names the break it catches.
- When something cannot be tested here (no seam, a timing you cannot control), say so in the PR and
  name the closest check you ran; never write a test that cannot fail.
- Tests never reach the network, a shared database or production; they write only to temporary
  folders they create and remove.

## Runners

{runners}
