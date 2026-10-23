/** A pending Create is a scoped retry hint. Only the server acknowledges authority. */
import { createProject, type ProjectCreatePayload } from './api/projects';
import { getRecordStorage, recordNamespace, scopedRecordKey } from '../utils/recordNamespace';

const KEY = 'difaryx-project-create-pending:v1';
type Pending = { createKey: string; title: string; description?: string };
const inFlight = new Map<string, Promise<import('./api/types').ProjectResponse>>();

export async function createProjectReliably(organizationId: string, payload: ProjectCreatePayload) {
  const owner = recordNamespace();
  if (owner === 'demo' || !owner.endsWith(`:org:${encodeURIComponent(organizationId)}`)) throw new Error('Verified project ownership is not ready');
  const storage = typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage;
  const storageKey = scopedRecordKey(KEY);
  const title = payload.title.trim();
  const description = payload.description?.trim() || undefined;
  // Match the existing server field contract before allocating a retry identity.
  if (!title || [...title].length > 200) throw new Error('Project title must contain 1–200 characters. No Create request was sent.');
  if ((description && [...description].length > 1000) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(title + (description ?? ''))) {
    throw new Error('Project inputs exceed the server limits or contain invalid control characters. No Create request was sent.');
  }
  let pending: Pending | null = null;
  const raw = storage.getItem(storageKey);
  if (raw !== null) {
    try {
      pending = JSON.parse(raw);
      if (!pending || typeof pending.title !== 'string' || typeof pending.createKey !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pending.createKey)
        || (pending.description !== undefined && typeof pending.description !== 'string')) throw new Error();
    } catch { throw new Error('The pending Project Create hint is corrupt. No new Create was sent. Reconcile the authorized catalog before replacing this hint.'); }
    if (pending.title !== title || pending.description !== description) throw new Error('A Project Create may still be awaiting acknowledgement. Retry its original title and description before starting a different Create.');
  } else {
    pending = { createKey: crypto.randomUUID(), title, description };
    // Save before sending. A failed hint write cannot lead to an unreconcilable request.
    storage.setItem(storageKey, JSON.stringify(pending));
  }
  const existing = inFlight.get(owner);
  if (existing) return existing;
  const operation = (async () => {
    try {
      const saved = await createProject(organizationId, pending!);
      if (saved.organizationId !== organizationId) throw new Error('Project acknowledgement belongs to another organization');
      if (`user:${encodeURIComponent(saved.ownerUserId)}:org:${encodeURIComponent(organizationId)}` !== owner) throw new Error('Project acknowledgement belongs to another creator');
      if (recordNamespace() !== owner) throw new Error('Project context changed. Reconcile this Create in its original organization.');
      // Cleanup is presentation only; a failed cleanup must not undo a committed save.
      try { storage.removeItem(storageKey); } catch { /* A committed acknowledgement stays successful. */ }
      return saved;
    } catch (reason: any) {
      if (reason?.errorCode === 'VALIDATION_ERROR' || reason?.errorCode === 'ORGANIZATION_ACCESS_DENIED') {
        try { storage.removeItem(storageKey); } catch { /* Retain the rejection and safe retry boundary. */ }
      }
      throw new Error(`${reason?.message || 'Project Create acknowledgement was not received'}. Retry the same inputs to reconcile this request; no automatic second Project was created.`);
    } finally { inFlight.delete(owner); }
  })();
  inFlight.set(owner, operation);
  return operation;
}

export function pendingProjectCreateInputs() {
  try { const raw = getRecordStorage().getItem(KEY); return raw ? JSON.parse(raw) as Pending : null; }
  catch { return null; }
}
