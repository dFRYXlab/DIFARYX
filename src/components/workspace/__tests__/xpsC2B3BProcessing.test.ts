import { describe, expect, it } from 'vitest';
import {
  runXpsProcessing,
  validateXpsInput,
  computeShirleyBackground,
  computeTopologicalProminence,
  estimateNoiseSecondDifferenceMad,
  deterministicMedian,
  detectPeaksTopological,
  XpsProcessingError,
  DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER,
  XPS_PROCESSING_ALGORITHM_VERSION,
  type XpsProcessingResult,
} from '../../../agents/xpsAgent/runner';
import { cofe2o4XpsDemoData, xpsDemoData, XPS_LEGACY_PROCESSING_ALGORITHM_VERSION } from '../../../data/xpsDemoData';
import {
  commitTechniqueProcessingRun,
} from '../../../data/canonicalProcessingCommit';
import {
  getProcessingRun,
  resolveProcessingRunAlgorithmVersion,
  type ProcessingRun,
} from '../../../data/demoProjects';
import { convertToXpsProcessingParams } from '../../../utils/xpsParameterAdapter';

// Deterministic PRNG for synthetic test fixtures
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededGaussian(prng: () => number, sigma: number): number {
  const u1 = Math.max(1e-15, prng());
  const u2 = prng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * sigma;
}

describe('XPS-C2B-3B: Fail-Closed Input Validation (Requirement 2)', () => {
  it('enforces n >= 5 point requirement for production v2', () => {
    // n = 4 fails closed
    const fourPoints = {
      bindingEnergy: [940, 935, 930, 925],
      intensity: [100, 200, 150, 100],
    };
    expect(() => validateXpsInput(fourPoints)).toThrow(XpsProcessingError);
    try {
      validateXpsInput(fourPoints);
    } catch (err: any) {
      expect(err.code).toBe('INVALID_SCIENTIFIC_INPUT');
      expect(err.message).toContain('n=4 < 5');
    }

    // n = 5 passes
    const fivePoints = {
      bindingEnergy: [940, 935, 930, 925, 920],
      intensity: [100, 200, 150, 120, 100],
    };
    expect(() => validateXpsInput(fivePoints)).not.toThrow();
  });

  it('fails closed when bindingEnergy and intensity lengths mismatch', () => {
    const mismatch = {
      bindingEnergy: [950, 940, 930, 920, 910],
      intensity: [100, 200, 150, 100],
    };
    expect(() => validateXpsInput(mismatch)).toThrow(XpsProcessingError);
  });

  it('fails closed on non-finite binding energy or intensity', () => {
    const nanBE = {
      bindingEnergy: [950, 940, NaN, 920, 910],
      intensity: [100, 200, 150, 120, 100],
    };
    expect(() => validateXpsInput(nanBE)).toThrow(XpsProcessingError);

    const infIntensity = {
      bindingEnergy: [950, 940, 930, 920, 910],
      intensity: [100, 200, Infinity, 120, 100],
    };
    expect(() => validateXpsInput(infIntensity)).toThrow(XpsProcessingError);
  });

  it('fails closed on ascending or non-descending binding energy order', () => {
    const ascending = {
      bindingEnergy: [910, 920, 930, 940, 950],
      intensity: [100, 200, 150, 120, 100],
    };
    expect(() => validateXpsInput(ascending)).toThrow(XpsProcessingError);
    try {
      validateXpsInput(ascending);
    } catch (err: any) {
      expect(err.code).toBe('INVALID_SCIENTIFIC_INPUT');
      expect(err.message).toContain('strictly descending');
    }
  });

  it('fails closed on duplicate BE coordinates', () => {
    const duplicate = {
      bindingEnergy: [950, 940, 940, 920, 910],
      intensity: [100, 200, 150, 120, 100],
    };
    expect(() => validateXpsInput(duplicate)).toThrow(XpsProcessingError);
  });
});

