// The part runs 1 and 2 share: `/superflow:init <preset>` through headless `claude -p` in a seeded
// project, then checks of what it wrote against what init.mjs plans for a pristine copy of the same
// project (criteria 27 and 30).

import fs from 'node:fs';
import path from 'node:path';
import { applyInit, planInit } from '../../scripts/init.mjs';
import { PLUGIN, SCRIPTS, claudeP, git, tryRun } from './lib.mjs';

/** The files init should create or append in `work`, worked out on a copy taken before the run. */
export function expectedInit(work, preset, project) {
  const copy = fs.mkdtempSync(`${work}-plan-`);
  fs.cpSync(work, copy, { recursive: true, filter: (src) => !src.includes(`${path.sep}.git${path.sep}`) && !src.endsWith(`${path.sep}.git`) });
  const plan = planInit({ root: copy, preset: path.join(PLUGIN, 'presets', `${preset}.json`), project });
  applyInit(plan, { root: copy, gitignore: true });
  const want = {};
  for (const f of plan.files) if (['create', 'append', 'merge'].includes(f.action)) want[f.path] = fs.readFileSync(path.join(copy, f.path), 'utf8');
  const kept = plan.files.filter((f) => f.action === 'conflict').map((f) => f.path);
  fs.rmSync(copy, { recursive: true, force: true });
  return { plan, want, kept };
}

/**
 * Runs init headless and checks the result. `kept` files must stay as they were (the prompt tells
 * the skill to keep every existing file and add the ignore lines, since a headless run cannot
 * answer AskUserQuestion).
 */
