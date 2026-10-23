#!/usr/bin/env node
/**
 * XPS-C2B-3B FINAL ACCEPTANCE — Jev MCP client.
 * EVALUATION ARTIFACT. Uses the EXISTING connected MCP server
 * (mcp-jev-server, registered in .claude/mcp.json as "jev-evaluate")
 * over its stdio JSON-RPC interface. This is not a new integration: the same
 * server command, the same jev_evaluate tool, the same MCP protocol.
 *
 * Reads:      tmp/c2b3b-final-acceptance/xps-authority-evaluation.json
 * Writes:     tmp/c2b3b-final-acceptance/jev-mcp-results.json
 *             tmp/c2b3b-final-acceptance/jev-mcp-log.jsonl (raw request/response)
 *
 * Configuration note: the Vercel AI Gateway evaluation-model endpoint rejects
 * zeroDataRetention=true on the current plan (hobby), so the client uses the
 * supported configuration zeroDataRetention=false. The credential is read from
 * the environment and is never printed, logged, or persisted.
 */

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('.');
const PAYLOADS = path.join(ROOT, 'tmp/c2b3b-final-acceptance/xps-authority-evaluation.json');
const OUT = path.join(ROOT, 'tmp/c2b3b-final-acceptance/jev-mcp-results.json');
const LOG = path.join(ROOT, 'tmp/c2b3b-final-acceptance/jev-mcp-log.jsonl');
const SERVER = path.join(ROOT, 'mcp-jev-server/dist/index.js');

if (!process.env.AI_GATEWAY_API_KEY) {
  console.error('AI_GATEWAY_API_KEY: MISSING — Jev MCP cannot be invoked');
  process.exit(1);
}

const evaluation = JSON.parse(readFileSync(PAYLOADS, 'utf8'));
const requests = [
  ...evaluation.jevPayloads.track1,
  ...evaluation.jevPayloads.track2,
];

// Chunked execution with resume: --offset N --limit M
const argOffset = Number(process.argv[2] ?? 0);
const argLimit = Number(process.argv[3] ?? requests.length);
let results = [];
if (existsSync(OUT)) {
  try {
    results = JSON.parse(readFileSync(OUT, 'utf8')).results ?? [];
  } catch {
    results = [];
  }
}
const doneKeys = new Set(results.filter((r) => r.success).map((r) => r.track + ':' + r.caseId));
const chunk = requests
  .map((p, i) => ({ p, i }))
  .filter(({ p, i }) => i >= argOffset && i < argOffset + argLimit)
  .filter(({ p }) => !doneKeys.has(p.evaluationTrack + ':' + p.caseId))
  .map(({ p }) => p);

const server = spawn('node', [SERVER], {
  env: { ...process.env },
  stdio: ['pipe', 'pipe', 'pipe'],
});

let buffer = '';
let requestId = 0;
const pending = new Map();
const results = [];

server.stdout.on('data', (d) => {
  buffer += d.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

function send(method, params) {
  const id = ++requestId;
  const req = { jsonrpc: '2.0', id, method, params };
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    server.stdin.write(JSON.stringify(req) + '\n');
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);

async function callJev(payload) {
  const args = {
    state: payload.state,
    questions: payload.questions,
    zeroDataRetention: false, // ZDR unsupported on the current plan
  };
  const started = Date.now();
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await send('tools/call', { name: 'jev_evaluate', arguments: args });
      const content = res.result?.content?.[0]?.text;
      const parsed = content ? JSON.parse(content) : null;
      appendLog({
        ts: new Date().toISOString(),
        caseId: payload.caseId,
        track: payload.evaluationTrack,
        request: { state: payload.state, questions: payload.questions },
        response: parsed,
        latencyMs: Date.now() - started,
        attempt,
      });
      return {
        caseId: payload.caseId,
        track: payload.evaluationTrack,
        success: Boolean(parsed?.success),
        answers: parsed?.answers ?? null,
        probabilities: parsed?.probabilities ?? null,
        usage: parsed?.usage ?? null,
        latencyMs: parsed?.latencyMs ?? null,
        generationId:
          parsed?.responseMetadata?.body?.providerMetadata?.gateway?.generationId ?? null,
        error: parsed?.error ?? null,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      appendLog({
        ts: new Date().toISOString(),
        caseId: payload.caseId,
        track: payload.evaluationTrack,
        attempt,
        error: lastErr,
      });
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  return {
    caseId: payload.caseId,
    track: payload.evaluationTrack,
    success: false,
    answers: null,
    probabilities: null,
    usage: null,
    latencyMs: null,
    generationId: null,
    error: lastErr,
  };

async function main() {
  // MCP handshake
  await send('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'c2b3b-acceptance-client', version: '1.0.0' },
  });
  server.stdin.write(
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n'
  );
  const tools = await send('tools/list', {});
  const toolNames = tools.result?.tools?.map((t) => t.name) ?? [];
  console.log('MCP server: ' + SERVER);
  console.log('Registered tools: ' + toolNames.join(', '));
  if (!toolNames.includes('jev_evaluate')) {
    console.error('jev_evaluate tool not registered — aborting');
    process.exit(1);
  }

  let done = 0;
  for (const payload of chunk) {
    const r = await callJev(payload);
    const idx = results.findIndex(
      (x) => x.track === r.track && x.caseId === r.caseId
    );
    if (idx >= 0) results[idx] = r;
    else results.push(r);
    done++;
    console.log(
      '[' + done + '/' + chunk.length + '] ' + r.track + ' ' + r.caseId + ': ' +
      (r.success ? 'ok' : 'ERROR ' + r.error)
    );
    // Persist after every call so chunked runs resume cleanly
    writeFileSync(OUT, JSON.stringify(buildOutput(requests.length), null, 2), 'utf8');
  }

  writeFileSync(OUT, JSON.stringify(buildOutput(requests.length), null, 2), 'utf8');
  console.log('Wrote ' + results.length + ' cumulative Jev results to ' + OUT);
  server.kill();
  process.exit(0);
}

function buildOutput(totalRequests) {
  return {
    generatedAt: new Date().toISOString(),
    mcpServer: 'mcp-jev-server (registered as jev-evaluate in .claude/mcp.json)',
    mcpTool: 'jev_evaluate',
    evaluatorModel: 'typesafe-ai/jev via Vercel AI Gateway (experimental_evaluate)',
    zeroDataRetention: false,
    credentialPresent: true,
    totalRequests,
    results,
  };
}

main().catch((err) => {
  console.error('Jev MCP evaluation failed:', err);
  server.kill();
  process.exit(1);
});

}

        reject(new Error(`timeout waiting for ${method} (id ${id})`));
      }
    }, 120000);
  });
}

function appendLog(entry) {
  appendFileSync(LOG, JSON.stringify(entry) + '\n', 'utf8');
}
