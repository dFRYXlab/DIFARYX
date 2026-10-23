import type { AgentExecutionState, AgentRunSession, EvidenceRecord, ValidationGap } from '../../types/canonicalScientificRun';
import { assertSessionProvenanceIntegrity } from '../../services/agentOrchestrator';
import { FTIR_BAND_OBJECTIVE } from '../../services/ftirInvestigation';
import { RAMAN_PEAK_OBJECTIVE } from '../../services/ramanInvestigation';
import { XPS_SURVEY_OBJECTIVE } from '../../services/xpsSurveyInvestigation';

export function investigationIntegrityError(session: AgentRunSession): string | null {
  try { assertSessionProvenanceIntegrity(session); return null; }
  catch (error) { return error instanceof Error ? error.message : String(error); }
}
export function recordedCandidateScore(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : 'Not recorded';
}
export function decisionSufficiency(session: AgentRunSession): string {
  if (session.executionKind === 'raman_peaks') return session.decision.screeningAssessment?.reason ?? 'Raman peak screening only; scientific sufficiency has not been established.';
  if (session.executionKind === 'ftir_bands') return session.decision.screeningAssessment?.reason ?? 'FTIR band screening only; scientific sufficiency has not been established.';
  if (session.executionKind === 'xps_survey') return session.decision.screeningAssessment?.reason ?? 'Survey screening only; scientific sufficiency has not been established.';
  if (session.objective.interpretedType !== 'PHASE_IDENTIFICATION') return 'Residual screening only; phase identity and quantitative purity are not validated.';
  if (session.contradictions.some(c => /similar confidence scores\s*\(within 5%\)/i.test(c.description))) return 'Insufficient to distinguish the leading candidates within the recorded ambiguity boundary.';
  const score = session.evidence.find(e => e.evidenceType === 'candidate_match')?.data.score;
  if (typeof score !== 'number' || !Number.isFinite(score)) return 'Phase-identification sufficiency not established: candidate score not recorded.';
  return score < 0.65
    ? 'Insufficient for phase identification: recorded candidate score is below 0.65.'
    : 'Candidate screening threshold met (0.65); phase identity still requires scientific validation.';
}
export function referenceApprovalLabel(evidence: EvidenceRecord): string {
  return evidence.referenceApprovalStatus
    ? `Recorded label: ${evidence.referenceApprovalStatus}; reviewer approval provenance not recorded`
    : 'Reviewer approval not recorded';
}

export type InvestigationKind = 'objective' | 'source' | 'evidence' | 'claim' | 'contradiction' | 'gap' | 'decision' | 'action';
export interface InvestigationSelection { kind: InvestigationKind; id: string; featureId?: string; region?: { min: number; max: number; label: string } }
export interface ExecutionMilestone { state: AgentExecutionState; detail?: string }
export interface InvestigationNode extends InvestigationSelection { label: string; column: number }
export interface InvestigationEdge { from: string; to: string; label: string; contextual: boolean }
export type SupportedAgentObjectiveType = 'PHASE_IDENTIFICATION' | 'UNEXPLAINED_PEAK_INVESTIGATION' | 'XPS_SURVEY_SCREENING' | 'FTIR_BAND_SCREENING' | 'RAMAN_PEAK_SCREENING';
export interface AgentObjectivePresentation {
  id: SupportedAgentObjectiveType;
  rawInput: string;
  label: string;
  purpose: string;
}
export const agentObjectivePresentations: AgentObjectivePresentation[] = [
  {
    id: 'PHASE_IDENTIFICATION',
    rawInput: 'Primary Phase Identification: Determine dominant crystal phases and match candidate reference patterns.',
    label: 'Phase identification',
    purpose: 'Determine the leading crystalline phase candidate from the available XRD evidence within the current scientific boundary.',
  },
  {
    id: 'UNEXPLAINED_PEAK_INVESTIGATION',
    rawInput: 'Unexplained Peak Investigation: Detect residual peaks, secondary phases, or potential synthesis impurities.',
    label: 'Investigate unexplained peaks',
    purpose: 'Investigate residual or unexplained reflections and possible secondary-phase evidence without making a quantitative purity claim.',
  },
];
export const xpsSurveyObjective: AgentObjectivePresentation = { id: 'XPS_SURVEY_SCREENING', rawInput: XPS_SURVEY_OBJECTIVE,
  label: 'Survey feature screening', purpose: 'Inspect computed XPS Survey features and reference-window context without confirming elemental identity or chemical state.' };