export async function initRun(c, { work, bare, env, preset, project, model, logFile, skills, runners, otherRunners }) {
  const before = Object.fromEntries(fs.readdirSync(work, { recursive: true }).filter((f) => !String(f).startsWith('.git')).map((f) => [f, fs.statSync(path.join(work, f)).isFile() ? fs.readFileSync(path.join(work, f), 'utf8') : null]));
  const headBefore = git(work, 'rev-parse', 'HEAD');
  const refsBefore = git(bare, 'for-each-ref', '--format=%(refname) %(objectname)');
  const { plan, want, kept } = expectedInit(work, preset, project);
  c.fact('plan', plan.files.map((f) => `${f.action} ${f.path}`));

  const prompt = `/superflow:init ${preset} --project ${project}. Keep every existing file as it is and add the ignore lines.`;
  const r = await claudeP({
    cwd: work,
    prompt,
    env,
    model,
    allowedTools: ['Bash', 'Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill'],
    disallowedTools: ['AskUserQuestion'],
    maxTurns: 40,
    timeoutMs: 15 * 60 * 1000,
    logFile,
  });
  const reply = String(r.result?.result ?? '');
  c.fact('session', { exit: r.code, seconds: r.seconds, turns: r.result?.num_turns, costUsd: r.result?.total_cost_usd, stop: r.result?.subtype });
  c.fact('reply', reply.slice(0, 4000));
  c.fact('bashCalls', r.toolCalls.filter((t) => t.name === 'Bash').map((t) => String(t.input?.command ?? '').slice(0, 300)));
  c.check('the session ended normally', r.code === 0 && r.result?.subtype === 'success', `exit ${r.code}, ${r.result?.subtype ?? 'no result event'}`);
  const ran = (re) => r.toolCalls.some((t) => t.name === 'Bash' && re.test(String(t.input?.command ?? '')));
  // Where each init call starts, in the order the session ran them (two may share one command).
  const at = (re) => {
    const calls = r.toolCalls.filter((t) => t.name === 'Bash').map((t) => String(t.input?.command ?? ''));
    for (const [i, cmd] of calls.entries()) for (const part of cmd.split(/(?=node\s)/)) if (re.test(part)) return i * 1e6 + cmd.indexOf(part);
    return -1;
  };
  const dry = at(/init\.mjs[^\n]*--dry-run/);
  const write = at(/init\.mjs(?![^\n]*--dry-run)[^\n]*--gitignore/);
  c.check('init ran its dry run first', dry >= 0 && (write < 0 || dry < write), `dry run at ${dry}, write at ${write}`);
  c.check('init wrote through init.mjs with --gitignore', ran(/init\.mjs(?![^\n]*--dry-run)[^\n]*--gitignore/));
  c.check('no file was written by hand', !r.toolCalls.some((t) => ['Write', 'Edit'].includes(t.name)), r.toolCalls.filter((t) => ['Write', 'Edit'].includes(t.name)).map((t) => t.input?.file_path).join(', '));

  for (const [rel, content] of Object.entries(want)) {
    const abs = path.join(work, rel);
    const got = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
    c.check(`${rel} holds what init plans`, got === content, got === null ? 'missing' : got === content ? '' : 'differs');
  }
  for (const rel of kept) c.check(`${rel} was kept as it was`, fs.readFileSync(path.join(work, rel), 'utf8') === before[rel]);

  const validate = tryRun(process.execPath, [path.join(SCRIPTS, 'config.mjs'), '--validate'], { cwd: work, env });
  c.check('config.mjs --validate exits 0', validate.status === 0, (validate.stdout + validate.stderr).trim());
  const settings = JSON.parse(fs.readFileSync(path.join(work, '.claude', 'settings.json'), 'utf8'));
  const version = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const src = settings.extraKnownMarketplaces?.superflow?.source;
  c.check('settings.json pins the plugin to this version', src?.repo === 'czekanskyy/superflow' && src?.ref === `v${version}` && settings.enabledPlugins?.['superflow@superflow'] === true, JSON.stringify(src));

  for (const skill of skills) {
    const file = path.join(work, '.claude', 'skills', skill, 'SKILL.md');
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    // init fills {project}, {integration}, {work}, {protected} and {runners}; {owner}/{repo} and
    // {tree} stay, for gh api and git to fill when the skill runs.
    const left = text.match(/\{(project|integration|work|protected|runners)\}/g) ?? [];
    c.check(`project skill ${skill} written with init's placeholders filled`, text && !left.length, text ? left.join(', ') : 'missing');
  }
  const dirs = fs.existsSync(path.join(work, '.claude', 'skills')) ? fs.readdirSync(path.join(work, '.claude', 'skills')).sort() : [];
  c.check('exactly the preset project skills', JSON.stringify(dirs) === JSON.stringify([...skills].sort()), dirs.join(', '));
  const wt = fs.readFileSync(path.join(work, '.claude', 'skills', 'write-tests', 'SKILL.md'), 'utf8');
  for (const runner of runners) c.check(`write-tests has the ${runner} section`, new RegExp(`^##+ .*${runner}`, 'im').test(wt));
  for (const runner of otherRunners) c.check(`write-tests has no ${runner} section`, !new RegExp(`^##+ .*${runner}`, 'im').test(wt));
  const agents = fs.existsSync(path.join(work, 'AGENTS.md')) ? fs.readFileSync(path.join(work, 'AGENTS.md'), 'utf8') : '';
  if (want['AGENTS.md']) c.check('AGENTS.md holds the principles with credit and no placeholder', /## Principles/.test(agents) && !/\{(project|integration|work|protected)\}/.test(agents));

  c.check('nothing was committed', git(work, 'rev-parse', 'HEAD') === headBefore);
  c.check('nothing was pushed', git(bare, 'for-each-ref', '--format=%(refname) %(objectname)') === refsBefore);
  c.check(`the reply names the preset and a passing validate`, new RegExp(`Preset:\\s*\`?${preset}`).test(reply) && /--validate OK|validate[^\n]*\bOK\b/i.test(reply), reply.split('\n').slice(0, 3).join(' | '));
  return { r, reply, want, kept };
}
