#!/usr/bin/env node
// Integration run 2 (criterion 34): `cargo new --lib` set up with `/superflow:init rust` through
// headless `claude -p`, then the preset's real gate (rustfmt, Clippy with warnings denied, cargo
// test, all with --locked).
//
// Checks: init writes what init.mjs plans (config, plugin pin, AGENTS.md, CLAUDE.md, project skills
// release-stage and write-tests with the cargo section only, ignore lines), validates, commits and
// pushes nothing (criteria 27, 30). With the setup and Cargo.lock committed, the T1 gate passes; a
// Clippy warning turns it red at the lint step; a change to Cargo.toml is a risk path.
//
//   node run-2-rust.mjs [--model sonnet] [--out <dir>] [--keep]
//
// Needs cargo with rustfmt and clippy on PATH.

import fs from 'node:fs';
import path from 'node:path';
import { initRun } from './init-checks.mjs';
import { SCRIPTS, checks, fakeGh, git, parseArgs, requirePosix, run, runEnv, tempRoot, tryRun, which } from './lib.mjs';

requirePosix();
const opts = parseArgs();
for (const tool of ['cargo', 'cargo-clippy', 'rustfmt']) {
  if (!which(tool)) {
    console.error(`${tool} is not on PATH: install Rust with rustfmt and clippy first.`);
    process.exit(2);
  }
}
const root = tempRoot('rust');
const out = opts.out ?? path.join(root, 'out');
fs.mkdirSync(out, { recursive: true });
console.log(`Run 2 (rust) in ${root}`);

// cargo new makes the repository; the bare remote gets main and dev as in seedRepo.
const work = path.join(root, 'project');
const bare = path.join(root, 'remote.git');
run('cargo', ['new', '--lib', '--name', 'it_rust', '--vcs', 'git', work], { cwd: root });
run('cargo', ['generate-lockfile', '--offline'], { cwd: work });
git(work, 'config', 'user.name', 'Integration Run');
git(work, 'config', 'user.email', 'integration@example.test');
git(work, 'checkout', '-B', 'main');
git(work, 'add', '-A');
git(work, 'commit', '-m', 'Start the crate');
git(work, 'switch', '-c', 'dev');
fs.writeFileSync(path.join(work, 'CHANGELOG.md'), '# Changelog\n\n- Start the dev line.\n');
git(work, 'add', '-A');
git(work, 'commit', '-m', 'Start the dev line');
git(root, 'init', '--bare', '-b', 'main', bare);
git(work, 'remote', 'add', 'origin', bare);
git(work, 'push', '-u', 'origin', 'main', 'dev');

const gh = fakeGh(root, { bare });
const env = runEnv(gh);
const c = checks('run-2-rust');
c.fact('root', root);
c.fact('toolchain', run('cargo', ['--version']).trim());

await initRun(c, {
  work,
  bare,
  env,
  preset: 'rust',
  project: 'it-rust',
  model: opts.model,
  logFile: path.join(out, 'init.jsonl'),
  skills: ['release-stage', 'write-tests'],
  runners: ['cargo'],
  otherRunners: ['vitest', 'playwright', 'node:test'],
});

git(work, 'switch', '-c', 'chore/superflow-setup');
git(work, 'add', '-A');
git(work, 'commit', '-m', 'Set up Superflow');
git(work, 'push', '-u', 'origin', 'chore/superflow-setup:chore/superflow-setup');
const head = git(work, 'rev-parse', 'HEAD');
c.check('Cargo.lock is committed', git(work, 'ls-files', 'Cargo.lock') === 'Cargo.lock');

const gate = (tier, extra = []) => tryRun(process.execPath, [path.join(SCRIPTS, 'gate.mjs'), '--tier', tier, '--base', 'origin/dev', ...extra], { cwd: work, env, timeout: 15 * 60 * 1000 });
const green = gate('T1', ['--post-status']);
c.fact('gateGreen', (green.stdout + green.stderr).split('\n').slice(-30).join('\n'));
c.check('the T1 gate passes on the new crate', green.status === 0, `exit ${green.status}`);
c.check('the gate ran format, lint and test', ['format', 'lint', 'test'].every((s) => new RegExp(`\\b${s}\\b`).test(green.stdout + green.stderr)));
const posted = (gh.read().statuses[head] ?? []).find((s) => s.context === 'local-gate');
c.check('the gate posted local-gate success on the head', posted?.state === 'success', posted?.description ?? 'no status');

const lib = path.join(work, 'src', 'lib.rs');
const original = fs.readFileSync(lib, 'utf8');
fs.writeFileSync(lib, `${original}\npub fn is_empty_len(v: &[u8]) -> bool {\n    v.len() == 0\n}\n`);
const red = gate('T1', ['--only', 'lint']);
c.fact('gateRed', (red.stdout + red.stderr).split('\n').slice(-30).join('\n'));
c.check('a Clippy warning (len_zero) turns the lint step red', red.status !== 0 && /len_zero|len\(\) == 0|is_empty/.test(red.stdout + red.stderr), `exit ${red.status}`);
fs.writeFileSync(lib, original);

fs.appendFileSync(path.join(work, 'Cargo.toml'), '\n[lints.clippy]\npedantic = "warn"\n');
const risk = tryRun(process.execPath, [path.join(SCRIPTS, 'risk.mjs'), '--base', 'origin/dev', '--json'], { cwd: work, env });
let riskJson = null;
try {
  riskJson = JSON.parse(risk.stdout);
} catch {
  // reported below
}
c.check('risk.mjs flags a Cargo.toml change as a risk path', riskJson?.touchesRisk === true && (riskJson.riskFiles ?? []).includes('Cargo.toml'), (riskJson?.riskFiles ?? []).join(', ') || risk.stderr.trim());

c.done(out);
if (!opts.keep) fs.rmSync(work, { recursive: true, force: true });
console.log(`Results: ${out}${opts.keep ? `; project kept in ${work}` : ''}`);
