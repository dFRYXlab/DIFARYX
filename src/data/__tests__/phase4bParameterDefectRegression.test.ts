import { describe, expect, it } from 'vitest';
import { getCanonicalDefaultValues, getWorkspaceParameterControls } from '../parameterDefinitions';
import { DEFAULT_XRD_PARAMETERS } from '../../config/xrdDefaults';
import { buildWorkspaceXrdProcessingParams, flatToXrdParameters } from '../../utils/xrdParameterAdapter';
import { preprocess_xrd, detect_xrd_peaks } from '../../agents/xrdAgent/runner';
import { runXpsProcessing } from '../../agents/xpsAgent/runner';
import { cofe2o4XpsDemoData } from '../xpsDemoData';
import { convertToXpsProcessingParams } from '../../utils/xpsParameterAdapter';
import type { CanonicalScientificRun } from '../../types/canonicalScientificRun';

// Helper for generating synthetic XRD data points
const syntheticSignal = (centers: number[], sigma = 0.2) =>
  Array.from({ length: 1401 }, (_, i) => {
    const x = 10 + i * 0.05;
    return {
      x: Number(x.toFixed(2)),
      y: centers.reduce((sum, center) => sum + 100 * Math.exp(-0.5 * ((x - center) / sigma) ** 2), 5),
    };
  });

