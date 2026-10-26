import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_EXPERIMENTS_KEY, type DemoExperiment } from '../demoProjects';
import { createDraftExperimentConditionLock, lockExperimentConditions, unlockExperimentConditions,
  readLocalConditionRecords, saveLocalConditionExperiment, getExperimentConditionLock, getLatestExperimentConditionLock } from '../experimentConditionLock';
import { setRecordScope, scopedRecordKey } from '../../utils/recordNamespace';

const record=():Omit<DemoExperiment,'id'> => ({projectId:'project-a',title:'Context',sampleName:'Actual sample',
  materialSystem:'User input',technique:'XRD',fileName:'actual.csv',operator:'Not recorded',date:'2026-10-09',notes:'Local context',
  datasetIds:['dataset-a'],conditionLock:lockExperimentConditions(createDraftExperimentConditionLock())});
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'a',organizationId:'org-a'});localStorage.clear();});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();setRecordScope(null);});

describe('local conditions use existing storage with truthful acknowledgement',()=>{
  it('confirmation and subsequent edits do not persist or create observations',()=>{
    const draft=createDraftExperimentConditionLock(); const confirmed=lockExperimentConditions(draft);
    expect(confirmed.userConfirmed).toBe(true); expect(localStorage.length).toBe(0);
    const edited=unlockExperimentConditions({...confirmed,measurementConditions:{instrument:'Revised instrument'}});
    expect(edited.userConfirmed).toBe(false);expect(edited.lockedAt).toBeUndefined();expect(localStorage.length).toBe(0);
  });
  it('reads missing state without inventing User confirmation',()=>{
    expect(readLocalConditionRecords('project-a').status).toBe('missing');
    expect(getExperimentConditionLock('project-a')).toBeNull();
  });
  it('restores exact local project/source association from persisted in-memory storage',()=>{
    const input=record();const saved=saveLocalConditionExperiment(input);
    const recovered=readLocalConditionRecords('project-a');
    expect(recovered.status).toBe('available');expect(recovered.experiments[0]).toEqual(saved);
    expect(getExperimentConditionLock('project-a',saved.id)).toEqual(input.conditionLock);
    expect(getExperimentConditionLock('foreign',saved.id)).toBeNull();
    expect(localStorage.getItem(scopedRecordKey(LOCAL_EXPERIMENTS_KEY))).toContain('dataset-a');
  });
  it.each(['bad-json','{}','[{"id":"id","projectId":"project-a","datasetIds":[],"conditionLock":null}]',
    '[{"id":"id","projectId":"project-a","datasetIds":[],"conditionLock":{"userConfirmed":true,"measurementConditions":"corrupt"}}]'])('fails closed for corrupt stored conditions: %s',raw=>{
    const key=scopedRecordKey(LOCAL_EXPERIMENTS_KEY);localStorage.setItem(key,raw);
    expect(readLocalConditionRecords().status).toBe('unavailable');
    expect(getLatestExperimentConditionLock('project-a')).toBeNull();
    expect(()=>saveLocalConditionExperiment(record())).toThrow();expect(localStorage.getItem(key)).toBe(raw);
  });
  it('reports denied storage reads and failed writes without success',()=>{
    const read=vi.spyOn(localStorage,'getItem').mockImplementation(()=>{throw new Error('Storage denied');});
    expect(readLocalConditionRecords().status).toBe('unavailable');expect(()=>saveLocalConditionExperiment(record())).toThrow('Storage denied');
    read.mockRestore();vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw new Error('Storage full');});
    expect(()=>saveLocalConditionExperiment(record())).toThrow('Storage full');
  });
  it('does not acknowledge a silently dropped storage write',()=>{
    vi.spyOn(localStorage,'setItem').mockImplementation(()=>{});
    expect(()=>saveLocalConditionExperiment(record())).toThrow('acknowledgement is unavailable');
  });
  it('does not reuse an older confirmation when the latest record is an edited draft',()=>{
    saveLocalConditionExperiment(record());
    const draft={...record(),conditionLock:unlockExperimentConditions(record().conditionLock!)};
    saveLocalConditionExperiment(draft);
    expect(getLatestExperimentConditionLock('project-a')?.userConfirmed).toBe(false);
    expect(getLatestExperimentConditionLock()).toBeNull();expect(getExperimentConditionLock()).toBeNull();
  });
  it('keeps Demo/User and A/B/organization condition records separate',()=>{
    const a=saveLocalConditionExperiment(record());
    setRecordScope({userId:'b',organizationId:'org-b'});expect(getExperimentConditionLock('project-a',a.id)).toBeNull();
    setRecordScope({userId:'a',organizationId:'other-org'});expect(getExperimentConditionLock('project-a',a.id)).toBeNull();
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');expect(getExperimentConditionLock('project-a',a.id)).toBeNull();
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'a',organizationId:'org-a'});
    expect(getExperimentConditionLock('project-a',a.id)).toEqual(a.conditionLock);
  });
});

