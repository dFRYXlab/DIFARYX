/**
 * verify_c2a_xps.mjs — Bounded XPS-C2A browser verification against a
 * production preview (default http://localhost:4173, Chrome CDP port 9222).
 *
 *   A. Unmatched XPS feature renders neutral "—", never a fake 80%.
 *   B. Detected / Matched count chips present and consistent (matched <= detected).
 *   C. Co 2p in region selector; selecting it runs regional processing.
 *   D. C1 round-trip smoke: Save → Reopen → Notebook → Report keeps XPS identity.
 *
 * Browser-only observation. No production behavior is changed.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = process.env.C2A_BASE_URL || 'http://localhost:4173';
const CDP_PORT = 9222;

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl; this.ws = null; this.nextId = 1;
    this.callbacks = new Map(); this.consoleErrors = []; this.exceptions = [];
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
    if (result.exceptionDetails) throw new Error('evaluate failed: ' + JSON.stringify(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text));
    return result.result?.value;
  }
  close() { try { this.ws?.close(); } catch {} }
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

async function waitFor(cdp, expression, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.evaluate(expression)) return true;
    await sleep(500);
  }
  throw new Error('Timed out waiting for: ' + expression);
}
async function main() {
  const results = { checks: {}, notes: [] };
  const chrome = spawn(CHROME_PATH, [
    `--remote-debugging-port=${CDP_PORT}`, '--headless=new', '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=' + process.env.TEMP + '\\c2a-chrome-profile', 'about:blank',
  ], { stdio: 'ignore' });

  try {
    const wsUrl = await waitForPageUrl();
    const cdp = new CDPClient(wsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    // --- XPS workspace, CoFe2O4 project, demo mode ---
    const workspaceUrl = `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo`;
    results.notes.push(`Navigating to ${workspaceUrl}`);
    await cdp.send('Page.navigate', { url: workspaceUrl });
    await sleep(4000);

    // Demo auth gate: continue as guest if redirected to /signin.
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

    const clicked = await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b => /Reprocess|Re-run|Process|Fit Region/i.test(b.getAttribute('data-tip') || b.getAttribute('aria-label') || b.textContent || ''));
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    })()`);
    results.notes.push(`Process button clicked: ${clicked}`);

    await waitFor(cdp, `document.body.innerText.includes('Detected')`, 40000);
    await sleep(1500);

    // --- A. Unmatched confidence representation (Peak List tab) ---
    await cdp.evaluate(`(() => {
      const tab = [...document.querySelectorAll('button')].find(b => /Peak List/i.test(b.textContent));
      if (tab) tab.click();
    })()`);
    await sleep(1500);
    results.checks.A_unmatchedConfidence = await cdp.evaluate(`(() => {
      const tables = [...document.querySelectorAll('table')];
      let tableText = '';
      for (const t of tables) tableText += t.innerText + '\\n';
      const rows = [];
      for (const t of tables) {
        for (const tr of t.querySelectorAll('tbody tr')) rows.push(tr.innerText.replace(/\\s+/g, ' ').trim());
      }
      return {
        hasTable: tables.length > 0,
        rowCount: rows.length,
        confidenceColumn: tableText.includes('Confidence'),
        dashCells: (tableText.match(/—/g) || []).length,
        contains80pct: tableText.includes('80%'),
        sampleRows: rows.slice(0, 6),
      };
    })()`);

    // --- B. Detected / Matched count semantics ---
    const counts = await cdp.evaluate(`(() => {
      const spans = [...document.querySelectorAll('span')];
      const find = (label) => {
        const labelEl = spans.find(s => s.textContent.trim() === label);
        const valueEl = labelEl?.parentElement?.querySelector('span.font-semibold');
        return valueEl ? valueEl.textContent.trim() : null;
      };
      return { detected: find('Detected'), matched: find('Matched'), state: find('State') };
    })()`);
    results.checks.B_countSemantics = counts;
    if (counts.detected !== null && counts.matched !== null) {
      const d = parseInt(counts.detected, 10); const m = parseInt(counts.matched, 10);
      results.checks.B_consistent = Number.isFinite(d) && Number.isFinite(m) && m <= d;
    }
    // Cross-check the rendered counts against the persisted active XPS result lineage.
    results.checks.B_runCrossCheck = await cdp.evaluate(`(() => {
      const raw = localStorage.getItem('difaryx-demo-processing-runs');
      if (!raw) return null;
      const runs = JSON.parse(raw).filter((r) => /xps/i.test(String(r.technique)));
      if (runs.length === 0) return null;
      const run = runs[runs.length - 1];
      return {
        detectedFeatures: (run.detectedFeatures || []).length,
        matchedPeaks: run.matchResult ? run.matchResult.matchedPeaks : null,
      };
    })()`);

    // --- C. Co 2p region selector (Parameters tab) ---
    await cdp.evaluate(`(() => {
      const tab = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Parameters');
      if (tab) tab.click();
    })()`);
    await sleep(1200);

    const regionInfo = await cdp.evaluate(`(() => {
      const selects = [...document.querySelectorAll('select')];
      const target = selects.find(s => [...s.options].some(o => /Co 2p/i.test(o.textContent)));
      if (!target) return { found: false, allOptions: selects.map(s => [...s.options].map(o => o.textContent)) };
      const before = target.value;
      target.value = [...target.options].find(o => /Co 2p/i.test(o.textContent)).value;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return { found: true, before, after: target.value };
    })()`);
    results.checks.C_co2pSelector = regionInfo;

    if (regionInfo.found) {
      await sleep(500);
      results.notes.push('Process after Co 2p select: ' + await cdp.evaluate(`(() => {
        const btn = [...document.querySelectorAll('button')].find(b => /Reprocess|Re-run|Process|Fit Region/i.test(b.getAttribute('data-tip') || b.getAttribute('aria-label') || b.textContent || ''));
        if (btn && !btn.disabled) { btn.click(); return true; }
        return false;
      })()`));
      await sleep(5000);
      results.checks.C_regionState = await cdp.evaluate(`(() => {
        const text = document.body.innerText;
        const tickText = [...document.querySelectorAll('svg text')].map((n) => n.textContent).join(' ');
        return {
          mentionsCo2p: text.includes('Co 2p'),
          mentionsRegionFocus: text.includes('Region focus'),
          mentionsFitting: /Peak fitting/i.test(text),
          stillXps: /XPS/i.test(text),
          hasDetected: text.includes('Detected'),
          hasMatched: text.includes('Matched'),
          axisShowsCoRange: tickText.includes('770') && tickText.includes('820'),
          axisSnippet: tickText.slice(0, 200),
        };
      })()`);

      // Capture the post-Co-2p Detected / Matched chips.
      results.checks.C_counts = await cdp.evaluate(`(() => {
        const spans = [...document.querySelectorAll('span')];
        const find = (label) => {
          const labelEl = spans.find(s => s.textContent.trim() === label);
          const valueEl = labelEl?.parentElement?.querySelector('span.font-semibold');
          return valueEl ? valueEl.textContent.trim() : null;
        };
        return { detected: find('Detected'), matched: find('Matched') };
      })()`);
      results.checks.C_runCrossCheck = await cdp.evaluate(`(() => {
        const raw = localStorage.getItem('difaryx-demo-processing-runs');
        if (!raw) return null;
        const runs = JSON.parse(raw).filter((r) => /xps/i.test(String(r.technique)));
        if (runs.length === 0) return null;
        const run = runs[runs.length - 1];
        return {
          detectedFeatures: (run.detectedFeatures || []).length,
          matchedPeaks: run.matchResult ? run.matchResult.matchedPeaks : null,
          regionParam: run.parameters ? run.parameters.region : null,
        };
      })()`);
    }

    // --- D. C1 round-trip smoke: Save -> Reopen -> Notebook -> Report ---
    const runInfo = await cdp.evaluate(`(() => {
      const raw = localStorage.getItem('difaryx-demo-processing-runs');
      if (!raw) return { found: false };
      const runs = JSON.parse(raw);
      const xpsRuns = runs.filter((r) => /xps/i.test(String(r.technique)));
      const run = xpsRuns[xpsRuns.length - 1];
      if (!run) return { found: false, total: runs.length };
      return { found: true, id: run.id, datasetId: run.datasetId, technique: run.technique, projectId: run.projectId, detectedFeatures: (run.detectedFeatures || []).length, matchedPeaks: run.matchResult ? run.matchResult.matchedPeaks : null, total: runs.length };
    })()`);
    results.checks.D_run = runInfo;

    if (runInfo.found) {
      const entryId = `notebook-processing-${runInfo.id}`;
      const recordUrl = `${BASE_URL}/workspace/xps?project=${runInfo.projectId}&mode=demo&dataset=${runInfo.datasetId}&run=${encodeURIComponent(runInfo.id)}&entry=${encodeURIComponent(entryId)}`;
      // Reopen the persisted record
      await cdp.send('Page.navigate', { url: recordUrl });
      await sleep(4500);
      results.checks.D_reopen = await cdp.evaluate(`(() => {
        const text = document.body.innerText;
        return {
          urlHasRunId: location.href.includes('run='),
          xpsWorkspace: /XPS/i.test(text),
          hasDetected: text.includes('Detected'),
          hasMatched: text.includes('Matched'),
        };
      })()`);

      // Save the reopened XPS record -> notebook entry projection
      results.checks.D_save = await cdp.evaluate(`(() => {
        const btn = [...document.querySelectorAll('button')].find(b => /Save/i.test(b.getAttribute('aria-label') || b.textContent));
        if (btn && !btn.disabled) { btn.click(); return true; }
        return false;
      })()`);
      await sleep(2000);
      results.checks.D_saveFeedback = await cdp.evaluate(`(() => {
        const el = document.querySelector('[role="status"]');
        return el ? el.textContent.trim() : null;
      })()`);
      results.checks.D_notebookEntry = await cdp.evaluate(`(() => {
        const raw = localStorage.getItem('difaryx-workflow-notebook-entries');
        if (!raw) return { found: false };
        const entries = JSON.parse(raw);
        const entry = entries.find((e) => e.id === '${entryId}');
        if (!entry) return { found: false, ids: entries.map((e) => String(e.id)).slice(0, 5) };
        const text = JSON.stringify(entry);
        return {
          found: true,
          processingResultId: entry.processingResultId,
          projectId: entry.projectId,
          hasXpsTechnique: text.includes('Technique: XPS'),
          hasXrdTechnique: text.includes('Technique: XRD'),
          sourceLabel: entry.sourceLabel,
        };
      })()`);

      for (const dest of ['notebook', 'reports']) {
        const url = `${BASE_URL}/${dest}?project=${runInfo.projectId}&mode=demo&dataset=${runInfo.datasetId}&run=${encodeURIComponent(runInfo.id)}&entry=${encodeURIComponent(entryId)}`;
        await cdp.send('Page.navigate', { url });
        await sleep(3500);
        results.checks[`D_${dest}`] = await cdp.evaluate(`(() => {
          const text = document.body.innerText;
          return {
            navigated: true,
            hasXpsIdentity: text.includes('Technique: XPS') || text.includes('XPS Analysis'),
            hasXrdSubstitution: text.includes('Technique: XRD'),
            mentionsProcessingRun: /Processing run/i.test(text),
          };
        })()`);
      }
    }

    // --- E. Missing-XPS fail-closed smoke (project without an XPS dataset) ---
    await cdp.send('Page.navigate', { url: `${BASE_URL}/workspace/xps?project=nife2o4&mode=demo` });
    await sleep(4000);
    results.checks.E_missingXps = await cdp.evaluate(`(() => {
      const text = document.body.innerText;
      return {
        stateNotRun: text.includes('Not run'),
        noDetectedChip: !/[\s\S]*Detected/.test('') && !text.includes('Detected'),
        noMatchedChip: !text.includes('Matched'),
        featuresZeroDetected: /0 detected/.test(text),
        noDatasetNotice: /No XPS dataset|Add or select XPS/i.test(text),
        noXrdScienceSkill: !/XRD Science Skill/i.test(text),
      };
    })()`);
    results.consoleErrors = cdp.consoleErrors.slice(0, 10);
    results.exceptions = cdp.exceptions.slice(0, 10);
    cdp.close();
  } finally {
    chrome.kill();
  }

  fs.writeFileSync('tmp-c2a-browser.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error('BROWSER VERIFICATION ERROR:', err.message);
  process.exitCode = 1;
});

