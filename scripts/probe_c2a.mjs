/** probe_c2a.mjs — dump live page state for verification scripting. */
import { spawn } from 'node:child_process';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CDP_PORT = 9223;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForPageUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://localhost:${CDP_PORT}/json`);
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(500);
  }
  throw new Error('no CDP target');
}

const chrome = spawn(CHROME_PATH, [
  `--remote-debugging-port=${CDP_PORT}`, '--headless=new', '--no-first-run',
  '--no-default-browser-check',
  '--user-data-dir=' + process.env.TEMP + '\\c2a-probe-profile', 'about:blank',
], { stdio: 'ignore' });

try {
  const ws = new WebSocket(await waitForPageUrl());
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
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result?.value;
  };

  await send('Page.enable');
  await send('Page.navigate', { url: 'http://localhost:4173/workspace/xps?project=cofe2o4&mode=demo' });
  await sleep(6000);

  const guest = await evaluate(`(() => {
    if (!location.pathname.includes('signin') && !location.pathname.includes('login')) return 'already-authenticated';
    const btn = [...document.querySelectorAll('button')].find(b => /Guest|Researcher/i.test(b.textContent));
    if (btn) { btn.click(); return 'guest-clicked'; }
    return 'no-guest-button';
  })()`);
  console.log('GUEST:', guest);
  await sleep(1500);
  await send('Page.navigate', { url: 'http://localhost:4173/workspace/xps?project=cofe2o4&mode=demo' });
  await sleep(5000);

  const clicked = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => /Reprocess|Re-run|Process/i.test(b.getAttribute('data-tip') || b.getAttribute('aria-label') || ''));
    if (btn && !btn.disabled) { btn.click(); return 'clicked'; }
    return btn ? 'disabled' : 'not-found';
  })()`);
  console.log('PROCESS CLICK:', clicked);
  await sleep(5000);

  const state = await evaluate(`(() => ({
    title: document.title,
    url: location.href,
    bodyLen: document.body.innerText.length,
    hasNotRun: document.body.innerText.includes('Not run'),
    hasDetected: document.body.innerText.includes('Detected'),
    hasMatched: document.body.innerText.includes('Matched'),
    snippet: document.body.innerText.slice(0, 800),
    buttons: [...document.querySelectorAll('button')].map(b => (b.getAttribute('data-tip') || b.getAttribute('aria-label') || b.textContent || '').trim()).filter(Boolean).slice(0, 40),
    selects: [...document.querySelectorAll('select')].map(s => [...s.options].map(o => o.textContent)),
  }))()`);
  console.log(JSON.stringify(state, null, 2));
  ws.close();
} finally {
  chrome.kill();
}
