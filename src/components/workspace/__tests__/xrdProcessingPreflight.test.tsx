import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { XRDParameters } from '../../../types/xrdParameters';

const harness = vi.hoisted(() => ({
  query: 'project=cufe2o4-sba15&mode=demo', slots: [] as any[], index: 0,
  parameters: null as XRDParameters | null, setters: 0,
}));
vi.mock('react', async original => {
  const actual: any = await original();
  return { ...actual,
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (callback: unknown) => callback,
    useEffect: () => {},
    useRef: (initial: unknown) => {
      const index = harness.index++;
      if (!(index in harness.slots)) harness.slots[index] = { current: initial };
      return harness.slots[index];
    },
    useState: (initial: any) => {
      const index = harness.index++;
      if (!(index in harness.slots)) {
        let value = typeof initial === 'function' ? initial() : initial;
        if (value?.range && value?.baseline && value?.smoothing && value?.peakDetection) value = structuredClone(harness.parameters);
        if (value?.storageKey && value?.parameters && value?.pipelineStates) {
          value = { ...value, parameters: { ...value.parameters, ...xrdToFlatParameters(harness.parameters!) } };
        }
        harness.slots[index] = value;
      }
      return [harness.slots[index], (next: any) => {
        harness.setters++;
        harness.slots[index] = typeof next === 'function' ? next(harness.slots[index]) : next;
      }];
    },
  };
});
vi.mock('react-router-dom', async original => ({
  ...await original<any>(), useSearchParams: () => [new URLSearchParams(harness.query), vi.fn()], useNavigate: () => vi.fn(),
}));
vi.mock('../../../contexts/ProjectContext', () => ({ useProjectContext: () => null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../../context/XrdWorkflowRuntimeContext', () => ({ useXrdWorkflowRuntime: () => ({
  updateRuntimeEvidence: vi.fn(), setActiveStage: vi.fn(), setProcessingStatus: vi.fn(), set7E4ValidationStatus: vi.fn(),
}) }));
import { TechniqueWorkspaceShell } from '../TechniqueWorkspaceShell';
import { DEFAULT_XRD_PARAMETERS } from '../../../config/xrdDefaults';
import { xrdToFlatParameters, buildWorkspaceXrdProcessingParams } from '../../../utils/xrdParameterAdapter';
import * as runner from '../../../agents/xrdAgent/runner';
import * as records from '../../../services/api/scientificRecords';
import { getProcessingRuns } from '../../../data/demoProjects';

function find(node: any, predicate: (node: any) => boolean): any {
  if (!node || typeof node !== 'object') return undefined;
  if (predicate(node)) return node;
  for (const child of [node.props?.children].flat(Infinity)) {
    const found = find(child, predicate); if (found) return found;
  }
}
function render() {
  harness.index = 0;
  let tree = TechniqueWorkspaceShell({ technique: 'xrd' });
  if (!panel(tree)) {
    find(tree, node => node.type === 'button' && node.props.children === 'Parameters').props.onClick();
    harness.index = 0;
    tree = TechniqueWorkspaceShell({ technique: 'xrd' });
  }
  return tree;
}
const runButton = (tree: any) => find(tree, node => node.type === 'button' && node.props['aria-label'] === 'Reprocess Peaks');
const panel = (tree: any) => find(tree, node => node.type?.name === 'ParametersPanel');
const reason = (tree: any) => find(tree, node => node.props?.id === 'xrd-processing-preflight')?.props.children;
beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
  localStorage.clear(); sessionStorage.clear();
  harness.query = 'project=cufe2o4-sba15&mode=demo'; harness.slots = []; harness.index = 0; harness.setters = 0;
  harness.parameters = structuredClone(DEFAULT_XRD_PARAMETERS);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
function eligible() { harness.parameters!.baseline.method = 'none'; harness.parameters!.smoothing.method = 'none'; }

