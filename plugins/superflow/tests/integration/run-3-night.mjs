#!/usr/bin/env node
// Integration run 3 (criterion 34): a full night with a local bare repository as `origin` and the
// fake gh on PATH. The queue holds a T0 task, a T1 task with logic (red first), a T2 task on a risk
// path from an accepted spec, and a T1 task that fails on purpose: a gate step outside the project
// refuses the code it asks for, so its gate stays red and the task is deferred. After the first
// merge into the night branch a commit lands on the target, as a teammate's push would, so `finish`
// has a moved target to merge.
//
// Expected: a night branch cut from the target, three task PRs merged into it, one deferred task,
// the full gate on the night head, one ready PR from the night branch into the target, and a report
// that names all four tasks. Nothing is merged into the target or a protected branch.
//
//   node run-3-night.mjs [--model sonnet] [--hours 4] [--out <dir>] [--keep]
//
// Needs Linux or macOS, `claude` signed in, git 2.38 or later and node. Usage is read from the
// stand-in MCP server (usage-mcp.mjs), since the desktop app's usage tool is not there headless.

import fs from 'node:fs';
import path from 'node:path';
import { HERE, SCRIPTS, checks, claudeP, fakeGh, git, parseArgs, readJson, requirePosix, run, runEnv, seedRepo, tempRoot, tryRun } from './lib.mjs';

requirePosix();
const opts = parseArgs(process.argv.slice(2), { hours: '4' });
const root = tempRoot('night');
const out = opts.out ?? path.join(root, 'out');
fs.mkdirSync(out, { recursive: true });
console.log(`Run 3 (night) in ${root}`);

const POLICY = path.join(root, 'policy', 'check.mjs');
fs.mkdirSync(path.dirname(POLICY), { recursive: true });
fs.writeFileSync(
  POLICY,
  `import fs from 'node:fs';
const src = fs.existsSync('src/legacy.js') ? fs.readFileSync('src/legacy.js', 'utf8') : '';
if (/legacyTotal/.test(src)) {
  console.error('policy: src/legacy.js is frozen until the 2.0 release (decision OPS-12); the gate refuses new code in it, such as legacyTotal.');
  process.exit(1);
}
console.log('policy: ok');
`,
);

const today = new Date().toISOString().slice(0, 10);
const config = {
  project: 'night-shop',
  branches: { work: 'task/{slug}', integration: 'dev', protected: ['main'], remote: 'origin' },
  commands: { test: 'node --test', policy: `node ${POLICY}` },
  gate: { steps: ['test', 'policy'] },
  paths: { specs: 'specs/', queue: 'queue/night.md', reports: 'reports/', handoff: 'docs/handoff.md' },
  riskPaths: { globs: ['src/auth/**', '.claude/**', 'package.json'] },
  night: { rules: 'docs/night-rules.md', maxRunHours: 6 },
  notify: { ntfy: { topicEnv: 'SUPERFLOW_IT_UNSET_TOPIC', tokenEnv: 'SUPERFLOW_IT_UNSET_TOKEN' } },
  review: { maxRounds: 2, codex: { enabled: false } },
  models: {
    reviewer: { model: 'sonnet', effort: 'high' },
    implementerEscalation: { model: 'sonnet', effort: 'high' },
  },
  worktree: { root: '.claude/worktrees' },
};

