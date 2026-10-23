/**
 * verify_c2a_xps2.mjs — follow-up bounded browser verification.
 *
 *   1. Matched-confidence observation: cufe2o4-sba15 XPS, element region,
 *      read real rendered Confidence values from the Peak List.
 *   2. C1 round-trip smoke with the analysis-session route param:
 *      Save -> Reopen -> Notebook -> Report.
 *   3. Co 2p / region selector confirmation on the CoFe2O4 project.
 *
 * Browser-only observation. No production behavior is changed.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = 'http://localhost:4173';
const CDP_PORT = 9224;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const page = (await (await fetch(`http://localhost:${CDP_PORT}/json`)).json()).find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(500);
  }
  throw new Error('no CDP page target');
}

const chrome = spawn(CHROME_PATH, [
  `--remote-debugging-port=${CDP_PORT}`, '--headless=new', '--no-first-run',
  '--no-default-browser-check',
  '--user-data-dir=' + process.env.TEMP + '\\c2a-chrome-profile2', 'about:blank',
], { stdio: 'ignore' });

const results = { checks: {}, notes: [], consoleErrors: [] };

try {
  const ws = new WebSocket(await pageWsUrl());
  let nextId = 1;
  const callbacks = new Map();
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && callbacks.has(msg.id)) {
      const cb = callbacks.get(msg.id); callbacks.delete(msg.id);
      if (msg.error) cb.reject(new Error(msg.error.message)); else cb.resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      results.consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++; callbacks.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');

  async function guestAuth() {
    const state = await evaluate(`(() => {
      if (!location.pathname.includes('signin') && !location.pathname.includes('login')) return 'authed';
      const b = [...document.querySelectorAll('button')].find(x => /Guest|Researcher/i.test(x.textContent));
      if (b) { b.click(); return 'guest'; }
      return 'no-guest';
    })()`);
    if (state === 'guest') { await sleep(1500); }
    return state;
  }

  async function selectRegionAndProcess(regionLabel, url) {
    await send('Page.navigate', { url });
    await sleep(4500);
    await guestAuth();
    await send('Page.navigate', { url });
    await sleep(4500);
    // switch to Parameters tab
    await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Parameters'); if (t) t.click(); })()`);
    await sleep(1200);
    const sel = await evaluate(`(() => {
      const selects = [...document.querySelectorAll('select')];
      const target = selects.find(s => [...s.options].some(o => /${regionLabel}/i.test(o.textContent)));
      if (!target) return { found: false };
      const before = target.value;
      target.value = [...target.options].find(o => /${regionLabel}/i.test(o.textContent)).value;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return { found: true, before, after: target.value };
    })()`);
    await sleep(600);
    const clicked = await evaluate(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => /Fit Region|Reprocess|Re-run/i.test(x.getAttribute('data-tip') || x.getAttribute('aria-label') || ''));
      if (b && !b.disabled) { b.click(); return true; }
      return false;
    })()`);
    await sleep(5000);
    // open Peak List and read confidence cells
    await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => /Peak List/i.test(b.textContent)); if (t) t.click(); })()`);
    await sleep(1500);
    const table = await evaluate(`(() => {
      const spans = [...document.querySelectorAll('span')];
      const find = (label) => {
        const el = spans.find(s => s.textContent.trim() === label);
        const v = el?.parentElement?.querySelector('span.font-semibold');
        return v ? v.textContent.trim() : null;
      };
      const rows = [];
      for (const t of document.querySelectorAll('table')) {
        for (const tr of t.querySelectorAll('tbody tr')) {
          rows.push([...tr.querySelectorAll('td')].map(td => td.innerText.trim()));
        }
      }
      const confidences = rows.map(r => r[r.length - 1]);
      const assignments = rows.map(r => r[r.length - 2]);
      return {
        headerRow: [...document.querySelectorAll('table th')].map(th => th.innerText.trim()),
        detected: find('Detected'), matched: find('Matched'),
        rowCount: rows.length,
        nonDashConfidences: confidences.filter(c => c !== '—' && c !== ''),
        distinctConfidences: [...new Set(confidences.filter(c => c !== '—' && c !== ''))],
        sampleRows: rows.slice(0, 4),
        nonDashAssignments: assignments.filter(a => a !== '—' && a !== '').slice(0, 5),
      };
    })()`);
    return { sel, clicked, table };
  }
// ---- 1. Matched-confidence observation on cufe2o4-sba15 ----
  const cu = await selectRegionAndProcess('Cu 2p', `${BASE_URL}/workspace/xps?project=cufe2o4-sba15&mode=demo`);
  results.checks.F1_cu2p = cu;
  results.notes.push(`Cu 2p: selector ${JSON.stringify(cu.sel)} process=${cu.clicked} detected=${cu.table.detected} matched=${cu.table.matched} nonDash=${cu.table.nonDashConfidences.length}`);

  if (cu.table.nonDashConfidences.length === 0) {
    const fe = await selectRegionAndProcess('Fe 2p', `${BASE_URL}/workspace/xps?project=cufe2o4-sba15&mode=demo`);
    results.checks.F2_fe2p = fe;
    results.notes.push(`Fe 2p: detected=${fe.table.detected} matched=${fe.table.matched} nonDash=${fe.table.nonDashConfidences.length}`);
  }

  // ---- 2. C1 round-trip smoke with analysis-session param ----
  await send('Page.navigate', { url: `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo` });
  await sleep(4500);
  await guestAuth();
  await send('Page.navigate', { url: `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo` });
  await sleep(4000);

  const lineage = await evaluate(`(() => {
    const runsRaw = localStorage.getItem('difaryx-demo-processing-runs');
    const sessRaw = localStorage.getItem('difaryx-analysis-sessions-v1');
    const runs = runsRaw ? JSON.parse(runsRaw).filter(r => /xps/i.test(String(r.technique))) : [];
    const sessions = sessRaw ? JSON.parse(sessRaw) : [];
    const run = runs[runs.length - 1];
    if (!run) return { found: false };
    const session = sessions.filter(s => String(s.technique).toLowerCase() === 'xps' && s.projectId === run.projectId).pop();
    return {
      found: true,
      runId: run.id, datasetId: run.datasetId, projectId: run.projectId,
      detectedFeatures: (run.detectedFeatures || []).length,
      analysisId: session ? session.analysisId : null,
      sessionProjectId: session ? session.projectId : null,
      sessionTechnique: session ? session.technique : null,
      runCount: runs.length, sessionCount: sessions.length,
    };
  })()`);
  results.checks.G_lineage = lineage;
  results.notes.push(`lineage: ${JSON.stringify(lineage)}`);
if (lineage.found && lineage.analysisId) {
    const entryId = `notebook-processing-${lineage.runId}`;
    const recordUrl = `${BASE_URL}/workspace/xps?project=${lineage.projectId}&mode=demo&dataset=${lineage.datasetId}`
      + `&run=${encodeURIComponent(lineage.runId)}&analysis=${encodeURIComponent(lineage.analysisId)}&entry=${encodeURIComponent(entryId)}`;
    await send('Page.navigate', { url: recordUrl });
    await sleep(5000);
    results.checks.G_reopen = await evaluate(`(() => {
      const text = document.body.innerText;
      return {
        xpsWorkspace: /XPS Workspace/i.test(text),
        hasDetected: text.includes('Detected'),
        hasMatched: text.includes('Matched'),
        featuresLine: (text.match(/\\d+ detected/) || [null])[0],
        mentionsRunId: text.includes('${lineage.runId}'),
      };
    })()`);

    results.checks.G_saveClicked = await evaluate(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => /Save/i.test(x.getAttribute('aria-label') || x.textContent));
      if (b && !b.disabled) { b.click(); return true; }
      return false;
    })()`);
    await sleep(2500);
    results.checks.G_saveFeedback = await evaluate(`(() => {
      const el = document.querySelector('[role="status"]');
      return el ? el.textContent.trim() : null;
    })()`);
    results.checks.G_notebookEntry = await evaluate(`(() => {
      const raw = localStorage.getItem('difaryx-workflow-notebook-entries');
      if (!raw) return { found: false, reason: 'no-key' };
      const entries = JSON.parse(raw);
      const entry = entries.find(e => e.id === '${entryId}');
      if (!entry) return { found: false, ids: entries.map(e => String(e.id)) };
      const text = JSON.stringify(entry);
      return {
        found: true,
        processingResultId: entry.processingResultId,
        projectId: entry.projectId,
        title: entry.title,
        sourceLabel: entry.sourceLabel,
        hasXpsTechnique: text.includes('Technique: XPS'),
        hasXrdTechnique: text.includes('Technique: XRD'),
      };
    })()`);

    for (const dest of ['notebook', 'reports']) {
      const url = `${BASE_URL}/${dest}?project=${lineage.projectId}&mode=demo&dataset=${lineage.datasetId}`
        + `&run=${encodeURIComponent(lineage.runId)}&analysis=${encodeURIComponent(lineage.analysisId)}&entry=${encodeURIComponent(entryId)}`;
      await send('Page.navigate', { url });
      await sleep(4000);
      results.checks[`G_${dest}`] = await evaluate(`(() => {
        const text = document.body.innerText;
        return {
          hasXpsIdentity: text.includes('Technique: XPS') || text.includes('XPS Analysis'),
          hasXrdSubstitution: text.includes('Technique: XRD'),
          mentionsRunId: text.includes('${lineage.runId}'),
          mentionsSourceFile: /cofe2o4_surface_xps\\.xy/.test(text),
          snippet: text.slice(0, 200).replace(/\\s+/g, ' '),
        };
      })()`);
    }
  }

  // ---- 3. Co 2p selector confirmation on CoFe2O4 ----
  await send('Page.navigate', { url: `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo` });
  await sleep(4500);
  await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Parameters'); if (t) t.click(); })()`);
  await sleep(1200);
  results.checks.H_co2pSelector = await evaluate(`(() => {
    const selects = [...document.querySelectorAll('select')];
    const target = selects.find(s => [...s.options].some(o => /Co 2p/i.test(o.textContent)));
    if (!target) return { found: false, allOptions: selects.map(s => [...s.options].map(o => o.textContent)) };
    return { found: true, options: [...target.options].map(o => o.textContent), selected: target.value };
  })()`);

  fs.writeFileSync('tmp-c2a-browser2.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  ws.close();
} catch (err) {
  console.error('FOLLOW-UP BROWSER ERROR:', err.message);
  fs.writeFileSync('tmp-c2a-browser2.json', JSON.stringify({ ...results, error: err.message }, null, 2));
  process.exitCode = 1;
} finally {
  chrome.kill();
}