export const ftirBandObjective: AgentObjectivePresentation = { id: 'FTIR_BAND_SCREENING', rawInput: FTIR_BAND_OBJECTIVE, label: 'Vibrational-band screening', purpose: 'Inspect observed FTIR bands, representation transformations and candidate vibrational ranges without functional-group or material confirmation.' };
export const ramanPeakObjective: AgentObjectivePresentation = { id: 'RAMAN_PEAK_SCREENING', rawInput: RAMAN_PEAK_OBJECTIVE, label: 'Raman peak and mode screening', purpose: 'Inspect computed Raman peaks and candidate mode references without confirming crystal structure or material identity.' };
export function objectivesForTechnique(technique: string) { return technique === 'XPS' ? [xpsSurveyObjective] : technique === 'FTIR' ? [ftirBandObjective] : technique === 'Raman' ? [ramanPeakObjective] : agentObjectivePresentations; }
export const evidenceLabels: Record<EvidenceRecord['evidenceType'], string> = {
  raw_spectrum: 'Source spectrum', peak_table: 'Detected peaks', candidate_match: 'Candidate match', conflict_analysis: 'Residual & conflict evidence',
  input_eligibility: 'Source eligibility', reference_context: 'Reference-window context', processing_limitations: 'Processing limitations',
  processed_spectrum: 'Computed signal',
};
export const gapLabels: Record<ValidationGap['blockingLevel'], string> = {
  decision_blocking: 'Decision blocking', claim_limiting: 'Claim limiting', advisory: 'Advisory',
};
export function orderedGaps(gaps: ValidationGap[]) {
  const rank = { decision_blocking: 0, claim_limiting: 1, advisory: 2 };
  return [...gaps].sort((a, b) => rank[a.blockingLevel] - rank[b.blockingLevel]);
}
export function objectRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(objectRecord) : [];
}
export function recordedPeaks(evidence: EvidenceRecord[]): Array<Record<string, unknown> & { id?: string; position: number; evidenceId: string }> {
  return evidence.filter(e => e.evidenceType === 'peak_table').flatMap(e => records(e.data.peaks)
    .filter(p => typeof p.position === 'number' && Number.isFinite(p.position))
    .map(p => ({ ...p, id: typeof p.id === 'string' ? p.id : undefined, position: p.position as number, evidenceId: e.evidenceId })));
}
function conflictEvidenceCounts(session: AgentRunSession) {
  const conflicts = session.evidence.filter(evidence => evidence.evidenceType === 'conflict_analysis');
  return {
    unexplainedReflections: conflicts.reduce((count, evidence) => count + records(evidence.data.unexplainedPeaks).length, 0),
    possibleSecondaryPhases: conflicts.reduce((count, evidence) => count + records(evidence.data.possibleImpurities).length, 0),
  };
}
export function validationGapReason(session: AgentRunSession, gap: ValidationGap) {
  if (gap.gapId !== 'gap-purity-absence') return gap.reason;
  const { unexplainedReflections, possibleSecondaryPhases } = conflictEvidenceCounts(session);
  if (unexplainedReflections === 0 && possibleSecondaryPhases === 0) return gap.reason;
  return `${unexplainedReflections} residual reflection${unexplainedReflections === 1 ? '' : 's'} and ${possibleSecondaryPhases} possible secondary phase candidate${possibleSecondaryPhases === 1 ? '' : 's'} remain unresolved; quantitative phase purity is not established without specialized acquisition and whole-pattern analysis.`;
}
export function decisionVerdict(session: AgentRunSession) {
  if (session.objective.interpretedType !== 'PHASE_IDENTIFICATION') return session.decision.verdict;
  const nearTie = session.contradictions.find(contradiction => /similar confidence scores\s*\(within 5%\)/i.test(contradiction.description));
  if (!nearTie) return session.decision.verdict;
  const candidates = nearTie.description.match(/ambiguity between (.+?)(?:\.|$)/i)?.[1];
  return candidates
    ? `Evidence does not distinguish confidently between ${candidates}; their recorded candidate scores are within the 5% ambiguity boundary.`
    : 'Evidence does not distinguish confidently between the leading phase candidates; their recorded candidate scores are within the 5% ambiguity boundary.';
}
export function objectivePresentation(value: string): AgentObjectivePresentation | null {
  return [...agentObjectivePresentations, xpsSurveyObjective, ftirBandObjective, ramanPeakObjective].find(objective => objective.id === value || objective.rawInput === value) ?? null;
}
export function objectiveLabel(value: string) {
  return objectivePresentation(value)?.label ?? 'Objective outside Agent P0';
}
export function objectivePurpose(value: string) {
  return objectivePresentation(value)?.purpose ?? 'This objective is unavailable in Agent Mode P0.';
}
export function selectedObject(session: AgentRunSession, selection: InvestigationSelection) {
  switch (selection.kind) {
    case 'evidence': return session.evidence.find(e => e.evidenceId === selection.id);
    case 'claim': return session.claims.find(c => c.claimId === selection.id);
    case 'gap': return session.validationGaps.find(g => g.gapId === selection.id);
    case 'contradiction': return session.contradictions.find(c => c.contradictionId === selection.id);
    case 'objective': return session.objective;
    case 'decision': return session.decision;
    case 'action': return session.nextRecommendedAction;
    default: return undefined;
  }
}
export function supportingEvidenceIds(session: AgentRunSession, selection: InvestigationSelection | null): string[] {
  if (selection?.kind === 'claim') return session.claims.find(c => c.claimId === selection.id)?.supportingEvidenceIds ?? [];
  if (selection?.kind === 'contradiction') return session.contradictions.find(c => c.contradictionId === selection.id)?.involvedEvidenceIds ?? [];
  return selection?.kind === 'evidence' ? [selection.id] : [];
}

