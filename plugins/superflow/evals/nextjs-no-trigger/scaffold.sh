#!/usr/bin/env bash
# Workspace for the nextjs no-trigger eval: a plain Node command-line tool, no web framework.
set -euo pipefail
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
