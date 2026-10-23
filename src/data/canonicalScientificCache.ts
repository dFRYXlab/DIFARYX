/** Ephemeral, account-scoped read projections. Neither ownership nor durability lives here. */
import { recordNamespace } from '../utils/recordNamespace';
import type { CanonicalDatasetRecord, UploadedSignalRun } from './uploadedSignalRuns';
import type { DemoProject } from './demoProjects';

export interface CanonicalResultReference {
  authority: 'server'; organizationId: string; projectId: string; datasetId: string;
  runId: string; resultId: string; sourceSha256: string; featureCount: number;
  createdAt: string; validationStatus: string;
}
let owner = '';
const datasets = new Map<string, CanonicalDatasetRecord>();
const runs = new Map<string, UploadedSignalRun>();
const projects = new Map<string, DemoProject>();
export interface ServerDatasetMetadata { id: string; projectId: string; technique: string; displayFilename: string; datasetStatus: string; createdAt: string }
const serverDatasets = new Map<string, ServerDatasetMetadata>();
function ensureOwner() {
  let next = '';
  try { next = recordNamespace(); } catch { /* No verified owner => empty read projection. */ }
  if (next !== owner) { datasets.clear(); runs.clear(); projects.clear(); serverDatasets.clear(); owner = next; }
  return Boolean(next);
}
export function clearCanonicalReadCache() { datasets.clear(); runs.clear(); projects.clear(); serverDatasets.clear(); owner = ''; }
export function cacheServerDatasetMetadata(dataset: ServerDatasetMetadata) { if (!ensureOwner()) throw new Error('Verified scientific ownership is not ready'); serverDatasets.set(dataset.id, dataset); }
export function cachedServerDatasetMetadata() { ensureOwner(); return [...serverDatasets.values()]; }
export function resetServerCatalog() { ensureOwner(); projects.clear(); serverDatasets.clear(); }
export function cacheCanonicalDataset(record: CanonicalDatasetRecord) {
  if (!ensureOwner()) throw new Error('Verified scientific ownership is not ready');
  datasets.set(record.datasetInstanceId, record);
  runs.set(record.datasetInstanceId, {
    id: record.datasetInstanceId, projectId: record.projectId ?? undefined, sourceType: 'uploaded', fileName: record.fileName, technique: record.technique,
    sampleIdentity: record.sampleName ?? record.fileName, xAxisLabel: record.lockedContext.xAxisLabel,
    yAxisLabel: record.lockedContext.yAxisLabel, points: [...(record.rawPoints ?? [])],
    extractedFeatures: [...record.extractedFeatures], evidenceQuality: record.evidenceQuality,
    claimBoundary: record.claimBoundary, lockedContext: record.lockedContext, createdAt: record.createdAt,
    datasetSha256: record.contentSha256, canonicalResult: record.canonicalResult,
    featureCount: record.extractedFeatures.length,
    parameterSnapshot: record.parameterSnapshot,
  });
}
export function cachedCanonicalDataset(id: string) { ensureOwner(); return datasets.get(id) ?? null; }
export function cachedCanonicalDatasets() { ensureOwner(); return [...datasets.values()]; }
export function cachedUploadedRuns() { ensureOwner(); return [...runs.values()]; }
export function cachedUploadedRun(id: string) { ensureOwner(); return runs.get(id) ?? null; }
export function cacheCompleteUploadedRun(run: UploadedSignalRun) { if (!ensureOwner()) throw new Error('Verified scientific ownership is not ready'); runs.set(run.id, run); }
export function cacheServerProject(project: DemoProject) { if (!ensureOwner()) throw new Error('Verified scientific ownership is not ready'); projects.set(project.id, project); }
export function cachedServerProject(id?: string | null) { ensureOwner(); return id ? projects.get(id) ?? null : null; }
export function cachedServerProjects() { ensureOwner(); return [...projects.values()]; }
export function evictCanonicalReadCache(id: string) { ensureOwner(); datasets.delete(id); runs.delete(id); }
export function emptyScientificProject(id = 'unselected', name = 'User Workspace'): DemoProject {
  return { id, name, material: '', objective: '', techniques: [], techniqueMetadata: [], evidenceSources: [],
    status: 'No result selected', claimStatus: 'inconclusive', validationState: 'requires_validation', phase: 'Not evaluated',
    lastUpdated: '', createdDate: '', summary: '', xrdPeaks: [], evidence: [], validationGaps: [], nextDecisions: [],
    recommendations: [], reportReadiness: { notebookReady: false, exportReady: false, readinessPercent: 0, label: 'Not evaluated' },
    notebook: { title: name, pipeline: [], peakDetection: 'Not run', phaseIdentification: 'Not evaluated' }, history: [], workspace: 'xrd' };
}
