/**
 * probe_c2a_missing_xps.mjs — missing-XPS fail-closed safe-state probe.
 * Browser-only observation. No production behavior is changed.
 */
import { spawn } from 'node:child_process';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = 'http://localhost:4173';
const CDP_PORT = 9227;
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
  '--user-data-dir=' + process.env.TEMP + '\\c2a-chrome-profile5', 'about:blank',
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

  const url = `${BASE_URL}/workspace/xps?project=nife2o4&mode=demo`;
  await send('Page.navigate', { url });
  await sleep(4500);
  await evaluate(`(() => { if (location.pathname.includes('signin')) { const b=[...document.querySelectorAll('button')].find(x=>/Guest|Researcher/i.test(x.textContent)); if (b) b.click(); } })()`);
  await sleep(1500);
  await send('Page.navigate', { url });
  await sleep(5000);

  const out = await evaluate(`(() => {
    const text = document.body.innerText;
    const charts = [...document.querySelectorAll('.recharts-wrapper')];
    let seriesCount = 0;
    const seriesDetail = [];
    for (const c of charts) {
      for (const sel of ['.recharts-line-curve', '.recharts-area-area', '.recharts-curve', '.recharts-scatter-symbol']) {
        const nodes = c.querySelectorAll(sel);
        seriesCount += nodes.length;
        if (nodes.length) seriesDetail.push(sel + '=' + nodes.length);
      }
    }
    return {
      url: location.href,
      project: new URLSearchParams(location.search).get('project'),
      hasNotRun: text.includes('Not run'),
      featuresZeroDetected: /0 detected/.test(text),
      hasDetectedChip: text.includes('Detected'),
      hasMatchedChip: text.includes('Matched'),
      noDatasetNotice: /No XPS dataset|Add or select XPS/i.test(text),
      xrdScienceSkill: /XRD Science Skill/i.test(text),
      chartCount: charts.length,
      seriesCount,
      seriesDetail,
      evidenceStatusText: (text.match(/EVIDENCE STATUS[\\s\\S]{0,60}/) || [null])[0],
      snippet: text.slice(0, 400).replace(/\\s+/g, ' '),
    };
  })()`);

  console.log(JSON.stringify(out, null, 2));
  ws.close();
} catch (err) {
  console.error('PROBE5 ERROR:', err.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
}