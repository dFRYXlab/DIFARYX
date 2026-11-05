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
import { createUploadedSignalRun, saveUploadedSignalRun, UPLOADED_SIGNAL_RUNS_KEY } from '../../../data/uploadedSignalRuns';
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

describe('uploaded XRD caller Project identity at durable Save', () => {
 async function uploaded(project: string | null, requested: string | null = project) {
  const points = source().dataPoints;
  const upload = createUploadedSignalRun({ fileName: 'closure-synthetic.xy', technique: 'XRD', sampleIdentity: 'Synthetic source',
   xAxisLabel: '2theta', yAxisLabel: 'Intensity', points });
  // The canonical record is authoritative even if a cached projection claims the requested owner.
  Object.assign(upload, { projectId: requested });
  saveUploadedSignalRun(upload); cacheCompleteUploadedRun(upload);
  hooks.query = new URLSearchParams({ mode: 'demo', source: 'user_uploaded', upload: upload.id });
  if (requested !== null) hooks.query.set('project', requested);
  vi.mocked(idb.getCanonicalDatasetRecord).mockResolvedValue({ datasetInstanceId: upload.id, projectId: project, technique: 'XRD',
   rawPoints: points, availability: 'AVAILABLE', fidelity: 'FULL_RESOLUTION', lockedContext: { xAxisLabel: '2theta', yAxisLabel: 'Intensity' } } as any);
  vi.spyOn(idb, 'saveCanonicalDatasetRecord').mockResolvedValue({ ok: true });
  let tree: any;
  for (let i=0;i<4;i++) { tree=render(); await new Promise(resolve=>setTimeout(resolve,0)); }
  find(tree,n=>n.type?.name==='ParametersPanel').props.onXrdParametersChange((p:any)=>({...p,baseline:{...p.baseline,method:'none'},smoothing:{...p.smoothing,method:'none'}}));
  tree=render(); tree=render(); return { upload, tree };
 }
 it.each(['project-a', 'project-b', null])('commits the explicit %s source owner without a fallback or scientific transform', async project => {
  const { upload, tree }=await uploaded(project);const before=digest(source().dataPoints);const commit=vi.spyOn(recordsApi,'commitTechniqueResultDurably');
  await button(tree,'Reprocess Peaks').onClick();
  expect(commit).toHaveBeenCalledWith(expect.objectContaining({projectId:project,datasetId:upload.id,technique:'XRD',source:'user_uploaded'}));
  const saved=datasets.getProcessingRuns().filter(r=>r.datasetId===upload.id);expect(saved).toHaveLength(1);expect(digest(source().dataPoints)).toBe(before);
  const acknowledged=graph(render());expect(acknowledged.externalData).toEqual(saved[0].outputData);
  expect(acknowledged.peakMarkers.map(p=>p.id)).toEqual(saved[0].detectedFeatures.map((_,i)=>`${saved[0].id}-peak-${i}`));
  expect(acknowledged.peakMarkers.map(p=>[p.position,p.intensity])).toEqual(saved[0].detectedFeatures.map(p=>[p.position,p.intensity]));
 });
 it.each(['project-b', null])('rejects foreign or missing %s cached ownership against the canonical Project A source', async requested => {
  const prior=run('older-valid');seed([prior]);const {tree}=await uploaded('project-a',requested);const before=digest(datasets.getProcessingRuns());
  await button(tree,'Reprocess Peaks').onClick();expect(digest(datasets.getProcessingRuns())).toBe(before);
  expect(JSON.stringify(render())).toContain('Canonical source does not match');
 });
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
describe('U2 XRD execution state authority in the real shell',()=>{
 const stages=(tree:any)=>rail(tree).xrdStages;
 const resetMount=()=>{hooks.slots=[];hooks.refs=[];hooks.deps=[];};
 const renderReady=()=>{render();return render();};
 const controls=(tree:any)=>find(tree,node=>node.type?.name==='ParametersPanel').props;
 const configureNone=(tree:any)=>controls(tree).onXrdParametersChange((p:any)=>({...p,baseline:{...p.baseline,method:'none'},smoothing:{...p.smoothing,method:'none'}}));
 it('ignores hydrated done/active/error hints in fresh Raw, including after remount',()=>{
  let tree=renderReady();const noWrites=noScience();
  const key=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)!).find(k=>k.startsWith('difaryx-technique-session:xrd:'))!;
  const cached=JSON.parse(localStorage.getItem(key)!);cached.pipelineStates={baseline:'error',smooth:'active',peaks:'done',match:'done'};
  localStorage.setItem(key,JSON.stringify(cached));resetMount();tree=renderReady();
  expect(stages(tree).peaks.execution).toBe('not_started');expect(stages(tree).match.label).toBe('Not run');
  expect(graph(tree).externalData).toEqual(source().dataPoints);noWrites();
 });
 it('projects fresh -> full run -> Raw -> remount -> exact saved -> upstream draft without science writes from inspection',async()=>{
  let tree=renderReady();configureNone(tree);tree=renderReady();
  const execute=vi.spyOn(runner,'runXrdPhaseIdentificationAgent');const write=vi.spyOn(datasets,'saveProcessingRun');
  const sourceBytes=digest(source());
  await button(tree,'Reprocess Peaks').onClick();tree=renderReady();
  expect(execute).toHaveBeenCalledTimes(1);expect(write).toHaveBeenCalledTimes(1);
  const saved=datasets.getProcessingRuns()[0], savedBytes=digest(saved);
  expect(stages(tree).peaks.execution).toBe('completed');expect(stages(tree).smooth.label).toBe('Not recorded');
  expect(stages(tree).baseline.label).toBe('Not recorded');
  const noWrites=noScience();execute.mockClear();write.mockClear();
  selector(tree).onChange({target:{value:''}});tree=renderReady();
  expect(stages(tree).peaks.execution).toBe('not_started');expect(graph(tree).externalData).toEqual(source().dataPoints);
  resetMount();tree=renderReady();expect(stages(tree).match.execution).toBe('not_started');
  selector(tree).onChange({target:{value:saved.id}});tree=renderReady();
  expect(stages(tree).peaks.execution).toBe('not_recorded');expect(graph(tree).externalData).toEqual(saved.outputData);
  button(tree,'Parameters').onClick();tree=renderReady();
  controls(tree).onXrdParametersChange((p:any)=>({...p,baseline:{...p.baseline,method:'polynomial'}}));tree=renderReady();
  expect(stages(tree).baseline.configuration).toBe('changed');expect(stages(tree).peaks.dependency).toBe('draft_changed');
  expect(graph(tree).externalData).toEqual(saved.outputData);expect(digest(datasets.getProcessingRuns()[0])).toBe(savedBytes);
  expect(digest(source())).toBe(sourceBytes);noWrites();
 });
 it.each(['missing','foreign-project','foreign-dataset','wrong-technique'])('fails closed on %s selected Result',kind=>{
  const saved=run();seed(kind==='missing'?[]:[{...saved,...(kind==='foreign-project'?{projectId:'other'}:kind==='foreign-dataset'?{datasetId:'other'}:{technique:'XPS'})} as any]);
  hooks.query.set('run',saved.id);const noWrites=noScience();const tree=renderReady();
  expect(stages(tree).peaks.label).toBe('Unavailable');expect(JSON.stringify(tree)).toContain('No replacement result is displayed');
  expect(graph(tree)?.externalData??[]).toEqual([]);noWrites();
 });
 it('does not carry selected-run stage authority across source or Project switching',()=>{
  const saved=run();seed([saved]);hooks.query.set('run',saved.id);let tree=renderReady();
  expect(stages(tree).peaks.execution).toBe('not_recorded');const noWrites=noScience();
  hooks.query.set('dataset','missing-source');tree=renderReady();
  expect(stages(tree).peaks.label).toBe('Unavailable');expect(graph(tree)?.externalData??[]).toEqual([]);
  hooks.query.delete('dataset');hooks.query.set('project','foreign-project');tree=renderReady();
  expect(stages(tree).match.label).toBe('Unavailable');expect(datasets.getProcessingRuns()[0]).toEqual(saved);noWrites();
 });
 it('keeps a zero-feature Saved Result accessible with no invented stage history',()=>{
  const saved=run('zero',[]);seed([saved]);hooks.query.set('run',saved.id);const noWrites=noScience();const tree=renderReady();
  expect(stages(tree).peaks.execution).toBe('not_recorded');expect(graph(tree).peakMarkers).toEqual([]);
  expect(graph(tree).externalData).toEqual(saved.outputData);expect(datasets.getProcessingRuns()[0]).toEqual(saved);noWrites();
 });
 it('preserves historical Result and its execution authority after an actual runtime failure',async()=>{
  const saved=run();seed([saved]);hooks.query.set('run',saved.id);let tree=renderReady();button(tree,'Parameters').onClick();tree=renderReady();configureNone(tree);tree=renderReady();
  const before=digest(datasets.getProcessingRuns());const execute=vi.spyOn(runner,'runXrdPhaseIdentificationAgent').mockImplementation(()=>{throw new Error('U2 runtime failure');});
  const write=vi.spyOn(datasets,'saveProcessingRun');await button(tree,'Reprocess Peaks').onClick();tree=renderReady();
  expect(execute).toHaveBeenCalledTimes(1);expect(write).not.toHaveBeenCalled();
  expect(stages(tree).peaks.execution).toBe('not_recorded');expect(graph(tree).externalData).toEqual(saved.outputData);
  expect(JSON.stringify(tree)).toContain('U2 runtime failure');expect(digest(datasets.getProcessingRuns())).toBe(before);
 });
});
