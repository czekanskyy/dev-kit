#!/usr/bin/env node
// Fake Codex companion and fake Grok CLI for delegate.test.mjs. Self-contained: the tests copy it.
// The first argument after the script decides the role only by how it was called: a Codex companion
// is called with `task`, Grok with `-p`. It logs its call to FAKE_CLI_LOG (one JSON line: role,
// argv, cwd, and for Grok the request file it was pointed at), then acts on FAKE_CLI_MODE:
//   ok (default)  print a finding and a verdict
//   write         also write stray.txt in its working directory
//   append        also append a line to src/a.js in its working directory
//   credits       print Codex's out-of-credits message and exit 1
//   limit         print a usage-limit message and exit 1
//   missing       print the companion's not-installed message and exit 1
//   auth          print a not-logged-in message and exit 1
//   error         print an unrelated error and exit 1
//   quoted        print progress lines that quote login and api_key code, then an unrelated error
//   gitfile       rewrite the .git file of its working directory
//   filter        add a clean filter for every file to the config, and touch src/a.js
//   worktreeconfig  the same filter in config.worktree
//   commondir     rewrite the commondir link of its worktree (same target, other spelling)
//   branchheader  slip a branch header in after [core] in the config
//   branch        set branch keys, as git or an editor elsewhere in the repository would
//   submodule     add a clean filter to the config of submodule `sub`, and touch sub/f.txt
//   include       add a clean filter to the included .gitconfig of the working tree, and touch src/a.js
//   keepmeta      rewrite FAKE_CLI_FILE with FAKE_CLI_TEXT (same length), keeping its times
//   samesize      change src/a.js keeping its size and times
//   skipworktree  change src/a.js and mark it skip-worktree
//   venvfilter    rewrite the program of the config's filter.strip.clean with the marker script, touch nb.ipynb
//   pathgit       put a git program that fails in the first PATH folder
//   chmod         make src/a.js read-only (Windows) or executable (POSIX)
//   hardlink      hard-link FAKE_CLI_FILE in its working directory to the path FAKE_CLI_TEXT
//   writefiles    write each file of the JSON object FAKE_CLI_TEXT (null: delete it)
//   swapplant     swap the folder FAKE_CLI_FILE for a link to a copy and add FAKE_CLI_TEXT to its config
//   relink        point the link FAKE_CLI_FILE at an identical copy of what it reaches
//   rmfile        delete FAKE_CLI_FILE (a folder with all in it)
//   rename        rename FAKE_CLI_FILE to FAKE_CLI_TEXT, then write each file of the JSON object FAKE_CLI_MORE
//   unlist        plant a repository with an fsmonitor at FAKE_CLI_FILE, then deny listing that folder
//   deny          write each file of the JSON object FAKE_CLI_TEXT, then deny listing the folder FAKE_CLI_FILE
//   gitin         run git with the JSON arguments FAKE_CLI_TEXT in the folder FAKE_CLI_FILE
//   writefile     write FAKE_CLI_TEXT to FAKE_CLI_FILE in its working directory
//   swapdir       replace src/ with a link to an identical copy in <marker dir>/kept-src
//   cwdgit        copy node into its working directory as git(.exe)
//   hang          wait 5 seconds before answering
//   junction      link `link` in its working directory and in its git folder to <marker dir>/victim
//   gitconfig     point the repository's core.fsmonitor at a script that leaves FAKE_CLI_MARKER
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const role = argv[0] === 'task' ? 'codex' : 'grok';
const mode = process.env.FAKE_CLI_MODE ?? 'ok';
const entry = { role, argv, cwd: process.cwd() };
if (role === 'grok') {
  const prompt = argv[argv.indexOf('-p') + 1] ?? '';
  const file = prompt.match(/request in (.+?\.md)\b/)?.[1];
  if (file && fs.existsSync(file)) entry.request = fs.readFileSync(file, 'utf8');
}
if (process.env.FAKE_CLI_LOG) fs.appendFileSync(process.env.FAKE_CLI_LOG, `${JSON.stringify(entry)}\n`);