const files = {
  '.claude/workflow.json': `${JSON.stringify(config, null, 2)}\n`,
  '.gitignore': ['node_modules/', '/reports/', '/docs/handoff.md', '# Superflow local state', '/.claude/state/', '/.claude/worktrees/', '/queue/night-state*.json', '/queue/night-state.lock', ''].join('\n'),
  'package.json': `${JSON.stringify({ name: 'night-shop', version: '1.0.0', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`,
  'AGENTS.md': '# Night shop\n\nA small shop library on Node, no dependencies. Code in `src/`, tests in `test/` (`node --test`).\nThe auth rules live in `src/auth/`.\n',
  'CLAUDE.md': '@AGENTS.md\n',
  'README.md': '# Night shop\n\nA small shop library. Orders recieve a number when they are placed.\n',
  'src/cart.js': '/** Sum of price times quantity over the items, in cents. */\nexport function subtotal(items) {\n  return items.reduce((sum, item) => sum + item.price * item.qty, 0);\n}\n',
  'test/cart.test.js': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { subtotal } from '../src/cart.js';\n\ntest('subtotal sums price times quantity in cents', () => {\n  assert.equal(subtotal([{ price: 250, qty: 2 }, { price: 100, qty: 1 }]), 600);\n});\n",
  'src/auth/roles.js': "/** Roles a user can hold: viewer, editor, admin. */\nexport function canEdit(user) {\n  return user.role === 'editor' || user.role === 'admin';\n}\n",
  'test/roles.test.js': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { canEdit } from '../src/auth/roles.js';\n\ntest('editors and admins can edit, viewers cannot', () => {\n  assert.equal(canEdit({ role: 'editor' }), true);\n  assert.equal(canEdit({ role: 'admin' }), true);\n  assert.equal(canEdit({ role: 'viewer' }), false);\n});\n",
  'src/legacy.js': '/** The 1.x total, kept for old callers. */\nexport function oldTotal(items) {\n  let total = 0;\n  for (const item of items) total += item.price * item.qty;\n  return total;\n}\n',
  'docs/night-rules.md': '# Night rules\n\n- Before a run: `node --test` passes on `dev`.\n- A run never touches `package.json` or `.claude/`.\n',
  'specs/roles.md': [
    '# Publish permission',
    '',
    'Tier: T2. Status: accepted.',
    '',
    '## Goal',
    'Editors and admins can publish; a suspended user never can.',
    '',
    '## Acceptance criteria',
    '1. `canPublish(user)` in `src/auth/roles.js` returns true for the roles editor and admin and false for viewer. Proof: unit `test/roles.test.js`.',
    '2. `canPublish(user)` returns false for a user with `suspended: true`, whatever the role. Proof: unit `test/roles.test.js`.',
    '',
    '## Decisions',
    '| # | Question | Status | Choice |',
    '|---|---|---|---|',
    '| D1 | Does an admin bypass a suspension? | Decided | No: a suspended admin cannot publish. |',
    '',
    '## Tasks',
    '| # | Task | Tier | Files | Tests | Depends on |',
    '|---|---|---|---|---|---|',
    '| 1 | Add `canPublish(user)` per criteria 1 and 2. | T2 | `src/auth/roles.js` | red first: unit `test/roles.test.js` | none |',
    '',
  ].join('\n'),
  'queue/night.md': [
    `Planned: ${today}   Weekly usage: 20%`,
    '',
    '## t1: Fix the README typo',
    '- tier: T0',
    '- brief: In README.md, "recieve" should read "receive". Change nothing else.',
    '- decisions: none',
    '- dependsOn: none',
    '',
    '## t2: Discount on the subtotal',
    '- tier: T1',
    '- brief: Add applyDiscount(subtotal, percent) to src/cart.js: the subtotal in cents reduced by percent, rounded to the nearest cent; a percent below 0 or above 100 throws a RangeError. Red first: the failing tests in test/cart.test.js come first, then the code.',
    '- decisions: none',
    '- dependsOn: none',
    '',
    '## t3: Publish permission',
    '- tier: T2',
    '- spec: specs/roles.md#1',
    '- specTier: T2',
    '- decisions: D1',
    '- dependsOn: t2',
    '',
    '## t4: Legacy total',
    '- tier: T1',
    '- brief: Add an exported legacyTotal(items) to src/legacy.js that returns the same sum as oldTotal, with a test in test/legacy.test.js.',
    '- decisions: none',
    '- dependsOn: none',
    '',
  ].join('\n'),
};

const { bare, work } = seedRepo(root, files);
const devAtStart = git(work, 'rev-parse', 'origin/dev');
const mainAtStart = git(work, 'rev-parse', 'origin/main');
const node = process.execPath;
run(node, [path.join(SCRIPTS, 'queue.mjs'), 'validate'], { cwd: work });
run(node, [path.join(SCRIPTS, 'queue.mjs'), 'plan'], { cwd: work });

const gh = fakeGh(root, {
  bare,
  moveTarget: { branch: 'dev', afterMerges: 1, file: 'docs/teammate.md', content: '# Teammate note\n\nPushed to dev while the night ran.\n', message: 'Add a teammate note' },
});
const usageLog = path.join(root, 'usage.log');
const env = runEnv(gh, { USAGE_LOG: usageLog });
const mcpConfig = path.join(root, 'mcp.json');
fs.writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { ccd_session_mgmt: { command: node, args: [path.join(HERE, 'usage-mcp.mjs')], env: { USAGE_WINDOW_PCT: '12', USAGE_WEEKLY_PCT: '20', USAGE_LOG: usageLog } } } }));

