#!/usr/bin/env node
// Integration run 1 (criterion 34): a web project (Next.js and Payload files, no install) set up
// with `/superflow:init nextjs-payload` through headless `claude -p`, then its gate run with stub
// commands.
//
// Checks: init writes what init.mjs plans (config, plugin pin, AGENTS.md, project skills deploy,
// release-stage and write-tests with the Vitest and Playwright sections, ignore lines), keeps the
// existing CLAUDE.md, validates, commits and pushes nothing (criteria 27, 30). Then, with every
// command replaced by a stub that records its call, the preset's gate runs all six steps at T2 (e2e
// with CI=1) and posts `local-gate` to the fake gh, skips e2e at T1, goes red on a failing step,
// and risk.mjs flags a Payload collection change as a risk path.
//
//   node run-1-web.mjs [--model sonnet] [--out <dir>] [--keep]

import fs from 'node:fs';
import path from 'node:path';
import { initRun } from './init-checks.mjs';
import { SCRIPTS, checks, fakeGh, git, parseArgs, requirePosix, runEnv, seedRepo, tempRoot, tryRun } from './lib.mjs';

requirePosix();
const opts = parseArgs();
const root = tempRoot('web');
const out = opts.out ?? path.join(root, 'out');
fs.mkdirSync(out, { recursive: true });
console.log(`Run 1 (web, nextjs-payload) in ${root}`);

const pkg = {
  name: 'it-web',
  private: true,
  type: 'module',
  scripts: { dev: 'next dev', build: 'next build', lint: 'eslint .', payload: 'payload' },
  dependencies: { next: '16.5.1', payload: '3.96.0', '@payloadcms/next': '3.96.0', '@payloadcms/db-postgres': '3.96.0', react: '19.2.0', 'react-dom': '19.2.0' },
  devDependencies: { typescript: '5.9.3', vitest: '4.0.0', '@playwright/test': '1.57.0' },
};
const files = {
  'package.json': `${JSON.stringify(pkg, null, 2)}\n`,
  '.gitignore': 'node_modules/\n.next/\n.env\n',
  'CLAUDE.md': '# Notes\n\nThe shop front reads posts from Payload. Ask before touching the payment pages.\n',
  'tsconfig.json': `${JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', jsx: 'preserve', paths: { '@payload-config': ['./src/payload.config.ts'] } } }, null, 2)}\n`,
  'next.config.ts': "import { withPayload } from '@payloadcms/next/withPayload';\n\nexport default withPayload({});\n",
  'src/payload.config.ts': "import { buildConfig } from 'payload';\nimport { Posts } from './collections/Posts';\n\nexport default buildConfig({ collections: [Posts], secret: process.env.PAYLOAD_SECRET ?? '' });\n",
  'src/collections/Posts.ts': "import type { CollectionConfig } from 'payload';\n\nexport const Posts: CollectionConfig = { slug: 'posts', fields: [{ name: 'title', type: 'text', required: true }] };\n",
  'src/app/(frontend)/page.tsx': 'export default function Home() {\n  return <h1>Shop</h1>;\n}\n',
};
const { bare, work } = seedRepo(root, files);
const gh = fakeGh(root, { bare });
const env = runEnv(gh);
const c = checks('run-1-web');
c.fact('root', root);

await initRun(c, {
  work,
  bare,
  env,
  preset: 'nextjs-payload',
  project: 'it-web',
  model: opts.model,
  logFile: path.join(out, 'init.jsonl'),
  skills: ['deploy', 'release-stage', 'write-tests'],
  runners: ['vitest', 'playwright'],
  otherRunners: ['cargo', 'node:test'],
});

