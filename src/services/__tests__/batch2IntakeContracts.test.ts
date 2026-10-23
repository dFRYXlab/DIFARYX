import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { setRecordScope, getRecordStorage } from '../../utils/recordNamespace';
import { createAnalysisSession, getAnalysisSessions, saveAnalysisSession, seedAnalysisSessions, ANALYSIS_SESSION_STORAGE_KEY } from '../../data/analysisSessions';
import { createUploadedSignalRun } from '../../data/uploadedSignalRuns';
import { uploadServerSource, persistServerProcessing } from '../api/scientificRecords';
import { uploadRawData } from '../uploadService';
import * as toggle from '../../utils/featureToggle';
import { computeSha256FromBlob } from '../../utils/cryptoSha256';
const transport = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../api/client', () => ({ makeRequest: transport.request }));
vi.mock('../api/projects', () => ({ listProjects: vi.fn() }));
const points = Array.from({ length: 10 }, (_, i) => ({ x: 10 + i, y: 20 + i }));
const file = () => new File([points.map(p => `${p.x},${p.y}`).join('\n')], 'xrd.csv');
const run = () => createUploadedSignalRun({ fileName: 'xrd.csv', points, technique: 'XRD', sampleIdentity: 'Fixture', xAxisLabel: '2theta', yAxisLabel: 'Intensity' });
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); vi.stubGlobal('crypto', webcrypto); setRecordScope({ userId: 'a', organizationId: 'org-a' }); localStorage.clear(); transport.request.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); setRecordScope(null); });
describe('User local session scope', () => {
  it('does not merge seeds even when an earlier version persisted them in User storage', () => {
    getRecordStorage().setItem(ANALYSIS_SESSION_STORAGE_KEY, JSON.stringify(seedAnalysisSessions));
    expect(getAnalysisSessions()).toEqual([]);
    const session = createAnalysisSession('xps', 'actual.csv'); saveAnalysisSession(session);
    expect(getAnalysisSessions()).toHaveLength(1);
    expect(session.extractedFeatures).toEqual([]); expect(session.versions).toEqual([]); expect(session.qualityChecks).toEqual([]);
    setRecordScope({ userId: 'b', organizationId: 'org-b' }); expect(getAnalysisSessions()).toEqual([]);
    setRecordScope({ userId: 'a', organizationId: 'other-org' }); expect(getAnalysisSessions()).toEqual([]);
    setRecordScope({ userId: 'a', organizationId: 'org-a' }); expect(getAnalysisSessions()[0].analysisId).toBe(session.analysisId);
  });
  it('preserves explicit Demo seeds', () => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); expect(getAnalysisSessions()).toHaveLength(seedAnalysisSessions.length); });
});
describe('real upload acknowledgement contract with HTTP double', () => {
  it('does not accept failed finalization as success and reuses the same attempt on retry', async () => {
    const source = file(); const hash = await computeSha256FromBlob(source); const keys: string[] = []; let fail = true;
    transport.request.mockImplementation(async (path, options) => {
      if (path.endsWith('/initiate')) { keys.push(options.body.idempotencyKey); return { datasetId: 'dataset', uploadSessionId: 'upload', sessionStatus: keys.length > 1 ? 'uploaded' : 'allocated' }; }
      if (path.endsWith('/stream')) return { uploadSessionId: 'upload', sessionStatus: 'uploaded', serverChecksumSha256: hash, byteSize: source.size };
      if (path.endsWith('/datasets/dataset')) return { id:'dataset',projectId:'project',organizationId:'org-a',technique:'xrd',byteSize:source.size,clientChecksumSha256:hash,originalObjectId:'object' };
      return { datasetId: 'dataset', uploadSessionId: 'upload', originalObjectId: 'object', sessionStatus: fail ? 'failed' : 'finalized', datasetStatus: 'pending_validation' };
    });
    await expect(uploadServerSource('project', run(), source)).rejects.toThrow('finalization');
    fail = false; const stages: string[] = [];
    const saved = await uploadServerSource('project', run(), source, stage => stages.push(stage));
    expect(saved.id).toBe('dataset'); expect(keys[0]).toBe(keys[1]); expect(stages).toEqual(['UPLOADING', 'FINALIZING']);
    expect(transport.request.mock.calls.filter(([path]) => path.endsWith('/stream'))).toHaveLength(1);
  });
  it('rejects a save response from another project', async () => {
    const source = { ...run(), projectId: 'project', datasetSha256: 'a'.repeat(64) };
    transport.request.mockResolvedValue({ organizationId: 'org-a', projectId: 'foreign', datasetId: source.id, sourceSha256: source.datasetSha256,
      runId: 'run', resultId: 'result', featureCount: 0, features: [], technique: 'xrd' });
    await expect(persistServerProcessing(source, [], {}, [], 'manual', crypto.randomUUID())).rejects.toThrow('identity');
  });
});
describe('parser authority', () => {
  it('labels a network fallback and does not claim backend execution', async () => {
    vi.spyOn(toggle, 'isRealBackendEnabled').mockReturnValue(true); vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const parsed = await uploadRawData(file(), 'XRD');
    expect(parsed.parserExecution?.origin).toBe('local_fallback'); expect(parsed.parserExecution?.message).toContain('Backend parsing failed');
  });
  it('rejects invalid UTF-8 bytes before calling a backend', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    await expect(uploadRawData(new File([new Uint8Array([0xff, 0xfe, 0x00])], 'xrd.csv'), 'XRD')).rejects.toThrow('UTF-8');
    expect(fetch).not.toHaveBeenCalled();
  });
});
