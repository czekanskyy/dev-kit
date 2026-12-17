#!/usr/bin/env node
// A stand-in for the desktop app's usage tool in headless integration runs. The night skill reads
// usage through `mcp__ccd_session_mgmt__get_usage`, which only the desktop app provides; without it
// a run reads usage as unreadable and starts no task. Registered under the server name
// `ccd_session_mgmt` (through --mcp-config), this stdio MCP server offers one tool, `get_usage`,
// that reports the percentages in USAGE_WINDOW_PCT and USAGE_WEEKLY_PCT (default 10 and 20).
// Each call is appended to USAGE_LOG when set.

import fs from 'node:fs';
import readline from 'node:readline';

const windowPct = Number(process.env.USAGE_WINDOW_PCT ?? 10);
const weeklyPct = Number(process.env.USAGE_WEEKLY_PCT ?? 20);

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

const TOOL = {
  name: 'get_usage',
  description: 'Current plan usage: the 5-hour window and the weekly limit, as percent used.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

function usageText() {
  const report = {
    five_hour: { utilization: windowPct, resets_at: new Date(Date.now() + 3 * 3600 * 1000).toISOString() },
    seven_day: { utilization: weeklyPct, resets_at: new Date(Date.now() + 4 * 86400 * 1000).toISOString() },
  };
  return `5-hour window: ${windowPct}% used. Weekly limit: ${weeklyPct}% used.\n${JSON.stringify(report)}`;
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = msg;
  if (id === undefined) return; // a notification
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'usage-stand-in', version: '1.0.0' } } });
  } else if (method === 'ping') {
    send({ id, result: {} });
  } else if (method === 'tools/list') {
    send({ id, result: { tools: [TOOL] } });
  } else if (method === 'tools/call') {
    if (params?.name !== TOOL.name) {
      send({ id, error: { code: -32602, message: `unknown tool ${params?.name}` } });
      return;
    }
    if (process.env.USAGE_LOG) fs.appendFileSync(process.env.USAGE_LOG, `${new Date().toISOString()} window=${windowPct} weekly=${weeklyPct}\n`);
    send({ id, result: { content: [{ type: 'text', text: usageText() }] } });
  } else {
    send({ id, error: { code: -32601, message: `method not found: ${method}` } });
  }
});
