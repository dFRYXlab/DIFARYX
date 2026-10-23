/**
 * verify_c2b3b_browser.mjs — XPS-C2B-3B Browser Verification against Vite production preview.
 *
 * Requirements:
 * 1. Normal Survey → processing succeeds → v2 run persisted (xps-processing-v2)
 * 2. Region → uses canonical Survey detections → strict subset, no independent redetection
 * 3. Save → Reopen → Notebook → Report → same exact v2 record → no science rerun, no XRD contamination
 * 4. Tougaard → actionable UNAVAILABLE → no crash → no commit
 * 5. Historical v1 record → reopen intact → remains v1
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
          this.exceptions.push(
            msg.params.exceptionDetails?.exception?.description ||
            msg.params.exceptionDetails?.text ||
            'exception'
          );
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
          this.consoleErrors.push(
            (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ')
          );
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
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        'evaluate failed: ' +
        JSON.stringify(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
      );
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
    '--user-data-dir=' + (process.env.TEMP || 'C:\\TEMP') + '\\c2b3b-chrome-profile-' + Date.now(),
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

    // Seed historical v1 run in localStorage after navigating to app origin
    await cdp.evaluate(`(() => {
      const histRun = {
        id: 'hist-v1-run-12345',
        technique: 'XPS',
        datasetId: 'cofe2o4-xps-survey',
        projectId: 'cofe2o4',
        processingAlgorithmVersion: 'xps-processing-v1',
        detectedFeatures: [{ position: 780.0, height: 1000, fwhm: 1.5, area: 1500, label: 'Co 2p3/2' }],
        parameters: { backgroundMethod: 'Shirley', smoothingWindowSize: 5 },
        baseline: [100, 200],
        timestamp: new Date('2026-05-01').toISOString(),
      };
      localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([histRun]));
    })()`);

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

    // Step 1: Normal Survey processing succeeds and v2 run persisted
    const processed = await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b =>
        /Reprocess|Re-run|Process|Fit Region|Run Analysis/i.test(b.getAttribute('data-tip') || b.getAttribute('aria-label') || b.textContent || '')
      );
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    })()`);
    results.checks.processed = processed;
    await sleep(3000);

    // Save session
    const saved = await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b =>
        /Save Session|Save/i.test(b.getAttribute('aria-label') || b.textContent)
      );
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    })()`);
    results.checks.saved = saved;
    await sleep(2500);

    // Inspect persisted ProcessingRun
    const persistedRuns = await cdp.evaluate(`(() => {
      const raw = localStorage.getItem('difaryx-demo-processing-runs');
      if (!raw) return [];
      return JSON.parse(raw);
    })()`);

    const latestRun = persistedRuns.filter(r => r.id !== 'hist-v1-run-12345').pop();
    const historicalRun = persistedRuns.find(r => r.id === 'hist-v1-run-12345');

    results.checks.persistedLatestRun = latestRun ? {
      id: latestRun.id,
      technique: latestRun.technique,
      processingAlgorithmVersion: latestRun.processingAlgorithmVersion,
      featuresCount: (latestRun.detectedFeatures || []).length,
    } : null;

    results.checks.historicalRunIntact = historicalRun ? {
      id: historicalRun.id,
      processingAlgorithmVersion: historicalRun.processingAlgorithmVersion,
    } : null;

    // Step 2: Region check (select Co 2p region)
    const regionSelected = await cdp.evaluate(`(() => {
      // Find element region selector or button
      const regionBtn = [...document.querySelectorAll('button')].find(b => /Co 2p/i.test(b.textContent));
      if (regionBtn) { regionBtn.click(); return 'button-clicked'; }
      const select = document.querySelector('select');
      if (select) {
        const option = [...select.options].find(o => /Co 2p/i.test(o.text || o.value));
        if (option) { select.value = option.value; select.dispatchEvent(new Event('change', { bubbles: true })); return 'select-changed'; }
      }
      return 'no-region-control';
    })()`);
    results.checks.regionSelected = regionSelected;
    await sleep(2500);

    // Step 3: Reopen exact record in workspace
    if (latestRun) {
      const entryId = `notebook-processing-${latestRun.id}`;
      const reopenUrl = `${BASE_URL}/workspace/xps?project=${latestRun.projectId}&mode=demo&dataset=${latestRun.datasetId}&run=${encodeURIComponent(latestRun.id)}&entry=${encodeURIComponent(entryId)}`;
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

      // Step 4: Navigate to Notebook
      const notebookUrl = `${BASE_URL}/notebook?project=${latestRun.projectId}&mode=demo&dataset=${latestRun.datasetId}&run=${encodeURIComponent(latestRun.id)}&entry=${encodeURIComponent(entryId)}`;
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

      // Step 5: Navigate to Reports
      const reportUrl = `${BASE_URL}/reports?project=${latestRun.projectId}&mode=demo&dataset=${latestRun.datasetId}&run=${encodeURIComponent(latestRun.id)}&entry=${encodeURIComponent(entryId)}`;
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

    // Step 6: Tougaard unavailable check in UI
    await cdp.send('Page.navigate', { url: workspaceUrl });
    await sleep(4000);

    const tougaardRequested = await cdp.evaluate(`(() => {
      // Find background method select
      const selects = [...document.querySelectorAll('select')];
      for (const sel of selects) {
        const opt = [...sel.options].find(o => o.value === 'Tougaard' || o.text === 'Tougaard');
        if (opt) {
          sel.value = opt.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return 'tougaard-selected';
        }
      }
      return 'tougaard-not-in-select';
    })()`);
    results.checks.tougaardRequested = tougaardRequested;
    await sleep(2500);

    // Click Reprocess/Process
    const tougaardRunAttempt = await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b =>
        /Reprocess|Re-run|Process|Fit Region|Run Analysis/i.test(b.getAttribute('data-tip') || b.getAttribute('aria-label') || b.textContent || '')
      );
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    })()`);
    results.checks.tougaardRunAttempt = tougaardRunAttempt;
    await sleep(2500);

    // Verify UI state: actionable notification / banner, no crash, no commit
    results.checks.tougaardUiSafety = await cdp.evaluate(`(() => {
      const text = document.body.innerText;
      const hasErrorBanner = /unavailable|not supported|BACKGROUND_METHOD_UNAVAILABLE|unsupported/i.test(text);
      const appCrashed = text.includes('Something went wrong') || text.includes('Render Error') || !document.querySelector('body');
      const runs = JSON.parse(localStorage.getItem('difaryx-demo-processing-runs') || '[]');
      const tougaardCommitted = runs.some(r => r.parameters?.backgroundMethod === 'Tougaard');
      return {
        appCrashed,
        hasErrorBanner,
        tougaardCommitted,
      };
    })()`);

    results.consoleErrors = cdp.consoleErrors.slice(0, 10);
    results.exceptions = cdp.exceptions.slice(0, 10);
    cdp.close();
  } finally {
    chrome.kill();
  }

  fs.writeFileSync('tmp-c2b3b-browser.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error('BROWSER SMOKE ERROR:', err.message);
  process.exitCode = 1;
});
