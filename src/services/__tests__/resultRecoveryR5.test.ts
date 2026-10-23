import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {setRecordScope} from '../../utils/recordNamespace';
import {persistServerProcessing,recoverServerDataset} from '../api/scientificRecords';
import {makeRequest} from '../api/client';
vi.mock('../api/client',()=>({makeRequest:vi.fn()}));
vi.mock('../../utils/indexedDbStorage',()=>({saveCanonicalDatasetRecord:vi.fn(async()=>({ok:true})),getCanonicalDatasetRecord:vi.fn()}));
const request=vi.mocked(makeRequest);
const sha='a'.repeat(64);
const run={id:'dataset',projectId:'project',datasetSha256:sha,technique:'XRD',fileName:'real.xy'} as any;
const result={organizationId:'org',projectId:'project',datasetId:'dataset',runId:'run',resultId:'result',sourceSha256:sha,
 featureCount:0,features:[],outputPoints:[],parameters:{},sourceContext:{...run},executionKind:'initial' as const,validationStatus:'not_run',clientExecutionId:'execution',technique:'xrd',createdAt:'2026-10-11T00:00:00Z'};
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');vi.stubGlobal('crypto',webcrypto);setRecordScope({userId:'a',organizationId:'org'});request.mockReset();});
afterEach(()=>{setRecordScope(null);vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('reconciles a committed save after lost acknowledgement without another processing write',async()=>{
 request.mockRejectedValueOnce({errorCode:'DATABASE_UNAVAILABLE',message:'Acknowledgement lost'})
  .mockResolvedValueOnce({items:[{runId:'run',clientExecutionId:'execution'}]}).mockResolvedValueOnce(result);
 expect(await persistServerProcessing(run,[],{},[],'initial','execution')).toEqual(result);
 expect(request.mock.calls.filter(([,o])=>o?.method==='POST')).toHaveLength(1);
});
it('does not call an uncertain acknowledgement a definite failed save',async()=>{
 request.mockRejectedValueOnce({errorCode:'DATABASE_UNAVAILABLE',message:'Network unavailable'}).mockRejectedValueOnce(new Error('Read unavailable'));
 await expect(persistServerProcessing(run,[],{},[],'initial','execution')).rejects.toMatchObject({stage:'COMPLETION_UNKNOWN'});
});
it('does not accept an existing execution with different executed parameters',async()=>{
 request.mockRejectedValueOnce({errorCode:'CONFLICT',message:'Execution identity already used'})
  .mockResolvedValueOnce({items:[{runId:'run',clientExecutionId:'execution'}]}).mockResolvedValueOnce({...result,parameters:{different:1}});
 await expect(persistServerProcessing(run,[],{},[],'initial','execution')).rejects.toMatchObject({stage:'FAILED'});
 expect(request.mock.calls.filter(([,o])=>o?.method==='POST')).toHaveLength(1);
});
it('does not reconcile or expose an acknowledgement after account/context changes',async()=>{
 request.mockImplementationOnce(async()=>{setRecordScope({userId:'b',organizationId:'org-b'});throw new Error('Lost acknowledgement');});
 await expect(persistServerProcessing(run,[],{},[],'initial','execution')).rejects.toMatchObject({stage:'COMPLETION_UNKNOWN'});
 expect(request).toHaveBeenCalledTimes(1);
});
it('never silently records a non-finite executed parameter as JSON null',async()=>{
 request.mockResolvedValue({...result,parameters:{threshold:null}});
 await expect(persistServerProcessing(run,[],{threshold:NaN},[],'initial','execution')).rejects.toThrow(/non-finite/);
 expect(request).not.toHaveBeenCalled();
});
it('does not reconcile an execution whose saved scientific conditions differ from the submitted context',async()=>{
 request.mockRejectedValueOnce({errorCode:'DATABASE_UNAVAILABLE',message:'Acknowledgement lost'})
  .mockResolvedValueOnce({items:[{runId:'run',clientExecutionId:'execution'}]})
  .mockResolvedValueOnce({...result,sourceContext:{...run,lockedContext:{sampleIdentity:'Different conditions'}}});
 await expect(persistServerProcessing(run,[],{},[],'initial','execution')).rejects.toMatchObject({stage:'COMPLETION_UNKNOWN'});
});
it('rejects malformed stored output on exact source recovery',async()=>{
 const text=Array.from({length:12},(_,i)=>`${10+i},${i}`).join('\n');const bytes=new TextEncoder().encode(text).buffer;
 const hash=Buffer.from(await webcrypto.subtle.digest('SHA-256',bytes)).toString('hex');
 request.mockResolvedValueOnce(bytes).mockResolvedValueOnce({items:[{runId:'run'}]})
  .mockResolvedValueOnce({...result,sourceSha256:hash,sourceContext:{...run,datasetSha256:hash},outputPoints:[{x:'invalid',y:1}]});
 await expect(recoverServerDataset({id:'dataset',projectId:'project',organizationId:'org',technique:'xrd',displayFilename:'real.xy',datasetStatus:'valid',createdAt:'actual'})).rejects.toThrow();
});
