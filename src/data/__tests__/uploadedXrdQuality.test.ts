import { beforeEach, describe, expect, it } from 'vitest';
import { ANALYSIS_SESSION_STORAGE_KEY, createAnalysisSession, getAnalysisSession, getAnalysisSessions,
  sanitizeUploadedXrdQuality, saveAnalysisSession } from '../analysisSessions';

describe('uploaded XRD quality truth boundary', () => {
  beforeEach(() => localStorage.clear());
  it('new XRD sessions start with no evaluated quality metrics', () => {
    expect(createAnalysisSession('xrd', 'user-measurement.xy').qualityChecks).toEqual([]);
  });
  it('removes old template metrics on read, save, reload and attached-project records', () => {
    const demo = getAnalysisSessions().find(session => session.technique === 'xrd')!;
    const uploaded = { ...demo, analysisId: 'uploaded-test-session', source: 'user_uploaded' as const,
      uploadedRunId: 'owned-dataset', projectId: 'owned-project' };
    expect(uploaded.qualityChecks.some(metric => metric.value === '42:1')).toBe(true);
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, JSON.stringify([uploaded]));
    expect(getAnalysisSession(uploaded.analysisId)?.qualityChecks).toEqual([]);
    expect(saveAnalysisSession(uploaded).qualityChecks).toEqual([]);
    expect(getAnalysisSession(uploaded.analysisId)?.qualityChecks).toEqual([]);
    expect(sanitizeUploadedXrdQuality({ ...uploaded, source: 'attached' }).qualityChecks).toEqual([]);
  });
  it('preserves a dataset-linked computed metric with method and execution provenance', () => {
    const session = createAnalysisSession('xrd');
    const computed = { label: 'S/N ratio', value: '7.3', state: 'neutral' as const,
      provenance: { datasetId: 'owned-dataset', processingRunId: 'run-1', algorithmVersion: 'quality/1', method: 'measured residual noise' } };
    const uploaded = { ...session, source: 'user_uploaded' as const, uploadedRunId: 'owned-dataset', qualityChecks: [computed] };
    expect(saveAnalysisSession(uploaded).qualityChecks).toEqual([computed]);
    expect(getAnalysisSession(session.analysisId)?.qualityChecks).toEqual([computed]);
    expect(sanitizeUploadedXrdQuality({ ...uploaded, uploadedRunId: 'different-dataset' }).qualityChecks).toEqual([]);
  });
  it('keeps explicitly seeded demo content separate from uploaded records', () => {
    const demo = getAnalysisSessions().find(session => session.technique === 'xrd')!;
    expect(sanitizeUploadedXrdQuality(demo).qualityChecks).toEqual(demo.qualityChecks);
  });
});
