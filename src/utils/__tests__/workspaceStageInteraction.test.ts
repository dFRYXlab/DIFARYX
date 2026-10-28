import { describe, expect, it } from 'vitest';
import { getTechniqueWorkspaceConfig } from '../../data/techniqueWorkspaceContent';
import { xrdStagePanelIds, xrdStagePresentation, projectXrdStageStates, type XrdLiveWorkflow } from '../workspaceStageInteraction';
describe('XRD UI state projection, without execution authority', () => {
 it('keeps the existing XRD navigator consistent with smoothing before baseline correction', () => {
  expect(getTechniqueWorkspaceConfig('xrd').pipeline.slice(0,4).map(step => step.id)).toEqual(['calibration','smooth','baseline','peaks']);
 });
 it('does not claim that configuration or selection executes an operation', () => {
  expect(xrdStagePresentation('baseline','active').label).toBe('Not run');
  expect(xrdStagePresentation('baseline','pending').label).toBe('Not run');
  expect(xrdStagePresentation('baseline','done').label).toBe('Not run');
 });
 it('never upgrades a context, fitting or refinement flag into computed output', () => {
  for(const state of ['active','done','pending','optional']) {
   expect(xrdStagePresentation('calibration',state).label).toBe('Context');
   expect(xrdStagePresentation('fit',state).label).toBe('Unavailable');
   expect(xrdStagePresentation('refinement',state).label).toBe('Unavailable');
  }
 });
 it('fails closed on unknown stages and defaults to source/range rather than the whole catalog', () => {
  expect(xrdStagePanelIds('unknown')).toEqual([]);
  expect(xrdStagePanelIds(null)).toEqual(['range_radiation']);
 });
});

const points = [{ x: 1.12345, y: -2.3456 }, { x: 2.12345, y: 4.12345 }];
const parameters = { twoThetaMin: 1, twoThetaMax: 3, smoothingMethod: 'none', baselineMethod: 'none',
 minProminence: 10, minDistance: 0.2, minHeight: 5, maxPeakCount: 20, wavelengthAngstrom: 1.5406,
 referenceMatchEnabled: true, referenceSource: 'internal_curated', matchTolerance: 0.15,
 candidatePhaseIds: ['one'], minMatchedPeaks: 3, minCoverageRatio: 0.4, minCandidateScore: 0.6, useRelativeIntensity: false };
const record = { id: 'run-one', projectId: 'p', datasetId: 'd', technique: 'XRD', parameters: { runnerParameters: parameters } };
const live: XrdLiveWorkflow = { runId: 'run-one', projectId: 'p', datasetId: 'd', inputPoints: points, parameters,
 executionLog: [{ step: 'preprocess_xrd', status: 'complete', summary: 'Aggregate preprocess' },
 { step: 'detect_xrd_peaks', status: 'complete', summary: 'Detection ran' },
 { step: 'search_phase_database', status: 'complete', summary: 'Search ran' }] };
