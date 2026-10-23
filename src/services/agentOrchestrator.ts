/**
 * Agent Orchestrator for DIFARYX Agent Mode P0.
 *
 * Central execution coordinator driving the XRD evidence-grounded vertical slice:
 * - Deterministic finite state machine: IDLE -> PLANNING -> INGESTING -> RUNNING_TOOL
 *   -> EVIDENCE_READY -> BOUNDING_CLAIMS -> IDENTIFYING_GAPS -> DECISION_READY -> COMPLETED / FAILED
 * - Purely milestone-driven: Zero wait() or setTimeout calls in scientific execution semantics
 * - Enforces authority propagation: Downstream claims capped at 'bounded'
 * - Invariant: Every claim MUST cite 1+ valid evidenceId; decision must cite claims/gaps
 */

import { runXrdPhaseIdentificationAgent, type XrdProcessingParams } from '../agents/xrdAgent/runner';
import type { XrdAgentInput } from '../agents/xrdAgent/types';
import { ClaimBoundaryService } from '../scientificReview/services/claimBoundaryService';
import { planObjective } from './objectivePlanner';
import { calculatePropagatedClaimCeiling } from './scientificAuthorityGate';
import { assertFtirEvidenceIntegrity } from './ftirEvidenceIntegrity';
import { assertRamanEvidenceIntegrity } from './ramanEvidenceIntegrity';
import type {
  AgentDecision,
  AgentExecutionState,
  AgentRunProvenance,
  AgentRunSession,
  EvidenceRecord,
  NextRecommendedAction,
  ScientificClaim,
  ToolExecutionRecord,
  ValidationGap,
} from '../types/canonicalScientificRun';

export interface OrchestrationCallbacks {
  onStateChange?: (state: AgentExecutionState, detail?: string) => void;
  onToolComplete?: (toolRecord: ToolExecutionRecord) => void;
}

export class ProvenanceIntegrityError extends Error {
  constructor(message: string) {
    super(`[ProvenanceIntegrityError] ${message}`);
    this.name = 'ProvenanceIntegrityError';
  }
}

/**
 * Enforces runtime structural provenance integrity across an AgentRunSession.
 * Invariants verified:
 * 1. Every ScientificClaim has >= 1 supportingEvidenceId
 * 2. Every supportingEvidenceId resolves to an EvidenceRecord in the same session
 * 3. Every decision justifyingClaimId resolves to an existing claim
 * 4. Every decision justifyingGapId resolves to an existing ValidationGap when gap IDs are supplied
 */
