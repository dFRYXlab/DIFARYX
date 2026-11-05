import React from 'react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {ScientificRecordBoundary} from '../ScientificRecordBoundary';
const state=vi.hoisted(()=>({location:{pathname:'/workspace/xrd',search:'?dataset=dataset-a'},effects:[] as Array<()=>unknown>,ref:null as null|{sourceRefs:Array<{datasetId:string;runId?:string}>},restore:vi.fn(async()=>{}),authored:vi.fn(async()=>{}),tenant:vi.fn(async()=>({id:'dataset-a',projectId:'project-a'}))}));
vi.mock('react',async original=>({...await original() as object,useState:(value:unknown)=>[value,vi.fn()],useEffect:(fn:()=>unknown)=>state.effects.push(fn)}));
vi.mock('react-router-dom',()=>({useLocation:()=>state.location}));
vi.mock('../../../contexts/AuthContext',()=>({useAuth:()=>({user:{userId:'user-a'}})}));
vi.mock('../../../contexts/OrganizationContext',()=>({useOrganization:()=>({activeOrganizationId:'org-a'})}));
vi.mock('../../../contexts/ProjectContext',()=>({useProjectContext:()=>({status:'PROJECT_SELECTED',selectedProjectId:'project-a'})}));
vi.mock('../../../services/api/scientificRecords',()=>({usesServerScientificAuthority:()=>true,restoreServerScientificRecords:state.restore}));
vi.mock('../../../services/api/authoredRecords',()=>({restoreAuthoredRecords:state.authored}));
vi.mock('../../../data/authoredRecordCache',()=>({cachedAuthoredRecord:()=>state.ref}));
vi.mock('../../../services/api/client',()=>({api:{tenantRequest:state.tenant}}));
async function enter(pathname:string,search='?dataset=dataset-a'){
 state.location={pathname,search};ScientificRecordBoundary({children:React.createElement('span',null,'Workspace')});
 for(const effect of state.effects)effect();
 for(let i=0;i<12;i++)await Promise.resolve();
}
beforeEach(()=>{vi.clearAllMocks();state.effects=[];state.ref=null;});
describe('WO03 real route hydration boundary',()=>{
 it.each(['xrd','xps','ftir','raman'])('only the %s technique Workspace opts into Raw source hydration',async technique=>{
  await enter('/workspace/'+technique);
  expect(state.restore).toHaveBeenCalledWith(expect.any(AbortSignal),'dataset-a',null,{sourceOnly:true});
  expect(state.tenant).toHaveBeenCalledWith('/api/v1/datasets/dataset-a',{organizationId:'org-a',signal:expect.any(AbortSignal)});
 });
 it.each(['/notebook','/reports','/demo/agent','/workspace/multi'])('retains prior default recovery on %s',async path=>{
  await enter(path);expect(state.restore).toHaveBeenCalledWith(expect.any(AbortSignal),'dataset-a',null,undefined);
 });
 it('an explicit canonical Saved request never opts into Raw',async()=>{
  await enter('/workspace/xrd','?dataset=dataset-a&canonicalRun=exact-run');
  expect(state.restore).toHaveBeenCalledWith(expect.any(AbortSignal),'dataset-a','exact-run',undefined);
 });
 it('an authored exact source reference retains its own dataset and Run identity',async()=>{
  state.ref={sourceRefs:[{datasetId:'authored-dataset',runId:'authored-run'}]};
  await enter('/workspace/xrd','?dataset=dataset-a&authored=record-a');
  expect(state.restore).toHaveBeenCalledWith(expect.any(AbortSignal),'authored-dataset','authored-run',undefined);
 });
 it('a mismatched selected-project dataset fails before any Raw or Saved recovery',async()=>{
  state.tenant.mockRejectedValueOnce(new Error('Requested dataset does not belong to the selected project'));
  await enter('/workspace/xrd');expect(state.restore).not.toHaveBeenCalled();expect(state.authored).not.toHaveBeenCalled();
 });
});