const input = () => ({source: {projectId:'p', datasetId:'d', points, available:true}, selectedRunId:'run-one', record, live, draft:parameters});
describe('evidence-bound XRD projection', () => {
 it('has no completed stages in Raw, regardless of historical live/record hints', () => {
  const state = projectXrdStageStates({...input(), selectedRunId:''});
  expect(state.view).toBe('raw');expect(state.persistence).toBe('No result selected');
  expect(Object.values(state.stages).every(s=>s.execution!=='completed')).toBe(true);
  expect(state.executionLog).toEqual([]);expect(state.stages.baseline.configuration).toBe('configured');
 });
 it('uses only actual bound operations; aggregate preprocessing is not a per-stage receipt', () => {
  const state=projectXrdStageStates(input());
  expect(state.persistence).toBe('Saved');expect(state.stages.peaks.execution).toBe('completed');
  expect(state.stages.match.execution).toBe('completed');
  for(const id of ['smooth','baseline']) {expect(state.stages[id].label).toBe('Not recorded');expect(state.stages[id].output).toBe('not_recorded');}
  expect(state).not.toHaveProperty('scientificValidation');expect(state).not.toHaveProperty('humanReview');
 });
 it('reads exact serialized recorded runner settings without rewriting the record',()=>{
  const state=projectXrdStageStates({...input(),record:{...record,parameters:{runnerParameters:JSON.stringify(parameters)}}});
  expect(state.stages.peaks.execution).toBe('completed');expect(state.stages.baseline.configuration).toBe('configured');
 });
 it.each(['{broken','[]','123','null'])('fails closed on malformed runner parameter metadata %s',value=>{
  const state=projectXrdStageStates({...input(),record:{...record,parameters:{runnerParameters:value}}});
  expect(state.stages.peaks.execution).toBe('not_recorded');expect(state.stages.baseline.configuration).toBe('not_recorded');
 });
 it('preserves a legacy Saved fact and output access without inventing missing trace or parameters', () => {
  const state=projectXrdStageStates({...input(),live:null,record:{...record,parameters:{baselineMethod:'none'}}});
  expect(state.view).toBe('result');expect(state.persistence).toBe('Saved');
  expect(state.stages.peaks.execution).toBe('not_recorded');expect(state.stages.baseline.configuration).toBe('not_recorded');
 });
 it.each(['missing','foreign-project','foreign-dataset','wrong-technique','wrong-run'])('rejects %s record authority', kind => {
  const bad=kind==='missing'?null:{...record,...(kind==='foreign-project'?{projectId:'other'}:kind==='foreign-dataset'?{datasetId:'other'}:kind==='wrong-technique'?{technique:'XPS'}:{id:'other'})};
  const state=projectXrdStageStates({...input(),live:null,record:bad});
  expect(state.view).toBe('unavailable');expect(state.persistence).not.toBe('Saved');
  expect(state.stages.peaks.label).toBe('Unavailable');
 });
 it.each(['missing','project','dataset','run','changed-source','missing-input','parameters','duplicate-log'])('does not trust %s live execution evidence',kind=>{
  const bad=kind==='missing'?null:{...live,
   ...(kind==='project'?{projectId:'other'}:kind==='dataset'?{datasetId:'other'}:kind==='run'?{runId:'other'}:
   kind==='changed-source'?{inputPoints:[{...points[0],y:100},points[1]]}:kind==='missing-input'?{inputPoints:[]}:
   kind==='parameters'?{parameters:{...parameters,baselineMethod:'polynomial'}}:
   kind==='duplicate-log'?{executionLog:[...live.executionLog,live.executionLog[1]]}:{})};
  const state=projectXrdStageStates({...input(),live:bad});
  expect(state.stages.peaks.execution).toBe('not_recorded');expect(state.persistence).toBe('Saved');
 });
 it('rejects all execution evidence when source access is unavailable',()=>{
  const state=projectXrdStageStates({...input(),source:{...input().source,available:false}});
  expect(state.view).toBe('unavailable');expect(state.executionLog).toEqual([]);
 });
 it('separates changed upstream draft/dependencies from immutable recorded completion',()=>{
  const before=JSON.stringify({record,live,points});
  const state=projectXrdStageStates({...input(),draft:{...parameters,baselineMethod:'polynomial'}});
  expect(state.stages.baseline.configuration).toBe('changed');expect(state.stages.peaks.dependency).toBe('draft_changed');
  expect(state.stages.peaks.execution).toBe('completed');expect(state.persistence).toBe('Saved');
  expect(state.draftChanged).toBe(true);expect(JSON.stringify({record,live,points})).toBe(before);
 });
 it('does not stale upstream numerical state for matching-only or inactive settings edits',()=>{
  let state=projectXrdStageStates({...input(),draft:{...parameters,minCandidateScore:0.8}});
  expect(state.stages.match.configuration).toBe('changed');expect(state.stages.peaks.dependency).toBe('unchanged');
  state=projectXrdStageStates({...input(),draft:{...parameters,smoothingRadius:99,smoothingPolynomialOrder:8}});
  expect(state.draftChanged).toBe(false);
 });
 it('keeps zero-feature detection completion and unavailable matching distinct',()=>{
  const state=projectXrdStageStates({...input(),live:{...live,executionLog:[
   {step:'detect_xrd_peaks',status:'warning',summary:'Detected 0 sharp peaks and 0 broad features'},
   {step:'search_phase_database',status:'warning',summary:'Reference matching was disabled'}]}});
  expect(state.stages.peaks.execution).toBe('completed');expect(state.stages.match.execution).toBe('unavailable');
 });
 it('keeps actual recorded errors separate from configuration and unverified legacy error flags',()=>{
  const state=projectXrdStageStates({...input(),live:{...live,executionLog:[{step:'detect_xrd_peaks',status:'error',summary:'Failed'}]}});
  expect(state.stages.peaks.execution).toBe('failed');expect(state.stages.peaks.configuration).toBe('configured');
  expect(xrdStagePresentation('peaks','error').label).toBe('Not run');
 });
});
