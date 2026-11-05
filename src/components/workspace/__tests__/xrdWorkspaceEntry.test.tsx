import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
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
        if (value?.range && value?.baseline && value?.peakDetection) value = eligible;
        if (value?.parameters && value?.pipelineStates) value = { ...value, parameters: { ...value.parameters, ...xrdToFlatParameters(eligible) } };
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
function render() {
  hooks.index = 0; hooks.refIndex = 0; hooks.effectIndex = 0; hooks.effects = [];
  const tree = TechniqueWorkspaceShell({ technique: 'xrd' });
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

describe('WO-A raw source and explicit XRD Result selection', () => {
  it('opens the exact raw source without markers, scientific execution or records, even with saved runs', () => {
    const saved = run(); seed([saved]); const before = digest(source()); const beforeRuns = digest(datasets.getProcessingRuns());
    const verify = noScience();
    let tree = render(); tree = render();
    expect(graph(tree).externalData).toEqual(source().dataPoints);
    expect(digest(graph(tree).externalData)).toBe('fe82b0ebbe8aa017a892b724404d668c3b3c79cf7249d42f2c162f5d2f53eab2');
    expect(graph(tree).xAxisLabel).toBe('2theta (deg)'); expect(graph(tree).yAxisLabel).toBe('Intensity (a.u.)');
    expect(graph(tree).peakMarkers).toEqual([]); expect(graph(tree).primarySeriesLabel).toBe('Raw source data');
    expect(selector(tree).value).toBe(''); expect(JSON.stringify(tree)).not.toContain('recorded-version');
    expect(digest(source())).toBe(before); expect(digest(datasets.getProcessingRuns())).toBe(beforeRuns); verify();
  });
  it.each(['run', 'runId'])('restores only the explicit %s and its exact output/parameter history without writes', alias => {
    const old = run('old'), latest = { ...run('latest'), outputData: [{ x: 33, y: 17 }] }; seed([old, latest]);
    hooks.query.set(alias, old.id); const before = digest(datasets.getProcessingRuns()); const verify = noScience();
    let tree = render(); tree = render();
    expect(graph(tree).externalData).toEqual(old.outputData); expect(graph(tree).externalData).not.toEqual(latest.outputData);
    expect(selector(tree).value).toBe(old.id); expect(JSON.stringify(tree)).toContain('recorded-version');
    expect(digest(datasets.getProcessingRuns())).toBe(before); verify();
  });
  it.each(['missing', 'foreign-project', 'different-dataset', 'wrong-technique', 'duplicate-id'])('fails closed for %s rather than substituting the latest Result', kind => {
    const saved = run('requested');
    if (kind === 'foreign-project') saved.projectId = 'cofe2o4';
    if (kind === 'different-dataset') saved.datasetId = 'cofe2o4-xrd-demo';
    if (kind === 'wrong-technique') saved.technique = 'XPS';
    seed(kind === 'missing' ? [run('latest')] : kind === 'duplicate-id' ? [saved, saved] : [saved]);
    hooks.query.set('run', 'requested'); const verify = noScience(); const before = digest(datasets.getProcessingRuns());
    let tree = render(); tree = render();
    expect(graph(tree)).toBeUndefined(); expect(button(tree, 'Reprocess Peaks').disabled).toBe(true);
    expect(JSON.stringify(tree)).toContain('No replacement result is displayed');
    expect(digest(datasets.getProcessingRuns())).toBe(before); verify();
  });
  it('keeps an explicitly selected zero-feature Result at zero', () => {
    const zero = run('zero', []); seed([zero]); hooks.query.set('run', zero.id); const verify = noScience();
    let tree = render(); tree = render(); expect(graph(tree).externalData).toEqual(zero.outputData);
    expect(graph(tree).peakMarkers).toEqual([]); expect(graph(tree).onPeakSelect).toBeUndefined();
    button(tree, 'Peaks').onClick(); tree = render();
    expect(JSON.stringify(tree)).toContain('The saved result contains no features.'); verify();
  });
  it('selects saved/raw views explicitly and preserves Project/Dataset context across back/forward', () => {
    const saved = run(); seed([saved]); hooks.query.set('dataset', saved.datasetId); const verify = noScience();
    let tree = render(); tree = render();
    selector(tree).onChange({ target: { value: saved.id } }); tree = render(); tree = render();
    expect(hooks.query.get('project')).toBe(saved.projectId); expect(hooks.query.get('dataset')).toBe(saved.datasetId);
    expect(hooks.query.get('run')).toBe(saved.id); expect(graph(tree).externalData).toEqual(saved.outputData);
    const selected = hooks.query.toString(); selector(tree).onChange({ target: { value: '' } }); tree = render(); tree = render();
    expect(hooks.query.has('run')).toBe(false); expect(graph(tree).externalData).toEqual(source().dataPoints);
    hooks.query = new URLSearchParams(selected); tree = render(); tree = render(); expect(graph(tree).externalData).toEqual(saved.outputData);
    hooks.query.set('project', 'cofe2o4'); tree = render(); tree = render(); expect(graph(tree)).toBeUndefined(); verify();
  });
  it('preserves a selected successful Result and recorded parameters after Original runner rejection and failed attempts', async () => {
    const saved = run(); seed([saved]); hooks.query.set('run', saved.id); const before = digest(datasets.getProcessingRuns());
    let tree = render(); tree = render(); button(tree, 'Parameters').onClick(); tree = render();
    const controls = find(tree, node => node.type?.name === 'ParametersPanel').props;
    controls.onXrdParametersChange((p: any) => ({ ...p, baseline: { ...p.baseline, method: 'asymmetric_ls' } })); tree = render(); tree = render();
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent'); const commit = vi.spyOn(recordsApi, 'commitTechniqueResultDurably');
    // WO03 retains Original full-run admission; no U3a preflight is imported.
    await button(tree, 'Reprocess Peaks').onClick(); expect(execute).toHaveBeenCalledTimes(1); expect(commit).not.toHaveBeenCalled();
    execute.mockClear();
    expect(graph(tree).externalData).toEqual(saved.outputData);
    find(tree, node => node.type?.name === 'ParametersPanel').props.onXrdParametersChange((p: any) => ({ ...p, baseline: { ...p.baseline, method: 'none' }, smoothing: { ...p.smoothing, method: 'none' } }));
    tree = render(); tree = render(); execute.mockImplementation(() => { throw new Error('Isolated runtime failure'); });
    await button(tree, 'Reprocess Peaks').onClick(); tree = render(); tree = render();
    expect(execute).toHaveBeenCalledTimes(1); expect(commit).not.toHaveBeenCalled();
    expect(graph(tree).externalData).toEqual(saved.outputData);
    button(tree, 'Evidence').onClick(); tree = render();
    expect(JSON.stringify(tree)).toContain('recorded-version');
    expect(digest(datasets.getProcessingRuns())).toBe(before);
  });
  it('shows canonical uploaded raw points rather than stored features and preserves source bytes/names', async () => {
    const points = source().dataPoints, bytes = new TextEncoder().encode('original safe synthetic bytes');
    const uploaded = createUploadedSignalRun({ fileName: 'NiFe2O4 SBA-15 original.xy', technique: 'XRD', sampleIdentity: 'CuFe₂O₄/SBA-15', xAxisLabel: '2theta (deg)', yAxisLabel: 'Intensity (a.u.)', points });
    uploaded.extractedFeatures = [{ id: 'stored', technique: 'XRD', position: 35.5, intensity: 90, relativeIntensity: 100, prominence: 20, label: 'Stored feature', context: '' }];
    cacheCompleteUploadedRun(uploaded); localStorage.setItem(UPLOADED_SIGNAL_RUNS_KEY, JSON.stringify([uploaded]));
    const canonical: any = { availability: 'AVAILABLE', datasetInstanceId: uploaded.id, rawPoints: points, fidelity: 'FULL_RESOLUTION', originalSourceBlob: new Blob([bytes]) };
    vi.mocked(idb.getCanonicalDatasetRecord).mockResolvedValue(canonical);
    hooks.query = new URLSearchParams({ source: 'user_uploaded', upload: uploaded.id });
    const verify = noScience(); const before = digest(points); let tree = render(); await Promise.resolve(); await Promise.resolve(); tree = render(); tree = render();
    expect(graph(tree).externalData).toEqual(points); expect(graph(tree).peakMarkers).toEqual([]);
    expect(graph(tree).primarySeriesLabel).toBe('Raw source data'); expect(JSON.stringify(tree)).toContain(uploaded.fileName);
    expect(digest(canonical.rawPoints)).toBe(before); expect(new Uint8Array(await canonical.originalSourceBlob.arrayBuffer())).toEqual(bytes); verify();
  });
  it('a reproduce flag does not execute or acknowledge science on entry', async () => {
    hooks.query.set('reproduce', 'true'); const verify = noScience();
    let tree = render(); tree = render(); await new Promise(resolve => setTimeout(resolve, 550));
    expect(JSON.stringify(tree)).not.toContain('Reproduced Analysis Session'); expect(datasets.getProcessingRuns()).toHaveLength(0); verify();
  });
  it.each(['exact', 'missing', 'foreign-project', 'changed-source', 'wrong-technique'])(
    'uses the existing read-only server catalog and fails closed for %s selection', async kind => {
      const points = source().dataPoints;
      const uploaded = createUploadedSignalRun({ fileName: 'server original.xy', technique: 'XRD', sampleIdentity: 'NiFe2O4', xAxisLabel: '2theta (deg)', yAxisLabel: 'Intensity (a.u.)', points });
      vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); setRecordScope({ userId: 'user-a', organizationId: 'org-a' });
      uploaded.projectId = 'server-project'; uploaded.datasetSha256 = 'a'.repeat(64);
      cacheCompleteUploadedRun(uploaded);
      hooks.projectContext = { selectedProjectId: 'server-project', selectedProject: { title: 'User project' }, datasets: [] };
      hooks.user = { userId: 'user-a' };
      hooks.query = new URLSearchParams({ project: 'server-project', source: 'user_uploaded', upload: uploaded.id, canonicalRun: 'server-run' });
      vi.mocked(idb.getCanonicalDatasetRecord).mockResolvedValue({ availability: 'AVAILABLE', rawPoints: points, fidelity: 'FULL_RESOLUTION' } as any);
      const result: any = { organizationId: 'org-a', projectId: kind === 'foreign-project' ? 'foreign' : 'server-project',
        datasetId: uploaded.id, runId: 'server-run', resultId: 'server-result', sourceSha256: kind === 'changed-source' ? 'b'.repeat(64) : uploaded.datasetSha256,
        featureCount: 0, features: [], outputPoints: [{ x: 35.5, y: 100 }], parameters: { baselineMethod: 'none', algorithmVersion: 'exact-server-version' },
        createdAt: '2026-10-27T00:00:00Z', validationStatus: 'not_run', runnerVersion: 'recorded-server-runner' };
      const read = vi.spyOn(recordsApi, 'loadProjectScientificRecords').mockResolvedValue({ project: { id: 'server-project' },
        datasets: [{ dataset: { id: uploaded.id, projectId: 'server-project', technique: kind === 'wrong-technique' ? 'XPS' : 'XRD' }, results: kind === 'missing' ? [] : [result] }] } as any);
      const verify = noScience(); let tree = render();
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); tree = render(); tree = render();
      expect(read).toHaveBeenCalledWith('server-project', expect.any(AbortSignal));
      if (kind === 'exact') {
        expect(graph(tree).externalData).toEqual(result.outputPoints); expect(graph(tree).peakMarkers).toEqual([]);
        expect(JSON.stringify(tree)).toContain('exact-server-version');
        selector(tree).onChange({ target: { value: '' } }); tree = render(); tree = render();
        expect(graph(tree).externalData).toEqual(points); expect(graph(tree).peakMarkers).toEqual([]);
      } else {
        expect(graph(tree)).toBeUndefined(); expect(button(tree, 'Reprocess Peaks').disabled).toBe(true);
        expect(JSON.stringify(tree)).toContain('No replacement result is displayed');
      }
      verify();
    });
});
