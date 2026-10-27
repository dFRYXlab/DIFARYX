import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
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
function xrdControls(tree: any) {
  const parameters = find(tree, node => node.type?.name === 'ParametersPanel');
  const xrd = parameters.type(parameters.props);
  return xrd.type(xrd.props);
}
const controlIds = (node: any): string[] => {
  if (!node || typeof node !== 'object') return [];
  return [...(node.props?.id?.startsWith('param-panel-') ? [node.props.id] : []), ...[node.props?.children].flat(Infinity).flatMap(controlIds)];
};
describe('U1/U2 existing Workspace contextual controls', () => {
  it('preserves directly visible non-XRD Evidence without adding a disclosure control', () => {
    let tree = render('xps'); tree = render('xps');
    const evidence = find(tree, node => node.type?.name === 'EvidencePanel');
    expect(evidence).toBeDefined();
    expect(find(tree, node => node.type === 'div' && [node.props?.children].flat().includes(evidence))).toBeDefined();
    expect(find(tree, node => node.type === 'details' && [node.props?.children].flat().includes(evidence))).toBeUndefined();
  });
  it('opens raw with source editing in the inspector, not in the Dataset rail or graph', () => {
    const unchanged = digest(source()); const noWrites = noScience();
    let tree = render(); tree = render();
    const inspector = find(tree, node => node.props?.['aria-label'] === 'Workspace inspector');
    const center = find(tree, node => node.type === 'main');
    expect(rail(tree).datasetEditor).toBeUndefined();
    expect(find(inspector, node => node.props?.label === 'Sample name')).toBeDefined();
    expect(find(center, node => node.props?.label === 'Sample name')).toBeUndefined();
    expect(find(center, node => node.type === XrdReferenceSelector)).toBeUndefined();
    expect(JSON.stringify(center)).not.toContain('Source identity and provenance');
    expect(controlIds(xrdControls(tree))).toEqual(['param-panel-range_radiation']);
    expect(graph(tree).externalData).toEqual(source().dataPoints);
    expect(graph(tree).peakMarkers).toEqual([]); expect(selector(tree).value).toBe('');
    expect(digest(source())).toBe(unchanged); noWrites();
  });
  it.each([['baseline',['baseline']],['smooth',['smooth']],['peaks',['peaks']],['match',['match_ref','local_ref']],['fit',['fit']],['refinement',[]]])(
    'selects %s without mounting unrelated parameters or changing the raw source', (stage, expected) => {
      const noWrites = noScience(); let tree = render(); tree = render();
      const initial = graph(tree); const auto = rail(tree).autoMode;
      rail(tree).onStepClick(stage); tree = render();
      expect(controlIds(xrdControls(tree))).toEqual(expected.map(id => 'param-panel-' + id));
      expect(graph(tree).externalData).toEqual(initial.externalData);
      expect(graph(tree).peakMarkers).toEqual([]); expect(rail(tree).autoMode).toBe(auto);
      expect(find(tree, node => node.props?.['aria-label'] === 'XRD scientific validation').props.children).toContain('Not run');
      expect(find(tree, node => node.type === XrdReferenceSelector) !== undefined).toBe(stage === 'match');
      expect(find(tree, node => node.type === 'button' && node.props.children === 'Run Step')).toBeUndefined();
      noWrites();
    });
  it('retains edited literal context across stage navigation and keeps supplied annotations in matching', () => {
    const noWrites = noScience(); let tree = render(); tree = render();
    find(tree, node => node.props?.label === 'Sample name').props.onChange('CuFe₂O₄/SBA-15');
    tree = render(); rail(tree).onStepClick('baseline'); tree = render();
    expect(find(tree, node => node.props?.label === 'Sample name')).toBeUndefined();
    rail(tree).onStepClick('calibration'); tree = render();
    expect(find(tree, node => node.props?.label === 'Sample name').props.value).toBe('CuFe₂O₄/SBA-15');
    rail(tree).onStepClick('match'); tree = render();
    expect(JSON.stringify(find(tree, node => node.props?.['aria-label'] === 'Reference inspection'))).toContain('Supplied annotations');
    expect(graph(tree).peakMarkers).toEqual([]); noWrites();
  });
  it('keeps matching overlay selection inspect-only and preserves exact raw arrays', () => {
    const noWrites = noScience(); let tree = render(); tree = render();
    rail(tree).onStepClick('match'); tree = render();
    find(tree, node => node.type === XrdReferenceSelector).props.onChange('cufe2o4'); tree = render();
    expect(graph(tree).externalData).toEqual(source().dataPoints);
    expect(graph(tree).peakMarkers.filter((marker: any) => marker.referenceId)).toHaveLength(13);
    expect(graph(tree).peakMarkers.every((marker: any) => marker.referenceId)).toBe(true);
    noWrites();
  });
});
