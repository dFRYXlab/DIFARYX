import {
  getNotebookTemplate,
  saveNotebookEntry,
  saveNotebookEntryDurably,
  type NotebookEntry,
  type NotebookTemplateMode,
} from './workflowPipeline';
import type { PersistedAgentInvestigation } from './agentInvestigationRepository';
import { resolveAgentProjectLabel } from './agentInvestigationRepository';
import { decisionVerdict, validationGapReason } from '../components/agent-demo/investigationModel';
import { assertAgentPersistenceAllowed } from '../components/agent-demo/agentRunFoundation';

export type AgentLinkedNotebookEntry = NotebookEntry & {
  canonicalResult?: import('./canonicalScientificCache').CanonicalResultReference;
  originKind: 'canonical_agent_investigation';
  agentInvestigationId: string;
  sourceInvestigationRoute: string;
};

export function isAgentLinkedNotebookEntry(entry: NotebookEntry | null | undefined): entry is AgentLinkedNotebookEntry {
  if (!entry) return false;
  const candidate = entry as Partial<AgentLinkedNotebookEntry>;
  return candidate.originKind === 'canonical_agent_investigation'
    && typeof candidate.agentInvestigationId === 'string'
    && typeof candidate.sourceInvestigationRoute === 'string';
}

export function getAgentInvestigationBacklink(entry: NotebookEntry | null | undefined): string | null {
  return isAgentLinkedNotebookEntry(entry) ? entry.sourceInvestigationRoute : null;
}

export function getAgentInvestigationReportSections(entry: NotebookEntry | null | undefined): Array<{ heading: string; lines: string[] }> | null {
  if (!isAgentLinkedNotebookEntry(entry)) return null;
  return entry.sections.map((section) => ({ heading: section.heading, lines: [...section.lines] }));
}

export function createAgentInvestigationNotebookEntry(
  record: PersistedAgentInvestigation,
  templateMode: NotebookTemplateMode = 'research',
): AgentLinkedNotebookEntry {
  assertAgentPersistenceAllowed(record.binding);
  const template = getNotebookTemplate(templateMode);
  const { session } = record.binding;
  const projectLabel = resolveAgentProjectLabel(record.projectId, record.projectLabel);
  return {
    id: `notebook-agent-${record.investigationId}`,
    projectId: record.projectId,
    templateMode,
    templateLabel: template.label,
    refinementId: `agent-investigation:${record.investigationId}`,
    processingResultId: record.binding.source.canonicalResult?.resultId ?? record.datasetId,
    canonicalResult: record.binding.source.canonicalResult,
    createdAt: record.savedAt,
    title: `${record.sourceLabel} Agent investigation`,
    subtitle: 'Canonical Agent investigation · BOUNDED authority',
    sourceLabel: record.sourceLabel,
    stepperLabels: template.stepperLabels,
    tabs: template.tabs,
    requiredSections: template.requiredSections,
    statusSummary: [
      { label: 'Authority', value: record.authority },
      { label: 'Execution state', value: session.executionState },
      { label: 'Evidence records', value: String(session.evidence.length) },
      { label: 'Validation gaps', value: String(session.validationGaps.length) },
    ],
    sections: [
      { heading: 'Objective', lines: [session.objective.rawInput, `Objective type: ${session.objective.interpretedType}`] },
      { heading: 'Source', lines: [
        `Project context: ${projectLabel}`,
        `Sample context: ${record.sampleIdentity}`,
        `Dataset ID: ${record.datasetId}`,
        `Source file: ${record.sourceLabel}`,
        `Technique: ${record.technique}`,
        ...(record.binding.source.canonicalResult ? [
          `Canonical result ID: ${record.binding.source.canonicalResult.resultId}`,
          `Canonical processing run ID: ${record.binding.source.canonicalResult.runId}`,
          `Complete source evidence: ${record.binding.source.canonicalResult.featureCount}`,
          `Source SHA-256: ${record.binding.source.canonicalResult.sourceSha256}`,
        ] : []),
      ] },
      { heading: 'Evidence', lines: session.evidence.map((evidence) => `${evidence.evidenceId} · ${evidence.evidenceType}`) },
      { heading: 'Scientific Claims', lines: session.claims.map((claim) => `${claim.claimId} [${claim.claimLevel}]: ${claim.statement} Supporting evidence: ${claim.supportingEvidenceIds.join(', ')}`) },
      { heading: 'Validation Boundary', lines: session.validationGaps.map((gap) => `${gap.gapId} [${gap.blockingLevel}]: ${validationGapReason(session, gap)}`) },
      { heading: 'Decision', lines: [
        decisionVerdict(session),
        `Authority: ${record.authority}`,
        `Justifying claims: ${session.decision.justifyingClaimIds.join(', ') || 'None recorded'}`,
        `Justifying gaps: ${session.decision.justifyingGapIds.join(', ') || 'None recorded'}`,
      ] },
      { heading: 'Next Action', lines: [session.nextRecommendedAction.description, session.nextRecommendedAction.rationale] },
      { heading: 'Provenance', lines: [
        `Investigation ID: ${record.investigationId}`,
        `Source scientific run IDs: ${session.sourceScientificRunIds.join(', ')}`,
        `Engine version: ${session.provenance.engineVersion}`,
        `Dataset provenance: ${session.provenance.datasetProvenance}`,
      ] },
    ],
    reportTemplate: template.reportTemplate,
    originKind: 'canonical_agent_investigation',
    agentInvestigationId: record.investigationId,
    sourceInvestigationRoute: record.sourceInvestigationRoute,
  };
}

export function saveAgentInvestigationNotebookEntry(
  record: PersistedAgentInvestigation,
  templateMode: NotebookTemplateMode = 'research',
): AgentLinkedNotebookEntry {
  const entry = createAgentInvestigationNotebookEntry(record, templateMode);
  return saveNotebookEntry(entry) as AgentLinkedNotebookEntry;
}

export async function saveAgentInvestigationNotebookEntryDurably(record: PersistedAgentInvestigation,
  templateMode: NotebookTemplateMode = 'research'): Promise<AgentLinkedNotebookEntry> {
  return await saveNotebookEntryDurably(createAgentInvestigationNotebookEntry(record, templateMode)) as AgentLinkedNotebookEntry;
}
