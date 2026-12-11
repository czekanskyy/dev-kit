#!/usr/bin/env node
// Fake `gh` for the night-branch tests. Never talks to GitHub.
//
// State lives in the JSON file named by FAKE_GH_STATE:
//   { nwo, login, prs: [{ number, url, baseRefName, headRefName, headRefOid, state, isDraft, title, body, files: [{path}], diff,
//     isCrossRepository (a PR from a fork; false when not set) }],
//     statuses: { <sha>: [{ context, state, description }] }, comments: { <number>: [{ user: { login }, body, created_at }] }, failMerge,
//     queueMerge (`pr merge` succeeds and leaves the PR open, as with a merge queue),
//     noDraft }  (noDraft: the repository has no draft PRs, as a private one on the free plan)
// Every call is appended to the JSON-lines file named by FAKE_GH_LOG as { args }.
// `pr create` and `pr edit` read --body-file and store the body; `pr merge` only records (the tests
// assert on the log), unless state.failMerge is set.
// Used two ways: as a module (handle(args, env) returns { status, stdout, stderr }) for in-process
// tests on every platform, and as the `gh` script on PATH (POSIX only: Windows does not run a
// script named `gh` without a shell).

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

function readState(env) {
  return JSON.parse(fs.readFileSync(env.FAKE_GH_STATE, 'utf8'));
}

function writeState(env, state) {
  fs.writeFileSync(env.FAKE_GH_STATE, JSON.stringify(state, null, 2));
}

function opt(args, name) {
  const i = args.indexOf(name);
  return i > -1 ? args[i + 1] : undefined;
}

function pick(obj, fields) {
  return Object.fromEntries(fields.split(',').map((f) => [f, obj[f]]));
}

const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
const fail = (stderr, status = 1) => ({ status, stdout: '', stderr });

export function handle(args, env = process.env) {
  if (env.FAKE_GH_LOG) fs.appendFileSync(env.FAKE_GH_LOG, `${JSON.stringify({ args })}\n`);
  const state = readState(env);
  const [group, sub, ...rest] = args;
  const findPr = (sel) => state.prs.find((p) => String(p.number) === String(sel) || p.headRefName === sel);
  if (group === 'repo' && sub === 'view') return ok(JSON.stringify({ nameWithOwner: state.nwo }));
  if (group === 'pr' && sub === 'view') {
    const pr = findPr(rest[0]);
    if (!pr) return fail(`no pull requests found for ${rest[0]}`);
    return ok(JSON.stringify(pick(pr, opt(rest, '--json'))));
  }
  if (group === 'pr' && sub === 'list') {
    const head = opt(rest, '--head');
    const base = opt(rest, '--base');
    const st = opt(rest, '--state') ?? 'open';
    const list = state.prs.filter((p) => (!head || p.headRefName === head) && (!base || p.baseRefName === base) && (st === 'all' || p.state === st.toUpperCase()));
    return ok(JSON.stringify(list.map((p) => pick({ isCrossRepository: false, ...p }, opt(rest, '--json')))));
  }
  if (group === 'pr' && sub === 'diff') {
    const pr = findPr(rest[0]);
    return pr ? ok(pr.diff ?? '') : fail('no such pull request');
  }
  const NO_DRAFT = 'GraphQL: Draft pull requests are not supported in this repository. (createPullRequest)';
  if (group === 'pr' && sub === 'create') {
    if (state.noDraft && rest.includes('--draft')) return fail(NO_DRAFT);
    const number = Math.max(100, ...state.prs.map((p) => p.number)) + 1;
    const pr = {
      number,
      url: `https://github.example.test/${state.nwo}/pull/${number}`,
      baseRefName: opt(rest, '--base'),
      headRefName: opt(rest, '--head'),
      headRefOid: null,
      state: 'OPEN',
      isDraft: rest.includes('--draft'),
      title: opt(rest, '--title'),
      body: fs.readFileSync(opt(rest, '--body-file'), 'utf8'),
      files: [],
    };
    state.prs.push(pr);
    writeState(env, state);
    return ok(`${pr.url}\n`);
  }
  if (group === 'pr' && sub === 'edit') {
    const pr = findPr(rest[0]);
    if (!pr) return fail('no such pull request');
    const file = opt(rest, '--body-file');
    if (file) pr.body = fs.readFileSync(file, 'utf8');
    if (opt(rest, '--title')) pr.title = opt(rest, '--title');
    writeState(env, state);
    return ok(`${pr.url}\n`);
  }
  if (group === 'pr' && sub === 'ready') {
    const pr = findPr(rest[0]);
    if (!pr) return fail('no such pull request');
    if (state.noDraft && rest.includes('--undo')) return fail(NO_DRAFT);
    pr.isDraft = rest.includes('--undo');
    writeState(env, state);
    return ok();
  }
  if (group === 'pr' && sub === 'merge') {
    if (state.failMerge) return fail(state.failMerge);
    const pr = findPr(rest[0]);
    if (!pr) return fail('no such pull request');
    if (state.queueMerge) return ok(`Pull request #${pr.number} will be added to the merge queue for ${pr.baseRefName} when ready\n`);
    pr.state = 'MERGED';
    writeState(env, state);
    return ok();
  }
  if (group === 'api' && sub === 'user') return ok(JSON.stringify({ login: state.login ?? 'dev-user' }));
  if (group === 'api') {
    const apiArgs = [sub, ...rest];
    const endpoint = String(apiArgs.find((a, i) => !a.startsWith('-') && !['-X', '-f', '--method', '--jq'].includes(apiArgs[i - 1])) ?? '').replace(/^\//, '');
    let m = /^repos\/[^/]+\/[^/]+\/statuses\/([0-9a-f]+)$/.exec(endpoint);
    if (m) {
      const field = (k) => apiArgs.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
      state.statuses ??= {};
      (state.statuses[m[1]] ??= []).unshift({ context: field('context'), state: field('state'), description: field('description') });
      writeState(env, state);
      return ok('{}');
    }
    m = /^repos\/[^/]+\/[^/]+\/commits\/([0-9a-f]+)\/status$/.exec(endpoint);
    if (m) return ok(JSON.stringify({ statuses: state.statuses?.[m[1]] ?? [] }));
    m = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments/.exec(endpoint);
    if (m) return ok(JSON.stringify(state.comments?.[m[1]] ?? []));
    return fail(`fake gh: unknown endpoint ${endpoint}`);
  }
  return fail(`fake gh: unsupported command: ${args.join(' ')}`, 2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const r = handle(process.argv.slice(2));
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  process.exitCode = r.status;
}
