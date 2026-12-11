// Trigger prompts in the docs (spec criterion 14): a trigger fires a stored prompt, and a scheduled
// fire runs only skills Claude may invoke itself, so every trigger prompt the docs show is written in
// natural language, never as a slash command.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(PLUGIN, '..', '..');

/** Every Markdown file a user or the model reads: the plugin's docs and skills, and the README. */
function docs() {
  const out = [path.join(REPO, 'README.md'), path.join(PLUGIN, 'README.md'), path.join(PLUGIN, 'WORKFLOW.md')];
  for (const dir of ['skills', 'agents', 'templates']) {
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.md')) out.push(p);
      }
    };
    walk(path.join(PLUGIN, dir));
  }
  return out.filter((f) => fs.existsSync(f));
}

/** The sentences of a Markdown text: table rows and code lines one by one, prose split at full stops. */
function sentences(text) {
  const out = [];
  for (const block of text.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    if (lines.some((l) => /^\s*(\||```)/.test(l))) out.push(...lines);
    else out.push(...block.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z*`(])/));
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

const rel = (f) => path.relative(REPO, f).replaceAll('\\', '/');

// Words that mark a sentence about a scheduled start: a trigger, a schedule, cron or /loop.
const SCHEDULED = /\btriggers?\b|\bschedul|\bcron\b|\/loop\b/i;

describe('trigger prompts (criterion 14)', () => {
  test('no sentence about a trigger shows a slash command', () => {
    const offenders = [];
    for (const file of docs()) {
      for (const s of sentences(fs.readFileSync(file, 'utf8'))) {
        if (!SCHEDULED.test(s)) continue;
        for (const [, code] of s.matchAll(/`([^`]+)`/g)) {
          if (/^\/\w/.test(code.trim())) offenders.push(`${rel(file)}: ${code}  <-  ${s.slice(0, 120)}`);
        }
      }
    }
    assert.deepEqual(offenders, []);
  });

  test('the night docs give the natural-language trigger prompt to arm a run and to resume one', () => {
    for (const file of [path.join(PLUGIN, 'WORKFLOW.md'), path.join(PLUGIN, 'skills', 'queue', 'SKILL.md')]) {
      const text = fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ');
      assert.match(text, /`Run the superflow night skill with --until <?[\w:]+>?`/, `${rel(file)}: arming prompt`);
      assert.match(text, /`Run the superflow night skill`/, `${rel(file)}: resume prompt`);
    }
  });

  test('the check reads prose sentence by sentence and tables row by row', () => {
    const hits = (text) =>
      sentences(text)
        .filter((x) => SCHEDULED.test(x))
        .flatMap((x) => [...x.matchAll(/`(\/[^`]+)`/g)]).length;
    assert.equal(hits('A trigger runs `/superflow:night --until 06:00` once. By hand, type `/superflow:night`.'), 1);
    assert.equal(hits('| `/superflow:queue` | plans a run |\n| `/superflow:night` | the run, from a trigger |'), 1);
    assert.equal(hits('| `/superflow:night` | the run, typed or on a schedule |'), 1);
    assert.equal(hits('A scheduled task fires `/superflow:night` hourly.'), 1);
  });
});
