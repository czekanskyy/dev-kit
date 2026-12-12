### Vitest

- Files `*.test.ts` next to the code or under `tests/`, run with the project's test script
  (`vitest run` in the gate, never watch mode there).
- `expect(value).toBe(literal)` for primitives, `toEqual` for objects, `toMatchObject` or
  `expect.any(String)` for output that is not ours; `await expect(promise).rejects.toThrow(...)`.
- Mocks only at the boundary (network, clock, file system): `vi.mock` for a module,
  `vi.useFakeTimers()` for time, restored in `afterEach` (`vi.useRealTimers()`, `vi.restoreAllMocks()`).
- Docs: https://vitest.dev/guide/
