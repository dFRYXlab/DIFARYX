// Run against an isolated Playwright CLI browser and a local Demo Vite server:
// playwright-cli -s=dg01 run-code --filename scripts/verify_dg01_browser.cjs
// This script creates synthetic, source-free Demo Experiment records in that
// browser only. It does not call a scientific engine or certify server durability.
async (page) => {
  const origin = new URL(page.url()).origin;
  if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw new Error('Local verification only');
  await page.setViewportSize({ width: 1024, height: 900 });
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const records = () => page.evaluate(() => JSON.parse(localStorage.getItem('difaryx-demo-experiments') || '[]'));
  const instrument = () => page.evaluate(() => {
    window.dg01Writes = [];
    window.dg01OriginalSetItem ??= Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      window.dg01Writes.push(key);
      if (window.dg01FailSave && key === 'difaryx-demo-experiments') throw new Error('DG01 injected storage failure');
      return window.dg01OriginalSetItem.call(this, key, value);
    };
  });
  const noWrites = async () => check((await page.evaluate(() => window.dg01Writes.length)) === 0, 'Navigation wrote browser storage');
  const quick = () => page.getByRole('dialog', { name: 'Quick experiment', exact: true });
  const wizard = () => page.getByRole('dialog', { name: 'New experiment', exact: true });
  const open = async (entryLabel) => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button').filter({ has: page.getByRole('heading', { name: 'Quick experiment', exact: true }) }).click();
    await quick().getByRole('button').filter({ has: page.getByRole('heading', { name: entryLabel, exact: true }) }).click();
    check(await quick().getByRole('button', { name: 'Continue', exact: true }).isDisabled(), 'Standalone continuation must be blocked');
    await quick().getByRole('button').filter({ hasText: 'Attach to project' }).click();
    await quick().getByRole('button', { name: 'Continue', exact: true }).click();
    await wizard().waitFor();
  };
  const toReview = async (modeLabel, title) => {
    await wizard().getByLabel('Project', { exact: true }).selectOption('nife2o4');
    await wizard().getByLabel('Experiment title', { exact: true }).fill(title);
    await wizard().getByLabel('Experiment title', { exact: true }).press('Enter');
    check((await records()).length === baseline, 'Enter on Project created a record');
    await wizard().getByRole('button', { name: 'Next', exact: true }).click();
    check((await wizard().innerText()).includes(modeLabel.replace(' Mode', '')), 'Quick mode was replaced');
    await wizard().getByRole('button', { name: 'Next', exact: true }).click();
    await wizard().getByRole('button', { name: /Add dataset later/ }).click();
    await wizard().getByRole('button', { name: 'Next', exact: true }).click();
    await wizard().getByRole('button', { name: 'Next', exact: true }).click();
    await wizard().getByRole('button', { name: 'Create experiment', exact: true }).waitFor();
    await noWrites();
    // Even an implicit native form submission at Review has no write authority.
    await wizard().evaluate(form => form.requestSubmit());
    await noWrites();
    await wizard().getByRole('button', { name: 'Back', exact: true }).click();
    await wizard().getByRole('button', { name: 'Next', exact: true }).click();
    await noWrites();
    check((await wizard().innerText()).includes(modeLabel.replace(' Mode', '')), 'Review lost requested mode');
  };
  await page.goto(`${origin}/dashboard`);
  await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).or(page.getByRole('heading', { name: 'Research dashboard' })).first().waitFor();
  if (await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).isVisible()) {
    await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).click();
  }
  await page.getByRole('heading', { name: 'Research dashboard' }).waitFor();
  let baseline = (await records()).length;
  const completed = [];
  for (const [mode, entry, label] of [
    ['research', 'Research experiment', 'Research Mode'],
    ['rd', 'R&D trial', 'R&D Mode'],
    ['analytical', 'Analytical run', 'Analytical Mode'],
  ]) {
    await instrument();
    await open(entry);
    const title = `DG01 ${mode} ${Date.now()}`;
    await toReview(label, title);
    await wizard().getByRole('button', { name: 'Cancel', exact: true }).click();
    await noWrites();
    check((await records()).length === baseline, 'Cancel persisted a draft');
    // Closing Quick Setup resets prior attachment and type selection.
    await open(entry);
    await toReview(label, title);
    if (mode === 'analytical') await page.screenshot({ path: 'output/playwright/dg01-analytical-review.png', fullPage: true });
    const bounds = await wizard().getByRole('button', { name: 'Create experiment', exact: true }).boundingBox();
    check(Boolean(bounds), 'Create is unreachable');
    await page.mouse.dblclick(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await wizard().waitFor({ state: 'detached' });
    const saved = await records();
    check(saved.length === baseline + 1, 'Explicit double-click did not create exactly one record');
    const record = saved.find(item => item.title === title);
    check(record?.templateMode === mode && record.projectId === 'nife2o4', 'Serialized mode/Project mismatch');
    check(record.datasetIds.length === 0, 'Source-free Create invented a Dataset');
    const writes = await page.evaluate(() => window.dg01Writes);
    check(writes.filter(key => key === 'difaryx-demo-experiments').length === 1, 'Duplicate Experiment write');
    check((await page.locator('main').innerText()).includes('Experiment created in this browser. Add a dataset to start analysis.'), 'Missing truthful acknowledgement');
    baseline = saved.length;
    await page.goto(`${origin}/notebook?project=nife2o4&mode=demo&experiment=${encodeURIComponent(record.id)}`);
    await page.getByRole('button', { name: 'Edit Demo Experiment', exact: true }).click();
    const edit = page.getByRole('dialog', { name: 'Edit experiment', exact: true });
    await edit.waitFor();
    check((await edit.innerText()).includes(label.replace(' Mode', '')), 'Reopen lost saved mode');
    await edit.getByRole('button', { name: 'Cancel', exact: true }).click();
    check((await records()).length === baseline, 'Reopen/Cancel changed record count');
    completed.push(`${mode}: no navigation writes, one Create, exact Project/mode, reload/reopen`);
    await page.goto(`${origin}/dashboard`);
    await page.getByRole('heading', { name: 'Research dashboard' }).waitFor();
  }
  await instrument();
  await open('Analytical run');
  await toReview('Analytical Mode', `DG01 failure ${Date.now()}`);
  await page.evaluate(() => { window.dg01FailSave = true; });
  await wizard().getByRole('button', { name: 'Create experiment', exact: true }).click();
  await wizard().getByRole('alert').waitFor();
  check((await records()).length === baseline, 'Failed write created a record');
  check((await wizard().getByRole('alert').innerText()).includes('confirm the save'), 'Failure was not disclosed');
  await page.evaluate(() => { window.dg01FailSave = false; });
  await wizard().getByRole('button', { name: 'Retry', exact: true }).click();
  await wizard().waitFor({ state: 'detached' });
  check((await records()).length === baseline + 1, 'Retry did not create exactly one record');
  await page.evaluate(() => { Storage.prototype.setItem = window.dg01OriginalSetItem; });
  completed.push('storage failure: no false acknowledgement; retry creates one record');
  for (const [label, destination] of [
    ['Overview', '/project/cu-fe2o4-spinel'], ['Analysis', '/workspace?project=cu-fe2o4-spinel'],
    ['Notebook', '/notebook?project=cu-fe2o4-spinel'], ['Agent & gaps', '/demo/agent?project=cu-fe2o4-spinel'],
    ['Reports', '/reports?project=cu-fe2o4-spinel'],
  ]) {
    await page.goto(`${origin}/project/cufe2o4/evidence`);
    const link = page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: label, exact: true });
    check(await link.getAttribute('href') === destination, `Wrong ${label} context`);
    await link.focus();
    await link.press('Enter');
    await page.waitForURL(`${origin}${destination}`);
    await page.locator('main').waitFor();
    check(!(await page.locator('main').innerText()).includes('Project not found'), `${label} rendered missing context`);
    completed.push(`${label}: keyboard activation reaches same-project destination`);
  }
  await page.goto(`${origin}/project/unknown-dg01/evidence`);
  const nav = page.getByRole('navigation', { name: 'Project sections' });
  await nav.waitFor();
  check(await nav.getByRole('button', { name: /unavailable/i }).count() === 5, 'Unknown Project exposed seeded destinations');
  check(!(await page.locator('main').innerText()).includes('CuFe₂O₄ Spinel'), 'Unknown Project substituted seed title');
  completed.push('unknown Project: disabled destinations and visible explanation');
  await page.screenshot({ path: 'output/playwright/dg01-unavailable-project.png', fullPage: true });
  return { status: 'PASS', scope: 'Demo-local Chromium', viewport: page.viewportSize(), completed };
}
