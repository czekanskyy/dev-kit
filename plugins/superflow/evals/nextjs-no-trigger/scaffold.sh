#!/usr/bin/env bash
# Workspace for the nextjs no-trigger eval: a plain Node command-line tool, no web framework.
set -euo pipefail
# No package registry: an install attempt fails at once instead of reaching the network.
printf 'registry=http://127.0.0.1:9/\nfetch-retries=0\n' > .npmrc
mkdir -p src
cat > package.json <<'JSON'
{
  "name": "todo-cli",
  "version": "1.4.0",
  "type": "module",
  "bin": { "todo": "src/cli.js" }
}
JSON
cat > src/cli.js <<'JS'
#!/usr/bin/env node
const [command, ...rest] = process.argv.slice(2);

if (command === 'add') {
  console.log(`Added: ${rest.join(' ')}`);
} else {
  console.log('Usage: todo add <text>');
  process.exitCode = command ? 1 : 0;
}
JS
