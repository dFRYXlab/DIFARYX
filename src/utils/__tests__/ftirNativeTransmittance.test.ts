import { describe, expect, it } from 'vitest';
import { percentTransmittanceToAbsorbance, resolveFtirSourceRepresentation, ftirSignalFromSource, formatFtirIntensity } from '../ftirSignalRepresentation';
import { demoDatasetToFtirDataset } from '../techniqueDatasetAdapters';
import { runFtirProcessing } from '../../agents/ftirAgent/runner';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { FTIR_DEMO_DATASETS } from '../../data/ftirDemoData';
import { savedRunGraphData } from '../../components/workspace/TechniqueWorkspaceShell';

const noCorrection = { baselineMethod: 'None', smoothingMethod: 'None', normalization: 'None' } as const;

describe('FTIR-001 native percent-transmittance processing', () => {
  it('implements the authorized decadic relation exactly for 100, 10 and 1 percent', () => {
    expect(percentTransmittanceToAbsorbance([100, 10, 1])).toEqual([0, 1, 2]);
    expect(Number.isFinite(percentTransmittanceToAbsorbance([Number.MIN_VALUE])[0])).toBe(true);
  });

  it('retains sub-unit absorbance precision in graph/table display', () => {
    expect(formatFtirIntensity(0.05)).toBe('0.05'); expect(formatFtirIntensity(0.000001)).toBe('1.00e-6');
    expect(formatFtirIntensity(0)).toBe('0'); expect(formatFtirIntensity(undefined)).toBe('—');
  });

  it.each([0, -1, 100.001, NaN, Infinity, -Infinity])('rejects invalid %T %s without mutating or clamping', value => {
    const values = Object.freeze([100, value, 1]);
    expect(() => percentTransmittanceToAbsorbance(values)).toThrow('INVALID_FTIR_TRANSMITTANCE');
    expect(values).toEqual([100, value, 1]);
  });

  it('requires explicit metadata; shape, range, direction and reflectance do not establish %T', () => {
    expect(resolveFtirSourceRepresentation('Transmittance (%)')).toBe('Percent transmittance');
    expect(resolveFtirSourceRepresentation('%T')).toBe('Percent transmittance');
    expect(resolveFtirSourceRepresentation('Absorbance')).toBe('Absorbance');
    for (const label of [undefined, 'Intensity (a.u.)', 'Transmittance', 'Reflectance (%)', 'Absorbance / Transmittance (%)']) {
      expect(() => ftirSignalFromSource([{ x: 1100, y: 100 }, { x: 1080, y: 10 }, { x: 1000, y: 100 }], label)).toThrow(/FTIR_REPRESENTATION/);
    }
    const source = { ...FTIR_DEMO_DATASETS[0], signal: { wavenumber: [1000, 1080, 1100], absorbance: [100, 10, 1] } };
    expect(runFtirProcessing(source, noCorrection).signal.absorbance).toEqual([100, 10, 1]);
    expect(() => runFtirProcessing(source, { ...noCorrection, signalMode: 'Transmittance' })).toThrow('UNSUPPORTED_FTIR_REPRESENTATION');
  });

  it('preserves coordinates/acquisition direction, measures upward absorbance and retains raw %T', () => {
    for (const points of [
      [{ x: 1000, y: 100 }, { x: 1080, y: 10 }, { x: 1100, y: 100 }],
      [{ x: 1100, y: 100 }, { x: 1080, y: 10 }, { x: 1000, y: 100 }],
    ]) {
      const before = structuredClone(points); points.forEach(Object.freeze); Object.freeze(points);
      const source = { ...FTIR_DEMO_DATASETS[0], signal: ftirSignalFromSource(points, 'Transmittance (%)') };
      const result = runFtirProcessing(source, noCorrection);
      expect(result.signal.wavenumber).toEqual(before.map(p => p.x));
      expect(result.signal.absorbance).toEqual([0, 1, 0]);
      expect(result.bands[0]).toMatchObject({ wavenumber: 1080, rawIntensity: 10, intensity: 1, fwhm: 50 });
      expect(result.bands[0].area).toBeUndefined(); expect(points).toEqual(before);
      expect(result.parametersUsed).toMatchObject({ sourceSignalRepresentation: 'Percent transmittance', sourceIntensityUnit: '%T',
        signalTransformation: 'A = -log10(%T / 100)', signalTransformationVersion: 'percent-transmittance-to-absorbance-v1', processedIntensityUnit: 'dimensionless absorbance' });
      expect(result.processingAlgorithmVersion).toBe('ftir-processing-v3');
      expect(runFtirProcessing(source, result.parametersUsed)).toEqual(result);
    }
  });

  it.each(['fe3o4-nanoparticles', 'cufe2o4-sba15'])('runs existing pipeline after conversion for existing source %s', project => {
    const raw = getDatasetsByTechnique(project, 'FTIR')[0]; const before = structuredClone(raw);
    Object.freeze(raw.dataPoints); const adapted = demoDatasetToFtirDataset(raw);
    const parameters = { baselineMethod: 'Rubberband', smoothingMethod: 'Moving Average', smoothingWindowSize: 5,
      bandProminence: 0.18, bandMinDistance: 10, normalization: 'None' } as const;
    const actual = runFtirProcessing(adapted, parameters);
    const explicitAbsorbance = { ...adapted, signal: { wavenumber: adapted.signal.wavenumber,
      absorbance: percentTransmittanceToAbsorbance(adapted.signal.percentTransmittance!) } };
    const expected = runFtirProcessing(explicitAbsorbance, parameters);
    expect(actual.signal).toEqual(expected.signal); expect(actual.baseline).toEqual(expected.baseline);
    expect(actual.bands.map(b => [b.wavenumber, b.intensity, b.fwhm])).toEqual(expected.bands.map(b => [b.wavenumber, b.intensity, b.fwhm]));
    expect(actual.bands.length).toBeGreaterThan(0); expect(actual.parametersUsed).toMatchObject(parameters);
    expect(actual.executionLog[0].step).toBe('Signal Representation');
    expect(raw).toEqual(before); expect(runFtirProcessing(adapted, actual.parametersUsed)).toEqual(actual);
    const wider = runFtirProcessing(adapted, { ...parameters, smoothingWindowSize: 11 });
    expect(wider.signal.absorbance).not.toEqual(actual.signal.absorbance);
  });

  it('rejects mixed representation arrays and preserves an explicit saved processed-axis label', () => {
    const source = { ...FTIR_DEMO_DATASETS[0], signal: { wavenumber: [1000, 1080, 1100], absorbance: [0, 1, 0], percentTransmittance: [100, 10, 100] } };
    expect(() => runFtirProcessing(source, noCorrection)).toThrow('AMBIGUOUS_FTIR_REPRESENTATION');
    const run = { technique: 'FTIR', processingAlgorithmVersion: 'ftir-processing-v3', parameters: { normalization: 'None' },
      outputData: [{ x: 1080, y: 1 }], detectedFeatures: [] } as any;
    expect(savedRunGraphData(run, { yLabel: 'Transmittance (%)' }).yLabel).toBe('Processed absorbance (dimensionless)');
    expect(savedRunGraphData(run).data).toBe(run.outputData);
  });
});