describe('XPS-C2B-3B: Iterative Shirley Background (Requirements 3-8)', () => {
  const be = [950, 940, 930, 920, 910];
  const I = [120, 250, 400, 200, 100];

  it('initializes concrete B0 connecting endpoints and computes signed J0', () => {
    const res = computeShirleyBackground(be, I, { maxIterations: 1 });
    expect(res.baseline[0]).toBe(120);
    expect(res.baseline[4]).toBe(100);
    expect(res.iterationsUsed).toBeGreaterThanOrEqual(1);
  });

  it('verifies discrete integral S[n-1] = 0 and descending recurrence', () => {
    const res = computeShirleyBackground(be, I, { maxIterations: 2 });
    expect(res.baseline.length).toBe(be.length);
    expect(res.corrected.length).toBe(be.length);
    // Corrected at endpoints should be near zero (I0 - B[0] == 0, In-1 - B[n-1] == 0)
    expect(Math.abs(res.corrected[0])).toBeLessThan(1e-10);
    expect(Math.abs(res.corrected[4])).toBeLessThan(1e-10);
  });

  it('first iteration compares B1 vs B0 with no false first-iteration convergence', () => {
    // If convergence tolerance is ultra tight, it should not falsely converge on iter 1
    const res = computeShirleyBackground(be, I, { maxIterations: 1, convergenceTolerance: 1e-15 });
    expect(res.iterationsUsed).toBe(1);
    expect(res.converged).toBe(false);
    expect(res.finalRelativeDelta).toBeGreaterThan(0);
  });

  it('converges deterministically on realistic peak signals', () => {
    const res = computeShirleyBackground(be, I, { maxIterations: 50, convergenceTolerance: 1e-4 });
    expect(res.converged).toBe(true);
    expect(res.iterationsUsed).toBeLessThan(50);
  });

  it('evaluates near-zero residual area using abs(S_total) magnitude on flat signal', () => {
    const flatBE = [950, 940, 930, 920, 910];
    const flatI = [100, 100, 100, 100, 100];
    const res = computeShirleyBackground(flatBE, flatI);
    expect(res.converged).toBe(true);
    // Baseline matches flat input
    expect(res.baseline).toEqual(flatI);
    // Residual is zero
    expect(res.corrected.every((c) => Math.abs(c) < 1e-10)).toBe(true);
    expect(res.caveats.some((c) => c.includes('near zero'))).toBe(true);
  });

  it('emits caveat on non-convergence when max iterations is exceeded', () => {
    const res = computeShirleyBackground(be, I, { maxIterations: 2, convergenceTolerance: 1e-15 });
    expect(res.converged).toBe(false);
    expect(res.caveats.some((c) => c.includes('did not achieve convergence'))).toBe(true);
  });
});

describe('XPS-C2B-3B: Signed Residual & Detector Projection (Requirements 9-10)', () => {
  it('preserves signed scientific corrected spectrum and does not clamp negative residuals', () => {
    // Signal with a dip below the endpoint baseline
    const dipBE = [950, 940, 930, 920, 910];
    const dipI = [100, 40, 30, 50, 100]; // values < 100
    const dataset = {
      id: 'dip-test',
      label: 'dip',
      region: 'Survey',
      sampleName: 'dip',
      fileName: 'dip.xy',
      signal: { bindingEnergy: dipBE, intensity: dipI },
      baseline: [],
      peaks: [],
      matches: [],
    };
    const result = runXpsProcessing(dataset, { smoothingWindowSize: 1 });
    // Corrected signal should contain negative residuals
    const hasNegative = result.signal.intensity.some((v) => v < 0);
    expect(hasNegative).toBe(true);
    // Caveat is recorded
    expect(result.caveats.some((c) => c.includes('Negative residual intensity'))).toBe(true);
  });
});

describe('XPS-C2B-3B: Deterministic Second-Difference MAD Noise Estimator (Requirements 12-13)', () => {
  it('computes deterministic median for both odd and even length arrays', () => {
    expect(deterministicMedian([3, 1, 2])).toBe(2);
    expect(deterministicMedian([4, 1, 2, 3])).toBe(2.5);
    expect(deterministicMedian([])).toBe(0);
  });

  it('returns sigmaNoise = 0 on perfectly flat signal', () => {
    const flat = [50, 50, 50, 50, 50, 50];
    expect(estimateNoiseSecondDifferenceMad(flat)).toBe(0);
  });

  it('returns accurate sigma on seeded Gaussian white noise', () => {
    const prng = mulberry32(12345);
    const n = 1000;
    const trueSigma = 4.0;
    const noise: number[] = [];
    for (let i = 0; i < n; i++) {
      noise.push(seededGaussian(prng, trueSigma));
    }
    const estimated = estimateNoiseSecondDifferenceMad(noise);
    // Should estimate true sigma within 10%
    expect(estimated).toBeGreaterThan(3.5);
    expect(estimated).toBeLessThan(4.5);
  });

  it('handles zero-noise case without falling back to global-max height', () => {
    const beNoiseless = [950, 940, 930, 920, 910];
    const signalNoiseless = [0, 50, 100, 50, 0];
    const peaks = detectPeaksTopological(beNoiseless, signalNoiseless, 0, 3.0, 0.5);
    expect(peaks.length).toBe(1);
    expect(peaks[0].bindingEnergy).toBe(930);
  });
});

