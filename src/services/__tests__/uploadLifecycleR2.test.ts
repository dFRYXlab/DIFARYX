import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRecordScope } from '../../utils/recordNamespace';
import { createUploadedSignalRun } from '../../data/uploadedSignalRuns';
import { uploadServerSource } from '../api/scientificRecords';
import { ingestScientificSource } from '../scientificSourceIntake';
import { computeSha256FromBlob } from '../../utils/cryptoSha256';
import { saveCanonicalDatasetRecord } from '../../utils/indexedDbStorage';
const transport=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../api/client',()=>({makeRequest:transport.request}));
vi.mock('../api/projects',()=>({listProjects:vi.fn()}));
vi.mock('../../utils/indexedDbStorage',()=>({saveCanonicalDatasetRecord:vi.fn(async()=>({ok:true})),getCanonicalDatasetRecord:vi.fn()}));
const points=Array.from({length:12},(_,i)=>({x:10+i,y:100+i}));
const source=()=>new File([points.map(p=>`${p.x},${p.y}`).join('\n')],'xrd.csv');
const run=()=>createUploadedSignalRun({fileName:'xrd.csv',points,technique:'XRD',sampleIdentity:'Supplied',xAxisLabel:'2theta',yAxisLabel:'Intensity'});
let status:string, hash:string, bytes:number, keys:string[], mode:string;
beforeEach(async()=>{
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');vi.stubGlobal('crypto',webcrypto);localStorage.clear();setRecordScope({userId:'a',organizationId:'org-a'});
  status='allocated';hash=await computeSha256FromBlob(source());bytes=source().size;keys=[];mode='normal';transport.request.mockReset();
  transport.request.mockImplementation(async(path,options)=>{
    if(path.endsWith('/initiate')){keys.push(options.body.idempotencyKey);return {datasetId:'dataset-a',uploadSessionId:'session-a',sessionStatus:status};}
    if(path.endsWith('/stream')){
      if(mode==='network-before-finalize')throw {errorCode:'DATABASE_UNAVAILABLE',message:'offline'};
      if(mode==='account-switch'){setRecordScope({userId:'b',organizationId:'org-b'});}
      status='uploaded';return {uploadSessionId:'session-a',sessionStatus:status,serverChecksumSha256:hash,byteSize:bytes};
    }
    if(path.endsWith('/finalize')){
      if(mode==='reject-finalize')throw {errorCode:'INVALID_UPLOAD_SESSION',message:'Finalize rejected'};
      status='finalized';
      if(mode==='lost-ack')throw {errorCode:'DATABASE_UNAVAILABLE',message:'acknowledgement lost'};
      return {uploadSessionId:'session-a',datasetId:'dataset-a',sessionStatus:status,originalObjectId:'object-a',datasetStatus:'pending_validation'};
    }
    if(path.endsWith('/datasets/dataset-a'))return {id:'dataset-a',organizationId:mode==='foreign-metadata'?'org-b':'org-a',projectId:'project-a',technique:'xrd',byteSize:bytes,clientChecksumSha256:hash,originalObjectId:'object-a'};
    throw new Error('Unexpected test transport '+path);
  });
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();setRecordScope(null);vi.clearAllMocks();});
describe('bounded upload lifecycle orchestration',()=>{
  it('does not announce Demo/local success before canonical storage acknowledges it',async()=>{
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');setRecordScope(null);
    vi.mocked(saveCanonicalDatasetRecord).mockResolvedValueOnce({ok:false,error:'storage rejected'});
    const stages:string[]=[];
    await expect(ingestScientificSource(run(),source(),'demo-project',stage=>stages.push(stage))).rejects.toThrow('storage rejected');
    expect(stages).not.toContain('SAVED');expect(transport.request).not.toHaveBeenCalled();
  });
  it('acknowledges source only after finalize plus exact owned metadata',async()=>{
    const stages:string[]=[];const result=await ingestScientificSource(run(),source(),'project-a',stage=>stages.push(stage));
    expect(stages.indexOf('SAVED')).toBeGreaterThan(stages.indexOf('FINALIZING'));expect(result.run.id).toBe('dataset-a');expect(status).toBe('finalized');
    expect(transport.request.mock.calls.every(([,options])=>options.organizationId==='org-a')).toBe(true);
  });
  it.each(['network-before-finalize','reject-finalize','lost-ack'])('does not emit success for %s and retries the same identity/key',async fault=>{
    mode=fault;const stages:string[]=[];
    await expect(ingestScientificSource(run(),source(),'project-a',stage=>stages.push(stage))).rejects.toThrow();expect(stages).not.toContain('SAVED');
    if(fault==='lost-ack')expect(status).toBe('finalized');else expect(status).not.toBe('finalized');
    const streams=transport.request.mock.calls.filter(([p])=>p.endsWith('/stream')).length;
    mode='normal';const saved=await ingestScientificSource(run(),source(),'project-a');expect(saved.run.id).toBe('dataset-a');expect(new Set(keys).size).toBe(1);
    if(fault!=='network-before-finalize')expect(transport.request.mock.calls.filter(([p])=>p.endsWith('/stream'))).toHaveLength(streams);
  });
  it('retains acknowledged identity on callback failure and does not repeat upload for completion retry',async()=>{
    let ack:ReturnType<typeof run>|undefined;
    const file=source();const parsed=run();
    await ingestScientificSource(parsed,file,'project-a',(stage,saved)=>{if(stage==='SAVED')ack=saved;});
    expect(ack?.id).toBe('dataset-a');const calls=transport.request.mock.calls.length;
    // The UI retries its failed downstream action with the acknowledged object.
    await ingestScientificSource(ack!,file,'project-a');expect(transport.request).toHaveBeenCalledTimes(calls);
    await expect(ingestScientificSource(ack!,file,'foreign')).rejects.toThrow('another file or project');
  });
  it('never finalizes or binds a completion after an account/organization switch',async()=>{
    mode='account-switch';await expect(uploadServerSource('project-a',run(),source())).rejects.toThrow('previous account');
    expect(transport.request.mock.calls.some(([p])=>p.endsWith('/finalize'))).toBe(false);
  });
  it('rejects foreign metadata even after a reported finalize success',async()=>{
    mode='foreign-metadata';const stages:string[]=[];await expect(ingestScientificSource(run(),source(),'project-a',stage=>stages.push(stage))).rejects.toThrow('ownership');expect(stages).not.toContain('SAVED');
  });
  it('aborts transfer without finalization and retains the existing retry token',async()=>{
    const controller=new AbortController();
    transport.request.mockImplementation(async(path,options)=>{
      if(path.endsWith('/initiate')){keys.push(options.body.idempotencyKey);return {datasetId:'dataset-a',uploadSessionId:'session-a',sessionStatus:'allocated'};}
      return new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError'))));
    });
    const operation=uploadServerSource('project-a',run(),source(),undefined,controller.signal);
    await vi.waitFor(()=>expect(transport.request).toHaveBeenCalledTimes(2));controller.abort();await expect(operation).rejects.toMatchObject({stage:'COMPLETION_UNKNOWN',datasetId:'dataset-a'});
    expect(keys).toHaveLength(1);expect(transport.request.mock.calls.some(([p])=>p.endsWith('/finalize'))).toBe(false);
  });
});

it('reports a terminal failed session as a new-attempt boundary, never reconciliation success', async()=>{
  status='failed';const stages:string[]=[];
  await expect(uploadServerSource('project-a',run(),source(),stage=>stages.push(stage))).rejects.toMatchObject({
    stage:'FAILED',datasetId:'dataset-a',uploadSessionId:'session-a',retryStartsNewAttempt:true,
  });
  expect(transport.request).toHaveBeenCalledTimes(1);expect(stages).not.toContain('SAVED');
});
