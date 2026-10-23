import { runFtirProcessing } from '../agents/ftirAgent/runner';
import type { FtirProcessingParams, FtirProcessingResult } from '../agents/ftirAgent/types';
import { ftirSignalFromSource } from '../utils/ftirSignalRepresentation';
import { assessFtirSource, inspectFtirInput } from './ftirSourceEligibility';
export { assessFtirSource, inspectFtirInput } from './ftirSourceEligibility';
import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';
import type { AgentRunSession, EvidenceRecord, ToolExecutionRecord } from '../types/canonicalScientificRun';
import { assertSessionProvenanceIntegrity, type OrchestrationCallbacks } from './agentOrchestrator';
import { canScheduleStage } from './scientificAuthorityGate';

export const FTIR_BAND_OBJECTIVE = 'FTIR band screening: inspect computed spectral features and candidate vibrational-band context without functional-group or material confirmation.';
export type FtirInvestigationParams = Pick<FtirProcessingParams, 'baselineMethod' | 'polynomialOrder' | 'baselineIterations' | 'smoothingMethod' | 'smoothingWindowSize' | 'smoothingPolynomialOrder' | 'bandProminence' | 'bandMinDistance' | 'bandMinHeight' | 'normalization' | 'wavenumberMin' | 'wavenumberMax'>;
const parameterKeys = ['baselineMethod', 'polynomialOrder', 'baselineIterations', 'smoothingMethod', 'smoothingWindowSize', 'smoothingPolynomialOrder', 'bandProminence', 'bandMinDistance', 'bandMinHeight', 'normalization', 'wavenumberMin', 'wavenumberMax'];

export function recordedFtirParameterOverrides(session: AgentRunSession): FtirInvestigationParams {
  return structuredClone((session.toolExecutions.find(t => t.toolName === 'runFtirProcessing')?.inputSummary?.parameterOverrides ?? {}) as FtirInvestigationParams);
}
export function isFtirParameterSelectionCurrent(session: AgentRunSession, selected: FtirInvestigationParams): boolean {
  if (session.executionKind !== 'ftir_bands') return true;
  const recorded = recordedFtirParameterOverrides(session);
  return Object.keys({ ...recorded, ...selected }).every(k => recorded[k as keyof FtirInvestigationParams] === selected[k as keyof FtirInvestigationParams]);
}
export function ftirInvestigationResult(session: AgentRunSession): FtirProcessingResult | undefined {
  if (session.executionKind !== 'ftir_bands') return undefined;
  return session.toolExecutions.find(t => t.toolName === 'runFtirProcessing' && t.status === 'completed')?.outputs?.processing as FtirProcessingResult | undefined;
}
/** Observations only; dictionary assignments are not promoted to measurements. */
export function projectFtirFeatures(result: FtirProcessingResult, runId: string) {
  return result.bands.map((p, i) => ({ id: `${runId}:feature:${i}`, outputIndex: i, runnerBandId: p.id, position: p.wavenumber,
    intensity: p.intensity, rawIntensity: p.rawIntensity, prominence: p.prominence, fwhm: p.fwhm, classification: p.classification }));
}
/** Reference context comes from actual range matches, not the separate dictionary labels. */
export function projectFtirReferenceContext(result: FtirProcessingResult, runId: string) {
  return result.matches.map((match, outputIndex) => {
    const index = result.bands.findIndex(b => b.id === match.observedBand.id);
    if (index < 0) throw new Error('FTIR reference match cites a missing observed band.');
    return { outputIndex, featureId: `${runId}:feature:${index}`,
    runnerBandId: match.observedBand.id, referenceRange: structuredClone(match.referenceRange), deltaFromCenter: match.deltaFromCenter,
    positionScore: match.positionScore, widthScore: match.widthScore, overallScore: match.overallScore,
    scoreMeaning: 'Heuristic matching score, not probability or scientific confidence', referenceSet: 'FTIR_GROUP_CORRELATION_TABLE',
    referenceSetVersion: 'Not recorded', approvalProvenance: 'Not recorded' };
  });
}
export class FtirInvestigationExecutionError extends Error {
  readonly toolExecutions: ToolExecutionRecord[];
  constructor(message: string, tools: ToolExecutionRecord[]) { super(message); this.name = 'FtirInvestigationExecutionError'; this.toolExecutions = structuredClone(tools); }
}

