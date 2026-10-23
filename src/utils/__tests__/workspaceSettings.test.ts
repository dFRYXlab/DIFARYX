import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { persistWorkspaceSettings } from '../workspaceSettings';
import { getRecordStorage, setRecordScope } from '../recordNamespace';
import { loadPaneLayout } from '../../components/workspace/TechniqueWorkspaceShell';

let values: Map<string, string>; let storage: Storage;
beforeEach(() => {
  values = new Map();
  storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); }, clear: () => values.clear(), key: index => [...values.keys()][index] ?? null, get length() { return values.size; } };
  vi.stubGlobal('localStorage', storage); vi.stubGlobal('window', { localStorage: storage });
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); setRecordScope(null);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); setRecordScope(null); });

describe('Browser settings persistence, separate from scientific authority', () => {
  it('acknowledges settings reload without changing an existing scientific record or input state', () => {
    storage.setItem('existing-result', '{"runId":"immutable","parameters":{"width":7}}');
    const settings = { storageKey: 'settings-a', dirty: false, pendingRecalculation: true, parameters: { width: 11 } };
    const original = structuredClone(settings);
    expect(persistWorkspaceSettings('settings-a', settings)).toEqual(settings);
    expect(JSON.parse(storage.getItem('settings-a')!)).toEqual(settings);
    expect(storage.getItem('existing-result')).toBe('{"runId":"immutable","parameters":{"width":7}}');
    expect(settings).toEqual(original);
  });
  it('does not acknowledge quota failure, unreadable readback, or a changed workspace', () => {
    const settings = { storageKey: 'settings-a', dirty: true };
    expect(() => persistWorkspaceSettings('other-workspace', settings)).toThrow('workspace changed');
    expect(values.size).toBe(0);
    vi.spyOn(storage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => persistWorkspaceSettings('settings-a', settings)).toThrow('quota');
    expect(settings.dirty).toBe(true);
    vi.restoreAllMocks(); vi.spyOn(storage, 'getItem').mockReturnValue(null);
    expect(() => persistWorkspaceSettings('settings-a', settings)).toThrow('could not be verified');
  });
  it('keeps Demo, user, organization and workspace presentation records separate', () => {
    persistWorkspaceSettings('layout-a', { storageKey: 'layout-a', rightPanelWidth: 500 });
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    setRecordScope({ userId: 'A', organizationId: 'one' });
    expect(getRecordStorage().getItem('layout-a')).toBeNull();
    persistWorkspaceSettings('layout-a', { storageKey: 'layout-a', rightPanelWidth: 360 });
    setRecordScope({ userId: 'B', organizationId: 'one' }); expect(getRecordStorage().getItem('layout-a')).toBeNull();
    setRecordScope({ userId: 'A', organizationId: 'two' }); expect(getRecordStorage().getItem('layout-a')).toBeNull();
    setRecordScope({ userId: 'A', organizationId: 'one' }); expect(JSON.parse(getRecordStorage().getItem('layout-a')!).rightPanelWidth).toBe(360);
    expect(getRecordStorage().getItem('layout-b')).toBeNull();
    setRecordScope(null); expect(() => persistWorkspaceSettings('layout-a', { storageKey: 'layout-a' })).toThrow('ownership');
  });
  it('normalizes invalid persisted pane values without trusting stored identity or string booleans', () => {
    storage.setItem('layout-a', JSON.stringify({ storageKey: 'foreign', rightPanelWidth: 'bad', graphFocusMode: 'false', rightPanelCollapsed: 'true' }));
    expect(loadPaneLayout('layout-a')).toMatchObject({ storageKey: 'layout-a', rightPanelWidth: 320, graphFocusMode: false, rightPanelCollapsed: false });
    for (const value of ['null', '[]', '{bad']) { storage.setItem('layout-a', value); expect(loadPaneLayout('layout-a').rightPanelWidth).toBe(320); }
    storage.setItem('layout-a', JSON.stringify({ rightPanelWidth: 10000, graphFocusMode: true }));
    expect(loadPaneLayout('layout-a')).toMatchObject({ rightPanelWidth: 520, graphFocusMode: true });
  });
  it('restores both panel collapses and focus from the existing scoped layout record', () => {
    const key = 'layout-both-panels';
    persistWorkspaceSettings(key, { storageKey: key, rightPanelWidth: 360, leftPanelCollapsed: true, rightPanelCollapsed: true, graphFocusMode: true });
    expect(loadPaneLayout(key)).toMatchObject({ rightPanelWidth: 360, leftPanelCollapsed: true, rightPanelCollapsed: true, graphFocusMode: true });
    expect(loadPaneLayout('different-technique-layout')).toMatchObject({ leftPanelCollapsed: false, rightPanelCollapsed: false, graphFocusMode: false });
  });
});
