import { runRamanProcessing } from '../agents/ramanAgent/runner';
import type { RamanProcessingParams, RamanProcessingResult } from '../agents/ramanAgent/types';
import { assessRamanSource, inspectRamanInput } from './ramanSourceEligibility';
export { assessRamanSource, inspectRamanInput } from './ramanSourceEligibility';
import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';
import type { AgentRunSession, EvidenceRecord, ToolExecutionRecord } from '../types/canonicalScientificRun';
import { assertSessionProvenanceIntegrity, type OrchestrationCallbacks } from './agentOrchestrator';
import { canScheduleStage } from './scientificAuthorityGate';

export const RAMAN_PEAK_OBJECTIVE = 'Raman peak screening: inspect computed peaks and candidate mode-reference context without structural or material identification.';
export type RamanInvestigationParams = Pick<RamanProcessingParams, 'baselineMethod' | 'polynomialOrder' | 'baselineIterations' | 'smoothingMethod' | 'smoothingWindowSize' | 'smoothingPolynomialOrder' | 'peakProminence' | 'peakMinDistance' | 'peakMinHeight'>;
const parameterKeys = ['baselineMethod', 'polynomialOrder', 'baselineIterations', 'smoothingMethod', 'smoothingWindowSize', 'smoothingPolynomialOrder', 'peakProminence', 'peakMinDistance', 'peakMinHeight'];
export function recordedRamanParameterOverrides(session: AgentRunSession): RamanInvestigationParams {
  return structuredClone((session.toolExecutions.find(t => t.toolName === 'runRamanProcessing')?.inputSummary?.parameterOverrides ?? {}) as RamanInvestigationParams);
}
export function isRamanParameterSelectionCurrent(session: AgentRunSession, selected: RamanInvestigationParams): boolean {
  if (session.executionKind !== 'raman_peaks') return true;
  const recorded = recordedRamanParameterOverrides(session);
  return Object.keys({ ...recorded, ...selected }).every(k => recorded[k as keyof RamanInvestigationParams] === selected[k as keyof RamanInvestigationParams]);
}
export function ramanInvestigationResult(session: AgentRunSession): RamanProcessingResult | undefined {
  if (session.executionKind !== 'raman_peaks') return undefined;
  return session.toolExecutions.find(t => t.toolName === 'runRamanProcessing' && t.status === 'completed')?.outputs?.processing as RamanProcessingResult | undefined;
}
export function projectRamanFeatures(result: RamanProcessingResult, runId: string) {
  return result.peaks.map((p, i) => ({ id: `${runId}:feature:${i}`, outputIndex: i, runnerPeakId: p.id, position: p.ramanShift,
    intensity: p.intensity, rawIntensity: p.rawIntensity, prominence: p.prominence, fwhm: p.fwhm, classification: p.classification }));
}
export function projectRamanReferenceContext(result: RamanProcessingResult, runId: string) {
  return result.matches.map((m, outputIndex) => {
    const i = result.peaks.findIndex(p => p.id === m.observedPeak.id);
    if (i < 0) throw new Error('Raman reference match cites a missing observed peak.');
    return { outputIndex, featureId: `${runId}:feature:${i}`, runnerPeakId: m.observedPeak.id, referenceMode: structuredClone(m.referenceMode),
      deltaFromCenter: m.deltaFromCenter, positionScore: m.positionScore, widthScore: m.widthScore, overallScore: m.overallScore,
      referenceSet: 'RAMAN_STARTER_DATABASE', referenceSetVersion: 'Not recorded', approvalProvenance: 'Not recorded', scoreMeaning: 'Heuristic matching score, not probability or scientific confidence' };
  });
}
export class RamanInvestigationExecutionError extends Error {
  readonly toolExecutions: ToolExecutionRecord[];
  constructor(message: string, tools: ToolExecutionRecord[]) { super(message); this.name = 'RamanInvestigationExecutionError'; this.toolExecutions = structuredClone(tools); }
}

