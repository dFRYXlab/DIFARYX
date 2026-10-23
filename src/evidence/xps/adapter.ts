/**
 * XPS Evidence Adapter — Transport Boundary
 * Maps XpsProcessingResult into UniversalEvidenceNode[] preserving exact provenance.
 */

import type { XpsProcessingResult } from '../../agents/xpsAgent/runner.js';
import type { UniversalEvidenceNode } from '../../types/universalEvidence.js';

export interface XpsEvidenceProvenanceInput {
  datasetId: string;
  sampleName?: string;
  requestedBackgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  effectiveBackgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  backgroundConverged?: boolean;
  backgroundIterations?: number;
  backgroundStatus?: 'CONVERGED' | 'DEGRADED_FALLBACK';
  fallbackReason?: string;
}

export function computeAuthorityCeiling(provenance: XpsEvidenceProvenanceInput): {
  authorityCeiling: 'VERIFIED' | 'BOUNDED' | 'VALIDATION_BLOCKED' | 'UNAVAILABLE';
  authorityReason?: string;
} {
  // If background method did not converge and fell back to Linear, evidence is BOUNDED
  if (provenance.backgroundStatus === 'DEGRADED_FALLBACK' &&
      provenance.fallbackReason === 'SHIRLEY_NON_CONVERGENCE') {
    return {
      authorityCeiling: 'BOUNDED',
      authorityReason: 'Shirley background did not converge; Linear fallback used for peak detection',
    };
  }

  // Explicit None method: no background subtraction, evidence is BOUNDED (cannot validate background quality)
  if (provenance.effectiveBackgroundMethod === 'None') {
    return {
      authorityCeiling: 'BOUNDED',
      authorityReason: 'No background subtraction applied (method: None); background quality cannot be validated',
    };
  }

  // Explicit converged Shirley or direct Linear with provenance present: VERIFIED
  if (provenance.backgroundStatus === 'CONVERGED' &&
      (provenance.effectiveBackgroundMethod === 'Shirley' || provenance.effectiveBackgroundMethod === 'Linear') &&
      provenance.backgroundConverged === true) {
    return {
      authorityCeiling: 'VERIFIED',
      authorityReason: undefined,
    };
  }

  // FAIL CLOSED: Historical v2 runs missing execution provenance, or incomplete provenance
  // Absence of provenance MUST NOT be interpreted as positive evidence of successful convergence
  return {
    authorityCeiling: 'BOUNDED',
    authorityReason: 'Historical run or missing background execution provenance; authority degraded to BOUNDED',
  };
}

export function adaptXpsEvidence(
  result: XpsProcessingResult,
  provenance: XpsEvidenceProvenanceInput,
): UniversalEvidenceNode[] {
  if (!result || !Array.isArray(result.matches)) return [];
  const nowIso = new Date().toISOString();

  const { authorityCeiling, authorityReason } = computeAuthorityCeiling(provenance);

  return result.matches.map((match, idx) => {
    const confLevel = match.confidence > 0.8 ? 'high' : match.confidence > 0.5 ? 'medium' : 'low';
    return {
      id: `xps-cand-${idx + 1}`,
      technique: 'XPS',
      primaryAxis: match.observedBE ?? match.referenceBE ?? 0,
      primaryAxisUnit: 'eV',
      value: match.confidence,
      valueUnit: 'confidence_score',
      label: match.oxidationState,
      concept: 'oxidation_state',
      role: 'primary',
      confidence: confLevel,
      provenance: {
        datasetId: provenance.datasetId,
        sampleName: provenance.sampleName,
        createdAt: nowIso,
        dbSource: match.dbSource,
        sourceId: match.sourceId,
        sourceDoi: match.sourceDoi,
        matchSource: match.matchSource ?? match.dbSource,
        formula: match.formula,
        summary: match.summary,
        tolerance: match.tolerance,
        rawConfidence: match.rawConfidence ?? match.confidence,
        authorityCeiling,
        authorityReason,
      },
    };
  });
}
