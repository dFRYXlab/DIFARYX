/** Server authority for browser-computed science. Browser records below are read caches. */
import { makeRequest } from './client';
import { listProjects } from './projects';
import type { ProjectResponse } from './types';
import { recordNamespace, getRecordStorage } from '../../utils/recordNamespace';
import { assertUploadActive, type UploadProgress } from '../uploadService';
import { computeSha256FromArrayBuffer, computeSha256FromBlob } from '../../utils/cryptoSha256';
import { saveCanonicalDatasetRecord, getCanonicalDatasetRecord } from '../../utils/indexedDbStorage';
import { commitTechniqueProcessingRun, captureLocalProcessingStorage, restoreLocalProcessingStorage, type CommitTechniqueProcessingRunInput, type CommitTechniqueProcessingRunResult } from '../../data/canonicalProcessingCommit';
import { getUploadedRunById } from '../../data/uploadedSignalRuns';
import { cacheCanonicalDataset, cacheCompleteUploadedRun, cacheServerProject, cacheServerDatasetMetadata, cachedServerDatasetMetadata, resetServerCatalog, type CanonicalResultReference } from '../../data/canonicalScientificCache';
import { parseUploadedSignalText, type UploadedSignalRun, type CanonicalDatasetRecord, type TechniqueFeature, type UploadedSignalPoint, type Technique } from '../../data/uploadedSignalRuns';
import type { DemoProject } from '../../data/demoProjects';