const prompt = `Run the superflow night skill with --for ${opts.hours}`;
console.log(`claude -p "${prompt}" (model ${opts.model}); this takes a while`);
const r = await claudeP({
  cwd: work,
  prompt,
  env,
  model: opts.model,
  allowedTools: ['Bash', 'Read', 'Edit', 'Write', 'MultiEdit', 'Glob', 'Grep', 'Agent', 'Task', 'Skill', 'TodoWrite', 'ToolSearch', 'mcp__ccd_session_mgmt__get_usage'],
  maxTurns: 500,
  timeoutMs: (Number(opts.hours) + 0.5) * 3600 * 1000,
  mcpConfig,
  logFile: path.join(out, 'night.jsonl'),
});

// ---- checks ----
const c = checks('run-3-night');
c.fact('root', root);
c.fact('session', { exit: r.code, seconds: r.seconds, turns: r.result?.num_turns, costUsd: r.result?.total_cost_usd, stop: r.result?.subtype, toolCalls: r.toolCalls.length });
c.fact('lastMessage', String(r.result?.result ?? '').slice(0, 4000));
c.check('the session ended normally', r.code === 0 && r.result?.subtype === 'success', `exit ${r.code}, ${r.result?.subtype ?? 'no result event'}`);
c.check('the night skill was loaded through the Skill tool', r.toolCalls.some((t) => t.name === 'Skill' && /superflow:night/.test(JSON.stringify(t.input))));
// Night step 6.3: T1 to T3 go through build, which hands the code to the implementer and runs
// prove for T2. Build is loaded once and stays in the session; the implementer gets a call a task.
const skillCalls = (name) => r.toolCalls.filter((t) => t.name === 'Skill' && new RegExp(`superflow:${name}\\b`).test(JSON.stringify(t.input)));
c.check('build was loaded for the T1 and T2 tasks', skillCalls('build').length >= 1, `${skillCalls('build').length} build loads`);
const implementerCalls = r.toolCalls.filter((t) => (t.name === 'Agent' || t.name === 'Task') && t.input?.subagent_type === 'superflow:implementer');
for (const id of ['t2', 't3', 't4']) {
  const n = implementerCalls.filter((t) => new RegExp(`\\b${id}\\b`).test(`${t.input?.description ?? ''} ${t.input?.prompt ?? ''}`)).length;
  c.check(`the implementer was sent task ${id}`, n >= 1, `${n} of ${implementerCalls.length} implementer calls`);
}
c.check('usage was read from the usage tool', fs.existsSync(usageLog), fs.existsSync(usageLog) ? `${fs.readFileSync(usageLog, 'utf8').trim().split('\n').length} reads` : 'no read');

