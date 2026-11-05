import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { XRDReferenceMatchPanel } from '../xrd/XRDReferenceMatchPanel';
import { XRDBoundaryPanel } from '../xrd/XRDBoundaryPanel';
import { buildWorkspaceXrdProcessingParams } from '../../../utils/xrdParameterAdapter';
import { TechniqueEvidenceRail } from '../TechniqueEvidenceRail';
import { XrdReferenceSelector } from '../xrd/XrdMatchInspection';
import { TechniqueWorkspaceShell } from '../TechniqueWorkspaceShell';
import * as datasets from '../../../data/demoProjects';
import * as runner from '../../../agents/xrdAgent/runner';
import * as recordsApi from '../../../services/api/scientificRecords';
import * as idb from '../../../utils/indexedDbStorage';
import * as sessions from '../../../data/analysisSessions';
import { createUploadedSignalRun, UPLOADED_SIGNAL_RUNS_KEY } from '../../../data/uploadedSignalRuns';
import { clearCanonicalReadCache, cacheCompleteUploadedRun } from '../../../data/canonicalScientificCache';
import { DEFAULT_XRD_PARAMETERS } from '../../../config/xrdDefaults';
import { xrdToFlatParameters } from '../../../utils/xrdParameterAdapter';
import { setRecordScope } from '../../../utils/recordNamespace';

// Existing repository hook-double pattern: actual shell effects, handlers and runner.
// Storage, routing and providers are isolated; the browser suite covers native mounting.
const hooks = vi.hoisted(() => ({ slots: [] as any[], refs: [] as any[], index: 0, refIndex: 0,
  effects: [] as Array<() => unknown>, deps: [] as any[], effectIndex: 0,
  query: new URLSearchParams(), navigation: [] as string[], projectContext: null as any, user: null as any }));
vi.mock('react', async original => {
  const actual: any = await original();
  const overrides = {
    useState: (initial: any) => {
      const index = hooks.index++;
      if (!(index in hooks.slots)) {
        let value = typeof initial === 'function' ? initial() : initial;
        const eligible = structuredClone(DEFAULT_XRD_PARAMETERS);
        eligible.baseline.method = 'none'; eligible.smoothing.method = 'none';


        hooks.slots[index] = value;
      }
      return [hooks.slots[index], (next: any) => { hooks.slots[index] = typeof next === 'function' ? next(hooks.slots[index]) : next; }];
    },
    useRef: (initial: any) => { const index = hooks.refIndex++; return hooks.refs[index] ?? (hooks.refs[index] = { current: initial }); },
    useMemo: (factory: () => unknown) => factory(), useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => unknown, deps?: any[]) => {
      const index = hooks.effectIndex++, previous = hooks.deps[index];
      if (!deps || !previous || deps.some((value, i) => !Object.is(value, previous[i]))) hooks.effects.push(effect);
      hooks.deps[index] = deps ? [...deps] : undefined;
    },
  };
  return { ...actual, ...overrides, default: { ...actual.default, ...overrides } };
});
vi.mock('react-router-dom', async original => ({ ...await original<any>(),
  useSearchParams: () => [hooks.query, vi.fn()], useNavigate: () => (search: string) => {
    hooks.navigation.push(search); hooks.query = new URLSearchParams(search.replace(/^\?/, ''));
  },
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: hooks.user }) }));
vi.mock('../../../contexts/ProjectContext', () => ({ useProjectContext: () => hooks.projectContext }));
vi.mock('../../../context/XrdWorkflowRuntimeContext', () => ({ useXrdWorkflowRuntime: () => ({
  updateRuntimeEvidence: vi.fn(), setActiveStage: vi.fn(), setProcessingStatus: vi.fn(), set7E4ValidationStatus: vi.fn(),
}) }));
vi.mock('../../../utils/backendStatus', () => ({ useBackendStatus: () => ({ xrdStatus: {}, agentStatus: {} }), BackendStatusBadge: () => null }));
vi.mock('../../../utils/indexedDbStorage', async original => ({ ...await original<any>(),
  getCanonicalDatasetRecord: vi.fn(async () => null), openCanonicalDatabase: vi.fn(async () => null),
}));