export function assertSessionProvenanceIntegrity(session: AgentRunSession): void {
  if (session.executionKind === 'raman_peaks') assertRamanEvidenceIntegrity(session);
  if (session.executionKind === 'ftir_bands') assertFtirEvidenceIntegrity(session);
  if (session.executionKind === 'xps_survey') {
    const toolIds = session.toolExecutions.map(t => t.toolExecutionId);
    if (toolIds.some(id => !id?.startsWith(`${session.runId}:tool:`)) || new Set(toolIds).size !== toolIds.length) throw new ProvenanceIntegrityError('Missing, cross-session or duplicate XPS invocation IDs.');
    if (!session.sourceIdentity || !session.sourceDatasetIds?.includes(session.sourceIdentity.datasetId)) throw new ProvenanceIntegrityError('Missing exact XPS dataset identity.');
    for (const evidence of session.evidence) {
      const producer = session.toolExecutions.find(t => t.toolExecutionId === evidence.producingToolExecutionId);
      if (!producer || producer.status !== 'completed' || !evidence.outputKey || !producer.outputs
        || !Object.prototype.hasOwnProperty.call(producer.outputs, evidence.outputKey)
        || producer.outputs[evidence.outputKey] === null || producer.outputs[evidence.outputKey] === undefined) throw new ProvenanceIntegrityError(`Evidence '${evidence.evidenceId}' has no completed producing tool output.`);
      if (producer.inputSummary?.datasetId !== session.sourceIdentity.datasetId || producer.inputSummary?.projectId !== session.sourceIdentity.projectId) throw new ProvenanceIntegrityError('XPS producing tool source identity mismatch.');
      if (evidence.technique !== 'xps' || evidence.data.datasetId !== session.sourceIdentity.datasetId || evidence.data.projectId !== session.sourceIdentity.projectId) throw new ProvenanceIntegrityError('XPS evidence source identity mismatch.');
      if (evidence.evidenceType === 'peak_table') {
        const result = producer.outputs[evidence.outputKey] as { peaks?: Array<{ id: string; bindingEnergy: number; intensity: number; prominence?: number; fwhm?: number }> };
        const peaks = evidence.data.peaks as Array<{ id: string; outputIndex: number; runnerPeakId: string; position: number; intensity: number; prominence?: number; fwhm?: number }>;
        if (!Array.isArray(result.peaks) || !Array.isArray(peaks) || peaks.length !== result.peaks.length
          || new Set(peaks.map(p => p.id)).size !== peaks.length || new Set(peaks.map(p => p.outputIndex)).size !== peaks.length) throw new ProvenanceIntegrityError('XPS feature evidence does not match the produced peak table.');
        for (const p of peaks) {
          const actual = result.peaks[p.outputIndex];
          if (!p.id || !actual || p.runnerPeakId !== actual.id || p.position !== actual.bindingEnergy || p.intensity !== actual.intensity || p.prominence !== actual.prominence || p.fwhm !== actual.fwhm) throw new ProvenanceIntegrityError('XPS feature measurement differs from its producing tool output.');
        }
      }
      if (evidence.evidenceType === 'reference_context' && JSON.stringify(evidence.data.windows) !== JSON.stringify(producer.outputs[evidence.outputKey])) throw new ProvenanceIntegrityError('XPS reference context differs from its producing tool output.');
    }
    const featureIds = new Set(session.evidence.filter(e => e.evidenceType === 'peak_table').flatMap(e => (e.data.peaks as Array<{ id: string }>).map(p => p.id)));
    for (const evidence of session.evidence.filter(e => e.evidenceType === 'reference_context')) {
      if (!Array.isArray(evidence.data.windows)) throw new ProvenanceIntegrityError('XPS reference windows were not recorded as an output array.');
      for (const window of evidence.data.windows as Array<{ featureIds: string[] }>) {
        if (!Array.isArray(window.featureIds) || window.featureIds.some(id => !featureIds.has(id))) throw new ProvenanceIntegrityError('XPS reference window cites a missing feature.');
      }
    }
    if (session.claims.some(c => c.claimLevel === 'validated' || c.confidenceScore !== undefined)) throw new ProvenanceIntegrityError('Survey screening cannot produce validated claims or invented confidence.');
  }
  for (const [label, ids] of [
    ['evidence', session.evidence.map(e => e.evidenceId)],
    ['claim', session.claims.map(c => c.claimId)],
    ['gap', session.validationGaps.map(g => g.gapId)],
  ] as const) {
    if (ids.some(id => !id?.trim()) || new Set(ids).size !== ids.length) {
      throw new ProvenanceIntegrityError(`Empty or duplicate ${label} IDs.`);
    }
  }
  const evidenceIds = new Set(session.evidence.map((e) => e.evidenceId));
  const claimIds = new Set(session.claims.map((c) => c.claimId));
  const gapIds = new Set(session.validationGaps.map((g) => g.gapId));
  for (const contradiction of session.contradictions ?? []) {
    for (const id of contradiction.involvedEvidenceIds ?? []) {
      if (!evidenceIds.has(id)) throw new ProvenanceIntegrityError(`Contradiction '${contradiction.contradictionId}' references missing evidence '${id}'.`);
    }
  }
  if (!session.decision.justifyingClaimIds.length && !session.decision.justifyingGapIds?.length) {
    throw new ProvenanceIntegrityError('Decision has no recorded claim or validation-gap basis.');
  }

  for (const claim of session.claims) {
    if (!claim.supportingEvidenceIds || claim.supportingEvidenceIds.length === 0) {
      throw new ProvenanceIntegrityError(
        `Claim '${claim.claimId}' has no supportingEvidenceIds.`,
      );
    }
    for (const evId of claim.supportingEvidenceIds) {
      if (!evidenceIds.has(evId)) {
        throw new ProvenanceIntegrityError(
          `Claim '${claim.claimId}' references non-existent supportingEvidenceId '${evId}'.`,
        );
      }
    }
  }

  for (const claimId of session.decision.justifyingClaimIds) {
    if (!claimIds.has(claimId)) {
      throw new ProvenanceIntegrityError(
        `Decision references non-existent justifyingClaimId '${claimId}'.`,
      );
    }
  }

  if (session.decision.justifyingGapIds) {
    for (const gapId of session.decision.justifyingGapIds) {
      if (!gapIds.has(gapId)) {
        throw new ProvenanceIntegrityError(
          `Decision references non-existent justifyingGapId '${gapId}'.`,
        );
      }
    }
  }
}

