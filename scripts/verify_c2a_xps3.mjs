/**
 * verify_c2a_xps3.mjs — final bounded browser probe.
 *
 *   I. Co 2p graph region: after selecting Co 2p and processing, read the
 *      rendered x-axis ticks of the XPS graph.
 *   II. Notebook / Report record backlinks for the saved XPS ProcessingRun.
 *
 * Browser-only observation. No production behavior is changed.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = 'http://localhost:4173';
const CDP_PORT = 9225;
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
  '--user-data-dir=' + process.env.TEMP + '\\c2a-chrome-profile3', 'about:blank',
], { stdio: 'ignore' });

const results = { checks: {}, notes: [] };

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
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');

  const wsUrl = `${BASE_URL}/workspace/xps?project=cofe2o4&mode=demo`;
  await send('Page.navigate', { url: wsUrl });
  await sleep(4500);
  await evaluate(`(() => { if (location.pathname.includes('signin')) { const b=[...document.querySelectorAll('button')].find(x=>/Guest|Researcher/i.test(x.textContent)); if (b) b.click(); } })()`);
  await sleep(1500);
  await send('Page.navigate', { url: wsUrl });
  await sleep(4500);

  // Switch back to the graph tab, then select Co 2p and process.
  await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => /Survey Spectrum/i.test(b.textContent)); if (t) t.click(); })()`);
  await sleep(1200);
  const axisBefore = await evaluate(`(() => {
    const ticks = [...document.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick-value')].map(n => n.textContent.trim());
    return { ticks, fallbackText: [...document.querySelectorAll('.recharts-wrapper text')].map(n => n.textContent.trim()).slice(0, 20) };
  })()`);
  results.checks.I_axisBefore = axisBefore;

  await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Parameters'); if (t) t.click(); })()`);
  await sleep(1200);
  await evaluate(`(() => {
    const s = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => /Co 2p/i.test(o.textContent)));
    if (s) { s.value = [...s.options].find(o => /Co 2p/i.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  })()`);
  await sleep(600);
  await evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/Fit Region/i.test(x.getAttribute('data-tip')||x.getAttribute('aria-label')||'')); if (b && !b.disabled) b.click(); })()`);
  await sleep(5500);
  await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => /Survey Spectrum/i.test(b.textContent)); if (t) t.click(); })()`);
  await sleep(2000);

  results.checks.I_axisAfter = await evaluate(`(() => {
    const ticks = [...document.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick-value')].map(n => n.textContent.trim());
    const text = document.body.innerText;
    return {
      ticks,
      allChartText: [...document.querySelectorAll('.recharts-wrapper text')].map(n => n.textContent.trim()).slice(0, 24),
      detected: (text.match(/Detected[\\s\\S]{0,40}/) || [null])[0],
      matched: (text.match(/Matched[\\s\\S]{0,40}/) || [null])[0],
    };
  })()`);

  results.notes.push('Co 2p graph ticks before=' + JSON.stringify(axisBefore.ticks) + ' after=' + JSON.stringify(results.checks.I_axisAfter.ticks));

  fs.writeFileSync('tmp-c2a-browser3.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  ws.close();
} catch (err) {
  console.error('PROBE3 ERROR:', err.message);
  fs.writeFileSync('tmp-c2a-browser3.json', JSON.stringify({ ...results, error: err.message }, null, 2));
  process.exitCode = 1;
} finally {
  chrome.kill();
}