/** Existing pure runner only. No commit handlers, persistence, providers or state-manager imports. */
export async function executeFtirInvestigation(sourceInput: CanonicalRunSource, objective: string,
  options: { params?: FtirInvestigationParams; callbacks?: OrchestrationCallbacks } = {}): Promise<AgentRunSession> {
  const source = structuredClone(sourceInput), requested = structuredClone(options.params ?? {}), started = performance.now();
  const synthetic = !!source.syntheticDemo;
  const runId = `ftir-bands-${crypto.randomUUID()}`, createdAt = new Date().toISOString(), tools: ToolExecutionRecord[] = [];
  const notify = options.callbacks?.onStateChange;
  const invoke = <T,>(name: string, input: Record<string, unknown>, key: string, execute: () => T) => {
    const tool: ToolExecutionRecord = { toolExecutionId: `${runId}:tool:${tools.length}`, toolName: name, startedAt: new Date().toISOString(), status: 'running', inputSummary: { projectId: source.projectId, datasetId: source.datasetId, ...structuredClone(input) } };
    tools.push(tool);
    try {
      const authority = canScheduleStage(name); if (!authority.allowed) throw new Error(authority.reason);
      const value = execute(); tool.status = 'completed'; tool.completedAt = new Date().toISOString(); tool.outputs = { [key]: structuredClone(value) };
      options.callbacks?.onToolComplete?.(structuredClone(tool)); return { value, tool };
    } catch (error) {
      tool.status = 'failed'; tool.completedAt = new Date().toISOString(); tool.errorMessage = error instanceof Error ? error.message : String(error);
      notify?.('FAILED', tool.errorMessage); throw new FtirInvestigationExecutionError(tool.errorMessage, tools);
    }
  };
  notify?.('PLANNING', 'Checking the approved FTIR band-screening objective.');
  invoke('plan_ftir_bands', { objective }, 'objective', () => { if (objective !== FTIR_BAND_OBJECTIVE) throw new Error('Unsupported FTIR objective.'); return { objective, scientificValidation: 'NOT_RUN' }; });
  notify?.('INGESTING', 'Checking exact-source provenance, representation, units and all source points.');
  const input = invoke('validate_ftir_source', {}, 'source', () => {
    const assessment = assessFtirSource(source); if (!assessment.eligible) throw new Error(assessment.reason);
    return { ...inspectFtirInput(source), sourceLabel: source.sourceLabel, sourceOrigin: source.sourceOrigin, sourceContentSha256: source.sourceContentSha256,
      acquisition: source.acquisitionContext, syntheticDemo: source.syntheticDemo, rawPoints: source.dataPoints, ...assessment };
  });
  notify?.('RUNNING_TOOL', 'Executing the existing FTIR representation-safe processing runner.');
  const computed = invoke('runFtirProcessing', { parameterOverrides: requested, parameterPolicy: 'Unspecified controls use existing runner defaults; actual returned parameters record applied values.' }, 'processing', () => {
    for (const key of Object.keys(requested)) if (!parameterKeys.includes(key)) throw new Error(`Unsupported FTIR Agent parameter: ${key}`);
    return runFtirProcessing({ id: source.datasetId, label: source.sourceLabel, sampleName: source.sampleIdentity, fileName: source.sourceLabel,
      signal: ftirSignalFromSource(source.dataPoints, source.yLabel), baseline: [], bands: [], matches: [] }, requested);
  });
  const result = computed.value, features = projectFtirFeatures(result, runId);
  computed.tool.outputSummary = { algorithmVersion: result.processingAlgorithmVersion, parametersUsed: structuredClone(result.parametersUsed),
    operationRecords: result.executionLog.filter(e => e.step !== 'Interpretation Summary'), featureCount: features.length, scientificValidation: 'NOT_RUN', uncertainty: 'Not recorded' };
  const context = invoke('inspect_ftir_reference_context', { producingComputation: computed.tool.toolExecutionId }, 'matches', () => projectFtirReferenceContext(result, runId));
  notify?.('EVIDENCE_READY', 'Linking observed source, computed bands, transformation and actual reference matches.');
  const ev = (suffix: string, type: EvidenceRecord['evidenceType'], tool: ToolExecutionRecord, outputKey: string, data: Record<string, unknown>): EvidenceRecord => ({
    evidenceId: `${runId}:evidence:${suffix}`, technique: 'ftir', evidenceType: type, producingToolExecutionId: tool.toolExecutionId, outputKey,
    data: { projectId: source.projectId, datasetId: source.datasetId, ...data } });
  const sourceEvidence = ev('source', 'input_eligibility', input.tool, 'source', { ...input.value, rawPoints: undefined });
  const rawEvidence = ev('raw', 'raw_spectrum', input.tool, 'source', { pointCount: source.dataPoints.length, sampleName: source.sampleIdentity, sourceLabel: source.sourceLabel, representation: input.value.representation, intensityUnit: input.value.sourceIntensityUnit, xUnit: 'cm⁻¹' });
  const signalEvidence = ev('signal', 'processed_spectrum', computed.tool, 'processing', { pointCount: result.signal.wavenumber.length, parametersUsed: result.parametersUsed, algorithmVersion: result.processingAlgorithmVersion, intensityUnit: result.parametersUsed.processedIntensityUnit, xUnit: 'cm⁻¹' });
  const bandEvidence = ev('bands', 'peak_table', computed.tool, 'processing', { peaks: features, positionUnit: 'cm⁻¹', intensityUnit: result.parametersUsed.processedIntensityUnit, rawIntensityUnit: result.parametersUsed.sourceIntensityUnit, widthMethod: 'Interpolated processed-trace half-height estimate, not a fit', integratedArea: 'Not recorded', uncertainty: 'Not recorded' });
  const referenceEvidence = ev('references', 'reference_context', context.tool, 'matches', { matches: context.value, featureEvidenceId: bandEvidence.evidenceId });
  const limitationEvidence = ev('limitations', 'processing_limitations', computed.tool, 'processing', { limitations: ['Candidate reference ranges do not confirm functional groups, molecular structure or material identity.', 'Scientific validation: NOT_RUN. Measurement uncertainty, calibration and reference approval history are not recorded.', 'No ATR/atmospheric correction, component fitting, measured band area or quantitative calibration is performed.', 'Runner dictionary labels and legacy interpretation confidence strings are not scientific validation; Agent claims use observed bands and actual range matches only.', 'Wavenumber-tolerance assignment control is not applied by the existing range matcher and is not offered here.'], warnings: result.validation.warnings });
  if (synthetic) (limitationEvidence.data.limitations as string[]).unshift('Generated synthetic FTIR demonstration, not an experimental acquisition. Generated-array integrity is not instrument-file provenance. Experimental calibration, uncertainty and applicability are unvalidated.');
  if (result.parametersUsed.baselineMethod === 'None') (limitationEvidence.data.limitations as string[]).unshift('No baseline subtraction was applied. Bands are features of the derived, smoothed absorbance signal, not validated functional groups.');
  const evidence: EvidenceRecord[] = [sourceEvidence, rawEvidence, signalEvidence, bandEvidence, referenceEvidence, limitationEvidence];
  notify?.('BOUNDING_CLAIMS', 'Separating observed bands from candidate vibrational context.');
  const claims: AgentRunSession['claims'] = [{ claimId: `${runId}:claim:bands`, claimLevel: 'bounded', statement: features.length ? `${features.length} spectral bands were detected on the processed absorbance trace; these are observations, not confirmed functional groups or material identity.` : 'No bands were detected with the recorded parameters; interpretation is insufficient.', supportingEvidenceIds: [sourceEvidence.evidenceId, signalEvidence.evidenceId, bandEvidence.evidenceId, limitationEvidence.evidenceId] }];
  for (const match of context.value) claims.push({ claimId: `${runId}:claim:context:${match.outputIndex}`, claimLevel: 'bounded', statement: `The observed band linked as ${match.featureId} falls within the candidate ${match.referenceRange.functionalGroup} range (${match.referenceRange.wavenumberRange.join('–')} cm⁻¹). Companion bands, alternatives and human review remain necessary; no assignment is confirmed.`, supportingEvidenceIds: [bandEvidence.evidenceId, referenceEvidence.evidenceId, limitationEvidence.evidenceId] });
  if (synthetic) claims.forEach(claim => { claim.statement = `Synthetic demonstration: ${claim.statement}`; });
  notify?.('IDENTIFYING_GAPS', 'Recording assignment ambiguity, missing validation and source limitations.');
  const validationGaps: AgentRunSession['validationGaps'] = [
    ...(synthetic ? [{ gapId: `${runId}:gap:synthetic`, blockingLevel: 'claim_limiting' as const, reason: 'This is a generated synthetic source, not an experimental acquisition. Instrument calibration, measurement uncertainty, experimental applicability and independent scientific validation are absent.' }] : []),
    { gapId: `${runId}:gap:validation`, blockingLevel: 'claim_limiting', reason: 'Scientific validation, acquisition/calibration quality and measurement uncertainty have not been independently assessed.' },
    { gapId: `${runId}:gap:assignments`, blockingLevel: 'claim_limiting', reason: 'Candidate ranges can overlap. Reference companion-band requirements and missing assignments require human review; isolated bands cannot confirm material identity or molecular structure.' },
    { gapId: `${runId}:gap:reference`, blockingLevel: 'claim_limiting', reason: 'Reference-set revision and verified approval provenance are not recorded. Legacy heuristic scores are not confidence probabilities.' },
    ...(!features.length ? [{ gapId: `${runId}:gap:no-bands`, blockingLevel: 'decision_blocking' as const, reason: 'No detected bands support an interpretation under the recorded settings.' }] : []),
  ];
  notify?.('DECISION_READY', 'Preparing a bounded band-screening decision.');
  const session: AgentRunSession = { executionKind: 'ftir_bands', runId, createdAt, sourceDatasetIds: [source.datasetId], sourceScientificRunIds: source.canonicalResult ? [source.canonicalResult.runId] : [],
    sourceIdentity: { projectId: source.projectId, datasetId: source.datasetId, technique: 'FTIR', sourceLabel: source.sourceLabel },
    objective: { rawInput: objective, interpretedType: 'FTIR_BAND_SCREENING', investigationPlan: tools.map((t, i) => ({ stepId: `${runId}:step:${i}`, toolName: t.toolName, requiredCapability: 'BOUNDED', expectedOutput: 'Recorded FTIR band screening, not scientific validation' })) },
    executionState: 'COMPLETED', toolExecutions: tools, evidence, claims, contradictions: [], validationGaps,
    decision: { verdict: (synthetic ? 'Synthetic demonstration: ' : '') + (features.length ? 'Computed bands are available for inspection; functional groups and material identity remain unconfirmed.' : 'Computation completed without detected bands; interpretation is insufficient.'), justifyingClaimIds: claims.map(c => c.claimId), justifyingGapIds: validationGaps.map(g => g.gapId), isSufficientEvidence: false,
      screeningAssessment: { inputEligible: true, outcome: features.length ? 'features_detected' : 'no_features', scientificValidation: 'NOT_RUN', reason: 'Eligible input permits band screening only; scientific sufficiency is not established.' } },
    nextRecommendedAction: { actionType: 'human_review', description: 'Review source representation, transformed signal, candidate ranges and companion-band requirements.', rationale: 'Computed spectral features and heuristic references require scientific review before stronger claims.' },
    provenance: { engineVersion: 'ftir-band-agent-v1', executionDurationMs: performance.now() - started, datasetProvenance: `${synthetic ? 'Generated synthetic DIFARYX Demo · ' : ''}Exact source: ${source.datasetId} · ${source.sourceLabel}` } };
  try { assertSessionProvenanceIntegrity(session); } catch (error) { notify?.('FAILED', String(error)); throw new FtirInvestigationExecutionError(String(error), tools); }
  notify?.('COMPLETED', 'FTIR computation completed in memory; scientific validation NOT_RUN.'); return session;
}
