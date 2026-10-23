import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = process.env.DIFARYX_AUDIT_BASE_URL ?? 'http://127.0.0.1:4173';
const browserPath = process.env.DIFARYX_BROWSER ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const outputPath = path.resolve(root, process.env.DIFARYX_AUDIT_OUTPUT ?? 'performance-runtime-results-valid.json');
const profileRoot = path.resolve(root, process.env.DIFARYX_AUDIT_PROFILE_ROOT ?? 'tmp/performance-browser-profiles');
const routes = [
  { name: 'landing', path: '/?mode=demo' },
  { name: 'notebook', path: '/notebook?project=cu-fe2o4-spinel&mode=demo' },
  { name: 'reports', path: '/reports?project=cu-fe2o4-spinel&mode=demo' },
  { name: 'workspace', path: '/workspace/xrd?project=cu-fe2o4-spinel&mode=demo' },
];
const selectedRouteNames = (process.env.DIFARYX_AUDIT_ROUTE ?? '').split(',').filter(Boolean);
const auditRoutes = selectedRouteNames.length ? routes.filter((route) => selectedRouteNames.includes(route.name)) : routes;
if (selectedRouteNames.length && auditRoutes.length !== selectedRouteNames.length) throw new Error(`Unknown DIFARYX_AUDIT_ROUTE value: ${selectedRouteNames.join(',')}`);
const runCount = Number(process.env.DIFARYX_AUDIT_RUNS ?? 5);

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.callbacks = new Map();
    this.requests = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
      this.ws.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id && this.callbacks.has(message.id)) {
          const callback = this.callbacks.get(message.id);
          this.callbacks.delete(message.id);
          message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result);
          return;
        }
        if (message.method === 'Network.requestWillBeSent') {
          const request = message.params.request;
          this.requests.set(message.params.requestId, { url: request.url, method: request.method, type: message.params.type, initiator: message.params.initiator?.type ?? null, startTimestamp: message.params.timestamp });
        }
        if (message.method === 'Network.responseReceived') {
          const entry = this.requests.get(message.params.requestId);
          if (entry) Object.assign(entry, { status: message.params.response.status, mimeType: message.params.response.mimeType, fromDiskCache: message.params.response.fromDiskCache, fromServiceWorker: message.params.response.fromServiceWorker, responseTimestamp: message.params.timestamp });
        }
        if (message.method === 'Network.loadingFinished') {
          const entry = this.requests.get(message.params.requestId);
          if (entry) Object.assign(entry, { encodedDataLength: message.params.encodedDataLength, endTimestamp: message.params.timestamp });
        }
        if (message.method === 'Runtime.exceptionThrown') this.exceptions.push(message.params.exceptionDetails?.text ?? 'exception');
        if (message.method === 'Log.entryAdded' && message.params.entry?.level === 'error') this.consoleErrors.push(message.params.entry.text);
      };
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? 'evaluation failed');
    return result.result?.value;
  }
  resetNetworkLog() { this.requests.clear(); this.consoleErrors = []; this.exceptions = []; }
  close() { this.ws.close(); }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function allocatePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
    server.on('error', reject);
  });
}
async function startBrowser(profileName) {
  if (!fs.existsSync(browserPath)) throw new Error(`Browser executable not found: ${browserPath}`);
  const port = await allocatePort();
  const userDataDir = path.join(profileRoot, profileName);
  fs.mkdirSync(userDataDir, { recursive: true });
  const process = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', 'about:blank'], { windowsHide: true });
  let startError = '';
  process.stderr.on('data', (chunk) => { startError += chunk.toString(); });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return { process, port, userDataDir };
    } catch {}
    await sleep(125);
  }
  process.kill();
  throw new Error(`Browser CDP did not start for ${profileName}: ${startError || 'no endpoint'}`);
}

