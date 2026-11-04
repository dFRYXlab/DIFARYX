import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getProjectEvidenceSnapshot } from '../evidenceSnapshot';
import { setRecordScope } from '../recordNamespace';
import { createAnalysisSession, saveAnalysisSession, seedAnalysisSessions } from '../../data/analysisSessions';
import * as uploaded from '../../data/uploadedSignalRuns';
import { clearCanonicalReadCache } from '../../data/canonicalScientificCache';

const makeRun = (name: string) => uploaded.createUploadedSignalRun({
  fileName: name, technique: 'XRD', sampleIdentity: name,
  xAxisLabel: '2theta (deg)', yAxisLabel: 'Intensity (a.u.)',
  points: [{ x: 10.123456789, y: -1.23456789 }, { x: 20.987654321, y: 9.87654321 }],
});
const stored = () => JSON.stringify(Array.from({ length: localStorage.length }, (_, i) => {
  const key = localStorage.key(i)!; return [key, localStorage.getItem(key)];
}).sort());

beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
  setRecordScope(null); localStorage.clear(); clearCanonicalReadCache();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); clearCanonicalReadCache(); });

it.each(['xrd', 'xps', 'ftir', 'raman'] as const)(
  'keeps exact %s session metadata instead of the last unrelated upload', technique => {
    const session = seedAnalysisSessions.find(item => item.technique === technique)!;
    expect(session).toBeDefined();
    const unrelated = makeRun('unrelated-upload.csv');
    vi.spyOn(uploaded, 'readUploadedSignalRuns').mockReturnValue([unrelated]);
    const before = stored();
    const result = getProjectEvidenceSnapshot(session.projectId, {
      source: 'user_uploaded', analysisSessionId: session.analysisId,
    });
    expect(result.activeDataset?.id).toBe(session.analysisId);
    expect(result.activeDataset?.fileName).toBe(session.fileName);
    expect(result.activeDataset?.fileName).not.toBe(unrelated.fileName);
    expect(stored()).toBe(before);
  },
);

it.each(['session', 'dataset'] as const)('fails closed for a missing exact %s despite newer local records', kind => {
  const unrelated = makeRun('newest-unrelated.csv');
  vi.spyOn(uploaded, 'readUploadedSignalRuns').mockReturnValue([unrelated]);
  saveAnalysisSession({ ...createAnalysisSession('xrd', unrelated.fileName),
    projectId: 'cufe2o4-sba15', source: 'user_uploaded', uploadedRunId: unrelated.id });
  const before = stored();
  const result = getProjectEvidenceSnapshot('cufe2o4-sba15', {
    source: 'user_uploaded', ...(kind === 'session'
      ? { analysisSessionId: 'missing-exact-session' } : { uploadedRunId: 'missing-exact-dataset' }),
  });
  expect(result.activeDataset).toBeNull();
  expect(result.availableTechniques).toEqual([]);
  expect(stored()).toBe(before);
});

it('keeps exact older uploaded bytes and values rather than choosing the first upload', () => {
  const newer = makeRun('newer.csv'), older = makeRun('older.csv');
  older.id = 'older-native-source';
  vi.spyOn(uploaded, 'readUploadedSignalRuns').mockReturnValue([newer, older]);
  const before = JSON.stringify(older), storageBefore = stored();
  const result = getProjectEvidenceSnapshot(null, { source: 'user_uploaded', uploadedRunId: older.id });
  expect(result.activeDataset?.id).toBe(older.id);
  expect(result.activeDataset?.fileName).toBe(older.fileName);
  expect(result.activeDataset?.dataPoints).toEqual(older.points);
  expect(JSON.stringify(older)).toBe(before);
  expect(stored()).toBe(storageBefore);
});

it('retains the existing default behavior only when no explicit identity is requested', () => {
  const latest = makeRun('latest.csv');
  vi.spyOn(uploaded, 'readUploadedSignalRuns').mockReturnValue([latest]);
  const result = getProjectEvidenceSnapshot(null, { source: 'user_uploaded' });
  expect(result.activeDataset?.id).toBe(latest.id);
  expect(result.activeDataset?.dataPoints).toEqual(latest.points);
});
