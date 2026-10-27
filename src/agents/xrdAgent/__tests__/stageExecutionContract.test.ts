import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import * as kernels from '../runner';
import type { XrdProcessingParams } from '../runner';
import { executeXrdStage, hashXrdStageValue, type XrdStageId, type XrdStageSource, type XrdStageSuccess } from '../stageExecution';
import * as datasets from '../../../data/demoProjects';
import * as records from '../../../services/api/scientificRecords';
import * as sessions from '../../../data/analysisSessions';
import { DEFAULT_XRD_PARAMETERS } from '../../../config/xrdDefaults';
import { buildWorkspaceXrdProcessingParams } from '../../../utils/xrdParameterAdapter';
import type { XrdPoint } from '../types';

// Declared caller provenance is a test input, not an attestation of the current installed software.
const softwareCommit = 'bfad48093dc85854a13f9535d698fcf4992693ee';
const dataset = () => datasets.getDataset('cufe2o4-sba15-xrd-demo')!;
const params = (): XrdProcessingParams => ({ ...buildWorkspaceXrdProcessingParams(structuredClone(DEFAULT_XRD_PARAMETERS)),
  baselineMethod: 'none' as const, smoothingMethod: 'none' as const });
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function source(points: XrdPoint[] = dataset().dataPoints): Promise<XrdStageSource> {
  return { technique: 'XRD', projectId: dataset().projectId, revision: 'source-v1', sourceHash: hash(points),
    units: { x: 'degree_2theta', y: dataset().yLabel }, input: { datasetId: dataset().id,
      sampleName: 'CuFe₂O₄/SBA-15', sourceLabel: 'NiFe2O4 SBA-15 original.xy', dataPoints: structuredClone(points) } };
}
async function step<S extends XrdStageId>(stageId: S, input: XrdStageSource, parameters = params(), upstream?: XrdStageSuccess) {
  const result = await executeXrdStage({ stageId, attemptId: `${stageId}-test-attempt`, source: input, parameters, softwareCommit, upstream });
  expect(result.ok, result.ok === false ? result.error : '').toBe(true);
  if (result.ok === false) throw new Error(result.error);
  return result;
}
async function chain(input: XrdStageSource, p = params()) {
  const range = await step('range', input, p);
  const smooth = await step('smooth', input, p, range);
  const baseline = await step('baseline', input, p, smooth);
  const normalization = await step('normalization', input, p, baseline);
  const peaks = await step('peaks', input, p, normalization);
  return { range, smooth, baseline, normalization, peaks };
}
afterEach(() => vi.restoreAllMocks());

