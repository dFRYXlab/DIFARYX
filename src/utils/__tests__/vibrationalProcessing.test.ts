import { describe, expect, it, vi } from 'vitest';
import { runFtirProcessing } from '../../agents/ftirAgent/runner';
import { runRamanProcessing } from '../../agents/ramanAgent/runner';
import { FTIR_DEMO_DATASETS } from '../../data/ftirDemoData';
import { RAMAN_DEMO_DATASETS } from '../../data/ramanDemoData';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { convertToFtirProcessingParams } from '../ftirParameterAdapter';
import { convertToRamanProcessingParams } from '../ramanParameterAdapter';
import { assertVibrationalAxes } from '../vibrationalProcessing';

// Reuse the existing three-point analytical vector from nonXrdUploadIntegrity.test.ts.
// These are computational checks, never fabricated experimental records.
const existingPoints = [{ x: 1000, y: 1 }, { x: 1080, y: 10 }, { x: 1100, y: 1 }];
const ftir = { ...FTIR_DEMO_DATASETS[0], signal: { wavenumber: existingPoints.map(p => p.x), absorbance: existingPoints.map(p => p.y) } };
const raman = { ...RAMAN_DEMO_DATASETS[0], signal: { ramanShift: existingPoints.map(p => p.x), intensity: existingPoints.map(p => p.y) } };
const bypass = { baselineMethod: 'None', smoothingMethod: 'None' } as const;