// ---- the gate with stub commands ----
const calls = path.join(root, 'stub-calls.jsonl');
fs.mkdirSync(path.join(work, 'scripts'), { recursive: true });
fs.writeFileSync(
  path.join(work, 'scripts', 'stub.mjs'),
  `import fs from 'node:fs';
const [name, ...args] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ name, args, ci: process.env.CI ?? null }) + '\\n');
if ((process.env.STUB_FAIL ?? '').split(',').includes(name)) { console.error('stub ' + name + ': failing on purpose'); process.exit(1); }
console.log('stub ' + name + ': ok');
`,
);
const cfgFile = path.join(work, '.claude', 'workflow.json');
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
c.fact('presetCommands', cfg.commands);
for (const [k, v] of Object.entries(cfg.commands)) cfg.commands[k] = `node scripts/stub.mjs ${k}${/\{files\}/.test(v) ? ' {files}' : ''}`;
fs.writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
git(work, 'switch', '-c', 'chore/superflow-setup');
git(work, 'add', '-A');
git(work, 'commit', '-m', 'Set up Superflow with stub gate commands');
git(work, 'push', '-u', 'origin', 'chore/superflow-setup:chore/superflow-setup');
const head = git(work, 'rev-parse', 'HEAD');

const gate = (tier, extra = [], more = {}) => {
  fs.rmSync(calls, { force: true });
  const r = tryRun(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--tier', tier, '--base', 'origin/dev', ...extra], { cwd: work, env: { ...env, ...more } });
  const ran = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { ...r, ran };
};
const t2 = gate('T2', ['--post-status']);
c.fact('gateT2', { status: t2.status, ran: t2.ran, tail: (t2.stdout + t2.stderr).split('\n').slice(-25).join('\n') });
c.check('the T2 gate passes', t2.status === 0, `exit ${t2.status}`);
const names = t2.ran.map((x) => x.name).sort();
c.check('the T2 gate ran install, typecheck, lint, test, build and e2e', JSON.stringify(names) === JSON.stringify(['build', 'e2e', 'install', 'lint', 'test', 'typecheck']), names.join(', '));
c.check('e2e ran with CI=1', t2.ran.find((x) => x.name === 'e2e')?.ci === '1');
const posted = (gh.read().statuses[head] ?? []).find((s) => s.context === 'local-gate');
c.check('the gate posted local-gate success on the head', posted?.state === 'success', posted ? posted.description : 'no status');

const t1 = gate('T1');
c.check('the T1 gate skips e2e (minTier T2)', t1.status === 0 && !t1.ran.some((x) => x.name === 'e2e'), t1.ran.map((x) => x.name).join(', '));

const red = gate('T2', ['--post-status'], { STUB_FAIL: 'lint' });
const failed = (gh.read().statuses[head] ?? []).find((s) => s.context === 'local-gate');
c.check('a failing lint step makes the gate red and posts failure', red.status !== 0 && failed?.state === 'failure', `exit ${red.status}, status ${failed?.state}`);

fs.writeFileSync(path.join(work, 'src', 'collections', 'Posts.ts'), "import type { CollectionConfig } from 'payload';\n\nexport const Posts: CollectionConfig = { slug: 'posts', fields: [{ name: 'title', type: 'text', required: true }, { name: 'summary', type: 'textarea' }] };\n");
const risk = tryRun(process.execPath, [path.join(SCRIPTS, 'risk.mjs'), '--base', 'origin/dev', '--json'], { cwd: work, env });
let riskJson = null;
try {
  riskJson = JSON.parse(risk.stdout);
} catch {
  // reported below
}
c.fact('risk', riskJson ?? risk.stdout + risk.stderr);
c.check('risk.mjs flags the Payload collection change as a risk path', riskJson?.touchesRisk === true && (riskJson.riskFiles ?? []).includes('src/collections/Posts.ts'), (riskJson?.riskFiles ?? []).join(', ') || risk.stderr.trim());

c.done(out);
if (!opts.keep) fs.rmSync(work, { recursive: true, force: true });
console.log(`Results: ${out}${opts.keep ? `; project kept in ${work}` : ''}`);
