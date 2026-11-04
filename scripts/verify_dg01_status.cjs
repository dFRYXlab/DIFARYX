// Dedicated synthetic Demo browser; bind the exact reviewed SHA in an ignored copy.
async(page)=>{
 const commit='__REVIEW_COMMIT_SHA__';if(!/^[0-9a-f]{40}$/.test(commit))throw new Error('Provide the reviewed SHA');
 const origin=new URL(page.url()).origin,host=new URL(origin).hostname;if(!['localhost','127.0.0.1'].includes(host)&&!host.endsWith('-thenwrps-projects.vercel.app'))throw new Error('Use the verified Demo origin');
 const check=(ok,message)=>{if(!ok)throw new Error(message);},captures=[],results=[],environment=host.endsWith('.vercel.app')?'preview':'local';
 const records=()=>page.evaluate(()=>['difaryx-demo-experiments','difaryx-demo-processing-runs','difaryx-demo-project-notebooks','difaryx-wizard-history'].map(key=>localStorage.getItem(key)));
 const save=async(state,expected)=>{await page.mouse.move(0,0);await page.evaluate(()=>document.fonts.ready);const viewport=page.viewportSize(),filename=`${environment}-${viewport.width}x${viewport.height}-${state}.png`;await page.screenshot({path:`output/playwright/dg01-ih01/after/${filename}`,fullPage:false,scale:'css'});captures.push({task:'IH-01',commit,origin,filename,state,viewport,route:new URL(page.url()).pathname+new URL(page.url()).search,expected});};
 await page.goto(origin+'/dashboard');await page.getByRole('button',{name:'Continue as Guest / Researcher'}).or(page.getByRole('heading',{name:'Research dashboard'})).first().waitFor();if(await page.getByRole('button',{name:'Continue as Guest / Researcher'}).isVisible())await page.getByRole('button',{name:'Continue as Guest / Researcher'}).click();await page.getByRole('heading',{name:'Research dashboard'}).waitFor();const before=await records();
 const openProject=async(search,name)=>{await page.goto(origin+'/dashboard');await page.getByRole('textbox',{name:'Find a project',exact:true}).fill(search);await page.locator('main').getByRole('link').filter({has:page.getByText(name,{exact:true})}).click();await page.getByRole('heading',{name,exact:true}).waitFor();};
 for(const viewport of [{width:1280,height:720},{width:1024,height:900},{width:768,height:900}]){
  await page.setViewportSize(viewport);await openProject('Spinel','CuFe₂O₄ Spinel');
  await page.getByText('Demo export checklist: Ready',{exact:true}).waitFor();
  check(!/Project status:|Report Ready|Approved|Validated/.test(await page.locator('main header').innerText()),'Readiness is presented as lifecycle/scientific approval');
  check(await page.getByRole('note').isVisible(),'Scientific/reviewer limitation hidden');check((await page.getByRole('note').innerText()).includes('scientific validation and reviewer approval are not established'),'Scientific authority boundary missing');
  const gaps=page.locator('section[aria-label="Validation and limitations"]');check(await gaps.isVisible(),'Validation gaps hidden');check((await gaps.innerText()).includes('Surface oxidation state not confirmed')&&(await gaps.innerText()).includes('Phase purity claims limited'),'Existing Spinel gaps removed');
  check(!await page.locator('main').evaluate(el=>el.scrollWidth>el.clientWidth+1),'Status presentation causes overflow');
  await save('spinel-overview','Demo export checklist ready; unresolved validation gaps and absence of scientific/reviewer approval remain explicit');
  if(viewport.width===1280){const details=page.locator('summary').filter({hasText:'Project details'});await details.focus();await details.press('Enter');await page.getByRole('heading',{name:'Demo report notes',exact:true}).waitFor();check(await page.getByText('Example checklist, not scientific validation:',{exact:false}).isVisible(),'Checklist scope missing from Details');await details.press('Enter');}
  await page.getByRole('link',{name:'Inspect evidence',exact:true}).click();await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();check(new URL(page.url()).pathname==='/project/cu-fe2o4-spinel/evidence','IH-02 destination changed');
  await page.getByRole('navigation',{name:'Project sections'}).getByRole('link',{name:'Overview',exact:true}).click();await page.getByRole('heading',{name:'CuFe₂O₄ Spinel',exact:true}).waitFor();await page.reload();await page.getByText('Demo export checklist: Ready',{exact:true}).waitFor();
  check(JSON.stringify(await records())===JSON.stringify(before),'Read-only review persisted records');results.push({viewport,readinessDistinctFromApproval:'PASS',validationGapsVisible:'PASS',sameProjectRegistryReload:'PASS',noWrites:'PASS'});
 }
 await page.setViewportSize({width:1280,height:720});await openProject('SBA-15','CuFe₂O₄/SBA-15');await page.getByText('Demo export checklist: Not ready',{exact:true}).waitFor();await save('sba-overview','False exportReady remains Not ready; literal Project name and validation warnings are preserved');check(JSON.stringify(await records())===JSON.stringify(before),'Read-only review wrote records');
 return{status:'PASS',commit,origin,results,exportFalseCase:'PASS',captures,humanUxAcceptance:'PENDING'};
}
