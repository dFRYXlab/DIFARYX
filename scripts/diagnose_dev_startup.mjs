import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = process.env.DIFARYX_STARTUP_URL ?? 'http://127.0.0.1:5173/';
const browserPath = process.env.DIFARYX_BROWSER ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileRoot = path.resolve(root, process.env.DIFARYX_STARTUP_PROFILE_ROOT ?? 'tmp/dev-startup-profiles');
const outputPath = path.resolve(root, process.env.DIFARYX_STARTUP_OUTPUT ?? 'tmp/dev-startup-evidence.json');
const waitMs = Number.parseInt(process.env.DIFARYX_STARTUP_WAIT_MS ?? '12000', 10);
const expectedContent = process.env.DIFARYX_STARTUP_EXPECT ?? '';
const profileName = process.env.DIFARYX_STARTUP_PROFILE_NAME ?? `startup-${Date.now()}`;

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

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.waiters = new Map();
    this.network = new Map();
    this.console = [];
    this.exceptions = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
      this.ws.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id && this.waiters.has(message.id)) {
          const waiter = this.waiters.get(message.id);
          this.waiters.delete(message.id);
          message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result);
          return;
        }
        if (message.method === 'Network.requestWillBeSent') {
          this.network.set(message.params.requestId, {
            url: message.params.request.url,
            method: message.params.request.method,
            type: message.params.type,
            initiator: message.params.initiator?.type ?? null,
            status: null,
            completed: false,
            failed: false,
          });
        }
        if (message.method === 'Network.responseReceived') {
          const entry = this.network.get(message.params.requestId);
          if (entry) Object.assign(entry, { status: message.params.response.status, mimeType: message.params.response.mimeType });
        }
        if (message.method === 'Network.loadingFinished') {
          const entry = this.network.get(message.params.requestId);
          if (entry) Object.assign(entry, { completed: true, encodedDataLength: message.params.encodedDataLength });
        }
        if (message.method === 'Network.loadingFailed') {
          const entry = this.network.get(message.params.requestId);
          if (entry) Object.assign(entry, { failed: true, errorText: message.params.errorText });
        }
        if (message.method === 'Runtime.consoleAPICalled') this.console.push({ type: message.params.type, text: message.params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(' ') });
        if (message.method === 'Runtime.exceptionThrown') {
          const detail = message.params.exceptionDetails;
          this.exceptions.push({ text: detail.text, description: detail.exception?.description ?? null, url: detail.url, line: detail.lineNumber, column: detail.columnNumber });
        }
      };
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.waiters.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result?.value;
  }
  close() { this.ws.close(); }
}

const startupProbe = `(() => {
  localStorage.setItem('demoAuth', 'true');
  localStorage.setItem('demoProfile', JSON.stringify({ name: 'Startup Audit', email: 'startup@difaryx.lab', provider: 'guest' }));
  const state = window.__difaryxStartupProbe = { installedAt: performance.now(), rootEvents: [], errors: [], rejections: [] };
  const inspectRoot = () => {
    const root = document.getElementById('root');
    if (!root) return;
    state.rootEvents.push({ at: Math.round(performance.now()), html: root.innerHTML.slice(0, 260), text: root.innerText.slice(0, 120) });
  };
  new MutationObserver(inspectRoot).observe(document, { childList: true, subtree: true });
  window.addEventListener('error', (event) => state.errors.push({ message: event.message, source: event.filename, line: event.lineno, column: event.colno }));
  window.addEventListener('unhandledrejection', (event) => state.rejections.push(String(event.reason)));
  window.addEventListener('DOMContentLoaded', inspectRoot);
})();`;

async function main() {
  fs.mkdirSync(profileRoot, { recursive: true });
  const port = await allocatePort();
  const userDataDir = path.join(profileRoot, profileName);
  const browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank'], { windowsHide: true });
  try {
    let version;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(125); }
    }
    if (!version) throw new Error('Chrome CDP endpoint did not start');
    const page = await (await fetch(`http://127.0.0.1:${port}/json/new`, { method: 'PUT' })).json();
    const client = new CDP(page.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Network.enable');
    await client.send('Runtime.enable');
    await client.send('Log.enable');
    await client.send('Page.addScriptToEvaluateOnNewDocument', { source: startupProbe });
    await client.send('Page.navigate', { url: baseUrl });
    await sleep(waitMs);
    const documentState = await client.evaluate(`(() => {
      const root = document.getElementById('root');
      return {
        readyState: document.readyState,
        rootHtml: root?.innerHTML.slice(0, 500) ?? null,
        rootText: root?.innerText ?? null,
        bootSplashPresent: Boolean(document.querySelector('.difaryx-boot')),
        rootChildCount: root?.childElementCount ?? null,
        expectedContentMatched: ${JSON.stringify(expectedContent)} ? new RegExp(${JSON.stringify(expectedContent)}, 'i').test(document.body?.innerText ?? '') : null,
        startupProbe: window.__difaryxStartupProbe ?? null,
        resources: performance.getEntriesByType('resource').map((entry) => ({ name: entry.name, initiatorType: entry.initiatorType, duration: Math.round(entry.duration), transferSize: entry.transferSize || 0 })),
      };
    })()`);
    const evidence = {
      collectedAt: new Date().toISOString(), baseUrl, userDataDir, documentState,
      network: [...client.network.values()], console: client.console, exceptions: client.exceptions,
    };
    fs.writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify({ outputPath, bootSplashPresent: documentState.bootSplashPresent, pendingRequests: evidence.network.filter((entry) => !entry.completed && !entry.failed).map((entry) => entry.url), exceptions: evidence.exceptions }, null, 2));
    client.close();
  } finally {
    browser.kill();
  }
}

main().catch((error) => { console.error(error.stack || error); process.exit(1); });