describe('F01 original local Create reconciliation', () => {
  it('recovers a committed Create after readback failure without a second write or duplicate identity', () => {
    const input = { ...record(), id: 'original-create' };
    const key = scopedRecordKey(LOCAL_EXPERIMENTS_KEY);
    const read = localStorage.getItem.bind(localStorage);
    const write = localStorage.setItem.bind(localStorage);
    let failReadback = false;
    const writes = vi.spyOn(localStorage, 'setItem').mockImplementation((name, value) => {
      write(name, value);
      if (name === key) failReadback = true;
    });
    vi.spyOn(localStorage, 'getItem').mockImplementation(name => {
      if (name === key && failReadback) { failReadback = false; throw new Error('Readback interrupted'); }
      return read(name);
    });
    expect(() => saveLocalConditionExperiment(input, { reconcileCreate: true })).toThrow('may already be saved');
    expect(JSON.parse(read(key)!)).toEqual([input]);
    expect(saveLocalConditionExperiment(input, { reconcileCreate: true })).toEqual(input);
    expect(saveLocalConditionExperiment(input, { reconcileCreate: true })).toEqual(input);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(readLocalConditionRecords().experiments).toEqual([input]);
  });
  it('retries a pre-write failure using the same original identity', () => {
    const input = { ...record(), id: 'same-attempt' };
    const write = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('Full'); }).mockImplementation(write);
    expect(() => saveLocalConditionExperiment(input, { reconcileCreate: true })).toThrow('Full');
    expect(readLocalConditionRecords().experiments).toEqual([]);
    expect(saveLocalConditionExperiment(input, { reconcileCreate: true }).id).toBe(input.id);
    expect(readLocalConditionRecords().experiments).toEqual([input]);
  });
  it.each([{ projectId: 'foreign-project' }, { title: 'Changed after uncertain save' }])('never overwrites an existing Create with mismatched content: %o', change => {
    const input = { ...record(), id: 'existing-create' };
    saveLocalConditionExperiment(input, { reconcileCreate: true });
    const writes = vi.spyOn(localStorage, 'setItem');
    expect(() => saveLocalConditionExperiment({ ...input, ...change }, { reconcileCreate: true })).toThrow('different persisted content');
    expect(writes).not.toHaveBeenCalled();
    expect(readLocalConditionRecords().experiments).toEqual([input]);
  });
  it('requires an original identity and fails closed if the reconciliation catalog cannot be read', () => {
    expect(() => saveLocalConditionExperiment(record(), { reconcileCreate: true })).toThrow('original Experiment identity');
    localStorage.setItem(scopedRecordKey(LOCAL_EXPERIMENTS_KEY), 'corrupt');
    expect(() => saveLocalConditionExperiment({ ...record(), id: 'original' }, { reconcileCreate: true })).toThrow();
    expect(localStorage.getItem(scopedRecordKey(LOCAL_EXPERIMENTS_KEY))).toBe('corrupt');
  });
});