describe('U3a transient XRD stage contract', () => {
  it.each([
    ['none', 'none'], ['none', 'moving_average'], ['polynomial', 'none'],
    ['polynomial', 'moving_average'], ['rolling_ball', 'none'], ['rolling_ball', 'moving_average'],
  ] as const)('composes exact full-run output for %s / %s without source or parameter mutation', async (baselineMethod, smoothingMethod) => {
    const input = await source(), p = { ...params(), baselineMethod, smoothingMethod }, before = structuredClone({ input, p });
    const stages = await chain(input, p);
    const full = kernels.runXrdPhaseIdentificationAgent(input.input, p);
    expect(stages.normalization.output.preprocessedData).toEqual(full.preprocessedData);
    expect(stages.peaks.output.detectedPeaks).toEqual(full.detectedPeaks);
    expect(stages.range.output.selectedPoints).toEqual(input.input.dataPoints);
    expect({ input, p }).toEqual(before);
    expect(Object.isFrozen(input.input.dataPoints)).toBe(false);
    expect(Object.isFrozen(p)).toBe(false);
  });

  it('admits the unchanged uniform SG positive control and preserves non-integer intermediate precision', async () => {
    const points = Array.from({ length: 1401 }, (_, i) => ({ x: 10 + i * 0.05, y: 100 * Math.exp(-0.5 * ((10 + i * 0.05 - 30) / 0.2) ** 2) }));
    const input = await source(points), p = { ...params(), smoothingMethod: 'savitzky_golay' as const, smoothingRadius: 3, smoothingPolynomialOrder: 2 };
    const stages = await chain(input, p);
    expect(stages.normalization.output.preprocessedData).toEqual(kernels.preprocess_xrd(points, p));
    expect(stages.peaks.output.detectedPeaks).toHaveLength(1);
    expect(stages.smooth.output.smoothedPoints.some(point => point.y !== Math.round(point.y * 1000) / 1000)).toBe(true);
    expect(stages.smooth.effectiveParameters).toEqual({ method: 'savitzky_golay', radius: 3, polynomialOrder: 2 });
  });

  it.each(['none', 'polynomial', 'rolling_ball'] as const)('retains low-amplitude precision through %s correction and the original normalization floor', async baselineMethod => {
    const points = Array.from({ length: 181 }, (_, i) => ({ x: 10.123456789 + i * 0.37123456789,
      y: 0.000127891234 + Math.exp(-0.5 * ((i - 70.38761) / 3.77123) ** 2) * 0.683918273645 + Math.sin(i * 0.372817) * 0.00001234567 }));
    const input = await source(points), p = { ...params(), baselineMethod, smoothingMethod: 'moving_average' as const, smoothingRadius: 3 };
    const stages = await chain(input, p), full = kernels.runXrdPhaseIdentificationAgent(input.input, p);
    expect(stages.normalization.output.preprocessedData).toEqual(full.preprocessedData);
    expect(stages.peaks.output.detectedPeaks).toEqual(full.detectedPeaks);
    expect(stages.normalization.effectiveParameters).toMatchObject({ denominatorFloor: 1, scale: 100, outputDecimals: 3 });
    const roundedEarly = stages.smooth.output.smoothedPoints.map(point => ({ x: point.x, y: Math.round(point.y * 1000) / 1000 }));
    const wrong = kernels.correctXrdProcessingBaseline(roundedEarly, p);
    expect(kernels.normalizeXrdProcessingPoints(points, roundedEarly, wrong.baseline, wrong.corrected)).not.toEqual(full.preprocessedData);
  });

  it('records explicit None as not applied and zero detected features as a real empty output', async () => {
    const input = await source(dataset().dataPoints.map(point => ({ x: point.x, y: 0 })));
    const stages = await chain(input);
    expect(stages.smooth.disposition).toBe('not_applied');
    expect(stages.baseline.disposition).toBe('not_applied');
    expect(stages.smooth.output.smoothedPoints).toEqual(input.input.dataPoints);
    expect(stages.baseline.output.baseline.every(point => point.y === 0)).toBe(true);
    expect(stages.peaks.disposition).toBe('completed');
    expect(stages.peaks.output.detectedPeaks).toEqual([]);
    expect(stages.peaks.effectiveParameters.wavelengthAngstrom).toBe(1.5406);
  });

  it('keeps the existing nonnegative correction even with baseline None, without claiming identity for signed negatives', async () => {
    const points = dataset().dataPoints.map((point, i) => ({ x: point.x, y: i % 7 === 0 ? -0.123456789 : point.y }));
    const input = await source(points), stages = await chain(input);
    expect(stages.smooth.output.smoothedPoints[0].y).toBe(-0.123456789);
    expect(stages.baseline.disposition).toBe('not_applied');
    expect(stages.baseline.output.corrected[0]).toBe(0);
    expect(stages.baseline.limitations.join(' ')).toContain('not an identity transform');
    expect(stages.normalization.output.preprocessedData).toEqual(kernels.preprocess_xrd(points, params()));
    expect(input.input.dataPoints).toEqual(points);
  });

  it('provides exact immutable attempt, input/upstream/output and effective parameter provenance', async () => {
    const input = await source(), p = params(), { range, smooth, baseline, normalization, peaks } = await chain(input, p);
    expect(range.sourceHash).toBe('fe82b0ebbe8aa017a892b724404d668c3b3c79cf7249d42f2c162f5d2f53eab2');
    for (const item of [range, smooth, baseline, normalization, peaks]) {
      expect(item.attemptId).toBe(`${item.stageId}-test-attempt`);
      expect(item.executionId).toMatch(/^[a-f0-9-]{36}$/);
      expect(item.outputHash).toBe(await hashXrdStageValue(item.output));
      expect(item.provenance).toEqual({ algorithmVersion: 'xrd-browser-workspace-3', softwareCommit, protocol: 'xrd-transient-stage-v1' });
      expect(item.requestedParameters).toEqual(p);
      expect(item.source).toMatchObject({ datasetId: input.input.datasetId, projectId: input.projectId,
        sourceLabel: 'NiFe2O4 SBA-15 original.xy', sampleName: 'CuFe₂O₄/SBA-15', units: input.units });
      expect(Object.isFrozen(item)).toBe(true); expect(Object.isFrozen(item.output)).toBe(true);
      expect(Object.isFrozen(item.requestedParameters)).toBe(true);
    }
    expect(smooth.upstream).toEqual({ stageId: 'range', attemptId: range.attemptId, executionId: range.executionId, outputHash: range.outputHash });
    expect(smooth.inputHash).toBe(await hashXrdStageValue(range.output));
    expect(() => (smooth.output.smoothedPoints as any).push({ x: 0, y: 0 })).toThrow();
    expect(() => { (smooth.requestedParameters as any).baselineMethod = 'asymmetric_ls'; }).toThrow();
    expect(new Set([range, smooth, baseline, normalization, peaks].map(value => value.executionId)).size).toBe(5);
  });

  it('does not invalidate an eligible upstream operation for unrelated downstream edits', async () => {
    const input = await source(), p = { ...params(), baselineMethod: 'asymmetric_ls' as const, minHeight: -1, matchTolerance: NaN };
    const range = await step('range', input, p);
    const smooth = await step('smooth', input, p, range);
    expect(smooth.output.smoothedPoints).toEqual(input.input.dataPoints);
    const blocked = await executeXrdStage({ stageId: 'baseline', attemptId: 'als', source: input, parameters: p, softwareCommit, upstream: smooth });
    expect(blocked).toMatchObject({ ok: false, disposition: 'rejected', executed: false, error: expect.stringContaining('Asymmetric LS') });
    expect(kernels.getXrdProcessingParameterError(p)).toContain('Asymmetric LS');
    const earlier = await chain(input), changed = { ...params(), matchTolerance: -1, minMatchedPeaks: 0 };
    const peaks = await step('peaks', input, changed, earlier.normalization);
    expect(peaks.output).toEqual(earlier.peaks.output);
    expect(kernels.getXrdProcessingParameterError(changed)).toContain('Reference-match tolerance');
  });

  it.each(['missing', 'wrong-operation', 'cloned', 'foreign-project', 'different-dataset', 'revision', 'software', 'parameters'] as const)(
    'rejects %s upstream identity without calling a predecessor or current numerical kernel', async kind => {
      const input = await source(), p = params(), original = await chain(input, p), next = structuredClone(input);
      let upstream: XrdStageSuccess | undefined = original.smooth, nextParams = p, commit = softwareCommit;
      if (kind === 'missing') upstream = undefined;
      if (kind === 'wrong-operation') upstream = original.range;
      if (kind === 'cloned') upstream = structuredClone(original.smooth);
      if (kind === 'foreign-project') next.projectId = 'foreign-project';
      if (kind === 'different-dataset') next.input.datasetId = 'another-dataset';
      if (kind === 'revision') next.revision = 'source-v2';
      if (kind === 'software') commit = 'a'.repeat(40);
      if (kind === 'parameters') nextParams = { ...p, smoothingMethod: 'moving_average' as any };
      const smooth = vi.spyOn(kernels, 'smoothXrdProcessingPoints'), correct = vi.spyOn(kernels, 'correctXrdProcessingBaseline');
      const result = await executeXrdStage({ stageId: 'baseline', attemptId: kind, source: next, parameters: nextParams, softwareCommit: commit, upstream });
      expect(result).toMatchObject({ ok: false, disposition: 'rejected', executed: false });
      expect('output' in result).toBe(false); expect(smooth).not.toHaveBeenCalled(); expect(correct).not.toHaveBeenCalled();
      expect(original.smooth.outputHash).toBe(await hashXrdStageValue(original.smooth.output));
    });

  it.each([
    { smoothingMethod: 'savitzky_golay' as const },
    { smoothingMethod: 'savitzky_golay' as const, smoothingRadius: 1, smoothingPolynomialOrder: 3 },
    { smoothingMethod: 'savitzky_golay' as const, smoothingRadius: 26 },
    { smoothingMethod: 'unsupported' as any },
    { smoothingMethod: undefined },
  ])('blocks unsupported/inapplicable smoothing %j before execution', async override => {
    const input = await source(), p = { ...params(), ...override }, range = await step('range', input, p);
    const spy = vi.spyOn(kernels, 'smoothXrdProcessingPoints');
    expect(await executeXrdStage({ stageId: 'smooth', attemptId: 'invalid', source: input, parameters: p, softwareCommit, upstream: range }))
      .toMatchObject({ ok: false, disposition: 'rejected', executed: false });
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects duplicate SG coordinates and ignores fields not consumed by an explicit None stage', async () => {
    const points = Array.from({ length: 101 }, (_, i) => ({ x: 10 + i * 0.5, y: i % 7 + 0.0123456 }));
    points[50].x = points[49].x;
    const input = await source(points), p = params(), range = await step('range', input, p);
    const smooth = await step('smooth', input, p, range);
    const spy = vi.spyOn(kernels, 'smoothXrdProcessingPoints');
    expect(await executeXrdStage({ stageId: 'smooth', attemptId: 'duplicate', source: input,
      parameters: { ...p, smoothingMethod: 'savitzky_golay' }, softwareCommit, upstream: range }))
      .toMatchObject({ ok: false, disposition: 'rejected', executed: false, error: expect.stringContaining('distinct') });
    expect(spy).not.toHaveBeenCalled();
    const inactive = { ...p, smoothingRadius: 99, smoothingPolynomialOrder: -1, baselineRadius: NaN };
    const baseline = await step('baseline', input, inactive, smooth);
    expect(baseline.effectiveParameters).toEqual({ method: 'none' });
    expect(baseline.output.corrected).toEqual(points.map(point => point.y));
    expect(baseline.requestedParameters.baselineRadius).toBeNaN();
  });

  it.each(['short', 'empty-range', 'nonfinite-range', 'source-changed', 'missing-project', 'wrong-technique', 'wrong-units', 'missing-version'] as const)(
    'fails closed for %s admission without a successful stage output', async kind => {
      const input = await source(kind === 'short' ? dataset().dataPoints.slice(0, 79) : undefined), p = params();
      if (kind === 'empty-range') { p.twoThetaMin = 90; p.twoThetaMax = 100; }
      if (kind === 'nonfinite-range') p.twoThetaMin = NaN;
      if (kind === 'source-changed') input.input.dataPoints[0].y += 0.01;
      if (kind === 'missing-project') input.projectId = '';
      if (kind === 'wrong-technique') input.technique = 'XPS' as any;
      if (kind === 'wrong-units') input.units.x = 'eV' as any;
      if (kind === 'missing-version') delete p.algorithmVersion;
      const result = await executeXrdStage({ stageId: 'range', attemptId: kind, source: input, parameters: p, softwareCommit });
      expect(result).toMatchObject({ ok: false, disposition: 'rejected', executed: false }); expect('output' in result).toBe(false);
    });

  it.each(['match', 'fit', 'refinement'])('does not enable %s via the internal stage adapter', async stage => {
    const full = vi.spyOn(kernels, 'runXrdPhaseIdentificationAgent'), preprocess = vi.spyOn(kernels, 'preprocess_xrd');
    expect(await executeXrdStage({ stageId: stage as any, attemptId: stage, source: await source(), parameters: params(), softwareCommit }))
      .toMatchObject({ ok: false, disposition: 'rejected', executed: false, error: expect.stringContaining('unavailable') });
    expect(full).not.toHaveBeenCalled(); expect(preprocess).not.toHaveBeenCalled();
  });

  it('keeps ALS and source-ineligible SG closed even at the extracted kernel seam', () => {
    expect(() => kernels.correctXrdProcessingBaseline(dataset().dataPoints, { ...params(), baselineMethod: 'asymmetric_ls' })).toThrow('Asymmetric LS');
    expect(() => kernels.smoothXrdProcessingPoints(dataset().dataPoints, { ...params(), smoothingMethod: 'savitzky_golay' })).toThrow('evenly spaced');
  });

  it('executes one requested kernel only, without upstream recomputation or a full pipeline', async () => {
    const input = await source(), p = params(), initial = await chain(input, p);
    const select = vi.spyOn(kernels, 'selectedXrdProcessingPoints'), smooth = vi.spyOn(kernels, 'smoothXrdProcessingPoints');
    const baseline = vi.spyOn(kernels, 'correctXrdProcessingBaseline'), normalize = vi.spyOn(kernels, 'normalizeXrdProcessingPoints');
    const peaks = vi.spyOn(kernels, 'detectXrdProcessingPeaks'), full = vi.spyOn(kernels, 'runXrdPhaseIdentificationAgent'), preprocess = vi.spyOn(kernels, 'preprocess_xrd');
    await step('smooth', input, p, initial.range);
    expect(smooth).toHaveBeenCalledTimes(1); expect(select).not.toHaveBeenCalled(); expect(baseline).not.toHaveBeenCalled();
    await step('baseline', input, p, initial.smooth);
    expect(baseline).toHaveBeenCalledTimes(1); expect(smooth).toHaveBeenCalledTimes(1); expect(normalize).not.toHaveBeenCalled();
    await step('normalization', input, p, initial.baseline);
    expect(normalize).toHaveBeenCalledTimes(1); expect(baseline).toHaveBeenCalledTimes(1); expect(peaks).not.toHaveBeenCalled();
    await step('peaks', input, p, initial.normalization);
    expect(peaks).toHaveBeenCalledTimes(1); expect(normalize).toHaveBeenCalledTimes(1); expect(select).not.toHaveBeenCalled();
    expect(preprocess).not.toHaveBeenCalled(); expect(full).not.toHaveBeenCalled();
  });

  it('preserves source, previous successful output and saved records on rejection or actual kernel failure, with zero writes/acknowledgements', async () => {
    const input = await source(), p = params(), previous = await chain(input, p), before = structuredClone({ input, p, output: previous.peaks });
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([{ id: 'u3a-prior-saved-fixture', projectId: input.projectId,
      datasetId: input.input.datasetId, technique: 'XRD', parameters: p,
      outputData: previous.normalization.output.preprocessedData.map(point => ({ x: point.x, y: point.normalizedIntensity })), detectedFeatures: previous.peaks.output.detectedPeaks }]));
    const write = vi.spyOn(localStorage, 'setItem'), sessionWrite = vi.spyOn(sessionStorage, 'setItem');
    const save = vi.spyOn(datasets, 'saveProcessingRun'), evidence = vi.spyOn(datasets, 'saveEvidence');
    const acknowledge = vi.spyOn(sessions, 'saveAnalysisSession'), commit = vi.spyOn(records, 'commitTechniqueResultDurably');
    const storageBefore = Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i), localStorage.getItem(localStorage.key(i)!)]);
    const blocked = await executeXrdStage({ stageId: 'baseline', attemptId: 'blocked', source: input, parameters: { ...p, baselineMethod: 'asymmetric_ls' }, softwareCommit, upstream: previous.smooth });
    expect(blocked).toMatchObject({ ok: false, disposition: 'rejected', executed: false });
    vi.spyOn(kernels, 'smoothXrdProcessingPoints').mockImplementation(() => { throw new Error('U3a controlled kernel failure'); });
    const failed = await executeXrdStage({ stageId: 'smooth', attemptId: 'failed', source: input, parameters: p, softwareCommit, upstream: previous.range });
    expect(failed).toMatchObject({ ok: false, disposition: 'failed', executed: true, error: 'U3a controlled kernel failure' });
    expect(failed).toMatchObject({ requestedParameters: p, effectiveParameters: { method: 'none' }, inputHash: previous.range.outputHash,
      fixedSettings: { precision: 'unrounded' }, upstream: { executionId: previous.range.executionId, outputHash: previous.range.outputHash } });
    expect('output' in failed).toBe(false); expect({ input, p, output: previous.peaks }).toEqual(before);
    expect(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i), localStorage.getItem(localStorage.key(i)!)])).toEqual(storageBefore);
    for (const spy of [write, sessionWrite, save, evidence, acknowledge, commit]) expect(spy).not.toHaveBeenCalled();
  });
});