const preload = `(() => {
  localStorage.setItem('demoAuth', 'true');
  localStorage.setItem('demoProfile', JSON.stringify({ name: 'Performance Audit', email: 'performance@difaryx.lab', provider: 'guest' }));
  const state = window.__difaryxPerformanceAudit = { longTasks: [], lcp: [], cls: 0, paint: [], firstInput: [], graphReadyAt: null };
  const observe = (type, callback) => { try { new PerformanceObserver((list) => list.getEntries().forEach(callback)).observe({ type, buffered: true }); } catch {} };
  observe('longtask', (entry) => state.longTasks.push({ startTime: Math.round(entry.startTime), duration: Math.round(entry.duration) }));
  observe('largest-contentful-paint', (entry) => state.lcp.push(Math.round(entry.startTime)));
  observe('layout-shift', (entry) => { if (!entry.hadRecentInput) state.cls += entry.value; });
  observe('paint', (entry) => state.paint.push({ name: entry.name, startTime: Math.round(entry.startTime) }));
  observe('first-input', (entry) => state.firstInput.push({ startTime: Math.round(entry.startTime), duration: Math.round(entry.processingStart - entry.startTime) }));
  new MutationObserver(() => { if (state.graphReadyAt === null && document.querySelector('.recharts-wrapper')) state.graphReadyAt = Math.round(performance.now()); }).observe(document, { childList: true, subtree: true });
})();`;