describe('V01 actual XRD workspace processing entry points', () => {
  it.each([
    ['ALS', () => {}, 'Asymmetric LS'],
    ['uneven SG', () => { harness.parameters!.baseline.method = 'none'; }, 'evenly spaced'],
    ['SG order', () => { harness.parameters!.baseline.method = 'none'; harness.parameters!.smoothing.windowSize = 3; harness.parameters!.smoothing.polynomialOrder = 3; }, 'order'],
    ['SG window', () => { harness.parameters!.baseline.method = 'none'; harness.parameters!.smoothing.windowSize = 52; }, '1 to 51'],
    ['short range', () => { eligible(); harness.parameters!.range.twoThetaMax = 11; }, 'At least 80'],
    ['missing source', () => { eligible(); harness.query += '&dataset=missing'; }, 'available XRD dataset'],
    ['foreign source', () => { eligible(); harness.query = 'project=cofe2o4&dataset=cufe2o4-sba15-xrd-demo&mode=demo'; }, 'available XRD dataset'],
  ])('blocks %s before processing, writes or acknowledgements', async (_label, arrange, message) => {
    (arrange as () => void)();
    const tree = render();
    expect(reason(tree)).toContain(message);
    expect(runButton(tree).props.disabled).toBe(true);
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
    const commit = vi.spyOn(records, 'commitTechniqueResultDurably');
    const write = vi.spyOn(localStorage, 'setItem');
    const statesBefore = harness.setters;
    await runButton(tree).props.onClick(); // Exercise handler even if invoked past disabled DOM.
    panel(tree).props.onApply(['baseline']);
    expect(execute).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    expect(harness.setters).toBe(statesBefore);
  });
  it('executes explicit None/None once and records the exact effective parameter identity', async () => {
    eligible();
    const tree = render();
    expect(reason(tree)).toBeUndefined(); expect(runButton(tree).props.disabled).toBe(false);
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
    const commit = vi.spyOn(records, 'commitTechniqueResultDurably');
    await runButton(tree).props.onClick();
    expect(execute).toHaveBeenCalledTimes(1); expect(commit).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0].datasetId).toBe('cufe2o4-sba15-xrd-demo');
    expect(execute.mock.calls[0][1]).toEqual(buildWorkspaceXrdProcessingParams(harness.parameters!));
    expect(commit.mock.calls[0][0].parameters.runnerParameters).toEqual(execute.mock.calls[0][1]);
    expect(getProcessingRuns('cufe2o4-sba15-xrd-demo')).toHaveLength(1);
  });
  it('revalidates an in-place source change when an old enabled callback is invoked', async () => {
    eligible();
    const request = vi.spyOn(runner, 'getXrdProcessingEligibilityError');
    const tree = render();
    // Change the selected processing copy, not the catalog or a mocked validator.
    request.mock.calls.at(-1)![0].dataPoints.splice(0);
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
    const write = vi.spyOn(localStorage, 'setItem'); const statesBefore = harness.setters;
    await runButton(tree).props.onClick();
    panel(tree).props.onApply(['baseline']);
    expect(request).toHaveBeenCalled(); expect(execute).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    expect(harness.setters).toBe(statesBefore);
  });
  it('rejects callbacks retained across a Project/source switch', async () => {
    eligible();
    const oldTree = render();
    harness.query = 'project=cofe2o4&mode=demo'; render();
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
    const write = vi.spyOn(localStorage, 'setItem'); const statesBefore = harness.setters;
    await runButton(oldTree).props.onClick(); panel(oldTree).props.onApply(['baseline']);
    expect(execute).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled(); expect(harness.setters).toBe(statesBefore);
  });
  it('rejects an old callback after an edit even when both configurations are eligible', async () => {
    eligible();
    const oldTree = render();
    panel(oldTree).props.onXrdParametersChange((current: XRDParameters) => ({ ...current, baseline: { ...current.baseline, method: 'polynomial' } }));
    const currentTree = render();
    expect(runButton(currentTree).props.disabled).toBe(false);
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
    const commit = vi.spyOn(records, 'commitTechniqueResultDurably');
    const write = vi.spyOn(localStorage, 'setItem'); const statesBefore = harness.setters;
    await runButton(oldTree).props.onClick(); panel(oldTree).props.onApply(['baseline']);
    expect(execute).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    expect(harness.setters).toBe(statesBefore);
  });
  it('retains the prior successful record and effective parameters when the selected method becomes blocked', async () => {
    eligible();
    let tree = render(); await runButton(tree).props.onClick();
    const before = JSON.stringify(getProcessingRuns('cufe2o4-sba15-xrd-demo'));
    // Update through the actual parameter-edit callback; editing stays available.
    tree = render();
    panel(tree).props.onXrdParametersChange((current: XRDParameters) => ({ ...current, baseline: { ...current.baseline, method: 'asymmetric_ls' } }));
    tree = render();
    expect(reason(tree)).toContain('Asymmetric LS');
    const execute = vi.spyOn(runner, 'runXrdPhaseIdentificationAgent');
    const commit = vi.spyOn(records, 'commitTechniqueResultDurably');
    const write = vi.spyOn(localStorage, 'setItem');
    await runButton(tree).props.onClick(); panel(tree).props.onApply(['baseline']);
    expect(execute).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    expect(JSON.stringify(getProcessingRuns('cufe2o4-sba15-xrd-demo'))).toBe(before);
  });
});
