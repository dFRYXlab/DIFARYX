// Playwright CLI function. Replace __REVIEW_COMMIT_SHA__ in an ignored copy
// with the clean reviewed HEAD before running. Captures are synthetic Demo only.
async (page) => {
  const commit = '__REVIEW_COMMIT_SHA__';
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Supply the reviewed commit SHA in an ignored driver copy');
  const origin = new URL(page.url()).origin;
  if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw new Error('Local isolated Demo verification only');
  await page.setViewportSize({ width: 1024, height: 900 });
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const captures = [];
  const capture = async (id, state, expected) => {
    const filename = `${id}-${state}.png`;
    await page.screenshot({ path: `output/playwright/dg01-final/${filename}`, fullPage: true });
    captures.push({ finding: id, filename, route: new URL(page.url()).pathname + new URL(page.url()).search,
      viewport: page.viewportSize(), commit, state, expected });
  };
  const records = () => page.evaluate(() => JSON.parse(localStorage.getItem('difaryx-demo-experiments') || '[]'));
  const results = [];
  await page.goto(`${origin}/dashboard`);
  await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).or(page.getByRole('heading', { name: 'Research dashboard' })).first().waitFor();
  if (await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).isVisible()) {
    await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).click();
  }
  await page.getByRole('heading', { name: 'Research dashboard' }).waitFor();
  for (const source of ['later', 'bundled']) {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button').filter({ has: page.getByRole('heading', { name: 'Quick experiment', exact: true }) }).click();
    const quick = page.getByRole('dialog', { name: 'Quick experiment', exact: true });
    await quick.getByRole('button').filter({ has: page.getByRole('heading', { name: 'Analytical run', exact: true }) }).click();
    await quick.getByRole('button').filter({ hasText: 'Attach to project' }).click();
    await quick.getByRole('button', { name: 'Continue', exact: true }).click();
    const wizard = page.getByRole('dialog', { name: 'New experiment', exact: true });
    await wizard.getByLabel('Project', { exact: true }).selectOption('nife2o4');
    const title = `DG01 F01 ${source} ${Date.now()}`;
    await wizard.getByLabel('Experiment title', { exact: true }).fill(title);
    await wizard.getByRole('button', { name: 'Next', exact: true }).click();
    await wizard.getByRole('button', { name: 'Next', exact: true }).click();
    if (source === 'later') await wizard.getByRole('button', { name: /Add dataset later/ }).click();
    await wizard.getByRole('button', { name: 'Next', exact: true }).click();
    await wizard.getByRole('button', { name: 'Next', exact: true }).click();
    await wizard.getByRole('button', { name: 'Create experiment', exact: true }).waitFor();
    const beforeCount = (await records()).length;
    await page.evaluate(() => {
      window.dg01FinalGet = Storage.prototype.getItem;
      window.dg01FinalSet = Storage.prototype.setItem;
      window.dg01FinalWrites = [];
      let armed = true, failRead = false;
      Storage.prototype.setItem = function(key, value) {
        const result = window.dg01FinalSet.call(this, key, value);
        window.dg01FinalWrites.push(key);
        if (key === 'difaryx-demo-experiments' && armed) { armed = false; failRead = true; }
        return result;
      };
      Storage.prototype.getItem = function(key) {
        if (key === 'difaryx-demo-experiments' && failRead) { failRead = false; throw new Error('Injected one-time post-write readback failure'); }
        return window.dg01FinalGet.call(this, key);
      };
    });
    try {
      await wizard.getByRole('button', { name: 'Create experiment', exact: true }).click();
      await wizard.getByRole('alert').waitFor();
      const afterFailure = await records();
      const original = afterFailure.filter(item => item.title === title);
      check(afterFailure.length === beforeCount + 1 && original.length === 1, 'First write must exist despite missing acknowledgement');
      check((await wizard.getByRole('alert').innerText()).includes('confirm the save'), 'Uncertain save must not be reported as definitely unsaved');
      check(await wizard.getByRole('button', { name: 'Back', exact: true }).isDisabled(), 'Uncertain Create content must remain frozen');
      check(await wizard.getByText('Save unconfirmed', { exact: true }).isVisible(), 'Footer must preserve uncertain persistence');
      const saveDetails = wizard.locator('summary').filter({ hasText: 'Save details' });
      await saveDetails.focus(); await saveDetails.press('Enter');
      check(await saveDetails.evaluate(el => el.parentElement.open), 'Save details are not keyboard accessible during uncertain persistence');
      await saveDetails.press('Enter');
      const writesBeforeRetry = await page.evaluate(() => [...window.dg01FinalWrites]);
      await capture('F01', `${source}-acknowledgement-unavailable`, 'One persisted Experiment; unknown acknowledgement; retain original identity and frozen content for retry');
      await wizard.getByRole('button', { name: 'Retry', exact: true }).click();
      await wizard.waitFor({ state: 'detached' });
      const recovered = (await records()).filter(item => item.title === title);
      const writesAfterRetry = await page.evaluate(() => [...window.dg01FinalWrites]);
      check(JSON.stringify(recovered) === JSON.stringify(original), 'Retry must preserve the exact original record and identity');
      check(JSON.stringify(writesAfterRetry) === JSON.stringify(writesBeforeRetry), 'Acknowledged recovery must not write another Experiment or Dataset');
      check(writesAfterRetry.filter(key => key === 'difaryx-demo-experiments').length === 1, 'Duplicate Experiment persistence');
      check((await records()).length === beforeCount + 1, 'Duplicate record after retry');
      await capture('F01', `${source}-retry-reconciled`, 'Retry acknowledges the same record; exactly one Experiment write, no additional Dataset write');
      results.push({ finding: 'F01', source, status: 'PASS', originalId: original[0].id, recoveredId: recovered[0].id,
        experimentWrites: 1, additionalWritesOnRetry: 0, datasetIds: recovered[0].datasetIds });
    } finally {
      await page.evaluate(() => { Storage.prototype.getItem = window.dg01FinalGet; Storage.prototype.setItem = window.dg01FinalSet; });
    }
  }
  const registry = `${origin}/project/nife2o4/evidence`;
  const resetSessions = () => page.evaluate(async () => {
    const { seedAnalysisSessions } = await import('/src/data/analysisSessions.ts');
    localStorage.setItem('difaryx-analysis-sessions-v1', JSON.stringify(seedAnalysisSessions));
  });
  await resetSessions();
  await page.goto(registry);
  const linkedHref = '/analysis/session/ANL-2024-000126';
  let linked = page.locator('main').first().locator(`a[href="${linkedHref}"]`).first();
  await linked.waitFor();
  await capture('F02', 'linked-session-available', 'Existing same-Project, same-technique Analysis Session enables source links');
  await linked.focus(); await linked.press('Enter');
  await page.waitForURL(url => url.pathname === '/workspace/xps' && url.searchParams.get('sessionId') === 'ANL-2024-000126' && url.searchParams.get('project') === 'nife2o4' && url.searchParams.get('technique') === 'xps');
  check(!(await page.locator('main').first().innerText()).includes('Local session unavailable'), 'Existing source did not open');
  results.push({ finding: 'F02', case: 'existing same-project source', status: 'PASS' });

  await page.goto(registry);
  await page.evaluate(() => localStorage.setItem('difaryx-analysis-sessions-v1', '[]'));
  await page.reload();
  await page.getByText("Some analyses aren't available for this project. Choose an available analysis.", { exact: true }).waitFor();
  check(await page.locator('main').first().locator('a[href*="ANL-2024-000126"]').count() === 0, 'Missing source retained an enabled destination');
  check(await page.locator('main').first().locator('a[href="/workspace/xrd?project=nife2o4"]').count() > 0, 'Valid bundled source was incorrectly disabled');
  await capture('F02', 'missing-session-unavailable', 'Missing Analysis Session has no row or shortcut destination; valid bundled source remains available');
  results.push({ finding: 'F02', case: 'missing source', status: 'PASS', enabledMissingSourceLinks: 0 });

  await resetSessions();
  await page.evaluate(() => {
    const sessions = JSON.parse(localStorage.getItem('difaryx-analysis-sessions-v1'));
    sessions.find(item => item.analysisId === 'ANL-2024-000126').projectId = 'foreign-project';
    localStorage.setItem('difaryx-analysis-sessions-v1', JSON.stringify(sessions));
  });
  await page.reload();
  await page.getByText("Some analyses aren't available for this project. Choose an available analysis.", { exact: true }).waitFor();
  check(await page.locator('main').first().locator('a[href*="ANL-2024-000126"]').count() === 0, 'Foreign Project source retained an enabled destination');
  await capture('F02', 'foreign-project-unavailable', 'A source ID owned by another Project cannot authorize row, View Evidence or Export links');
  results.push({ finding: 'F02', case: 'foreign Project source', status: 'PASS', enabledForeignSourceLinks: 0 });

  await resetSessions(); await page.reload();
  linked = page.locator('main').first().locator(`a[href="${linkedHref}"]`).first();
  await linked.waitFor();
  await page.evaluate(() => localStorage.setItem('difaryx-analysis-sessions-v1', '[]'));
  await linked.click();
  await page.getByRole('alert').filter({ hasText: 'Choose another analysis or reload the registry.' }).waitFor();
  check(page.url() === registry, 'A source deleted after render was opened');
  check(await page.locator('main').first().locator('a[href*="ANL-2024-000126"]').count() === 0, 'Stale destination was not disabled after guard');
  await capture('F02', 'stale-at-click-blocked', 'Revalidate source at activation; remain in current Project, display reason and remove stale links');
  results.push({ finding: 'F02', case: 'source removed after render', status: 'PASS', destinationOpened: false });

  await page.evaluate(() => {
    history.pushState({}, '', '/project/unknown-final/evidence');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('heading', { name: 'Project not found', exact: true }).waitFor();
  check(await page.locator('main').first().locator('a[href*="ANL-2024-000126"]').count() === 0, 'In-place route change retained previous Project links');
  await capture('F02', 'unknown-route-no-stale-project', 'In-place route change exposes no previous Project session or substituted Demo identity');
  results.push({ finding: 'F02', case: 'in-place unknown Project route', status: 'PASS' });
  await resetSessions();
  return { status: 'PASS', commit, scope: 'Synthetic Demo-local Chromium', results, captures };
}
