import type { DemoDataset } from '../../data/demoProjects';
import type {
  AgentExecutionState,
  AgentRunSession,
} from '../../types/canonicalScientificRun';

export interface AgentDraftIdentity {
  projectId: string;
  sampleIdentity: string;
  objective: string;
  datasetId: string;
  sourceLabel: string;
  technique: string;
}

export interface CanonicalRunSource {
  sourceOrigin?: string;
  syntheticDemo?: import('../../data/xpsSyntheticDemoSource').XpsSyntheticDemoContext | import('../../data/ftirSyntheticDemoSource').FtirSyntheticDemoContext | import('../../data/ramanSyntheticDemoSource').RamanSyntheticDemoContext;
  fidelity?: 'FULL_RESOLUTION' | 'LEGACY_COMPACTED';
  sourceContentSha256?: string | null;
  acquisitionContext?: {
    mode: string;
    experimentId: string;
    projectId: string;
    datasetId: string;
    technique: 'XPS' | 'FTIR' | 'Raman';
    userConfirmed: boolean;
    recordedAt: string;
    origin: 'linked_experiment_condition';
    /** Existing acquisition record, never synthesized from a user confirmation/default. */
    parameterContext?: import('../../data/parameterDefinitions').CanonicalParameterContext;
  };
  canonicalResult?: import('../../data/canonicalScientificCache').CanonicalResultReference;
  datasetId: string;
  projectId: string;
  sampleIdentity: string;
  sourceLabel: string;
  technique: string;
  xLabel: string;
  yLabel: string;
  dataPoints: Array<{ x: number; y: number }>;
  detectedFeatures: Array<{
    position: number;
    intensity: number;
    label?: string;
    fwhm?: number;
  }>;
}

export interface CanonicalRunBinding {
  session: AgentRunSession;
  submitted: AgentDraftIdentity;
  source: CanonicalRunSource;
}

export const XPS_AGENT_PERSISTENCE_UNAVAILABLE = 'XPS Survey Agent investigations are in-memory only. Saving investigations, Notebook entries and Report previews is unavailable under this amendment.';
export function assertAgentPersistenceAllowed(binding: CanonicalRunBinding): void {
  // Legacy MULTI reading/writing is retained; no Fusion execution is enabled.
  const legacyMulti = binding.submitted.technique.trim().toUpperCase() === 'MULTI'
    && !binding.session.executionKind && !['XPS_SURVEY_SCREENING', 'FTIR_BAND_SCREENING', 'RAMAN_PEAK_SCREENING'].includes(binding.session.objective.interpretedType);
  if ([binding.source.technique, binding.submitted.technique].some(t => t.trim().toUpperCase() === 'RAMAN')
    || binding.session.executionKind === 'raman_peaks' || binding.session.objective.interpretedType === 'RAMAN_PEAK_SCREENING'
    || binding.session.evidence.some(e => e.technique === 'raman' || (!legacyMulti && String(e.technique).trim().toLowerCase() === 'raman'))) {
    throw new Error('Raman Agent investigations are in-memory only. Save, Notebook and Report handoff are unavailable under this amendment.');
  }
  if ([binding.source.technique, binding.submitted.technique].some(t => t.trim().toUpperCase() === 'FTIR')
    || binding.session.executionKind === 'ftir_bands' || binding.session.objective.interpretedType === 'FTIR_BAND_SCREENING'
    || binding.session.evidence.some(e => e.technique === 'ftir' || (!legacyMulti && String(e.technique).trim().toLowerCase() === 'ftir'))) {
    throw new Error('FTIR Agent investigations are in-memory only. Save, Notebook and Report handoff are unavailable under this amendment.');
  }
  // Preserve the pre-existing legacy MULTI reader/writer contract; this does not enable Fusion execution.
  if (binding.source.syntheticDemo || binding.source.technique.trim().toUpperCase() === 'XPS' || binding.submitted.technique.trim().toUpperCase() === 'XPS'
    || binding.session.executionKind === 'xps_survey' || binding.session.objective.interpretedType === 'XPS_SURVEY_SCREENING'
    || binding.session.evidence.some(e => e.technique === 'xps' || (!legacyMulti && String(e.technique).trim().toLowerCase() === 'xps'))) {
    throw new Error(XPS_AGENT_PERSISTENCE_UNAVAILABLE);
  }
}

export function isSupportedAgentSource(technique: string, pointCount: number): boolean {
  return technique.trim().toUpperCase() === 'XRD' && pointCount > 0;
}

export function createAgentDraftIdentity(input: AgentDraftIdentity): AgentDraftIdentity {
  return {
    ...input,
    projectId: input.projectId.trim(),
    sampleIdentity: input.sampleIdentity.trim(),
    objective: input.objective.trim(),
    datasetId: input.datasetId.trim(),
    sourceLabel: input.sourceLabel.trim(),
    technique: input.technique.trim().toUpperCase(),
  };
}

