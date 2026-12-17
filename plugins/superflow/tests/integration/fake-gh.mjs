#!/usr/bin/env node
// A fake `gh` for the integration runs, backed by a local bare repository. Never talks to GitHub.
//
// Unlike the unit tests' recorder (tests/fixtures/fake-gh), this one behaves like the service: a PR's
// head is read live from the bare repository, `pr merge` really merges into the base branch there
// (squash or merge commit, through `git merge-tree`), statuses and comments are kept per commit and
// per PR, and `{owner}/{repo}` in an API path is filled in. Forms it does not know fail with a
// message that names the form, so the session can take another route.
//
// State: the JSON file named by FAKE_GH_STATE: { nwo, login, bare, prs, statuses, comments,
//   moveTarget: { branch, afterMerges, file, content } (optional: after that many merges, a commit
//   lands on that branch, as a teammate's push would) }.
// Every call is appended to the JSON-lines file named by FAKE_GH_LOG as { at, cwd, args, status }.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const env = process.env;
const ID = {
  GIT_AUTHOR_NAME: 'Fake GitHub',
  GIT_AUTHOR_EMAIL: 'noreply@example.test',
  GIT_COMMITTER_NAME: 'Fake GitHub',
  GIT_COMMITTER_EMAIL: 'noreply@example.test',
};

class GhError extends Error {
  constructor(message, status = 1) {
    super(message);
    this.status = status;
  }
}