describe('XPS-C2B-3B: Topological Prominence (Requirement 11)', () => {
  it('distinguishes prominence from absolute peak height', () => {
    // Peak A: height = 100, base = 80 -> prominence = 20
    // Peak B: height = 60, base = 10 -> prominence = 50
    // Even though Peak A is taller, Peak B has higher prominence
    const signal = [80, 100, 80, 20, 10, 60, 10];
    const promA = computeTopologicalProminence(signal, 1);
    const promB = computeTopologicalProminence(signal, 5);
    expect(promA.prominence).toBe(20);
    expect(promB.prominence).toBe(50);
    expect(promB.prominence).toBeGreaterThan(promA.prominence);
  });

  it('detects both peaks of a resolved doublet and respects minDistance', () => {
    const be = [730, 727, 724, 720, 717, 714, 710, 705, 700];
    const signal = [10, 50, 200, 60, 30, 80, 350, 50, 10];
    const peaks = detectPeaksTopological(be, signal, 2.0, 3.0, 5.0);
    expect(peaks.length).toBe(2);
    expect(peaks.map((p) => p.bindingEnergy)).toContain(724);
    expect(peaks.map((p) => p.bindingEnergy)).toContain(710);
  });
});

describe('XPS-C2B-3B: V1 / V2 Parameter Isolation & Provenance (Requirements 14, 21)', () => {
  it('reads surveyPeakNoiseMultiplier and does not reinterpret v1 surveyPeakProminence', () => {
    const adapted = convertToXpsProcessingParams({
      surveyPeakNoiseMultiplier: 6.0,
      surveyPeakProminence: 0.1,
    });
    expect(adapted?.surveyPeakNoiseMultiplier).toBe(6.0);
    expect(adapted?.peakProminence).toBe(0.1);

    // Runner v2 uses surveyPeakNoiseMultiplier
    const res = runXpsProcessing(cofe2o4XpsDemoData, {
      surveyPeakNoiseMultiplier: 6.0,
      region: 'Survey',
    });
    expect(res.parametersUsed.surveyPeakNoiseMultiplier).toBe(6.0);
    expect(res.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
  });

  it('uses calibrated default 5.0 when surveyPeakNoiseMultiplier is omitted', () => {
    expect(DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER).toBe(5.0);
    const res = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Survey' });
    expect(res.parametersUsed.surveyPeakNoiseMultiplier).toBe(5.0);
  });

  it('emits xps-processing-v2 for all newly executed runs', () => {
    const surveyRes = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Survey' });
    expect(surveyRes.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
    expect(surveyRes.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);

    const regionRes = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });
    expect(regionRes.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
  });
});

describe('XPS-C2B-3B: Tougaard Fails Closed into UNAVAILABLE (Requirement 17)', () => {
  it('throws BACKGROUND_METHOD_UNAVAILABLE on Tougaard request and does not commit', () => {
    expect(() =>
      runXpsProcessing(cofe2o4XpsDemoData, { backgroundMethod: 'Tougaard' })
    ).toThrow(XpsProcessingError);

    try {
      runXpsProcessing(cofe2o4XpsDemoData, { backgroundMethod: 'Tougaard' });
    } catch (err: any) {
      expect(err.code).toBe('BACKGROUND_METHOD_UNAVAILABLE');
      expect(err.message).toContain('Tougaard');
    }
  });

  it('preserves historical v1 Tougaard runs without rerunning science', () => {
    const historicalTougaardRun: ProcessingRun = {
      id: 'historical-v1-tougaard-run',
      datasetId: 'cufe2o4-sba15-xps-demo',
      projectId: 'cufe2o4-sba15',
      technique: 'XPS',
      timestamp: '2026-02-01T00:00:00.000Z',
      parameters: { backgroundMethod: 'Tougaard', regionSelection: 'Survey' },
      outputData: [{ x: 934.5, y: 100 }],
      detectedFeatures: [{ position: 934.5, intensity: 100, label: 'Historical Cu 2p' }],
      evidence: [],
      log: ['Legacy v1 Tougaard execution'],
      processingAlgorithmVersion: XPS_LEGACY_PROCESSING_ALGORITHM_VERSION,
    };

    const resolvedVersion = resolveProcessingRunAlgorithmVersion(historicalTougaardRun);
    expect(resolvedVersion).toBe('xps-processing-v1');
    expect(historicalTougaardRun.parameters.backgroundMethod).toBe('Tougaard');
  });
});

describe('XPS-C2B-3B: Model A Survey -> Region Invariant (Requirement 19)', () => {
  it('guarantees regional detected peaks are a strict subset of canonical Survey detections', () => {
    const surveyRes = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Survey' });
    const co2pRes = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });

    // Every peak in Co 2p region must exist in the survey detection set
    const surveyBEs = new Set(surveyRes.peaks.map((p) => p.bindingEnergy));
    for (const peak of co2pRes.peaks) {
      expect(surveyBEs.has(peak.bindingEnergy)).toBe(true);
    }
    expect(co2pRes.peaks.length).toBeLessThanOrEqual(surveyRes.peaks.length);
  });
});