export function createCanonicalRunBinding(
  session: AgentRunSession,
  submitted: AgentDraftIdentity,
  dataset: DemoDataset,
): CanonicalRunBinding {
  if (session.executionState !== 'COMPLETED') {
    throw new Error('Only a completed Agent investigation can be bound as a result.');
  }
  if (submitted.datasetId !== dataset.id) {
    throw new Error('Submitted Agent dataset does not match the bound graph source.');
  }
  if (!(session.executionKind ? session.sourceDatasetIds : session.sourceScientificRunIds)?.includes(submitted.datasetId)) {
    throw new Error('Canonical AgentRunSession does not reference the submitted dataset.');
  }
  if (session.executionKind && (session.sourceIdentity?.projectId !== submitted.projectId
    || dataset.projectId !== submitted.projectId || submitted.technique !== session.sourceIdentity?.technique
    || dataset.technique !== session.sourceIdentity?.technique || session.sourceIdentity?.datasetId !== dataset.id
    || session.sourceIdentity.sourceLabel !== submitted.sourceLabel)) {
    throw new Error(`${session.sourceIdentity?.technique ?? 'Agent'} investigation source identity does not match its submitted draft.`);
  }

  return {
    session,
    submitted: createAgentDraftIdentity(submitted),
    source: {
      ...(session.executionKind ? structuredClone((dataset as DemoDataset & { agentSourceContext?: Pick<CanonicalRunSource, 'fidelity' | 'acquisitionContext' | 'sourceContentSha256' | 'sourceOrigin' | 'syntheticDemo'> }).agentSourceContext ?? {}) : {}),
      canonicalResult: dataset.canonicalResult,
      datasetId: dataset.id,
      projectId: submitted.projectId,
      sampleIdentity: submitted.sampleIdentity,
      sourceLabel: submitted.sourceLabel,
      technique: submitted.technique,
      xLabel: dataset.xLabel,
      yLabel: dataset.yLabel,
      dataPoints: dataset.dataPoints.map((point) => ({ ...point })),
      detectedFeatures: dataset.detectedFeatures.map((feature) => ({
        position: feature.position,
        intensity: feature.intensity,
        label: feature.label,
        fwhm: 'fwhm' in feature && typeof feature.fwhm === 'number' ? feature.fwhm : undefined,
      })),
    },
  };
}

export function isCanonicalRunCurrentForDraft(
  binding: CanonicalRunBinding | null,
  draft: AgentDraftIdentity,
): boolean {
  if (!binding) return false;
  const normalized = createAgentDraftIdentity(draft);
  const submitted = binding.submitted;
  return submitted.projectId === normalized.projectId
    && submitted.sampleIdentity === normalized.sampleIdentity
    && submitted.objective === normalized.objective
    && submitted.datasetId === normalized.datasetId
    && submitted.sourceLabel === normalized.sourceLabel
    && submitted.technique === normalized.technique;
}

/** XPS metadata and arrays may change without changing a catalog ID. Never retain stale evidence. */
export function isCanonicalRunCurrentForSource(binding: CanonicalRunBinding | null, source: CanonicalRunSource | null): boolean {
  if (!binding?.session.executionKind) return true;
  if (!source) return false;
  const recorded = binding.source;
  return source.projectId === recorded.projectId && source.datasetId === recorded.datasetId && source.sourceLabel === recorded.sourceLabel
    && (binding.session.executionKind !== 'raman_peaks' || source.fidelity === recorded.fidelity)
    && source.technique === recorded.technique && source.xLabel === recorded.xLabel && source.yLabel === recorded.yLabel
    && source.sourceContentSha256 === recorded.sourceContentSha256
    && source.sourceOrigin === recorded.sourceOrigin
    && JSON.stringify(source.syntheticDemo) === JSON.stringify(recorded.syntheticDemo)
    && JSON.stringify(source.acquisitionContext) === JSON.stringify(recorded.acquisitionContext)
    && JSON.stringify(source.canonicalResult) === JSON.stringify(recorded.canonicalResult)
    && source.dataPoints.length === recorded.dataPoints.length
    && source.dataPoints.every((p, i) => p.x === recorded.dataPoints[i].x && p.y === recorded.dataPoints[i].y);
}

export function getAgentExecutionLabel(state: AgentExecutionState, technique = 'XRD'): string {
  const labels: Record<AgentExecutionState, string> = {
    IDLE: 'Ready',
    PLANNING: 'Planning investigation',
    INGESTING: `Reading ${technique} source`,
    RUNNING_TOOL: `Running ${technique} analysis`,
    EVIDENCE_READY: 'Evidence assembled',
    BOUNDING_CLAIMS: 'Bounding scientific claims',
    IDENTIFYING_GAPS: 'Identifying validation gaps',
    DECISION_READY: 'Decision prepared',
    COMPLETED: 'Investigation complete',
    FAILED: 'Investigation failed',
  };
  return labels[state];
}