function find(node: any, predicate: (node: any) => boolean): any {
  if (!node || typeof node !== 'object') return undefined;
  if (predicate(node)) return node;
  for (const child of [node.props?.children].flat(Infinity)) { const match = find(child, predicate); if (match) return match; }
}
const graph = (tree: any) => find(tree, node => Array.isArray(node.props?.externalData))?.props;
const selector = (tree: any) => find(tree, node => node.props?.['aria-label'] === 'XRD source or saved result')?.props;
const button = (tree: any, label: string) => find(tree, node => node.type === 'button' && (node.props['aria-label'] === label || node.props.children === label))?.props;
function render(technique: 'xrd' | 'xps' = 'xrd') {
  hooks.index = 0; hooks.refIndex = 0; hooks.effectIndex = 0; hooks.effects = [];
  const tree = TechniqueWorkspaceShell({ technique });
  hooks.effects.forEach(effect => effect()); return tree;
}
const source = () => datasets.getDatasetsByTechnique('cufe2o4-sba15', 'XRD')[0];
function run(id = 'run-one', features = [{ position: 35.5, intensity: 90, label: 'Recorded feature', fwhm: 0.4 }]): datasets.ProcessingRun {
  return { id, datasetId: source().id, projectId: source().projectId, technique: 'XRD', timestamp: '2026-10-27T01:00:00Z',
    parameters: { baselineMethod: 'none', smoothingMethod: 'none', wavelength: 1.5406, algorithmVersion: 'recorded-version' },
    outputData: [{ x: 30, y: 10 }, { x: 35.5, y: 90 }, { x: 40, y: 11 }], detectedFeatures: features, evidence: [], log: [] };
}
const seed = (runs: datasets.ProcessingRun[]) => localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify(runs));
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function noScience() {
  const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
  const commit = vi.spyOn(recordsApi, 'commitTechniqueResultDurably');
  const write = vi.spyOn(datasets, 'saveProcessingRun');
  const evidenceWrite = vi.spyOn(datasets, 'saveEvidence');
  const sessionWrite = vi.spyOn(sessions, 'saveAnalysisSession');
  return () => { expect(execute).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled(); expect(evidenceWrite).not.toHaveBeenCalled(); expect(sessionWrite).not.toHaveBeenCalled(); };
}
beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
  localStorage.clear(); sessionStorage.clear(); clearCanonicalReadCache();
  hooks.slots = []; hooks.refs = []; hooks.deps = []; hooks.navigation = [];
  hooks.projectContext = null; hooks.user = null; setRecordScope(null);
  hooks.query = new URLSearchParams('project=cufe2o4-sba15&mode=demo');
  vi.stubGlobal('window', { localStorage, sessionStorage, addEventListener: vi.fn(), removeEventListener: vi.fn(), requestIdleCallback: vi.fn(), cancelIdleCallback: vi.fn(), setTimeout, clearTimeout });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); clearCanonicalReadCache(); setRecordScope(null); });


const rail = (tree: any) => find(tree, node => node.type === TechniqueEvidenceRail).props;
const sourceDetails = (tree: any) => ({ props: { children: [rail(tree).dataset.fileName, ...rail(tree).extraMetadata.map((row: any) => row.value)] } });
function xrdControls(tree: any) {
  const parameters = find(tree, node => node.type?.name === 'ParametersPanel');
  const xrd = parameters.type(parameters.props);
  return xrd.type(xrd.props);
}
const controlIds = (node: any): string[] => {
  if (!node || typeof node !== 'object') return [];
  return [...(node.props?.id?.startsWith('param-panel-') ? [node.props.id] : []), ...[node.props?.children].flat(Infinity).flatMap(controlIds)];
};

