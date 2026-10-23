/**
 * XPS-C2B-3B: Authority First-Hop and Provenance Round-Trip Tests
 *
 * Verifies:
 * 1. Shirley non-convergence -> Linear fallback produces BOUNDED authority evidence
 * 2. Converged Shirley produces VERIFIED authority evidence
 * 3. Provenance fields survive run -> commit -> persistence -> reopen
 * 4. Claim propagation caps at BOUNDED for fallback evidence
 * 5. None background method produces BOUNDED authority
 * 6. Historical v2 missing provenance fails closed to BOUNDED
 */

import { describe, expect, it } from 'vitest';
import { runXpsProcessing, XPS_PROCESSING_ALGORITHM_VERSION } from '../../agents/xpsAgent/runner';
import { adaptXpsEvidence, computeAuthorityCeiling, type XpsEvidenceProvenanceInput } from '../xps/adapter';
import { commitTechniqueProcessingRun, type CommitTechniqueProcessingRunInput } from '../../data/canonicalProcessingCommit';
import { getProcessingRun, resolveProcessingRunAlgorithmVersion } from '../../data/demoProjects';
import { cofe2o4XpsDemoData } from '../../data/xpsDemoData';
import { convertToXpsProcessingParams } from '../../utils/xpsParameterAdapter';

