import { getRecordStorage } from '../utils/recordNamespace';
import type { CanonicalRunBinding } from '../components/agent-demo/agentRunFoundation';
import { assertAgentPersistenceAllowed } from '../components/agent-demo/agentRunFoundation';
import type { AgentRunSession } from '../types/canonicalScientificRun';
import { getAllRuns } from './runModel';
import { cachedCanonicalDataset } from './canonicalScientificCache';
import { cachedAuthoredRecords, cachedAuthoredRecord } from './authoredRecordCache';
import { saveProjectAuthoredRecord, authoredRecordRoute } from '../services/api/authoredRecords';

export const AGENT_INVESTIGATION_STORAGE_KEY = 'difaryx-agent-investigations:v1';

export type InvestigationTechnique =
  | 'XRD'
  | 'XPS'
  | 'FTIR'
  | 'Raman'
  | 'MULTI';

export function normalizeInvestigationTechnique(raw: string): InvestigationTechnique {
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (upper === 'XRD') return 'XRD';
  if (upper === 'XPS') return 'XPS';
  if (upper === 'FTIR') return 'FTIR';
  if (upper === 'RAMAN') return 'Raman';
  if (upper === 'MULTI') return 'MULTI';
  throw new Error(`Unsupported investigation technique: ${raw}`);
}

export function isInvestigationTechnique(value: unknown): value is InvestigationTechnique {
  return value === 'XRD' || value === 'XPS' || value === 'FTIR' || value === 'Raman' || value === 'MULTI';
}

export interface PersistedAgentInvestigation {
  schemaVersion: 1;
  recordKind: 'canonical_agent_investigation';
  investigationId: string;
  projectId: string;
  projectLabel: string;
  sampleIdentity: string;
  datasetId: string;
  sourceLabel: string;
  technique: InvestigationTechnique;
  objective: AgentRunSession['objective']['interpretedType'];
  authority: 'BOUNDED';
  createdAt: string;
  completedAt?: string;
  savedAt: string;
  sourceInvestigationRoute: string;
  binding: CanonicalRunBinding;
}

export interface LegacyAgentRunSummary {
  recordKind: 'legacy_agent_summary';
  runId: string;
  projectId: string;
  createdAt: string;
  mission: string;
}

export function resolveAgentProjectLabel(projectId: string, projectLabel: string): string {
  return projectId.trim() ? projectLabel.trim() || projectId : 'No project';
}

