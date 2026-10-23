import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ServerProjectRecords } from '../ServerProjectRecords';
const state=vi.hoisted(()=>({data:null as any,error:undefined as string|undefined,graph:[] as any[]}));
vi.mock('../../../contexts/ProjectContext',()=>({useProjectContext:()=>({organization:{activeOrganizationId:'org'}})}));
vi.mock('../../layout/DashboardLayout',()=>({DashboardLayout:({children}:any)=><main>{children}</main>}));
vi.mock('../../ui/Graph',()=>({Graph:(props:any)=>{state.graph.push(props);return <svg aria-label="Stored Result plot"/>;}}));
beforeEach(()=>{
 state.data={project:{id:'project',title:'Actual Project'},datasets:[]};state.error=undefined;state.graph=[];
 const original=React.useState;let first=true;
 vi.spyOn(React,'useState').mockImplementation((initial:any)=>{
   if(first){first=false;return [{key:'org:project',data:state.error?undefined:state.data,error:state.error},()=>{}] as any;}
   return original(initial) as any;
 });
});
afterEach(()=>vi.restoreAllMocks());
const render=(evidence=false)=>renderToStaticMarkup(<MemoryRouter><ServerProjectRecords projectId="project" evidence={evidence}/></MemoryRouter>);
function add(result?:any,status='valid'){
 state.data.datasets=[{dataset:{id:'dataset',projectId:'project',displayFilename:'Actual.csv',technique:'xrd',datasetStatus:status},results:result?[result]:[]}];
}
const result={runId:'run',resultId:'result',sourceSha256:'a'.repeat(64),validationStatus:'not_run',featureCount:1,
 outputPoints:[{x:31.5,y:2}],sourceContext:{xAxisLabel:'2θ'},evidenceIds:['run:feature:0'],features:[{id:'feature',label:'Observed peak',position:31.5,intensity:2}]};
it('project-only has no scientific graph, counts or seeded conclusions',()=>{
 const html=render();expect(html).toContain('PROJECT EXISTS, NO DATASET');expect(state.graph).toEqual([]);expect(html).not.toContain('persisted features');
});
it('unprocessed and unavailable datasets are distinguished',()=>{
 add();expect(render()).toContain('DATASET EXISTS, NOT PROCESSED');expect(state.graph).toEqual([]);
});
it.each(['failed','allocated','expired','quarantined','invalid'])('unavailable %s data is not portrayed as an unprocessed scientific result',status=>{
 add(undefined,status);expect(render()).toContain('DATASET UNAVAILABLE');expect(state.graph).toEqual([]);
});
it('passes exactly the immutable Result points to the graph',()=>{
 add(result);const html=render();expect(html).toContain('PERSISTED RESULT EXISTS');expect(html).toContain('not_run');
 expect(state.graph[0].externalData).toBe(result.outputPoints);expect(state.graph[0].showCalculated).toBe(false);
});
it('missing source does not imply an available unprocessed Dataset',()=>{
 add();state.data.datasets[0].dataset.objectPresent=false;
 const html=render();expect(html).toContain('Source file unavailable');expect(html).toContain('DATASET UNAVAILABLE');expect(state.graph).toEqual([]);
});
it('multiple Results retain distinct Dataset/Run/Result-local evidence identities',()=>{
 add(result);state.data.datasets[0].results.push({...result,runId:'older-run',resultId:'older-result',evidenceIds:['older-run:feature:0']});
 const html=render(true);expect(html).toContain('Dataset: dataset');expect(html).toContain('Result: older-result');expect(html).toContain('run:feature:0');
 expect(html).toContain('not independent EvidenceObjects');expect(state.graph).toEqual([]);
});
it('record-load failure offers retry without a false empty state or stale result',()=>{
 state.error='Unavailable record';const html=render(true);expect(html).toContain('Unavailable record');expect(html).toContain('Retry project records');
 expect(html).not.toContain('No Result-scoped observations');expect(html).not.toContain('Actual Project');
});
it('empty Evidence names the absent authority',()=>expect(render(true)).toContain('No Result-scoped observations are available'));
