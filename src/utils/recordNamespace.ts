/** Browser records are caches scoped to verified internal ownership, not authentication. */
export interface RecordScope { userId: string; organizationId: string }
let scope: RecordScope | null = null;
type RecordWriteObserver = (storage: Storage, key: string, value: string) => void;
let recordWriteObserver: RecordWriteObserver | null = null;
/** Synchronous, in-memory observation only; no persistent journal or ownership change. */
export function observeRecordWrites(observer: RecordWriteObserver): () => void {
  const previous = recordWriteObserver;
  recordWriteObserver = observer;
  let active = true;
  return () => { if (active) { recordWriteObserver = previous; active = false; } };
}
export function writeRecordValue(storage: Storage, key: string, value: string): void {
  recordWriteObserver?.(storage, key, value);
  storage.setItem(key, value);
}
export function setRecordScope(value: RecordScope | null): void {
  scope = value;
}
export function recordNamespace(): string {
  if (import.meta.env?.VITE_WORKSPACE_DATA_MODE !== 'server') return 'demo';
  if (!scope?.userId || !scope.organizationId) throw new Error('Verified record ownership is not ready');
  return `user:${encodeURIComponent(scope.userId)}:org:${encodeURIComponent(scope.organizationId)}`;
}
export function scopedRecordKey(key: string): string {
  const namespace = recordNamespace();
  // Existing unscoped records remain demo-only. Never import them into a user namespace.
  return namespace === 'demo' ? key : `difaryx-records:v1:${namespace}:${key}`;
}
export function recordStorage(storage: Storage): Storage {
  // A retained adapter remains bound to its original owner across mode switches.
  let prefix: string | null;
  try { prefix = recordNamespace(); } catch { prefix = null; }
  const keyFor = (key: string): string => {
    if (!prefix) throw new Error('Verified record ownership is not ready');
    return prefix === 'demo' ? key : `difaryx-records:v1:${prefix}:${key}`;
  };
  const ownedKeys = (): string[] => {
    if (!prefix) return [];
    const marker = `difaryx-records:v1:${prefix}:`;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      if (prefix === 'demo') {
        if (!key.startsWith('difaryx-records:v1:')) keys.push(key);
      } else if (key.startsWith(marker)) keys.push(key.slice(marker.length));
    }
    return keys;
  };
  return {
    getItem(key) { try { return storage.getItem(keyFor(key)); } catch { return null; } },
    setItem(key, value) { writeRecordValue(storage, keyFor(key), value); },
    removeItem(key) { try { storage.removeItem(keyFor(key)); } catch { /* No owner => no records. */ } },
    clear() { throw new Error('Bulk record deletion is not supported'); },
    key(index) { return ownedKeys()[index] ?? null; },
    get length() { return ownedKeys().length; },
  };
}
export function getRecordStorage(): Storage {
  const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : globalThis.localStorage;
  return recordStorage(storage);
}