interface InvestigationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): InvestigationStorage {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') return { getItem: () => null,
    setItem: () => { throw new Error('Customer records must be saved to the server'); } };
  if (typeof window === 'undefined' || !window.localStorage) {
    throw new Error('Canonical investigation storage is unavailable.');
  }
  return getRecordStorage();
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertCanonicalBinding(binding: CanonicalRunBinding): void {
  assertAgentPersistenceAllowed(binding);
  const { session, submitted, source } = binding;
  if (!session.runId || session.executionState !== 'COMPLETED') {
    throw new Error('Only a completed canonical AgentRunSession can be saved.');
  }

  const submittedTechnique = normalizeInvestigationTechnique(submitted.technique);
  const sourceTechnique = normalizeInvestigationTechnique(source.technique);

  if (submittedTechnique !== 'MULTI') {
    if (submittedTechnique !== sourceTechnique) {
      throw new Error(`Technique mismatch: submitted technique (${submitted.technique}) does not match source technique (${source.technique}).`);
    }
  }

  if (submitted.datasetId !== source.datasetId || !session.sourceScientificRunIds.includes(source.datasetId)) {
    throw new Error('Canonical investigation source identity is inconsistent.');
  }
  if (source.canonicalResult && (source.canonicalResult.datasetId !== source.datasetId
    || source.canonicalResult.projectId !== submitted.projectId)) {
    throw new Error('Investigation canonical result belongs to a different scientific source.');
  }
  if (!source.dataPoints.length && !source.canonicalResult) {
    throw new Error('Canonical investigation source graph is unavailable.');
  }

  const evidenceIds = new Set(session.evidence.map((item) => item.evidenceId));
  const claimIds = new Set(session.claims.map((item) => item.claimId));
  const gapIds = new Set(session.validationGaps.map((item) => item.gapId));
  if (evidenceIds.size !== session.evidence.length || claimIds.size !== session.claims.length || gapIds.size !== session.validationGaps.length) {
    throw new Error('Canonical investigation contains duplicate scientific record IDs.');
  }

  if (submittedTechnique === 'MULTI') {
    if (!session.evidence || session.evidence.length === 0) {
      throw new Error('MULTI investigation must contain at least one evidence item.');
    }
    const VALID_SINGLE_TECHNIQUES = new Set(['XRD', 'XPS', 'FTIR', 'Raman']);
    for (const item of session.evidence) {
      if (!item.evidenceId || !item.evidenceId.trim()) {
        throw new Error('Evidence item must have a non-empty evidenceId.');
      }
      const itemTech = normalizeInvestigationTechnique(item.technique);
      if (!VALID_SINGLE_TECHNIQUES.has(itemTech)) {
        throw new Error(`Evidence item ${item.evidenceId} technique ${item.technique} is not a valid single technique.`);
      }
      const itemData = (item.data || {}) as Record<string, unknown>;
      const itemProject = (itemData.projectId ?? itemData.project ?? submitted.projectId) as string;
      const itemSample = (itemData.sampleIdentity ?? itemData.sampleName ?? itemData.sample ?? submitted.sampleIdentity) as string;
      const itemDataset = (itemData.datasetId ?? itemData.dataset ?? source.datasetId) as string;

      if (itemProject !== submitted.projectId) {
        throw new Error(`Evidence item ${item.evidenceId} project identity mismatch: ${itemProject} !== ${submitted.projectId}`);
      }
      if (itemSample !== submitted.sampleIdentity) {
        throw new Error(`Evidence item ${item.evidenceId} sample identity mismatch: ${itemSample} !== ${submitted.sampleIdentity}`);
      }
      if (!session.sourceScientificRunIds.includes(itemDataset) && itemDataset !== source.datasetId) {
        throw new Error(`Evidence item ${item.evidenceId} dataset identity mismatch: ${itemDataset}`);
      }
    }
  }

  session.claims.forEach((claim) => {
    if (!claim.supportingEvidenceIds.length || claim.supportingEvidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new Error(`Claim ${claim.claimId} has an invalid evidence relationship.`);
    }
  });
  session.contradictions.forEach((conflict) => {
    if (conflict.involvedEvidenceIds?.some((id) => !evidenceIds.has(id))) {
      throw new Error(`Contradiction ${conflict.contradictionId} has an invalid evidence relationship.`);
    }
  });
  if (session.decision.justifyingClaimIds.some((id) => !claimIds.has(id))
    || session.decision.justifyingGapIds.some((id) => !gapIds.has(id))) {
    throw new Error('Canonical decision references an unknown claim or validation gap.');
  }
}

function assertPersistedRecord(record: PersistedAgentInvestigation): void {
  assertCanonicalBinding(record.binding);
  if (record.investigationId !== record.binding.session.runId
    || record.projectId !== record.binding.submitted.projectId
    || record.sampleIdentity !== record.binding.submitted.sampleIdentity
    || record.datasetId !== record.binding.source.datasetId
    || record.sourceLabel !== record.binding.source.sourceLabel) {
    throw new Error('Persisted investigation identity does not match its canonical binding.');
  }
}

function isPersistedAgentInvestigation(value: unknown): value is PersistedAgentInvestigation {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<PersistedAgentInvestigation>;
  return record.schemaVersion === 1
    && record.recordKind === 'canonical_agent_investigation'
    && typeof record.investigationId === 'string'
    && typeof record.projectId === 'string'
    && isInvestigationTechnique(record.technique)
    && record.authority === 'BOUNDED'
    && !!record.binding;
}

