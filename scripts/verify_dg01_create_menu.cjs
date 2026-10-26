// Dedicated synthetic Demo browser; use an ignored copy with the reviewed SHA.
async(page)=>{
 const commit='__REVIEW_COMMIT_SHA__';
 if(!/^[0-9a-f]{40}$/.test(commit))throw new Error('Provide the reviewed commit');
 const origin=new URL(page.url()).origin,host=new URL(origin).hostname;
 if(!['127.0.0.1','localhost'].includes(host)&&!host.endsWith('-thenwrps-projects.vercel.app'))throw new Error('Use the verified Demo site');
 const environment=host.endsWith('.vercel.app')?'preview':'local',captures=[],results=[];
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const records=()=>page.evaluate(()=>['difaryx-demo-experiments','difaryx-demo-processing-runs','difaryx-demo-project-notebooks','difaryx-wizard-history'].map(key=>localStorage.getItem(key)));
 const capture=async(state)=>{await page.evaluate(()=>document.fonts.ready);const viewport=page.viewportSize(),filename=`${environment}-${viewport.width}x${viewport.height}-${state}.png`;await page.screenshot({path:`output/playwright/dg01-redesign/after/${filename}`,fullPage:true});captures.push({commit,filename,state,viewport,route:new URL(page.url()).pathname+new URL(page.url()).search,origin,expected:state==='new-project'?'One sentence-case task heading; opening and Cancel do not persist a Project':'Compact action list with truthful labels; focus remains in the dialog; opening/cancel/action selection do not persist records'});};
 await page.goto(`${origin}/dashboard`);
 await page.getByRole('button',{name:'Continue as Guest / Researcher'}).or(page.getByRole('heading',{name:'Research dashboard'})).first().waitFor();
 if(await page.getByRole('button',{name:'Continue as Guest / Researcher'}).isVisible())await page.getByRole('button',{name:'Continue as Guest / Researcher'}).click();
 await page.getByRole('heading',{name:'Research dashboard'}).waitFor();const before=await records();
 const dialog=page.getByRole('dialog',{name:'Create new',exact:true});
 const open=async()=>{await page.getByRole('button',{name:'New',exact:true}).click();await dialog.waitFor();await page.waitForFunction(()=>document.activeElement?.hasAttribute('data-first-action'));};
 for(const viewport of [{width:1280,height:720},{width:1024,height:900},{width:768,height:900}]){
  await page.setViewportSize(viewport);await page.goto(`${origin}/dashboard`);await page.getByRole('heading',{name:'Research dashboard'}).waitFor();await open();
  check(await dialog.getByRole('button').count()===4,'Unexpected action/control count');
  check(!await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().bottom>innerHeight),'Create dialog overflows viewport');
  await capture('create-new');
  for(let i=0;i<7;i++){await page.keyboard.press('Tab');check(await dialog.evaluate(el=>el.contains(document.activeElement)),'Tab escaped Create dialog');}
  for(let i=0;i<7;i++){await page.keyboard.press('Shift+Tab');check(await dialog.evaluate(el=>el.contains(document.activeElement)),'Reverse Tab escaped Create dialog');}
  await page.keyboard.press('Tab');await capture('create-focus');await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  check(await page.getByRole('button',{name:'New',exact:true}).evaluate(el=>document.activeElement===el),'Escape failed to restore trigger focus');
  await open();await page.mouse.click(5,5);await dialog.waitFor({state:'hidden'});
  await open();await dialog.getByRole('button',{name:/New project/}).press('Enter');
  const projectHeading=page.getByRole('heading',{name:'New project',exact:true});await projectHeading.waitFor();
  await capture('new-project');
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.fixed.inset-0')).some(el=>el.contains(document.activeElement)));
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await projectHeading.waitFor({state:'hidden'});
  await open();await dialog.getByRole('button',{name:/Quick experiment/}).press('Enter');
  const quick=page.getByRole('dialog',{name:'Quick experiment',exact:true});await quick.waitFor();
  await page.waitForFunction(()=>document.activeElement?.closest('[role="dialog"]')?.getAttribute('aria-label')==='Quick experiment');
  await quick.getByRole('button',{name:'Close quick experiment',exact:true}).click();await quick.waitFor({state:'hidden'});
  await open();await dialog.getByRole('button',{name:/Import data/}).press('Enter');await page.getByRole('heading',{name:'Import Data',exact:true}).waitFor();
  check(new URL(page.url()).pathname==='/workspace'&&new URL(page.url()).searchParams.get('action')==='upload'&&!new URL(page.url()).searchParams.has('project'),'Import contract changed');
  check(JSON.stringify(await records())===JSON.stringify(before),'Create entry or cancel/action selection persisted scientific/project records');
  results.push({viewport,focusTabEscape:'PASS',backdrop:'PASS',projectActionCancel:'PASS',experimentActionCancel:'PASS',importAction:'PASS',noWrites:'PASS'});
 }
 return{status:'PASS',commit,origin,results,captures,humanUxAcceptance:'PENDING'};
}
