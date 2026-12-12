### node:test

- Files `tests/**/*.test.mjs` (or next to the code as the project does), run with `node --test`;
  `import { describe, test } from 'node:test'` and `import assert from 'node:assert/strict'`.
- One behaviour per `test`; `describe` groups by unit. `assert.equal` and `assert.deepEqual` with
  literals; `assert.throws` and `assert.rejects` with the error's class or message pattern.
- Temporary folders from `fs.mkdtempSync(path.join(os.tmpdir(), '<project>-'))`, removed in an
  `after` hook; never the repository's own folders.
- Docs: https://nodejs.org/api/test.html