describe('FTIR-001 / RAMAN-001 existing scientific processing', () => {
  it('maps canonical controls to the advertised quantities, including zero prominence and None', () => {
    expect(convertToFtirProcessingParams({ ...bypass, bandThreshold: 0, minimumBandDistance: 17, smoothingWindow: 7,
      normalization: 'None', wavenumberMin: 400, wavenumberMax: 1800 })).toMatchObject({
      ...bypass, bandProminence: 0, bandMinDistance: 17, smoothingWindowSize: 7, normalization: 'None', wavenumberMin: 400, wavenumberMax: 1800 });
    expect(convertToRamanProcessingParams({ ...bypass, peakThreshold: 0, minimumDistance: 17, smoothingWindow: 7,
      polynomialOrder: 2 })).toMatchObject({ ...bypass, peakProminence: 0, peakMinDistance: 17, smoothingWindowSize: 7, polynomialOrder: 2 });
  });
  it('measures position, intensity, local prominence and interpolated FWHM in cm⁻¹; area stays unavailable', () => {
    for (const feature of [runFtirProcessing(ftir, bypass).bands[0], runRamanProcessing(raman, bypass).peaks[0]]) {
      expect(feature).toMatchObject({ intensity: 10, rawIntensity: 10, prominence: 9 });
      expect(feature.fwhm).toBeCloseTo(500 / 9, 8);
      expect(feature.area).toBeUndefined();
    }
    expect(runFtirProcessing(ftir, bypass).bands[0].wavenumber).toBe(1080);
    expect(runRamanProcessing(raman, bypass).peaks[0].ramanShift).toBe(1080);
  });
  it('applies prominence to local prominence rather than peak height', () => {
    expect(runFtirProcessing(ftir, { ...bypass, bandProminence: 0.95 }).bands).toEqual([]);
    expect(runRamanProcessing(raman, { ...bypass, peakProminence: 0.95 }).peaks).toEqual([]);
  });
  it('does not invent truncated widths, areas or reference matches for flat input', () => {
    const truncated = { ...ftir, signal: { ...ftir.signal, absorbance: [6, 10, 6] } };
    expect(runFtirProcessing(truncated, bypass).bands[0]).toMatchObject({ classification: 'unavailable' });
    expect(runFtirProcessing(truncated, bypass).bands[0].fwhm).toBeUndefined();
    const flat = runFtirProcessing({ ...ftir, signal: { ...ftir.signal, absorbance: [1, 1, 1] } }, bypass);
    expect(flat.bands).toEqual([]); expect(flat.matches).toEqual([]);
    expect(flat.interpretation.confidenceScore).toBe(0);
  });
  it('preserves source arrays and supplied markers, and repeats deterministically in both axis directions', () => {
    const source = structuredClone(ftir); const before = structuredClone(source);
    Object.freeze(source.signal.wavenumber); Object.freeze(source.signal.absorbance); Object.freeze(source.bands);
    const first = runFtirProcessing(source, bypass);
    expect(runFtirProcessing(source, bypass)).toEqual(first);
    const reversed = runFtirProcessing({ ...source, signal: { wavenumber: [...source.signal.wavenumber].reverse(), absorbance: [...source.signal.absorbance].reverse() } }, bypass);
    expect(reversed.bands).toEqual(first.bands); expect(source).toEqual(before);
    const rawRaman = structuredClone(raman), beforeRaman = structuredClone(rawRaman);
    expect(runRamanProcessing(rawRaman, bypass)).toEqual(runRamanProcessing(rawRaman, bypass));
    expect(rawRaman).toEqual(beforeRaman);
    expect(first.bands).not.toEqual(source.bands);
  });
  it('rejects malformed, nonfinite, duplicate/nonmonotonic and incompatible input before success', () => {
    for (const axis of [[], [1000, 1000, 1100], [1000, 1100, 1080], [1000, NaN, 1100]]) {
      expect(() => runFtirProcessing({ ...ftir, signal: { ...ftir.signal, wavenumber: axis } }, bypass)).toThrow('INVALID_SCIENTIFIC_INPUT');
      expect(() => runRamanProcessing({ ...raman, signal: { ...raman.signal, ramanShift: axis } }, bypass)).toThrow('INVALID_SCIENTIFIC_INPUT');
    }
    expect(() => runFtirProcessing({ ...ftir, signal: { ...ftir.signal, absorbance: [1, Infinity, 1] } }, bypass)).toThrow('INVALID_SCIENTIFIC_INPUT');
    expect(() => assertVibrationalAxes('Binding energy (eV)', 'Intensity', 'raman')).toThrow('INCOMPATIBLE_SPECTRAL_AXIS');
    const ordinaryTransmittance = getDatasetsByTechnique('fe3o4-nanoparticles', 'FTIR')[0];
    expect(() => assertVibrationalAxes(ordinaryTransmittance.xLabel, ordinaryTransmittance.yLabel, 'ftir')).not.toThrow();
    expect(() => runFtirProcessing(ftir, { ...bypass, signalMode: 'Transmittance' })).toThrow('UNSUPPORTED_FTIR_REPRESENTATION');
  });
  it('rejects ALS without executing the shared Rolling Ball fallback; validates parameters', () => {
    const warn = vi.spyOn(console, 'warn');
    expect(() => runFtirProcessing(ftir, { ...bypass, baselineMethod: 'ALS' })).toThrow('UNSUPPORTED_BASELINE_METHOD');
    expect(() => runRamanProcessing(raman, { ...bypass, baselineMethod: 'ALS' })).toThrow('UNSUPPORTED_BASELINE_METHOD');
    expect(warn).not.toHaveBeenCalled(); warn.mockRestore();
    for (const value of [-1, NaN, 1.1]) {
      expect(() => runFtirProcessing(ftir, { ...bypass, bandProminence: value })).toThrow('INVALID_PROCESSING_PARAMETER');
      expect(() => runRamanProcessing(raman, { ...bypass, peakProminence: value })).toThrow('INVALID_PROCESSING_PARAMETER');
    }
    expect(() => runFtirProcessing(ftir, { ...bypass, wavenumberMin: 1200, wavenumberMax: 1000 })).toThrow('INVALID_PROCESSING_PARAMETER');
    expect(() => runRamanProcessing(RAMAN_DEMO_DATASETS[0], { smoothingWindowSize: 8 })).toThrow('INVALID_PROCESSING_PARAMETER');
    expect(() => runRamanProcessing(RAMAN_DEMO_DATASETS[0], { polynomialOrder: 2.5 })).toThrow('INVALID_PROCESSING_PARAMETER');
  });
  it('applies configured smoothing method/window and polynomial order to existing signals', () => {
    for (const source of FTIR_DEMO_DATASETS) {
      const a = runFtirProcessing(source, { smoothingMethod: 'Moving Average', smoothingWindowSize: 5 });
      const b = runFtirProcessing(source, { smoothingMethod: 'Moving Average', smoothingWindowSize: 11 });
      const c = runFtirProcessing(source, { smoothingMethod: 'Savitzky-Golay', smoothingWindowSize: 5 });
      expect(a.signal.absorbance).not.toEqual(b.signal.absorbance); expect(a.signal.absorbance).not.toEqual(c.signal.absorbance);
      expect(a.validation.warnings.join(' ')).toContain('scientific validation not run');
    }
    for (const source of RAMAN_DEMO_DATASETS) {
      const a = runRamanProcessing(source, { smoothingMethod: 'Moving Average', smoothingWindowSize: 5, polynomialOrder: 2 });
      const b = runRamanProcessing(source, { smoothingMethod: 'Moving Average', smoothingWindowSize: 11, polynomialOrder: 2 });
      const c = runRamanProcessing(source, { smoothingMethod: 'Savitzky-Golay', smoothingWindowSize: 5, polynomialOrder: 2 });
      const d = runRamanProcessing(source, { smoothingMethod: 'Moving Average', smoothingWindowSize: 5, polynomialOrder: 4 });
      expect(a.signal.intensity).not.toEqual(b.signal.intensity); expect(a.signal.intensity).not.toEqual(c.signal.intensity);
      expect(a.baseline).not.toEqual(d.baseline); expect(a).toEqual(runRamanProcessing(source, a.parametersUsed));
    }
  });
  it('applies FTIR normalization and range without changing the input or inventing intensity units', () => {
    const before = structuredClone(FTIR_DEMO_DATASETS[0]);
    const none = runFtirProcessing(ftir, bypass);
    const normalized = runFtirProcessing(ftir, { ...bypass, normalization: 'Min-max' });
    expect(none.signal.absorbance).toEqual([1, 10, 1]); expect(normalized.signal.absorbance).toEqual([0, 1, 0]);
    expect(normalized.bands[0].rawIntensity).toBe(10); expect(normalized.bands[0].intensity).toBe(1);
    const ranged = runFtirProcessing(FTIR_DEMO_DATASETS[0], { wavenumberMin: 1000, wavenumberMax: 1800 });
    expect(Math.min(...ranged.signal.wavenumber)).toBeGreaterThanOrEqual(1000);
    expect(Math.max(...ranged.signal.wavenumber)).toBeLessThanOrEqual(1800);
    expect(FTIR_DEMO_DATASETS[0]).toEqual(before);
  });
});
