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

const DB_NAME = 'difaryx_canonical_datasets_v1';
const DB_VERSION = 1;
const STORE_NAME = 'canonical_datasets';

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
  datasetInstanceId: string
): Promise<CanonicalDatasetRecord | null> {
  const cached = cachedCanonicalDataset(datasetInstanceId);
  if (cached) return cached;
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') return null;
  try {
    const db = await openCanonicalDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const getRequest = store.get(datasetInstanceId);

      getRequest.onsuccess = () => {
        if (getRequest.result) cacheCanonicalDataset(getRequest.result);
        resolve((getRequest.result as CanonicalDatasetRecord) || null);
      };

      getRequest.onerror = () => {
        reject(getRequest.error || new Error(`Failed to read dataset ${datasetInstanceId}`));
      };
    });
  } catch {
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