function lock(fn) {
  const dir = `${env.FAKE_GH_STATE}.lock`;
  const until = Date.now() + 30000;
  for (;;) {
    try {
      fs.mkdirSync(dir);
      break;
    } catch {
      if (Date.now() > until) throw new GhError('fake gh: state lock timed out');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const readState = () => JSON.parse(fs.readFileSync(env.FAKE_GH_STATE, 'utf8'));
const writeState = (s) => fs.writeFileSync(env.FAKE_GH_STATE, JSON.stringify(s, null, 2));

function bareGit(state, args, opts = {}) {
  return execFileSync('git', ['--git-dir', state.bare, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...env, ...ID }, ...opts }).trim();
}
function tryBare(state, args) {
  try {
    return bareGit(state, args);
  } catch {
    return null;
  }
}
const tip = (state, branch) => tryBare(state, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`]);
const isAncestor = (state, a, b) => {
  try {
    bareGit(state, ['merge-base', '--is-ancestor', a, b]);
    return true;
  } catch {
    return false;
  }
};

/** Splits args into positionals and options; `flags` are the options that take no value. */
function parse(args, flags = []) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      pos.push(...args.slice(i + 1));
      break;
    }
    if (/^--?[A-Za-z]/.test(a)) {
      const eq = a.indexOf('=');
      const name = eq > 0 ? a.slice(0, eq) : a;
      if (flags.includes(name)) opt[name] = true;
      else {
        const value = eq > 0 ? a.slice(eq + 1) : args[++i];
        (opt[name] ??= []).push(value);
      }
    } else pos.push(a);
  }
  const one = (...names) => {
    for (const n of names) if (opt[n] !== undefined) return Array.isArray(opt[n]) ? opt[n].at(-1) : opt[n];
    return undefined;
  };
  return { pos, opt, one };
}

/** A small jq: paths (.a.b, .[0], .[]), pipes, length, keys, first, last, select(.x == "v"), map(...). */
function jq(value, expr) {
  const stages = splitTop(expr.trim(), '|');
  let items = [value];
  for (const st of stages) items = items.flatMap((v) => jqStage(v, st.trim()));
  return items.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join('\n');
}
function splitTop(s, sep) {
  const out = [];
  let depth = 0;
  let quote = false;
  let cur = '';
  for (const ch of s) {
    if (ch === '"') quote = !quote;
    if (!quote && '([{'.includes(ch)) depth++;
    if (!quote && ')]}'.includes(ch)) depth--;
    if (!quote && depth === 0 && ch === sep) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
function jqStage(v, st) {
  if (st === '.' || st === '') return [v];
  if (st === 'length') return [Array.isArray(v) || typeof v === 'string' ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0];
  if (st === 'keys') return [Object.keys(v ?? {}).sort()];
  if (st === 'first') return [Array.isArray(v) ? v[0] : null];
  if (st === 'last') return [Array.isArray(v) ? v.at(-1) : null];
  let m = /^map\((.*)\)$/.exec(st);
  if (m) return [(v ?? []).flatMap((x) => jqStage(x, m[1].trim()))];
  m = /^select\((\.[\w.]*)\s*(==|!=)\s*("(?:[^"]*)"|true|false|null|-?\d+)\)$/.exec(st);
  if (m) {
    const got = jqPath(v, m[1])[0];
    const want = JSON.parse(m[3]);
    return (m[2] === '==' ? got === want : got !== want) ? [v] : [];
  }
  if (/^\[.*\]$/.test(st)) return [jqStage(v, st.slice(1, -1).trim())];
  if (st.startsWith('.')) return jqPath(v, st);
  throw new GhError(`fake gh: --jq stage "${st}" is beyond this fake; use --json and read the JSON`);
}
function jqPath(v, p) {
  let items = [v];
  const re = /\.([A-Za-z_][\w]*)|\[(\d*)\]|\.(?=\[)/g;
  let m;
  let consumed = 0;
  while ((m = re.exec(p))) {
    if (m.index !== consumed) break;
    consumed = re.lastIndex;
    if (m[1]) items = items.map((x) => (x == null ? null : x[m[1]]));
    else if (m[2] !== undefined && m[2] !== '') items = items.map((x) => (Array.isArray(x) ? x[Number(m[2])] : null));
    else if (m[2] === '') items = items.flatMap((x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []));
  }
  if (consumed !== p.length) throw new GhError(`fake gh: --jq path "${p}" is beyond this fake; use --json and read the JSON`);
  return items;
}

function out(value, o) {
  const expr = o.one('--jq', '-q');
  return expr !== undefined ? `${jq(value, expr)}\n` : `${JSON.stringify(value, null, 2)}\n`;
}

function bodyFrom(o) {
  const file = o.one('--body-file', '-F');
  if (file !== undefined) return file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
  return o.one('--body', '-b');
}

function currentBranch(cwd) {
  try {
    return execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function findPr(state, sel, cwd, { open = false } = {}) {
  let s = sel;
  if (s === undefined) {
    s = currentBranch(cwd);
    if (!s) throw new GhError('could not determine current branch: not on any branch');
  }
  s = String(s).replace(/^#/, '');
  const url = /\/pull\/(\d+)\/?$/.exec(s);
  if (url) s = url[1];
  const byNumber = /^\d+$/.test(s) ? state.prs.find((p) => String(p.number) === s) : null;
  const byHead = state.prs.filter((p) => p.headRefName === s && (!open || p.state === 'OPEN')).at(-1);
  const pr = byNumber ?? byHead;
  if (!pr) throw new GhError(`no pull requests found for branch "${s}"`);
  return pr;
}

const headOid = (state, pr) => (pr.state === 'MERGED' ? pr.mergedHeadOid : tip(state, pr.headRefName) ?? pr.lastHeadOid ?? null);
const baseOid = (state, pr) => (pr.state === 'MERGED' ? pr.baseOidBeforeMerge : tip(state, pr.baseRefName));

function prFiles(state, pr) {
  const head = headOid(state, pr);
  const base = baseOid(state, pr);
  if (!head || !base) return [];
  const mb = tryBare(state, ['merge-base', base, head]);
  if (!mb) return [];
  const rows = tryBare(state, ['diff', '--numstat', '--no-renames', mb, head]) ?? '';
  return rows.split('\n').filter(Boolean).map((l) => {
    const [a, d, p] = l.split('\t');
    return { path: p, additions: Number(a) || 0, deletions: Number(d) || 0 };
  });
}

function statusesFor(state, sha) {
  return sha ? state.statuses[sha] ?? [] : [];
}

function combined(list) {
  const latest = new Map();
  for (const s of list) if (!latest.has(s.context)) latest.set(s.context, s);
  const all = [...latest.values()];
  const st = all.some((s) => ['failure', 'error'].includes(s.state)) ? 'failure' : all.some((s) => s.state === 'pending') || !all.length ? 'pending' : 'success';
  return { state: st, statuses: all };
}

function mergeable(state, pr) {
  if (pr.state !== 'OPEN') return 'UNKNOWN';
  const head = headOid(state, pr);
  const base = baseOid(state, pr);
  if (!head || !base) return 'UNKNOWN';
  try {
    bareGit(state, ['merge-tree', '--write-tree', base, head]);
    return 'MERGEABLE';
  } catch {
    return 'CONFLICTING';
  }
}

function prJson(state, pr, fields) {
  const head = headOid(state, pr);
  const files = () => prFiles(state, pr);
  const comments = () => (state.comments[pr.number] ?? []).map((c) => ({ id: c.id, author: { login: c.user.login }, body: c.body, createdAt: c.created_at, url: c.html_url }));
  const all = {
    id: () => `PR_fake${pr.number}`,
    number: () => pr.number,
    url: () => pr.url,
    title: () => pr.title,
    body: () => pr.body,
    state: () => pr.state,
    closed: () => pr.state !== 'OPEN',
    isDraft: () => pr.isDraft,
    baseRefName: () => pr.baseRefName,
    headRefName: () => pr.headRefName,
    headRefOid: () => head,
    baseRefOid: () => baseOid(state, pr),
    isCrossRepository: () => false,
    headRepository: () => ({ name: state.nwo.split('/')[1] }),
    headRepositoryOwner: () => ({ login: state.nwo.split('/')[0] }),
    author: () => ({ login: state.login }),
    createdAt: () => pr.createdAt,
    updatedAt: () => pr.updatedAt ?? pr.createdAt,
    mergedAt: () => pr.mergedAt ?? null,
    closedAt: () => pr.closedAt ?? pr.mergedAt ?? null,
    mergeCommit: () => (pr.mergeCommit ? { oid: pr.mergeCommit } : null),
    mergeable: () => mergeable(state, pr),
    mergeStateStatus: () => (mergeable(state, pr) === 'CONFLICTING' ? 'DIRTY' : 'CLEAN'),
    files,
    changedFiles: () => files().length,
    additions: () => files().reduce((s, f) => s + f.additions, 0),
    deletions: () => files().reduce((s, f) => s + f.deletions, 0),
    comments,
    reviews: () => [],
    latestReviews: () => [],
    reviewRequests: () => [],
    reviewDecision: () => '',
    labels: () => [],
    assignees: () => [],
    milestone: () => null,
    statusCheckRollup: () => combined(statusesFor(state, head)).statuses.map((s) => ({ __typename: 'StatusContext', context: s.context, state: s.state.toUpperCase(), description: s.description })),
    commits: () => {
      const base = baseOid(state, pr);
      if (!head || !base) return [];
      const log = tryBare(state, ['log', '--reverse', '--format=%H%x09%s', `${base}..${head}`]) ?? '';
      return log.split('\n').filter(Boolean).map((l) => ({ oid: l.split('\t')[0], messageHeadline: l.split('\t')[1] }));
    },
  };
  const out = {};
  for (const f of fields.split(',').map((x) => x.trim()).filter(Boolean)) {
    if (!all[f]) throw new GhError(`Unknown JSON field: "${f}"`);
    out[f] = all[f]();
  }
  return out;
}

function prText(state, pr, withComments) {
  const lines = [`${pr.title} #${pr.number}`, `${pr.state} • ${state.login} wants to merge into ${pr.baseRefName} from ${pr.headRefName}`, '', pr.body ?? '', '', `View this pull request on GitHub: ${pr.url}`];
  if (withComments) for (const c of state.comments[pr.number] ?? []) lines.push('', `${c.user.login} commented (${c.created_at})`, c.body);
  return `${lines.join('\n')}\n`;
}

function addComment(state, number, body) {
  const list = (state.comments[number] ??= []);
  state.nextCommentId = (state.nextCommentId ?? 1000) + 1;
  const c = { id: state.nextCommentId, user: { login: state.login }, body, created_at: new Date().toISOString(), html_url: `https://github.example.test/${state.nwo}/pull/${number}#issuecomment-${state.nextCommentId}` };
  list.push(c);
  return c;
}

function mergePr(state, pr, method, match, deleteBranch) {
  if (pr.state !== 'OPEN') throw new GhError(`Pull request #${pr.number} is not open (${pr.state.toLowerCase()})`);
  const head = headOid(state, pr);
  const base = tip(state, pr.baseRefName);
  if (!head || !base) throw new GhError(`Pull request #${pr.number}: head or base branch is missing on the remote`);
  if (match && !head.startsWith(match)) throw new GhError('GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)');
  let tree;
  try {
    tree = bareGit(state, ['merge-tree', '--write-tree', base, head]).split('\n')[0];
  } catch {
    throw new GhError(`Pull request #${pr.number} is not mergeable: the merge commit cannot be cleanly created.`);
  }
  const message = method === 'merge' ? `Merge pull request #${pr.number} from ${pr.headRefName}\n\n${pr.title}` : `${pr.title} (#${pr.number})`;
  const parents = method === 'merge' ? ['-p', base, '-p', head] : ['-p', base];
  const commit = bareGit(state, ['commit-tree', tree, ...parents, '-m', message]);
  bareGit(state, ['update-ref', `refs/heads/${pr.baseRefName}`, commit, base]);
  Object.assign(pr, { state: 'MERGED', mergedAt: new Date().toISOString(), mergeCommit: commit, mergedHeadOid: head, baseOidBeforeMerge: base, mergeMethod: method });
  if (deleteBranch) tryBare(state, ['update-ref', '-d', `refs/heads/${pr.headRefName}`]);
  state.merges = (state.merges ?? 0) + 1;
  const mv = state.moveTarget;
  if (mv && !mv.done && state.merges >= mv.afterMerges) {
    const parent = tip(state, mv.branch);
    const blob = bareGit(state, ['hash-object', '-w', '--stdin'], { input: mv.content });
    const baseTree = bareGit(state, ['rev-parse', `${parent}^{tree}`]);
    const idx = `${env.FAKE_GH_STATE}.index`;
    const ienv = { ...env, ...ID, GIT_INDEX_FILE: idx };
    execFileSync('git', ['--git-dir', state.bare, 'read-tree', baseTree], { env: ienv });
    execFileSync('git', ['--git-dir', state.bare, 'update-index', '--add', '--cacheinfo', `100644,${blob},${mv.file}`], { env: ienv });
    const t = execFileSync('git', ['--git-dir', state.bare, 'write-tree'], { env: ienv, encoding: 'utf8' }).trim();
    fs.rmSync(idx, { force: true });
    const moved = bareGit(state, ['commit-tree', t, '-p', parent, '-m', mv.message ?? 'Teammate change on the target']);
    bareGit(state, ['update-ref', `refs/heads/${mv.branch}`, moved, parent]);
    Object.assign(mv, { done: true, commit: moved, at: new Date().toISOString() });
  }
  return `✓ ${method === 'merge' ? 'Merged' : 'Squashed and merged'} pull request #${pr.number} (${pr.title})\n`;
}

function api(state, args) {
  const p = parse(args, ['--paginate', '--include', '-i', '--silent', '--verbose']);
  const o = p;
  if (!p.pos.length) throw new GhError('fake gh: gh api needs an endpoint');
  let endpoint = String(p.pos[0] ?? '').replace(/^\//, '');
  const [owner, repo] = state.nwo.split('/');
  endpoint = endpoint.replaceAll('{owner}', owner).replaceAll('{repo}', repo).replace(/^repos\/:owner\/:repo/, `repos/${owner}/${repo}`);
  const fields = {};
  for (const n of ['-f', '-F', '--field', '--raw-field']) for (const kv of p.opt[n] ?? []) {
    const i = kv.indexOf('=');
    fields[kv.slice(0, i)] = kv.slice(i + 1);
  }
  const method = (o.one('-X', '--method') ?? (Object.keys(fields).length ? 'POST' : 'GET')).toUpperCase();
  const [pathPart, query = ''] = endpoint.split('?');
  const q = Object.fromEntries(new URLSearchParams(query));
  const pre = `repos/${state.nwo}/`;
  if (pathPart === 'user') return { body: { login: state.login, id: 1 } };
  if (pathPart === 'graphql') throw new GhError('fake gh: GraphQL is not available in this run; use gh pr and REST forms');
  if (!pathPart.startsWith(pre) && pathPart !== `repos/${state.nwo}`) throw new GhError(`gh: Not Found (HTTP 404): ${pathPart}`);
  if (pathPart === `repos/${state.nwo}`) return { body: { full_name: state.nwo, name: repo, owner: { login: owner }, default_branch: 'main', private: true } };
  const rest = pathPart.slice(pre.length);
  let m = /^statuses\/([^/]+)$/.exec(rest);
  if (m) {
    const sha = tryBare(state, ['rev-parse', '--verify', '--quiet', `${m[1]}^{commit}`]) ?? m[1];
    if (method === 'POST') {
      const s = { context: fields.context ?? 'default', state: fields.state, description: fields.description ?? '', target_url: fields.target_url ?? null, created_at: new Date().toISOString() };
      (state.statuses[sha] ??= []).unshift(s);
      return { body: s, write: true };
    }
    return { body: statusesFor(state, sha) };
  }
  m = /^commits\/([^/]+)\/(status|statuses)$/.exec(rest);
  if (m) {
    const sha = tryBare(state, ['rev-parse', '--verify', '--quiet', `${m[1]}^{commit}`]) ?? m[1];
    return { body: m[2] === 'status' ? { sha, ...combined(statusesFor(state, sha)) } : statusesFor(state, sha) };
  }
  m = /^issues\/(\d+)\/comments$/.exec(rest);
  if (m) {
    if (!state.prs.some((x) => String(x.number) === m[1])) throw new GhError(`gh: Not Found (HTTP 404): ${pathPart}`);
    if (method === 'POST') return { body: addComment(state, Number(m[1]), fields.body ?? ''), write: true };
    return { body: state.comments[m[1]] ?? [] };
  }
  m = /^pulls\/(\d+)(\/(files|comments|reviews|commits))?$/.exec(rest);
  if (m) {
    const pr = state.prs.find((x) => String(x.number) === m[1]);
    if (!pr) throw new GhError(`gh: Not Found (HTTP 404): ${pathPart}`);
    if (m[3] === 'files') return { body: prFiles(state, pr).map((f) => ({ filename: f.path, additions: f.additions, deletions: f.deletions, status: 'modified' })) };
    if (m[3] === 'commits') return { body: prJson(state, pr, 'commits').commits.map((c) => ({ sha: c.oid, commit: { message: c.messageHeadline } })) };
    if (m[3]) return { body: [] };
    return { body: pullRest(state, pr) };
  }
  if (rest === 'pulls') {
    const st = q.state ?? 'open';
    const list = state.prs.filter((x) => (st === 'all' || (st === 'open' ? x.state === 'OPEN' : x.state !== 'OPEN')) && (!q.base || x.baseRefName === q.base) && (!q.head || x.headRefName === q.head.split(':').at(-1)));
    return { body: list.map((x) => pullRest(state, x)) };
  }
  m = /^branches\/(.+)$/.exec(rest);
  if (m) {
    const sha = tip(state, m[1]);
    if (!sha) throw new GhError(`gh: Branch not found (HTTP 404)`);
    return { body: { name: m[1], commit: { sha }, protected: false } };
  }
  throw new GhError(`fake gh: unknown endpoint ${pathPart}`);
}

function pullRest(state, pr) {
  return {
    number: pr.number,
    html_url: pr.url,
    state: pr.state === 'OPEN' ? 'open' : 'closed',
    merged: pr.state === 'MERGED',
    draft: pr.isDraft,
    title: pr.title,
    body: pr.body,
    head: { ref: pr.headRefName, sha: headOid(state, pr) },
    base: { ref: pr.baseRefName, sha: baseOid(state, pr) },
    merge_commit_sha: pr.mergeCommit ?? null,
    user: { login: state.login },
  };
}

function prCommand(state, sub, args, cwd) {
  const now = new Date().toISOString();
  if (sub === 'create') {
    const p = parse(args, ['--draft', '-d', '--fill', '-f', '--fill-first', '--fill-verbose', '--web', '-w', '--no-maintainer-edit', '--dry-run']);
    if (p.one('--web', '-w')) throw new GhError('fake gh: --web is not available here');
    const head = (p.one('--head', '-H') ?? currentBranch(cwd) ?? '').split(':').at(-1);
    const base = p.one('--base', '-B') ?? 'main';
    if (!head) throw new GhError('could not determine the head branch; pass --head');
    const headSha = tip(state, head);
    if (!headSha) throw new GhError(`aborted: you must first push the current branch to a remote, or use the --head flag (no branch ${head} on the remote)`);
    const baseSha = tip(state, base);
    if (!baseSha) throw new GhError(`GraphQL: Base ref must be a branch (createPullRequest): ${base}`);
    const dup = state.prs.find((x) => x.state === 'OPEN' && x.headRefName === head && x.baseRefName === base);
    if (dup) throw new GhError(`a pull request for branch "${head}" into branch "${base}" already exists:\n${dup.url}`);
    let title = p.one('--title', '-t');
    let body = bodyFrom(p);
    if (title === undefined || body === undefined) {
      if (!p.one('--fill', '-f', '--fill-first', '--fill-verbose') && title === undefined) throw new GhError('must provide `--title` and `--body` (or `--fill`) when not running interactively');
      title ??= bareGit(state, ['log', '-1', '--format=%s', headSha]);
      body ??= '';
    }
    state.nextPr = (state.nextPr ?? 0) + 1;
    const number = state.nextPr;
    const pr = {
      number,
      url: `https://github.example.test/${state.nwo}/pull/${number}`,
      title,
      body,
      state: 'OPEN',
      isDraft: Boolean(p.one('--draft', '-d')),
      baseRefName: base,
      headRefName: head,
      createdAt: now,
      atCreate: { baseOid: baseSha, headOid: headSha, headContainsBase: isAncestor(state, baseSha, headSha), mergeBase: tryBare(state, ['merge-base', baseSha, headSha]) },
    };
    state.prs.push(pr);
    return { stdout: `${pr.url}\n`, write: true };
  }
  if (sub === 'view') {
    const p = parse(args, ['--comments', '-c', '--web', '-w']);
    if (p.one('--web', '-w')) throw new GhError('fake gh: --web is not available here');
    const pr = findPr(state, p.pos[0], cwd);
    const fields = p.one('--json');
    if (fields !== undefined) return { stdout: out(prJson(state, pr, fields), p) };
    return { stdout: prText(state, pr, p.one('--comments', '-c')) };
  }
  if (sub === 'list' || sub === 'status') {
    const p = parse(args, ['--web', '-w', '--draft', '-d']);
    const head = p.one('--head', '-H');
    const base = p.one('--base', '-B');
    const st = (p.one('--state', '-s') ?? 'open').toLowerCase();
    const limit = Number(p.one('--limit', '-L') ?? 30);
    const list = state.prs
      .filter((x) => (!head || x.headRefName === head) && (!base || x.baseRefName === base))
      .filter((x) => st === 'all' || (st === 'open' && x.state === 'OPEN') || (st === 'merged' && x.state === 'MERGED') || (st === 'closed' && x.state !== 'OPEN'))
      .slice(-limit)
      .reverse();
    const fields = p.one('--json');
    if (fields !== undefined) return { stdout: out(list.map((x) => prJson(state, x, fields)), p) };
    return { stdout: list.map((x) => `${x.number}\t${x.title}\t${x.headRefName}\t${x.state}`).join('\n') + (list.length ? '\n' : '') };
  }
  if (sub === 'diff') {
    const p = parse(args, ['--name-only', '--patch', '--web']);
    const pr = findPr(state, p.pos[0], cwd);
    const head = headOid(state, pr);
    const base = baseOid(state, pr);
    const mb = tryBare(state, ['merge-base', base, head]);
    const diffArgs = p.one('--name-only') ? ['diff', '--name-only', mb, head] : ['diff', '--no-color', mb, head];
    return { stdout: `${bareGit(state, diffArgs)}\n` };
  }
  if (sub === 'comment') {
    const p = parse(args, ['--edit-last', '--web', '-w', '--yes', '--create-if-none', '--delete-last']);
    const pr = findPr(state, p.pos[0], cwd);
    const body = bodyFrom(p);
    if (body === undefined) throw new GhError('fake gh: pass --body or --body-file');
    if (p.one('--edit-last')) {
      const mine = (state.comments[pr.number] ?? []).filter((c) => c.user.login === state.login).at(-1);
      if (!mine) throw new GhError('no comments found for current user');
      mine.body = body;
      return { stdout: `${mine.html_url}\n`, write: true };
    }
    return { stdout: `${addComment(state, pr.number, body).html_url}\n`, write: true };
  }
  if (sub === 'checks') {
    const p = parse(args, ['--watch', '--required', '--fail-fast']);
    const pr = findPr(state, p.pos[0], cwd);
    const list = combined(statusesFor(state, headOid(state, pr))).statuses;
    const fields = p.one('--json');
    if (fields !== undefined) return { stdout: out(list.map((s) => ({ name: s.context, state: s.state.toUpperCase(), description: s.description, bucket: s.state === 'success' ? 'pass' : s.state === 'pending' ? 'pending' : 'fail' })), p) };
    if (!list.length) throw new GhError(`no checks reported on the '${pr.headRefName}' branch`);
    const text = list.map((s) => `${s.context}\t${s.state === 'success' ? 'pass' : s.state}\t0\t\t${s.description ?? ''}`).join('\n');
    const failed = list.some((s) => ['failure', 'error'].includes(s.state));
    const pending = list.some((s) => s.state === 'pending');
    return { stdout: `${text}\n`, status: failed ? 1 : pending ? 8 : 0 };
  }
  if (sub === 'edit') {
    const p = parse(args, []);
    const pr = findPr(state, p.pos[0], cwd);
    const body = bodyFrom(p);
    if (body !== undefined) pr.body = body;
    const title = p.one('--title', '-t');
    if (title !== undefined) pr.title = title;
    const base = p.one('--base', '-B');
    if (base !== undefined) {
      if (!tip(state, base)) throw new GhError(`fake gh: no branch ${base} on the remote`);
      pr.baseRefName = base;
    }
    pr.updatedAt = now;
    return { stdout: `${pr.url}\n`, write: true };
  }
  if (sub === 'ready') {
    const p = parse(args, ['--undo']);
    const pr = findPr(state, p.pos[0], cwd);
    pr.isDraft = Boolean(p.one('--undo'));
    return { stdout: '', write: true };
  }
  if (sub === 'close' || sub === 'reopen') {
    const p = parse(args, ['--delete-branch', '-d']);
    const pr = findPr(state, p.pos[0], cwd);
    if (pr.state === 'MERGED') throw new GhError(`Pull request #${pr.number} can't be ${sub}d because it was already merged`);
    pr.state = sub === 'close' ? 'CLOSED' : 'OPEN';
    pr.closedAt = sub === 'close' ? now : null;
    return { stdout: '', write: true };
  }
  if (sub === 'merge') {
    const p = parse(args, ['--squash', '-s', '--merge', '-m', '--rebase', '-r', '--delete-branch', '-d', '--auto', '--admin', '--disable-auto']);
    if (p.one('--auto') || p.one('--admin')) throw new GhError('fake gh: --auto and --admin are not available here');
    const pr = findPr(state, p.pos[0], cwd);
    const method = p.one('--merge', '-m') ? 'merge' : 'squash';
    return { stdout: mergePr(state, pr, method, p.one('--match-head-commit'), p.one('--delete-branch', '-d')), write: true };
  }
  throw new GhError(`fake gh: gh pr ${sub} is not available in this run`, 2);
}

function main(argv, cwd) {
  // Global flags gh accepts anywhere: -R/--repo selects the repository (there is one here).
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '-R' || argv[i] === '--repo') i++;
    else if (/^--repo=/.test(argv[i])) continue;
    else args.push(argv[i]);
  }
  const [group, sub, ...rest] = args;
  if (group === '--version' || group === 'version') return { stdout: 'gh version 2.99.0 (fake, integration runs)\n' };
  if (group === 'auth' && sub === 'status') return { stdout: '', stderr: `github.com\n  ✓ Logged in to github.com account ${readState().login} (fake)\n` };
  if (group === 'auth') throw new GhError(`fake gh: gh auth ${sub} is not available in this run`);
  return lock(() => {
    const state = readState();
    let r;
    if (group === 'api') {
      const apiArgs = [sub, ...rest].filter((a) => a !== undefined);
      const p = parse(apiArgs, ['--paginate', '--include', '-i', '--silent', '--verbose']);
      const { body, write } = api(state, apiArgs);
      r = { stdout: p.one('--silent') ? '' : out(body, p), write };
    } else if (group === 'repo' && sub === 'view') {
      const p = parse(rest, ['--web', '-w']);
      const [owner, name] = state.nwo.split('/');
      const info = { nameWithOwner: state.nwo, name, owner: { login: owner }, url: `https://github.example.test/${state.nwo}`, defaultBranchRef: { name: 'main' }, isPrivate: true, viewerPermission: 'ADMIN' };
      const fields = p.one('--json');
      r = { stdout: fields !== undefined ? out(Object.fromEntries(fields.split(',').map((f) => [f, info[f] ?? null])), p) : `${state.nwo}\n` };
    } else if (group === 'pr') r = prCommand(state, sub, rest, cwd);
    else if (group === 'run' && sub === 'list') r = { stdout: rest.includes('--json') ? '[]\n' : '' };
    else throw new GhError(`fake gh: gh ${[group, sub].filter(Boolean).join(' ')} is not available in this run`, 2);
    if (r.write) writeState(state);
    return r;
  });
}

const cwd = process.cwd();
let result;
try {
  result = main(process.argv.slice(2), cwd);
} catch (err) {
  result = { stdout: '', stderr: `${err.message}\n`, status: err.status ?? 1 };
}
if (env.FAKE_GH_LOG) fs.appendFileSync(env.FAKE_GH_LOG, `${JSON.stringify({ at: new Date().toISOString(), cwd, args: process.argv.slice(2), status: result.status ?? 0, stderr: (result.stderr ?? '').slice(0, 300) })}\n`);
process.stdout.write(result.stdout ?? '');
if (result.stderr) process.stderr.write(result.stderr);
process.exitCode = result.status ?? 0;
