import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { setRecordScope } from '../../utils/recordNamespace';
import { makeRequest } from '../api/client';
import { loadProjectScientificRecords } from '../api/scientificRecords';
vi.mock('../api/client',()=>({makeRequest:vi.fn()}));
const request=vi.mocked(makeRequest);
const hash='a'.repeat(64);
const project={id:'project',organizationId:'org',ownerUserId:'a',title:'Real',createdAt:'actual',updatedAt:'actual'};
const dataset={id:'dataset',projectId:'project',organizationId:'org',technique:'xrd',clientChecksumSha256:hash};
const result={datasetId:'dataset',projectId:'project',organizationId:'org',technique:'xrd',runId:'run',resultId:'result',sourceSha256:hash,
 featureCount:1,features:[{id:'feature',label:'Observed',position:31.5,intensity:2}],outputPoints:[{x:30,y:1}],sourceContext:{},validationStatus:'not_run',
 parameters:{},clientExecutionId:'execution',createdAt:'2026-10-11T00:00:00Z'};
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'a',organizationId:'org'});request.mockReset();});
afterEach(()=>{vi.unstubAllEnvs();setRecordScope(null);});
function replies(value:unknown=result){request.mockResolvedValueOnce(project).mockResolvedValueOnce({items:[dataset],nextCursor:null})
 .mockResolvedValueOnce({items:[{runId:'run'}]}).mockResolvedValueOnce(value);}
it('reads multiple canonical Results and retains exact relationships',async()=>{
 request.mockResolvedValueOnce(project).mockResolvedValueOnce({items:[dataset],nextCursor:null})
 .mockResolvedValueOnce({items:[{runId:'run'},{runId:'older'}]})
 .mockResolvedValueOnce(result).mockResolvedValueOnce({...result,runId:'older',resultId:'older-result'});
 const records=await loadProjectScientificRecords('project');expect(records.datasets[0].results.map(r=>r.runId)).toEqual(['run','older']);
 expect(request.mock.calls.every(([,options])=>!options?.method || options.method==='GET')).toBe(true);
});
it.each([
 ['foreign project',{...result,projectId:'other'}],['foreign Dataset',{...result,datasetId:'other'}],
 ['foreign organization',{...result,organizationId:'other'}],['wrong source hash',{...result,sourceSha256:'b'.repeat(64)}],
 ['wrong technique',{...result,technique:'xps'}],['wrong feature count',{...result,featureCount:2}],
 ['malformed graph',{...result,outputPoints:[{x:NaN,y:2}]}],['missing output',{...result,outputPoints:undefined}],
 ['malformed feature',{...result,features:[{id:'f',label:'f',position:null,intensity:1}]}],
])('fails closed for %s',async(_label,value)=>{replies(value);await expect(loadProjectScientificRecords('project')).rejects.toThrow();});
it('supports every current normalized Result technique shape without inventing points',async()=>{
 for(const technique of ['xrd','xps','ftir','raman']){
 request.mockReset();request.mockResolvedValueOnce(project).mockResolvedValueOnce({items:[{...dataset,technique}],nextCursor:null})
 .mockResolvedValueOnce({items:[{runId:'run'}]}).mockResolvedValueOnce({...result,technique,outputPoints:[],featureCount:0,features:[]});
 const records=await loadProjectScientificRecords('project');expect(records.datasets[0].results[0].outputPoints).toEqual([]);
 }
});
it('a load error is unavailable, never a valid empty catalog; retry can recover',async()=>{
 request.mockRejectedValueOnce(new Error('HTTP 503'));await expect(loadProjectScientificRecords('project')).rejects.toThrow('503');
 request.mockResolvedValueOnce(project).mockResolvedValueOnce({items:[],nextCursor:null});
 expect((await loadProjectScientificRecords('project')).datasets).toEqual([]);
});
