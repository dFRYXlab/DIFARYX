import { describe, expect, it } from 'vitest';
import { runXpsProcessing, detectPeaksTopological, estimateNoiseSecondDifferenceMad, XPS_PROCESSING_ALGORITHM_VERSION } from '../../../agents/xpsAgent/runner';
import { cofe2o4XpsDemoData } from '../../../data/xpsDemoData';
import { getDatasetsByTechnique } from '../../../data/demoProjects';
import { demoDatasetToXpsDataset } from '../../../utils/techniqueDatasetAdapters';
import { assertXpsSourceAxes, assertXpsSourcePoints } from '../../../utils/xpsSourceInput';
import { getWorkspaceParameterControls } from '../../../data/parameterDefinitions';
import { convertToXpsProcessingParams } from '../../../utils/xpsParameterAdapter';

const settings = { region: 'Survey', backgroundMethod: 'None', smoothingWindowSize: 1 } as const;
describe('XPS-001 survey screening corrections', () => {
  it('describes legacy prominence as stored-only and current smoothing as applied', () => {
    const controls = getWorkspaceParameterControls('xps');
    expect(controls.find(p => p.id === 'smoothingMethod')).toMatchObject({ label: 'Smoothing method', active: true });
    expect(controls.find(p => p.id === 'surveyPeakProminence')?.active).toBe(false);
    expect(controls.find(p => p.id === 'energyCalibrationReference')?.active).toBe(false);
  });
  it('maps None faithfully and rejects unsupported smoothing instead of substituting', () => {
    expect(convertToXpsProcessingParams({ regionSelection: 'Survey', backgroundMethod: 'None', smoothingMethod: 'None', energyCalibrationReference: 'Au 4f7/2 (84.0 eV)' }))
      .toMatchObject({ backgroundMethod: 'None', smoothingWindowSize: 1, energyShift: 0 });
    expect(convertToXpsProcessingParams({ smoothingMethod: 'Moving Average' })?.smoothingWindowSize).toBe(3);
    expect(() => runXpsProcessing(cofe2o4XpsDemoData, convertToXpsProcessingParams({ smoothingMethod: 'Savitzky-Golay' }))).toThrow('SMOOTHING_METHOD_UNAVAILABLE');
  });
  it('requires explicit binding-energy and intensity units without numerical inference', () => {
    expect(() => assertXpsSourceAxes('Binding energy (eV)', 'Counts (a.u.)')).not.toThrow();
    for (const x of ['Position', 'Kinetic energy (eV)', 'Binding energy (keV)', 'Raman shift (cm⁻¹)']) expect(() => assertXpsSourceAxes(x, 'Counts')).toThrow('INCOMPATIBLE_XPS_INPUT');
    expect(() => assertXpsSourceAxes('Binding energy (eV)', 'Intensity')).toThrow('INCOMPATIBLE_XPS_INPUT');
  });
  it.each(['cufe2o4-sba15', 'cofe2o4'])('executes %s existing source reproducibly, preserves acquisition and applies selected parameters', project => {
    const source = getDatasetsByTechnique(project, 'XPS')[0]; expect(source).toBeDefined();
    const before = structuredClone(source); const input = demoDatasetToXpsDataset(source);
    const result = runXpsProcessing(input, settings);
    expect(result.signal.bindingEnergy).toEqual(source.dataPoints.map(p => p.x));
    expect(result.signal.intensity).toEqual(source.dataPoints.map(p => p.y));
    expect(result.baseline.every(v => v === 0)).toBe(true);
    expect(result.parametersUsed).toMatchObject(settings); expect(result.backgroundIterations).toBe(0);
    expect(result.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
    expect(result.matches).toEqual([]); expect(result.stateAggregations).toEqual([]);
    expect(result.peaks.every(p => p.area === undefined && p.assignment === undefined && p.prominence !== undefined)).toBe(true);
    expect(runXpsProcessing(input, settings)).toEqual(result); expect(source).toEqual(before);
    const reversed = { ...input, signal: { bindingEnergy: [...input.signal.bindingEnergy].reverse(), intensity: [...input.signal.intensity].reverse() } };
    const reverseResult = runXpsProcessing(reversed, settings);
    expect(reverseResult.signal.bindingEnergy).toEqual(reversed.signal.bindingEnergy);
    expect(reverseResult.signal.intensity).toEqual(reversed.signal.intensity);
    expect(reverseResult.peaks).toEqual(result.peaks);
    const smooth = runXpsProcessing(input, { ...settings, smoothingWindowSize: 3 });
    expect(smooth.signal.intensity[1]).toBeCloseTo((input.signal.intensity[0] + input.signal.intensity[1] + input.signal.intensity[2]) / 3, 12);
    expect(smooth.signal.intensity).not.toEqual(result.signal.intensity);
    const linear = runXpsProcessing(input, { ...settings, backgroundMethod: 'Linear' });
    expect(linear.baseline[0]).toBe(input.signal.intensity[0]);
    expect(linear.signal.intensity[0]).toBe(0);
    const high = runXpsProcessing(input, { ...settings, surveyPeakNoiseMultiplier: 20, peakMinDistance: 20 });
    expect(high.peaks.length).toBeLessThanOrEqual(result.peaks.length);
  });
  it('checks existing analytical peak vector without inventing integrated area or truncated width', () => {
    // Vector already used in xpsC2B3BProcessing: zero-noise triangle.
    const input = { ...cofe2o4XpsDemoData, signal: { bindingEnergy: [950, 940, 930, 920, 910], intensity: [0, 50, 100, 50, 0] } };
    const result = runXpsProcessing(input, settings);
    expect(result.peaks).toHaveLength(1);
    expect(result.peaks[0]).toMatchObject({ bindingEnergy: 930, intensity: 100, fwhm: 20, prominence: 100 });
    expect(result.peaks[0].area).toBeUndefined();
    // Same existing vector on an elevated floor: no half-height crossings.
    const floor = { ...input, signal: { ...input.signal, intensity: input.signal.intensity.map(v => v + 200) } };
    expect(runXpsProcessing(floor, settings).peaks[0].fwhm).toBeUndefined();
  });
  it('threshold and minimum distance use existing topological prominence and eV separation', () => {
    const be = [730,727,724,720,717,714,710,705,700]; const signal = [10,50,200,60,30,80,350,50,10];
    const sigma = estimateNoiseSecondDifferenceMad(signal);
    const low = detectPeaksTopological(be, signal, sigma, 1, 5);
    const high = detectPeaksTopological(be, signal, sigma, 20, 5);
    expect(low.length).toBeGreaterThan(high.length);
    expect(detectPeaksTopological(be, signal, 0, 1, 20)).toHaveLength(1);
  });
  it('rejects invalid full source, values, parameters and unavailable methods', () => {
    const valid = cofe2o4XpsDemoData.signal;
    for (const param of [{surveyPeakNoiseMultiplier: NaN}, {surveyPeakNoiseMultiplier: 0}, {peakMinDistance: -1}, {smoothingWindowSize: 4}, {energyShift: .1}, {backgroundMethod: 'Tougaard'}]) {
      expect(() => runXpsProcessing(cofe2o4XpsDemoData, { ...settings, ...param } as any)).toThrow();
    }
    expect(() => runXpsProcessing({ ...cofe2o4XpsDemoData, signal: { ...valid, intensity: [] } }, settings)).toThrow('INVALID_SCIENTIFIC_INPUT');
    expect(() => runXpsProcessing({ ...cofe2o4XpsDemoData, signal: { bindingEnergy: [], intensity: [] } }, settings)).toThrow('INVALID_SCIENTIFIC_INPUT');
    expect(() => runXpsProcessing({ ...cofe2o4XpsDemoData, signal: { ...valid, intensity: valid.intensity.map(() => 1e308) } }, { ...settings, smoothingWindowSize: 3 })).toThrow('CALCULATION_FAILED');
    const points = valid.bindingEnergy.map((x,i) => ({x,y:valid.intensity[i]}));
    points[1] = { x: points[0].x, y: 1 }; expect(() => assertXpsSourcePoints(points)).toThrow('duplicates');
    points[1] = { x: valid.bindingEnergy[1], y: NaN }; expect(() => assertXpsSourcePoints(points)).toThrow('Non-finite');
  });
  it('Shirley nonconvergence fails the survey without a Linear fallback', () => {
    const input = { ...cofe2o4XpsDemoData, signal: { bindingEnergy: [950,940,930,920,910], intensity: [120,250,400,200,100] } };
    expect(() => runXpsProcessing(input, { ...settings, backgroundMethod: 'Shirley', backgroundIterations: 1 })).toThrow('without substituting Linear');
    const flat = { ...input, signal: { ...input.signal, intensity: input.signal.intensity.map(() => 100) } };
    expect(() => runXpsProcessing(flat, { ...settings, backgroundMethod: 'Shirley' })).toThrow('without substituting an endpoint-linear');
    expect(runXpsProcessing(flat, settings).peaks).toEqual([]);
  });
});
