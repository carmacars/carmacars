#!/usr/bin/env node
// REQ-1217 (Dec 18 2026): the agent's CarmaCars connector as a local stdio MCP server. The Agent SDK's own HTTP MCP client did
// not connect from the server container (AG-1030: "No CarmaCars Admin tools were available"; AG-1031 wrote tool calls as text),
// while the runner's plain fetch to the same /api/mcp worked. This relay speaks MCP over stdio (one JSON-RPC message per line)
// and forwards every request to the site with the agent's key, through that same fetch, with the same retries.
//   env: CARMA_SITE, CARMA_RELAY_KEY (this agent's key), CARMA_RELAY_LOG (optional file for one line per failure)
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const SITE = (process.env.CARMA_SITE ?? 'https://carmacars.ca').replace(/\/$/, '');
const KEY = process.env.CARMA_RELAY_KEY ?? '';
const LOG = process.env.CARMA_RELAY_LOG ?? '';
const note = (s) => { if (LOG) try { appendFileSync(LOG, `${new Date().toISOString()} ${s}\n`); } catch { /* the log is optional */ } };

/** One request to the site's connector, tried again twice after a dropped connection. Returns the JSON-RPC answer. */
export async function forward(msg, { site = SITE, key = KEY, f = fetch, waits = [3000, 10_000] } = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await f(`${site}/api/mcp`, {
        method: 'POST', signal: AbortSignal.timeout(120_000),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}`, 'user-agent': 'office-agent/relay' },
        body: JSON.stringify(msg)
      });
      const text = await r.text();
      // a streamed answer carries the JSON on its "data:" line
      const body = text.trimStart().startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
      return JSON.parse(body);
    } catch (e) {
      if (i >= waits.length) throw e;
      await new Promise((ok) => setTimeout(ok, waits[i]));
    }
  }
}

/** The answer to one message from the model's side, or null for a notification. */
export async function handle(msg, opts) {
  if (msg.id === undefined || msg.id === null) return null; // notifications need no answer
  if (msg.method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
  if (msg.method === 'initialize') {
    return { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'carmacars', version: '1' } } };
  }
  try {
    const r = await forward(msg, opts);
    return { ...r, jsonrpc: '2.0', id: msg.id };
  } catch (e) {
    note(`${msg.method}: ${e?.message ?? e}`);
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `The CarmaCars site did not answer (${e?.message ?? e}). Try again, or hand back.` } };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    void handle(msg).then((out) => { if (out) process.stdout.write(JSON.stringify(out) + '\n'); });
  });
}