const matching = (tree: any) => find(xrdControls(tree), node => node.type === XRDReferenceMatchPanel);
describe('PR15 corrective inspector workflow preservation', () => {
 it('separates original source information and genuine association from matching hypotheses', () => {
  const noWrites = noScience(); let tree=render();tree=render();
  const sourceInfo=sourceDetails(tree);
  expect(JSON.stringify(sourceInfo)).toContain(source().fileName);
  expect(find(find(tree,n=>n.props?.['aria-label']==='Workspace inspector'),n=>n.props?.['aria-label']==='Spectrum information')).toBeUndefined();
  expect(JSON.stringify(sourceInfo)).toContain(source().id);
  expect(JSON.stringify(sourceInfo)).toContain(source().xLabel);
  expect(JSON.stringify(sourceInfo)).toContain(source().yLabel);
  expect(find(sourceInfo,node=>node.props?.to===`/project/${source().projectId}?mode=demo`)).toBeDefined();
  expect(find(tree,node=>node.props?.label==='Declared phases')).toBeUndefined();
  const insertion=find(sourceDetails(tree),node=>node.props?.['aria-label']==='Spectrum project insertion');
  expect(JSON.stringify(insertion)).toContain('unavailable');
  expect(find(insertion,node=>node.type==='button')).toBeUndefined();
  expect(graph(tree).externalData).toEqual(source().dataPoints);
  expect(rail(tree).xrdStages.peaks.execution).toBe('not_started');noWrites();
 });
 it('offers the existing session-only association only for the exact available local source', async () => {
  const uploaded=createUploadedSignalRun({fileName:'association.xy',technique:'XRD',sampleIdentity:'CuFe₂O₄/SBA-15',xAxisLabel:'2theta (deg)',yAxisLabel:'Intensity (a.u.)',points:source().dataPoints});
  cacheCompleteUploadedRun(uploaded);localStorage.setItem(UPLOADED_SIGNAL_RUNS_KEY,JSON.stringify([uploaded]));
  const session=sessions.saveAnalysisSession({...sessions.createAnalysisSession('xrd',uploaded.fileName),uploadedRunId:uploaded.id});
  vi.mocked(idb.getCanonicalDatasetRecord).mockResolvedValue({availability:'AVAILABLE',datasetInstanceId:uploaded.id,rawPoints:source().dataPoints,fidelity:'FULL_RESOLUTION'} as any);
  hooks.query=new URLSearchParams({source:'user_uploaded',upload:uploaded.id,session:session.analysisId});
  const noWrites=noScience();let tree=render();await Promise.resolve();await Promise.resolve();tree=render();tree=render();
  const insertion=find(sourceDetails(tree),node=>node.props?.['aria-label']==='Spectrum project insertion');
  expect(find(insertion,node=>node.props?.to===`/analysis/session/${session.analysisId}/attach`)).toBeDefined();
  expect(JSON.stringify(insertion)).toContain('does not insert or move the spectrum');
  vi.spyOn(sessions,'getAnalysisSession').mockReturnValue({...session,uploadedRunId:'foreign-source'});
  tree=render();tree=render();
  expect(find(find(sourceDetails(tree),node=>node.props?.['aria-label']==='Spectrum project insertion'),node=>node.props?.to?.includes('/attach'))).toBeUndefined();
  expect(uploaded.projectId).toBeUndefined();noWrites();
 });
 it('does not turn an unknown Project or foreign Dataset into an association link', () => {
  const noWrites=noScience();hooks.query=new URLSearchParams('project=unknown-corrective&dataset=cufe2o4-sba15-xrd-demo&mode=demo');
  let tree=render();tree=render();
  expect(find(sourceDetails(tree),node=>node.props?.to?.startsWith('/project/'))).toBeUndefined();
  expect(JSON.stringify(tree)).toContain('No verified project association');expect(rail(tree).agentPath).toBe('');noWrites();
 });
 it('passes editable candidate filters and criteria to the real runner while declared elements/phases remain context only', async () => {
  let tree=render();tree=render();rail(tree).onStepClick('match');tree=render();
  let m=matching(tree);
  m.props.onKnownElementsChange('Cu(All), Fe(All)');m.props.onDeclaredPhasesChange('CuFe2O4');
  m.props.onCandidatePhaseIdsChange('cufe2o4'); tree=render();m=matching(tree);
  m.props.onToleranceTwoThetaChange(0.15); tree=render();m=matching(tree);
  m.props.onMinMatchedPeaksChange(3); tree=render();m=matching(tree);
  m.props.onMinCoverageRatioChange(0.4); tree=render();m=matching(tree);
  m.props.onMinScoreChange(0.6);
  tree=render();m=matching(tree);
  expect(m.props.knownElements).toBe('Cu(All), Fe(All)');expect(m.props.declaredPhases).toBe('CuFe2O4');
  const view=m.type(m.props);
  expect(find(view,node=>node.props?.label==='Minimum coverage').props.onChange).toBe(m.props.onMinCoverageRatioChange);
  expect(find(view,node=>node.props?.label==='Minimum score').props.onChange).toBe(m.props.onMinScoreChange);
  expect(JSON.stringify(view)).toContain('do not filter browser candidates');
  const controls=find(tree,node=>node.type?.name==='ParametersPanel').props;
  controls.onXrdParametersChange((current:any)=>({...current,baseline:{...current.baseline,method:'none'},smoothing:{...current.smoothing,method:'none'}}));
  tree=render();const runnerSpy=vi.spyOn(runner,'runXrdPhaseIdentificationAgent');const commit=vi.spyOn(recordsApi,'commitTechniqueResultDurably');
  const write=vi.spyOn(datasets,'saveProcessingRun');const before=digest(source());
  expect(runnerSpy).not.toHaveBeenCalled();expect(commit).not.toHaveBeenCalled();expect(write).not.toHaveBeenCalled();
  await button(tree,'Reprocess Peaks').onClick();
  expect(runnerSpy).toHaveBeenCalledTimes(1);expect(commit).toHaveBeenCalledTimes(1);
  const actual=runnerSpy.mock.calls[0][1];
  expect(actual).toMatchObject({candidatePhaseIds:['cufe2o4'],matchTolerance:0.15,minMatchedPeaks:3,minCoverageRatio:0.4,minCandidateScore:0.6});
  expect(actual).not.toHaveProperty('knownElements');expect(actual).not.toHaveProperty('declaredPhases');
  expect(runnerSpy.mock.results[0].value.candidates.every((item:any)=>item.phase.id==='cufe2o4')).toBe(true);
  expect(commit.mock.calls[0][0].parameters.runnerParameters).toEqual(actual);
  expect(JSON.parse(datasets.getProcessingRuns(source().id)[0].parameters.runnerParameters as string)).toEqual(actual);
  expect(digest(source())).toBe(before);
 });
 it('retains all matching option arrays, advanced callbacks and reference-set metadata', () => {
  let tree=render();tree=render();rail(tree).onStepClick('match');tree=render();
  const node=matching(tree);const props={...node.props,useRelativeIntensity:true};const view=node.type(props);
  for(const [label,callback] of [['Enable reference matching','onEnabledChange'],['Reference source','onReferenceSourceChange'],['Candidate phase IDs','onCandidatePhaseIdsChange'],['Position tolerance','onToleranceTwoThetaChange'],['Minimum matched peaks','onMinMatchedPeaksChange'],['Minimum coverage','onMinCoverageRatioChange'],['Minimum score','onMinScoreChange'],['Relative-intensity comparison (unavailable)','onUseRelativeIntensityChange'],['Intensity tolerance','onIntensityToleranceRatioChange'],['Search intent','onMatchModeChange'],['Application context','onAnalysisModeChange'],['Require reference set','onRequireReferenceSetForMatchChange'],['Require declared context','onRequireSampleContextForTargetedMatchChange'],['Unknown-search metadata','onAllowUnknownSearchChange']]) {
    expect(find(view,n=>n.props?.label===label)?.props.onChange).toBe(props[callback]);
  }
  expect(find(view,n=>n.props?.label==='Reference source').props.options).toBe(props.referenceSourceOptions);
  expect(find(view,n=>n.props?.label==='Search intent').props.options).toBe(props.matchModeOptions);
  expect(find(view,n=>n.props?.label==='Application context').props.options).toBe(props.analysisModeOptions);
  expect(JSON.stringify(view)).toContain(props.referenceSetId);
  expect(JSON.stringify(view)).toContain('does not select a separate browser catalogue');
 });
 it('explicit Result selection opens visible evidence and does not upgrade claim-request flags to approval', () => {
  const saved=run();seed([saved]);const noWrites=noScience();let tree=render();tree=render();
  selector(tree).onChange({target:{value:saved.id}});tree=render();tree=render();
  const evidence=find(tree,node=>node.props?.['aria-label']==='Selected XRD evidence');
  expect(evidence).toBeDefined();expect(JSON.stringify(evidence)).toContain('recorded-version');
  expect(JSON.stringify(evidence)).toContain('Not established by processing');
  expect(graph(tree).externalData).toEqual(saved.outputData);
  expect(rail(tree).xrdStages.peaks.execution).toBe('not_recorded');
  const boundary=XRDBoundaryPanel({hasResult:true,allowIdentityClaim:true,allowPhasePurityClaim:true,boundaryNotes:['Source limitation retained']});
  expect(JSON.stringify(boundary)).toContain('Claims not established');
  expect(JSON.stringify(boundary)).toContain('not validation or reviewer authority');
  expect(JSON.stringify(boundary)).toContain('Source limitation retained');
  noWrites();
 });
 it('inspects actual recorded feature values and graph selection without replacing scientific output', () => {
  const saved=run();seed([saved]);hooks.query.set('run',saved.id);const noWrites=noScience();
  let tree=render();tree=render();button(tree,'Evidence').onClick();tree=render();
  const values=find(tree,node=>node.props?.['aria-label']==='Recorded feature values');
  expect(JSON.stringify(values)).toContain('35.500');expect(JSON.stringify(values)).toContain('90.0');
  const pick=find(values,node=>node.type==='button'&&node.props?.['aria-label']?.startsWith('Inspect feature '));
  expect(pick.props.disabled).toBe(false);pick.props.onClick();tree=render();
  expect(graph(tree).selectedPeakPosition).toBe(35.5);expect(graph(tree).externalData).toEqual(saved.outputData);
  button(tree,'Peaks').onClick();tree=render();
  expect(JSON.stringify(tree)).toContain('35.5');expect(datasets.getProcessingRuns()[0]).toEqual(saved);noWrites();
 });

 it('opens contextual evidence with the original feature label after graph selection from Parameters', () => {
  const saved=run();saved.detectedFeatures[0].label='Recorded feature for inspection';seed([saved]);hooks.query.set('run',saved.id);
  const noWrites=noScience();let tree=render();tree=render();button(tree,'Parameters').onClick();tree=render();
  expect(find(tree,n=>n.props?.['aria-label']==='Selected XRD evidence')).toBeUndefined();
  graph(tree).onPeakSelect(saved.detectedFeatures[0].position);tree=render();
  const inspector=find(tree,n=>n.props?.['aria-label']==='Workspace inspector');
  expect(find(inspector,n=>n.props?.['aria-label']==='Selected XRD evidence')).toBeDefined();
  expect(JSON.stringify(find(inspector,n=>n.props?.['aria-label']==='Selected XRD feature'))).toContain('Recorded feature for inspection');
  const centre=find(tree,n=>n.type==='main'&&n.props?.className?.includes('workspace-center-panel'));
  expect(find(centre,n=>n.props?.['aria-label']==='Selected XRD feature')).toBeUndefined();
  expect(graph(tree).externalData).toEqual(saved.outputData);expect(datasets.getProcessingRuns()[0]).toEqual(saved);noWrites();
 });

 it('keeps exact Result selection while consolidating persistent metadata in the Inspector', () => {
  const first=run('result-a'),second=run('result-b');seed([first,second]);
  const noWrites=noScience();let tree=render();tree=render();
  const centre=find(tree,n=>n.type==='main'&&n.props?.className?.includes('workspace-center-panel'));
  const inspector=find(tree,n=>n.props?.['aria-label']==='Workspace inspector');
  expect(find(centre,n=>n.props?.['aria-label']==='XRD workflow persistence')).toBeUndefined();
  expect(find(centre,n=>n.props?.['aria-label']==='XRD scientific validation')).toBeUndefined();
  expect(find(inspector,n=>n.props?.['aria-label']==='XRD workflow persistence')).toBeDefined();
  expect(find(inspector,n=>n.props?.['aria-label']==='XRD scientific validation')).toBeDefined();
  const choices=selector(tree).children.flat(Infinity).filter((n:any)=>n?.type==='option');
  for(const id of ['result-a','result-b']) expect(JSON.stringify(choices.find((n:any)=>n.props.value===id))).toContain(id);
  selector(tree).onChange({target:{value:second.id}});tree=render();tree=render();
  expect(selector(tree).value).toBe(second.id);expect(graph(tree).externalData).toEqual(second.outputData);
  expect(datasets.getProcessingRuns()).toEqual([first,second]);noWrites();
 });

 it('shows method-consumed smoothing controls and retains inactive values without execution', () => {
  const noWrites=noScience();let tree=render();tree=render();rail(tree).onStepClick('smooth');tree=render();
  const configure=(method:string)=>{
    const parameters=find(tree,n=>n.type?.name==='ParametersPanel').props;
    parameters.onXrdParametersChange((current:any)=>({...current,smoothing:{...current.smoothing,method,windowSize:9,polynomialOrder:3}}));
    tree=render();return xrdControls(tree);
  };
  let view=configure('none');
  expect(find(view,n=>n.props?.label==='Window size')).toBeUndefined();
  expect(find(view,n=>n.props?.label==='Polynomial order')).toBeUndefined();
  view=configure('moving_average');
  expect(find(view,n=>n.props?.label==='Window size').props.value).toBe(9);
  expect(find(view,n=>n.props?.label==='Polynomial order')).toBeUndefined();
  view=configure('savitzky_golay');
  expect(find(view,n=>n.props?.label==='Window size').props.value).toBe(9);
  expect(find(view,n=>n.props?.label==='Polynomial order').props.value).toBe(3);
  const method=find(view,n=>n.props?.label==='Method');method.props.onChange('none');tree=render();
  expect(find(tree,n=>n.type?.name==='ParametersPanel').props.xrdParameters.smoothing).toEqual({method:'none',windowSize:9,polynomialOrder:3});
  noWrites();
 });

 it('keeps inactive ALS settings inspectable without presenting them as polynomial parameters', () => {
  const noWrites=noScience();let tree=render();tree=render();rail(tree).onStepClick('baseline');tree=render();
  const controls=find(tree,n=>n.type?.name==='ParametersPanel').props;
  controls.onXrdParametersChange((current:any)=>({...current,baseline:{...current.baseline,method:'polynomial',lambda:123000,p:0.03}}));tree=render();
  const view=xrdControls(tree),details=find(view,n=>n.type==='details'&&JSON.stringify(n).includes('Baseline method details'));
  expect(find(details,n=>n.props?.label==='Lambda').props.value).toBe(123000);
  expect(find(details,n=>n.props?.label==='p').props.value).toBe(0.03);
  find(view,n=>n.props?.label==='Method').props.onChange('none');tree=render();
  expect(find(tree,n=>n.type?.name==='ParametersPanel').props.xrdParameters.baseline).toEqual({method:'none',lambda:123000,p:0.03});
  noWrites();
 });

});
