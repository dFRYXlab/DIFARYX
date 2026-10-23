import { makeRequest } from './client';
import { scientificOrganizationId } from './scientificRecords';
import { recordNamespace } from '../../utils/recordNamespace';
import { cacheAuthoredRecord, cachedAuthoredRecord, clearAuthoredReadCache, type AuthoredRecordType, type ServerAuthoredRecord } from '../../data/authoredRecordCache';
import type { CanonicalResultReference } from '../../data/canonicalScientificCache';

function request(path: string, options: Parameters<typeof makeRequest>[1] = {}) {
  return makeRequest(`/api/v1${path}`, { ...options, organizationId: scientificOrganizationId() });
}
export async function restoreAuthoredRecords(signal?: AbortSignal) {
  const owner = recordNamespace();
  const restored: ServerAuthoredRecord[] = [];
  let cursor: string | undefined;
  do {
    const page = await request(`/authored-records?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal });
    if (signal?.aborted || recordNamespace() !== owner) throw new DOMException('Account changed', 'AbortError');
    restored.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  clearAuthoredReadCache();
  restored.forEach(cacheAuthoredRecord);
}
export async function saveProjectAuthoredRecord(input: {
  kind: AuthoredRecordType; clientRecordId: string; projectId: string; title: string;
  payload: Record<string, any>; refs: CanonicalResultReference[]; expectedVersion?: number | null;
  linkedClientRecordId?: string;
}): Promise<ServerAuthoredRecord> {
  const owner = recordNamespace();
  if (!input.refs.length || input.refs.some(ref => ref.authority !== 'server' || ref.projectId !== input.projectId
    || ref.organizationId !== scientificOrganizationId())) throw new Error('A saved canonical project result is required');
  const existing = cachedAuthoredRecord(input.clientRecordId, input.kind);
  const saved = await request(`/projects/${input.projectId}/authored-records`, { method: 'POST', body: {
    recordType: input.kind, clientRecordId: input.clientRecordId, title: input.title, payload: input.payload,
    sourceRefs: input.refs.map(ref => ({ datasetId: ref.datasetId, runId: ref.runId, resultId: ref.resultId, featureCount: ref.featureCount })),
    expectedVersion: input.expectedVersion !== undefined ? input.expectedVersion : existing?.version ?? null,
    linkedClientRecordId: input.linkedClientRecordId ?? null,
  } }) as ServerAuthoredRecord;
  if (recordNamespace() !== owner) throw new Error('Authored save belongs to a previous account');
  if (saved.clientRecordId !== input.clientRecordId || saved.projectId !== input.projectId || saved.recordType !== input.kind
    || saved.sourceRefs.length !== input.refs.length || saved.sourceRefs.some((ref, index) => ref.resultId !== input.refs[index].resultId
      || ref.runId !== input.refs[index].runId || ref.datasetId !== input.refs[index].datasetId || ref.featureCount !== input.refs[index].featureCount)) {
    throw new Error('Authored save did not confirm its canonical identity');
  }
  cacheAuthoredRecord(saved); // Only after acknowledgement. No browser durability is necessary.
  return saved;
}
export function authoredRecordRoute(record: ServerAuthoredRecord): string {
  const source = record.sourceRefs[0];
  const query = new URLSearchParams({ project: record.projectId, mode: 'user', authored: record.recordId,
    dataset: source.datasetId, canonicalRun: source.runId });
  if (record.recordType === 'investigation') query.set('investigation', record.clientRecordId);
  else if (record.recordType === 'notebook') query.set('entry', record.clientRecordId);
  return `${record.recordType === 'investigation' ? '/demo/agent' : record.recordType === 'notebook' ? '/notebook' : '/reports'}?${query}`;
}