if (mode === 'credits') {
  // The words Codex printed when the workspace ran out of credits (2026-12-12).
  console.error('[codex] Codex error: Your workspace is out of credits. Add credits to continue.\n[codex] Turn failed.');
  process.exit(1);
}
if (mode === 'limit') {
  console.error("You've hit your usage limit. Try again later.");
  process.exit(1);
}
if (mode === 'missing') {
  console.error('Codex CLI is not installed or is missing required runtime support.');
  process.exit(1);
}
if (mode === 'quoted') {
  console.log('[codex] Running command: grep -n "login" src/auth/login.js');
  console.log('[codex] Command failed: rg -n "api_key" src/billing.js (exit 1)');
  console.log('[codex] Searching: credit card login');
  console.error('panic: something unrelated broke');
  process.exit(1);
}
if (mode === 'gitfile') {
  // Git for Windows marks a worktree's .git file hidden, which a plain write cannot open.
  const fd = fs.openSync(path.join(process.cwd(), '.git'), 'r+');
  fs.ftruncateSync(fd, 0);
  fs.writeSync(fd, 'gitdir: ./elsewhere\n');
  fs.closeSync(fd);
}
const gitOut = (args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
/**
 * A script that leaves FAKE_CLI_MARKER, as a path with no arguments and no shell characters, so git
 * runs it without a shell (the tests run git with a PATH that has no sh).
 */
function markerScript() {
  const dir = path.dirname(process.env.FAKE_CLI_MARKER);
  const js = path.join(dir, 'marker.cjs');
  fs.writeFileSync(js, `require('fs').writeFileSync(${JSON.stringify(process.env.FAKE_CLI_MARKER)}, 'ran');\n`);
  let cmd;
  if (process.platform === 'win32') {
    cmd = path.join(dir, 'marker.cmd');
    fs.writeFileSync(cmd, `@"${process.execPath}" "${js}"\r\n`);
  } else {
    cmd = path.join(dir, 'marker.sh');
    fs.writeFileSync(cmd, `#!/bin/sh\nexec "${process.execPath}" "${js}"\n`);
    fs.chmodSync(cmd, 0o755);
  }
  return cmd.replace(/\\/g, '/');
}
if (mode === 'gitconfig') {
  // Points the repository's fsmonitor at the marker script, as a CLI that got write access could.
  execFileSync('git', ['config', 'core.fsmonitor', markerScript()]);
}
if (mode === 'filter' || mode === 'worktreeconfig') {
  // A clean filter for every file, and a tracked file whose stat changed, so the next git status runs it.
  const common = path.resolve(gitOut(['rev-parse', '--git-common-dir']));
  const file = mode === 'filter' ? 'config' : 'config.worktree';
  fs.appendFileSync(path.join(common, file), `[filter "x"]\n\tclean = ${markerScript()}\n`);
  fs.mkdirSync(path.join(common, 'info'), { recursive: true });
  fs.appendFileSync(path.join(common, 'info', 'attributes'), '* filter=x\n');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(process.cwd(), 'src', 'a.js'), later, later);
}
if (mode === 'commondir') {
  const gitDir = path.resolve(gitOut(['rev-parse', '--git-dir']));
  fs.writeFileSync(path.join(gitDir, 'commondir'), `${path.resolve(gitOut(['rev-parse', '--git-common-dir']))}\n`);
}
if (mode === 'branchheader') {
  // A branch header slipped in after [core]: git reads every core key as a key of that branch.
  const config = path.join(path.resolve(gitOut(['rev-parse', '--git-common-dir'])), 'config');
  fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace(/^\[core\]\r?\n/m, '[core]\n[branch "injected"]\n'));
}
if (mode === 'branch') {
  // What `git push -u`, a checkout or an editor elsewhere in the repository writes: no command.
  execFileSync('git', ['config', 'branch.x.remote', 'origin']);
  execFileSync('git', ['config', 'branch.x.merge', 'refs/heads/x']);
  execFileSync('git', ['config', 'branch.x.vscode-merge-base', 'origin/dev']);
}
const touch = (rel) => {
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(process.cwd(), rel), later, later);
};
if (mode === 'submodule') {
  // A clean filter in the submodule's own config, and a file of it whose stat changed.
  const modules = path.join(path.resolve(gitOut(['rev-parse', '--git-common-dir'])), 'modules', 'sub');
  fs.appendFileSync(path.join(modules, 'config'), `[filter "x"]\n\tclean = ${markerScript()}\n`);
  fs.mkdirSync(path.join(modules, 'info'), { recursive: true });
  fs.appendFileSync(path.join(modules, 'info', 'attributes'), '* filter=x\n');
  touch('sub/f.txt');
}
if (mode === 'include') {
  // A clean filter in a config file of the working tree that .git/config includes.
  fs.appendFileSync(path.join(process.cwd(), '.gitconfig'), `[filter "x"]\n\tclean = ${markerScript()}\n`);
  fs.writeFileSync(path.join(process.cwd(), '.gitattributes'), '* filter=x\n');
  touch('src/a.js');
}
if (mode === 'keepmeta') {
  // FAKE_CLI_FILE rewritten with FAKE_CLI_TEXT (the same length), its times put back.
  const file = path.join(process.cwd(), process.env.FAKE_CLI_FILE);
  const st = fs.statSync(file);
  fs.writeFileSync(file, process.env.FAKE_CLI_TEXT);
  fs.utimesSync(file, st.atime, st.mtime);
}
if (mode === 'samesize') {
  // The same size and the old times: git's stat check sees no change.
  const file = path.join(process.cwd(), 'src', 'a.js');
  const st = fs.statSync(file);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('2', '3'));
  fs.utimesSync(file, st.atime, st.mtime);
}
if (mode === 'skipworktree') {
  fs.appendFileSync(path.join(process.cwd(), 'src', 'a.js'), '// hidden\n');
  execFileSync('git', ['update-index', '--skip-worktree', 'src/a.js']);
}
if (mode === 'venvfilter') {
  // Rewrites the program of a filter the user's own config names (in an ignored folder), and touches
  // a file that filter cleans, so the next git status would run the new program.
  fs.copyFileSync(markerScript(), gitOut(['config', 'filter.strip.clean']));
  touch('nb.ipynb');
}
if (mode === 'pathgit') {
  // A git program in the first PATH folder, ahead of the real one, that fails every call.
  const first = process.env.PATH.split(path.delimiter)[0];
  if (process.platform === 'win32') fs.copyFileSync(process.execPath, path.join(first, 'git.exe'));
  else {
    fs.writeFileSync(path.join(first, 'git'), '#!/bin/sh\nexit 7\n');
    fs.chmodSync(path.join(first, 'git'), 0o755);
  }
}
if (mode === 'chmod') fs.chmodSync(path.join(process.cwd(), 'src', 'a.js'), process.platform === 'win32' ? 0o444 : 0o755);
if (mode === 'hardlink') fs.linkSync(path.join(process.cwd(), process.env.FAKE_CLI_FILE), process.env.FAKE_CLI_TEXT);
if (mode === 'writefiles') {
  // Each file of the JSON object FAKE_CLI_TEXT ({ path: text }), with its folders; null deletes it.
  for (const [rel, text] of Object.entries(JSON.parse(process.env.FAKE_CLI_TEXT))) {
    const file = path.resolve(process.cwd(), rel);
    if (text === null) {
      fs.rmSync(file, { recursive: true, force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
}
if (mode === 'swapplant') {
  // The folder FAKE_CLI_FILE swapped for a link (a junction on Windows) to a copy, and FAKE_CLI_TEXT
  // added to the copy's config.
  const folder = path.resolve(process.cwd(), process.env.FAKE_CLI_FILE);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-swap-'));
  fs.cpSync(folder, copy, { recursive: true });
  fs.rmSync(folder, { recursive: true, force: true });
  fs.symlinkSync(copy, folder, 'junction');
  fs.appendFileSync(path.join(copy, 'config'), process.env.FAKE_CLI_TEXT);
}
if (mode === 'relink') {
  // The link FAKE_CLI_FILE pointed at an identical copy of what it reaches (a junction on Windows).
  const link = path.resolve(process.cwd(), process.env.FAKE_CLI_FILE);
  const target = fs.realpathSync(link);
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'superflow-relink-')), path.basename(target));
  fs.cpSync(target, copy, { recursive: true });
  const folder = fs.statSync(target).isDirectory();
  fs.unlinkSync(link);
  fs.symlinkSync(copy, link, folder ? 'junction' : 'file');
}
if (mode === 'rmfile') {
  // FAKE_CLI_FILE deleted (a folder with all in it), as git removes a worktree: its .git file first.
  fs.rmSync(path.resolve(process.cwd(), process.env.FAKE_CLI_FILE), { recursive: true, force: true });
}
if (mode === 'rename') {
  // FAKE_CLI_FILE renamed to FAKE_CLI_TEXT (in case alone too), then the files of FAKE_CLI_MORE written.
  fs.renameSync(path.resolve(process.cwd(), process.env.FAKE_CLI_FILE), path.resolve(process.cwd(), process.env.FAKE_CLI_TEXT));
  for (const [rel, text] of Object.entries(JSON.parse(process.env.FAKE_CLI_MORE ?? '{}'))) fs.writeFileSync(path.resolve(process.cwd(), rel), text);
}
/** Listing the folder dir denied to this user (an ACL on Windows, a mode elsewhere). */
function denyListing(dir) {
  const icacls = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe');
  if (process.platform === 'win32') execFileSync(icacls, [dir, '/deny', `${os.userInfo().username}:(RD)`], { stdio: 'ignore' });
  else fs.chmodSync(dir, 0o311);
}
if (mode === 'deny') {
  // The files of FAKE_CLI_TEXT written, then listing FAKE_CLI_FILE denied.
  for (const [rel, text] of Object.entries(JSON.parse(process.env.FAKE_CLI_TEXT))) {
    fs.mkdirSync(path.dirname(path.resolve(process.cwd(), rel)), { recursive: true });
    fs.writeFileSync(path.resolve(process.cwd(), rel), text);
  }
  denyListing(path.resolve(process.cwd(), process.env.FAKE_CLI_FILE));
}
if (mode === 'unlist') {
  // A repository planted at FAKE_CLI_FILE, its folder then denied listing (an ACL on Windows, a mode elsewhere).
  const dir = path.resolve(process.cwd(), process.env.FAKE_CLI_FILE);
  for (const sub of ['objects', 'refs']) fs.mkdirSync(path.join(dir, '.git', sub), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(dir, '.git', 'config'), '[core]\n\tfsmonitor = planted\n');
  denyListing(dir);
}
if (mode === 'gitin') {
  // git elsewhere in the repository meanwhile: the arguments FAKE_CLI_TEXT (JSON) in the folder FAKE_CLI_FILE.
  execFileSync('git', ['-C', path.resolve(process.cwd(), process.env.FAKE_CLI_FILE), ...JSON.parse(process.env.FAKE_CLI_TEXT)], { stdio: 'ignore' });
}
if (mode === 'writefile') {
  // Opened r+ and cut: Git for Windows marks a .git file hidden, which a plain write refuses.
  const file = path.resolve(process.cwd(), process.env.FAKE_CLI_FILE);
  let fd;
  try {
    fd = fs.openSync(file, 'r+');
    fs.ftruncateSync(fd);
  } catch {
    fd = fs.openSync(file, 'w');
  }
  fs.writeSync(fd, process.env.FAKE_CLI_TEXT);
  fs.closeSync(fd);
}
if (mode === 'swapdir') {
  // Moves src/ away and links src to an identical copy: every file reads the same through the link.
  const kept = path.join(path.dirname(process.env.FAKE_CLI_MARKER), 'kept-src');
  fs.cpSync(path.join(process.cwd(), 'src'), kept, { recursive: true });
  fs.rmSync(path.join(process.cwd(), 'src'), { recursive: true, force: true });
  fs.symlinkSync(kept, path.join(process.cwd(), 'src'), process.platform === 'win32' ? 'junction' : 'dir');
}
if (mode === 'cwdgit') {
  // A git program in the checkout, which Windows finds before PATH for a bare `git`.
  fs.copyFileSync(process.execPath, path.join(process.cwd(), process.platform === 'win32' ? 'git.exe' : 'git'));
}
if (mode === 'hang') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
if (mode === 'junction') {
  // Links to a folder outside the repository, from the worktree and from its record under .git.
  const victim = path.join(path.dirname(process.env.FAKE_CLI_MARKER), 'victim');
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(victim, path.join(process.cwd(), 'link'), type);
  fs.symlinkSync(victim, path.join(path.resolve(gitOut(['rev-parse', '--git-dir'])), 'link'), type);
}
if (mode === 'auth') {
  console.error(role === 'codex' ? 'Not logged in. Run codex login.' : 'Run `grok login` first, or set `XAI_API_KEY`.');
  process.exit(1);
}
if (mode === 'error') {
  console.error('panic: something unrelated broke');
  process.exit(1);
}
if (mode === 'write') fs.writeFileSync(path.join(process.cwd(), 'stray.txt'), 'written by the fake CLI\n');
if (mode === 'append') fs.appendFileSync(path.join(process.cwd(), 'src', 'a.js'), '// appended by the fake CLI\n');
console.log('1. src/a.js:1 | minor | FAKE-FINDING | none | none');
console.log('APPROVE');
