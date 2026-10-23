/**
 * Canonical Agent Runtime Types for DIFARYX Agent Mode P0.
 *
 * Establishes immutable, traceable contracts for:
 * - AgentRunSession: Root execution context for an objective-driven investigation
 * - EvidenceRecord: Stable evidence ledger items with non-empty UUIDs
 * - ScientificClaim: Grounded claims citing 1+ evidence IDs
 * - ValidationGap: Explicit boundaries and missing requirements
 * - ScientificCapabilityStatus: Scientific authority propagation lattice
 */

export type ScientificCapabilityStatus =
  | 'VERIFIED'
  | 'BOUNDED'
  | 'VALIDATION_BLOCKED'
  | 'UNAVAILABLE';

export type AgentExecutionState =
  | 'IDLE'
  | 'PLANNING'
  | 'INGESTING'
  | 'RUNNING_TOOL'
  | 'EVIDENCE_READY'
  | 'BOUNDING_CLAIMS'
  | 'IDENTIFYING_GAPS'
  | 'DECISION_READY'
  | 'COMPLETED'
  | 'FAILED';

export type SupportedObjectiveType =
  | 'RAMAN_PEAK_SCREENING'
  | 'FTIR_BAND_SCREENING'
  | 'XPS_SURVEY_SCREENING'
  | 'PHASE_IDENTIFICATION'
  | 'UNEXPLAINED_PEAK_INVESTIGATION'
  | 'UNSUPPORTED_OBJECTIVE';

export interface InvestigationPlanStep {
  stepId: string;
  toolName: string;
  requiredCapability: ScientificCapabilityStatus;
  expectedOutput: string;
}

export interface AgentObjective {
  rawInput: string;
  interpretedType: SupportedObjectiveType;
  investigationPlan: InvestigationPlanStep[];
  rejectionReason?: string;
}

export interface ToolExecutionRecord {
  /** New in-memory executions identify the actual invocation and its returned outputs. */
  toolExecutionId?: string;
  outputs?: Record<string, unknown>;
  toolName: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt?: string;
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  errorMessage?: string;
}

export interface EvidenceRecord {
  evidenceId: string;
  technique: 'xrd' | 'xps' | 'ftir' | 'raman';
  evidenceType: 'raw_spectrum' | 'processed_spectrum' | 'peak_table' | 'candidate_match' | 'conflict_analysis' | 'input_eligibility' | 'reference_context' | 'processing_limitations';
  producingToolExecutionId?: string;
  outputKey?: string;
  data: Record<string, unknown>;
  qualityMetrics?: {
    snr?: number;
    peakCount?: number;
    noiseFloor?: number;
    pointCount?: number;
  };
  sourceReferenceId?: string;
  referenceApprovalStatus?: 'approved' | 'rejected' | 'not_reviewed';
}

export type ClaimLevel = 'preliminary' | 'bounded' | 'validated';

export interface ScientificClaim {
  claimId: string;
  statement: string;
  claimLevel: ClaimLevel;
  /** Invariant: MUST NOT be empty for any scientific claim */
  supportingEvidenceIds: string[];
  confidenceScore?: number;
}

export interface ContradictionRecord {
  contradictionId: string;
  conflictType: string;
  description: string;
  involvedEvidenceIds?: string[];
}

export interface ValidationGap {
  gapId: string;
  reason: string;
  blockingLevel: 'advisory' | 'claim_limiting' | 'decision_blocking';
}

export interface AgentDecision {
  verdict: string;
  /** Invariant: Must cite at least one claim or validation gap */
  justifyingClaimIds: string[];
  justifyingGapIds: string[];
  /** Legacy screening-input flag (valid input and >=3 peaks), not phase-identification acceptance or scientific validation. */
  isSufficientEvidence: boolean;
  /** XPS/FTIR input eligibility is independent of interpretive or scientific sufficiency. */
  screeningAssessment?: { inputEligible: boolean; outcome: 'features_detected' | 'no_features'; scientificValidation: 'NOT_RUN'; reason: string };
}

export interface NextRecommendedAction {
  actionType: string;
  description: string;
  rationale: string;
}

export interface AgentRunProvenance {
  engineVersion: string;
  executionDurationMs: number;
  conditionLockHash?: string;
  datasetProvenance: string;
}

export interface AgentRunSession {
  /** Absent on legacy XRD records. Other technique sessions are in-memory only. */
  executionKind?: 'xps_survey' | 'ftir_bands' | 'raman_peaks';
  sourceDatasetIds?: string[];
  sourceIdentity?: { projectId: string; datasetId: string; technique: 'XPS' | 'FTIR' | 'Raman'; sourceLabel: string };
  runId: string;
  createdAt: string;
  sourceScientificRunIds: string[];
  objective: AgentObjective;
  executionState: AgentExecutionState;
  toolExecutions: ToolExecutionRecord[];
  evidence: EvidenceRecord[];
  claims: ScientificClaim[];
  contradictions: ContradictionRecord[];
  validationGaps: ValidationGap[];
  decision: AgentDecision;
  nextRecommendedAction: NextRecommendedAction;
  provenance: AgentRunProvenance;
}

/**
 * Normalized read view projected from legacy runs by the ScientificRunAdapter.
 */
export interface CanonicalScientificRunView {
  runId: string;
  sourceStore: string;
  createdAt: string;
  technique: 'xrd';
  sampleName: string;
  dataPoints: Array<{ x: number; y: number }>;
  peaks?: Array<{ position: number; intensity: number; label?: string; fwhm?: number }>;
  matchedPhases?: Array<{
    phaseName: string;
    score: number;
    formula?: string;
    isApprovedReference?: boolean;
  }>;
  parameters?: Record<string, unknown>;
  provenance: {
    sourceFileName?: string;
    operatorOrEngine?: string;
    isSyntheticBenchmark?: boolean;
  };
}