const claimBoundaryService = new ClaimBoundaryService();

/**
 * Executes a bounded scientific investigation in DIFARYX Agent Mode P0.
 */
export async function executeAgentInvestigation(
  rawObjective: string,
  input: XrdAgentInput,
  options?: {
    params?: XrdProcessingParams;
    callbacks?: OrchestrationCallbacks;
    datasetProvenance?: string;
  },
): Promise<AgentRunSession> {
  const startTime = performance.now();
  const runId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const createdAt = new Date().toISOString();
  const notify = options?.callbacks?.onStateChange;

  notify?.('PLANNING', 'Interpreting research objective...');

  // Step 1: Objective Interpretation
  const objective = planObjective(rawObjective);
  const toolExecutions: ToolExecutionRecord[] = [];

  // Step 2: Handle Unsupported Objectives Boundedly
  if (objective.interpretedType === 'UNSUPPORTED_OBJECTIVE') {
    notify?.('FAILED', 'Objective exceeds supported XRD scope.');

    const decision: AgentDecision = {
      verdict: 'Investigation rejected: The research objective falls outside supported XRD capabilities.',
      justifyingClaimIds: [],
      justifyingGapIds: ['gap-unsupported-scope'],
      isSufficientEvidence: false,
    };

    const gaps: ValidationGap[] = [
      {
        gapId: 'gap-unsupported-scope',
        reason:
          objective.rejectionReason ??
          'Submitted objective exceeds supported XRD evidence-grounded capabilities.',
        blockingLevel: 'decision_blocking',
      },
    ];

    const nextAction: NextRecommendedAction = {
      actionType: 'refine_objective',
      description: 'Select either Primary Phase Identification or Unexplained Peak Screening.',
      rationale: 'P0 Agent Mode supports crystallographic candidate matching and residual peak detection.',
    };

    const provenance: AgentRunProvenance = {
      engineVersion: '2026.09-p0',
      executionDurationMs: Math.round(performance.now() - startTime),
      datasetProvenance: options?.datasetProvenance ?? 'Curated synthetic XRD benchmark diffractogram',
    };

    return {
      runId,
      createdAt,
      sourceScientificRunIds: [input.datasetId],
      objective,
      executionState: 'FAILED',
      toolExecutions,
      evidence: [],
      claims: [],
      contradictions: [],
      validationGaps: gaps,
      decision,
      nextRecommendedAction: nextAction,
      provenance,
    };
  }

  // Step 3: Ingestion & Input Verification
  notify?.('INGESTING', 'Validating diffraction data completeness...');
  const ingestStart = new Date().toISOString();

  // Record tool: validate_xrd_input
  const inputValidationTool: ToolExecutionRecord = {
    toolName: 'validate_xrd_input',
    status: 'running',
    startedAt: ingestStart,
    inputSummary: { datasetId: input.datasetId, pointCount: input.dataPoints.length },
  };
  toolExecutions.push(inputValidationTool);

  // Step 4: Real Algorithmic Execution
  notify?.('RUNNING_TOOL', 'Executing XRD preprocessing and candidate scoring...');
  const computeStart = new Date().toISOString();
  // Record the invocation, never backfill old sessions from today's defaults.
  const parameterOverrides = structuredClone(options?.params ?? {});

  let agentResult: ReturnType<typeof runXrdPhaseIdentificationAgent>;
  try {
    agentResult = runXrdPhaseIdentificationAgent(input, options?.params);
    inputValidationTool.status = agentResult.validation.ok ? 'completed' : 'failed';
    inputValidationTool.completedAt = new Date().toISOString();
    inputValidationTool.outputSummary = { valid: agentResult.validation.ok, errors: agentResult.validation.errors, warnings: agentResult.validation.warnings };
    if (!agentResult.validation.ok) {
      throw new Error(`XRD input validation failed: ${agentResult.validation.errors.join(' ')}`);
    }
  } catch (err: any) {
    inputValidationTool.status = 'failed';
    inputValidationTool.completedAt = new Date().toISOString();
    notify?.('FAILED', `XRD engine failed: ${err?.message || 'Unknown error'}`);

    toolExecutions.push({
      toolName: 'runXrdPhaseIdentificationAgent',
      status: 'failed',
      startedAt: computeStart,
      completedAt: new Date().toISOString(),
      errorMessage: err?.message || 'Execution failed',
    });

    throw err;
  }

  toolExecutions.push({
    toolName: 'runXrdPhaseIdentificationAgent',
    status: 'completed',
    startedAt: computeStart,
    completedAt: new Date().toISOString(),
    inputSummary: {
      datasetId: input.datasetId,
      parameterOverrides,
      parameterPolicy: 'Recorded invocation overrides only. Unspecified controls use runner defaults; a full resolved parameter snapshot is not recorded.',
      declaredAlgorithmVersion: options?.params?.algorithmVersion ?? 'Not recorded',
      runnerAlgorithmVersion: 'Not recorded',
    },
    outputSummary: {
      detectedPeaks: agentResult.detectedPeaks.length,
      topCandidate: agentResult.candidates[0]?.phase.name ?? 'None',
      score: agentResult.candidates[0]?.score ?? null,
      recordedOperationSummaries: agentResult.executionLog.filter(entry => ['validate_xrd_input', 'preprocess_xrd', 'detect_xrd_peaks', 'search_phase_database', 'analyze_peak_conflicts'].includes(entry.step)),
    },
  });

  // Step 5: Evidence Assembly
  notify?.('EVIDENCE_READY', 'Assembling recorded evidence...');
  const evidence: EvidenceRecord[] = [];

  // Raw / Preprocessed spectrum evidence
  const rawEvId = `ev-spec-${runId}`;
  evidence.push({
    evidenceId: rawEvId,
    technique: 'xrd',
    evidenceType: 'raw_spectrum',
    data: {
      datasetId: input.datasetId,
      sampleName: input.sampleName,
      pointCount: agentResult.preprocessedData.length,
      baselinePoints: agentResult.baselineData.length,
    },
    qualityMetrics: {
      pointCount: agentResult.preprocessedData.length,
    },
  });

  // Detected peak table evidence
  const peaksEvId = `ev-peaks-${runId}`;
  evidence.push({
    evidenceId: peaksEvId,
    technique: 'xrd',
    evidenceType: 'peak_table',
    data: {
      peaks: agentResult.detectedPeaks.map((p) => ({
        id: p.id,
        position: p.position,
        intensity: p.intensity,
        fwhm: p.fwhm,
        classification: p.classification,
      })),
      sharpPeakCount: agentResult.detectedPeaks.filter((p) => p.classification === 'sharp').length,
      broadPeakCount: agentResult.detectedPeaks.filter((p) => p.classification === 'broad').length,
    },
    qualityMetrics: {
      peakCount: agentResult.detectedPeaks.length,
    },
  });

  // Candidate match evidence
  const matchEvId = `ev-matches-${runId}`;
  const topCandidate = agentResult.candidates[0] ?? null;
  if (topCandidate) {
    evidence.push({
      evidenceId: matchEvId,
      technique: 'xrd',
      evidenceType: 'candidate_match',
      data: {
        phaseName: topCandidate.phase.name,
        formula: topCandidate.phase.formula,
        crystalSystem: topCandidate.phase.crystalSystem,
        spaceGroup: topCandidate.phase.spaceGroup,
        score: topCandidate.score,
        matchedReflectionCount: topCandidate.matches.length,
        totalReferencePeaks: topCandidate.phase.peaks.length,
        referenceSet: 'internal_curated',
        referenceSetVersion: 'Not recorded',
        approvalProvenance: 'Not recorded; curated inclusion is not reviewer approval',
      },
      sourceReferenceId: topCandidate.phase.id,
    });
  }

  // Conflict / Residual evidence
  const conflictEvId = `ev-conflicts-${runId}`;
  evidence.push({
    evidenceId: conflictEvId,
    technique: 'xrd',
    evidenceType: 'conflict_analysis',
    data: {
      unexplainedPeaks: agentResult.conflicts.unexplainedPeaks,
      missingStrongPeaks: agentResult.conflicts.missingStrongPeaks,
      possibleImpurities: agentResult.conflicts.possibleImpurities,
      broadFeatures: agentResult.conflicts.broadFeatures,
    },
  });

  // Step 6: Formulate Bounded Claims & Authority Propagation
  notify?.('BOUNDING_CLAIMS', 'Applying authority propagation and claim boundaries...');

  // Authority ceiling calculation: detect_xrd_peaks is BOUNDED -> ceiling is 'bounded'
  const requiredTools = objective.investigationPlan.map((s) => s.toolName);
  const claimCeiling = calculatePropagatedClaimCeiling(requiredTools);

  const claims: ScientificClaim[] = [];

  if (objective.interpretedType === 'PHASE_IDENTIFICATION') {
    if (topCandidate && topCandidate.score >= 0.65) {
      claims.push({
        claimId: `claim-phase-${runId}`,
        statement: `Evidence supports ${topCandidate.phase.name} (${topCandidate.phase.formula}) as the leading crystalline phase candidate with ${topCandidate.matches.length} matched reflections.`,
        claimLevel: claimCeiling, // Invariant: Capped at 'bounded'
        supportingEvidenceIds: [peaksEvId, matchEvId],
        confidenceScore: topCandidate.score,
      });
    } else {
      claims.push({
        claimId: `claim-no-phase-${runId}`,
        statement: topCandidate
          ? `The best-scoring reference candidate is ${topCandidate.phase.name} (${topCandidate.phase.formula}), but its score is below the 0.65 decision threshold; no phase is assigned.`
          : 'Detected reflections do not match reference database patterns above confidence thresholds.',
        claimLevel: claimCeiling,
        supportingEvidenceIds: topCandidate ? [peaksEvId, matchEvId] : [peaksEvId],
        confidenceScore: topCandidate?.score,
      });
    }
  } else if (objective.interpretedType === 'UNEXPLAINED_PEAK_INVESTIGATION') {
    const impurities = agentResult.conflicts.possibleImpurities;
    const unexplained = agentResult.conflicts.unexplainedPeaks;

    if (impurities.length > 0) {
      const topImpurity = impurities[0];
      claims.push({
        claimId: `claim-impurity-${runId}`,
        statement: `Residual reflections are consistent with possible secondary phase ${topImpurity.phase.name} (${topImpurity.reason}).`,
        claimLevel: claimCeiling,
        supportingEvidenceIds: [peaksEvId, conflictEvId],
        confidenceScore: topImpurity.score,
      });
    } else if (unexplained.length > 0) {
      claims.push({
        claimId: `claim-residual-${runId}`,
        statement: `${unexplained.length} unexplained residual reflection(s) detected; candidate impurity unassigned.`,
        claimLevel: claimCeiling,
        supportingEvidenceIds: [peaksEvId, conflictEvId],
      });
    } else {
      claims.push({
        claimId: `claim-clean-${runId}`,
        statement: 'No unexplained residual peaks with intensity >= 12 detected beyond the primary phase.',
        claimLevel: claimCeiling,
        supportingEvidenceIds: [peaksEvId, conflictEvId],
      });
    }
  }

  // Step 7: Identify Validation Gaps
  notify?.('IDENTIFYING_GAPS', 'Identifying crystallographic validation gaps...');
  const gaps: ValidationGap[] = [];

  // Core crystallographic gap: Rietveld whole-pattern refinement is unavailable client-side
  gaps.push({
    gapId: 'gap-rietveld-missing',
    reason:
      'Phase purity cannot be independently confirmed without quantitative whole-pattern profile fitting (Rietveld refinement missing).',
    blockingLevel: 'claim_limiting',
  });

  // Overlap & resolution boundary
  if (agentResult.conflicts.broadFeatures.length > 0) {
    gaps.push({
      gapId: 'gap-amorphous-broad',
      reason:
        'Broad diffuse scattering is present; peak detection cannot isolate overlapping reflections in broad regions.',
      blockingLevel: 'claim_limiting',
    });
  }

  if (agentResult.conflicts.missingStrongPeaks.length > 0) {
    gaps.push({
      gapId: 'gap-missing-ref-peaks',
      reason: 'Expected strong reference reflection(s) are missing or obscured in the observed trace.',
      blockingLevel: 'claim_limiting',
    });
  }

  if (objective.interpretedType === 'UNEXPLAINED_PEAK_INVESTIGATION') {
    gaps.push({
      gapId: 'gap-purity-absence',
      reason:
        'Absence of detected secondary reflections does not establish absolute phase purity (minor phases below detection limits require specialized acquisition).',
      blockingLevel: 'advisory',
    });
  }

  // Invoke ClaimBoundaryService for standardized missing validations
  const boundaryArtifact = claimBoundaryService.build({
    technique: 'xrd',
    provider: 'deterministic',
    confidence: topCandidate?.score ?? 0.5,
    contradictions: agentResult.conflicts.notes,
    missingValidation: gaps.map((g) => g.reason),
  });

  // Step 8: Formulate Defensible Decision
  notify?.('DECISION_READY', 'Synthesizing defensible scientific decision...');

  let verdict = '';
  if (objective.interpretedType === 'PHASE_IDENTIFICATION') {
    if (topCandidate && topCandidate.score >= 0.85) {
      verdict = `${topCandidate.phase.name} (${topCandidate.phase.crystalSystem}) is consistent with detected diffraction peaks within ±0.2° 2θ.`;
    } else if (topCandidate && topCandidate.score >= 0.65) {
      verdict = `${topCandidate.phase.name} (${topCandidate.phase.crystalSystem}) is supported as the leading candidate, but ambiguity or residual features reduce confidence.`;
    } else {
      verdict = 'No confident crystalline phase assignment: detected reflections do not meet candidate acceptance thresholds.';
    }
  } else {
    // UNEXPLAINED_PEAK_INVESTIGATION
    if (agentResult.conflicts.possibleImpurities.length > 0) {
      verdict = `Residual reflections are consistent with secondary phase ${agentResult.conflicts.possibleImpurities[0].phase.name}. Quantitative purity is not supported.`;
    } else if (agentResult.conflicts.unexplainedPeaks.length > 0) {
      verdict = 'Unassigned residual reflections observed. Secondary candidate phase unassigned.';
    } else {
      verdict = 'No unexplained residual reflections detected above normalized threshold (I >= 12). Absence of secondary peaks does not establish absolute phase purity.';
    }
  }

  const decision: AgentDecision = {
    verdict,
    justifyingClaimIds: claims.map((c) => c.claimId),
    justifyingGapIds: gaps.map((g) => g.gapId),
    isSufficientEvidence: agentResult.validation.ok && agentResult.detectedPeaks.length >= 3,
  };

  // Step 9: Next Action Recommendation
  const nextAction: NextRecommendedAction = {
    actionType:
      objective.interpretedType === 'UNEXPLAINED_PEAK_INVESTIGATION'
        ? 'surface_chemistry_validation'
        : 'whole_pattern_refinement',
    description:
      objective.interpretedType === 'UNEXPLAINED_PEAK_INVESTIGATION'
        ? 'Perform complementary surface analysis (XPS) or high-count slow-scan XRD to verify secondary phase distribution.'
        : 'Run whole-pattern Rietveld refinement with an approved reference pattern to determine lattice parameters and phase fraction.',
    rationale:
      'Powder XRD peak matching provides position-based candidate assignment; quantitative validation requires external structural refinement.',
  };

  const provenance: AgentRunProvenance = {
    engineVersion: '2026.09-p0',
    executionDurationMs: Math.round(performance.now() - startTime),
    datasetProvenance: options?.datasetProvenance ?? 'Curated synthetic XRD benchmark diffractogram generated from repository reference peak definitions.',
  };

  const completedSession: AgentRunSession = {
    runId,
    createdAt,
    sourceScientificRunIds: [input.datasetId],
    objective,
    executionState: 'COMPLETED',
    toolExecutions,
    evidence,
    claims,
    contradictions: agentResult.conflicts.notes.map((note, i) => ({
      contradictionId: `contra-${i}`,
      conflictType: 'peak_conflict',
      description: note,
      involvedEvidenceIds: [peaksEvId, conflictEvId],
    })),
    validationGaps: gaps,
    decision,
    nextRecommendedAction: nextAction,
    provenance,
  };

  try {
    assertSessionProvenanceIntegrity(completedSession);
    notify?.('COMPLETED', 'Investigation completed.');
    return completedSession;
  } catch (err: any) {
    notify?.('FAILED', `Provenance integrity check failed: ${err?.message || 'Structural violation'}`);
    throw err;
  }
}

