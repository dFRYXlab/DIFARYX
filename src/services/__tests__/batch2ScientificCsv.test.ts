import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisSession } from '../../data/analysisSessions';
import { setRecordScope } from '../../utils/recordNamespace';
import { buildServerSessionCsv } from '../scientificCsvExport';

const authority = vi.hoisted(() => ({ dataset: vi.fn(), recover: vi.fn() }));
vi.mock('../api/scientificRecords', () => ({
  getAuthorizedServerDataset: authority.dataset,
  recoverServerDataset: authority.recover,
}));

const session = { uploadedRunId: 'dataset-a', projectId: 'project-a', technique: 'xrd' } as AnalysisSession;
beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
  setRecordScope({ userId: 'a', organizationId: 'org-a' });
  authority.dataset.mockReset().mockResolvedValue({ id: 'dataset-a', projectId: 'project-a', technique: 'xrd', displayFilename: 'actual.csv', datasetStatus: 'valid' });
  authority.recover.mockReset().mockResolvedValue({
    canonicalResult: { runId: 'run-a', resultId: 'result-a', validationStatus: 'not_run', featureCount: 1 },
    contentSha256: 'source-hash', rawPoints: [{ x: 10.125, y: 0.00001 }],
    extractedFeatures: [{ id: 'feature-a', position: 10.125, intensity: 0.00001, label: 'Peak', context: 'Unassigned' }],
    lockedContext: { xAxisLabel: '2theta (deg)', yAxisLabel: 'Intensity (a.u.)' },
    parameterSnapshot: { twoThetaMin: 10, runnerParameters: { smoothingRadius: 3 } },
  });
});
afterEach(() => { setRecordScope(null); vi.unstubAllEnvs(); });

describe('canonical CSV export contract with authority doubles', () => {
  it('retains exact identity and numeric values and requests the explicit run', async () => {
    const csv = await buildServerSessionCsv(session, 'raw', 'run-a');
    expect(authority.dataset).toHaveBeenCalledWith('dataset-a', 'project-a');
    expect(authority.recover.mock.calls[0][2]).toBe('run-a');
    expect(csv.filename).toBe('difaryx_project-a_dataset-a_run-a_raw.csv');
    expect(csv.content).toContain('"10.125","0.00001"');
    expect(csv.content).toContain('"run-a","result-a","actual.csv","source-hash","xrd","not_run"');
  });
  it('does not describe UI configuration as executed parameters', async () => {
    const csv = await buildServerSessionCsv(session, 'summary');
    expect(csv.content.split('\n')[0]).toContain('recorded_parameters');
    expect(csv.content.split('\n')[0]).not.toContain('executed_parameters');
    expect(csv.content).toContain('Recorded parameters may include UI configuration');
    expect(csv.content).toContain('runnerParameters');
  });
  it('exports no-result raw and summary truthfully but rejects feature export', async () => {
    authority.recover.mockResolvedValue({ rawPoints: [{ x: 1, y: 2 }], lockedContext: {}, contentSha256: 'hash', extractedFeatures: [] });
    await expect(buildServerSessionCsv(session, 'features')).rejects.toThrow('No persisted Result');
    const raw = await buildServerSessionCsv(session, 'raw');
    expect(raw.filename).toContain('_no-result_raw.csv');
    expect(raw.content).toContain('"no_result"');
    const summary = await buildServerSessionCsv(session, 'summary');
    expect(summary.content).toContain('"no_result"');
  });
  it('fails closed when source authorization fails', async () => {
    authority.dataset.mockRejectedValue(new Error('Dataset not found'));
    await expect(buildServerSessionCsv(session, 'raw')).rejects.toThrow('Dataset not found');
    expect(authority.recover).not.toHaveBeenCalled();
  });
  it('rejects another technique and an account switch during recovery', async () => {
    authority.dataset.mockResolvedValueOnce({ technique: 'xps' });
    await expect(buildServerSessionCsv(session, 'raw')).rejects.toThrow('technique');
    authority.recover.mockImplementationOnce(async () => { setRecordScope({ userId: 'b', organizationId: 'org-b' }); return {}; });
    await expect(buildServerSessionCsv(session, 'raw')).rejects.toThrow('previous account');
  });
});
