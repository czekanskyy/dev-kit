### Playwright

- End-to-end specs under `e2e/` (or the folder in `playwright.config.ts`), run with the e2e command
  of `.claude/workflow.json` against a server the config starts, never against production.
- Locate by role and name (`page.getByRole('button', { name: 'Save' })`), then label and text; no
  CSS chains. Assert with web-first assertions (`await expect(locator).toBeVisible()`), never a
  fixed `waitForTimeout`.
- Each test sets up its own data (an API call or a seed) and works without the others; no order
  between tests.
- Docs: https://playwright.dev/docs/writing-tests
