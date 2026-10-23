import { webcrypto } from 'node:crypto';
import { beforeEach,afterEach,describe,it,expect,vi } from 'vitest';
import { setRecordScope,scopedRecordKey } from '../../utils/recordNamespace';
import { createExperiment,readExperiment,listExperiments,updateExperiment,pendingExperiment,experimentCreated,experimentFeedback,experimentSaveNotice,type ExperimentSave } from '../api/experiments';
const transport=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../api/client',()=>({makeRequest:transport.request}));
let saved:any;
const input:ExperimentSave={metadata:{title:'Source-free',technique:'XRD',objective:'Supplied objective',sampleName:'Actual sample',materialSystem:'Supplied system',notes:'',templateMode:'research',modeSetup:{},datasetRole:'primary'},
  conditions:{userConfirmed:false,completenessStatus:'draft'},datasetId:null,sourceSha256:null};
beforeEach(()=>{
  vi.stubGlobal('crypto',webcrypto);vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');localStorage.clear();setRecordScope({userId:'a',organizationId:'org-a'});saved=null;transport.request.mockReset();
  transport.request.mockImplementation(async(path,options)=>{
    if(options?.method==='POST') {
      saved={...options.body,authority:'server',persistence:'SAVED',experimentId:'stable-experiment',organizationId:'org-a',projectId:'project-a',revision:1,conditionsRevision:1,
        confirmedRevision:null,confirmedBy:null,creatorId:'a',updatedBy:'a',createdAt:'2026-10-09',updatedAt:'2026-10-09'};
      return structuredClone(saved);
    }
    if(options?.method==='PATCH') {saved={...saved,...options.body,revision:saved.revision+1};return structuredClone(saved);}
    if(path.includes('?')) return {items:saved ? [structuredClone(saved)] : [],nextCursor:null};
    return structuredClone(saved);
  });
});
afterEach(()=>{setRecordScope(null);vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('Experiment authority and callback contract',()=>{
  it('acknowledges source-free creation without Dataset wording or scientific writes',async()=>{
    const result=await createExperiment('project-a',structuredClone(input));
    const outcome=experimentCreated(result,'server');expect(outcome.type).toBe('EXPERIMENT_CREATED');expect(outcome.datasetId).toBeNull();
    expect(experimentFeedback(outcome)).toContain('awaiting Dataset');expect(experimentFeedback(outcome)).not.toContain('Dataset association saved');
    expect(transport.request).toHaveBeenCalledTimes(1);expect(pendingExperiment('project-a')).toBeNull();
  });
  it('retains retry identity after lost acknowledgement and reconciles once',async()=>{
    const original=transport.request.getMockImplementation()!;
    transport.request.mockImplementation(async(...args)=>{const result=await original(...args);if(args[1]?.method==='POST') throw new Error('Lost acknowledgement');return result;});
    await expect(createExperiment('project-a',structuredClone(input))).rejects.toThrow('Lost');
    const key=pendingExperiment('project-a')!.createKey;
    expect(saved.experimentId).toBe('stable-experiment');
    const notice=experimentSaveNotice(undefined,Boolean(pendingExperiment('project-a')),false);
    expect(notice).toContain('commit state is unknown');expect(notice).not.toContain('draft is not persisted');
    transport.request.mockImplementation(original);
    const restored=await createExperiment('project-a',structuredClone(input));
    expect(restored.createKey).toBe(key);expect(transport.request.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
    expect(experimentSaveNotice(restored,false,true)).toContain('persistence was acknowledged');
  });
  it('does not label an acknowledged record or loaded revision as unsaved',()=>{
    const record={experimentId:'stable-experiment',revision:4};
    expect(experimentSaveNotice(record,true,true)).not.toContain('commit state is unknown');
    expect(experimentSaveNotice(record,false,false)).toContain('Loaded Experiment stable-experiment');
    expect(experimentSaveNotice(record,false,false)).not.toContain('Edits in this draft are not persisted');
  });
  it('reopens pending draft without changing Create identity and blocks changed-content retry',async()=>{
    transport.request.mockRejectedValue(new Error('Network down'));
    await expect(createExperiment('project-a',structuredClone(input))).rejects.toThrow();
    expect(pendingExperiment('project-a')?.metadata.title).toBe(input.metadata.title);
    const changed={...input,metadata:{...input.metadata,title:'Different'}};
    await expect(createExperiment('project-a',changed)).rejects.toThrow('unresolved');
  });
  it('recovers acknowledged records after browser cache loss',async()=>{
    const created=await createExperiment('project-a',structuredClone(input));localStorage.clear();
    expect((await readExperiment('project-a',created.experimentId)).experimentId).toBe(created.experimentId);
    expect(await listExperiments('project-a')).toHaveLength(1);
  });
  it('updates same identity and distinguishes genuine association outcome',async()=>{
    const created=await createExperiment('project-a',structuredClone(input));
    const updated=await updateExperiment(created,{...input,datasetId:'authorized-dataset',sourceSha256:'a'.repeat(64)});
    expect(updated.experimentId).toBe(created.experimentId);expect(updated.revision).toBe(2);
    expect(transport.request.mock.calls.at(-1)?.[1].body.expectedRevision).toBe(1);
    expect(experimentCreated(updated,'server').type).toBe('EXPERIMENT_CREATED_WITH_DATASET');
    const feedback=experimentFeedback(experimentCreated(updated,'server'));
    expect(feedback).toContain('This action did not start scientific processing');
    expect(feedback).not.toContain('processing has not run');expect(feedback).not.toContain('uploaded');
  });
  it('rejects foreign ownership and discards responses after account switch',async()=>{
    await createExperiment('project-a',structuredClone(input));saved.organizationId='org-b';
    await expect(readExperiment('project-a','stable-experiment')).rejects.toThrow('Invalid authoritative');
    transport.request.mockImplementation(async()=>{setRecordScope({userId:'b',organizationId:'org-b'});return saved;});
    await expect(listExperiments('project-a')).rejects.toThrow('previous account');
  });
  it('keeps Demo and other account pending state outside User authority',()=>{
    localStorage.setItem('experiment-create-pending:project-a',JSON.stringify({...input,createKey:'demo'}));
    expect(pendingExperiment('project-a')).toBeNull();
    localStorage.setItem(scopedRecordKey('experiment-create-pending:project-a'),'bad-json');
    expect(()=>pendingExperiment('project-a')).toThrow('corrupt');
    setRecordScope({userId:'b',organizationId:'org-b'});expect(pendingExperiment('project-a')).toBeNull();
  });
});
