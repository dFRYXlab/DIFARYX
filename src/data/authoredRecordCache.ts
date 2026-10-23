import { recordNamespace } from '../utils/recordNamespace';
import type { CanonicalResultReference } from './canonicalScientificCache';

export type AuthoredRecordType = 'investigation' | 'notebook' | 'report';
export interface ServerAuthoredRecord {
  recordId: string; organizationId: string; projectId: string; recordType: AuthoredRecordType;
  clientRecordId: string; creatorId: string; title: string; payload: Record<string, any>;
  sourceRefs: CanonicalResultReference[]; version: number; linkedRecordId: string | null;
  createdAt: string; updatedAt: string;
}
let owner = '';
const records = new Map<string, ServerAuthoredRecord>();
function ensureOwner() {
  let next = '';
  try { next = recordNamespace(); } catch { /* signed out */ }
  if (next !== owner) { records.clear(); owner = next; }
  return next;
}
export function clearAuthoredReadCache() { records.clear(); owner = ''; }
export function cacheAuthoredRecord(record: ServerAuthoredRecord) {
  const scope = ensureOwner();
  if (!scope.startsWith('user:') || !scope.endsWith(`:org:${encodeURIComponent(record.organizationId)}`)) {
    throw new Error('Authored record response belongs to another organization/mode');
  }
  records.set(record.recordId, structuredClone(record));
}
export function cachedAuthoredRecords(kind?: AuthoredRecordType): ServerAuthoredRecord[] {
  ensureOwner();
  return [...records.values()].filter(record => !kind || record.recordType === kind).map(record => structuredClone(record));
}
export function cachedAuthoredRecord(id: string, kind?: AuthoredRecordType) {
  return cachedAuthoredRecords(kind).find(record => record.recordId === id || record.clientRecordId === id) ?? null;
}
