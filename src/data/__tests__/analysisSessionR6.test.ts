import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANALYSIS_SESSION_STORAGE_KEY, deleteAnalysisSession, getAnalysisSessions, getAnalysisSession, saveAnalysisSession, saveCurrentAnalysisVersion, restoreAnalysisVersion, seedAnalysisSessions } from '../analysisSessions';
import { scopedRecordKey, setRecordScope } from '../../utils/recordNamespace';

let records: Map<string, string>;
let storage: Storage;
const fixture = () => ({ ...structuredClone(seedAnalysisSessions[0]), analysisId: 'LOCAL-R6-TEST', source: 'user_uploaded' as const, uploadedRunId: 'dataset-a', projectId: 'project-a', qualityChecks: [], versions: [] });
beforeEach(() => {
  records = new Map();
  storage = { getItem: vi.fn(key => records.get(key) ?? null), setItem: vi.fn((key, value) => { records.set(key, value); }), removeItem: vi.fn(key => { records.delete(key); }), clear: vi.fn(), key: vi.fn(), length: 0 };
  vi.stubGlobal('window', { localStorage: storage }); vi.stubGlobal('localStorage', storage);
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); setRecordScope({ userId: 'a', organizationId: 'org-a' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setRecordScope(null); });

describe('existing browser-local analysis catalog and actions', () => {
  it('distinguishes corrupt JSON and malformed records from a genuine empty catalog', () => {
    expect(getAnalysisSessions()).toEqual([]);
    records.set(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY), '{bad');
    expect(() => getAnalysisSessions()).toThrow(/catalog|corrupt/i);
    records.set(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY), JSON.stringify([{ analysisId: 'broken' }]));
    expect(() => getAnalysisSessions()).toThrow(/catalog|invalid/i);
  });
  it('reports denied storage reads rather than substituting an empty catalog', () => {
    vi.mocked(storage.getItem).mockImplementation(() => { throw new Error('denied read'); });
    expect(() => getAnalysisSessions()).toThrow(/storage|catalog/i);
  });
  it('does not acknowledge a save without available storage', () => {
    vi.stubGlobal('window', undefined); vi.stubGlobal('localStorage', undefined);
    expect(() => saveAnalysisSession(fixture())).toThrow(/storage|catalog/i);
  });
  it('rejects duplicate local identities instead of selecting an arbitrary record', () => {
    const row = fixture(); records.set(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY), JSON.stringify([row, row]));
    expect(() => getAnalysisSessions()).toThrow(/duplicate|invalid|catalog/i);
  });
  it('separates Demo, users and organizations without merging seeds', () => {
    saveAnalysisSession(fixture()); expect(getAnalysisSessions()).toHaveLength(1);
    setRecordScope({ userId: 'b', organizationId: 'org-a' }); expect(getAnalysisSessions()).toEqual([]);
    setRecordScope({ userId: 'a', organizationId: 'org-b' }); expect(getAnalysisSessions()).toEqual([]);
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); expect(getAnalysisSessions()).toHaveLength(seedAnalysisSessions.length);
  });
  it('persists local versions and restore without changing session/source identity', () => {
    const row = saveAnalysisSession(fixture()); const version = saveCurrentAnalysisVersion(row.analysisId)!;
    expect(version.versions).toHaveLength(1);
    expect(restoreAnalysisVersion(row.analysisId, version.versions[0].versionId)?.uploadedRunId).toBe('dataset-a');
    expect(getAnalysisSession(row.analysisId)?.analysisId).toBe(row.analysisId);
    expect(restoreAnalysisVersion(row.analysisId, 'missing')).toBeNull();
  });
  it('preserves stored state after a rejected save/remove and supports a later retry', () => {
    const row = saveAnalysisSession(fixture()); const previous = [...records];
    vi.mocked(storage.setItem).mockImplementationOnce(() => { throw new Error('quota'); });
    expect(() => deleteAnalysisSession(row.analysisId)).toThrow('quota'); expect([...records]).toEqual(previous);
    expect(deleteAnalysisSession(row.analysisId)).toBe(true); expect(deleteAnalysisSession(row.analysisId)).toBe(false);
  });
  it('keeps intentional Demo seed removal removed after reload', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); const seed = getAnalysisSessions()[0];
    expect(deleteAnalysisSession(seed.analysisId)).toBe(true);
    expect(getAnalysisSession(seed.analysisId)).toBeNull();
  });
});