/** Edges project recorded IDs. Contextual edges never assert scientific support. */
export function buildInvestigationMap(session: AgentRunSession) {
  const objectiveId = `${session.runId}:objective`;
  const decisionId = `${session.runId}:decision`;
  const actionId = `${session.runId}:action`;
  const nodes: InvestigationNode[] = [
    { kind: 'objective', id: objectiveId, label: objectiveLabel(session.objective.interpretedType), column: 0 },
    ...(session.sourceDatasetIds ?? session.sourceScientificRunIds).map(id => ({ kind: 'source' as const, id, label: id, column: 0 })),
    ...session.evidence.map(e => ({ kind: 'evidence' as const, id: e.evidenceId, label: evidenceLabels[e.evidenceType], column: 1 })),
    ...session.contradictions.map((c, i) => ({ kind: 'contradiction' as const, id: c.contradictionId, label: `Contradiction ${i + 1}`, column: 1 })),
    ...session.claims.map((c, i) => ({ kind: 'claim' as const, id: c.claimId, label: `Claim ${i + 1}`, column: 2 })),
    ...orderedGaps(session.validationGaps).map((g, i) => ({ kind: 'gap' as const, id: g.gapId, label: `${gapLabels[g.blockingLevel]} · ${i + 1}`, column: 2 })),
    { kind: 'decision', id: decisionId, label: 'Scientific decision', column: 3 },
    { kind: 'action', id: actionId, label: 'Recommended next action', column: 4 },
  ];
  const edges: InvestigationEdge[] = [];
  const add = (from: string, to: string, label: string, contextual = false) => {
    if (nodes.some(n => n.id === from) && nodes.some(n => n.id === to)) edges.push({ from, to, label, contextual });
  };
  add(objectiveId, decisionId, 'Investigation context', true);
  session.evidence.forEach(e => {
    if (typeof e.data.datasetId === 'string') add(e.data.datasetId, e.evidenceId, 'Recorded source', true);
  });
  session.claims.forEach(c => c.supportingEvidenceIds.forEach(id => add(id, c.claimId, 'Supports')));
  session.contradictions.forEach(c => c.involvedEvidenceIds?.forEach(id => add(id, c.contradictionId, 'Involved evidence')));
  session.decision.justifyingClaimIds.forEach(id => add(id, decisionId, 'Justifies'));
  session.decision.justifyingGapIds?.forEach(id => add(id, decisionId, 'Limits'));
  add(decisionId, actionId, 'Recorded recommendation', true);
  return { nodes, edges };
}
