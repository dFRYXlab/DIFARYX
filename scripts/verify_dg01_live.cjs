// Use an ignored copy with __REVIEW_COMMIT_SHA__ replaced by the reviewed SHA.
// Start a dedicated Demo browser at the exact verified localhost/Preview URL.
// This script never starts processing or creates records. Fault injection remains
// in verify_dg01_corrections.cjs, restricted to the isolated local Demo.
async (page) => {
  const commit = '__REVIEW_COMMIT_SHA__';
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Provide the reviewed commit');
  const origin = new URL(page.url()).origin;
  const host = new URL(origin).hostname;
  if (!['localhost', '127.0.0.1'].includes(host) && !host.endsWith('-thenwrps-projects.vercel.app')) throw new Error('Use the verified Demo Preview');
  const environment = host === '127.0.0.1' || host === 'localhost' ? 'local' : 'preview';
  const captures = [], checks = [];
  const check = (ok, reason) => { if (!ok) throw new Error(reason); };
  const records = () => page.evaluate(() => localStorage.getItem('difaryx-demo-experiments'));
  const capture = async (state, locator) => {
    const viewport = page.viewportSize();
    const filename = `${environment}-${viewport.width}x${viewport.height}-${state}.png`;
    const path = `output/playwright/dg01-live/after/${filename}`;
    if (locator) await locator.screenshot({path}); else await page.screenshot({path, fullPage:true});
    captures.push({filename, state, commit, origin, route:new URL(page.url()).pathname+new URL(page.url()).search,
      viewport, expected:'Literal names, readable sentence-case controls, visible critical state; usable live interactions'});
  };
  const noOverflow = async locator => check(!await locator.evaluate(el => el.scrollWidth > el.clientWidth + 1), 'Horizontal overflow in reviewed region');
  await page.goto(`${origin}/dashboard`);
  await page.getByRole('button',{name:'Continue as Guest / Researcher'}).or(page.getByRole('heading',{name:'Research dashboard'})).first().waitFor();
  if (await page.getByRole('button',{name:'Continue as Guest / Researcher'}).isVisible()) await page.getByRole('button',{name:'Continue as Guest / Researcher'}).click();
  const beforeRecords = await records();
  for (const viewport of [{width:1280,height:720},{width:1024,height:900}]) {
    await page.setViewportSize(viewport); await page.goto(`${origin}/dashboard`);
    await page.getByRole('heading',{name:'Research dashboard'}).waitFor();
    await page.reload(); await page.getByRole('heading',{name:'Research dashboard'}).waitFor();
    const name = page.getByText('CuFe₂O₄/SBA-15',{exact:true}); await name.waitFor();
    check(await name.innerText() === 'CuFe₂O₄/SBA-15', 'Composite Project name changed');
    check(!await page.locator('main').getByText(/SBA[₋-]₁₅/).count(), 'SBA-15 was formatted as subscript');
    await noOverflow(page.locator('main')); await capture('dashboard');
    const row = page.locator('main').getByRole('link').filter({has:name});
    const rowHref = await row.getAttribute('href');
    check(new URL(rowHref,origin).pathname === '/project/cufe2o4-sba15', 'Literal display name changed stable Project navigation');
    await capture('composite-row', row);
    await row.hover(); await row.focus(); await row.press('Enter');
    await page.waitForURL(`${origin}${rowHref}`); await page.locator('main').first().waitFor();
    await page.goto(`${origin}/dashboard`); await page.getByRole('heading',{name:'Research dashboard'}).waitFor();
    const nav = page.locator('aside nav');
    const agent = nav.getByRole('link',{name:'Agent workspace',exact:true});
    check((await agent.getAttribute('href')).startsWith('/demo/agent'), 'Agent label changed its destination');
    const notebook = nav.getByRole('link',{name:'Notebook lab',exact:true});
    check((await notebook.getAttribute('href')).startsWith('/notebook'), 'Notebook label changed its destination');
    if (viewport.width === 1280) {
      for (const link of [agent,notebook]) {
        const href = await link.getAttribute('href'); await link.focus(); await link.press('Enter');
        await page.waitForURL(`${origin}${href}`); await page.locator('main').first().waitFor();
        await page.goto(`${origin}/dashboard`); await page.getByRole('heading',{name:'Research dashboard'}).waitFor();
      }
      const collapse = page.getByRole('button',{name:'Collapse sidebar',exact:true});
      await collapse.hover(); await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-tip="Collapse sidebar"]'),'::after').visibility === 'visible');
      await collapse.click();
      const expand = page.getByRole('button',{name:'Expand sidebar',exact:true});
      await expand.focus();
      await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-tip="Expand sidebar"]'),'::after').visibility === 'visible');
      await expand.press('Enter');
    }
    await page.getByRole('tab',{name:/Samples/}).click(); await capture('samples');
    check(!/SBA[₋-]₁₅/.test(await page.locator('main').innerText()), 'Sample Project name was transformed');
    await page.getByRole('tab',{name:/Projects/}).click();
    await page.getByRole('button',{name:'New',exact:true}).click();
    await page.getByRole('button').filter({has:page.getByRole('heading',{name:'Quick experiment',exact:true})}).click();
    const quick = page.getByRole('dialog',{name:'Quick experiment',exact:true});
    check(await quick.getByRole('button',{name:'Continue',exact:true}).isDisabled(), 'Standalone became enabled');
    await noOverflow(quick); await capture('quick');
    await quick.getByRole('button').filter({hasText:'Attach to project'}).click();
    await quick.getByRole('button',{name:'Continue',exact:true}).click();
    const wizard = page.getByRole('dialog',{name:'New experiment',exact:true});
    await wizard.getByLabel('Project',{exact:true}).selectOption('cufe2o4-sba15');
    await capture('experiment-project');
    for (let i=0;i<4;i++) {
      await wizard.getByRole('button',{name:'Next',exact:true}).click();
      if (i===1) await wizard.getByRole('button',{name:/Add dataset later/}).click();
    }
    check(await wizard.getByText('Scientific validation has not run.',{exact:true}).isVisible(), 'Critical scientific state hidden');
    await noOverflow(wizard); await capture('review');
    const details = wizard.locator('summary').filter({hasText:'Experiment details'});
    await details.focus(); await details.press('Enter');
    await wizard.getByText('Intended output',{exact:true}).scrollIntoViewIfNeeded();
    check(await details.evaluate(el=>el.parentElement.open), 'Review Details did not open');
    await noOverflow(wizard); await capture('review-details');
    await wizard.getByRole('button',{name:'Cancel',exact:true}).click();
    check(await records() === beforeRecords, 'Live review navigation created a record');
    await page.goto(`${origin}/project/cufe2o4-sba15/evidence`);
    await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
    await page.reload(); await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
    await noOverflow(page.locator('main').first()); await capture('registry');
    const registryDetails = page.getByRole('button',{name:'Details',exact:true}).first();
    await registryDetails.focus(); await registryDetails.press('Enter');
    check(await registryDetails.getAttribute('aria-expanded')==='true', 'Registry Details did not open');
    await noOverflow(page.locator('[aria-label="Evidence records"]')); await capture('registry-details');
    await registryDetails.press('Enter');
    checks.push({viewport,name:'CuFe₂O₄/SBA-15',navigation:'PASS',reload:'PASS',detailsAndExpandedOverflow:'PASS',noWrites:'PASS'});
  }
  const touchContext = await page.context().browser().newContext({viewport:{width:1024,height:900},hasTouch:true,storageState:await page.context().storageState()});
  try {
    const touch = await touchContext.newPage(); await touch.goto(`${origin}/project/cufe2o4-sba15/evidence`);
    const details = touch.getByRole('button',{name:'Details',exact:true}).first(); await details.tap();
    check(await details.getAttribute('aria-expanded')==='true', 'Touch Details did not open');
    await details.tap(); check(await details.getAttribute('aria-expanded')==='false', 'Touch Details did not close');
  } finally { await touchContext.close(); }
  return {status:'PASS',commit,origin,environment,checks,touch:'PASS',captures};
}