/** Pure runner and transient records only. No commit, provider, save or state-manager calls. */
export async function executeRamanInvestigation(sourceInput: CanonicalRunSource, objective: string,
  options: { params?: RamanInvestigationParams; callbacks?: OrchestrationCallbacks } = {}): Promise<AgentRunSession> {
  const source = structuredClone(sourceInput), requested = structuredClone(options.params ?? {}), started = performance.now();
  const synthetic = !!source.syntheticDemo;
  const runId = `raman-peaks-${crypto.randomUUID()}`, createdAt = new Date().toISOString(), tools: ToolExecutionRecord[] = [];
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
      notify?.('FAILED', tool.errorMessage); throw new RamanInvestigationExecutionError(tool.errorMessage, tools);
    }
  };
  notify?.('PLANNING', 'Checking the approved Raman peak-screening objective.');
  invoke('plan_raman_peaks', { objective }, 'objective', () => { if (objective !== RAMAN_PEAK_OBJECTIVE) throw new Error('Unsupported Raman objective.'); return { objective, scientificValidation: 'NOT_RUN' }; });
  notify?.('INGESTING', 'Checking exact Raman source authority, intensity units and full-resolution points.');
  const input = invoke('validate_raman_source', {}, 'source', () => {
    const assessment = assessRamanSource(source); if (!assessment.eligible) throw new Error(assessment.reason);
    return { ...inspectRamanInput(source), sourceLabel: source.sourceLabel, sourceOrigin: source.sourceOrigin, sourceContentSha256: source.sourceContentSha256,
      acquisition: source.acquisitionContext, syntheticDemo: source.syntheticDemo, rawPoints: source.dataPoints, ...assessment };
  });
  notify?.('RUNNING_TOOL', 'Executing the existing Raman single-spectrum processing runner.');
  const computed = invoke('runRamanProcessing', { parameterOverrides: requested, parameterPolicy: 'Unspecified controls use existing runner defaults. Actual returned parameters record applied values.' }, 'processing', () => {
    for (const key of Object.keys(requested)) if (!parameterKeys.includes(key)) throw new Error(`Unsupported Raman Agent parameter: ${key}`);
    return runRamanProcessing({ id: source.datasetId, label: source.sourceLabel, sampleName: source.sampleIdentity, fileName: source.sourceLabel,
      signal: { ramanShift: source.dataPoints.map(p => p.x), intensity: source.dataPoints.map(p => p.y) }, baseline: [], peaks: [] }, requested);
  });
  const result = computed.value, features = projectRamanFeatures(result, runId);
  computed.tool.outputSummary = { algorithmVersion: result.processingAlgorithmVersion, parametersUsed: structuredClone(result.parametersUsed),
    operationRecords: result.executionLog.filter(e => e.step !== 'Interpretation'), fixedSpikeFilter: 'Existing single-spectrum five-point spike filter; no multiple-accumulation verification. Separate method version not recorded.',
    sourceIntensityUnit: input.value.sourceIntensityUnit, processedIntensityUnit: input.value.processedIntensityUnit, featureCount: features.length, scientificValidation: 'NOT_RUN', uncertainty: 'Not recorded' };
  const context = invoke('inspect_raman_reference_context', { producingComputation: computed.tool.toolExecutionId }, 'matches', () => projectRamanReferenceContext(result, runId));
  notify?.('EVIDENCE_READY', 'Linking computed Raman peaks and actual candidate reference-mode context.');
  const ev = (suffix: string, type: EvidenceRecord['evidenceType'], tool: ToolExecutionRecord, outputKey: string, data: Record<string, unknown>): EvidenceRecord => ({
    evidenceId: `${runId}:evidence:${suffix}`, technique: 'raman', evidenceType: type, producingToolExecutionId: tool.toolExecutionId, outputKey, data: { projectId: source.projectId, datasetId: source.datasetId, ...data } });
  const sourceEvidence = ev('source', 'input_eligibility', input.tool, 'source', { ...input.value, rawPoints: undefined });
  const rawEvidence = ev('raw', 'raw_spectrum', input.tool, 'source', { pointCount: source.dataPoints.length, sourceLabel: source.sourceLabel, sampleName: source.sampleIdentity, representation: input.value.representation, intensityUnit: input.value.sourceIntensityUnit, xUnit: 'cm⁻¹' });
  const signalEvidence = ev('signal', 'processed_spectrum', computed.tool, 'processing', { pointCount: result.signal.ramanShift.length, algorithmVersion: result.processingAlgorithmVersion, parametersUsed: result.parametersUsed, intensityUnit: input.value.processedIntensityUnit, xUnit: 'cm⁻¹' });
  const peakEvidence = ev('peaks', 'peak_table', computed.tool, 'processing', { peaks: features, positionUnit: 'cm⁻¹', intensityUnit: input.value.processedIntensityUnit, rawIntensityUnit: input.value.sourceIntensityUnit, widthMethod: 'Interpolated processed-trace half-height estimate, not a fit', integratedArea: 'Not recorded', uncertainty: 'Not recorded' });
  const referenceEvidence = ev('references', 'reference_context', context.tool, 'matches', { matches: context.value, featureEvidenceId: peakEvidence.evidenceId });
  const limitations = ev('limitations', 'processing_limitations', computed.tool, 'processing', { limitations: [
    'Single-spectrum five-point spike filtering is always applied; experimentally verified cosmic-ray removal from multiple accumulations was not performed.',
    'Reference modes are candidate context, not confirmed structure, material or chemical identity. Companion modes, overlap and alternative interpretations require review.',
    'No peak fitting, integrated peak area, quantification, calibration correction, instrument uncertainty or independent scientific validation is performed.',
    'Dictionary annotations and legacy interpretation/qualitative confidence are uncalibrated heuristics; they are not promoted into Agent claims.',
    'Reference revision and approval provenance are not recorded. Reference excitation wavelengths must be checked against acquisition; compatibility is not automatically validated.',
    'Library selection, shift-tolerance, D/G estimation and symmetry-analysis controls are not executed by this Agent contract.'
  ], warnings: result.validation.warnings });
  if (synthetic) (limitations.data.limitations as string[]).unshift('Generated synthetic Raman demonstration, not instrument acquisition. Generated-array integrity does not establish experimental calibration, uncertainty, material identity or scientific validity.');
  if (result.parametersUsed.baselineMethod === 'None') (limitations.data.limitations as string[]).unshift('No baseline subtraction was applied. Peaks are processed-trace screening features, not confirmed mode assignments.');
  const evidence = [sourceEvidence, rawEvidence, signalEvidence, peakEvidence, referenceEvidence, limitations];
  notify?.('BOUNDING_CLAIMS', 'Separating measured peak positions from candidate reference modes.');
  const claims: AgentRunSession['claims'] = [{ claimId: `${runId}:claim:peaks`, claimLevel: 'bounded', statement: features.length ? `${features.length} peaks were detected on the processed Raman trace. These are screening observations, not validated mode assignments or material identity.` : 'No peaks were detected with the recorded parameters; interpretation is insufficient.', supportingEvidenceIds: [sourceEvidence.evidenceId, signalEvidence.evidenceId, peakEvidence.evidenceId, limitations.evidenceId] }];
  for (const m of context.value) claims.push({ claimId: `${runId}:claim:context:${m.outputIndex}`, claimLevel: 'bounded', statement: `The observed peak linked as ${m.featureId} falls in candidate reference mode ${m.referenceMode.modeName} (${m.referenceMode.ramanShiftRange.join('–')} cm⁻¹). This positional match does not confirm a mode, crystal structure or material identity.`, supportingEvidenceIds: [peakEvidence.evidenceId, referenceEvidence.evidenceId, limitations.evidenceId] });
  if (synthetic) claims.forEach(c => { c.statement = `Synthetic demonstration: ${c.statement}`; });
  notify?.('IDENTIFYING_GAPS', 'Recording source quality, reference ambiguity and missing validation.');
  const validationGaps: AgentRunSession['validationGaps'] = [
    ...(synthetic ? [{ gapId: `${runId}:gap:synthetic`, blockingLevel: 'claim_limiting' as const, reason: 'Generated synthetic source, not experimental acquisition. Instrument excitation, calibration, measurement uncertainty, experimental applicability and independent scientific validation are absent.' }] : []),
    { gapId: `${runId}:gap:validation`, blockingLevel: 'claim_limiting', reason: 'Acquisition quality, calibration, instrument uncertainty and independent scientific validation are not established by computation.' },
    { gapId: `${runId}:gap:modes`, blockingLevel: 'claim_limiting', reason: 'Reference companion modes, overlapping alternatives and missing assignments require review. Isolated peaks cannot establish crystal structure or material identity.' },
    { gapId: `${runId}:gap:reference`, blockingLevel: 'claim_limiting', reason: 'Reference-set version, verified approval and excitation compatibility are not established. Matching scores are heuristic, not scientific confidence.' },
    ...(!features.length ? [{ gapId: `${runId}:gap:no-peaks`, blockingLevel: 'decision_blocking' as const, reason: 'No detected peaks support interpretation under the recorded settings.' }] : []),
  ];
  notify?.('DECISION_READY', 'Preparing a bounded Raman screening decision.');
  const session: AgentRunSession = { executionKind: 'raman_peaks', runId, createdAt, sourceDatasetIds: [source.datasetId], sourceScientificRunIds: source.canonicalResult ? [source.canonicalResult.runId] : [], sourceIdentity: { projectId: source.projectId, datasetId: source.datasetId, technique: 'Raman', sourceLabel: source.sourceLabel },
    objective: { rawInput: objective, interpretedType: 'RAMAN_PEAK_SCREENING', investigationPlan: tools.map((t, i) => ({ stepId: `${runId}:step:${i}`, toolName: t.toolName, requiredCapability: 'BOUNDED', expectedOutput: 'Recorded Raman screening, not scientific validation' })) },
    executionState: 'COMPLETED', toolExecutions: tools, evidence, claims, contradictions: [], validationGaps,
    decision: { verdict: features.length ? 'Computed Raman peaks and candidate reference context are available for review; mode assignments and material identity remain unconfirmed.' : 'Computation completed without detected peaks; interpretation is insufficient.', justifyingClaimIds: claims.map(c => c.claimId), justifyingGapIds: validationGaps.map(g => g.gapId), isSufficientEvidence: false, screeningAssessment: { inputEligible: true, outcome: features.length ? 'features_detected' : 'no_features', scientificValidation: 'NOT_RUN', reason: 'Eligible input permits peak screening only; scientific sufficiency is not established.' } },
    nextRecommendedAction: { actionType: 'human_review', description: 'Review actual peaks, spike filtering, baseline, smoothing, companion modes and reference excitation compatibility.', rationale: 'Computed peaks and heuristic matches require scientific review before stronger conclusions.' }, provenance: { engineVersion: 'raman-peak-agent-v1', executionDurationMs: performance.now() - started, datasetProvenance: `Exact source: ${source.datasetId} · ${source.sourceLabel}` } };
  if (synthetic) {
    session.decision.verdict = `Synthetic demonstration: ${session.decision.verdict}`;
    session.provenance.datasetProvenance = `Generated synthetic DIFARYX Demo · ${session.provenance.datasetProvenance}`;
  }
  try { assertSessionProvenanceIntegrity(session); } catch (error) { notify?.('FAILED', String(error)); throw new RamanInvestigationExecutionError(String(error), tools); }
  notify?.('COMPLETED', 'Raman computation completed in memory; scientific validation NOT_RUN.'); return session;
}
