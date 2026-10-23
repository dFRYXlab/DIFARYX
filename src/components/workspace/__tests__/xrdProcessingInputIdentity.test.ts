import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// Controlled useMemo lifecycle for the actual hook, without a browser renderer.
// Graph rereads are renders; only canonical dependencies may replace its output.
const memo = vi.hoisted(() => ({ deps: null as unknown[] | null, value: undefined as unknown }));
vi.mock('react', () => ({
  useMemo: (factory: () => unknown, deps: unknown[]) => {
    if (!memo.deps || deps.some((dep, i) => !Object.is(dep, memo.deps![i]))) {
      memo.value = factory();
      memo.deps = deps;
    }
    return memo.value;
  },
}));
import { useCanonicalXrdInput } from '../useCanonicalXrdInput';
import { flatToXrdParameters } from '../../../utils/xrdParameterAdapter';
import { DEFAULT_XRD_PARAMETERS } from '../../../config/xrdDefaults';

describe('uploaded XRD processing input identity', () => {
  beforeEach(() => { memo.deps = null; memo.value = undefined; });
  const source = Object.freeze([Object.freeze({ x: 20, y: 10 }), Object.freeze({ x: 30, y: 100 })]);
  const render = (points = source, id = 'dataset-a', owner = id, available = true) =>
    useCanonicalXrdInput('xrd', id, available, owner, points, 'FULL_RESOLUTION');

  it('persisted graph/result rereads cannot retrigger processing', () => {
    const input = render();
    let lastInput = input;
    let executions = 1;
    for (let reread = 0; reread < 50; reread++) {
      // A new graph/result array is produced, but is not canonical input.
      const graph = source.map(p => ({ ...p, y: p.y + reread }));
      expect(graph).not.toBe(source);
      const next = render();
      if (next !== lastInput) executions++;
      lastInput = next;
      expect(next).toBe(input);
    }
    expect(executions).toBe(1);
    expect(input).toEqual(source);
    expect(input).not.toBe(source);
  });
  it('a changed canonical source replaces input once and then stabilizes', () => {
    const first = render();
    const changed = Object.freeze([...source, Object.freeze({ x: 40, y: 50 })]);
    const next = render(changed);
    expect(next).not.toBe(first);
    expect(next).toHaveLength(3);
    expect(render(changed)).toBe(next);
  });
  it('reload hydration produces one stable input and never substitutes display data', () => {
    expect(render(source, 'dataset-a', 'dataset-a', false)).toEqual([]);
    const loaded = render();
    expect(render()).toBe(loaded);
    expect(render(source, 'dataset-b', 'dataset-a')).toEqual([]);
    const switched = render(source, 'dataset-b');
    expect(switched).not.toBe(loaded);
    expect(render(source, 'dataset-b')).toBe(switched);
  });
  it('active shell uses the stable input while retaining parameter and explicit reprocessing paths', () => {
    const shell = readFileSync('src/components/workspace/TechniqueWorkspaceShell.tsx', 'utf8');
    expect(shell).toContain('const canonicalXrdPoints = useCanonicalXrdInput(');
    expect(shell).toContain('if (uploadedRunId) return canonicalXrdPoints;');
    expect(shell).not.toContain('// Auto-run peak detection');
    expect(shell).not.toContain('const xrdPreview');
    expect(shell).not.toContain('preprocess_xrd(');
    expect(shell).toContain('onClick={reprocess}');
    expect(shell).toContain("technique === 'xrd' && !xrdParametersSynchronized");
    expect(shell).toContain('sessionState.storageKey !== sessionStorageKey');
    expect(shell).toContain('onXrdParametersChange={handleXrdParametersChange}');
    expect(shell).not.toContain('}, [xrdParameters, technique, projectId]);');
    expect(shell).toContain('if (xrdPipelineDetectedPeaks !== null)');
  });
  it('parameter restoration is observable and cannot mutate the preceding React state', () => {
    const current = structuredClone(DEFAULT_XRD_PARAMETERS);
    const before = structuredClone(current);
    const restored = flatToXrdParameters({ minimumProminence: 0.21 }, structuredClone(current));
    expect(current).toEqual(before);
    expect(restored.peakDetection.minProminence).toBe(0.21);
    expect(restored).not.toEqual(current);
    const shell = readFileSync('src/components/workspace/TechniqueWorkspaceShell.tsx', 'utf8');
    expect(shell).toContain('flatToXrdParameters(sessionState.parameters, structuredClone(xrdParameters))');
  });
});
