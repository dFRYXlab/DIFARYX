import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {commitTechniqueProcessingRun,type CommitTechniqueProcessingRunInput} from '../canonicalProcessingCommit';
import {getProcessingRun,getProcessingRuns} from '../demoProjects';
import {clearCanonicalReadCache} from '../canonicalScientificCache';
const runs='difaryx-demo-processing-runs',evidence='difaryx-demo-evidence';
const input=(technique:CommitTechniqueProcessingRunInput['technique']='XRD'):CommitTechniqueProcessingRunInput=>({
 projectId:'wo05-synthetic-project',datasetId:'wo05-'+technique,technique,source:'demo',fileName:'wo05-synthetic.xy',
 parameters:{threshold:0.123456789,requested:'None',effective:'None',runnerParameters:{algorithmVersion:'synthetic-storage-contract',range:[10.123456789,80.987654321]}},
 outputData:[{x:10.123456789,y:0},{x:35.5123456789,y:87.654321987},{x:80.987654321,y:-2.3456789}],
 detectedFeatures:[{id:'transient-test-feature',position:35.5123456789,intensity:87.654321987,fwhm:0.123456789,label:'Synthetic storage feature'}],
 processingLog:['Synthetic storage contract only; no claimed scientific execution'],createSessionIfMissing:false,
 processingAlgorithmVersion:'synthetic-storage-contract'});
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');localStorage.clear();clearCanonicalReadCache();});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();clearCanonicalReadCache();});
describe('WO05 actual local commit and re-read',()=>{
 it.each(['XRD','XPS','FTIR','Raman'] as const)('roundtrips %s output/parameter native precision and prior exact history',technique=>{
  const first=commitTechniqueProcessingRun(input(technique));const firstBytes=JSON.stringify(getProcessingRun(first.processingRun.id));
  const next=commitTechniqueProcessingRun({...input(technique),detectedFeatures:[]});
  expect(getProcessingRun(first.processingRun.id)?.outputData).toEqual(input(technique).outputData);expect(JSON.stringify(getProcessingRun(first.processingRun.id))).toBe(firstBytes);
  expect(getProcessingRun(next.processingRun.id)?.detectedFeatures).toEqual([]);expect(getProcessingRun(next.processingRun.id)?.outputData).toEqual(input(technique).outputData);
  expect(getProcessingRun(first.processingRun.id)?.parameters.threshold).toBe(0.123456789);
  expect(JSON.parse(String(getProcessingRun(first.processingRun.id)?.parameters.runnerParameters))).toEqual(input(technique).parameters.runnerParameters);
  expect(getProcessingRun(first.processingRun.id)?.detectedFeatures[0]).not.toHaveProperty('id'); // Existing durable packing; do not equate transient IDs.
 });
 it('does not substitute the latest record for a missing exact ID',()=>{
  const first=commitTechniqueProcessingRun(input());expect(getProcessingRun('wo05-missing')).toBeNull();expect(getProcessingRun(first.processingRun.id)?.id).toBe(first.processingRun.id);
 });
 it('preserves all previous catalogs if the processing-run write fails after evidence writes',()=>{
  commitTechniqueProcessingRun(input());const before={runs:localStorage.getItem(runs),evidence:localStorage.getItem(evidence)};
  const write=localStorage.setItem.bind(localStorage);vi.spyOn(localStorage,'setItem').mockImplementation((k,v)=>{if(k===runs)throw new DOMException('Synthetic quota rejection','QuotaExceededError');write(k,v);});
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(localStorage.getItem(runs)).toBe(before.runs);expect(localStorage.getItem(evidence)).toBe(before.evidence);
 });
 it('does not acknowledge a result catalog write without exact readback',()=>{
  commitTechniqueProcessingRun(input());const before=localStorage.getItem(runs);const write=localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage,'setItem').mockImplementation((k,v)=>{if(k!==runs)write(k,v);});
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(localStorage.getItem(runs)).toBe(before);
 });
 it('rejects an unacknowledged evidence write without adding a result or changing earlier catalogs',()=>{
  commitTechniqueProcessingRun(input());const before={runs:localStorage.getItem(runs),evidence:localStorage.getItem(evidence)};const write=localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage,'setItem').mockImplementation((k,v)=>{if(k!==evidence)write(k,v);});
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(localStorage.getItem(runs)).toBe(before.runs);expect(localStorage.getItem(evidence)).toBe(before.evidence);
 });
 it('keeps duplicate identical explicit record acknowledgement on the same ID without multiplying results',async()=>{
  const {saveProcessingRun}=await import('../demoProjects');const first=commitTechniqueProcessingRun(input()).processingRun;
  saveProcessingRun(first);expect(getProcessingRuns().filter(r=>r.id===first.id)).toHaveLength(1);expect(getProcessingRun(first.id)).toEqual(first);
 });
 it('never deletes evidence acknowledged by another project during an interrupted result write',()=>{
  const first=commitTechniqueProcessingRun(input()).processingRun;const before=JSON.stringify(getProcessingRun(first.id));
  const foreign={id:'foreign-acknowledged-evidence',datasetId:'other-project-dataset',technique:'XRD',claim:'Synthetic other project',support:'Already acknowledged elsewhere',limitations:'Storage test only',evidenceRole:'supporting'};
  const write=localStorage.setItem.bind(localStorage);vi.spyOn(localStorage,'setItem').mockImplementation((k,v)=>{if(k===runs){write(evidence,JSON.stringify([...JSON.parse(localStorage.getItem(evidence)??'[]'),foreign]));throw new Error('Synthetic interrupted write');}write(k,v);});
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(JSON.parse(localStorage.getItem(evidence)!)).toContainEqual(foreign);expect(JSON.stringify(getProcessingRun(first.id))).toBe(before);
 });
 it.each(['{"priorAcknowledged":"requires manual review"}','{"priorAcknowledged":"requires manual review"'])('does not replace malformed result catalog %s or its prior evidence with a fresh empty history',malformed=>{
  commitTechniqueProcessingRun(input());const previous=localStorage.getItem(evidence);localStorage.setItem(runs,malformed);
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(localStorage.getItem(runs)).toBe(malformed);expect(localStorage.getItem(evidence)).toBe(previous);
 });
 it.each(['{"priorEvidence":"requires review"}','{"priorEvidence":"requires review"'])('preserves malformed evidence catalog %s instead of silently resetting it during a Save',malformed=>{
  commitTechniqueProcessingRun(input());const previous=localStorage.getItem(runs);localStorage.setItem(evidence,malformed);
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(localStorage.getItem(evidence)).toBe(malformed);expect(localStorage.getItem(runs)).toBe(previous);
 });
 it('does not acknowledge a Save with an unacknowledged required AnalysisSession association',async()=>{
  const {createAnalysisSession,saveAnalysisSession,ANALYSIS_SESSION_STORAGE_KEY}=await import('../analysisSessions');
  const session=saveAnalysisSession({...createAnalysisSession('xrd','wo05-synthetic.xy'),projectId:'wo05-synthetic-project'});const before={runs:localStorage.getItem(runs),evidence:localStorage.getItem(evidence),sessions:localStorage.getItem(ANALYSIS_SESSION_STORAGE_KEY)};
  const write=localStorage.setItem.bind(localStorage);vi.spyOn(localStorage,'setItem').mockImplementation((k,v)=>{if(k!==ANALYSIS_SESSION_STORAGE_KEY)write(k,v);});
  expect(()=>commitTechniqueProcessingRun({...input(),sessionId:session.analysisId})).toThrow();expect(localStorage.getItem(runs)).toBe(before.runs);expect(localStorage.getItem(evidence)).toBe(before.evidence);expect(localStorage.getItem(ANALYSIS_SESSION_STORAGE_KEY)).toBe(before.sessions);
 });
 it('preserves unrelated historical records and partial previous evidence on failed Save',()=>{
  const prior=commitTechniqueProcessingRun(input()).processingRun;const other=commitTechniqueProcessingRun({...input(),projectId:'other-project',datasetId:'other-dataset'}).processingRun;
  const partial={id:'previous-unassociated-evidence',datasetId:'prior-source',technique:'XPS',claim:'Synthetic partial previous state'};localStorage.setItem(evidence,JSON.stringify([...JSON.parse(localStorage.getItem(evidence)!),partial]));const previous={runs:localStorage.getItem(runs),evidence:localStorage.getItem(evidence)};
  const write=localStorage.setItem.bind(localStorage);vi.spyOn(localStorage,'setItem').mockImplementation((k,v)=>{if(k===runs)throw new Error('Synthetic failure');write(k,v);});
  expect(()=>commitTechniqueProcessingRun(input())).toThrow();expect(localStorage.getItem(runs)).toBe(previous.runs);expect(localStorage.getItem(evidence)).toBe(previous.evidence);expect(getProcessingRun(prior.id)).toEqual(prior);expect(getProcessingRun(other.id)).toEqual(other);
 });
 it('does not acknowledge an uploaded result whose required IndexedDB association failed',async()=>{
  const {commitTechniqueResultDurably}=await import('../../services/api/scientificRecords');const idb=await import('../../utils/indexedDbStorage');
  const {createUploadedSignalRun,getUploadedRunById}=await import('../uploadedSignalRuns');const {cacheCompleteUploadedRun}=await import('../canonicalScientificCache');
  const prior=commitTechniqueProcessingRun(input()).processingRun;const before={runs:localStorage.getItem(runs),evidence:localStorage.getItem(evidence)};
  const source=createUploadedSignalRun({fileName:'wo05_xrd_source.xy',technique:'XRD',points:input().outputData,sampleIdentity:'Synthetic upload',xAxisLabel:'2theta',yAxisLabel:'Intensity'});cacheCompleteUploadedRun(source);
  vi.spyOn(idb,'getCanonicalDatasetRecord').mockResolvedValue({datasetInstanceId:source.id,projectId:null,technique:'XRD',rawPoints:source.points,extractedFeatures:source.extractedFeatures} as any);
  vi.spyOn(idb,'saveCanonicalDatasetRecord').mockResolvedValue({ok:false,error:'Synthetic IndexedDB transaction abort'});
  await expect(commitTechniqueResultDurably({...input(),source:'user_uploaded',projectId:null,datasetId:source.id,uploadedRunId:source.id})).rejects.toThrow();
  expect(localStorage.getItem(runs)).toBe(before.runs);expect(localStorage.getItem(evidence)).toBe(before.evidence);expect(getProcessingRun(prior.id)).toEqual(prior);expect(getUploadedRunById(source.id)?.extractedFeatures).toEqual(source.extractedFeatures);
 });
});
