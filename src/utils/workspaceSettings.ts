import { getRecordStorage } from './recordNamespace';

/** Acknowledges existing browser settings only, never a scientific Run/Result. */
export function persistWorkspaceSettings<T extends { storageKey: string }>(key: string, settings: T): T {
  if (settings.storageKey !== key) throw new Error('The workspace changed. Open the current workspace before saving its settings.');
  const storage = getRecordStorage();
  const serialized = JSON.stringify(settings);
  storage.setItem(key, serialized);
  if (storage.getItem(key) !== serialized) throw new Error('Browser settings could not be verified after saving.');
  return settings;
}
