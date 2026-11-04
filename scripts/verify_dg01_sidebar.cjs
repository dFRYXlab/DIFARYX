// Run in a dedicated synthetic Demo browser on the verified review origin.
async(page)=>{
 const origin=new URL(page.url()).origin;
 if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)&&!new URL(origin).hostname.endsWith('-thenwrps-projects.vercel.app'))throw new Error('Use the verified Demo origin');
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const results=[];
 await page.goto(origin+'/dashboard');await page.getByRole('button',{name:'Continue as Guest / Researcher'}).or(page.getByRole('heading',{name:'Research dashboard'})).first().waitFor();
 if(await page.getByRole('button',{name:'Continue as Guest / Researcher'}).isVisible())await page.getByRole('button',{name:'Continue as Guest / Researcher'}).click();
 for(const width of [1280,1024,768]){
  await page.setViewportSize({width,height:900});await page.goto(origin+'/project/cufe2o4-sba15/evidence');await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
  const sidebar=page.locator('.workspace-app-sidebar'),workspace=sidebar.getByRole('link',{name:'Workspace',exact:true}),label=workspace.locator('div[aria-hidden="true"]');
  if(width===1280)await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
  await workspace.hover();check(await label.isVisible(),'Compact navigation hover label missing');
  await page.mouse.move(width-2,2);await workspace.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');check(await label.isVisible(),'Compact navigation keyboard label missing');
  const bounds=await label.boundingBox();check(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=900,'Navigation label clipped');
  check(await label.innerText()==='Workspace','Wrong visible destination label');
  await workspace.press('Enter');await page.getByRole('heading',{name:'Workspace',exact:true}).waitFor();check(new URL(page.url()).searchParams.get('project')==='cufe2o4-sba15','Sidebar lost Project context');
  await page.goBack();await page.getByRole('heading',{name:'Evidence registry',exact:true}).waitFor();
  check(!await page.locator('main').evaluate(el=>el.scrollWidth>el.clientWidth+1),'Navigation label introduced horizontal overflow');
  results.push({width,hover:'PASS',keyboard:'PASS',visibleBounds:bounds,projectNavigationBack:'PASS'});
 }
 return{status:'PASS',origin,results};
}