function readRecords(storage: InvestigationStorage, strict = false): PersistedAgentInvestigation[] {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') {
    return cachedAuthoredRecords('investigation').map(record => ({ ...clone(record.payload) as PersistedAgentInvestigation,
      sourceInvestigationRoute: authoredRecordRoute(record) }));
  }
  try {
    const raw = storage.getItem(AGENT_INVESTIGATION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error('Canonical investigation store is not an array.');
    return parsed.filter(isPersistedAgentInvestigation).map((record) => ({
      ...clone(record),
      projectLabel: resolveAgentProjectLabel(record.projectId, record.projectLabel),
    }));
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

function completedAt(session: AgentRunSession): string | undefined {
  const timestamps = session.toolExecutions
    .map((execution) => execution.completedAt)
    .filter((value): value is string => !!value)
    .sort();
  return timestamps.length > 0 ? timestamps[timestamps.length - 1] : undefined;
}

export function buildAgentInvestigationRoute(record: Pick<PersistedAgentInvestigation, 'projectId' | 'investigationId'>): string {
  const query = new URLSearchParams({
    project: record.projectId,
    mode: import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? 'user' : 'demo',
    investigation: record.investigationId,
  });
  return `/demo/agent?${query.toString()}`;
}

/** Customer source arrays are resolved from the exact server result, never this authored draft. */
function storageBinding(binding: CanonicalRunBinding): CanonicalRunBinding {
  const stored = clone(binding);
  if (stored.source.canonicalResult?.authority === 'server') {
    stored.source.dataPoints = [];
    stored.source.detectedFeatures = [];
  }
  return stored;
}

function bindingSignature(binding: CanonicalRunBinding): string {
  return JSON.stringify(storageBinding(binding), (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

function restoreCanonicalSource(record: PersistedAgentInvestigation): PersistedAgentInvestigation | null {
  const ref = record.binding.source.canonicalResult;
  if (!ref) return clone(record);
  const canonical = cachedCanonicalDataset(ref.datasetId);
  if (!canonical || canonical.canonicalResult?.resultId !== ref.resultId
    || canonical.canonicalResult.runId !== ref.runId || canonical.contentSha256 !== ref.sourceSha256
    || canonical.projectId !== ref.projectId || canonical.canonicalResult.organizationId !== ref.organizationId
    || canonical.extractedFeatures.length !== ref.featureCount) return null;
  const restored = clone(record);
  restored.binding.source.dataPoints = (canonical.rawPoints ?? []).map((point) => ({ ...point }));
  restored.binding.source.detectedFeatures = canonical.extractedFeatures.map((feature) => ({ ...feature }));
  return restored;
}

export function saveCanonicalAgentInvestigation(
  binding: CanonicalRunBinding,
  projectLabel: string,
  storage?: InvestigationStorage,
): PersistedAgentInvestigation {
  assertAgentPersistenceAllowed(binding);
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') throw new Error('Use the project server save; browser storage is not customer authority');
  assertCanonicalBinding(binding);
  storage ??= getDefaultStorage();
  const existingRecords = readRecords(storage, true);
  const existing = existingRecords.find((record) => record.investigationId === binding.session.runId);
  const scientificPayload = JSON.stringify(storageBinding(binding));

  if (existing) {
    if (JSON.stringify(storageBinding(existing.binding)) !== scientificPayload) {
      throw new Error('A different canonical investigation already exists for this immutable run ID.');
    }
    const restored = restoreCanonicalSource(existing);
    if (!restored) throw new Error('Restore the canonical server result before reopening this investigation.');
    return restored;
  }

  const record = buildInvestigationRecord(binding, projectLabel);
  storage.setItem(AGENT_INVESTIGATION_STORAGE_KEY, JSON.stringify([...existingRecords, record].map((item) => ({ ...item, binding: storageBinding(item.binding) }))));

  const confirmed = readRecords(storage, true).find((item) => item.investigationId === record.investigationId);
  if (!confirmed) throw new Error('Canonical investigation storage did not confirm the saved record.');
  return { ...clone(confirmed), binding: clone(binding) };
}

function buildInvestigationRecord(binding: CanonicalRunBinding, projectLabel: string): PersistedAgentInvestigation {
  const canonicalTech = normalizeInvestigationTechnique(binding.submitted.technique);
  const savedAt = new Date().toISOString();
  const record: PersistedAgentInvestigation = {
    schemaVersion: 1,
    recordKind: 'canonical_agent_investigation',
    investigationId: binding.session.runId,
    projectId: binding.submitted.projectId,
    projectLabel: resolveAgentProjectLabel(binding.submitted.projectId, projectLabel),
    sampleIdentity: binding.submitted.sampleIdentity,
    datasetId: binding.source.datasetId,
    sourceLabel: binding.source.sourceLabel,
    technique: canonicalTech,
    objective: binding.session.objective.interpretedType,
    authority: 'BOUNDED',
    createdAt: binding.session.createdAt,
    completedAt: completedAt(binding.session),
    savedAt,
    sourceInvestigationRoute: '',
    binding: clone(binding),
  };
  record.sourceInvestigationRoute = buildAgentInvestigationRoute(record);
  if (binding.source.canonicalResult) {
    const query = new URLSearchParams(record.sourceInvestigationRoute.split('?')[1]);
    query.set('dataset', binding.source.canonicalResult.datasetId);
    query.set('canonicalRun', binding.source.canonicalResult.runId);
    record.sourceInvestigationRoute = `/demo/agent?${query.toString()}`;
  }
  return record;
}

export async function saveCanonicalAgentInvestigationDurably(binding: CanonicalRunBinding, projectLabel: string): Promise<PersistedAgentInvestigation> {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'server') return saveCanonicalAgentInvestigation(binding, projectLabel);
  assertCanonicalBinding(binding);
  const ref = binding.source.canonicalResult;
  if (!ref) throw new Error('Save a canonical project scientific result before saving an investigation');
  const existing = cachedAuthoredRecord(binding.session.runId, 'investigation');
  if (existing && bindingSignature(existing.payload.binding) !== bindingSignature(binding)) {
    throw new Error('A different canonical investigation already exists for this immutable run ID.');
  }
  const record = existing ? clone(existing.payload) as PersistedAgentInvestigation : buildInvestigationRecord(binding, projectLabel);
  const saved = await saveProjectAuthoredRecord({ kind: 'investigation', clientRecordId: record.investigationId,
    projectId: record.projectId, title: `${record.sourceLabel} investigation`,
    payload: { ...record, binding: storageBinding(binding) }, refs: [ref] });
  return { ...clone(saved.payload) as PersistedAgentInvestigation, binding: clone(binding), sourceInvestigationRoute: authoredRecordRoute(saved) };
}

export function getCanonicalAgentInvestigation(
  investigationId: string,
  storage: InvestigationStorage = getDefaultStorage(),
): PersistedAgentInvestigation | null {
  const record = readRecords(storage).find((item) => item.investigationId === investigationId);
  if (!record) return null;
  try {
    assertPersistedRecord(record);
    return restoreCanonicalSource(record);
  } catch {
    return null;
  }
}

export function listCanonicalAgentInvestigations(
  storage: InvestigationStorage = getDefaultStorage(),
): PersistedAgentInvestigation[] {
  return readRecords(storage)
    .filter((record) => {
      try {
        assertPersistedRecord(record);
        return true;
      } catch {
        return false;
      }
    })
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
    .map(clone);
}

export function listLegacyAgentRunSummaries(): LegacyAgentRunSummary[] {
  const canonicalIds = new Set(listCanonicalAgentInvestigations().map((record) => record.investigationId));
  return getAllRuns()
    .filter((run) => !canonicalIds.has(run.id))
    .map((run) => ({
      recordKind: 'legacy_agent_summary',
      runId: run.id,
      projectId: run.projectId,
      createdAt: run.createdAt,
      mission: run.mission,
    }));
}