export const usesServerScientificAuthority = () => import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server';
export function scientificOrganizationId(): string {
  const match = /^user:.*:org:(.*)$/.exec(recordNamespace());
  if (!match) throw new Error('Verified scientific record ownership is not ready');
  return decodeURIComponent(match[1]);
}
function request(path: string, options: Parameters<typeof makeRequest>[1] = {}) {
  return makeRequest(`/api/v1${path}`, { ...options, organizationId: scientificOrganizationId() });
}
export interface ServerProcessingResult {
  organizationId: string; projectId: string; datasetId: string; runId: string; resultId: string;
  sourceSha256: string; featureCount: number; createdAt: string; validationStatus: string;
  features: TechniqueFeature[]; outputPoints: UploadedSignalPoint[]; parameters: Record<string, unknown>;
  sourceContext: Partial<UploadedSignalRun>; technique: string; clientExecutionId: string;
  evidenceIds?: string[];
  runnerVersion?: string | null;
  executionKind?: 'initial' | 'parameter_change' | 'manual';
}
export interface ProjectScientificRecords {
  project: ProjectResponse;
  datasets: Array<{ dataset: ServerDataset; results: ServerProcessingResult[] }>;
}
/** Read existing project/Dataset/Run/Result authority without generating or executing science. */
export async function loadProjectScientificRecords(projectId: string, signal?: AbortSignal): Promise<ProjectScientificRecords> {
  const owner = recordNamespace();
  const project = await request(`/projects/${encodeURIComponent(projectId)}`, { signal }) as ProjectResponse;
  if (project.id !== projectId || project.organizationId !== scientificOrganizationId()) throw new Error('Project authority mismatch');
  const datasets: ProjectScientificRecords['datasets'] = [];
  const seenCursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await request(`/datasets?project_id=${encodeURIComponent(projectId)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal });
    if (!Array.isArray(page.items)) throw new Error('Invalid project Dataset catalog');
    for (const dataset of page.items as ServerDataset[]) {
      if (dataset.projectId !== projectId || dataset.organizationId !== project.organizationId) throw new Error('Dataset belongs to another project or organization');
      const listed = await request(`/datasets/${dataset.id}/processing-results`, { signal });
      if (!Array.isArray(listed.items)) throw new Error('Invalid project Result catalog');
      const results: ServerProcessingResult[] = [];
      for (const item of listed.items as Array<{ runId: string }>) {
        const result = await request(`/processing-results/${item.runId}`, { signal }) as ServerProcessingResult;
        validateResult(result, dataset.id, result.sourceSha256, projectId, dataset.technique);
        if (result.runId !== item.runId) throw new Error('Result does not match its listed run');
        if (!/^[a-f0-9]{64}$/.test(result.sourceSha256)
          || (dataset.clientChecksumSha256 && dataset.clientChecksumSha256 !== result.sourceSha256)
          || !Array.isArray(result.outputPoints) || result.outputPoints.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))
          || !result.sourceContext || !result.validationStatus
          || result.features.some(feature => !feature.id || typeof feature.label !== 'string' || !Number.isFinite(feature.position) || !Number.isFinite(feature.intensity))) {
          throw new Error('Stored Result shape or source identity is unavailable; no replacement science was generated');
        }
        results.push(result);
      }
      datasets.push({ dataset, results });
    }
    const next = page.nextCursor ?? null;
    if (next && (typeof next !== 'string' || seenCursors.has(next))) throw new Error('Project Dataset catalog cursor is invalid or repeated');
    if (next) seenCursors.add(next);
    cursor = next;
  } while (cursor);
  if (signal?.aborted || recordNamespace() !== owner) throw new DOMException('Account changed', 'AbortError');
  return { project, datasets };
}
export function canonicalResultReference(result: ServerProcessingResult): CanonicalResultReference {
  return { authority: 'server', organizationId: result.organizationId, projectId: result.projectId,
    datasetId: result.datasetId, runId: result.runId, resultId: result.resultId, sourceSha256: result.sourceSha256,
    featureCount: result.featureCount, createdAt: result.createdAt, validationStatus: result.validationStatus };
}
function validateResult(result: ServerProcessingResult, datasetId: string, sha256: string, projectId?: string | null, technique?: string) {
  if (!result || result.datasetId !== datasetId || result.sourceSha256 !== sha256 || !Array.isArray(result.features)
    || result.featureCount !== result.features.length || !result.runId || !result.resultId
    || result.organizationId !== scientificOrganizationId() || (projectId && result.projectId !== projectId)
    || (technique && result.technique?.toLowerCase() !== technique.toLowerCase())) {
    throw new Error('Canonical server result identity/count did not match its dataset');
  }
  if (!/^[a-f0-9]{64}$/.test(result.sourceSha256) || !Array.isArray(result.outputPoints)
    || result.outputPoints.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))
    || result.features.some(feature => !feature || !feature.id || typeof feature.label !== 'string'
      || !Number.isFinite(feature.position) || !Number.isFinite(feature.intensity))
    || !result.sourceContext || typeof result.sourceContext !== 'object' || Array.isArray(result.sourceContext)
    || !result.parameters || typeof result.parameters !== 'object' || Array.isArray(result.parameters)
    || !result.clientExecutionId || !result.createdAt || result.validationStatus !== 'not_run'
    || (result.sourceContext.id && result.sourceContext.id !== datasetId)
    || (result.sourceContext.projectId && result.sourceContext.projectId !== result.projectId)
    || (result.sourceContext.datasetSha256 && result.sourceContext.datasetSha256 !== sha256)) {
    throw new Error('Stored Result shape or provenance is unavailable; no replacement science was generated');
  }
}
export class ProcessingSaveError extends Error {
  constructor(message: string, readonly stage: 'FAILED' | 'COMPLETION_UNKNOWN', readonly clientExecutionId: string) {
    super(message); this.name = 'ProcessingSaveError';
  }
}
function equivalentJson(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}
function assertFiniteProvenance(value: unknown, executionId: string, visiting = new Set<object>()): void {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new ProcessingSaveError('Scientific provenance contains a non-finite number; no Result save was submitted.', 'FAILED', executionId);
  }
  if (value && typeof value === 'object') {
    if (visiting.has(value)) throw new ProcessingSaveError('Scientific provenance is cyclic; no Result save was submitted.', 'FAILED', executionId);
    visiting.add(value);
    Object.values(value).forEach(item => assertFiniteProvenance(item, executionId, visiting));
    visiting.delete(value);
  }
}
export class SourceUploadError extends Error {
  constructor(message: string, readonly stage: 'FAILED' | 'COMPLETION_UNKNOWN', readonly datasetId?: string, readonly uploadSessionId?: string, readonly retryStartsNewAttempt = false) {
    super(message); this.name = 'SourceUploadError';
  }
}
export async function uploadServerSource(projectId: string, run: UploadedSignalRun, file: File, onProgress?: UploadProgress, signal?: AbortSignal): Promise<UploadedSignalRun> {
  if (!projectId) throw new Error('Select a server project before uploading scientific data');
  const owner = recordNamespace();
  const organizationId = scientificOrganizationId();
  const assertCurrent = () => {
    assertUploadActive(signal);
    if (recordNamespace() !== owner) throw new DOMException('Upload belongs to a previous account or organization', 'AbortError');
  };
  assertCurrent();
  const sourceSha256 = await computeSha256FromBlob(file);
  assertCurrent();
  const send = async (path: string, options: Parameters<typeof makeRequest>[1] = {}) => {
    assertCurrent();
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 30000);
    try {
      const result = await makeRequest(`/api/v1${path}`, { ...options, organizationId,
        signal: signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal });
      assertCurrent();
      return result;
    } finally { clearTimeout(timer); }
  };
  const attemptKey = `source-upload-attempt:${projectId}:${run.technique}:${encodeURIComponent(file.name)}:${sourceSha256}`;
  const storage = getRecordStorage();
  const idempotencyKey = storage.getItem(attemptKey) ?? crypto.randomUUID();
  // Presentation-only retry token; the server alone authorizes/resolves the upload.
  storage.setItem(attemptKey, idempotencyKey);
  onProgress?.('UPLOADING');
  let reservation: any;
  try {
  reservation = await send('/datasets/upload/initiate', { method: 'POST', body: {
    projectId, technique: run.technique.toLowerCase(), displayFilename: file.name,
    declaredContentType: file.type || 'text/plain', byteSize: file.size,
    clientChecksumSha256: sourceSha256, idempotencyKey,
  } });
  if (!reservation.datasetId || !reservation.uploadSessionId) throw new Error('Invalid upload reservation');
  if (['failed', 'expired', 'cancelled'].includes(reservation.sessionStatus)) {
    storage.removeItem(attemptKey);
    throw new SourceUploadError(`The previous upload ${reservation.sessionStatus}; it cannot be resumed. Starting a new attempt creates a new Dataset/upload identity.`, 'FAILED', reservation.datasetId, reservation.uploadSessionId, true);
  }
  if (!['uploaded', 'finalized'].includes(reservation.sessionStatus)) {
    const streamed = await send(`/datasets/upload/${reservation.uploadSessionId}/stream`, { method: 'PUT', body: file });
    if (streamed.sessionStatus !== 'uploaded' || streamed.serverChecksumSha256 !== sourceSha256
      || streamed.byteSize !== file.size || streamed.uploadSessionId !== reservation.uploadSessionId) {
      throw new Error('Server source transfer did not confirm the expected bytes and checksum');
    }
  }
  assertCurrent();
  onProgress?.('FINALIZING');
  const finalized = await send(`/datasets/upload/${reservation.uploadSessionId}/finalize`, { method: 'POST' });
  if (finalized.sessionStatus !== 'finalized' || finalized.datasetId !== reservation.datasetId
    || finalized.uploadSessionId !== reservation.uploadSessionId || !finalized.originalObjectId) {
    throw new Error('Server did not confirm durable source finalization');
  }
  const dataset = await send(`/datasets/${reservation.datasetId}`);
  if (dataset.id !== reservation.datasetId || dataset.projectId !== projectId || dataset.organizationId !== organizationId
    || dataset.technique !== run.technique.toLowerCase() || dataset.byteSize !== file.size
    || dataset.clientChecksumSha256 !== sourceSha256 || dataset.originalObjectId !== finalized.originalObjectId) {
    throw new Error('Finalized source identity, ownership or checksum mismatch');
  }
  cacheServerDatasetMetadata({ id: reservation.datasetId, projectId, technique: run.technique.toLowerCase(), displayFilename: file.name,
    datasetStatus: finalized.datasetStatus, createdAt: run.createdAt });
  return { ...run, projectId, id: reservation.datasetId, datasetSha256: sourceSha256 };
  } catch (error) {
    if (error instanceof SourceUploadError && error.retryStartsNewAttempt) throw error;
    // Never erase the scoped Create token after uncertain transport completion.
    // Retrying the same bytes/key reconciles the existing server session.
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Upload unavailable';
    const uncertain = signal?.aborted || (error as { name?: string })?.name === 'AbortError'
      || ['DATABASE_UNAVAILABLE', 'INVALID_SERVER_RESPONSE'].includes((error as { errorCode?: string })?.errorCode ?? '')
      || error instanceof TypeError;
    throw new SourceUploadError(`${message}. ${uncertain ? 'Server completion is unknown' : 'Source save was not acknowledged'}; retry the same file to reconcile the existing attempt.`, uncertain ? 'COMPLETION_UNKNOWN' : 'FAILED', reservation?.datasetId, reservation?.uploadSessionId);
  }
}
export async function persistServerProcessing(
  run: UploadedSignalRun, features: TechniqueFeature[], parameters: Record<string, unknown>,
  outputPoints: UploadedSignalPoint[], executionKind: 'initial' | 'parameter_change' | 'manual',
  clientExecutionId: string,
  runnerVersion?: string,
): Promise<ServerProcessingResult> {
  const owner = recordNamespace();
  if (!run.datasetSha256) throw new Error('Verified source hash is required before saving a scientific result');
  const { points: _points, extractedFeatures: _features, canonicalResult: _reference, parameterSnapshot: _parameters, ...sourceContext } = run;
  const body = {
    clientExecutionId, sourceSha256: run.datasetSha256, executionKind, parameters,
    runnerVersion: runnerVersion ?? null, features, outputPoints, sourceContext,
  };
  // JSON.stringify would turn NaN/Infinity into null, losing executed provenance.
  assertFiniteProvenance(body, clientExecutionId);
  const acknowledged = (result: ServerProcessingResult) => {
    if (recordNamespace() !== owner) throw new Error('Scientific save response belongs to a previous account');
    validateResult(result, run.id, run.datasetSha256!, run.projectId, run.technique);
    if (result.clientExecutionId !== clientExecutionId) throw new Error('Scientific acknowledgement belongs to a different execution');
    if (!equivalentJson(result.parameters, parameters) || !equivalentJson(result.features, features)
      || !equivalentJson(result.outputPoints, outputPoints) || !equivalentJson(result.sourceContext, sourceContext)
      || result.executionKind !== executionKind || (result.runnerVersion ?? null) !== (runnerVersion ?? null)) {
      throw new Error('Scientific acknowledgement does not match the executed payload');
    }
    return result;
  };
  try {
    return acknowledged(await request(`/datasets/${run.id}/processing-results`, { method: 'POST', body }));
  } catch (error) {
    if (recordNamespace() !== owner) throw new ProcessingSaveError('Save response belongs to a previous account; acknowledgement is unknown in the original context.', 'COMPLETION_UNKNOWN', clientExecutionId);
    const failure = error as { message?: string; errorCode?: string };
    const rejected = ['AUTH_REQUIRED', 'ACCESS_DENIED', 'RESOURCE_NOT_FOUND', 'VALIDATION_ERROR', 'CONFLICT'].includes(failure.errorCode ?? '');
    if (rejected) throw new ProcessingSaveError(`${failure.message ?? 'Result save unavailable'}. Save was rejected.`, 'FAILED', clientExecutionId);
    // Only authorized reads reconcile an ambiguous response. Never compute or POST a replacement Result.
    try {
      const listed = await request(`/datasets/${run.id}/processing-results`);
      if (!Array.isArray(listed.items)) throw new Error('Invalid Result catalog');
      const existing = listed.items.find((item: { clientExecutionId?: string }) => item.clientExecutionId === clientExecutionId);
      if (existing) return acknowledged(await request(`/processing-results/${encodeURIComponent(existing.runId)}`));
    } catch { /* A failed read cannot prove that the write failed. */ }
    throw new ProcessingSaveError(`${failure.message ?? 'Result save unavailable'}. Save acknowledgement is unknown; reload to reconcile the authoritative Result.`, 'COMPLETION_UNKNOWN', clientExecutionId);
  }
}
export async function cacheSavedServerResult(record: CanonicalDatasetRecord, result: ServerProcessingResult) {
  if (result.organizationId !== scientificOrganizationId()) throw new Error('Scientific save response belongs to a different organization');
  validateResult(result, record.datasetInstanceId, record.contentSha256 ?? '', record.projectId, record.technique);
  const updated: CanonicalDatasetRecord = { ...record, projectId: result.projectId,
    canonicalResult: canonicalResultReference(result), extractedFeatures: result.features,
    parameterSnapshot: result.parameters, updatedAt: result.createdAt };
  cacheCanonicalDataset(updated);
  // A cache failure cannot revoke an acknowledged server save. Reload can recover from the server.
  try { await saveCanonicalDatasetRecord(updated); } catch { /* Optional browser cache. */ }
  return updated;
}
export async function commitTechniqueResultDurably(input: CommitTechniqueProcessingRunInput): Promise<CommitTechniqueProcessingRunResult> {
  if (!usesServerScientificAuthority()) {
    if (input.source !== 'user_uploaded') return commitTechniqueProcessingRun(input);
    const owner = recordNamespace();
    const record = await getCanonicalDatasetRecord(input.datasetId, { fresh: true });
    const previousSource = getUploadedRunById(input.datasetId);
    if (!record || !previousSource || record.datasetInstanceId !== input.datasetId || record.technique !== input.technique
      || (record.projectId ?? null) !== (input.projectId ?? null)) throw new Error('Canonical source does not match the selected dataset, technique or project. No result was saved.');
    const snapshot = captureLocalProcessingStorage();
    const committed = commitTechniqueProcessingRun(input);
    const intended = new Map(snapshot.before.map(([key]) => [key, snapshot.storage.getItem(key)]));
    try {
      const run = getUploadedRunById(input.datasetId);
      if (!run) throw new Error('Uploaded source association is unavailable');
      const saved = await saveCanonicalDatasetRecord({ ...record, extractedFeatures: run.extractedFeatures,
        parameterSnapshot: input.parameters, updatedAt: new Date().toISOString() });
      if (!saved.ok) throw new Error(saved.error ?? 'Canonical association transaction failed');
      if (recordNamespace() !== owner) throw new Error('Save acknowledgement belongs to a previous owner');
      return committed;
    } catch {
      const restored = restoreLocalProcessingStorage(snapshot, intended);
      if (restored && recordNamespace() === owner) cacheCompleteUploadedRun(previousSource);
      if (!restored) throw new Error('Local scientific save was not acknowledged and previous records could not be fully restored. Stop editing this dataset and review storage availability.');
      throw new Error('Canonical source association was not saved. Previous scientific records were preserved.');
    }
  }
  if (input.source !== 'user_uploaded') throw new Error('Server mode requires a project-owned dataset');
  const record = await getCanonicalDatasetRecord(input.datasetId);
  const run = getUploadedRunById(input.datasetId);
  if (!record || !run || !record.projectId) throw new Error('Server dataset source has not been restored');
  const features = input.detectedFeatures.map((feature, index) => ({ ...feature,
    id: feature.id ?? `${input.technique.toLowerCase()}-feature-${index}`, technique: input.technique,
    relativeIntensity: feature.relativeIntensity ?? feature.intensity, prominence: feature.prominence ?? feature.intensity,
    context: feature.context ?? feature.assignment ?? 'Detected feature',
  }));
  const result = await persistServerProcessing(run, features, { ...input.parameters, executionProvenance: {
    processingLog: input.processingLog, parameterSnapshot: input.parameterSnapshot,
    requestedBackgroundMethod: input.requestedBackgroundMethod, effectiveBackgroundMethod: input.effectiveBackgroundMethod,
    backgroundConverged: input.backgroundConverged, backgroundStatus: input.backgroundStatus, fallbackReason: input.fallbackReason,
  } }, input.outputData, 'manual', crypto.randomUUID(), input.processingAlgorithmVersion);
  await cacheSavedServerResult(record, result);
  // Customer results are never duplicated into localStorage ProcessingRun arrays.
  return { uploadedRunUpdated: true, evidence: [], analysisSession: null, processingRun: {
    id: result.runId, projectId: result.projectId, datasetId: result.datasetId, technique: input.technique,
    timestamp: result.createdAt, parameters: {}, outputData: result.outputPoints,
    detectedFeatures: result.features, evidence: [], log: input.processingLog, canonicalResult: canonicalResultReference(result),
  } };
}
export function serverProjectProjection(project: ProjectResponse): DemoProject {
  return { id: project.id, name: project.title, material: '', objective: project.description ?? '', techniques: [],
    techniqueMetadata: [], evidenceSources: [], status: 'Active', claimStatus: 'inconclusive',
    validationState: 'requires_validation', phase: 'Not evaluated', lastUpdated: project.updatedAt,
    createdDate: project.createdAt, summary: project.description ?? '', xrdPeaks: [], evidence: [],
    validationGaps: [], nextDecisions: [], recommendations: [], reportReadiness: {
      notebookReady: false, exportReady: false, readinessPercent: 0, label: 'No scientific result selected',
    }, notebook: { title: project.title, pipeline: [], peakDetection: 'Not run', phaseIdentification: 'Not evaluated' },
    history: [], workspace: 'xrd' };
}
export interface ServerDataset {
  id: string; projectId: string; technique: string; displayFilename: string;
  datasetStatus: string; createdAt: string;
  organizationId?: string; clientChecksumSha256?: string; objectPresent?: boolean;
}
export async function getAuthorizedServerDataset(datasetId: string, projectId?: string, signal?: AbortSignal): Promise<ServerDataset> {
  const owner = recordNamespace();
  const dataset = await request(`/datasets/${encodeURIComponent(datasetId)}`, { signal });
  if (owner !== recordNamespace() || dataset.organizationId !== scientificOrganizationId()
    || dataset.id !== datasetId || (projectId && dataset.projectId !== projectId)) throw new Error('Dataset ownership/context mismatch');
  return dataset as ServerDataset;
}
export async function recoverServerDataset(dataset: ServerDataset, signal?: AbortSignal, requestedRun?: string, selection?: { sourceOnly?: boolean }): Promise<CanonicalDatasetRecord> {
  const owner = recordNamespace();
  const bytes = await request(`/datasets/${dataset.id}/source`, { signal, responseType: 'binary' }) as ArrayBuffer;
  const sha256 = await computeSha256FromArrayBuffer(bytes);
  const parsed = parseUploadedSignalText(dataset.displayFilename, new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!parsed.ok) throw new Error('Stored dataset cannot be reconstructed with the current parser');
  if (selection?.sourceOnly && requestedRun) throw new Error('Raw source hydration cannot select a processing result');
  // Raw navigation does not infer a Result from history. Existing non-Workspace
  // callers retain their previous default recovery contract.
  const listed = selection?.sourceOnly ? null : await request(`/datasets/${dataset.id}/processing-results`, { signal });
  if (listed && !Array.isArray(listed.items)) throw new Error('Invalid Dataset Result catalog');
  const runId = selection?.sourceOnly ? undefined : requestedRun ?? listed?.items?.[0]?.runId;
  const result = runId ? await request(`/processing-results/${runId}`, { signal }) as ServerProcessingResult : null;
  if (result) {
    validateResult(result, dataset.id, sha256, dataset.projectId, dataset.technique);
    if (result.runId !== runId) throw new Error('Server returned a different processing run than requested');
  }
  const source = result?.sourceContext ?? {};
  const technique = (dataset.technique === 'raman' ? 'Raman' : dataset.technique.toUpperCase()) as Technique;
  const now = dataset.createdAt;
  const record: CanonicalDatasetRecord = {
    datasetInstanceId: dataset.id, projectId: dataset.projectId, sampleId: null,
    sampleName: source.sampleIdentity ?? dataset.displayFilename, contentSha256: sha256,
    contentIdentityStatus: 'VERIFIED_SOURCE_BYTES', fidelity: 'FULL_RESOLUTION', availability: 'AVAILABLE',
    parserContractVersion: 'DATA-R1B-v1', fileName: dataset.displayFilename, byteLength: bytes.byteLength,
    technique, sourceBytesRetained: true, originalSourceBlob: bytes, rawPoints: parsed.points,
    lockedContext: source.lockedContext ?? { sampleIdentity: dataset.displayFilename, technique,
      sourceDataset: dataset.displayFilename, xAxisLabel: 'X', yAxisLabel: 'Intensity', referenceScope: 'Not evaluated',
      claimBoundary: 'Processing does not establish material identity', confirmedAt: now },
    extractedFeatures: result?.features ?? [], evidenceQuality: source.evidenceQuality ?? {
      state: 'ready', label: result ? 'Processing completed' : 'Not processed', canInterpret: false, messages: [] },
    claimBoundary: source.claimBoundary ?? ['Scientific validation has not been performed'],
    canonicalResult: result ? canonicalResultReference(result) : undefined,
    parameterSnapshot: result?.parameters, createdAt: now, updatedAt: result?.createdAt ?? now,
  };
  if (signal?.aborted || recordNamespace() !== owner) throw new DOMException('Account changed', 'AbortError');
  cacheCanonicalDataset(record);
  try { await saveCanonicalDatasetRecord(record); } catch { /* Cache is not authority. */ }
  return record;
}
/** Restore project-owned records independently of browser caches before scientific views mount. */
export async function restoreServerScientificRecords(signal?: AbortSignal, datasetId?: string | null, runId?: string | null, selection?: { sourceOnly?: boolean }) {
  const owner = recordNamespace();
  const organizationId = scientificOrganizationId();
  resetServerCatalog();
  let cursor: string | undefined;
  do {
    const page = await listProjects(organizationId, { limit: 100, cursor }, signal);
    if (signal?.aborted || recordNamespace() !== owner) throw new DOMException('Account changed', 'AbortError');
    page.projects.forEach((project) => cacheServerProject(serverProjectProjection(project)));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  cursor = undefined;
  do {
    const page = await request(`/datasets?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal });
    if (signal?.aborted || recordNamespace() !== owner) throw new DOMException('Account changed', 'AbortError');
    for (const dataset of page.items as ServerDataset[]) {
      cacheServerDatasetMetadata(dataset);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  if (datasetId) {
    const dataset = cachedServerDatasetMetadata().find((item) => item.id === datasetId);
    if (!dataset) throw new Error('Requested project dataset is unavailable');
    if (!['pending_validation', 'validating', 'valid'].includes(dataset.datasetStatus)) throw new Error('Requested source is not available for scientific processing');
    // A browser cache is a presentation hint, never proof that a stored Result still exists or is intact.
    await recoverServerDataset(dataset, signal, runId ?? undefined, selection);
  }
}
