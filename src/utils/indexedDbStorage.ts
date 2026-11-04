/**
 * indexedDbStorage.ts
 *
 * Native IndexedDB adapter for canonical scientific dataset storage in DIFARYX.
 * Database: difaryx_canonical_datasets_v1
 * Store: canonical_datasets (keyPath: datasetInstanceId)
 * Zero external dependencies.
 */

import type { CanonicalDatasetRecord } from '../data/uploadedSignalRuns';
import { cacheCanonicalDataset, cachedCanonicalDataset, cachedCanonicalDatasets, evictCanonicalReadCache } from '../data/canonicalScientificCache';
import { recordNamespace } from './recordNamespace';
import { computeSha256FromArrayBuffer } from './cryptoSha256';

const DB_NAME = 'difaryx_canonical_datasets_v1';
const DB_VERSION = 1;
const STORE_NAME = 'canonical_datasets';

export class CanonicalSourceIntegrityError extends Error {
  constructor(message: string) { super(message); this.name = 'CanonicalSourceIntegrityError'; }
}

/** Verify an existing byte-identity claim without reparsing, processing or writing. */
async function assertCanonicalSourceBytes(record: CanonicalDatasetRecord, expectedDatasetId: string): Promise<void> {
  if (record.datasetInstanceId !== expectedDatasetId) throw new CanonicalSourceIntegrityError('Stored dataset identity does not match the requested source identity');
  if (!record.contentSha256 && record.contentIdentityStatus !== 'VERIFIED_SOURCE_BYTES') return;
  const source = record.originalSourceBlob;
  if (!record.sourceBytesRetained || !source) throw new CanonicalSourceIntegrityError('Stored source bytes are missing; verified source integrity is unavailable');
  let bytes: ArrayBuffer;
  try {
    bytes = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
  } catch { throw new CanonicalSourceIntegrityError('Stored source bytes could not be read for integrity verification'); }
  if (bytes.byteLength !== record.byteLength) throw new CanonicalSourceIntegrityError('Stored source byte length does not match its recorded source identity');
  const hash = await computeSha256FromArrayBuffer(bytes);
  if (hash !== record.contentSha256) throw new CanonicalSourceIntegrityError('Stored source hash mismatch; source integrity verification failed');
}

function getIndexedDB(): IDBFactory | undefined {
  if (typeof window !== 'undefined' && window.indexedDB) {
    return window.indexedDB;
  }
  if (typeof globalThis !== 'undefined' && (globalThis as any).indexedDB) {
    return (globalThis as any).indexedDB;
  }
  return undefined;
}

/**
 * Opens or upgrades the canonical IndexedDB database.
 */
export function openCanonicalDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) {
      reject(new Error('IndexedDB is not supported in this environment.'));
      return;
    }

    const namespace = recordNamespace();
    const name = namespace === 'demo' ? DB_NAME : `${DB_NAME}:${namespace}`;
    const request = idb.open(name, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'datasetInstanceId' });
        store.createIndex('contentSha256', 'contentSha256', { unique: false });
        store.createIndex('technique', 'technique', { unique: false });
        store.createIndex('projectId', 'projectId', { unique: false });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error || new Error('Failed to open canonical IndexedDB.'));
    };
  });
}

/**
 * Saves or updates a canonical dataset record in IndexedDB.
 * Returns { ok: true, record } on commit confirmation, or { ok: false, error } on failure.
 */
export async function saveCanonicalDatasetRecord(
  record: CanonicalDatasetRecord
): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = await openCanonicalDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);

      const putRequest = store.put(record);

      putRequest.onerror = () => {
        const errMessage = putRequest.error?.message || 'IndexedDB put operation failed.';
        resolve({ ok: false, error: errMessage });
      };

      transaction.oncomplete = () => {
        cacheCanonicalDataset(record);
        resolve({ ok: true });
      };

      transaction.onerror = () => {
        const errMessage = transaction.error?.message || 'IndexedDB transaction failed.';
        resolve({ ok: false, error: errMessage });
      };

      transaction.onabort = () => {
        const errMessage = transaction.error?.message || 'IndexedDB transaction aborted.';
        resolve({ ok: false, error: errMessage });
      };
    });
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unknown error opening IndexedDB.',
    };
  }
}

/**
 * Retrieves a canonical dataset record by its datasetInstanceId.
 * Returns null if not found or if storage is unavailable.
 */
export async function getCanonicalDatasetRecord(
  datasetInstanceId: string,
  options?: { fresh?: boolean },
): Promise<CanonicalDatasetRecord | null> {
  const cached = cachedCanonicalDataset(datasetInstanceId);
  if (cached && (!options?.fresh || import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server')) {
    if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'server') {
      try { await assertCanonicalSourceBytes(cached, datasetInstanceId); }
      catch (error) { evictCanonicalReadCache(datasetInstanceId); throw error; }
    }
    return cached;
  }
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') return null;
  if (options?.fresh) evictCanonicalReadCache(datasetInstanceId);
  try {
    const db = await openCanonicalDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const getRequest = store.get(datasetInstanceId);

      getRequest.onsuccess = () => {
        const record = (getRequest.result as CanonicalDatasetRecord) || null;
        void (async () => {
          if (record) { await assertCanonicalSourceBytes(record, datasetInstanceId); cacheCanonicalDataset(record); }
          resolve(record);
        })().catch(reject);
      };

      getRequest.onerror = () => {
        reject(getRequest.error || new Error(`Failed to read dataset ${datasetInstanceId}`));
      };
    });
  } catch (error) {
    if (error instanceof CanonicalSourceIntegrityError) throw error;
    return null;
  }
}

/**
 * Deletes a canonical dataset record by its datasetInstanceId.
 */
export async function deleteCanonicalDatasetRecord(
  datasetInstanceId: string
): Promise<boolean> {
  evictCanonicalReadCache(datasetInstanceId);
  try {
    const db = await openCanonicalDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const deleteRequest = store.delete(datasetInstanceId);

      deleteRequest.onerror = () => {
        resolve(false);
      };

      transaction.oncomplete = () => {
        resolve(true);
      };

      transaction.onerror = () => {
        resolve(false);
      };

      transaction.onabort = () => {
        resolve(false);
      };
    });
  } catch {
    return false;
  }
}

/**
 * Lists all canonical dataset records in IndexedDB.
 */
export async function listAllCanonicalDatasetRecords(): Promise<CanonicalDatasetRecord[]> {
  // Server views only consume projections freshly authorized by the server boundary.
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') return cachedCanonicalDatasets();
  try {
    const db = await openCanonicalDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const getAllRequest = store.getAll();

      getAllRequest.onsuccess = () => {
        resolve((getAllRequest.result as CanonicalDatasetRecord[]) || []);
      };

      getAllRequest.onerror = () => {
        reject(getAllRequest.error || new Error('Failed to list canonical datasets'));
      };
    });
  } catch {
    return [];
  }
}

/**
 * Clears all canonical records from IndexedDB (primarily for testing and reset).
 */
export async function clearAllCanonicalDatasetsForTesting(): Promise<boolean> {
  try {
    const db = await openCanonicalDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const clearRequest = store.clear();

      clearRequest.onerror = () => resolve(false);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}
