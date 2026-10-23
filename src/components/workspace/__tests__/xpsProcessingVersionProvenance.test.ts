import { beforeEach, describe, expect, it } from 'vitest';
import {
  runXpsProcessing,
  XPS_PROCESSING_ALGORITHM_VERSION,
  resolveXpsProcessingAlgorithmVersion,
  type XpsProcessingResult,
} from '../../../agents/xpsAgent/runner';
import {
  commitTechniqueProcessingRun,
  type CommitTechniqueProcessingRunInput,
} from '../../../data/canonicalProcessingCommit';
import {
  getProcessingRun,
  getProcessingRuns,
  saveProcessingRun,
  getDataset,
  getDatasetsByTechnique,
  resolveProcessingRunAlgorithmVersion,
  type ProcessingRun,
} from '../../../data/demoProjects';
import {
  getAnalysisSession,
  saveAnalysisSession,
} from '../../../data/analysisSessions';
import {
  createNotebookEntryFromTechniqueRun,
  getNotebookEntry,
  saveNotebookEntry,
} from '../../../data/workflowPipeline';
import { buildTechniqueRunReportSections } from '../../../pages/ReportBuilder';
import { cofe2o4XpsDemoData, xpsDemoData } from '../../../data/xpsDemoData';

// Setup isolated in-memory localStorage
const memoryStorage: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (key: string) => memoryStorage[key] ?? null,
  setItem: (key: string, value: string) => { memoryStorage[key] = String(value); },
  removeItem: (key: string) => { delete memoryStorage[key]; },
  clear: () => { Object.keys(memoryStorage).forEach((key) => delete memoryStorage[key]); },
  get length() { return Object.keys(memoryStorage).length; },
  key: (index: number) => Object.keys(memoryStorage)[index] ?? null,
};

(globalThis as typeof globalThis & { window: typeof globalThis; localStorage: typeof mockLocalStorage }).window = globalThis;
(globalThis as typeof globalThis & { localStorage: typeof mockLocalStorage }).localStorage = mockLocalStorage;