describe('XPS-C2B-3B: Authority First-Hop and Provenance', () => {
  describe('computeAuthorityCeiling', () => {
    it('returns BOUNDED for Shirley non-convergence with SHIRLEY_NON_CONVERGENCE fallback', () => {
      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Shirley',
        effectiveBackgroundMethod: 'Linear',
        backgroundConverged: false,
        backgroundIterations: 50,
        backgroundStatus: 'DEGRADED_FALLBACK',
        fallbackReason: 'SHIRLEY_NON_CONVERGENCE',
      };

      const result = computeAuthorityCeiling(provenance);
      expect(result.authorityCeiling).toBe('BOUNDED');
      expect(result.authorityReason).toContain('Shirley background did not converge');
    });

    it('returns VERIFIED for converged Shirley', () => {
      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Shirley',
        effectiveBackgroundMethod: 'Shirley',
        backgroundConverged: true,
        backgroundIterations: 10,
        backgroundStatus: 'CONVERGED',
        fallbackReason: undefined,
      };

      const result = computeAuthorityCeiling(provenance);
      expect(result.authorityCeiling).toBe('VERIFIED');
      expect(result.authorityReason).toBeUndefined();
    });

    it('returns VERIFIED for direct Linear', () => {
      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Linear',
        effectiveBackgroundMethod: 'Linear',
        backgroundConverged: true,
        backgroundIterations: 1,
        backgroundStatus: 'CONVERGED',
        fallbackReason: undefined,
      };

      const result = computeAuthorityCeiling(provenance);
      expect(result.authorityCeiling).toBe('VERIFIED');
      expect(result.authorityReason).toBeUndefined();
    });

    it('returns BOUNDED for None background method', () => {
      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'None',
        effectiveBackgroundMethod: 'None',
        backgroundConverged: true,
        backgroundIterations: 0,
        backgroundStatus: 'CONVERGED',
        fallbackReason: undefined,
      };

      const result = computeAuthorityCeiling(provenance);
      expect(result.authorityCeiling).toBe('BOUNDED');
      expect(result.authorityReason).toContain('None');
    });

    it('FAIL CLOSED: historical v2 missing execution provenance -> BOUNDED (not VERIFIED)', () => {
      // Simulates historical v2 run without background execution provenance fields
      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        // All provenance fields undefined - simulating old v2 record
      };

      const result = computeAuthorityCeiling(provenance);
      expect(result.authorityCeiling).toBe('BOUNDED');
      expect(result.authorityReason).toContain('Historical run or missing');
    });

    it('FAIL CLOSED: incomplete provenance (only method) -> BOUNDED', () => {
      // Only requested/effective method present, but no convergence status
      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Shirley',
        effectiveBackgroundMethod: 'Shirley',
        // backgroundConverged, backgroundStatus, backgroundIterations all undefined
      };

      const result = computeAuthorityCeiling(provenance);
      expect(result.authorityCeiling).toBe('BOUNDED');
      expect(result.authorityReason).toContain('Historical run or missing');
    });
  });

  describe('adaptXpsEvidence authority propagation', () => {
    it('produces BOUNDED authority evidence for fallback result', () => {
      const mockResult = {
        peaks: [{
          id: 'peak-1',
          bindingEnergy: 933.3,
          intensity: 1000,
          fwhm: 1.5,
          assignment: 'Cu2+',
        }],
        matches: [{
          peakId: 'peak-1',
          observedBE: 933.3,
          referenceBE: 933.3,
          deltaBE: 0,
          element: 'Cu',
          oxidationState: 'Cu(II)',
          assignment: 'Cu2+',
          confidence: 0.9,
          dbSource: 'NIST',
          sourceId: 'SRD 20',
          sourceDoi: undefined,
          matchSource: 'NIST',
          formula: 'CuO',
          summary: 'Cu 2p3/2 Cu(II)',
          tolerance: 0.5,
          rawConfidence: 0.9,
        }],
      };

      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Shirley',
        effectiveBackgroundMethod: 'Linear',
        backgroundConverged: false,
        backgroundIterations: 50,
        backgroundStatus: 'DEGRADED_FALLBACK',
        fallbackReason: 'SHIRLEY_NON_CONVERGENCE',
      };

      const nodes = adaptXpsEvidence(mockResult as any, provenance);
      expect(nodes.length).toBe(1);
      expect(nodes[0].provenance?.authorityCeiling).toBe('BOUNDED');
      expect(nodes[0].provenance?.authorityReason).toContain('Shirley background did not converge');
    });

    it('produces VERIFIED authority evidence for converged result', () => {
      const mockResult = {
        peaks: [{
          id: 'peak-1',
          bindingEnergy: 933.3,
          intensity: 1000,
          fwhm: 1.5,
          assignment: 'Cu2+',
        }],
        matches: [{
          peakId: 'peak-1',
          observedBE: 933.3,
          referenceBE: 933.3,
          deltaBE: 0,
          element: 'Cu',
          oxidationState: 'Cu(II)',
          assignment: 'Cu2+',
          confidence: 0.9,
          dbSource: 'NIST',
          sourceId: 'SRD 20',
          sourceDoi: undefined,
          matchSource: 'NIST',
          formula: 'CuO',
          summary: 'Cu 2p3/2 Cu(II)',
          tolerance: 0.5,
          rawConfidence: 0.9,
        }],
      };

      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Shirley',
        effectiveBackgroundMethod: 'Shirley',
        backgroundConverged: true,
        backgroundIterations: 10,
        backgroundStatus: 'CONVERGED',
        fallbackReason: undefined,
      };

      const nodes = adaptXpsEvidence(mockResult as any, provenance);
      expect(nodes.length).toBe(1);
      expect(nodes[0].provenance?.authorityCeiling).toBe('VERIFIED');
      expect(nodes[0].provenance?.authorityReason).toBeUndefined();
    });

    it('successful matching does not upgrade fallback evidence to VERIFIED', () => {
      const mockResult = {
        peaks: [{
          id: 'peak-1',
          bindingEnergy: 933.3,
          intensity: 1000,
          fwhm: 1.5,
          assignment: 'Cu2+',
        }],
        matches: [{
          peakId: 'peak-1',
          observedBE: 933.3,
          referenceBE: 933.3,
          deltaBE: 0,
          element: 'Cu',
          oxidationState: 'Cu(II)',
          assignment: 'Cu2+',
          confidence: 0.99,
          dbSource: 'NIST',
          sourceId: 'SRD 20',
          sourceDoi: undefined,
          matchSource: 'NIST',
          formula: 'CuO',
          summary: 'Cu 2p3/2 Cu(II)',
          tolerance: 0.5,
          rawConfidence: 0.99,
        }],
      };

      const provenance: XpsEvidenceProvenanceInput = {
        datasetId: 'test-ds',
        sampleName: 'Test Sample',
        requestedBackgroundMethod: 'Shirley',
        effectiveBackgroundMethod: 'Linear',
        backgroundConverged: false,
        backgroundIterations: 50,
        backgroundStatus: 'DEGRADED_FALLBACK',
        fallbackReason: 'SHIRLEY_NON_CONVERGENCE',
      };

      const nodes = adaptXpsEvidence(mockResult as any, provenance);
      expect(nodes[0].provenance?.authorityCeiling).toBe('BOUNDED');
    });
  });

  describe('ProcessingRun provenance round-trip', () => {
    it('persists and restores background execution provenance fields', () => {
      const processingResult = runXpsProcessing(cofe2o4XpsDemoData, {
        region: 'Survey',
        backgroundMethod: 'Shirley',
        backgroundIterations: 50,
      });

      expect(processingResult.requestedBackgroundMethod).toBeDefined();
      expect(processingResult.effectiveBackgroundMethod).toBeDefined();
      expect(processingResult.backgroundConverged).toBeDefined();
      expect(processingResult.backgroundIterations).toBeDefined();
      expect(processingResult.backgroundStatus).toBeDefined();
      // fallbackReason is only defined when fallback occurs (DEGRADED_FALLBACK)
      if (processingResult.backgroundStatus === 'DEGRADED_FALLBACK') {
        expect(processingResult.fallbackReason).toBeDefined();
      }
      expect(processingResult.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);

      const commitInput: CommitTechniqueProcessingRunInput = {
        projectId: 'test-project',
        sessionId: 'test-session',
        datasetId: cofe2o4XpsDemoData.id,
        technique: 'XPS',
        source: 'demo',
        mode: 'demo',
        sampleName: cofe2o4XpsDemoData.sampleName,
        fileName: cofe2o4XpsDemoData.fileName,
        processingAlgorithmVersion: processingResult.processingAlgorithmVersion,
        parameters: {
          energyShift: 0,
          backgroundMethod: 'Shirley',
          backgroundIterations: 50,
          backgroundSmoothingFactor: 0.5,
          smoothingWindowSize: 5,
          surveyPeakNoiseMultiplier: 5.0,
          peakMinDistance: 0.5,
          peakModel: 'Gaussian',
          fittingTolerance: 1e-4,
          fittingMaxIterations: 100,
          bindingEnergyTolerance: 0.3,
          useIntensity: true,
          region: 'Survey',
        },
        outputData: processingResult.signal.bindingEnergy.map((be, i) => ({ x: be, y: processingResult.signal.intensity[i] })),
        detectedFeatures: processingResult.peaks.map((p, i) => ({
          id: p.id ? p.id : 'xps-peak-' + i,
          label: p.assignment ? p.assignment + ' (' + p.bindingEnergy.toFixed(1) + ' eV)' : 'Peak at ' + p.bindingEnergy.toFixed(1) + ' eV',
          position: p.bindingEnergy,
          intensity: p.intensity,
          relativeIntensity: p.intensity,
          prominence: p.intensity,
          fwhm: p.fwhm,
          assignment: p.assignment,
          confidence: processingResult.matches.find(m => m.peakId === p.id)?.confidence,
        })),
        matchResult: processingResult.matches[0] ? {
          phase: processingResult.matches[0].element + ' (' + processingResult.matches[0].oxidationState + ')',
          claimStatus: 'supported',
          matchedPeaks: processingResult.matches.length,
          missingPeaks: [],
          unexplainedPeaks: [],
          caveat: 'XPS evidence is surface-specific; bulk composition requires complementary verification.',
        } : undefined,
        processingLog: ['Test processing'],
        requestedBackgroundMethod: processingResult.requestedBackgroundMethod,
        effectiveBackgroundMethod: processingResult.effectiveBackgroundMethod,
        backgroundConverged: processingResult.backgroundConverged,
        backgroundIterations: processingResult.backgroundIterations,
        backgroundStatus: processingResult.backgroundStatus,
        fallbackReason: processingResult.fallbackReason,
      };

      const commitResult = commitTechniqueProcessingRun(commitInput);
      const runId = commitResult.processingRun.id;

      const retrievedRun = getProcessingRun(runId);
      expect(retrievedRun).not.toBeNull();
      expect(retrievedRun).toBeDefined();

      if (retrievedRun) {
        expect(retrievedRun.requestedBackgroundMethod).toBe(processingResult.requestedBackgroundMethod);
        expect(retrievedRun.effectiveBackgroundMethod).toBe(processingResult.effectiveBackgroundMethod);
        expect(retrievedRun.backgroundConverged).toBe(processingResult.backgroundConverged);
        expect(retrievedRun.backgroundIterations).toBe(processingResult.backgroundIterations);
        expect(retrievedRun.backgroundStatus).toBe(processingResult.backgroundStatus);
        if (processingResult.backgroundStatus === 'DEGRADED_FALLBACK') {
          expect(retrievedRun.fallbackReason).toBe(processingResult.fallbackReason);
        }
        expect(retrievedRun.processingAlgorithmVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);

        const resolvedVersion = resolveProcessingRunAlgorithmVersion(retrievedRun);
        expect(resolvedVersion).toBe(XPS_PROCESSING_ALGORITHM_VERSION);
      }
    });
  });

  describe('Historical compatibility', () => {
    it('reads historical v1 runs without provenance fields', () => {
      expect(resolveProcessingRunAlgorithmVersion({
        technique: 'XPS',
        processingAlgorithmVersion: undefined,
      })).toBe('xps-processing-v1');
    });

    it('reads old v2 runs without new provenance fields', () => {
      const oldV2Run = {
        id: 'old-run',
        datasetId: 'test-ds',
        projectId: 'test-project',
        technique: 'XPS',
        timestamp: new Date().toISOString(),
        parameters: {},
        outputData: [],
        detectedFeatures: [],
        evidence: [],
        log: [],
        processingAlgorithmVersion: 'xps-processing-v2',
      };

      const resolvedVersion = resolveProcessingRunAlgorithmVersion(oldV2Run);
      expect(resolvedVersion).toBe('xps-processing-v2');
    });
  });
});