function readinessExpression(routeName) {
  const body = "(document.body?.innerText ?? '')";
  const common = `!(/Configuration Error|must be explicitly configured|Unsupported workspace data mode/i.test(${body})) && document.querySelectorAll('.animate-pulse').length === 0`;
  const routeChecks = {
    landing: `/DIFARYX|Scientific Workflow/i.test(${body}) && document.querySelector('h1')`,
    notebook: `/Notebook Lab|Scientific Memory|No Committed Scientific Workflow|Uploaded evidence not found/i.test(${body})`,
    reports: `/Report Builder|Reports|Evidence Bundle|No Committed Scientific Workflow/i.test(${body})`,
    workspace: `/Evidence Workspace|Graph data|Scientific Evidence|XRD/i.test(${body}) && document.querySelector('.recharts-wrapper')`,
  };
  return `Boolean(${common} && (${routeChecks[routeName]}))`;
}
async function waitForReady(client, routeName, timeoutMs = 30000) {
  const start = Date.now();
  let lastState = null;
  while (Date.now() - start < timeoutMs) {
    lastState = await client.evaluate(`({ ready: ${readinessExpression(routeName)}, route: location.pathname + location.search, skeletonCount: document.querySelectorAll('.animate-pulse').length, configurationError: /Configuration Error|must be explicitly configured|Unsupported workspace data mode/i.test(document.body?.innerText ?? ''), graphMounted: Boolean(document.querySelector('.recharts-wrapper')), performanceNow: Math.round(performance.now()), bodyPrefix: (document.body?.innerText ?? '').slice(0, 220) })`);
    if (lastState.ready) return { ...lastState, waitMs: Date.now() - start, graphUsableAt: lastState.graphMounted ? lastState.performanceNow : null, timeout: false };
    await sleep(100);
  }
  return { ...lastState, waitMs: Date.now() - start, graphUsableAt: null, timeout: true };
}
function networkRows(client) {
  const entries = [...client.requests.values()].filter((entry) => entry.url.startsWith(baseUrl) || entry.url.startsWith('http://127.0.0.1'));
  const baseline = Math.min(...entries.filter((entry) => entry.type === 'Document').map((entry) => entry.startTimestamp));
  return entries.map((entry) => ({
    name: entry.url.split('/').pop(), url: entry.url, type: entry.type, initiator: entry.initiator, status: entry.status ?? null,
    startMs: entry.startTimestamp ? Math.round((entry.startTimestamp - baseline) * 1000) : null,
    durationMs: entry.endTimestamp && entry.startTimestamp ? Math.round((entry.endTimestamp - entry.startTimestamp) * 1000) : null,
    encodedDataLength: entry.encodedDataLength ?? null, fromDiskCache: Boolean(entry.fromDiskCache), fromServiceWorker: Boolean(entry.fromServiceWorker),
  }));
}
async function collectDocumentLoad({ route, sampleType, run }) {
  const browser = await startBrowser(`${sampleType}-${route.name}-${run}`);
  let client;
  try {
    const page = await (await fetch(`http://127.0.0.1:${browser.port}/json/new`, { method: 'PUT' })).json();
    client = new CDPClient(page.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable'); await client.send('Runtime.enable'); await client.send('Network.enable'); await client.send('Log.enable');
    await client.send('Page.addScriptToEvaluateOnNewDocument', { source: preload });
    const targetUrl = `${baseUrl}${route.path}`;
    if (sampleType === 'warm') {
      client.resetNetworkLog(); await client.send('Page.navigate', { url: targetUrl });
      const prewarm = await waitForReady(client, route.name);
      if (prewarm.timeout || prewarm.configurationError) throw new Error(`Warm precondition failed for ${route.name}: ${JSON.stringify(prewarm)}`);
    }
    client.resetNetworkLog();
    await client.send('Page.navigate', { url: targetUrl });
    const readiness = await waitForReady(client, route.name);
    const metrics = await client.evaluate(`(() => {
      const navigation = performance.getEntriesByType('navigation')[0];
      const resources = performance.getEntriesByType('resource').map((entry) => ({ name: entry.name.split('/').pop(), url: entry.name, startTime: Math.round(entry.startTime), duration: Math.round(entry.duration), transferSize: entry.transferSize || 0, encodedBodySize: entry.encodedBodySize || 0, initiatorType: entry.initiatorType }));
      const audit = window.__difaryxPerformanceAudit || {}; const graph = resources.filter((entry) => /Graph-[^/]+\\.js$/i.test(entry.name));
      return { navigation: navigation ? { type: navigation.type, responseEnd: Math.round(navigation.responseEnd), domContentLoaded: Math.round(navigation.domContentLoadedEventEnd), loadEvent: Math.round(navigation.loadEventEnd), transferSize: navigation.transferSize || 0 } : null, resources, vitals: { lcp: audit.lcp?.at(-1) ?? null, cls: Math.round((audit.cls || 0) * 1000) / 1000, fcp: audit.paint?.find((entry) => entry.name === 'first-contentful-paint')?.startTime ?? null, fid: audit.firstInput?.[0]?.duration ?? null }, longTasks: audit.longTasks ?? [], graph: { mountedAt: audit.graphReadyAt ?? null, resources: graph } };
    })()`);
    return { routeName: route.name, route: route.path, sampleType, run, profileDirectory: browser.userDataDir, readiness, metrics, networkRequests: networkRows(client), consoleErrors: client.consoleErrors, exceptions: client.exceptions };
  } finally { client?.close(); browser.process.kill(); }
}
function summarize(samples) {
  const average = (values) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  return auditRoutes.flatMap((route) => ['cold', 'warm'].map((sampleType) => {
    const rows = samples.filter((sample) => sample.routeName === route.name && sample.sampleType === sampleType);
    return { route: route.name, sampleType, completed: rows.filter((row) => !row.readiness.timeout && !row.readiness.configurationError).length, readinessMsAverage: average(rows.map((row) => row.readiness.waitMs)), domContentLoadedMsAverage: average(rows.map((row) => row.metrics.navigation?.domContentLoaded).filter(Number.isFinite)), loadEventMsAverage: average(rows.map((row) => row.metrics.navigation?.loadEvent).filter(Number.isFinite)), fcpMsAverage: average(rows.map((row) => row.metrics.vitals.fcp).filter(Number.isFinite)), lcpMsAverage: average(rows.map((row) => row.metrics.vitals.lcp).filter(Number.isFinite)), longTaskCount: rows.reduce((count, row) => count + row.metrics.longTasks.length, 0), longestLongTaskMs: Math.max(0, ...rows.flatMap((row) => row.metrics.longTasks.map((task) => task.duration))), graphRequests: rows.reduce((count, row) => count + row.metrics.graph.resources.length, 0), graphUsableMsAverage: average(rows.map((row) => row.readiness.graphUsableAt).filter(Number.isFinite)) };
  }));
}
async function main() {
  fs.mkdirSync(profileRoot, { recursive: true });
  const samples = [];
  for (const sampleType of ['cold', 'warm']) for (let run = 1; run <= runCount; run += 1) for (const route of auditRoutes) samples.push(await collectDocumentLoad({ route, sampleType, run }));
  const result = { generatedAt: new Date().toISOString(), methodology: { baseUrl, browserPath, runCount, routes: auditRoutes, dataMode: 'demo', cold: 'Fresh isolated browser profile for each measured document load.', warm: 'Fresh isolated profile, one successful prewarm document load, then a separately measured cached document load.', note: 'Core Web Vitals are captured only for measured document loads. No SPA transition is represented as a page-load CWV.' }, summary: summarize(samples), samples };
  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ outputPath, summary: result.summary }, null, 2));
}
main().catch((error) => { console.error(error.stack || error); process.exit(1); });
