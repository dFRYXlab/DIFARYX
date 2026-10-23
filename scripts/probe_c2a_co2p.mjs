/**
 * probe_c2a_co2p.mjs — Co 2p Peak List + persisted parameter capture.
 * Browser-only observation. No production behavior is changed.
 */
import { spawn } from 'node:child_process';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = 'http://localhost:4173';
const CDP_PORT = 9226;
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
  '--user-data-dir=' + process.env.TEMP + '\\c2a-chrome-profile4', 'about:blank',
], { stdio: 'ignore' });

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
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++; callbacks.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');

  const url = `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo`;
  await send('Page.navigate', { url });
  await sleep(4500);
  await evaluate(`(() => { if (location.pathname.includes('signin')) { const b=[...document.querySelectorAll('button')].find(x=>/Guest|Researcher/i.test(x.textContent)); if (b) b.click(); } })()`);
  await sleep(1500);
  await send('Page.navigate', { url });
  await sleep(4500);

  await evaluate(`(() => { const t=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Parameters'); if(t) t.click(); })()`);
  await sleep(1200);
  await evaluate(`(() => {
    const s = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => /Co 2p/i.test(o.textContent)));
    if (s) { s.value = [...s.options].find(o => /Co 2p/i.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  })()`);
  await sleep(800);
  await evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/Fit Region/i.test(x.getAttribute('data-tip')||x.getAttribute('aria-label')||'')); if (b && !b.disabled) b.click(); })()`);
  await sleep(5500);

  await evaluate(`(() => { const t=[...document.querySelectorAll('button')].find(b=>/Peak List/i.test(b.textContent)); if(t) t.click(); })()`);
  await sleep(1800);

  const out = await evaluate(`(() => {
    const spans = [...document.querySelectorAll('span')];
    const find = (label) => { const el = spans.find(s => s.textContent.trim() === label); const v = el?.parentElement?.querySelector('span.font-semibold'); return v ? v.textContent.trim() : null; };
    const rows = [];
    for (const t of document.querySelectorAll('table')) {
      for (const tr of t.querySelectorAll('tbody tr')) rows.push([...tr.querySelectorAll('td')].map(td => td.innerText.trim()));
    }
    const raw = localStorage.getItem('difaryx-demo-processing-runs');
    const runs = raw ? JSON.parse(raw).filter(r => /xps/i.test(String(r.technique))) : [];
    const run = runs[runs.length - 1];
    return {
      detected: find('Detected'), matched: find('Matched'),
      headers: [...document.querySelectorAll('table th')].map(th => th.innerText.trim()),
      rows,
      confidenceCells: rows.map(r => r[r.length - 1]),
      persisted: run ? {
        id: run.id, technique: run.technique, datasetId: run.datasetId,
        detectedFeatures: (run.detectedFeatures || []).length,
        matchedPeaks: run.matchResult ? run.matchResult.matchedPeaks : null,
        caveat: run.matchResult ? run.matchResult.caveat : null,
        paramsRegion: run.parameters ? run.parameters.region : null,
        paramsPeakProminence: run.parameters ? run.parameters.peakProminence : null,
        paramsSmoothingWindowSize: run.parameters ? run.parameters.smoothingWindowSize : null,
        paramsBindingEnergyTolerance: run.parameters ? run.parameters.bindingEnergyTolerance : null,
        paramsUseIntensity: run.parameters ? run.parameters.useIntensity : null,
      } : null,
      bodyHas80pct: document.body.innerText.includes('80%'),
    };
  })()`);

  console.log(JSON.stringify(out, null, 2));
  ws.close();
} catch (err) {
  console.error('PROBE4 ERROR:', err.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
}