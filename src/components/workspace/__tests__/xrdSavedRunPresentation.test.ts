import { describe, expect, it } from 'vitest';
import { savedXrdRunToScientificFeatures, savedUploadedXrdFeatures, savedSpectralRunToScientificFeatures, savedRunGraphData, isProcessingRunCurrentForWorkspace } from '../TechniqueWorkspaceShell';
import type { ProcessingRun } from '../../../data/demoProjects';
import type { UploadedSignalRun } from '../../../data/uploadedSignalRuns';

const run = (): ProcessingRun => ({
  id: 'saved-xrd-run', datasetId: 'source-a', projectId: 'project-a', technique: 'XRD',
  timestamp: '2026-10-13T12:00:00Z', parameters: { wavelength: 1.5406 },
  outputData: [], evidence: [], log: [],
  detectedFeatures: [{ position: 30, intensity: 100, fwhm: 0.471, label: 'peak 1' }],
});
describe('Exact XRD saved run presentation', () => {
  it('the saved graph is the exact persisted output, including an empty result', () => {
    const original = run(); original.outputData = [{ x: 30, y: 100 }, { x: 31, y: 20 }];
    const before = structuredClone(original);
    expect(savedRunGraphData(original).data).toBe(original.outputData);
    expect(savedRunGraphData(original).peaks[0]).toMatchObject({ position: 30, intensity: 100 });
    expect(original).toEqual(before);
    original.outputData = []; original.detectedFeatures = [];
    expect(savedRunGraphData(original)).toMatchObject({ data: [], peaks: [] });
  });
  it.each(['ftir', 'xps', 'raman'] as const)('reopens %s recorded values without fabricated assignments or confidence', technique => {
    const original = run(); const before = structuredClone(original);
    const [feature] = savedSpectralRunToScientificFeatures(original, technique);
    expect(feature).toMatchObject({ technique, position: 30, intensity: 100, fwhm: 0.471 });
    expect(feature.assignment).toBeUndefined(); expect(feature.confidence).toBeUndefined();
    expect(original).toEqual(before);
    original.detectedFeatures = [];
    expect(savedSpectralRunToScientificFeatures(original, technique)).toEqual([]);
  });
  it('reopens measured position/intensity/FWHM and computes d-spacing only from recorded wavelength', () => {
    const original = run();
    const before = structuredClone(original);
    const [feature] = savedXrdRunToScientificFeatures(original);
    expect(feature.position).toBe(30);
    expect(feature.intensity).toBe(100);
    expect(feature.fwhm).toBe(0.471);
    expect(feature.dSpacing).toBeCloseTo(2.9762, 4);
    expect(feature.assignment).toBeUndefined();
    expect(feature.confidence).toBeUndefined();
    expect(original).toEqual(before);
  });
  it('does not invent a wavelength or revive bundled peaks for a zero-feature run', () => {
    const withoutWavelength = run(); withoutWavelength.parameters = {};
    expect(savedXrdRunToScientificFeatures(withoutWavelength)[0].dSpacing).toBeUndefined();
    const empty = run(); empty.detectedFeatures = [];
    expect(savedXrdRunToScientificFeatures(empty)).toEqual([]);
  });
  it('a foreign project, dataset, or technique cannot be treated as the current run', () => {
    expect(isProcessingRunCurrentForWorkspace(run(), 'xrd', 'project-b', 'source-a')).toBe(false);
    expect(isProcessingRunCurrentForWorkspace(run(), 'xrd', 'project-a', 'source-b')).toBe(false);
    expect(isProcessingRunCurrentForWorkspace(run(), 'xps', 'project-a', 'source-a')).toBe(false);
    expect(isProcessingRunCurrentForWorkspace(null, 'xrd', 'project-a', 'source-a')).toBe(false);
  });
  it('reopens uploaded widths with the saved wavelength, never the current controls', () => {
    const uploaded = { id: 'uploaded', parameterSnapshot: { wavelength: 1.5406 },
      extractedFeatures: [{ id: 'peak', technique: 'XRD', label: 'Measured peak', position: 30,
        intensity: 100, fwhm: 0.471, relativeIntensity: 100, prominence: 90, context: 'Unassigned' }],
    } as UploadedSignalRun;
    const before = structuredClone(uploaded);
    expect(savedUploadedXrdFeatures(uploaded)[0]).toMatchObject({ position: 30, fwhm: 0.471 });
    expect(savedUploadedXrdFeatures(uploaded)[0].dSpacing).toBeCloseTo(2.9762, 4);
    expect(uploaded).toEqual(before);
    uploaded.parameterSnapshot = {};
    expect(savedUploadedXrdFeatures(uploaded)[0].dSpacing).toBeUndefined();
    uploaded.extractedFeatures = [];
    expect(savedUploadedXrdFeatures(uploaded)).toEqual([]);
  });
});