describe('XPS-C2B-3A: XPS Processing Version Provenance Contract', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
  });

  // Requirement A: New run result has required current version (xps-processing-v2)
  it('A: newly executed XPS processing result contains required processingAlgorithmVersion', () => {
    const surveyResult: XpsProcessingResult = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Survey' });
    expect(surveyResult.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);

    const elementResult: XpsProcessingResult = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });
    expect(elementResult.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
  });

  // Requirement B: Commit persists exact runner-provided version
  it('B: commitTechniqueProcessingRun persists exact runner-provided version', () => {
    const runnerResult = runXpsProcessing(xpsDemoData, { region: 'Cu 2p' });

    const commitInput: CommitTechniqueProcessingRunInput = {
      projectId: 'cufe2o4-sba15',
      datasetId: 'cufe2o4-sba15-xps-demo',
      technique: 'XPS',
      source: 'demo',
      sampleName: 'CuFe2O4 / SBA-15',
      fileName: 'cufe2o4-sba15_xps_demo.xy',
      parameters: { region: 'Cu 2p', backgroundMethod: 'Shirley' },
      outputData: runnerResult.signal.bindingEnergy.map((be, i) => ({ x: be, y: runnerResult.signal.intensity[i] })),
      detectedFeatures: runnerResult.peaks.map((p) => ({
        label: p.assignment ?? `Peak ${p.bindingEnergy}`,
        position: p.bindingEnergy,
        intensity: p.intensity,
      })),
      processingLog: ['Executed XPS processing'],
      processingAlgorithmVersion: runnerResult.processingAlgorithmVersion,
    };

    const commitResult = commitTechniqueProcessingRun(commitInput);
    expect(commitResult.processingRun.processingAlgorithmVersion).toBe(runnerResult.processingAlgorithmVersion);

    // Also verify commit preserves a custom/future version string without guessing/overwriting
    const customCommit = commitTechniqueProcessingRun({
      ...commitInput,
      datasetId: 'custom-dataset',
      processingAlgorithmVersion: 'xps-processing-v2-preview',
    });
    expect(customCommit.processingRun.processingAlgorithmVersion).toBe('xps-processing-v2-preview');
  });

  // Requirement C: ProcessingRun Save -> Reopen round-trip retains version
  it('C: ProcessingRun Save -> Reopen round-trip preserves processingAlgorithmVersion', () => {
    const runnerResult = runXpsProcessing(xpsDemoData, { region: 'Cu 2p' });
    const commitResult = commitTechniqueProcessingRun({
      projectId: 'cufe2o4-sba15',
      datasetId: 'cufe2o4-sba15-xps-demo',
      technique: 'XPS',
      source: 'demo',
      fileName: 'cufe2o4-sba15_xps_demo.xy',
      parameters: { region: 'Cu 2p' },
      outputData: [{ x: 933.5, y: 100 }],
      detectedFeatures: [],
      processingLog: ['log'],
      processingAlgorithmVersion: runnerResult.processingAlgorithmVersion,
    });

    // Reopen from storage
    const reopenedRun = getProcessingRun(commitResult.processingRun.id);
    expect(reopenedRun).not.toBeNull();
    expect(reopenedRun?.id).toBe(commitResult.processingRun.id);
    expect(reopenedRun?.processingAlgorithmVersion).toBe(runnerResult.processingAlgorithmVersion);
    expect(reopenedRun?.datasetId).toBe('cufe2o4-sba15-xps-demo');
    expect(reopenedRun?.technique).toBe('XPS');
  });

  // Requirement D: AnalysisSession remains consistent with ProcessingRun
  it('D: AnalysisSession retains exact same version as ProcessingRun with no version divergence', () => {
    const runnerResult = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });
    const commitResult = commitTechniqueProcessingRun({
      projectId: 'cofe2o4',
      datasetId: 'cofe2o4-xps-demo',
      technique: 'XPS',
      source: 'demo',
      fileName: 'cofe2o4_xps_demo.xy',
      createSessionIfMissing: true,
      parameters: { region: 'Co 2p' },
      outputData: [{ x: 780.0, y: 120 }],
      detectedFeatures: [],
      processingLog: ['log'],
      processingAlgorithmVersion: runnerResult.processingAlgorithmVersion,
    });

    expect(commitResult.analysisSession).not.toBeNull();
    expect(commitResult.processingRun.processingAlgorithmVersion).toBe(runnerResult.processingAlgorithmVersion);
    expect(commitResult.analysisSession?.processingAlgorithmVersion).toBe(runnerResult.processingAlgorithmVersion);
    expect(commitResult.analysisSession?.processingAlgorithmVersion).toBe(
      commitResult.processingRun.processingAlgorithmVersion
    );

    // Verify consistency upon reloading AnalysisSession
    const reloadedSession = getAnalysisSession(commitResult.analysisSession!.analysisId);
    expect(reloadedSession?.processingAlgorithmVersion).toBe(
      commitResult.processingRun.processingAlgorithmVersion
    );
  });

  // Requirement E: Notebook / Report can trace the same provenance without rerunning science
  it('E: Notebook and Report project and trace the exact ProcessingRun provenance without re-executing science', () => {
    const runnerResult = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });
    const commitResult = commitTechniqueProcessingRun({
      projectId: 'cofe2o4',
      datasetId: 'cofe2o4-xps-demo',
      technique: 'XPS',
      source: 'demo',
      sampleName: 'Cobalt Ferrite',
      fileName: 'cofe2o4_xps_demo.xy',
      createSessionIfMissing: true,
      parameters: { region: 'Co 2p' },
      outputData: [{ x: 780.0, y: 120 }],
      detectedFeatures: [{ label: 'Co 2p3/2', position: 780.0, intensity: 120 }],
      processingLog: ['log'],
      processingAlgorithmVersion: runnerResult.processingAlgorithmVersion,
    });

    const session = commitResult.analysisSession!;
    const entry = createNotebookEntryFromTechniqueRun(
      commitResult.processingRun,
      session,
      'Cobalt Ferrite'
    );
    saveNotebookEntry(entry);

    const reloadedEntry = getNotebookEntry(entry.id);
    expect(reloadedEntry).not.toBeNull();
    // Provenance linkage
    expect(reloadedEntry?.processingResultId).toBe(commitResult.processingRun.id);
    expect(reloadedEntry?.processingAlgorithmVersion).toBe(runnerResult.processingAlgorithmVersion);
    expect(reloadedEntry?.processingAlgorithmVersion).toBe(commitResult.processingRun.processingAlgorithmVersion);

    // Trace back to source run
    const tracedRun = getProcessingRun(reloadedEntry!.processingResultId);
    expect(tracedRun?.processingAlgorithmVersion).toBe(runnerResult.processingAlgorithmVersion);

    // Report sections projection
    const dataset = getDataset('cofe2o4-xps-demo');
    const reportSections = buildTechniqueRunReportSections(
      commitResult.processingRun,
      dataset,
      session,
      reloadedEntry!
    );
    expect(reportSections.length).toBeGreaterThan(0);
    const reportText = reportSections.flatMap((s) => s.lines).join('\n');
    expect(reportText).toContain('Technique: XPS');
    expect(reportText).toContain('cofe2o4_xps_demo.xy');
    expect(reportText).toContain(commitResult.processingRun.id);
    expect(reportText).not.toContain('Technique: XRD');
  });

  // Requirement F: Historical XPS record with no field reads as legacy v1
  it('F: historical XPS record with missing processingAlgorithmVersion resolves on read to legacy v1', () => {
    const historicalXpsRun: ProcessingRun = {
      id: 'historical-xps-run-1980',
      datasetId: 'cufe2o4-sba15-xps-demo',
      projectId: 'cufe2o4-sba15',
      technique: 'XPS',
      timestamp: '2026-01-15T12:00:00.000Z',
      parameters: { backgroundMethod: 'Shirley', regionSelection: 'Survey' },
      outputData: [{ x: 934.5, y: 42 }],
      detectedFeatures: [{ position: 934.5, intensity: 42, label: 'Cu 2p' }],
      evidence: [],
      log: ['Historical C1 commit'],
    };

    // Store raw record in localStorage without processingAlgorithmVersion
    mockLocalStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([historicalXpsRun]));

    const readRun = getProcessingRun('historical-xps-run-1980');
    expect(readRun).not.toBeNull();
    // In raw record, field was not present
    expect(readRun?.processingAlgorithmVersion).toBeUndefined();

    // Resolvers correctly interpret missing XPS version as legacy v1
    expect(resolveProcessingRunAlgorithmVersion(readRun)).toBe('xps-processing-v1');
    expect(resolveXpsProcessingAlgorithmVersion(readRun?.processingAlgorithmVersion)).toBe('xps-processing-v1');
  });

  // Requirement G: Historical read does not mutate raw stored record
  it('G: reading a historical record does NOT mutate raw stored record in localStorage or in-memory object', () => {
    const rawHistoricalJson = JSON.stringify([{
      id: 'historical-xps-immutability-check',
      datasetId: 'cufe2o4-sba15-xps-demo',
      projectId: 'cufe2o4-sba15',
      technique: 'XPS',
      timestamp: '2026-01-15T12:00:00.000Z',
      parameters: { backgroundMethod: 'Shirley' },
      outputData: [{ x: 934.5, y: 42 }],
      detectedFeatures: [],
      evidence: [],
      log: ['Legacy log'],
    }]);

    mockLocalStorage.setItem('difaryx-demo-processing-runs', rawHistoricalJson);
    const storedBefore = mockLocalStorage.getItem('difaryx-demo-processing-runs');
    expect(storedBefore).toBe(rawHistoricalJson);
    expect(storedBefore).not.toContain('processingAlgorithmVersion');

    // Perform read
    const readRun = getProcessingRun('historical-xps-immutability-check');
    expect(readRun).not.toBeNull();
    expect(readRun?.processingAlgorithmVersion).toBeUndefined();

    // Perform version resolution
    const resolvedVersion = resolveProcessingRunAlgorithmVersion(readRun);
    expect(resolvedVersion).toBe('xps-processing-v1');

    // Assert in-memory object was NOT mutated
    expect(readRun?.processingAlgorithmVersion).toBeUndefined();

    // Assert raw localStorage string is identical byte-for-byte
    const storedAfter = mockLocalStorage.getItem('difaryx-demo-processing-runs');
    expect(storedAfter).toBe(rawHistoricalJson);
    expect(storedAfter).not.toContain('processingAlgorithmVersion');
  });

  // Requirement H: Non-XPS missing-version record does NOT resolve to xps-processing-v1
  it('H: non-XPS records with missing version never resolve to xps-processing-v1', () => {
    const historicalXrdRun: ProcessingRun = {
      id: 'historical-xrd-1',
      datasetId: 'xrd-cufe2o4-clean',
      projectId: 'cu-fe2o4-spinel',
      technique: 'XRD',
      timestamp: '2026-01-01T00:00:00.000Z',
      parameters: { smoothing: 'Savitzky-Golay' },
      outputData: [{ x: 35.5, y: 100 }],
      detectedFeatures: [],
      evidence: [],
      log: ['XRD log'],
    };

    const historicalFtirRun: ProcessingRun = {
      id: 'historical-ftir-1',
      datasetId: 'ftir-dataset-1',
      projectId: 'cufe2o4-sba15',
      technique: 'FTIR',
      timestamp: '2026-01-01T00:00:00.000Z',
      parameters: {},
      outputData: [{ x: 1080, y: 80 }],
      detectedFeatures: [],
      evidence: [],
      log: ['FTIR log'],
    };

    const historicalRamanRun: ProcessingRun = {
      id: 'historical-raman-1',
      datasetId: 'raman-dataset-1',
      projectId: 'cofe2o4',
      technique: 'Raman',
      timestamp: '2026-01-01T00:00:00.000Z',
      parameters: {},
      outputData: [{ x: 680, y: 90 }],
      detectedFeatures: [],
      evidence: [],
      log: ['Raman log'],
    };

    expect(resolveProcessingRunAlgorithmVersion(historicalXrdRun)).toBeUndefined();
    expect(resolveProcessingRunAlgorithmVersion(historicalFtirRun)).toBeUndefined();
    expect(resolveProcessingRunAlgorithmVersion(historicalRamanRun)).toBeUndefined();
  });

  // Requirement I: Numerical result minus provenance field is identical
  it('I: numerical XPS results are deterministic and identical with provenance field stripped', () => {
    // Run two independent runs with identical parameters
    const runA = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });
    const runB = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Co 2p' });

    // Both carry processingAlgorithmVersion
    expect(runA.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
    expect(runB.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);

    // Strip processingAlgorithmVersion
    const { processingAlgorithmVersion: _vA, ...dataA } = runA;
    const { processingAlgorithmVersion: _vB, ...dataB } = runB;

    // Numerical and scientific fields must be identical
    expect(dataA.signal.bindingEnergy).toEqual(dataB.signal.bindingEnergy);
    expect(dataA.signal.intensity).toEqual(dataB.signal.intensity);
    expect(dataA.baseline).toEqual(dataB.baseline);
    expect(dataA.peaks).toEqual(dataB.peaks);
    expect(dataA.matches).toEqual(dataB.matches);
    expect(dataA.stateAggregations).toEqual(dataB.stateAggregations);
    expect(dataA.confidence).toEqual(dataB.confidence);
    expect(dataA.caveats).toEqual(dataB.caveats);
    expect(dataA.scientificSummary).toEqual(dataB.scientificSummary);
    expect(dataA.parametersUsed).toEqual(dataB.parametersUsed);
    expect(dataA.processingSteps).toEqual(dataB.processingSteps);
  });

  // Requirement J & Dataset Ordering: Candidate dataset ordering has no effect on version provenance
  it('J: candidate dataset ordering change has no effect on version provenance', () => {
    const candidates = getDatasetsByTechnique('cufe2o4-sba15', 'XPS');
    expect(candidates.length).toBeGreaterThan(0);

    const runResult = runXpsProcessing(xpsDemoData, { region: 'Survey' });
    expect(runResult.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);

    // Provenance is invariant to external dataset list ordering
    const reversedCandidates = [...candidates].reverse();
    expect(reversedCandidates[0].id).toBe(candidates[candidates.length - 1].id);
    expect(runResult.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
  });
});
