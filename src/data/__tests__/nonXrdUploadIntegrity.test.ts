import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UPLOADED_SIGNAL_RUNS_KEY, createUploadedSignalRun, getUploadedRunById, readUploadedSignalRuns, updateUploadedRunProcessingResults, type UploadedSignalRun } from '../uploadedSignalRuns';
import { createAnalysisSession, getAnalysisSession, saveAnalysisSession } from '../analysisSessions';
import { clearCanonicalReadCache, cacheCompleteUploadedRun } from '../canonicalScientificCache';
import { commitTechniqueProcessingRun } from '../canonicalProcessingCommit';
import { uploadedFeaturesForWorkspace, sessionMatchesUploadedSource } from '../../utils/uploadedFeaturePresentation';
import { loadManualPeakDraft } from '../../utils/manualPeakDraft';

const values = new Map<string, string>();
let writes: string[] = []; let fail = false; let failKey: string | null = null;
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { writes.push(key); if (fail || key === failKey) throw new DOMException('Full', 'QuotaExceededError'); values.set(key, value); },
  removeItem: (key: string) => values.delete(key), clear: () => values.clear(),
  key: (index: number) => [...values.keys()][index] ?? null, get length() { return values.size; },
};
function source(technique: 'FTIR' | 'XPS' | 'Raman' = 'FTIR', projectId = 'project-a') {
  const run = createUploadedSignalRun({ fileName: `${technique}.csv`, technique, sampleIdentity: 'Analytical signal',
    xAxisLabel: 'Position', yAxisLabel: 'Intensity', points: [{ x: 1000, y: 1 }, { x: 1080, y: 10 }, { x: 1100, y: 1 }] });
  run.projectId = projectId;
  run.extractedFeatures = [{ id: 'measured', technique, label: 'Recorded feature', position: 1080, intensity: 10,
    relativeIntensity: 100, prominence: 99, fwhm: 7.2, context: 'Unassigned' }];
  values.set(UPLOADED_SIGNAL_RUNS_KEY, JSON.stringify([run, ...JSON.parse(values.get(UPLOADED_SIGNAL_RUNS_KEY) ?? '[]')]));
  cacheCompleteUploadedRun(run);
  return run;
}
function sessionFor(run: UploadedSignalRun) {
  const session = createAnalysisSession(run.technique.toLowerCase() as 'ftir', run.fileName);
  return saveAnalysisSession({ ...session, source: 'user_uploaded', uploadedRunId: run.id, projectId: run.projectId,
    extractedFeatures: [{ id: 'saved', label: 'Recorded feature', values: { position: '1080', FWHM: '7.2' } }],
    graphData: { ...session.graphData, markers: [{ position: 1080, intensity: 10, label: 'Recorded feature' }] } });
}
beforeEach(() => {
  values.clear(); writes = []; fail = false; failKey = null; clearCanonicalReadCache();
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); vi.stubGlobal('localStorage', storage); vi.stubGlobal('window', { localStorage: storage });
});
afterEach(() => { clearCanonicalReadCache(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('Non-XRD uploaded scientific integrity', () => {
  it('reads, manual configuration and filter changes perform zero scientific writes or result substitution', () => {
    const run = source(); const session = sessionFor(run);
    const beforeRun = structuredClone(run); const beforeSession = getAnalysisSession(session.analysisId);
    const storedBefore = new Map(values);
    storage.setItem(`difaryx-manual-peaks:ftir:${run.id}`, JSON.stringify({ isManual: true,
      peaks: [{ position: 999, intensity: 500, label: 'Foreign UI draft' }] }));
    storage.setItem(`difaryx-manual-peaks:ftir:${session.analysisId}`, JSON.stringify({ isManual: true,
      peaks: [{ position: 999, intensity: 500, label: 'Foreign UI draft' }] }));
    storage.setItem('difaryx_selected_industry_mode', 'All'); writes = [];
    for (let i = 0; i < 3; i++) {
      loadManualPeakDraft(storage, `difaryx-manual-peaks:ftir:${run.id}`);
      expect(getUploadedRunById(run.id)?.extractedFeatures).toEqual(beforeRun.extractedFeatures);
      expect(getAnalysisSession(session.analysisId)).toEqual(beforeSession);
    }
    expect(writes).toEqual([]);
    for (const [key, value] of storedBefore) expect(values.get(key)).toBe(value);
  });
  it.each(['FTIR', 'XPS', 'Raman'] as const)('%s uses measured FWHM, never prominence or invented confidence', technique => {
    const run = source(technique); const before = structuredClone(run);
    const [feature] = uploadedFeaturesForWorkspace(run, { datasetId: run.id, technique: technique.toLowerCase() as 'ftir' });
    expect(feature).toMatchObject({ position: 1080, intensity: 10, fwhm: 7.2 });
    expect(feature.width).toBeUndefined(); expect(feature.confidence).toBeUndefined();
    delete run.extractedFeatures[0].fwhm;
    expect(uploadedFeaturesForWorkspace(run, { datasetId: run.id, technique: technique.toLowerCase() as 'ftir' })[0].fwhm).toBeUndefined();
    run.extractedFeatures[0].fwhm = 7.2; expect(run).toEqual(before);
  });
  it('rejects foreign source/project/technique and honors an exact zero-feature result', () => {
    const run = source(); const session = sessionFor(run);
    expect(uploadedFeaturesForWorkspace(run, { datasetId: 'other', technique: 'ftir' })).toEqual([]);
    expect(uploadedFeaturesForWorkspace(run, { datasetId: run.id, technique: 'xps' })).toEqual([]);
    expect(uploadedFeaturesForWorkspace(run, { datasetId: run.id, technique: 'ftir', projectId: 'other' })).toEqual([]);
    expect(sessionMatchesUploadedSource(session, { datasetId: 'other', technique: 'ftir' })).toBe(false);
    expect(sessionMatchesUploadedSource(session, { datasetId: run.id, technique: 'raman' })).toBe(false);
    run.extractedFeatures = [];
    expect(uploadedFeaturesForWorkspace(run, { datasetId: run.id, technique: 'ftir' })).toEqual([]);
  });
  it('canonical identity/hash/count mismatches are unavailable without modifying the reference', () => {
    const run = source(); run.datasetSha256 = 'a'.repeat(64);
    run.canonicalResult = { authority: 'server', datasetId: run.id, projectId: run.projectId!, organizationId: 'org',
      runId: 'saved-run', resultId: 'saved-result', sourceSha256: run.datasetSha256, featureCount: 1,
      createdAt: 'saved', validationStatus: 'not_run' };
    const scope = { datasetId: run.id, technique: 'ftir' as const, projectId: run.projectId };
    expect(uploadedFeaturesForWorkspace(run, scope)).toHaveLength(1);
    const before = structuredClone(run);
    expect(uploadedFeaturesForWorkspace({ ...run, datasetSha256: 'b'.repeat(64) }, scope)).toEqual([]);
    expect(uploadedFeaturesForWorkspace({ ...run, canonicalResult: { ...run.canonicalResult, featureCount: 2 } }, scope)).toEqual([]);
    expect(uploadedFeaturesForWorkspace({ ...run, canonicalResult: { ...run.canonicalResult, datasetId: 'foreign' } }, scope)).toEqual([]);
    expect(run).toEqual(before);
  });
  it('failed update performs no eviction or premature cache publication', () => {
    const first = source(); const other = source('Raman', 'project-b'); const before = new Map(values);
    const original = structuredClone(getUploadedRunById(first.id)); writes = []; fail = true;
    expect(updateUploadedRunProcessingResults(first.id, { extractedFeatures: [] })).toBe(false);
    expect(writes).toHaveLength(1); expect(values).toEqual(before);
    expect(getUploadedRunById(first.id)).toEqual(original);
    expect(getUploadedRunById(other.id)?.extractedFeatures).toHaveLength(1);
  });
  it('failed session save retains the entire previous session catalog', () => {
    const run = source(); const session = sessionFor(run); const before = new Map(values);
    fail = true;
    expect(() => saveAnalysisSession({ ...session, extractedFeatures: [] })).toThrow();
    expect(values).toEqual(before); expect(getAnalysisSession(session.analysisId)?.extractedFeatures).toEqual(session.extractedFeatures);
  });
  it('a late local storage failure restores scientific catalogs and publishes no changed source', () => {
    const run = source(); const session = sessionFor(run); const before = new Map(values);
    const sourceBefore = structuredClone(getUploadedRunById(run.id)); failKey = UPLOADED_SIGNAL_RUNS_KEY;
    expect(() => commitTechniqueProcessingRun({ source: 'user_uploaded', technique: 'FTIR', datasetId: run.id,
      uploadedRunId: run.id, projectId: run.projectId, sessionId: session.analysisId, fileName: run.fileName,
      parameters: { baseline: 'None' }, outputData: run.points,
      detectedFeatures: [{ label: 'New band', position: 1090, intensity: 2, fwhm: 3 }], processingLog: ['Explicit execution'] })).toThrow(/Previous scientific records were preserved/);
    expect(values).toEqual(before); expect(getUploadedRunById(run.id)).toEqual(sourceBefore);
    expect(getAnalysisSession(session.analysisId)?.extractedFeatures).toEqual(session.extractedFeatures);
  });
  it.each(['FTIR', 'XPS', 'Raman'] as const)('a legitimate explicit %s processing commit preserves source and measurements', technique => {
    const run = source(technique); const session = sessionFor(run); const raw = structuredClone(run.points); writes = [];
    const committed = commitTechniqueProcessingRun({ source: 'user_uploaded', technique, datasetId: run.id,
      uploadedRunId: run.id, projectId: run.projectId, sessionId: session.analysisId, fileName: run.fileName,
      parameters: { baseline: 'None' }, outputData: run.points,
      detectedFeatures: [{ label: 'Measured band', position: 1080, intensity: 10, prominence: 99, fwhm: 7.2 }], processingLog: ['Explicit execution'] });
    expect(committed.uploadedRunUpdated).toBe(true); expect(committed.processingRun.datasetId).toBe(run.id);
    expect(getUploadedRunById(run.id)?.extractedFeatures[0]).toMatchObject({ prominence: 99, fwhm: 7.2 });
    expect(getUploadedRunById(run.id)?.points).toEqual(raw);
    expect(getUploadedRunById(run.id)?.extractedFeatures[0]).not.toHaveProperty('confidence');
  });
  it('stale explicit commits fail before any write; server references cannot be locally overwritten', () => {
    const run = source(); const session = sessionFor(run); const before = new Map(values); writes = [];
    const input = { source: 'user_uploaded' as const, technique: 'FTIR' as const, datasetId: run.id,
      projectId: 'other-project', sessionId: session.analysisId, fileName: run.fileName, parameters: {}, outputData: [],
      detectedFeatures: [], processingLog: [] };
    expect(() => commitTechniqueProcessingRun(input)).toThrow(/does not match/); expect(writes).toEqual([]); expect(values).toEqual(before);
    run.canonicalResult = { authority: 'server', datasetId: run.id, projectId: run.projectId!, organizationId: 'org',
      runId: 'saved-run', resultId: 'immutable-result', sourceSha256: 'a'.repeat(64), featureCount: 1, createdAt: 'saved', validationStatus: 'not_run' };
    cacheCompleteUploadedRun(run);
    expect(updateUploadedRunProcessingResults(run.id, { extractedFeatures: [] })).toBe(false);
    expect(writes).toEqual([]); expect(getUploadedRunById(run.id)?.canonicalResult?.resultId).toBe('immutable-result');
  });
  it('loading corrupt or another source draft is read-only', () => {
    storage.setItem('draft-a', '{broken'); writes = [];
    expect(loadManualPeakDraft(storage, 'draft-a')).toEqual({ isManual: false, peaks: [] });
    expect(loadManualPeakDraft(storage, 'draft-b')).toEqual({ isManual: false, peaks: [] });
    expect(values.get('draft-a')).toBe('{broken'); expect(writes).toEqual([]);
  });
  it('corrupt scientific catalog reads never delete, reset or replace records', () => {
    values.set(UPLOADED_SIGNAL_RUNS_KEY, '{broken'); const before = new Map(values); writes = [];
    expect(() => readUploadedSignalRuns()).toThrow(/Existing records were not replaced/);
    expect(values).toEqual(before); expect(writes).toEqual([]);
  });
});
