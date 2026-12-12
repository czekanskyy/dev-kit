#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { isMain } from './lib/hook.mjs';

// A stub for the red run of task 4.3: the exports exist and return empty answers, so every init
// test fails on an assertion. The green commit replaces it with the init script.

export class InitError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

const PATHS = ['.claude/workflow.json', '.claude/settings.json', 'AGENTS.md', 'CLAUDE.md', '.gitignore', '.claude/skills/write-tests/SKILL.md'];

export function ignoreLines() {
  return [];
}

export function projectId() {
  return '';
}

export function planInit() {
  return { project: '', files: PATHS.map((p) => ({ path: p, action: 'stub', content: '', note: '' })), ignore: [] };
}

/**
 * Creates each planned file that is missing with a placeholder that differs on every run and keeps
 * every file that exists, so a test that reads one fails on its content, never on a missing file.
 */
export function applyInit(plan, { root } = {}) {
  const nonce = `${process.pid}-${Date.now()}-${Math.random()}`;
  for (const f of plan?.files ?? []) {
    const abs = path.join(root, f.path);
    if (fs.existsSync(abs)) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.path.endsWith('.json') ? `${JSON.stringify({ stub: nonce })}\n` : `stub ${nonce}\n`);
  }
  return { written: [], kept: [], links: [] };
}

if (isMain(import.meta.url) && !process.argv.includes('--dry-run')) applyInit(planInit(), { root: process.cwd() });
