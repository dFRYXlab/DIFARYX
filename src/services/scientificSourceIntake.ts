import { persistCanonicalUploadedDataset, saveUploadedSignalRun, type UploadedSignalRun } from '../data/uploadedSignalRuns';
import { recordNamespace } from '../utils/recordNamespace';
import { parseSignalFile, assertUploadActive, type UploadProgress } from './uploadService';
import { usesServerScientificAuthority, uploadServerSource, recoverServerDataset } from './api/scientificRecords';
import { computeSha256FromBlob } from '../utils/cryptoSha256';

// Only an acknowledged operation in this runtime can skip a repeated upload.
// Neither cached Dataset IDs nor arbitrary run fields are durable acknowledgement.
const acknowledged = new WeakMap<UploadedSignalRun, { owner: string; projectId?: string | null; hash: string }>();

/** Shared existing source-ingestion contract for technique and Analysis New entry points. */
export async function ingestScientificSource(run: UploadedSignalRun, file: File, projectId?: string | null, onProgress?: UploadProgress, signal?: AbortSignal) {
  const owner = recordNamespace();
  const assertCurrent = () => { assertUploadActive(signal); if (recordNamespace() !== owner) throw new DOMException('Source intake belongs to a previous account', 'AbortError'); };
  assertCurrent();
  const { parsed } = await parseSignalFile(file, run.technique, signal);
  const hash = await computeSha256FromBlob(file);
  assertCurrent();
  const previous = acknowledged.get(run);
  if (previous) {
    if (previous.owner !== owner || previous.projectId !== projectId || previous.hash !== hash) throw new Error('Acknowledged source belongs to another file or project');
    onProgress?.('SAVED', run);
    return { run, rawPoints: parsed.points, ingestResult: { ok: true as const } };
  }
  if (usesServerScientificAuthority()) {
    run = await uploadServerSource(projectId ?? '', run, file, onProgress, signal);
    acknowledged.set(run, { owner, projectId, hash });
    onProgress?.('SAVED', run);
  }
  if (recordNamespace() !== owner) throw new Error('Source intake belongs to a previous account');
  assertCurrent();
  const ingestResult = await persistCanonicalUploadedDataset({ fileName: file.name, technique: run.technique, file,
    run, rawPoints: parsed.points, projectId });
  if (!ingestResult.ok) {
    if (!usesServerScientificAuthority()) throw new Error(ingestResult.error ?? 'Local source storage failed');
    await recoverServerDataset({ id: run.id, projectId: projectId!, technique: run.technique.toLowerCase(),
      displayFilename: file.name, datasetStatus: 'pending_validation', createdAt: run.createdAt });
  }
  if (recordNamespace() !== owner) throw new Error('Source intake belongs to a previous account');
  assertCurrent();
  acknowledged.set(run, { owner, projectId, hash });
  onProgress?.('SAVED', run);
  try { saveUploadedSignalRun(run); } catch { /* The acknowledged canonical save remains authoritative. */ }
  return { run, rawPoints: parsed.points, ingestResult };
}
