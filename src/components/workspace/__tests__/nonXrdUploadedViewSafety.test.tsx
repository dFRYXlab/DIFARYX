import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUploadedSignalRun, UPLOADED_SIGNAL_RUNS_KEY } from '../../../data/uploadedSignalRuns';
import * as uploaded from '../../../data/uploadedSignalRuns';
import * as sessions from '../../../data/analysisSessions';
import * as commits from '../../../services/api/scientificRecords';
import * as graphExport from '../../../utils/graphExport';
import { cacheCompleteUploadedRun, clearCanonicalReadCache } from '../../../data/canonicalScientificCache';
import { TechniqueWorkspaceShell } from '../TechniqueWorkspaceShell';
import { getTechniqueWorkspaceConfig } from '../../../data/techniqueWorkspaceContent';
import { getDatasetsByTechnique } from '../../../data/demoProjects';
import * as demoDatasets from '../../../data/demoProjects';
import * as xrdRunner from '../../../agents/xrdAgent/runner';
import * as datasetAdapters from '../../../utils/techniqueDatasetAdapters';
import { XrdReferenceSelector, XrdMatchInspection } from '../xrd/XrdMatchInspection';
import { runXpsProcessing } from '../../../agents/xpsAgent/runner';
import { demoDatasetToXpsDataset } from '../../../utils/techniqueDatasetAdapters';
import { runRamanProcessing } from '../../../agents/ramanAgent/runner';
import { demoDatasetToRamanDataset } from '../../../utils/techniqueDatasetAdapters';

// Existing hook-double test pattern: execute actual component effects/handlers,
// with ephemeral storage and no browser/backend or persistent fixture.
const hooks = vi.hoisted(() => ({ states: [] as any[], index: 0, effects: [] as Array<() => unknown>,
  effectIndex: 0, effectDeps: [] as any[], query: new URLSearchParams(), refs: [] as any[], refIndex: 0, canonicalPoints: [] as Array<{x: number; y: number}> }));
