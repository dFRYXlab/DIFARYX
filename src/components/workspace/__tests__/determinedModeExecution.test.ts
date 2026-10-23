/**
 * determinedModeExecution.test.ts
 *
 * Test suite for DIFARYX Determined Mode Canonical Execution and Persistence.
 * Verifies the core architectural principle:
 *   "One Scientific Execution -> One Canonical Commit"
 * across all four analytical techniques (XRD, XPS, FTIR, Raman).
 *
 * Tests:
 * 1. Boundary constraints per DIFARYX Scientific Operating Guide (getTechniqueLimitations).
 * 2. Canonical commit synchronization across ProcessingRun, Evidence, and AnalysisSession for demo runs.
 * 3. Canonical commit synchronization for user-uploaded runs (including UploadedSignalRun).
 * 4. Deterministic scientific execution (XRD, XPS, FTIR, Raman runners produce real empirical data).
 * 5. End-to-end execution-to-persistence pipeline trace.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  commitTechniqueProcessingRun,
  getTechniqueLimitations,
} from '../../../data/canonicalProcessingCommit';
import {
  getProcessingRuns,
  getSavedEvidence,
  getDatasetsByTechnique,
  type SpectrumPoint,
} from '../../../data/demoProjects';
import { demoDatasetToXpsDataset } from '../../../utils/techniqueDatasetAdapters';
import {
  getAnalysisSessions,
  saveAnalysisSession,
  type AnalysisSession,
} from '../../../data/analysisSessions';
import {
  readUploadedSignalRuns,
  saveUploadedSignalRun,
  getUploadedRunById,
  type UploadedSignalRun,
} from '../../../data/uploadedSignalRuns';
import { runXrdPhaseIdentificationAgent } from '../../../agents/xrdAgent/runner';
import { runXpsProcessing } from '../../../agents/xpsAgent/runner';
import { runFtirProcessing } from '../../../agents/ftirAgent/runner';
import { runRamanProcessing } from '../../../agents/ramanAgent/runner';
import type { XpsDataset } from '../../../data/xpsDemoData';
import type { FtirDataset } from '../../../data/ftirDemoData';
import type { RamanDataset } from '../../../data/ramanDemoData';

// Setup in-memory localStorage for Node test runner
const memoryStorage: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (key: string) => memoryStorage[key] ?? null,
  setItem: (key: string, value: string) => {
    memoryStorage[key] = String(value);
  },
  removeItem: (key: string) => {
    delete memoryStorage[key];
  },
  clear: () => {
    Object.keys(memoryStorage).forEach((k) => delete memoryStorage[k]);
  },
  get length() {
    return Object.keys(memoryStorage).length;
  },
  key: (idx: number) => Object.keys(memoryStorage)[idx] ?? null,
};

(globalThis as any).window = globalThis;
(globalThis as any).localStorage = mockLocalStorage;

describe('Determined Mode Canonical Execution & Persistence', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
  });

  // --------------------------------------------------------------------------
  // 1. Scientific Technique Boundary Constraints
  // --------------------------------------------------------------------------
  describe('DETERMINED-A: Technique Boundary Constraints', () => {
    it('enforces non-overclaiming limitation for XRD', () => {
      const limit = getTechniqueLimitations('XRD');
      expect(limit).toContain('Crystallographic evidence');
      expect(limit).toContain('does not independently confirm phase purity');
    });

    it('enforces surface-specific boundary for XPS', () => {
      const limit = getTechniqueLimitations('XPS');
      expect(limit).toContain('Surface-specific');
      expect(limit).toContain('does not determine bulk composition');
    });

    it('enforces functional-group boundary for FTIR', () => {
      const limit = getTechniqueLimitations('FTIR');
      expect(limit).toContain('Bonding and functional group evidence');
      expect(limit).toContain('does not independently determine crystal structure');
    });

    it('enforces vibrational local-symmetry boundary for Raman', () => {
      const limit = getTechniqueLimitations('Raman');
      expect(limit).toContain('Vibrational fingerprint');
      expect(limit).toContain('does not replace crystallographic phase validation');
    });
  });

  // --------------------------------------------------------------------------
  // 2. Demo Run Canonical Commit
  // --------------------------------------------------------------------------
  describe('DETERMINED-B: Demo Run Canonical Commit', () => {
    it('persists a below-threshold XRD candidate as inconclusive rather than supported', () => {
      const commitResult = commitTechniqueProcessingRun({
        projectId: 'cu-fe2o4-spinel',
        sessionId: 'ANL-test-inconclusive-xrd',
        datasetId: 'test-inconclusive-xrd-dataset',
        technique: 'XRD',
        source: 'demo',
        fileName: 'test-inconclusive.xy',
        parameters: { wavelength: 1.5406 },
        outputData: [{ x: 35.5, y: 1 }],
        detectedFeatures: [],
        matchResult: {
          phase: 'Copper Ferrite (Cubic)',
          claimStatus: 'inconclusive',
          matchedPeaks: 7,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'Below-threshold reference candidate.',
        },
        processingLog: ['Below-threshold reference candidate.'],
      });

      expect(commitResult.evidence[0]?.claim).toContain('assignment remains inconclusive');
      expect(commitResult.evidence[0]?.claim).not.toContain('evidence supports');
    });

    it('commits XRD demo processing run across ProcessingRun, Evidence, and AnalysisSession', () => {
      // Pre-seed an analysis session for ANL-2024-000123
      const initialSessions = getAnalysisSessions();
      expect(initialSessions.length).toBeGreaterThan(0);

      const targetSessionId = 'ANL-2024-000123';
      const outputData: SpectrumPoint[] = [
        { x: 20.0, y: 15.2 },
        { x: 30.1, y: 45.8 },
        { x: 35.5, y: 100.0 },
      ];

      const commitResult = commitTechniqueProcessingRun({
        projectId: 'cufe2o4-sba15',
        sessionId: targetSessionId,
        datasetId: 'cufe2o4_xrd_raw',
        technique: 'XRD',
        source: 'demo',
        fileName: 'CuFe2O4_SBA15_XRD_001.xy',
        parameters: {
          wavelength: 1.5406,
          smoothingWindow: 7,
          minProminence: 0.05,
        },
        outputData,
        detectedFeatures: [
          {
            id: 'xrd-feat-1',
            label: 'Spinel (311)',
            position: 35.48,
            intensity: 100,
            relativeIntensity: 100,
            fwhm: 0.32,
            assignment: 'CuFe2O4 (311)',
            confidence: 0.94,
          },
          {
            id: 'xrd-feat-2',
            label: 'Spinel (400)',
            position: 43.15,
            intensity: 48.2,
            relativeIntensity: 48.2,
            fwhm: 0.38,
            assignment: 'CuFe2O4 (400)',
            confidence: 0.88,
          },
        ],
        matchResult: {
          phase: 'CuFe2O4 (Spinel)',
          claimStatus: 'strongly_supported',
          matchedPeaks: 2,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'XRD match supports phase assignment; validation required for purity confirmation.',
        },
        processingLog: ['Applied baseline correction', 'Detected 2 peaks', 'Matched reference phase'],
      });

      // 1. Verify ProcessingRun
      expect(commitResult.processingRun).toBeDefined();
      expect(commitResult.processingRun.datasetId).toBe('cufe2o4_xrd_raw');
      expect(commitResult.processingRun.technique).toBe('XRD');
      expect(commitResult.processingRun.detectedFeatures.length).toBe(2);

      const persistedRuns = getProcessingRuns();
      expect(persistedRuns.some((r) => r.id === commitResult.processingRun.id)).toBe(true);

      // 2. Verify Evidence
      expect(commitResult.evidence.length).toBeGreaterThanOrEqual(1);
      const primaryEvidence = commitResult.evidence.find((e) => e.evidenceRole === 'primary');
      expect(primaryEvidence?.claim).toContain('XRD evidence supports CuFe2O4 (Spinel)');

      const persistedEvidence = getSavedEvidence();
      expect(persistedEvidence.some((e) => e.id === primaryEvidence?.id)).toBe(true);

      // 3. Verify AnalysisSession
      expect(commitResult.analysisSession).not.toBeNull();
      expect(commitResult.analysisSession?.analysisId).toBe(targetSessionId);
      expect(commitResult.analysisSession?.extractedFeatures.length).toBe(2);
      expect(commitResult.analysisSession?.processingParameters.some((p) => p.id === 'wavelength')).toBe(true);
      expect(commitResult.analysisSession?.exportState.handoff).toBe('ready');

      // 4. Verify UploadedSignalRun was NOT touched for demo run
      expect(commitResult.uploadedRunUpdated).toBe(false);
    });

    it('commits XPS demo processing run with chemical state evidence', () => {
      const commitResult = commitTechniqueProcessingRun({
        projectId: 'nife2o4',
        sessionId: 'ANL-2024-000126',
        datasetId: 'nife2o4_xps_survey',
        technique: 'XPS',
        source: 'demo',
        fileName: 'surface_scan_001.csv',
        parameters: {
          energyShift: 0.2,
          backgroundMethod: 'Shirley',
        },
        outputData: [
          { x: 284.8, y: 1200 },
          { x: 710.5, y: 850 },
        ],
        detectedFeatures: [
          {
            id: 'xps-feat-1',
            label: 'Fe 2p3/2 Fe³⁺',
            position: 710.8,
            intensity: 850,
            assignment: 'Fe³⁺ octahedral',
            confidence: 0.91,
          },
        ],
        matchResult: {
          phase: 'Fe (Fe³⁺)',
          claimStatus: 'supported',
          matchedPeaks: 1,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'XPS evidence is surface-specific; bulk composition requires complementary verification.',
        },
        processingLog: ['Calibrated binding energy', 'Fitted Fe 2p envelope'],
      });

      expect(commitResult.processingRun.technique).toBe('XPS');
      expect(commitResult.evidence.some((e) => e.claim.includes('XPS evidence supports Fe (Fe³⁺)'))).toBe(true);
      expect(commitResult.analysisSession?.analysisId).toBe('ANL-2024-000126');
    });

    it('commits FTIR and Raman demo runs with vibrational evidence', () => {
      const ftirResult = commitTechniqueProcessingRun({
        projectId: 'demo-project',
        datasetId: 'demo_ftir_sample',
        technique: 'FTIR',
        source: 'demo',
        fileName: 'ftir_catalyst.csv',
        parameters: { baselineMethod: 'Rubberband' },
        outputData: [{ x: 3400, y: 0.45 }],
        detectedFeatures: [
          {
            id: 'ftir-feat-1',
            label: 'O-H stretch',
            position: 3420,
            intensity: 0.45,
            assignment: 'Surface hydroxyl',
            confidence: 0.89,
          },
        ],
        matchResult: {
          phase: 'Surface hydroxyl',
          claimStatus: 'supported',
          matchedPeaks: 1,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'FTIR provides bonding evidence; crystal structure requires validation.',
        },
        processingLog: ['Detected surface hydroxyl'],
      });

      expect(ftirResult.processingRun.technique).toBe('FTIR');
      const supportingFeat = ftirResult.evidence.find((e) => e.evidenceRole === 'supporting');
      expect(supportingFeat?.limitations).toContain('Bonding and functional group evidence');

      const ramanResult = commitTechniqueProcessingRun({
        projectId: 'cu-fe2o4-spinel',
        sessionId: 'ANL-2024-000125',
        datasetId: 'cufe2o4_spinel_raman',
        technique: 'Raman',
        source: 'demo',
        fileName: 'CuFe2O4_Spinel_raman_01.txt',
        parameters: { baselineMethod: 'Polynomial' },
        outputData: [{ x: 685, y: 920 }],
        detectedFeatures: [
          {
            id: 'raman-feat-1',
            label: 'A1g mode',
            position: 686.2,
            intensity: 920,
            assignment: 'A1g spinel ferrite',
            confidence: 0.95,
          },
        ],
        matchResult: {
          phase: 'A1g spinel ferrite',
          claimStatus: 'supported',
          matchedPeaks: 1,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'Raman vibrational modes provide local symmetry fingerprint; requires crystallographic validation.',
        },
        processingLog: ['Identified A1g mode'],
      });

      expect(ramanResult.processingRun.technique).toBe('Raman');
      expect(ramanResult.analysisSession?.analysisId).toBe('ANL-2024-000125');
    });
  });

  // --------------------------------------------------------------------------
  // 3. User-Uploaded Run Canonical Commit
  // --------------------------------------------------------------------------
  describe('DETERMINED-C: Uploaded Run Canonical Synchronization', () => {
    it('synchronizes UploadedSignalRun, ProcessingRun, Evidence, and AnalysisSession for uploaded file', () => {
      // 1. Seed an uploaded signal run
      const uploadedRunId = 'uploaded-xrd-user-123';
      const seededRun: UploadedSignalRun = {
        id: uploadedRunId,
        sourceType: 'uploaded',
        fileName: 'user_powder_sample.xy',
        technique: 'XRD',
        sampleIdentity: 'Sample-Z-300C',
        xAxisLabel: '2θ (°)',
        yAxisLabel: 'Intensity (counts)',
        points: [
          { x: 20, y: 100 },
          { x: 30, y: 350 },
          { x: 35.5, y: 980 },
        ],
        extractedFeatures: [],
        evidenceQuality: {
          state: 'ready',
          label: 'Ready',
          canInterpret: true,
          messages: [],
        },
        claimBoundary: [],
        lockedContext: {
          sampleIdentity: 'Sample-Z-300C',
          technique: 'XRD',
          sourceDataset: 'user_powder_sample.xy',
          xAxisLabel: '2θ (°)',
          yAxisLabel: 'Intensity (counts)',
          referenceScope: 'Inorganic Spinel',
          claimBoundary: 'Phase-only matching',
          confirmedAt: new Date().toISOString(),
        },
        createdAt: new Date().toISOString(),
      };
      saveUploadedSignalRun(seededRun);
      expect(readUploadedSignalRuns().length).toBe(1);

      // 2. Also create an AnalysisSession associated with this uploaded run
      const userSession: AnalysisSession = {
        analysisId: 'ANL-2024-999001',
        title: 'User Powder Sample XRD',
        technique: 'xrd',
        fileName: 'user_powder_sample.xy',
        fileType: '.xy',
        source: 'user_uploaded',
        uploadedRunId: uploadedRunId,
        owner: 'User',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedLabel: 'just now',
        origin: 'quick-analysis',
        status: 'processing',
        processingState: 'Raw uploaded',
        processingPipeline: [
          { id: 'import', label: 'Import File', status: 'completed' },
          { id: 'baseline', label: 'Baseline Correction', status: 'pending' },
          { id: 'smooth', label: 'Smoothing', status: 'pending' },
          { id: 'peak-detection', label: 'Peak Detection', status: 'pending' },
          { id: 'phase-identification', label: 'Phase Identification', status: 'pending' },
        ],
        processingParameters: [],
        qualityChecks: [],
        processingLog: [],
        graphData: {
          viewMode: 'processed',
          axisLabel: '2θ (°)',
          yLabel: 'Intensity (counts)',
          markers: [],
        },
        extractedFeatures: [],
        interpretation: {
          quick: [],
          evidenceContribution: '',
          confidence: '',
          validationImpact: '',
          qualityFlags: [],
          recommendedNextSteps: [],
        },
        notes: [],
        versions: [],
        exportState: {
          result: 'pending',
          report: 'pending',
          graph: 'pending',
          handoff: 'pending',
        },
      };
      saveAnalysisSession(userSession);

      // 3. Execute canonical commit for user-uploaded run
      const commitResult = commitTechniqueProcessingRun({
        projectId: 'user-workspace',
        sessionId: 'ANL-2024-999001',
        datasetId: uploadedRunId,
        technique: 'XRD',
        source: 'user_uploaded',
        sampleName: 'Sample-Z-300C',
        fileName: 'user_powder_sample.xy',
        uploadedRunId,
        parameters: {
          baselineMethod: 'Rolling Ball',
          wavelength: 1.5406,
        },
        outputData: seededRun.points,
        detectedFeatures: [
          {
            id: 'peak-user-1',
            label: 'Peak at 35.5°',
            position: 35.5,
            intensity: 980,
            relativeIntensity: 100,
            prominence: 850,
            fwhm: 0.28,
            assignment: 'Spinel (311)',
            confidence: 0.92,
          },
        ],
        matchResult: {
          phase: 'Magnetite (Fe3O4)',
          claimStatus: 'supported',
          matchedPeaks: 1,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'XRD match supports phase assignment; validation required for purity confirmation.',
        },
        processingLog: ['Processed user uploaded signal with 1 peak'],
      });

      // 4. Verify all 4 storage representations are updated
      expect(commitResult.uploadedRunUpdated).toBe(true);

      // A. UploadedSignalRun has extractedFeatures updated
      const updatedUploadedRun = getUploadedRunById(uploadedRunId);
      expect(updatedUploadedRun?.extractedFeatures.length).toBe(1);
      expect(updatedUploadedRun?.extractedFeatures[0].label).toBe('Peak at 35.5°');

      // B. ProcessingRun is recorded
      expect(commitResult.processingRun.datasetId).toBe(uploadedRunId);
      expect(commitResult.processingRun.parameters.wavelength).toBe(1.5406);

      // C. Evidence is created
      expect(commitResult.evidence.length).toBeGreaterThan(0);
      expect(commitResult.evidence[0].datasetId).toBe(uploadedRunId);

      // D. AnalysisSession has completed pipeline steps and ready handoff
      expect(commitResult.analysisSession?.analysisId).toBe('ANL-2024-999001');
      expect(commitResult.analysisSession?.processingPipeline.find((p) => p.id === 'peak-detection')?.status).toBe('completed');
      expect(commitResult.analysisSession?.exportState.handoff).toBe('ready');
      expect(commitResult.analysisSession?.graphData.markers.length).toBe(1);
    });
  });

  // --------------------------------------------------------------------------
  // 4. Deterministic Scientific Runners Execution
  // --------------------------------------------------------------------------
  describe('DETERMINED-D: Deterministic Scientific Runners Execution', () => {
    it('executes real XRD runner deterministically without fabrication', () => {
      // Simulate raw 2theta vs intensity spectrum with clear peaks at 30.1 and 35.5
      const points: Array<{ x: number; y: number; twoTheta: number; intensity: number }> = [];
      for (let t = 20; t <= 60; t += 0.2) {
        const x = Math.round(t * 10) / 10;
        let y = 50 + Math.random() * 5; // background noise
        if (Math.abs(x - 30.1) < 0.4) y += 400; // Peak 1
        if (Math.abs(x - 35.5) < 0.5) y += 900; // Primary Spinel Peak
        points.push({ x, y, twoTheta: x, intensity: y });
      }

      const xrdResult = runXrdPhaseIdentificationAgent({
        datasetId: 'test_xrd_eval',
        sampleName: 'Spinel Synthetic',
        sourceLabel: 'test_xrd.xy',
        dataPoints: points,
      }, {
        wavelength: 1.5406,
        minProminence: 0.1,
      });

      expect(xrdResult.validation.ok).toBe(true);
      expect(xrdResult.preprocessedData.length).toBe(points.length);
      expect(xrdResult.detectedPeaks.length).toBeGreaterThanOrEqual(1);

      const primaryPeak = xrdResult.detectedPeaks.find((p) => Math.abs(p.position - 35.5) < 0.5);
      expect(primaryPeak).toBeDefined();
      expect(primaryPeak?.dSpacing).toBeGreaterThan(0);
    });

    it('does not promote a single amorphous halo over the multi-reflection CuFe2O4 candidate', () => {
      const demoXrd = getDatasetsByTechnique('cu-fe2o4-spinel', 'XRD')[0];
      expect(demoXrd?.id).toBe('cu-fe2o4-spinel-xrd-demo');

      const result = runXrdPhaseIdentificationAgent({
        datasetId: demoXrd.id,
        sampleName: demoXrd.sampleName,
        sourceLabel: demoXrd.fileName,
        dataPoints: demoXrd.dataPoints,
      }, {
        wavelengthAngstrom: 1.5406,
        baselineRadius: 1_000_000,
        baselineFraction: 0.19285714,
        smoothingRadius: 3,
        minProminence: 0.08,
        minDistance: 0.2,
        minHeight: 0.12,
      });

      expect(result.candidates[0]?.phase.id).toBe('cufe2o4');
      expect(new Set(result.candidates[0]?.matches
        .filter((match) => match.observedPeak.classification === 'sharp')
        .map((match) => match.observedPeak.id)).size).toBeGreaterThanOrEqual(3);
      expect(result.candidates.some((candidate) => candidate.phase.id === 'sba15_amorphous_silica')).toBe(false);
      expect(result.candidates[0]?.score).toBeLessThan(0.65);
      expect(result.interpretation.decision).toContain('No confident phase claim');
      expect(result.executionLog.find((entry) => entry.step === 'search_phase_database')?.summary)
        .toContain('at least 3 distinct matched sharp reflections');
    });

    it('executes real XPS runner deterministically without fabrication', () => {
      const demoXps = getDatasetsByTechnique('cufe2o4-sba15', 'XPS')[0];
      expect(demoXps).toBeDefined();

      const xpsDataset = demoDatasetToXpsDataset(demoXps);
      expect(xpsDataset.signal.bindingEnergy.length).toBeGreaterThan(0);

      const xpsResult = runXpsProcessing(xpsDataset, {
        region: 'Cu 2p',
        peakProminence: 0.05,
        energyShift: 0,
      });

      expect(xpsResult.signal.bindingEnergy.length).toBeGreaterThan(0);
      expect(xpsResult.peaks.length).toBeGreaterThanOrEqual(1);
      expect(xpsResult.matches.length).toBeGreaterThanOrEqual(1);
      expect(xpsResult.processingSteps.length).toBeGreaterThan(0);
    });

    it('executes real FTIR runner deterministically without fabrication', () => {
      const wavenumbers: number[] = [];
      const absorbances: number[] = [];
      for (let wn = 400; wn <= 4000; wn += 10) {
        wavenumbers.push(wn);
        let abs = 0.05;
        if (Math.abs(wn - 3400) < 100) abs += 0.6; // Hydroxyl band
        if (Math.abs(wn - 1640) < 40) abs += 0.3;  // Water band
        absorbances.push(abs);
      }

      const ftirDataset: FtirDataset = {
        id: 'test_ftir_dataset',
        name: 'Catalyst Surface IR',
        technique: 'FTIR',
        sampleName: 'Alumina Support',
        signal: {
          wavenumber: wavenumbers,
          absorbance: absorbances,
        },
        baseline: [],
        bands: [],
        metadata: {
          resolution: 4,
          scans: 32,
          mode: 'ATR',
          date: new Date().toISOString(),
        },
      };

      const ftirResult = runFtirProcessing(ftirDataset, {
        baselineMethod: 'Rubberband',
        bandProminence: 0.1,
      });

      expect(ftirResult.signal.wavenumber.length).toBe(wavenumbers.length);
      expect(ftirResult.bands.length).toBeGreaterThanOrEqual(1);
      expect(ftirResult.matches.length).toBeGreaterThanOrEqual(1);
      expect(ftirResult.matches[0].referenceRange.functionalGroup).toBeDefined();
    });

    it('executes real Raman runner deterministically without fabrication', () => {
      const shifts: number[] = [];
      const intensities: number[] = [];
      for (let s = 100; s <= 1000; s += 2) {
        shifts.push(s);
        let val = 100;
        if (Math.abs(s - 685) < 10) val += 1200; // Spinel A1g peak
        intensities.push(val);
      }

      const ramanDataset: RamanDataset = {
        id: 'test_raman_dataset',
        name: 'Spinel Raman',
        technique: 'RAMAN',
        sampleName: 'Spinel Ferrite',
        signal: {
          ramanShift: shifts,
          intensity: intensities,
        },
        baseline: [],
        peaks: [],
        metadata: {
          laserWavelength: 532,
          power: 10,
          integrationTime: 10,
          accumulations: 3,
          date: new Date().toISOString(),
        },
      };

      // Linear previously fell through to a cubic polynomial; do not silently substitute.
      expect(() => runRamanProcessing(ramanDataset, { baselineMethod: 'Linear' })).toThrow('UNSUPPORTED_BASELINE_METHOD');
      const ramanResult = runRamanProcessing(ramanDataset, {
        baselineMethod: 'Polynomial',
        smoothingMethod: 'Savitzky-Golay',
        peakProminence: 0.1,
      });

      expect(ramanResult.signal.ramanShift.length).toBe(shifts.length);
      expect(ramanResult.peaks.length).toBeGreaterThanOrEqual(1);
      expect(ramanResult.matches.length).toBeGreaterThanOrEqual(1);
      expect(ramanResult.matches[0].referenceMode.modeName).toBeDefined();
    });
  });

  // --------------------------------------------------------------------------
  // 5. End-to-End Execution to Canonical Commit Trace
  // --------------------------------------------------------------------------
  describe('DETERMINED-E: End-to-End Execution to Canonical Commit Trace', () => {
    it('executes Raman runner and seamlessly commits to ProcessingRun, Evidence, and AnalysisSession', () => {
      const shifts: number[] = [];
      const intensities: number[] = [];
      for (let s = 200; s <= 800; s += 2) {
        shifts.push(s);
        let val = 80;
        if (Math.abs(s - 685) < 8) val += 950;
        intensities.push(val);
      }

      const ramanDataset: RamanDataset = {
        id: 'cufe2o4_spinel_raman',
        name: 'CuFe2O4 Raman',
        technique: 'RAMAN',
        sampleName: 'CuFe2O4 Spinel',
        signal: {
          ramanShift: shifts,
          intensity: intensities,
        },
        baseline: [],
        peaks: [],
        metadata: {
          laserWavelength: 532,
          power: 10,
          integrationTime: 10,
          accumulations: 3,
          date: new Date().toISOString(),
        },
      };

      // Step 1: Deterministic Runner
      const ramanResult = runRamanProcessing(ramanDataset, {
        baselineMethod: 'Polynomial',
        smoothingMethod: 'Savitzky-Golay',
        peakProminence: 0.08,
      });

      // Step 2: Canonical Commit
      const commit = commitTechniqueProcessingRun({
        projectId: 'cu-fe2o4-spinel',
        sessionId: 'ANL-2024-000125',
        datasetId: 'cufe2o4_spinel_raman',
        technique: 'Raman',
        source: 'demo',
        fileName: 'CuFe2O4_Spinel_raman_01.txt',
        parameters: ramanResult.parametersUsed,
        processingAlgorithmVersion: ramanResult.processingAlgorithmVersion,
        outputData: ramanResult.signal.ramanShift.map((shift, i) => ({
          x: shift,
          y: ramanResult.signal.intensity[i],
        })),
        detectedFeatures: ramanResult.peaks.map((p, i) => ({
          id: p.id ?? `raman-peak-${i}`,
          label: p.assignment ? `${p.assignment} (${p.ramanShift.toFixed(0)} cm⁻¹)` : `Peak at ${p.ramanShift.toFixed(1)} cm⁻¹`,
          position: p.ramanShift,
          intensity: p.intensity,
          prominence: p.prominence,
          fwhm: p.fwhm,
          assignment: p.assignment,
          confidence: ramanResult.matches.find((m) => m.observedPeak.id === p.id)?.overallScore,
        })),
        matchResult: ramanResult.matches[0]
          ? {
              phase: ramanResult.matches[0].referenceMode.modeName,
              claimStatus: 'supported',
              matchedPeaks: ramanResult.matches.length,
              missingPeaks: [],
              unexplainedPeaks: [],
              caveat: getTechniqueLimitations('Raman'),
            }
          : undefined,
        processingLog: ['Executed real deterministic Raman runner', 'Extracted modes'],
      });

      // Step 3: Verification
      expect(commit.processingRun.outputData.length).toBe(shifts.length);
      expect(commit.processingRun.detectedFeatures.length).toBe(ramanResult.peaks.length);
      expect(commit.evidence.length).toBeGreaterThan(0);
      expect(commit.analysisSession?.analysisId).toBe('ANL-2024-000125');
      expect(commit.analysisSession?.exportState.handoff).toBe('ready');
    });
  });
});
