import { describe, expect, it } from 'vitest';
import { DEFAULT_XRD_PARAMETERS } from '../../../config/xrdDefaults';
import { buildWorkspaceXrdProcessingParams, flatToXrdParameters } from '../../../utils/xrdParameterAdapter';
import { detect_xrd_peaks, preprocess_xrd, runXrdPhaseIdentificationAgent } from '../runner';
import { XRD_PHASE_DATABASE } from '../../../data/xrdPhaseDatabase';

const signal = (centers: number[], sigma = 0.2) => Array.from({ length: 1401 }, (_, i) => {
  const x = 10 + i * 0.05;
  return { x, y: centers.reduce((sum, center) => sum + 100 * Math.exp(-0.5 * ((x - center) / sigma) ** 2), 0) };
});
const workspace = () => {
  const parameters = structuredClone(DEFAULT_XRD_PARAMETERS);
  parameters.baseline.method = 'none';
  parameters.smoothing.method = 'none';
  return parameters;
};

describe('XRD workspace execution and scientific limits', () => {
  it('restoring a parameter draft does not mutate the current scientific state', () => {
    const current = workspace();
    const before = structuredClone(current);
    const restored = flatToXrdParameters({ twoThetaMin: 25, smoothingWindow: 11 }, current);
    expect(current).toEqual(before);
    expect(restored.range.twoThetaMin).toBe(25);
  });
  it('None preserves original intensities and source bytes remain unchanged', () => {
    const raw = signal([25, 50]);
    const before = structuredClone(raw);
    const processed = preprocess_xrd(raw, buildWorkspaceXrdProcessingParams(workspace()));
    expect(processed[300].smoothedIntensity).toBe(100);
    expect(processed.every(point => point.baselineIntensity === 0)).toBe(true);
    expect(raw).toEqual(before);
  });
  it('range controls crop execution and exclude out-of-range features', () => {
    const parameters = workspace();
    parameters.range = { twoThetaMin: 40, twoThetaMax: 60 };
    const params = buildWorkspaceXrdProcessingParams(parameters);
    const processed = preprocess_xrd(signal([25, 50]), params);
    expect(processed[0].x).toBe(40);
    expect(processed.at(-1)?.x).toBe(60);
    expect(detect_xrd_peaks(processed, params).map(peak => peak.position)).toEqual([50]);
  });
  it('an empty range fails without substituting the full pattern', () => {
    const parameters = workspace();
    parameters.range = { twoThetaMin: 90, twoThetaMax: 100 };
    expect(() => preprocess_xrd(signal([25]), buildWorkspaceXrdProcessingParams(parameters))).toThrow('contains no data');
  });
  it('ALS fails explicitly rather than silently applying another method', () => {
    const parameters = workspace();
    parameters.baseline.method = 'asymmetric_ls';
    expect(() => preprocess_xrd(signal([25]), buildWorkspaceXrdProcessingParams(parameters))).toThrow('Asymmetric LS is unavailable');
  });
  it('Savitzky-Golay preserves interior quadratic data while moving average changes it', () => {
    const raw = Array.from({ length: 101 }, (_, i) => ({ x: i, y: i * i }));
    const parameters = workspace();
    parameters.range = { twoThetaMin: 0, twoThetaMax: 100 };
    parameters.smoothing = { method: 'savitzky_golay', windowSize: 7, polynomialOrder: 2 };
    expect(preprocess_xrd(raw, buildWorkspaceXrdProcessingParams(parameters))[50].smoothedIntensity).toBe(2500);
    parameters.smoothing.method = 'moving_average';
    expect(preprocess_xrd(raw, buildWorkspaceXrdProcessingParams(parameters))[50].smoothedIntensity).toBe(2504);
  });
  it.each(['polynomial', 'rolling_ball'] as const)('supported %s baseline recovers a narrow Gaussian over a constant background', method => {
    const parameters = workspace();
    parameters.baseline.method = method;
    const raw = signal([30, 50]).map(point => ({ x: point.x, y: point.y + 20 }));
    const processed = preprocess_xrd(raw, buildWorkspaceXrdProcessingParams(parameters));
    const apex = processed.find(point => point.x === 30)!;
    expect(apex.baselineIntensity).toBeCloseTo(20, 0);
    expect(apex.correctedIntensity).toBeCloseTo(100, 0);
    expect(processed.every(point => Number.isFinite(point.normalizedIntensity))).toBe(true);
  });
  it('peak height and prominence ratios use normalized intensity consistently', () => {
    const parameters = workspace();
    parameters.peakDetection.minHeightRatio = 0.25;
    parameters.peakDetection.minProminence = 0.15;
    const params = buildWorkspaceXrdProcessingParams(parameters);
    expect(params.minHeight).toBe(25);
    expect(params.minProminence).toBe(15);
  });
  it('Gaussian position, FWHM and Bragg d-spacing recover known numerical values', () => {
    const params = buildWorkspaceXrdProcessingParams(workspace());
    const [peak] = detect_xrd_peaks(preprocess_xrd(signal([30]), params), params);
    expect(peak.position).toBe(30);
    expect(peak.fwhm).toBeCloseTo(2.35482 * 0.2, 2);
    expect(peak.dSpacing).toBeCloseTo(1.5406 / (2 * Math.sin(Math.PI / 12)), 4);
  });
  it('polynomial correction recovers an isolated Gaussian over a curved analytical background', () => {
    const raw = signal([30]).map(point => ({ x: point.x, y: point.y + 20 + 0.05 * (point.x - 10) + 0.002 * (point.x - 40) ** 2 }));
    const params = { ...buildWorkspaceXrdProcessingParams(workspace()), baselineMethod: 'polynomial' as const };
    const processed = preprocess_xrd(raw, params);
    const apex = processed.find(point => point.x === 30)!;
    expect(Math.abs(apex.baselineIntensity - 21.2)).toBeLessThan(1);
    expect(Math.abs(apex.correctedIntensity - 100)).toBeLessThan(1);
    expect(detect_xrd_peaks(processed, params)[0].fwhm).toBeCloseTo(0.471, 2);
  });
  it('SG rejects irregular coordinates instead of applying uniform-grid coefficients to them', () => {
    const raw = signal([30]); raw[100] = { ...raw[100], x: raw[100].x + 0.01 };
    const before = structuredClone(raw);
    const params = { ...buildWorkspaceXrdProcessingParams(workspace()), smoothingMethod: 'savitzky_golay' as const };
    expect(() => preprocess_xrd(raw, params)).toThrow('evenly spaced');
    preprocess_xrd(raw, { ...params, smoothingMethod: 'none' }).forEach((point, index) => expect(point.x).toBeCloseTo(raw[index].x, 5));
    expect(raw).toEqual(before);
  });
  it('the maximum peak count retains strongest peaks in coordinate order', () => {
    const parameters = workspace();
    parameters.peakDetection.maxPeakCount = 1;
    const params = buildWorkspaceXrdProcessingParams(parameters);
    expect(detect_xrd_peaks(preprocess_xrd(signal([25, 50]), params), params)).toHaveLength(1);
  });
  it.each(['anatase_tio2', 'zincite_zno', 'silver_ag'])('synthetic reference recovery remains chemistry-independent: %s', id => {
    const phase = XRD_PHASE_DATABASE.find(phase => phase.id === id)!;
    const centers = phase.peaks.filter(peak => peak.position >= 10 && peak.position <= 80).map(peak => peak.position);
    const result = runXrdPhaseIdentificationAgent({ datasetId: `synthetic-${id}`, sampleName: 'Synthetic recovery test', dataPoints: signal(centers, 0.12) }, buildWorkspaceXrdProcessingParams(workspace()));
    expect(result.candidates.some(candidate => candidate.phase.id === id)).toBe(true);
    expect(result.interpretation.caveats.length).toBeGreaterThan(0);
  });
  it('a broad halo and a flat signal do not produce crystalline assignments', () => {
    for (const raw of [signal([25], 5), signal([])]) {
      const result = runXrdPhaseIdentificationAgent({ datasetId: 'unassigned', sampleName: 'Unknown', dataPoints: raw }, buildWorkspaceXrdProcessingParams(workspace()));
      expect(result.candidates).toEqual([]);
      expect(result.interpretation.primaryPhase).toBe('No assignment');
    }
  });
  it('reference tolerance changes matching and is recorded in scientific limitations', () => {
    const phase = XRD_PHASE_DATABASE.find(phase => phase.id === 'silver_ag')!;
    const input = { datasetId: 'shifted-ag', sampleName: 'Synthetic silver', dataPoints: signal(phase.peaks.map(peak => peak.position + 0.15), 0.12) };
    const params = { ...buildWorkspaceXrdProcessingParams(workspace()), candidatePhaseIds: ['silver_ag'] };
    expect(runXrdPhaseIdentificationAgent(input, { ...params, matchTolerance: 0.05 }).candidates).toEqual([]);
    const wide = runXrdPhaseIdentificationAgent(input, { ...params, matchTolerance: 0.2 });
    expect(wide.candidates[0].phase.id).toBe('silver_ag');
    expect(wide.interpretation.caveats.join(' ')).toContain('±0.2°');
  });
  it('candidate IDs restrict the actual search rather than only the UI', () => {
    const phase = XRD_PHASE_DATABASE.find(phase => phase.id === 'silver_ag')!;
    const input = { datasetId: 'restricted-ag', sampleName: 'Synthetic silver', dataPoints: signal(phase.peaks.map(peak => peak.position), 0.12) };
    const params = buildWorkspaceXrdProcessingParams(workspace());
    expect(runXrdPhaseIdentificationAgent(input, { ...params, candidatePhaseIds: ['silver_ag'] }).candidates[0].phase.id).toBe('silver_ag');
    expect(runXrdPhaseIdentificationAgent(input, { ...params, candidatePhaseIds: ['nonexistent-phase'] }).candidates).toEqual([]);
  });
  it('minimum reflections, reference coverage and score thresholds constrain candidates without weakening the three-reflection guard', () => {
    const phase = XRD_PHASE_DATABASE.find(phase => phase.id === 'silver_ag')!;
    const input = { datasetId: 'partial-ag', sampleName: 'Synthetic partial silver', dataPoints: signal(phase.peaks.slice(0, 3).map(peak => peak.position), 0.12) };
    const params = { ...buildWorkspaceXrdProcessingParams(workspace()), candidatePhaseIds: ['silver_ag'], minCandidateScore: 0, minCoverageRatio: 0 };
    expect(runXrdPhaseIdentificationAgent(input, params).candidates.length).toBeGreaterThan(0);
    expect(runXrdPhaseIdentificationAgent(input, { ...params, minMatchedPeaks: 4 }).candidates).toEqual([]);
    expect(runXrdPhaseIdentificationAgent(input, { ...params, minCoverageRatio: 1 }).candidates).toEqual([]);
    expect(runXrdPhaseIdentificationAgent(input, { ...params, minCandidateScore: 1 }).candidates).toEqual([]);
    const two = { ...input, dataPoints: signal(phase.peaks.slice(0, 2).map(peak => peak.position), 0.12) };
    expect(runXrdPhaseIdentificationAgent(two, { ...params, minMatchedPeaks: 1 }).candidates).toEqual([]);
  });
  it.each([
    { referenceMatchEnabled: false },
    { referenceSource: 'project_local_reference' as const },
    { wavelengthAngstrom: 1.0 },
    { useRelativeIntensity: true },
  ])('does not substitute reference matching when disabled or incompatible: %j', override => {
    const phase = XRD_PHASE_DATABASE.find(phase => phase.id === 'anatase_tio2')!;
    const parameters = { ...buildWorkspaceXrdProcessingParams(workspace()), ...override };
    const result = runXrdPhaseIdentificationAgent({ datasetId: 'matching-boundary', sampleName: 'Synthetic boundary test', dataPoints: signal(phase.peaks.map(peak => peak.position), 0.12) }, parameters);
    expect(result.detectedPeaks.length).toBeGreaterThan(0);
    expect(result.candidates).toEqual([]);
    expect(result.executionLog.find(entry => entry.step === 'search_phase_database')?.status).toBe('warning');
    expect(result.interpretation.primaryPhase).toBe('No assignment');
  });
  it.each([
    { twoThetaMin: Number.NaN }, { twoThetaMin: 80, twoThetaMax: 10 },
    { wavelengthAngstrom: 0 }, { smoothingMethod: 'savitzky_golay' as const, smoothingRadius: 1, smoothingPolynomialOrder: 3 },
    { smoothingMethod: 'moving_average' as const, smoothingRadius: 2.5 },
    { matchTolerance: 0 }, { minMatchedPeaks: 2.5 }, { minCoverageRatio: 1.1 }, { minCandidateScore: Number.NaN },
  ])('rejects invalid execution parameters: %j', override => {
    expect(() => preprocess_xrd(signal([25]), { ...buildWorkspaceXrdProcessingParams(workspace()), ...override })).toThrow();
  });
});