vi.mock('react', async original => {
  const actual: any = await original();
  const overrides = {
    useState: (initial: any) => {
      const i = hooks.index++;
      if (!(i in hooks.states)) hooks.states[i] = typeof initial === 'function' ? initial() : initial;
      return [hooks.states[i], (next: any) => { hooks.states[i] = typeof next === 'function' ? next(hooks.states[i]) : next; }];
    },
    useRef: (initial: any) => { const i = hooks.refIndex++; return hooks.refs[i] ?? (hooks.refs[i] = { current: initial }); },
    useMemo: (factory: () => unknown) => factory(), useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => unknown, deps?: any[]) => {
      const i = hooks.effectIndex++; const previous = hooks.effectDeps[i];
      if (!deps || !previous || deps.length !== previous.length || deps.some((v, j) => !Object.is(v, previous[j]))) hooks.effects.push(effect);
      hooks.effectDeps[i] = deps ? [...deps] : undefined;
    },
  };
  return { ...actual, ...overrides, default: { ...actual.default, ...overrides } };
});
vi.mock('react-router-dom', async original => ({ ...(await original() as object),
  useSearchParams: () => [hooks.query, vi.fn()], useNavigate: () => vi.fn() }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../../contexts/ProjectContext', () => ({ useProjectContext: () => null }));
vi.mock('../../../context/XrdWorkflowRuntimeContext', () => ({ useXrdWorkflowRuntime: () => ({
  updateRuntimeEvidence: vi.fn(), setActiveStage: vi.fn(), setProcessingStatus: vi.fn(), set7E4ValidationStatus: vi.fn(),
}) }));
vi.mock('../../../utils/backendStatus', () => ({ useBackendStatus: () => ({ xrdStatus: {}, agentStatus: {} }), BackendStatusBadge: () => null }));
vi.mock('../useCanonicalXrdInput', () => ({ useCanonicalXrdInput: () => hooks.canonicalPoints }));
vi.mock('../../../utils/indexedDbStorage', async original => ({ ...(await original() as object),
  getCanonicalDatasetRecord: async () => null, openCanonicalDatabase: async () => null }));

const records = new Map<string, string>();
const storage = { getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => { records.set(key, value); }, removeItem: (key: string) => records.delete(key),
  clear: () => records.clear(), key: (i: number) => [...records.keys()][i] ?? null, get length() { return records.size; } };
function findPropsWith(node: any, name: string): any {
  if (!node || typeof node !== 'object') return undefined;
  if (typeof node.props?.[name] === 'function') return node.props;
  for (const child of [node.props?.children].flat(Infinity)) { const found = findPropsWith(child, name); if (found) return found; }
}
function findButton(node: any, text: string): any {
  if (!node || typeof node !== 'object') return undefined;
  if (node.type === 'button' && (node.props['aria-label'] === text || node.props.title === text
    || [node.props.children].flat(Infinity).some(child => typeof child === 'string' && child.trim() === text))) return node.props.onClick;
  for (const child of [node.props?.children].flat(Infinity)) { const found = findButton(child, text); if (found) return found; }
}
function findRole(node: any, role: string, label?: string): any {
  if (!node || typeof node !== 'object') return undefined;
  if (node.props?.role === role && (!label || node.props['aria-label'] === label)) return node.props;
  for (const child of [node.props?.children].flat(Infinity)) { const found = findRole(child, role, label); if (found) return found; }
}
function findDataProps(node: any): any {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node.props?.externalData)) return node.props;
  for (const child of [node.props?.children].flat(Infinity)) { const found = findDataProps(child); if (found) return found; }
}
function findFeatureProps(node: any): any {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node.props?.features)) return node.props;
  for (const child of [node.props?.children].flat(Infinity)) { const found = findFeatureProps(child); if (found) return found; }
}
function findComponentProps(node:any,type:any):any {
  if (!node || typeof node !== 'object') return undefined;
  if (node.type===type) return node.props;
  for (const child of [node.props?.children].flat(Infinity)) { const found=findComponentProps(child,type); if (found) return found; }
}
function findXrdInspectionProps(node: any): any {
  if (!node || typeof node !== 'object') return undefined;
  if (node.props && 'rawPoints' in node.props && 'recordedRun' in node.props) return node.props;
  for (const child of [node.props?.children].flat(Infinity)) { const found = findXrdInspectionProps(child); if (found) return found; }
}
function render(technique: 'xrd' | 'ftir' | 'raman' | 'xps', mode: 'quick' | 'project' = 'quick') {
  hooks.index = 0; hooks.refIndex = 0; hooks.effectIndex = 0; hooks.effects = [];
  const tree = TechniqueWorkspaceShell({ technique, mode });
  for (const effect of hooks.effects) effect();
  return tree;
}
beforeEach(() => {
  hooks.canonicalPoints = []; hooks.states = []; hooks.refs = []; hooks.effectDeps = []; records.clear(); clearCanonicalReadCache();
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
  vi.stubGlobal('localStorage', storage); vi.stubGlobal('window', { localStorage: storage,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), requestIdleCallback: vi.fn(), cancelIdleCallback: vi.fn() });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { clearCanonicalReadCache(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each(['ftir', 'raman', 'xps'] as const)('%s opening and filter/configuration changes cause zero scientific commits', async technique => {
  const run = createUploadedSignalRun({ fileName: 'signal.csv', technique: technique === 'raman' ? 'Raman' : technique.toUpperCase() as 'FTIR',
    sampleIdentity: 'Test signal', xAxisLabel: 'Position', yAxisLabel: 'Intensity', points: [{ x: 1080, y: 10 }, { x: 1100, y: 1 }] });
  run.extractedFeatures = [{ id: 'saved', technique: run.technique, position: 1080, intensity: 10, relativeIntensity: 100,
    prominence: 99, fwhm: 7.2, label: 'Saved measurement', context: 'Unassigned' }];
  cacheCompleteUploadedRun(run); records.set(UPLOADED_SIGNAL_RUNS_KEY, JSON.stringify([run]));
  const initial = sessions.createAnalysisSession(technique, run.fileName);
  const session = sessions.saveAnalysisSession({ ...initial, uploadedRunId: run.id, source: 'user_uploaded' });
  hooks.query = new URLSearchParams({ mode: 'quick', source: 'user_uploaded', upload: run.id, sessionId: session.analysisId });
  const runBefore = structuredClone(run); const sessionBefore = sessions.getAnalysisSession(session.analysisId);
  const writer = vi.spyOn(uploaded, 'updateUploadedRunProcessingResults');
  const sessionWriter = vi.spyOn(sessions, 'saveAnalysisSession');
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  let tree = render(technique);
  const pan = findButton(tree, 'Pan'); expect(pan).toBeTypeOf('function'); pan(); tree = render(technique);
  const zoom = findButton(tree, 'Zoom'); expect(zoom).toBeTypeOf('function'); zoom(); tree = render(technique);
  if (technique === 'ftir') { const clear = findButton(tree, 'Clear Peaks'); expect(clear).toBeTypeOf('function'); clear(); tree = render(technique); }
  // Invoke the existing parameters/filter handlers only, not Apply/Reprocess.
  const parameters = findButton(tree, 'Parameters'); expect(parameters).toBeTypeOf('function'); parameters(); tree = render(technique);
  const props = findPropsWith(tree, 'onIndustryFilterChange'); expect(props).toBeDefined();
  props.onIndustryFilterChange('Polymers');
  const control = getTechniqueWorkspaceConfig(technique).parameters[0];
  props.onChange(control, typeof control.defaultValue === 'number' ? control.defaultValue + 1 : control.defaultValue);
  render(technique);
  await Promise.resolve(); await Promise.resolve();
  expect(writer).not.toHaveBeenCalled(); expect(sessionWriter).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  expect(uploaded.getUploadedRunById(run.id)).toEqual(runBefore);
  expect(sessions.getAnalysisSession(session.analysisId)).toEqual(sessionBefore);
});

it('unavailable uploaded source cannot export a graph or claim a download', async () => {
  hooks.query = new URLSearchParams({ mode: 'quick', source: 'user_uploaded', upload: 'unavailable-integrity-review' });
  const exporter = vi.spyOn(graphExport, 'exportGraph');
  const writer = vi.spyOn(uploaded, 'updateUploadedRunProcessingResults');
  let tree = render('ftir');
  const actions = findButton(tree, 'Actions'); expect(actions).toBeTypeOf('function'); actions();
  tree = render('ftir');
  const exportAction = findButton(tree, 'Export Graph'); expect(exportAction).toBeTypeOf('function');
  await exportAction(); await Promise.resolve();
  tree = render('ftir');
  expect(findRole(tree, 'alert')?.children).toBe('The selected dataset has no available scientific graph to export. Open an available dataset first.');
  expect(exporter).not.toHaveBeenCalled(); expect(writer).not.toHaveBeenCalled(); expect(records.get(UPLOADED_SIGNAL_RUNS_KEY)).toBeUndefined();
});

it('ordinary Raman Demo executes from its source twice and projects the same computed graph and markers', async () => {
  hooks.query = new URLSearchParams({ project: 'fe3o4-nanoparticles', mode: 'demo' });
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  const source = getDatasetsByTechnique('fe3o4-nanoparticles', 'Raman')[0];
  const before = structuredClone(source);
  let tree = render('raman');
  await findButton(tree, 'Detect Modes')();
  expect(commit).toHaveBeenCalledTimes(1);
  const first = commit.mock.calls[0][0];
  expect(first.datasetId).toBe(source.id);
  expect(first.processingAlgorithmVersion).toBe('raman-processing-v2');
  expect(first.parameters).toMatchObject({ smoothingMethod: 'Moving Average', smoothingWindowSize: 9, polynomialOrder: 3, peakProminence: 0.14, peakMinDistance: 10 });
  const expected = runRamanProcessing(demoDatasetToRamanDataset(source), first.parameters);
  expect(first.outputData).toEqual(expected.signal.ramanShift.map((x, i) => ({ x, y: expected.signal.intensity[i] })));
  tree = render('raman');
  expect(findDataProps(tree)?.externalData).toEqual(first.outputData);
  expect(findDataProps(tree)?.peakMarkers.map((p: any) => p.position)).toEqual(first.detectedFeatures.map(p => p.position));
  expect(findDataProps(tree)?.peakMarkers.map((p: any) => p.label)).toEqual(first.detectedFeatures.map(p => p.label));
  await findButton(tree, 'Detect Modes')();
  expect(commit).toHaveBeenCalledTimes(2);
  expect(commit.mock.calls[1][0].outputData).toEqual(first.outputData);
  expect(getDatasetsByTechnique('fe3o4-nanoparticles', 'Raman')[0]).toEqual(before);
});

it('ordinary FTIR converts its percent-transmittance source, repeats deterministically and isolates source switches', async () => {
  hooks.query = new URLSearchParams({ project: 'fe3o4-nanoparticles', mode: 'demo' });
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  const source = getDatasetsByTechnique('fe3o4-nanoparticles', 'FTIR')[0]; const before = structuredClone(source);
  let tree = render('ftir');
  await findButton(tree, getTechniqueWorkspaceConfig('ftir').reprocessLabel)();
  expect(commit).toHaveBeenCalledTimes(1);
  const first = commit.mock.calls[0][0];
  expect(first).toMatchObject({ datasetId: source.id, processingAlgorithmVersion: 'ftir-processing-v3' });
  expect(first.parameters).toMatchObject({ sourceSignalRepresentation: 'Percent transmittance', signalTransformation: 'A = -log10(%T / 100)', signalMode: 'Absorbance' });
  tree = render('ftir');
  expect(findDataProps(tree)?.externalData).toEqual(first.outputData);
  expect(findDataProps(tree)?.yAxisLabel).toBe('Processed absorbance (dimensionless)');
  expect(findDataProps(tree)?.peakMarkers.map((p: any) => p.position)).toEqual(first.detectedFeatures.map(p => p.position));
  findButton(tree, getTechniqueWorkspaceConfig('ftir').centerTabs[1].label)();
  await findButton(tree, getTechniqueWorkspaceConfig('ftir').reprocessLabel)(); tree = render('ftir');
  expect(commit.mock.calls[1][0].outputData).toEqual(first.outputData);
  expect(findFeatureProps(tree)?.features.map((f: any) => [f.position, f.intensity, f.width])).toEqual(first.detectedFeatures.map(p => [p.position, p.intensity, p.fwhm]));
  hooks.query = new URLSearchParams({ project: 'cufe2o4-sba15', mode: 'demo' });
  render('ftir'); tree = render('ftir');
  expect(commit).toHaveBeenCalledTimes(2);
  await findButton(tree, getTechniqueWorkspaceConfig('ftir').reprocessLabel)();
  expect(commit.mock.calls[2][0].datasetId).toBe(getDatasetsByTechnique('cufe2o4-sba15', 'FTIR')[0].id);
  expect(commit.mock.calls[2][0].outputData).not.toEqual(first.outputData);
  expect(getDatasetsByTechnique('fe3o4-nanoparticles', 'FTIR')[0]).toEqual(before);
});

it('FTIR reflectance metadata fails visibly without conversion or a scientific commit', async () => {
  hooks.query = new URLSearchParams({ project: 'fe3o4-nanoparticles', mode: 'demo' });
  // An in-memory metadata fault; execute the real adapter and representation guard.
  const original = datasetAdapters.demoDatasetToFtirDataset;
  vi.spyOn(datasetAdapters, 'demoDatasetToFtirDataset').mockImplementation(source => original({ ...source, yLabel: 'Reflectance (%)' }));
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  let tree = render('ftir');
  await findButton(tree, getTechniqueWorkspaceConfig('ftir').reprocessLabel)(); tree = render('ftir');
  expect(JSON.stringify(findRole(tree, 'alert')?.children)).toContain('UNSUPPORTED_FTIR_REPRESENTATION');
  expect(JSON.stringify(tree)).toContain('Failed — no new result');
  expect(commit).not.toHaveBeenCalled();
});

it('a rejected Raman save never publishes the unacknowledged computed trace', async () => {
  hooks.query = new URLSearchParams({ project: 'fe3o4-nanoparticles', mode: 'demo' });
  vi.spyOn(commits, 'commitTechniqueResultDurably').mockRejectedValue(new Error('Storage write rejected'));
  let tree = render('raman'); const initialGraph = findDataProps(tree)?.externalData;
  await findButton(tree, 'Detect Modes')();
  tree = render('raman');
  expect(findDataProps(tree)?.externalData).toEqual(initialGraph);
  expect(JSON.stringify(findRole(tree, 'alert')?.children)).toContain('Storage write rejected');
  expect(JSON.stringify(tree)).toContain('Failed — no new result');
});

it('Raman acknowledgement cannot clear pending ALS selected while the previous configuration was saving', async () => {
  hooks.query = new URLSearchParams({ project: 'fe3o4-nanoparticles', mode: 'demo' });
  let finishSave: (value: any) => void;
  vi.spyOn(commits, 'commitTechniqueResultDurably').mockImplementation(() => new Promise(resolve => { finishSave = resolve; }));
  let tree = render('raman');
  const execution = findButton(tree, 'Detect Modes')();
  await Promise.resolve(); await Promise.resolve();
  expect(finishSave!).toBeTypeOf('function');
  findButton(tree, 'Parameters')(); tree = render('raman');
  const controls = findPropsWith(tree, 'onIndustryFilterChange');
  const baseline = getTechniqueWorkspaceConfig('raman').parameters.find(p => p.id === 'baselineMethod')!;
  controls.onChange(baseline, 'ALS');
  finishSave!({}); await execution;
  const state = hooks.states.find(value => value?.storageKey && value?.parameters && 'pendingRecalculation' in value);
  expect(state.parameters.baselineMethod).toBe('ALS');
  expect(state.pendingRecalculation).toBe(true);
  tree = render('raman');
  expect(JSON.stringify(tree)).toContain('Pending recalculation');
});


it('XPS survey commits exact applied parameters before graph/table publication, repeats and isolates sources', async () => {
  hooks.query = new URLSearchParams({ project: 'cofe2o4', mode: 'demo' });
  const source = getDatasetsByTechnique('cofe2o4', 'XPS')[0]; const before = structuredClone(source);
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  let tree = render('xps'); findButton(tree, 'Parameters')(); tree = render('xps');
  findPropsWith(tree, 'onIndustryFilterChange').onChange(getTechniqueWorkspaceConfig('xps').parameters.find(p => p.id === 'backgroundMethod')!, 'Linear');
  tree = render('xps'); await findButton(tree, 'Screen Survey Peaks')();
  expect(commit).toHaveBeenCalledTimes(1); const first = commit.mock.calls[0][0];
  expect(first).toMatchObject({ datasetId: source.id, processingAlgorithmVersion: 'xps-processing-v3' });
  expect(first.parameters).toMatchObject({ region: 'Survey', smoothingWindowSize: 1, energyShift: 0 });
  tree = render('xps'); expect(findDataProps(tree)?.externalData).toEqual(first.outputData);
  expect(findDataProps(tree)?.peakMarkers.map((p: any) => [p.position, p.intensity])).toEqual(first.detectedFeatures.map(p => [p.position,p.intensity]));
  findButton(tree, 'Peak List')(); tree = render('xps');
  expect(findFeatureProps(tree)?.features.map((p: any) => [p.position,p.intensity,p.fwhm])).toEqual(first.detectedFeatures.map(p => [p.position,p.intensity,p.fwhm]));
  await findButton(tree, 'Screen Survey Peaks')(); expect(commit.mock.calls[1][0].outputData).toEqual(first.outputData);
  findButton(tree, 'Parameters')(); tree = render('xps');
  const controls = findPropsWith(tree, 'onIndustryFilterChange');
  controls.onChange(getTechniqueWorkspaceConfig('xps').parameters.find(p => p.id === 'backgroundMethod')!, 'Tougaard');
  tree = render('xps'); await findButton(tree, 'Screen Survey Peaks')(); tree = render('xps');
  findButton(tree, 'Survey Spectrum')(); tree = render('xps');
  expect(commit).toHaveBeenCalledTimes(2); expect(JSON.stringify(findRole(tree,'alert')?.children)).toContain('BACKGROUND_METHOD_UNAVAILABLE');
  expect(JSON.stringify(tree)).toContain('Failed — no new result'); expect(findDataProps(tree)?.externalData).toEqual(first.outputData);
  hooks.query = new URLSearchParams({ project: 'cufe2o4-sba15', mode: 'demo' }); render('xps'); tree = render('xps');
  expect(findDataProps(tree)?.externalData).not.toEqual(first.outputData); expect(source).toEqual(before);
});

it('a rejected XPS save retains earlier graph/results and reports failure', async () => {
  hooks.query = new URLSearchParams({ project: 'cofe2o4', mode: 'demo' });
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  let tree = render('xps'); findButton(tree, 'Parameters')(); tree = render('xps');
  findPropsWith(tree, 'onIndustryFilterChange').onChange(getTechniqueWorkspaceConfig('xps').parameters.find(p => p.id === 'backgroundMethod')!, 'Linear');
  tree=render('xps'); await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  const before=findDataProps(tree)?.externalData;
  commit.mockRejectedValue(new Error('Storage write rejected'));
  await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  expect(findDataProps(tree)?.externalData).toEqual(before);
  expect(JSON.stringify(findRole(tree,'alert')?.children)).toContain('Storage write rejected');
  expect(JSON.stringify(tree)).toContain('Failed — no new result');
});


it('XPS acknowledgement cannot complete parameters changed while saving', async () => {
  hooks.query = new URLSearchParams({ project: 'cofe2o4', mode: 'demo' });
  let finishSave: (value: any) => void;
  vi.spyOn(commits, 'commitTechniqueResultDurably').mockImplementation(() => new Promise(resolve => { finishSave = resolve; }));
  let tree = render('xps'); findButton(tree,'Parameters')(); tree=render('xps');
  const background = getTechniqueWorkspaceConfig('xps').parameters.find(p => p.id === 'backgroundMethod')!;
  findPropsWith(tree,'onIndustryFilterChange').onChange(background,'Linear'); tree=render('xps');
  const execution=findButton(tree,'Screen Survey Peaks')(); await Promise.resolve(); await Promise.resolve();
  tree=render('xps'); findPropsWith(tree,'onIndustryFilterChange').onChange(background,'Tougaard');
  finishSave!({}); await execution; tree=render('xps');
  expect(JSON.stringify(tree)).toContain('Pending recalculation');
  expect(JSON.stringify(tree)).toContain('Selected background:');
  const state=hooks.states.find(value => value?.storageKey && value?.parameters && 'pendingRecalculation' in value);
  expect(state.parameters.backgroundMethod).toBe('Tougaard'); expect(state.pendingRecalculation).toBe(true);
});


it('XPS repeat smoothing and Background None always recompute from the original source arrays', async () => {
  hooks.query = new URLSearchParams({ project: 'cofe2o4', mode: 'demo' });
  const source=getDatasetsByTechnique('cofe2o4','XPS')[0]; const before=structuredClone(source);
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  let tree=render('xps'); findButton(tree,'Parameters')(); tree=render('xps');
  const controls=findPropsWith(tree,'onIndustryFilterChange');
  const definitions=getTechniqueWorkspaceConfig('xps').parameters;
  const bg=definitions.find(p=>p.id==='backgroundMethod')!; const sm=definitions.find(p=>p.id==='smoothingMethod')!;
  controls.onChange(bg,'Linear'); controls.onChange(sm,'Moving Average'); tree=render('xps');
  await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  const first=commit.mock.calls[0][0];
  const expected=runXpsProcessing(demoDatasetToXpsDataset(source),first.parameters);
  expect(first.outputData).toEqual(expected.signal.bindingEnergy.map((x,i)=>({x,y:expected.signal.intensity[i]})));
  await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  expect(commit.mock.calls[1][0].outputData).toEqual(first.outputData);
  const latest=findPropsWith(tree,'onIndustryFilterChange'); latest.onChange(bg,'None'); latest.onChange(sm,'None'); tree=render('xps');
  await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  expect(commit.mock.calls[2][0].outputData).toEqual(source.dataPoints);
  expect(findDataProps(tree)?.externalData).toEqual(source.dataPoints);
  expect(commit.mock.calls[2][0].parameters).toMatchObject({backgroundMethod:'None',smoothingMethod:'None',smoothingWindowSize:1});
  expect(source).toEqual(before);
});


it('opening an XPS regional preview performs no implicit scientific evidence write', async () => {
  hooks.query = new URLSearchParams({ project: 'cofe2o4', mode: 'demo' });
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  let tree=render('xps'); findButton(tree,'Parameters')(); tree=render('xps');
  const bg=getTechniqueWorkspaceConfig('xps').parameters.find(p=>p.id==='backgroundMethod')!;
  findPropsWith(tree,'onIndustryFilterChange').onChange(bg,'Linear'); tree=render('xps');
  await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  expect(findDataProps(tree)?.primarySeriesLabel).toBe('Processed survey');
  const count=commit.mock.calls.length;
  const stateBefore=hooks.states.find(value=>value?.storageKey && value?.parameters && 'pendingRecalculation' in value);
  const scientificStateBefore=JSON.stringify(stateBefore);
  const recordsBefore=[...records.entries()];
  findButton(tree,'Co')(); tree=render('xps');
  // The existing panel only emits evidence when given this callback. It is absent in a view.
  expect(findPropsWith(tree,'onElementEvidence')).toBeUndefined();
  expect(commit).toHaveBeenCalledTimes(count);
  expect(JSON.stringify(tree)).toContain('Regional preview');
  expect([...records.keys()].some(key=>/xps.*element.*evidence/i.test(key))).toBe(false);
  expect(JSON.stringify(hooks.states.find(value=>value?.storageKey && value?.parameters && 'pendingRecalculation' in value))).toBe(scientificStateBefore);
  const region=findPropsWith(tree,'onBackToSurvey');
  expect(region.features).toHaveLength(5);
  region.onPeakSelect(region.features[0].position); tree=render('xps');
  expect(findPropsWith(tree,'onBackToSurvey').selectedPeakPosition).toBe(region.features[0].position);
  region.onElementSelect('Fe'); tree=render('xps');
  expect(findPropsWith(tree,'onBackToSurvey').element).toBe('Fe');
  await findButton(tree,'Fit region')(); tree=render('xps');
  expect(findPropsWith(tree,'onBackToSurvey').processingError).toContain('without optimizing a model');
  expect(commit).toHaveBeenCalledTimes(count);
  findPropsWith(tree,'onBackToSurvey').onBackToSurvey(); tree=render('xps');
  expect(findDataProps(tree)?.externalData).toEqual(region.spectrumPoints);
  expect(JSON.stringify(hooks.states.find(value=>value?.storageKey && value?.parameters && 'pendingRecalculation' in value))).toBe(scientificStateBefore);
  expect([...records.entries()]).toEqual(recordsBefore);
});

it('a selected regional processing configuration fails without replacing the acknowledged Survey Result', async () => {
  hooks.query=new URLSearchParams({project:'cofe2o4',mode:'demo'});
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  let tree=render('xps'); findButton(tree,'Parameters')(); tree=render('xps');
  const controls=getTechniqueWorkspaceConfig('xps').parameters;
  findPropsWith(tree,'onIndustryFilterChange').onChange(controls.find(p=>p.id==='backgroundMethod'),'Linear'); tree=render('xps');
  await findButton(tree,'Screen Survey Peaks')(); tree=render('xps');
  const output=structuredClone(findDataProps(tree).externalData); const count=commit.mock.calls.length;
  findPropsWith(tree,'onIndustryFilterChange').onChange(controls.find(p=>p.id==='regionSelection'),'Co 2p'); tree=render('xps');
  const before=JSON.stringify(hooks.states.find(value=>value?.storageKey && value?.parameters && 'pendingRecalculation' in value));
  await findButton(tree,'Fit region')(); tree=render('xps');
  expect(JSON.stringify(findRole(tree,'alert')?.children)).toContain('without optimizing a model');
  expect(findDataProps(tree).externalData).toEqual(output); expect(commit).toHaveBeenCalledTimes(count);
  expect(JSON.stringify(hooks.states.find(value=>value?.storageKey && value?.parameters && 'pendingRecalculation' in value))).toBe(before);
});


it.each(['xrd', 'xps', 'ftir', 'raman'] as const)('W1 %s explicit source inspection and parameter edits execute no science', technique => {
  const source = getDatasetsByTechnique('cufe2o4-sba15', technique === 'raman' ? 'Raman' : technique.toUpperCase() as 'XRD')[0];
  const before = structuredClone(source);
  hooks.query = new URLSearchParams({ project: source.projectId, dataset: source.id, mode: 'demo' });
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  const runner = vi.spyOn(xrdRunner, 'runXrdPhaseIdentificationAgent');
  const preprocessing = vi.spyOn(xrdRunner, 'preprocess_xrd');
  let tree = render(technique); tree = render(technique);
  expect(findDataProps(tree)?.externalData).toEqual(source.dataPoints);
  expect(JSON.stringify(tree)).toContain(source.id);
  findButton(tree, 'Parameters')(); tree = render(technique);
  const props = findPropsWith(tree, 'onIndustryFilterChange');
  expect(props.onMarkStepDone).toBeUndefined();
  if (technique === 'xrd') {
    props.onXrdParametersChange((previous: any) => ({ ...previous, baseline: { ...previous.baseline, method: 'none' } }));
  } else {
    const control = getTechniqueWorkspaceConfig(technique).parameters.find(p => p.active)!;
    props.onChange(control, typeof control.defaultValue === 'number' ? control.defaultValue + 1 : control.defaultValue);
  }
  tree = render(technique); tree = render(technique);
  expect(findDataProps(tree)?.externalData).toEqual(source.dataPoints);
  expect(runner).not.toHaveBeenCalled(); expect(preprocessing).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  expect(source).toEqual(before);
  // An explicit foreign source cannot retain that graph or its evidence.
  hooks.query.set('dataset', 'cofe2o4-xps-demo');
  if (technique === 'xps') hooks.query.set('dataset', 'cufe2o4-sba15-ftir-demo');
  tree = render(technique); tree = render(technique);
  expect(findDataProps(tree)).toBeUndefined();
  expect(JSON.stringify(tree)).toContain('No substitute source is displayed.');
  findButton(tree, 'Evidence')(); tree = render(technique);
  // Availability belongs to this selected Dataset, never the project's static context.
  const serialized = JSON.stringify(tree);
  expect(serialized).toContain('"datasetStatus":"Unavailable"');
  expect(serialized).toContain('"focusedEvidence":null');
  expect(commit).not.toHaveBeenCalled();
});

it('W1 uploaded XRD opening, parameter edits and graph tools cannot run or save science', async () => {
  const source = getDatasetsByTechnique('cufe2o4-sba15', 'XRD')[0];
  const run = createUploadedSignalRun({ fileName: source.fileName, technique: 'XRD', sampleIdentity: source.sampleName,
    xAxisLabel: source.xLabel, yAxisLabel: source.yLabel, points: source.dataPoints });
  cacheCompleteUploadedRun(run); records.set(UPLOADED_SIGNAL_RUNS_KEY, JSON.stringify([run]));
  hooks.canonicalPoints = source.dataPoints;
  hooks.query = new URLSearchParams({ source: 'user_uploaded', upload: run.id, mode: 'quick' });
  const runner = vi.spyOn(xrdRunner, 'runXrdPhaseIdentificationAgent');
  const preprocessing = vi.spyOn(xrdRunner, 'preprocess_xrd');
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  const writer = vi.spyOn(uploaded, 'updateUploadedRunProcessingResults');
  const migration = vi.spyOn(uploaded, 'migrateLegacyCompactedRunsToIdb');
  let tree = render('xrd'); tree = render('xrd');
  findButton(tree, 'Parameters')(); tree = render('xrd');
  const props = findPropsWith(tree, 'onIndustryFilterChange');
  props.onXrdParametersChange((previous: any) => ({ ...previous, baseline: { ...previous.baseline, method: 'none' } }));
  tree = render('xrd'); tree = render('xrd');
  findButton(tree, 'Zoom')(); render('xrd');
  // Let the actual async hydration effect finish before checking migration/writes.
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(runner).not.toHaveBeenCalled(); expect(preprocessing).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled(); expect(writer).not.toHaveBeenCalled(); expect(migration).not.toHaveBeenCalled();
});

it('W1 saved XRD graph survives pending parameters, failed execution and source changes without recomputation', async () => {
  const source = getDatasetsByTechnique('cufe2o4-sba15', 'XRD')[0];
  // Reuse the existing saved-presentation regression values, isolated in test memory.
  const saved: any = { id: 'saved-xrd-run', projectId: source.projectId, datasetId: source.id, technique: 'XRD',
    timestamp: '2026-10-13T12:00:00Z', parameters: { baselineMethod: 'none', wavelength: 1.5406 },
    outputData: [{ x: 30, y: 100 }, { x: 31, y: 20 }], detectedFeatures: [{ position: 30, intensity: 100, fwhm: 0.471, label: 'peak 1' }], evidence: [], log: [] };
  const before = structuredClone(saved);
  vi.spyOn(demoDatasets, 'getProcessingRuns').mockReturnValue([saved]);
  hooks.query = new URLSearchParams({ project: source.projectId, mode: 'demo', run: saved.id });
  const preprocessing = vi.spyOn(xrdRunner, 'preprocess_xrd');
  const runner = vi.spyOn(xrdRunner, 'runXrdPhaseIdentificationAgent').mockImplementation(() => { throw new Error('W1 controlled processing failure'); });
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  let tree = render('xrd'); tree = render('xrd');
  expect(findDataProps(tree)?.externalData).toEqual(saved.outputData);
  expect(findDataProps(tree)?.primarySeriesLabel).toBe('Saved processed data');
  expect(JSON.stringify(tree)).toContain('Parameters recorded for displayed data');
  findButton(tree, 'Parameters')(); tree = render('xrd');
  findPropsWith(tree, 'onIndustryFilterChange').onXrdParametersChange((previous: any) => ({ ...previous,
    baseline: { ...previous.baseline, method: 'none' }, smoothing: { ...previous.smoothing, method: 'none' } }));
  tree = render('xrd'); tree = render('xrd');
  expect(findDataProps(tree)?.externalData).toEqual(saved.outputData); expect(preprocessing).not.toHaveBeenCalled();
  await findButton(tree, 'Reprocess Peaks')(); tree = render('xrd');
  expect(runner).toHaveBeenCalledTimes(1);
  expect(runner.mock.calls[0][0].dataPoints.map(p => ({x: p.x, y: p.y}))).toEqual([...source.dataPoints].sort((a,b) => a.x-b.x));
  expect(findDataProps(tree)?.externalData).toEqual(saved.outputData);
  expect(JSON.stringify(tree)).toContain('Failed'); expect(commit).not.toHaveBeenCalled(); expect(saved).toEqual(before);
  hooks.query.set('project', 'cofe2o4'); tree = render('xrd'); tree = render('xrd');
  expect(findDataProps(tree)?.externalData).not.toEqual(saved.outputData);
});


function w2XrdSelection() {
  const source = getDatasetsByTechnique('cufe2o4-sba15', 'XRD')[0];
  hooks.query = new URLSearchParams({ project: source.projectId, dataset: source.id, mode: 'demo' });
  let tree = render('xrd', 'project'); tree = render('xrd', 'project');
  findButton(tree, 'Parameters')(); tree = render('xrd', 'project');
  findPropsWith(tree, 'onIndustryFilterChange').onXrdParametersChange((previous: any) => ({ ...previous,
    baseline: { ...previous.baseline, method: 'none' }, smoothing: { ...previous.smoothing, method: 'moving_average' } }));
  tree = render('xrd', 'project'); tree = render('xrd', 'project');
  return {source, tree};
}

it('W2-A supported pending parameters execute the actual XRD runner and preserve exact source and measurements', async () => {
  const {source, tree: selected} = w2XrdSelection();
  const before = structuredClone(source);
  const runner = vi.spyOn(xrdRunner, 'runXrdPhaseIdentificationAgent');
  const commit = vi.spyOn(commits, 'commitTechniqueResultDurably');
  expect(JSON.stringify(selected)).toContain('Pending recalculation');
  expect(findDataProps(selected).externalData).toEqual(source.dataPoints);
  await findButton(selected, 'Reprocess Peaks')();
  let tree = render('xrd', 'project'); tree = render('xrd', 'project');
  expect(runner).toHaveBeenCalledTimes(1); expect(commit).toHaveBeenCalledTimes(1);
  const [input, applied] = runner.mock.calls[0];
  expect(input.datasetId).toBe(source.id);
  expect(input.dataPoints.map(p => ({x:p.x,y:p.y}))).toEqual([...source.dataPoints].sort((a,b)=>a.x-b.x));
  expect(applied).toMatchObject({algorithmVersion:'xrd-browser-workspace-3',baselineMethod:'none',smoothingMethod:'moving_average',smoothingRadius:3,
    minProminence:8,minHeight:12,minDistance:0.2,wavelengthAngstrom:1.5406,twoThetaMin:10,twoThetaMax:80});
  const result = runner.mock.results[0].value;
  expect(result.validation.ok).toBe(true); expect(result.detectedPeaks.length).toBeGreaterThan(0);
  expect(findDataProps(tree).externalData).toEqual(result.preprocessedData.map((p:any)=>({x:p.x,y:p.normalizedIntensity})));
  expect(findDataProps(tree).primarySeriesLabel).toBe('Processed data');
  expect(commit.mock.calls[0][0].parameters.runnerParameters).toEqual(applied);
  findButton(tree,'Evidence')(); tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Displayed processing run:');
  const acknowledged = await commit.mock.results[0].value;
  expect(JSON.stringify(tree)).toContain(acknowledged.processingRun.id);
  expect(commit.mock.calls[0][0].processingLog.join(' ')).toContain('custom XRD parameter(s)');
  expect(JSON.stringify(tree)).toContain('Completed');
  expect(JSON.stringify(tree)).toContain('Parameters recorded for displayed data');
  findButton(tree,'Peaks')(); tree=render('xrd','project');
  const features=findFeatureProps(tree).features;
  expect(features).toHaveLength(result.detectedPeaks.length);
  for (const [i,peak] of result.detectedPeaks.entries()) {
    expect(features[i]).toMatchObject({position:peak.position,intensity:peak.intensity,fwhm:peak.fwhm,dSpacing:peak.dSpacing});
    expect(peak.fwhm).toBeGreaterThan(0);
    expect(peak.dSpacing).toBeCloseTo(1.5406/(2*Math.sin(peak.position*Math.PI/360)),4);
  }
  expect(source).toEqual(before);
  const state=hooks.states.find(v=>v?.parameters && 'pendingRecalculation' in v);
  expect(state.pendingRecalculation).toBe(false);
  console.info('W2-A POSITIVE',JSON.stringify({datasetId:source.id,points:source.dataPoints.length,parameters:applied,
    peaks:result.detectedPeaks.map((p:any)=>({position:p.position,intensity:p.intensity,fwhm:p.fwhm,dSpacing:p.dSpacing,label:p.label})),
    candidates:result.candidates.map((c:any)=>({id:c.phase.id,score:c.score})),log:commit.mock.calls[0][0].processingLog}));
});

it('W2-A a wavelength-only edit must remain pending and reach the next runner snapshot', async () => {
  const {tree:selected}=w2XrdSelection();
  await findButton(selected,'Reprocess Peaks')();
  let tree=render('xrd','project'); tree=render('xrd','project');
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const before=structuredClone(findDataProps(tree).externalData);
  findPropsWith(tree,'onIndustryFilterChange').onXrdParametersChange((previous:any)=>({...previous,radiation:{...previous.radiation,wavelengthAngstrom:1.6}}));
  tree=render('xrd','project'); tree=render('xrd','project');
  const state=hooks.states.find(v=>v?.parameters && 'pendingRecalculation' in v);
  expect(state.pendingRecalculation).toBe(true);
  expect(findDataProps(tree).externalData).toEqual(before); expect(runner).not.toHaveBeenCalled();
  await findButton(tree,'Reprocess Peaks')();
  expect(runner.mock.calls[0][1]?.wavelengthAngstrom).toBe(1.6);
});

it('W2-A an explicit XRD execution is running until save acknowledgement and cannot be submitted twice', async () => {
  const {tree:selected}=w2XrdSelection();
  let finish:((value:any)=>void)|undefined;
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably').mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const action=findButton(selected,'Reprocess Peaks'); const execution=action();
  let tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('In progress');
  const repeated=findButton(tree,'Reprocess Peaks')();
  expect(runner).toHaveBeenCalledTimes(1); expect(commit).toHaveBeenCalledTimes(1);
  await repeated;
  finish!({}); await execution; tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Completed');
});

it('W2-A preflight blocks ALS before execution and preserves the last acknowledged XRD result', async () => {
  const {source, tree:selected}=w2XrdSelection(); const sourceBefore=structuredClone(source);
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  const migration=vi.spyOn(uploaded,'migrateLegacyCompactedRunsToIdb');
  const writer=vi.spyOn(uploaded,'updateUploadedRunProcessingResults');
  await findButton(selected,'Reprocess Peaks')();
  let tree=render('xrd','project'); tree=render('xrd','project');
  const graph=structuredClone(findDataProps(tree).externalData);
  const acknowledged=await commit.mock.results[0].value;
  const scientificRecords=[...records.entries()].filter(([key])=>!key.includes('parameter') && !key.includes('technique-session'));
  findPropsWith(tree,'onIndustryFilterChange').onXrdParametersChange((previous:any)=>({...previous,baseline:{...previous.baseline,method:'asymmetric_ls'}}));
  tree=render('xrd','project'); tree=render('xrd','project');
  const write=vi.spyOn(storage,'setItem');
  const runCount=demoDatasets.getProcessingRuns(source.id).length;
  await findButton(tree,'Reprocess Peaks')(); tree=render('xrd','project');
  expect(JSON.stringify(findRole(tree,'status','XRD processing availability'))).toContain('Asymmetric LS is unavailable');
  expect(runner).toHaveBeenCalledTimes(1); expect(write).not.toHaveBeenCalled();
  expect(demoDatasets.getProcessingRuns(source.id)).toHaveLength(runCount);
  expect(findDataProps(tree).externalData).toEqual(graph);
  expect(JSON.stringify(tree)).toContain(acknowledged.processingRun.id);
  expect(commit).toHaveBeenCalledTimes(1); expect(migration).not.toHaveBeenCalled(); expect(writer).not.toHaveBeenCalled();
  expect([...records.entries()].filter(([key])=>!key.includes('parameter') && !key.includes('technique-session'))).toEqual(scientificRecords);
  expect(source).toEqual(sourceBefore);
});

it.each(['FAILED','COMPLETION_UNKNOWN'] as const)('W2-A %s save acknowledgement retains the acknowledged graph and measurements', async stage => {
  const {tree:selected}=w2XrdSelection();
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  await findButton(selected,'Reprocess Peaks')();
  let tree=render('xrd','project'); tree=render('xrd','project');
  const graph=structuredClone(findDataProps(tree).externalData);
  const first=await commit.mock.results[0].value;
  const snapshot=structuredClone(first.processingRun);
  findPropsWith(tree,'onIndustryFilterChange').onXrdParametersChange((previous:any)=>({...previous,radiation:{...previous.radiation,wavelengthAngstrom:1.6}}));
  tree=render('xrd','project'); tree=render('xrd','project');
  commit.mockRejectedValueOnce(new commits.ProcessingSaveError(`Controlled ${stage} acknowledgement`,stage,'test-execution'));
  await findButton(tree,'Reprocess Peaks')(); tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Failed'); expect(JSON.stringify(tree)).toContain(stage);
  expect(JSON.stringify(tree)).toContain('No new processing result was acknowledged for this view');
  expect(JSON.stringify(tree)).toContain(first.processingRun.id);
  expect(findDataProps(tree).externalData).toEqual(graph); expect(first.processingRun).toEqual(snapshot);
  expect(hooks.states.find(v=>v?.parameters && 'pendingRecalculation' in v).pendingRecalculation).toBe(true);
});

it('W2-A source changes clear computed XRD evidence and an unavailable exact source cannot execute', async () => {
  const {tree:selected}=w2XrdSelection();
  await findButton(selected,'Reprocess Peaks')();
  let tree=render('xrd','project'); tree=render('xrd','project');
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  hooks.query.set('dataset','unavailable-w2-source');
  tree=render('xrd','project'); tree=render('xrd','project');
  expect(findDataProps(tree)).toBeUndefined();
  expect(JSON.stringify(tree)).toContain('No substitute source is displayed.');
  expect(JSON.stringify(tree)).not.toContain('Displayed processing run:');
  await findButton(tree,'Reprocess Peaks')();
  expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
});

it('W2-A a parameter edit while awaiting XRD acknowledgement stays pending for the next execution', async () => {
  const {tree:selected}=w2XrdSelection();
  let finish:((value:any)=>void)|undefined;
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably').mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const execution=findButton(selected,'Reprocess Peaks')();
  let tree=render('xrd','project');
  findPropsWith(tree,'onIndustryFilterChange').onXrdParametersChange((previous:any)=>({...previous,radiation:{...previous.radiation,wavelengthAngstrom:1.6}}));
  tree=render('xrd','project'); tree=render('xrd','project');
  finish!({}); await execution; tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Pending recalculation');
  const state=hooks.states.find(v=>v?.parameters && 'pendingRecalculation' in v);
  expect(state.parameters.wavelength).toBe(1.6); expect(state.pendingRecalculation).toBe(true);
  expect(commit.mock.calls[0][0].parameters.runnerParameters.wavelengthAngstrom).toBe(1.5406);
});

it('W2-A preloaded XRD annotations carry no computed or validated indexing claim', () => {
  const source=getDatasetsByTechnique('cufe2o4-sba15','XRD')[0];
  const before=structuredClone(source); const runsBefore=demoDatasets.getProcessingRuns();
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent'); const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  hooks.query=new URLSearchParams({project:source.projectId,dataset:source.id,mode:'demo'});
  let tree=render('xrd','project'); tree=render('xrd','project');
  expect(findDataProps(tree).primarySeriesLabel).toBe('Raw source data');
  expect(findDataProps(tree).peakMarkers).toHaveLength(0);
  expect(findDataProps(tree).externalData).toEqual(source.dataPoints);
  findButton(tree,'Match')(); tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Source metadata only; not computed features or validated indexing');
  expect(source).toEqual(before); expect(demoDatasets.getProcessingRuns()).toEqual(runsBefore);
  expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  const state=hooks.states.find(v=>v?.parameters && 'pipelineStates' in v);
  expect(Object.values(state.pipelineStates).slice(0,3)).not.toContain('done');
});

it('W2-A imported local XRD sources are not relabelled as bundled Demo annotations', () => {
  const source=structuredClone(getDatasetsByTechnique('cufe2o4-sba15','XRD')[0]);
  source.processingState.imported=true;
  vi.spyOn(demoDatasets,'getDataset').mockReturnValue(source);
  hooks.query=new URLSearchParams({project:source.projectId,dataset:source.id,mode:'demo'});
  let tree=render('xrd','project'); tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Imported local dataset');
  expect(JSON.stringify(tree)).not.toContain('Demo annotation:');
  expect(JSON.stringify(tree)).not.toContain('markers are preloaded Demo annotations');
});

it('W2-B addendum uses the exact acquisition array and saved output without processing or scientific writes', () => {
  const source = getDatasetsByTechnique('cufe2o4-sba15', 'XRD')[0];
  const saved: any = { id:'saved-inspection-only',projectId:source.projectId,datasetId:source.id,technique:'XRD',
    parameters:{wavelength:1.5406},outputData:[{x:30,y:100}],detectedFeatures:[],evidence:[],log:[] };
  vi.spyOn(demoDatasets,'getProcessingRuns').mockReturnValue([saved]);
  hooks.query=new URLSearchParams({project:source.projectId,dataset:source.id,mode:'demo',run:saved.id});
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  const writer=vi.spyOn(demoDatasets,'saveProcessingRun');
  const before=JSON.stringify({source,saved});
  let tree=render('xrd','project'); tree=render('xrd','project');
  findButton(tree,'Peaks')(); tree=render('xrd','project');
  const inspection=findXrdInspectionProps(tree);
  expect(inspection.rawPoints).toEqual(source.dataPoints); expect(inspection.rawPoints).toHaveLength(420);
  expect(inspection.rawPoints).not.toBe(saved.outputData); expect(inspection.recordedRun).toBe(saved);
  // A source switch cannot retain the saved numerical projection or the old raw array.
  hooks.query.set('dataset','missing-inspection-source'); tree=render('xrd','project'); tree=render('xrd','project');
  const missing=findXrdInspectionProps(tree);
  expect(missing.rawPoints).toBeUndefined(); expect(missing.recordedRun).toBeNull(); expect(missing.selectedFeature).toBeNull();
  expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled(); expect(writer).not.toHaveBeenCalled();
  expect(JSON.stringify({source,saved})).toBe(before);
});

it('Pattern and Match reuse the same XRD signal and reference selection without processing or saving',()=>{
  const source=getDatasetsByTechnique('cufe2o4-sba15','XRD')[0];
  const saved:any={id:'inspection-only-run',datasetId:source.id,projectId:source.projectId,technique:'XRD',parameters:{wavelength:1.5406},
    outputData:[{x:30.05,y:59.1},{x:35.56,y:100}],detectedFeatures:[{position:35.56,intensity:100,fwhm:1.338,label:'Recorded peak'}],evidence:[],log:[]};
  vi.spyOn(demoDatasets,'getProcessingRuns').mockReturnValue([saved]);
  hooks.query=new URLSearchParams({project:source.projectId,dataset:source.id,mode:'demo',run:saved.id});
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent'); const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  const writer=vi.spyOn(demoDatasets,'saveProcessingRun'); const before=JSON.stringify({source,saved});
  let tree=render('xrd','project'); tree=render('xrd','project');
  findDataProps(tree).onPeakSelect(35.56); tree=render('xrd','project');
  findButton(tree,'Match')(); tree=render('xrd','project');
  findComponentProps(tree,XrdReferenceSelector).onChange('cufe2o4'); tree=render('xrd','project');
  const observed=findDataProps(tree).externalData; expect(findDataProps(tree).peakMarkers.filter((m:any)=>m.referenceId)).toHaveLength(13);
  findButton(tree,'Match')(); tree=render('xrd','project');
  expect(findDataProps(tree).externalData).toBe(observed); expect(findDataProps(tree).selectedPeakPosition).toBe(35.56);
  const inspector=findComponentProps(tree,XrdMatchInspection); expect(inspector.referenceId).toBe('cufe2o4'); inspector.onSelectReference(2);
  tree=render('xrd','project'); expect(findDataProps(tree).peakMarkers.find((m:any)=>m.referenceId==='cufe2o4:2').role).toBe('linked');
  expect(findDataProps(tree).selectedPeakPosition).toBe(35.56);
  findButton(tree,'Pattern')(); tree=render('xrd','project'); expect(findComponentProps(tree,XrdReferenceSelector).value).toBe('cufe2o4');
  findComponentProps(tree,XrdReferenceSelector).onChange('missing-reference'); tree=render('xrd','project');
  expect(findDataProps(tree).peakMarkers.some((m:any)=>m.referenceId)).toBe(false);
  hooks.query.set('project','cofe2o4'); hooks.query.delete('dataset'); hooks.query.delete('run'); tree=render('xrd','project'); tree=render('xrd','project');
  expect(findDataProps(tree).selectedPeakPosition).toBeNull();
  findButton(tree,'Match')(); tree=render('xrd','project');
  expect(findComponentProps(tree,XrdReferenceSelector).value).toBe('');
  expect(JSON.stringify({source,saved})).toBe(before); expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled(); expect(writer).not.toHaveBeenCalled();
});

it('W2-B graph and table inspection share a run-scoped XRD feature without any scientific write', async () => {
  const {source,tree:selected}=w2XrdSelection();
  await findButton(selected,'Reprocess Peaks')(); // Isolated in-memory execution, never browser processing.
  let tree=render('xrd','project'); tree=render('xrd','project');
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  const before=[...records.entries()]; const graph=structuredClone(findDataProps(tree).externalData);
  const markers=findDataProps(tree).peakMarkers;
  expect(markers).toHaveLength(5); expect(markers[2].id).toBeTruthy();
  findDataProps(tree).onPeakSelect(markers[2].position); tree=render('xrd','project');
  expect(findDataProps(tree).selectedPeakPosition).toBe(markers[2].position);
  expect(JSON.stringify(findRole(tree,'status'))).toContain('broad feature 3');
  findButton(tree,'Peaks')(); tree=render('xrd','project');
  const table=findFeatureProps(tree);
  expect(table.selectedFeatureId).toBe(markers[2].id);
  table.onSelectFeature(table.features[1]); tree=render('xrd','project');
  expect(findFeatureProps(tree).selectedFeatureId).toBe(table.features[1].id);
  findButton(tree,'Pattern')(); tree=render('xrd','project');
  expect(findDataProps(tree).selectedPeakPosition).toBe(table.features[1].position);
  // A stale/unknown table callback cannot select an unrelated feature by coordinate.
  findButton(tree,'Peaks')(); tree=render('xrd','project');
  findFeatureProps(tree).onSelectFeature({...table.features[1],id:'stale'}); tree=render('xrd','project');
  expect(findFeatureProps(tree).selectedFeatureId).toBeNull();
  findFeatureProps(tree).onSelectFeature(table.features[0]); tree=render('xrd','project');
  hooks.query.set('dataset','unavailable-w2b-source'); tree=render('xrd','project'); tree=render('xrd','project');
  expect(findDataProps(tree)).toBeUndefined(); expect(JSON.stringify(tree)).not.toContain('Selected XRD feature');
  expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  for (const [key,value] of before) expect(records.get(key)).toBe(value);
  const addedKeys=[...records.keys()].filter(key=>!before.some(([previous])=>previous===key));
  expect(addedKeys.every(key=>key.startsWith('difaryx-technique-session:') || key.startsWith('difaryx-technique-pane-layout:'))).toBe(true);
  expect(source.dataPoints).not.toEqual(graph); // Processed trace is a separate projection.
});

it('W2-B preloaded XRD annotations cannot participate in computed-feature selection', () => {
  const source=getDatasetsByTechnique('cufe2o4-sba15','XRD')[0];
  const before=structuredClone(source); const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent');
  const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  hooks.query=new URLSearchParams({project:source.projectId,dataset:source.id,mode:'demo'});
  let tree=render('xrd','project'); tree=render('xrd','project');
  expect(findDataProps(tree).onPeakSelect).toBeUndefined();
  expect(findDataProps(tree).peakMarkers).toEqual([]); expect(findDataProps(tree).externalData).toEqual(source.dataPoints);
  findButton(tree,'Peaks')(); tree=render('xrd','project');
  expect(findFeatureProps(tree)).toBeUndefined(); expect(JSON.stringify(tree)).toContain('No processing result selected.');
  expect(source).toEqual(before); expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
});

it('W2-B an unavailable reference search is not acknowledged as an executed match', async () => {
  const {tree:selected}=w2XrdSelection();
  findPropsWith(selected,'onIndustryFilterChange').onXrdParametersChange((previous:any)=>({...previous,radiation:{...previous.radiation,wavelengthAngstrom:1.6}}));
  let tree=render('xrd','project'); tree=render('xrd','project');
  await findButton(tree,'Reprocess Peaks')(); tree=render('xrd','project');
  const state=hooks.states.find(v=>v?.parameters && 'pipelineStates' in v);
  expect(state.pipelineStates.match).not.toBe('done');
  findButton(tree,'Match')(); tree=render('xrd','project');
  expect(JSON.stringify(tree)).toContain('Candidate matching is unavailable for this wavelength');
});

it('W2-B unavailable half-height crossings suppress FWHM without overwriting a recorded breadth', () => {
  const source=getDatasetsByTechnique('cufe2o4-sba15','XRD')[0];
  const saved:any={id:'isolated-width-review',projectId:source.projectId,datasetId:source.id,technique:'XRD',timestamp:'2026-10-16T13:00:00Z',
    parameters:{wavelength:1.5406},outputData:[{x:29.8,y:60},{x:29.9,y:80},{x:30,y:100},{x:30.1,y:80},{x:30.2,y:60}],
    detectedFeatures:[{position:30,intensity:100,fwhm:0.4,label:'Recorded boundary-limited feature'}],evidence:[],log:[]};
  const before=structuredClone(saved);
  vi.spyOn(demoDatasets,'getProcessingRuns').mockReturnValue([saved]);
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent'); const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  hooks.query=new URLSearchParams({project:source.projectId,dataset:source.id,mode:'demo',run:saved.id});
  let tree=render('xrd','project'); tree=render('xrd','project');
  expect(findDataProps(tree).peakMarkers[0].fwhm).toBeUndefined();
  findButton(tree,'Peaks')(); tree=render('xrd','project');
  const table=findFeatureProps(tree); expect(table.features[0].fwhm).toBeUndefined();
  table.onSelectFeature(table.features[0]); tree=render('xrd','project');
  expect(JSON.stringify(findRole(tree,'status','Selected XRD feature'))).toContain('0.400');
  expect(JSON.stringify(findRole(tree,'status','Selected XRD feature'))).toContain('FWHM unavailable');
  expect(saved).toEqual(before); expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
});

it('W2-B Auto and parameter Reset change pending settings without running or saving science', () => {
  const {tree:selected}=w2XrdSelection();
  const runner=vi.spyOn(xrdRunner,'runXrdPhaseIdentificationAgent'); const commit=vi.spyOn(commits,'commitTechniqueResultDurably');
  const originalGraph=structuredClone(findDataProps(selected).externalData);
  const state=hooks.states.find(v=>v?.parameters && 'pipelineStates' in v);
  const selectedParameters=structuredClone(state.parameters);
  findPropsWith(selected,'onToggleAutoMode').onToggleAutoMode();
  let tree=render('xrd','project');
  const toggled=hooks.states.find(v=>v?.parameters && 'pipelineStates' in v);
  expect(toggled.parameters).toEqual(selectedParameters); expect(toggled.pendingRecalculation).toBe(true);
  findPropsWith(tree,'onIndustryFilterChange').onReset();
  tree=render('xrd','project'); tree=render('xrd','project');
  const reset=hooks.states.find(v=>v?.parameters && 'pipelineStates' in v);
  expect(reset.parameters.baselineMethod).toBe('Asymmetric LS'); expect(reset.parameters.smoothingMethod).toBe('Savitzky-Golay');
  expect(reset.pendingRecalculation).toBe(true); expect(findDataProps(tree).externalData).toEqual(originalGraph);
  expect(runner).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
});
