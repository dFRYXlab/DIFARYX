import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {recoverServerDataset} from '../api/scientificRecords';
import {setRecordScope} from '../../utils/recordNamespace';
import {clearCanonicalReadCache,cachedCanonicalDataset} from '../../data/canonicalScientificCache';
import {saveCanonicalDatasetRecord} from '../../utils/indexedDbStorage';
const transport=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../api/client',()=>({makeRequest:transport.request}));
vi.mock('../../utils/indexedDbStorage',()=>({saveCanonicalDatasetRecord:vi.fn(async()=>({ok:true})),getCanonicalDatasetRecord:vi.fn()}));
const points=Array.from({length:81},(_,i)=>({x:10+i,y:5+i*.123456789}));
const bytes=new TextEncoder().encode(points.map(p=>`${p.x},${p.y}`).join('\n')).buffer as ArrayBuffer;
const sourceHash=createHash('sha256').update(Buffer.from(bytes)).digest('hex');
const dataset=(technique='xrd')=>({id:'wo03-dataset',projectId:'wo03-project',technique,displayFilename:'wo03-source.csv',datasetStatus:'valid',createdAt:'2026-10-29T00:00:00Z'});
const saved={datasetId:'wo03-dataset',projectId:'wo03-project',organizationId:'wo03-org',technique:'xrd',runId:'exact-run',resultId:'exact-result',sourceSha256:sourceHash,features:[],featureCount:0,outputPoints:[{x:25,y:100}],parameters:{originalParameter:0.123456789},sourceContext:{sampleIdentity:'Historical result sample'},clientExecutionId:'exact-execution',createdAt:'2026-10-29T01:00:00Z',validationStatus:'not_run'};
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'wo03-user',organizationId:'wo03-org'});clearCanonicalReadCache();transport.request.mockImplementation(async(path:string)=>{if(path.endsWith('/source'))return bytes.slice(0);if(path.endsWith('/processing-results'))return {items:[{runId:'exact-run'}]};if(path.endsWith('/processing-results/exact-run'))return structuredClone(saved);throw new Error('Unexpected request '+path);});});
afterEach(()=>{vi.unstubAllEnvs();setRecordScope(null);clearCanonicalReadCache();vi.clearAllMocks();});
describe('WO03 source-only hydration preserves the existing Result API contract',()=>{
 it.each(['xrd','xps','ftir','raman'])('hydrates %s Raw without selecting or fetching a historical Result',async technique=>{
  const record=await recoverServerDataset(dataset(technique),undefined,undefined,{sourceOnly:true});
  expect(record.rawPoints).toEqual(points);expect(record.contentSha256).toBe(sourceHash);
  expect(record.canonicalResult).toBeUndefined();expect(record.parameterSnapshot).toBeUndefined();expect(record.extractedFeatures).toEqual([]);
  expect(transport.request.mock.calls.map(c=>c[0])).toEqual(['/api/v1/datasets/wo03-dataset/source']);
 });
 it('retains the legacy default for non-Workspace callers and exact requested zero-feature Result identity',async()=>{
  const result=await recoverServerDataset(dataset(),undefined,'exact-run');
  expect(result.canonicalResult).toMatchObject({runId:'exact-run',resultId:'exact-result',featureCount:0});
  expect(result.parameterSnapshot).toEqual(saved.parameters);expect(result.rawPoints).toEqual(points);
  expect(transport.request.mock.calls.map(c=>c[0])).toContain('/api/v1/processing-results/exact-run');
  transport.request.mockClear();const legacy=await recoverServerDataset(dataset());expect(legacy.canonicalResult?.runId).toBe('exact-run');
 });
 it('rejects contradictory Raw and Saved requests rather than substituting a Result',async()=>{
  await expect(recoverServerDataset(dataset(),undefined,'exact-run',{sourceOnly:true})).rejects.toThrow('Raw source hydration cannot select');
  expect(transport.request.mock.calls.some(c=>String(c[0]).includes('processing-results'))).toBe(false);
 });
 it.each(['source denied','malformed source','wrong result identity','changed source identity','aborted'])(
  'failed recovery (%s) preserves an existing exact record and does not persist a replacement',async failure=>{
   const existing=await recoverServerDataset(dataset(),undefined,'exact-run');
   const before=JSON.stringify(existing);vi.mocked(saveCanonicalDatasetRecord).mockClear();
   const previous=transport.request.getMockImplementation()!;
   transport.request.mockImplementation(async(path:string,...args:unknown[])=>{
    if(path.endsWith('/source')&&failure==='source denied')throw new Error('403 original source denied');
    if(path.endsWith('/source')&&failure==='malformed source')return new Uint8Array([255,254,253]).buffer;
    const result=await previous(path,...args);
    if(path.endsWith('/processing-results/exact-run')&&failure==='wrong result identity')return {...result,runId:'another-run'};
    if(path.endsWith('/processing-results/exact-run')&&failure==='changed source identity')return {...result,sourceSha256:'f'.repeat(64)};
    return result;
   });
   const controller=new AbortController();if(failure==='aborted')controller.abort();
   await expect(recoverServerDataset(dataset(),controller.signal,
    failure==='wrong result identity'||failure==='changed source identity'?'exact-run':undefined,
    failure==='wrong result identity'||failure==='changed source identity'?undefined:{sourceOnly:true})).rejects.toThrow();
   expect(cachedCanonicalDataset('wo03-dataset')).toBe(existing);
   expect(JSON.stringify(existing)).toBe(before);expect(existing.parameterSnapshot).toEqual(saved.parameters);
   expect(saveCanonicalDatasetRecord).not.toHaveBeenCalled();
   expect(transport.request.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);
  });
});