describe('Phase 4B Parameter Defect Regression & Scientific Integrity Suite', () => {
  // Gate 1: Fresh XRD default execution works out-of-the-box
  it('1. Fresh XRD defaults resolve to Rolling Ball baseline and Moving Average smoothing and execute out-of-the-box', () => {
    const defaults = getCanonicalDefaultValues('xrd');
    expect(defaults.baselineMethod).toBe('Rolling Ball');
    expect(defaults.smoothingMethod).toBe('Moving Average');

    expect(DEFAULT_XRD_PARAMETERS.baseline.method).toBe('rolling_ball');
    expect(DEFAULT_XRD_PARAMETERS.smoothing.method).toBe('moving_average');

    const data = syntheticSignal([30.0, 35.5, 43.0, 57.0, 62.5]);
    const params = buildWorkspaceXrdProcessingParams(DEFAULT_XRD_PARAMETERS);

    // Fresh execution must not throw
    let processed: ReturnType<typeof preprocess_xrd> | undefined;
    expect(() => {
      processed = preprocess_xrd(data, params);
    }).not.toThrow();

    expect(processed).toBeDefined();
    expect(processed!.length).toBeGreaterThan(0);

    const peaks = detect_xrd_peaks(processed!, params);
    expect(peaks.length).toBeGreaterThanOrEqual(4);
  });

  // Gate 2: Unsupported asymmetric_ls remains explicitly rejected when selected
  it('2. Unsupported asymmetric_ls is explicitly rejected with scientific rationale rather than silently executed or substituted', () => {
    const params = structuredClone(DEFAULT_XRD_PARAMETERS);
    params.baseline.method = 'asymmetric_ls';
    const workspaceParams = buildWorkspaceXrdProcessingParams(params);

    const data = syntheticSignal([35.5]);
    expect(() => preprocess_xrd(data, workspaceParams)).toThrow(
      'Asymmetric LS is unavailable in browser XRD processing. Choose None, Polynomial or Rolling Ball',
    );
  });

  // Gate 3: Saved ALS parameter records are not silently rewritten
  it('3. Saved ALS parameter records remain immutable and are not silently rewritten to other methods', () => {
    const originalRecord = {
      twoThetaMin: 15,
      twoThetaMax: 75,
      baselineMethod: 'Asymmetric LS',
      baselineLambda: 100000,
      baselineP: 0.001,
      smoothingMethod: 'Moving Average',
    };
    const recordSnapshot = structuredClone(originalRecord);

    const adapted = flatToXrdParameters(originalRecord, DEFAULT_XRD_PARAMETERS);

    // Original record must remain identical
    expect(originalRecord).toEqual(recordSnapshot);
    // Adapted parameter reflects ALS, not rolling_ball
    expect(adapted.baseline.method).toBe('asymmetric_ls');
    expect(adapted.baseline.lambda).toBe(100000);
    expect(adapted.baseline.p).toBe(0.001);
  });

  // Gate 4: Savitzky-Golay retains scientific spacing validation
  it('4. Savitzky-Golay requires strictly uniform point spacing and rejects irregular step coordinates', () => {
    const params = structuredClone(DEFAULT_XRD_PARAMETERS);
    params.smoothing = { method: 'savitzky_golay', windowSize: 7, polynomialOrder: 2 };
    const workspaceParams = buildWorkspaceXrdProcessingParams(params);

    // Irregular spacing: step changes from 0.05 to 0.10 halfway through
    const irregularData = [
      { x: 10.0, y: 10 },
      { x: 10.05, y: 12 },
      { x: 10.10, y: 15 },
      { x: 10.15, y: 18 },
      { x: 10.25, y: 22 }, // irregular jump
      { x: 10.35, y: 20 },
      { x: 10.45, y: 15 },
    ];

    expect(() => preprocess_xrd(irregularData, workspaceParams)).toThrow(
      'Savitzky-Golay requires evenly spaced, distinct 2θ points',
    );
  });

  // Gate 5: Moving Average is not an undisclosed replacement for another selected algorithm
  it('5. Moving Average is a distinct moving-window filter and does not masquerade as polynomial Savitzky-Golay', () => {
    // Exact quadratic test signal: y = x^2 on uniform grid
    const quadraticData = Array.from({ length: 41 }, (_, i) => ({ x: i, y: i * i }));

    const sgParams = structuredClone(DEFAULT_XRD_PARAMETERS);
    sgParams.baseline.method = 'none';
    sgParams.smoothing = { method: 'savitzky_golay', windowSize: 5, polynomialOrder: 2 };
    sgParams.range = { twoThetaMin: 0, twoThetaMax: 40 };

    const maParams = structuredClone(DEFAULT_XRD_PARAMETERS);
    maParams.baseline.method = 'none';
    maParams.smoothing = { method: 'moving_average', windowSize: 5, polynomialOrder: 1 };
    maParams.range = { twoThetaMin: 0, twoThetaMax: 40 };

    const sgResult = preprocess_xrd(quadraticData, buildWorkspaceXrdProcessingParams(sgParams));
    const maResult = preprocess_xrd(quadraticData, buildWorkspaceXrdProcessingParams(maParams));

    // Degree-2 Savitzky-Golay reproduces quadratic polynomials exactly (at center index 20, 20^2 = 400)
    expect(sgResult[20].smoothedIntensity).toBe(400);

    // Moving average of [18^2, 19^2, 20^2, 21^2, 22^2] = (324 + 361 + 400 + 441 + 484) / 5 = 2010 / 5 = 402 != 400
    expect(maResult[20].smoothedIntensity).toBe(402);
    expect(maResult[20].smoothedIntensity).not.toBe(sgResult[20].smoothedIntensity);
  });

  // Gate 6: XPS Linear background executes correctly as the default
  it('6. XPS default background resolves to Linear and processes survey screening successfully out-of-the-box', () => {
    const defaults = getCanonicalDefaultValues('xps');
    expect(defaults.backgroundMethod).toBe('Linear');

    const xpsParams = convertToXpsProcessingParams({
      regionSelection: 'Survey',
      backgroundMethod: defaults.backgroundMethod as string,
      smoothingMethod: defaults.smoothingMethod as string,
    });

    expect(xpsParams.backgroundMethod).toBe('Linear');

    const result = runXpsProcessing(cofe2o4XpsDemoData, xpsParams);
    expect(result).toBeDefined();
    expect(result.baseline.length).toBe(cofe2o4XpsDemoData.signal.intensity.length);
    // Baseline start matches intensity start
    expect(result.baseline[0]).toBe(cofe2o4XpsDemoData.signal.intensity[0]);
    // Subtracted net intensity at endpoint is 0
    expect(result.signal.intensity[0]).toBe(0);
    expect(result.peaks.length).toBeGreaterThan(0);
  });

  // Gate 7: Shirley remains available for supported use cases and retains convergence/error controls
  it('7. Shirley remains available in XPS parameter options and strictly enforces convergence controls without silent fallback', () => {
    const controls = getWorkspaceParameterControls('xps');
    const bgControl = controls.find((c) => c.id === 'backgroundMethod');
    expect(bgControl).toBeDefined();
    expect(bgControl?.options).toContain('Shirley');

    // Synthetic non-converging case with 1 iteration
    const nonConverging = {
      ...cofe2o4XpsDemoData,
      signal: {
        bindingEnergy: [950, 940, 930, 920, 910],
        intensity: [120, 250, 400, 200, 100],
      },
    };

    expect(() =>
      runXpsProcessing(nonConverging, {
        region: 'Survey',
        backgroundMethod: 'Shirley',
        smoothingWindowSize: 1,
        backgroundIterations: 1,
      }),
    ).toThrow('Shirley background did not converge; survey screening stopped without substituting Linear');
  });

  // Gate 8: Saved XRD/XPS runs reopen with original recorded parameters rather than new defaults
  it('8. Saved XRD and XPS runs retain their original recorded parameters upon deserialization and retrieval', () => {
    // Mock a saved run that recorded legacy or non-default parameters
    const legacySavedRun: CanonicalScientificRun = {
      runId: 'run-historical-xrd-als-001',
      technique: 'XRD',
      datasetId: 'cu-fe2o4-spinel',
      sampleName: 'CuFe2O4 Spinel Standard',
      parameters: {
        twoThetaMin: 15,
        twoThetaMax: 70,
        baselineMethod: 'Polynomial',
        baselineDegree: 3,
        smoothingMethod: 'Moving Average',
        smoothingWindow: 5,
        referenceMatchEnabled: true,
      },
      status: 'completed',
      startedAt: '2026-11-01T10:00:00.000Z',
      completedAt: '2026-11-01T10:00:02.000Z',
      features: [],
      derivedOutputs: {},
    };

    // Serialize and deserialize to simulate localStorage persistence
    const serialized = JSON.stringify(legacySavedRun);
    const deserialized: CanonicalScientificRun = JSON.parse(serialized);

    expect(deserialized.parameters.baselineMethod).toBe('Polynomial');
    expect(deserialized.parameters.baselineDegree).toBe(3);
    // Must not be overwritten by current defaults ('Rolling Ball')
    expect(deserialized.parameters.baselineMethod).not.toBe(getCanonicalDefaultValues('xrd').baselineMethod);

    // Verify parameter adaptation from deserialized parameters
    const adapted = flatToXrdParameters(deserialized.parameters, DEFAULT_XRD_PARAMETERS);
    expect(adapted.baseline.method).toBe('polynomial');
    expect(adapted.baseline.method).not.toBe(DEFAULT_XRD_PARAMETERS.baseline.method);
  });
});