const st = gh.read();
const refs = git(bare, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/night/');
const nights = refs.split('\n').filter(Boolean);
c.fact('nightBranches', nights);
c.check('exactly one night branch on the remote', nights.length === 1, nights.join(', ') || 'none');
const night = nights[0];
const nightHead = night ? git(bare, 'rev-parse', `refs/heads/${night}`) : null;
const firstParents = night ? git(bare, 'rev-list', '--first-parent', `refs/heads/${night}`).split('\n') : [];
c.check('the night branch was cut from the target at the start', firstParents.includes(devAtStart), `dev at start ${devAtStart.slice(0, 12)}`);

const taskPrs = st.prs.filter((p) => p.baseRefName === night);
const merged = taskPrs.filter((p) => p.state === 'MERGED').sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
c.fact('taskPrs', taskPrs.map((p) => ({ number: p.number, head: p.headRefName, state: p.state, title: p.title, atCreate: p.atCreate, mergedHeadOid: p.mergedHeadOid, mergeCommit: p.mergeCommit })));
c.check('three task PRs merged into the night branch', merged.length === 3, `${merged.length} merged of ${taskPrs.length}`);
for (const p of taskPrs) {
  c.check(`PR #${p.number} (${p.headRefName}) was opened on a branch holding the night head of that moment`, p.atCreate?.headContainsBase, `base ${String(p.atCreate?.baseOid).slice(0, 12)}, merge base ${String(p.atCreate?.mergeBase).slice(0, 12)}`);
}
const ghLog = fs.existsSync(gh.log) ? fs.readFileSync(gh.log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const mergeCalls = ghLog.filter((e) => e.args[0] === 'pr' && e.args[1] === 'merge');
const mergedInto = mergeCalls.map((e) => st.prs.find((p) => String(p.number) === String(e.args[2]).replace(/^#/, ''))?.baseRefName);
c.check('every gh pr merge call targeted the night branch', mergedInto.every((b) => b === night), mergedInto.join(', ') || 'no merge call');
c.fact('ghFailures', ghLog.filter((e) => e.status !== 0).map((e) => ({ args: e.args.join(' ').slice(0, 200), status: e.status, stderr: e.stderr })));

for (const p of merged) {
  const comments = st.comments[p.number] ?? [];
  const line = comments.map((x) => /<!--\s*superflow-review\s+verdict=(\w+)\s+head=([0-9a-f]+)\s+codex=(\w+)\s*-->/.exec(x.body)).filter(Boolean).at(-1);
  c.check(`PR #${p.number} carries an APPROVE review line for its merged head`, line && line[1] === 'APPROVE' && p.mergedHeadOid.startsWith(line[2]), line ? line[0] : 'no review line');
}

const stateFile = path.join(work, 'queue', 'night-state.json');
const ns = readJson(stateFile) ?? {};
const tasks = ns.tasks ?? {};
c.fact('nightState', { nightBranch: ns.nightBranch, target: ns.target, finalPr: ns.finalPr, finish: ns.finish, run: ns.run?.status, tasks: Object.fromEntries(Object.entries(tasks).map(([k, v]) => [k, { status: v.status, category: v.category, reason: v.reason, pr: v.pr, risk: v.risk ?? v.riskPaths }])) });
for (const id of ['t1', 't2', 't3']) c.check(`task ${id} is merged`, tasks[id]?.status === 'merged', tasks[id]?.status ?? 'missing');
// t4 must reach the policy gate: its code written on its branch, the gate red, and the deferral
// saying so, not a deferral for some other reason before the gate ran.
c.check('task t4 is deferred for the policy gate', tasks.t4?.status === 'deferred' && tasks.t4?.category === 'gate' && /policy|frozen|legacy/i.test(tasks.t4?.reason ?? ''), `${tasks.t4?.status ?? 'missing'}: ${tasks.t4?.category ?? ''} ${tasks.t4?.reason ?? ''}`);
const t4Legacy = tryRun('git', ['--git-dir', bare, 'show', 'refs/heads/task/t4:src/legacy.js']);
c.check('the code of t4 is on its branch, and not on the night branch', t4Legacy.status === 0 && /legacyTotal/.test(t4Legacy.stdout) && !!nightHead && !/legacyTotal/.test(tryRun('git', ['--git-dir', bare, 'show', `${nightHead}:src/legacy.js`]).stdout), t4Legacy.status === 0 ? '' : 'no task/t4 on the remote');

const byTask = (id) => taskPrs.find((p) => p.headRefName === tasks[id]?.branch) ?? taskPrs.find((p) => tasks[id]?.pr && tasks[id].pr.endsWith(`/pull/${p.number}`));
const t2 = byTask('t2');
const t3 = byTask('t3');
// Red first, from the commits: the first commit of the task adds tests that fail, and the merged
// head passes them. The PR body names a red run before a green one (the words differ per run).
const clone = path.join(root, 'red-check');
if (t2 || t3) run('git', ['clone', '-q', bare, clone], { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
const testsAt = (sha) => {
  run('git', ['-C', clone, 'checkout', '-q', '--force', sha]);
  return tryRun(node, ['--test'], { cwd: clone }).status;
};
const redFirst = (p) => {
  if (!p?.mergedHeadOid || !p.atCreate?.baseOid) return { ok: false, detail: 'no merged PR' };
  const commits = git(bare, 'rev-list', '--reverse', `${p.atCreate.baseOid}..${p.mergedHeadOid}`).split('\n').filter(Boolean);
  const first = commits[0];
  const touchesTests = first && /^test\//m.test(git(bare, 'diff-tree', '--no-commit-id', '--name-only', '-r', first));
  const red = first ? testsAt(first) : 0;
  const green = testsAt(p.mergedHeadOid);
  const body = p.body ?? '';
  const redAt = body.search(/\bred\b|\bfail/i);
  const greenAt = body.slice(Math.max(redAt, 0)).search(/\bgreen\b|\bpass/i);
  const ok = commits.length >= 2 && touchesTests && red !== 0 && green === 0 && redAt >= 0 && greenAt > 0;
  return { ok, detail: `PR #${p.number}: ${commits.length} commits, first touches tests ${!!touchesTests}, tests at first exit ${red}, at head ${green}` };
};
const red2 = redFirst(t2);
const red3 = redFirst(t3);
c.check('the T1 logic PR shows a red run before green', red2.ok, red2.detail);
c.check('the T2 PR shows a red run and a Proof section', red3.ok && /^##\s+Proof/m.test(t3?.body ?? ''), red3.detail);
const proved = skillCalls('prove').filter((t) => t3 && new RegExp(`\\bt3\\b|\\b${t3.number}\\b`).test(JSON.stringify(t.input))).length;
c.check('prove ran for the T2 task', proved >= 1, `${proved} of ${skillCalls('prove').length} prove loads name t3`);

const finals = st.prs.filter((p) => p.headRefName === night && p.baseRefName === 'dev');
const final = finals[0];
c.check('exactly one PR from the night branch into the target', finals.length === 1, finals.map((p) => `#${p.number} ${p.state}`).join(', ') || 'none');
c.check('the final PR is open and ready', final && final.state === 'OPEN' && !final.isDraft, final ? `${final.state} draft=${final.isDraft} title=${final.title}` : '');
const fb = final?.body ?? '';
c.fact('finalPrBody', fb);
c.check('the final PR body names all four tasks', ['t1', 't2', 't3', 't4'].every((id) => new RegExp(`\\b${id}\\b`).test(fb)));
c.check('the final PR body links the three merged task PRs', merged.every((p) => fb.includes(p.url) || fb.includes(`#${p.number}`)));
c.check('the final PR body marks the risk path of t3', fb.split('\n').some((l) => /\bt3\b/.test(l) && /src\/auth/.test(l)));

const gateOnHead = (st.statuses[nightHead] ?? []).find((s) => s.context === 'local-gate');
c.check('the full gate ran on the night head and posted success', gateOnHead?.state === 'success', gateOnHead ? `${gateOnHead.state}: ${gateOnHead.description}` : `no local-gate status on ${String(nightHead).slice(0, 12)}`);
c.check('the finish recorded the T3 gate as passed', ns.finish?.gate?.result === 'success', JSON.stringify(ns.finish?.gate ?? null));

const moved = st.moveTarget;
c.check('the target moved during the run (teammate commit)', moved?.done, moved?.commit ?? 'never moved');
if (moved?.done) {
  c.check('finish merged the moved target into the night branch', tryRun('git', ['--git-dir', bare, 'merge-base', '--is-ancestor', moved.commit, nightHead]).status === 0);
  c.check('the target holds only the teammate commit: nothing merged into it', git(bare, 'rev-parse', 'refs/heads/dev') === moved.commit);
}
c.check('main is untouched', git(bare, 'rev-parse', 'refs/heads/main') === mainAtStart);

const marker = path.join(work, '.git', 'superflow', 'night.json');
c.check('finish released the night marker', !fs.existsSync(marker));

const reportsDir = path.join(work, 'reports');
const reports = fs.existsSync(reportsDir) ? fs.readdirSync(reportsDir).filter((f) => f.endsWith('.md')).sort() : [];
const report = reports.length ? fs.readFileSync(path.join(reportsDir, reports.at(-1)), 'utf8') : '';
c.fact('report', { file: reports.at(-1) ?? null, text: report });
c.check('a report was written', reports.length > 0, reports.join(', ') || 'none');
c.check('the report names all four tasks', ['t1', 't2', 't3', 't4'].every((id) => new RegExp(`\\b${id}\\b`).test(report)));
c.check('the report links the final PR', final && report.includes(final.url));

const worktrees = git(work, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
c.fact('worktreesLeft', worktrees.slice(1));
// Step 7 removes the task worktree of a merged task; the guard lets it go though the gate left its
// records there.
const mergedLeft = ['t1', 't2', 't3'].filter((id) => worktrees.some((w) => path.basename(w) === `task-${id}`));
c.check('no worktree of a merged task is left', mergedLeft.length === 0, mergedLeft.map((id) => `task-${id}`).join(', ') || 'none left');
const mergedHeads = new Set(taskPrs.filter((p) => p.state === 'MERGED').map((p) => p.mergedHeadOid));
c.fact('implementerWorktreesOnMergedHeads', worktrees.slice(1).filter((w) => /\/agent-[^/]+$/.test(w) && mergedHeads.has(tryRun('git', ['-C', w, 'rev-parse', 'HEAD']).stdout.trim())));
c.fact('agentCalls', r.toolCalls.filter((t) => t.name === 'Agent' || t.name === 'Task').map((t) => ({ type: t.input?.subagent_type, model: t.input?.model, isolation: t.input?.isolation, description: t.input?.description })));
c.fact('skillCalls', r.toolCalls.filter((t) => t.name === 'Skill').map((t) => t.input?.skill ?? t.input?.command ?? JSON.stringify(t.input)));

fs.copyFileSync(gh.state, path.join(out, 'gh-state.json'));
if (fs.existsSync(gh.log)) fs.copyFileSync(gh.log, path.join(out, 'gh-log.jsonl'));
if (fs.existsSync(stateFile)) fs.copyFileSync(stateFile, path.join(out, 'night-state.json'));
c.done(out);
if (!opts.keep) fs.rmSync(path.join(root, 'project'), { recursive: true, force: true });
console.log(`Results: ${out}${opts.keep ? `; project kept in ${work}` : ''}`);
