import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDemoUploadedSessionCsv, buildServerSessionCsv, downloadScientificCsv } from '../scientificCsvExport';
import { setRecordScope } from '../../utils/recordNamespace';
import type { AnalysisSession } from '../../data/analysisSessions';
const api = vi.hoisted(() => ({ dataset: vi.fn(), recover: vi.fn(), local: vi.fn() }));
vi.mock('../api/scientificRecords', () => ({ getAuthorizedServerDataset: api.dataset, recoverServerDataset: api.recover }));
vi.mock('../../utils/indexedDbStorage', () => ({ getCanonicalDatasetRecord: api.local }));
const session = { analysisId: 'local', projectId: 'project', uploadedRunId: 'dataset', technique: 'xrd' } as AnalysisSession;
const record = () => ({ datasetInstanceId: 'dataset', projectId: 'project', technique: 'XRD', fileName: 'genuine.csv',
  rawPoints: [{ x: 2, y: 0.000001 }, { x: 1, y: -3 }], contentSha256: 'hash',
  extractedFeatures: [], lockedContext: { xAxisLabel: '2theta', yAxisLabel: 'intensity' }, parameterSnapshot: {},
  canonicalResult: { datasetId: 'dataset', projectId: 'project', runId: 'old-run', resultId: 'old-result', featureCount: 0, validationStatus: 'not_run' } });
beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); setRecordScope({ userId: 'a', organizationId: 'org' });
  api.dataset.mockReset().mockResolvedValue({ id: 'dataset', projectId: 'project', technique: 'xrd', displayFilename: 'genuine,"file".csv', datasetStatus: 'valid' });
  api.recover.mockReset().mockResolvedValue(record()); api.local.mockReset().mockResolvedValue(record());
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); setRecordScope(null); });
describe('current CSV authority and download failures', () => {
  it('retains the selected older Run, original coordinate order and numeric precision', async () => {
    const csv = await buildServerSessionCsv(session, 'raw', 'old-run');
    expect(api.recover.mock.calls[0][2]).toBe('old-run');
    expect(csv.content).toContain('"genuine,""file"".csv"');
    expect(csv.content.indexOf('"2","0.000001"')).toBeLessThan(csv.content.indexOf('"1","-3"'));
    expect(csv.filename).toContain('old-run');
  });
  it('rejects missing selected Runs instead of silently exporting another Result', async () => {
    await expect(buildServerSessionCsv(session, 'summary', 'missing-run')).rejects.toThrow('Requested Run');
  });
  it('emits a header-only CSV for a persisted zero-feature Result', async () => {
    const csv = await buildServerSessionCsv(session, 'features');
    expect(csv.content.split('\n')).toHaveLength(1); expect(csv.content).toContain('feature_id');
  });
  it.each([[], [{ x: NaN, y: 1 }]])('rejects absent or invalid source points', async points => {
    api.recover.mockResolvedValue({ ...record(), rawPoints: points });
    await expect(buildServerSessionCsv(session, 'raw')).rejects.toThrow('source coordinates');
  });
  it('does not substitute a generated Demo spectrum for a missing genuine local upload', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); api.local.mockResolvedValue(null);
    await expect(buildDemoUploadedSessionCsv(session, 'raw')).rejects.toThrow('Generated examples were not substituted');
  });
  it('exports a genuine Demo-local upload with original order and explicit local authority', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); const csv = await buildDemoUploadedSessionCsv(session, 'raw');
    expect(csv.content).toContain('"demo_local"'); expect(csv.content).toContain('"scientific_validation_not_run"');
    expect(csv.content.indexOf('"2","0.000001"')).toBeLessThan(csv.content.indexOf('"1","-3"'));
  });
  it('does not read Demo storage in User mode', async () => {
    await expect(buildDemoUploadedSessionCsv(session, 'raw')).rejects.toThrow('unavailable'); expect(api.local).not.toHaveBeenCalled();
  });
  it('does not treat a Demo presentation project label as Dataset ownership', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); api.local.mockResolvedValue({ ...record(), projectId: null, canonicalResult: undefined });
    const csv = await buildDemoUploadedSessionCsv(session, 'raw');
    expect(csv.content).toContain('"dataset","","genuine.csv"');
  });
  it('propagates a rejected browser download and releases its temporary URL', () => {
    const remove = vi.fn(); const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:fixture', revokeObjectURL: revoke });
    vi.stubGlobal('document', { createElement: () => ({ click: () => { throw new Error('download rejected'); }, remove }), body: { appendChild: vi.fn() } });
    expect(() => downloadScientificCsv({ filename: 'fixture.csv', content: 'x,y' })).toThrow('download rejected');
    expect(remove).toHaveBeenCalled(); expect(revoke).toHaveBeenCalledWith('blob:fixture');
  });
});
