// Dedicated Guest Demo browser, exact verified localhost/Preview. Replace the
// SHA placeholder in an ignored copy. Assertions verify behavior, not human UX approval.
async(page)=>{
 const commit='__REVIEW_COMMIT_SHA__';
 if(!/^[0-9a-f]{40}$/.test(commit))throw new Error('Supply the reviewed commit');
 const origin=new URL(page.url()).origin,host=new URL(origin).hostname;
 if(!['127.0.0.1','localhost'].includes(host)&&!host.endsWith('-thenwrps-projects.vercel.app'))throw new Error('Use the verified Demo site');
 const environment=host.endsWith('.vercel.app')?'preview':'local',captures=[],results=[];
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const capture=async(state)=>{await page.evaluate(()=>document.fonts.ready);const viewport=page.viewportSize(),filename=`${environment}-${viewport.width}x${viewport.height}-${state}.png`;await page.screenshot({path:`output/playwright/dg01-project/after/${filename}`,fullPage:true});captures.push({filename,state,commit,origin,route:new URL(page.url()).pathname+new URL(page.url()).search,viewport,expected:'Discoverable same-Project journey, literal names, clear scientific boundaries and usable progressive disclosure'});};
 const noOverflow=async(locator)=>check(!await locator.evaluate(el=>el.scrollWidth>el.clientWidth+1),'Horizontal overflow in reviewed content');
 const scienceRecords=()=>page.evaluate(()=>['difaryx-demo-experiments','difaryx-demo-processing-runs'].map(key=>localStorage.getItem(key)));
 await page.goto(`${origin}/dashboard`);
 await page.getByRole('button',{name:'Continue as Guest / Researcher'}).or(page.getByRole('heading',{name:'Research dashboard'})).first().waitFor();
 if(await page.getByRole('button',{name:'Continue as Guest / Researcher'}).isVisible())await page.getByRole('button',{name:'Continue as Guest / Researcher'}).click();
 const before=await scienceRecords();
 for(const viewport of [{width:1280,height:720},{width:1024,height:900}]){
  await page.setViewportSize(viewport);await page.goto(`${origin}/dashboard`);await page.getByRole('heading',{name:'Research dashboard'}).waitFor();
  const find=page.getByRole('textbox',{name:'Find a project',exact:true});await find.fill('SBA-15');
  check(await page.locator('main a[href^="/project/"]').count()===1,'Project search did not narrow the actual catalog');
  await noOverflow(page.locator('main'));await capture('dashboard');
  await page.locator('main').getByRole('link').filter({has:page.getByText('CuFe₂O₄/SBA-15',{exact:true})}).click();
  const projectHeading=page.getByRole('heading',{level:1,name:'CuFe₂O₄/SBA-15',exact:true});await projectHeading.waitFor();
  check(new URL(page.url()).pathname==='/project/cufe2o4-sba15','Dashboard did not open Project overview');
  const sections=page.getByRole('navigation',{name:'Project sections'});
  await sections.waitFor();
  check(await sections.count()===1,'Duplicate project navigation');
  check(await sections.getByRole('link',{name:'Overview',exact:true}).getAttribute('aria-current')==='page','Current overview is not identified');
  check(!/\b55%|\b85%|Report Readiness|CANDIDATE ASSIGNMENT/.test(await page.locator('main').innerText()),'Decorative score/status clutter remains in the default overview');
  check(await page.getByRole('heading',{name:'Research objective',exact:true}).isVisible(),'Objective is not immediately available');
  check(await page.getByRole('heading',{name:'Next step',exact:true}).isVisible(),'No next action context');
  check((await page.locator('main').innerText()).includes('Ferrite loading uniformity'),'Critical validation gap hidden');
  check((await page.locator('main').innerText()).includes('reviewer approval are not established'),'Demo/scientific boundary hidden');
  check((await page.locator('aside nav').innerText()).indexOf('cu-fe2o4-spinel')<0,'Other Project context leaked');
  await noOverflow(page.locator('main'));await capture('overview');
  const projectDetails=page.locator('summary').filter({hasText:'Project details'});await projectDetails.focus();await projectDetails.press('Enter');
  await page.getByText('Original research objective',{exact:true}).scrollIntoViewIfNeeded();await noOverflow(page.locator('main'));await capture('overview-details');await projectDetails.press('Enter');
  await page.getByRole('heading',{name:'Validation needed',exact:true}).scrollIntoViewIfNeeded();await capture('overview-validation');
  // Journey B begins through visible navigation, never a typed Project URL.
  await sections.getByRole('link',{name:'Evidence registry',exact:true}).click();
  await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();await capture('registry');
  const datasetFind=page.getByRole('textbox',{name:'Find a dataset',exact:true});await datasetFind.fill('CuFe2O4_SBA15_XRD_001.xy');
  check(await page.locator('tbody tr').count()===1,'Dataset search did not narrow source rows');
  const row=page.locator('tbody tr').first();check((await row.innerText()).includes('Source saved'),'Saved source state is missing');
  check((await row.innerText()).includes('Result not verified'),'A seeded saved session was presented as a validated Result');
  check(!await row.getByRole('link',{name:'View evidence',exact:true}).count(),'Duplicate analysis action remains');
  const details=row.getByRole('button',{name:'Details',exact:true});await details.focus();await details.press('Enter');
  check(await details.getAttribute('aria-expanded')==='true','Details failed keyboard activation');
  check(await page.getByRole('region',{name:'Details for CuFe2O4_SBA15_XRD_001.xy',exact:true}).getByText('ANL-2024-000123',{exact:true}).isVisible(),'Exact source identity unavailable in Details');
  await noOverflow(page.locator('[aria-label="Evidence records"]'));await capture('registry-details');
  await row.getByRole('link',{name:'Open analysis',exact:true}).click();
  await page.waitForURL(url=>url.pathname==='/workspace/xrd'&&url.searchParams.get('sessionId')==='ANL-2024-000123'&&url.searchParams.get('project')==='cufe2o4-sba15');
  if(viewport.width<1100)await page.getByRole('button',{name:'Open dataset and pipeline drawer'}).click();
  await page.getByText('CuFe2O4_SBA15_XRD_001.xy',{exact:true}).first().waitFor();await capture('selected-analysis');
  // Journey C: history returns to the actual source Project, then continues normally.
  await page.goBack();await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
  await page.getByRole('navigation',{name:'Project sections'}).getByRole('link',{name:'Overview',exact:true}).click();await projectHeading.waitFor();
  await page.goBack();await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
  await page.goForward();await projectHeading.waitFor();await page.reload();await projectHeading.waitFor();
  const nav=page.getByRole('navigation',{name:'Project sections'});
  await nav.getByRole('link',{name:'Notebook',exact:true}).click();await page.waitForURL(url=>url.pathname==='/notebook'&&url.searchParams.get('project')==='cufe2o4-sba15');
  await page.getByRole('heading',{name:'No linked notebook entry',exact:true}).waitFor();await capture('notebook-handoff');
  await page.goBack();await projectHeading.waitFor();
  await page.getByRole('navigation',{name:'Project sections'}).getByRole('link',{name:'Reports',exact:true}).click();await page.waitForURL(url=>url.pathname==='/reports'&&url.searchParams.get('project')==='cufe2o4-sba15');
  await page.getByRole('heading',{name:'No linked notebook entry for this report',exact:true}).waitFor();await capture('reports-handoff');
  await page.goBack();await projectHeading.waitFor();
  await page.getByRole('navigation',{name:'Project sections'}).getByRole('link',{name:'Analysis',exact:true}).click();await page.waitForURL(url=>url.pathname==='/workspace'&&url.searchParams.get('project')==='cufe2o4-sba15');
  await page.getByRole('heading',{name:'Workspace',exact:true}).waitFor();
  check(await page.getByRole('combobox',{name:'Active project',exact:true}).inputValue()==='cufe2o4-sba15','Analysis launcher selected a different Project');
  await capture('analysis-launcher');await page.goBack();await projectHeading.waitFor();
  check(JSON.stringify(await scienceRecords())===JSON.stringify(before),'Project browsing created/changed an Experiment or processing record');
  results.push({viewport,findAndOpen:'PASS',inspectEvidence:'PASS',returnAndContinue:'PASS',identityAndBoundaries:'PASS',noScientificWrites:'PASS'});
 }
 // Only the negative case uses an explicit nonexistent route.
 await page.goto(`${origin}/project/dg01-not-a-project`);await page.getByRole('heading',{name:'Project not found',exact:true}).waitFor();await capture('unknown-project');
 check(!await page.locator('main a[href*="cu-fe2o4"]').count(),'Unknown Project substituted a different project');
 const touchContext=await page.context().browser().newContext({viewport:{width:1024,height:900},hasTouch:true,storageState:await page.context().storageState()});
 try{const touch=await touchContext.newPage();await touch.goto(`${origin}/project/cufe2o4-sba15/evidence`);const details=touch.getByRole('button',{name:'Details',exact:true}).first();await details.tap();check(await details.getAttribute('aria-expanded')==='true','Touch Details failed');await details.tap();check(await details.getAttribute('aria-expanded')==='false','Touch Details could not close');}finally{await touchContext.close();}
 return{status:'PASS',commit,origin,environment,results,touchDetails:'PASS',captures,humanUxAcceptance:'PENDING'};
}
