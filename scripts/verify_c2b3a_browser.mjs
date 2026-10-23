/**
 * verify_c2b3a_browser.mjs — XPS-C2B-3A Browser Verification against Vite production preview.
 *
 * Flow:
 *   1. Navigate to XPS Workspace (demo mode)
 *   2. Process XPS dataset
 *   3. Save session
 *   4. Inspect persisted ProcessingRun: confirm processingAlgorithmVersion = 'xps-processing-v1'
 *   5. Inspect persisted AnalysisSession: confirm processingAlgorithmVersion = 'xps-processing-v1'
 *   6. Reopen exact run in workspace: verify identity survives, no re-execution
 *   7. Navigate to Notebook: verify provenance link, no XRD contamination
 *   8. Navigate to Report: verify provenance link, no XRD contamination
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = process.env.BASE_URL || 'http://localhost:4173';
const CDP_PORT = 9222;

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.callbacks = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.callbacks.has(msg.id)) {
          const cb = this.callbacks.get(msg.id);
          this.callbacks.delete(msg.id);
          if (msg.error) cb.reject(new Error(msg.error.message));
          else cb.resolve(msg.result);
        } else if (msg.method === 'Runtime.exceptionThrown') {
          this.exceptions.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
          this.consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
        }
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
    if (result.exceptionDetails) {
      throw new Error('evaluate failed: ' + JSON.stringify(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text));
    }
    return result.result?.value;
  }
  close() {
    try { this.ws?.close(); } catch {}
  }
}

async function waitForPageUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://localhost:${CDP_PORT}/json`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('CDP page target not found');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const results = { checks: {}, notes: [] };
  const chrome = spawn(CHROME_PATH, [
    `--remote-debugging-port=${CDP_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=' + (process.env.TEMP || 'C:\\TEMP') + '\\c2b3a-chrome-profile',
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    const wsUrl = await waitForPageUrl();
    const cdp = new CDPClient(wsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const workspaceUrl = `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo`;
    results.notes.push(`Navigating to ${workspaceUrl}`);
    await cdp.send('Page.navigate', { url: workspaceUrl });
    await sleep(4000);

    // Auth gate check
    const signedIn = await cdp.evaluate(`(() => {
      if (!location.pathname.includes('signin') && !location.pathname.includes('login')) return 'already-authenticated';
      const btn = [...document.querySelectorAll('button')].find(b => /Guest|Researcher/i.test(b.textContent));
      if (btn) { btn.click(); return 'guest-clicked'; }
      return 'no-guest-button';
    })()`);
    results.notes.push(`Auth: ${signedIn}`);
    if (signedIn === 'guest-clicked') {
      await sleep(1500);
      await cdp.send('Page.navigate', { url: workspaceUrl });
      await sleep(4000);
    }

    // Step 1: Process XPS dataset
    const processed = await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b =>
        /Reprocess|Re-run|Process|Fit Region|Run Analysis/i.test(b.getAttribute('data-tip') || b.getAttribute('aria-label') || b.textContent || '')
      );
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    })()`);
    results.checks.processed = processed;
    await sleep(3000);

    // Step 2: Save session
    const saved = await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b =>
        /Save Session|Save/i.test(b.getAttribute('aria-label') || b.textContent)
      );
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    })()`);
    results.checks.saved = saved;
    await sleep(2500);

    // Step 3: Inspect persisted ProcessingRun
    const persistedRun = await cdp.evaluate(`(() => {
      const raw = localStorage.getItem('difaryx-demo-processing-runs');
      if (!raw) return null;
      const runs = JSON.parse(raw);
      const xpsRuns = runs.filter((r) => r.technique === 'XPS');
      if (!xpsRuns.length) return null;
      const latest = xpsRuns[xpsRuns.length - 1];
      return {
        id: latest.id,
        technique: latest.technique,
        datasetId: latest.datasetId,
        projectId: latest.projectId,
        processingAlgorithmVersion: latest.processingAlgorithmVersion,
        parametersCount: Object.keys(latest.parameters || {}).length,
        hasAlgorithmInParameters: 'processingAlgorithmVersion' in (latest.parameters || {}),
        detectedFeaturesCount: (latest.detectedFeatures || []).length,
      };
    })()`);
    results.checks.persistedRun = persistedRun;

    // Step 4: Inspect persisted AnalysisSession
    const persistedSession = await cdp.evaluate(`(() => {
      const raw = localStorage.getItem('difaryx-analysis-sessions-v1');
      if (!raw) return null;
      const sessions = JSON.parse(raw);
      const xpsSessions = sessions.filter((s) => s.technique === 'xps');
      if (!xpsSessions.length) return null;
      const latest = xpsSessions[xpsSessions.length - 1];
      return {
        analysisId: latest.analysisId,
        technique: latest.technique,
        projectId: latest.projectId,
        processingAlgorithmVersion: latest.processingAlgorithmVersion,
      };
    })()`);
    results.checks.persistedSession = persistedSession;

    // Step 5: Reopen exact record in workspace
    if (persistedRun) {
      const entryId = `notebook-processing-${persistedRun.id}`;
      const reopenUrl = `${BASE_URL}/workspace/xps?project=${persistedRun.projectId}&mode=demo&dataset=${persistedRun.datasetId}&run=${encodeURIComponent(persistedRun.id)}&entry=${encodeURIComponent(entryId)}`;
      await cdp.send('Page.navigate', { url: reopenUrl });
      await sleep(4000);

      results.checks.reopen = await cdp.evaluate(`(() => {
        const text = document.body.innerText;
        return {
          urlHasRunId: location.href.includes('run='),
          isXpsWorkspace: text.includes('XPS') || text.includes('Photoelectron'),
          hasNoXRDContamination: !text.includes('XRD Phase') && !text.includes('CuFe2O4 spinel reference positions'),
        };
      })()`);

      // Step 6: Navigate to Notebook
      const notebookUrl = `${BASE_URL}/notebook?project=${persistedRun.projectId}&mode=demo&dataset=${persistedRun.datasetId}&run=${encodeURIComponent(persistedRun.id)}&entry=${encodeURIComponent(entryId)}`;
      await cdp.send('Page.navigate', { url: notebookUrl });
      await sleep(4000);

      results.checks.notebook = await cdp.evaluate(`(() => {
        const text = document.body.innerText;
        return {
          navigated: location.pathname.includes('notebook'),
          hasXpsIdentity: /XPS/i.test(text),
          hasNoXrdContamination: !text.includes('Technique: XRD'),
        };
      })()`);

      // Step 7: Navigate to Reports
      const reportUrl = `${BASE_URL}/reports?project=${persistedRun.projectId}&mode=demo&dataset=${persistedRun.datasetId}&run=${encodeURIComponent(persistedRun.id)}&entry=${encodeURIComponent(entryId)}`;
      await cdp.send('Page.navigate', { url: reportUrl });
      await sleep(4000);

      results.checks.report = await cdp.evaluate(`(() => {
        const text = document.body.innerText;
        return {
          navigated: location.pathname.includes('report'),
          hasNoXrdContamination: !text.includes('Technique: XRD'),
        };
      })()`);
    }

    results.consoleErrors = cdp.consoleErrors.slice(0, 10);
    results.exceptions = cdp.exceptions.slice(0, 10);
    cdp.close();
  } finally {
    chrome.kill();
  }

  fs.writeFileSync('tmp-c2b3a-browser.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error('BROWSER SMOKE ERROR:', err.message);
  process.exitCode = 1;
});
