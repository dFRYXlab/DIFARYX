// Run an ignored copy with __REVIEW_COMMIT_SHA__ replaced by the clean HEAD.
// Local synthetic Demo only. Assertions cover names, disclosure and visible state.
async (page) => {
  const commit = '__REVIEW_COMMIT_SHA__';
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Supply the reviewed commit SHA');
  const origin = new URL(page.url()).origin;
  if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Local Demo verification only');
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const captures = [];
  const capture = async (state, expected) => {
    const filename = `UX-${state}.png`;
    await page.screenshot({ path: `output/playwright/dg01-ux/${filename}`, fullPage: true });
    captures.push({ task: 'DG-01 UX clarity', state, expected, filename, commit, route: new URL(page.url()).pathname + new URL(page.url()).search, viewport: page.viewportSize() });
  };
  await page.goto(`${origin}/dashboard`);
  await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).or(page.getByRole('heading', { name: 'Research dashboard' })).first().waitFor();
  if (await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).isVisible()) await page.getByRole('button', { name: 'Continue as Guest / Researcher' }).click();
  await page.getByRole('heading', { name: 'Research dashboard' }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await capture('dashboard-entry', 'Project names remain literal; adjacent metadata is concise; New opens the existing experiment entry');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('button').filter({ has: page.getByRole('heading', { name: 'Quick experiment', exact: true }) }).click();
  const quick = page.getByRole('dialog', { name: 'Quick experiment', exact: true });
  check(await quick.getByRole('button', { name: 'Continue', exact: true }).isDisabled(), 'Standalone must not become enabled');
  await capture('quick-setup', 'Short sentence-case choices; Standalone unavailable; Continue requires an explicit Project association');
  await quick.getByRole('button').filter({ has: page.getByRole('heading', { name: 'Analytical run', exact: true }) }).click();
  await quick.getByRole('button').filter({ hasText: 'Attach to project' }).click();
  await quick.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.setViewportSize({ width: 1024, height: 900 });
  const wizard = page.getByRole('dialog', { name: 'New experiment', exact: true });
  await wizard.getByLabel('Project', { exact: true }).selectOption('nife2o4');
  const sampleName = 'NiFe2O4 and α-Fe₂O₃';
  const title = `UX names ${Date.now()}`;
  const filename = 'NiFe2O4__α_01.csv';
  await wizard.getByLabel('Experiment title', { exact: true }).fill(title);
  await wizard.getByLabel('Sample name', { exact: true }).fill(sampleName);
  await capture('experiment-project', 'Relevant Project and mode, required fields and unsaved state; no duplicate floating banner');
  await wizard.getByRole('button', { name: 'Next', exact: true }).click();
  await capture('experiment-mode', 'Short mode choices and optional notes; selected Analytical intent remains unchanged');
  await wizard.getByRole('button', { name: 'Next', exact: true }).click();
  await wizard.getByRole('button', { name: 'Upload a file', exact: false }).click();
  await wizard.getByLabel('Choose file', { exact: true }).setInputFiles({ name: filename, mimeType: 'text/csv', buffer: Buffer.from('2theta,intensity\n' + Array.from({ length: 20 }, (_, i) => `${10 + i},${100 + i}`).join('\n')) });
  await wizard.getByText('File read. Scientific validation has not run.', { exact: true }).waitFor();
  check(await wizard.getByText(filename, { exact: true }).isVisible(), 'Original filename is not shown literally');
  await capture('original-filename', 'Original uploaded filename is read-only and literal; scientific validation status remains visible');
  await wizard.getByRole('button', { name: 'Next', exact: true }).click();
  check(await wizard.getByText('Condition review does not validate scientific results.', { exact: true }).isVisible(), 'Scientific review boundary was hidden');
  const guidance = wizard.locator('summary').filter({ hasText: 'XRD guidance' });
  await guidance.focus(); await guidance.press('Enter');
  check(await guidance.evaluate(el => el.parentElement.open), 'Technique guidance is not keyboard accessible');
  await guidance.press('Enter');
  await capture('conditions', 'Condition review and technique limitations remain visible; supporting guidance opens by keyboard');
  await wizard.getByText('Validation limits', { exact: true }).scrollIntoViewIfNeeded();
  check(await wizard.getByText('Validation limits', { exact: true }).isVisible(), 'Critical condition limits cannot be reached');
  await capture('conditions-limits', 'Critical validation limits remain visible in the scrollable form; footer actions remain reachable');
  await wizard.getByText('Review conditions', { exact: true }).scrollIntoViewIfNeeded();
  await wizard.getByRole('button', { name: 'Next', exact: true }).click();
  check(await wizard.getByText(sampleName, { exact: true }).isVisible(), 'Sample name was transformed');
  check(await wizard.getByText(filename, { exact: true }).isVisible(), 'Review changed original filename');
  check(await wizard.getByText('Scientific validation has not run.', { exact: true }).isVisible(), 'Validation status was hidden');
  check(await wizard.getByText('Unsaved changes', { exact: true }).isVisible(), 'Unsaved state was hidden');
  const defaultText = await wizard.innerText();
  check(!/Workflow mode:|Ready to save|DIFARYX experiment setup|reconcile|original Create identity/.test(defaultText), 'Unnecessary internal explanations remain in default Review');
  check(await wizard.locator('[aria-label="Experiment context"]').count() === 0, 'Review duplicates header context');
  const details = wizard.locator('summary').filter({ hasText: 'Experiment details' });
  await details.focus(); await details.press('Enter');
  check(await wizard.getByText('Intended output', { exact: true }).isVisible(), 'Experiment details are inaccessible');
  await details.press('Enter');
  const overflow = await wizard.evaluate(el => el.scrollWidth > el.clientWidth + 1);
  check(!overflow, 'Experiment dialog has horizontal overflow');
  await capture('experiment-review', 'Literal sample/filename, one Project/Mode summary, visible unsaved and validation status, useful details on demand');
  await wizard.getByRole('button', { name: 'Create experiment', exact: true }).click();
  await wizard.waitFor({ state: 'detached' });
  const saved = await page.evaluate(title => JSON.parse(localStorage.getItem('difaryx-demo-experiments') || '[]').find(record => record.title === title), title);
  check(saved.sampleName === sampleName && saved.fileName === filename && saved.templateMode === 'analytical', 'Name/Unicode/mode did not survive Save');
  await page.goto(`${origin}/notebook?project=nife2o4&mode=demo&experiment=${saved.id}`);
  await page.getByRole('button', { name: 'Edit Demo Experiment', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit experiment', exact: true });
  await edit.getByRole('button', { name: /Project$/ }).click();
  check(await edit.getByLabel('Sample name', { exact: true }).inputValue() === sampleName, 'Reopen changed Unicode/name');
  await edit.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.evaluate(async () => {
    const { seedAnalysisSessions } = await import('/src/data/analysisSessions.ts');
    localStorage.setItem('difaryx-analysis-sessions-v1', JSON.stringify(seedAnalysisSessions));
  });
  await page.goto(`${origin}/project/nife2o4/evidence`);
  const main = page.locator('main').first();
  await main.getByRole('heading', { name: 'Evidence registry', exact: true }).waitFor();
  check(!(await main.innerText()).includes('Mode pattern consistent'), 'Scientific interpretation is attached to the dataset name by default');
  const rowDetails = main.getByRole('button',{name:'Details',exact:true}).first();
  await rowDetails.focus(); await rowDetails.press('Enter');
  check(await main.getByText('Analysis ID', { exact: true }).first().isVisible(), 'Registry provenance cannot be opened with a keyboard');
  await rowDetails.press('Enter');
  check(await main.getByText('Analysis ID', { exact: true }).first().isHidden(), 'Registry provenance remains expanded by default');
  await capture('registry-valid', 'Original dataset names, relevant status/actions; interpretation and provenance under keyboard-accessible Details');

  await page.evaluate(() => localStorage.setItem('difaryx-analysis-sessions-v1', '[]'));
  await page.reload();
  await main.getByRole('alert').filter({ hasText: "Some analyses aren't available" }).waitFor();
  check(await main.locator('a[href*="ANL-2024-000126"]').count() === 0, 'Unavailable source became a dead link');
  await capture('registry-unavailable', 'Unavailable source warning remains visible; Open analysis/View evidence/Export cannot open a missing source');

  await page.evaluate(async ({ sampleName, filename }) => {
    const { seedAnalysisSessions } = await import('/src/data/analysisSessions.ts');
    localStorage.setItem('difaryx-analysis-sessions-v1', JSON.stringify([{ ...seedAnalysisSessions[0], analysisId: 'ux-literal', projectId: 'ux-literal-project', projectName: sampleName, fileName: filename }]));
  }, { sampleName, filename });
  await page.goto(`${origin}/project/ux-literal-project/evidence`);
  await page.getByRole('heading', { name: sampleName, exact: true }).waitFor();
  check(await page.getByRole('heading', { name: sampleName, exact: true }).isVisible(), 'Registry transformed the project name');
  check(await page.locator('table').getByText(filename, { exact: true }).isVisible(), 'Registry transformed the original filename');

  const touchContext = await page.context().browser().newContext({ viewport: { width: 1024, height: 900 }, hasTouch: true });
  try {
    const touch = await touchContext.newPage();
    await touch.goto(`${origin}/signin`);
    await touch.getByRole('button', { name: 'Continue as Guest / Researcher' }).tap();
    await touch.getByRole('heading', { name: 'Research dashboard' }).waitFor();
    await touch.goto(`${origin}/project/nife2o4/evidence`);
    const summary = touch.getByRole('button',{name:'Details',exact:true}).first();
    await summary.tap();
    check(await summary.getAttribute('aria-expanded')==='true', 'Registry Details cannot open by touch');
    await summary.tap();
    check(await summary.getAttribute('aria-expanded')==='false', 'Registry Details cannot close by touch');
  } finally { await touchContext.close(); }
  return { status: 'PASS', commit, literalNames: { sampleName, filename, savedId: saved.id }, keyboardDetails: 'PASS', touchDetails: 'PASS', dialogOverflow: false, captures,
    deferred: ['Search/export behavior outside DG-01', 'Rich-text editors', 'Human comprehension sign-off'] };
}
