// Dedicated synthetic Demo browser. Replace the SHA in an ignored copy.
// Behavioral/visual evidence supports, but never assigns, Human UX acceptance.
async(page)=>{
 const commit='__REVIEW_COMMIT_SHA__';
 if(!/^[0-9a-f]{40}$/.test(commit))throw new Error('Provide the reviewed commit SHA');
 const origin=new URL(page.url()).origin,host=new URL(origin).hostname;
 if(!['localhost','127.0.0.1'].includes(host)&&!host.endsWith('-thenwrps-projects.vercel.app'))throw new Error('Use the verified Demo origin');
 const environment=host.endsWith('.vercel.app')?'preview':'local',captures=[],results=[];
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const records=()=>page.evaluate(()=>['difaryx-demo-experiments','difaryx-demo-processing-runs'].map(key=>localStorage.getItem(key)));
 const capture=async(state)=>{await page.evaluate(()=>document.fonts.ready);const viewport=page.viewportSize(),filename=`${environment}-${viewport.width}x${viewport.height}-${state}.png`;await page.screenshot({path:`output/playwright/dg01-design/after/${filename}`,fullPage:true});captures.push({filename,commit,state,route:new URL(page.url()).pathname+new URL(page.url()).search,viewport,origin,expected:'Professional grouped surfaces, literal identity, usable actions and visible scientific boundaries; human visual acceptance pending'});};
 const noOverflow=async()=>check(!await page.locator('main').evaluate(el=>el.scrollWidth>el.clientWidth+1),'Main content overflows horizontally');
 await page.goto(`${origin}/dashboard`);
 await page.getByRole('button',{name:'Continue as Guest / Researcher'}).or(page.getByRole('heading',{name:'Research dashboard'})).first().waitFor();
 if(await page.getByRole('button',{name:'Continue as Guest / Researcher'}).isVisible())await page.getByRole('button',{name:'Continue as Guest / Researcher'}).click();
 const before=await records();
 for(const viewport of [{width:1280,height:720},{width:1024,height:900},{width:768,height:900}]){
  await page.setViewportSize(viewport);await page.goto(`${origin}/dashboard`);await page.getByRole('heading',{name:'Research dashboard'}).waitFor();
  await page.getByRole('textbox',{name:'Find a project',exact:true}).fill('SBA-15');
  await page.locator('main').getByRole('link').filter({has:page.getByText('CuFe₂O₄/SBA-15',{exact:true})}).click();
  const overview=page.getByRole('heading',{name:'CuFe₂O₄/SBA-15',exact:true,level:1});await overview.waitFor();
  await page.getByRole('navigation',{name:'Project sections'}).waitFor();
  check(await page.getByRole('heading',{name:'Next step',exact:true}).isVisible(),'Next action context is hidden');
  check((await page.locator('main').innerText()).includes('Ferrite loading uniformity'),'Critical validation gap hidden');
  check(!/SBA-₁₅|55%|85%/.test(await page.locator('main').innerText()),'Identity or decorative score regression');
  await noOverflow();await capture('overview');
  const projectDetails=page.locator('summary').filter({hasText:'Project details'});await projectDetails.focus();await projectDetails.press('Enter');
  await page.getByText('Original research objective',{exact:true}).scrollIntoViewIfNeeded();await noOverflow();await capture('overview-details');await projectDetails.press('Enter');
  await page.getByRole('link',{name:'Inspect evidence',exact:true}).click();await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
  check(new URL(page.url()).pathname==='/project/cufe2o4-sba15/evidence','Contextual action lost Project');
  const row=page.locator('tbody tr').first();
  check((await row.innerText()).includes('Source saved')&&(await row.innerText()).includes('Result not verified'),'Source and scientific Result statuses conflated');
  await noOverflow();await capture('registry');
  const details=row.getByRole('button',{name:'Details',exact:true});await details.focus();await details.press('Enter');
  const panel=page.getByRole('region',{name:'Details for CuFe2O4_SBA15_XRD_001.xy',exact:true});await panel.waitFor();
  check(await details.getAttribute('aria-expanded')==='true','Keyboard disclosure failed');
  check(await panel.getByText('ANL-2024-000123',{exact:true}).isVisible(),'Source identity missing');
  check(await panel.locator('..').getAttribute('colspan')==='4','Details are not in a full-width inspector row');
  await noOverflow();await capture('registry-details');await details.press('Enter');await panel.waitFor({state:'hidden'});check(!await panel.count(),'Inspector did not close');
  const find=page.getByRole('textbox',{name:'Find a dataset',exact:true});await find.fill('no-synthetic-match');
  await page.getByText('No data sources match this search.',{exact:false}).waitFor();await capture('registry-empty-search');
  await page.getByRole('button',{name:'Clear search',exact:true}).click();await find.fill('CuFe2O4_SBA15_XRD_001.xy');
  check(await page.locator('tbody tr').count()===1,'Search did not narrow sources');
  await page.locator('tbody tr').first().getByRole('link',{name:'Open analysis',exact:true}).click();
  await page.waitForURL(url=>url.pathname==='/workspace/xrd'&&url.searchParams.get('sessionId')==='ANL-2024-000123'&&url.searchParams.get('project')==='cufe2o4-sba15');
  if(viewport.width<1100)await page.getByRole('button',{name:'Open dataset and pipeline drawer'}).click();
  await page.getByText('CuFe2O4_SBA15_XRD_001.xy',{exact:true}).first().waitFor();
  await page.goBack();await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
  await page.getByRole('navigation',{name:'Project sections'}).getByRole('link',{name:'Overview',exact:true}).click();await overview.waitFor();
  await page.getByRole('navigation',{name:'Project sections'}).getByRole('link',{name:'Analysis',exact:true}).click();
  const launcher=page.getByRole('heading',{name:'Workspace',exact:true});await launcher.waitFor();
  const selector=page.getByRole('combobox',{name:'Active project',exact:true});check(await selector.inputValue()==='cufe2o4-sba15','Launcher lost Project');
  check(!await page.getByRole('navigation',{name:'Project sections'}).count(),'Workspace duplicates Project section navigation');
  const literalProjectName=await selector.locator('option:checked').innerText();
  check(!/Evidence Available|No Dataset|techniques available/.test(await page.locator('main').innerText()),'Launcher fabricated evidence availability');
  check(await page.locator('main').getByRole('link',{name:'Import data',exact:true}).count()===1,'Duplicate import action');
  await noOverflow();await capture('workspace-cufe');
  for(const [technique,label] of [['xrd','XRD'],['xps','XPS'],['ftir','FTIR'],['raman','Raman']]){
   await page.locator('main').getByRole('link',{name:label,exact:true}).click();
   const switcher=page.getByRole('combobox',{name:'Switch technique workspace',exact:true});await switcher.waitFor();
   check(await switcher.inputValue()===technique,'Wrong rendered technique');
   check(new URL(page.url()).searchParams.get('project')==='cufe2o4-sba15','Technique lost Project');
   await page.goBack();await launcher.waitFor();
  }
  await page.getByRole('link',{name:'Cross-tech comparison',exact:true}).click();await page.getByRole('heading',{name:'Selected scientific sources',exact:true}).waitFor();
  check(await page.getByRole('combobox',{name:'Select project',exact:true}).inputValue()==='cufe2o4-sba15','Rendered Cross-tech selected a different Project');
  check(await page.getByRole('combobox',{name:'Select project',exact:true}).locator('option:checked').innerText()===literalProjectName,'Cross-tech altered the free-form Project name');
  check(new URL(page.url()).searchParams.get('project')==='cufe2o4-sba15','Cross-tech lost Project');if(viewport.width===1280)await capture('cross-tech-handoff');await page.goBack();await launcher.waitFor();
  await selector.selectOption('nife2o4');await page.waitForFunction(()=>document.querySelector('main select')?.value==='nife2o4');check(await selector.inputValue()==='nife2o4','Project selector failed');
  check(await page.locator('main').getByRole('link',{name:'XRD',exact:true}).getAttribute('href')==='/workspace/xrd?project=nife2o4&mode=demo','Operation links retain old Project');
  await noOverflow();await capture('workspace-nife');
  await page.goBack();await launcher.waitFor();await page.waitForFunction(()=>document.querySelector('main select')?.value==='cufe2o4-sba15');check(await selector.inputValue()==='cufe2o4-sba15','Browser Back lost Project');
  await page.goForward();await launcher.waitFor();await page.waitForFunction(()=>document.querySelector('main select')?.value==='nife2o4');check(await selector.inputValue()==='nife2o4','Browser Forward lost Project');
  await page.reload();await launcher.waitFor();check(await selector.inputValue()==='nife2o4','Reload lost Project');
  const importLink=page.locator('main').getByRole('link',{name:'Import data',exact:true});await importLink.focus();await importLink.press('Enter');
  await page.getByRole('heading',{name:'Import Data',exact:true}).waitFor();
  check(!new URL(page.url()).searchParams.has('project'),'Import silently claimed Project attachment');await capture('import-handoff');
  await page.goBack();await launcher.waitFor();
  check(JSON.stringify(await records())===JSON.stringify(before),'Navigation wrote Experiments or processing runs');
  results.push({viewport,projectJourney:'PASS',detailsKeyboard:'PASS',sourceSearch:'PASS',fourRenderedTechniques:'PASS',crossTech:'PASS',projectSwitchHistoryReload:'PASS',importWithoutAttachment:'PASS',noScientificWrites:'PASS'});
 }
 await page.goto(`${origin}/workspace?project=dg01-missing-project`);await page.getByRole('heading',{name:'Project not found',exact:true}).waitFor();
 check(!await page.locator('main a[href^="/workspace/"]').count(),'Unknown Project enabled substituted operations');await capture('workspace-unknown');
 const touchContext=await page.context().browser().newContext({viewport:{width:768,height:900},hasTouch:true,storageState:await page.context().storageState()});
 try{const touch=await touchContext.newPage();await touch.goto(`${origin}/project/cufe2o4-sba15/evidence`);const details=touch.getByRole('button',{name:'Details',exact:true}).first();await details.tap();check(await details.getAttribute('aria-expanded')==='true','Touch inspector failed');await details.tap();check(await details.getAttribute('aria-expanded')==='false','Touch inspector could not close');}finally{await touchContext.close();}
 return{status:'PASS',commit,origin,environment,results,touchDetails:'PASS',captures,humanUxAcceptance:'PENDING'};
}
