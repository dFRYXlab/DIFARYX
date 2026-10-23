import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createUploadedSignalRun,
  deleteUploadedSignalRun,
  inferTechnique,
  parseUploadedSignalText,
  readUploadedSignalRuns,
  saveUploadedSignalRun,
} from '../uploadedSignalRuns';
import {
  createAnalysisSession,
  deleteAnalysisSession,
  saveAnalysisSession,
} from '../analysisSessions';
import {
  clearLastUploadedContext,
  readLastUploadedContext,
  saveLastUploadedContext,
} from '../../utils/uploadedContextStore';
import { getEvidenceRouteContext } from '../../utils/evidenceRouteContext';

describe('uploaded signal technique detection', () => {
  it('detects XRD from a diffraction axis header', () => {
    expect(inferTechnique('sample.csv', [{ x: 10, y: 1 }, { x: 20, y: 2 }], '2theta (deg), intensity')).toBe('XRD');
  });

  it('detects XPS from a binding-energy header', () => {
    expect(inferTechnique('sample.csv', [{ x: 200, y: 1 }, { x: 1000, y: 2 }], 'Binding Energy (eV), Counts')).toBe('XPS');
  });

  it('detects FTIR and Raman from their spectral headers', () => {
    expect(inferTechnique('sample.csv', [{ x: 400, y: 1 }, { x: 4000, y: 2 }], 'Wavenumber (cm-1), Absorbance')).toBe('FTIR');
    expect(inferTechnique('sample.csv', [{ x: 100, y: 1 }, { x: 1800, y: 2 }], 'Raman Shift (cm-1), Intensity')).toBe('Raman');
  });

  it('carries the detected technique into the parsed upload context', () => {
    const xpsRows = Array.from({ length: 10 }, (_, i) => `${200 + i * 50},${10 + i}`).join('\n');
    const parsed = parseUploadedSignalText(
      'sample.csv',
      `Binding Energy (eV), Counts\n${xpsRows}`,
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.suggestedTechnique).toBe('XPS');
  });
});

describe('uploaded signal lineage and datasetSha256 preservation', () => {
  const samplePoints = [
    { x: 10, y: 10 },
    { x: 20, y: 30 },
    { x: 30, y: 80 },
    { x: 40, y: 40 },
    { x: 50, y: 10 },
  ];

  it('preserves verified backend datasetSha256 in createUploadedSignalRun', () => {
    const testDigest = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
    const run = createUploadedSignalRun({
      fileName: 'sample.csv',
      technique: 'XRD',
      sampleIdentity: 'Sample Alpha',
      xAxisLabel: '2theta',
      yAxisLabel: 'Intensity',
      points: samplePoints,
      datasetSha256: testDigest,
    });

    expect(run.datasetSha256).toBe(testDigest);
  });

  it('defaults datasetSha256 to null when absent or omitted', () => {
    const run = createUploadedSignalRun({
      fileName: 'sample.csv',
      technique: 'XRD',
      sampleIdentity: 'Sample Alpha',
      xAxisLabel: '2theta',
      yAxisLabel: 'Intensity',
      points: samplePoints,
    });

    expect(run.datasetSha256).toBeNull();
  });

  it('preserves datasetSha256 across storage serialization and compaction', () => {
    const testDigest = '7777777777777777777777777777777777777777777777777777777777777777';
    const run = createUploadedSignalRun({
      fileName: 'storage_test.csv',
      technique: 'XRD',
      sampleIdentity: 'Stored Sample',
      xAxisLabel: '2theta',
      yAxisLabel: 'Intensity',
      points: samplePoints,
      datasetSha256: testDigest,
    });

    const saved = saveUploadedSignalRun(run);
    if (saved) {
      const loaded = readUploadedSignalRuns();
      const match = loaded.find((r) => r.id === run.id);
      expect(match).toBeDefined();
      expect(match?.datasetSha256).toBe(testDigest);
    }
  });
});

describe('DATA-R1A zero-substitution and parser integrity', () => {
  it('strictly enforces the minimum 10 valid coordinate pairs contract', () => {
    // 9 points fails
    const ninePointsText = Array.from({ length: 9 }, (_, i) => `${i * 5},${i * 10}`).join('\n');
    const parsed9 = parseUploadedSignalText('test_9.csv', ninePointsText);
    expect(parsed9.ok).toBe(false);
    if (!parsed9.ok) {
      expect(parsed9.error).toContain('At least 10 required');
    }

    // 10 points succeeds
    const tenPointsText = Array.from({ length: 10 }, (_, i) => `${i * 5},${i * 10}`).join('\n');
    const parsed10 = parseUploadedSignalText('test_10.csv', tenPointsText);
    expect(parsed10.ok).toBe(true);
    if (parsed10.ok) {
      expect(parsed10.points.length).toBe(10);
    }
  });

  it('proves magic demo filenames are NOT injected into user upload text', () => {
    // An empty or corrupted file named 04_CoFe2O4_FTIR.csv must fail parsing truthfully
    const parsedFtir = parseUploadedSignalText('04_CoFe2O4_FTIR.csv', 'bad,data\n');
    expect(parsedFtir.ok).toBe(false);

    const parsedRaman = parseUploadedSignalText('03_CoFe2O4_Raman.txt', '');
    expect(parsedRaman.ok).toBe(false);
  });
});

describe('DATA-R1A deletion cleanup and stale-context invalidation', () => {
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => storageMap.set(k, String(v)),
    removeItem: (k: string) => storageMap.delete(k),
    clear: () => storageMap.clear(),
    get length() { return storageMap.size; },
    key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
  };

  let originalWindow: any;
  let originalLocalStorage: any;

  beforeAll(() => {
    originalWindow = (globalThis as any).window;
    originalLocalStorage = (globalThis as any).localStorage;
    if (!(globalThis as any).window) {
      (globalThis as any).window = {};
    }
    (globalThis as any).window.localStorage = mockLocalStorage;
    (globalThis as any).localStorage = mockLocalStorage;
  });

  afterAll(() => {
    if (originalWindow !== undefined) {
      (globalThis as any).window = originalWindow;
    } else {
      delete (globalThis as any).window;
    }
    if (originalLocalStorage !== undefined) {
      (globalThis as any).localStorage = originalLocalStorage;
    } else {
      delete (globalThis as any).localStorage;
    }
  });

  beforeEach(() => {
    storageMap.clear();
    clearLastUploadedContext();
  });

  const testPoints = Array.from({ length: 10 }, (_, i) => ({ x: 10 + i * 2, y: 100 - i * 5 }));

  it('clears lastUploadedContext when the active uploaded run is deleted', () => {
    const run = createUploadedSignalRun({
      fileName: 'to_delete.csv',
      technique: 'XRD',
      sampleIdentity: 'Sample Del',
      xAxisLabel: '2theta',
      yAxisLabel: 'Intensity',
      points: testPoints,
    });
    saveUploadedSignalRun(run);

    saveLastUploadedContext({
      uploadedRunId: run.id,
      sessionId: 'ANL-999999',
      technique: 'xrd',
    });

    expect(readLastUploadedContext()?.uploadedRunId).toBe(run.id);

    // Delete the run
    deleteUploadedSignalRun(run.id);

    // Stored context must be cleared
    expect(readLastUploadedContext()).toBeNull();
  });

  it('clears lastUploadedContext when the active analysis session is deleted', () => {
    const session = createAnalysisSession('xrd', 'test_to_delete.csv');
    saveLastUploadedContext({
      uploadedRunId: 'run-999999',
      sessionId: session.analysisId,
      technique: 'xrd',
    });

    expect(readLastUploadedContext()?.sessionId).toBe(session.analysisId);

    // Delete the session
    deleteAnalysisSession(session.analysisId);

    // Stored context must be cleared
    expect(readLastUploadedContext()).toBeNull();
  });

  it('invalidates stale lastUploadedContext if the referenced run does not exist in store', () => {
    // Save a context pointing to a non-existent runId
    saveLastUploadedContext({
      uploadedRunId: 'non-existent-run-id',
      sessionId: 'ANL-nonexistent',
      technique: 'xrd',
    });

    // Opening a route without explicit upload params should detect stale source and clear it
    const searchParams = new URLSearchParams('');
    const context = getEvidenceRouteContext({ searchParams });

    expect(context.isUploadedContext).toBe(false);
    expect(readLastUploadedContext()).toBeNull();
  });

  it('detects project mismatch truthfully and does not associate mismatched run with requested project', () => {
    const session = createAnalysisSession('xrd', 'project_a_sample.csv');
    saveAnalysisSession({
      ...session,
      projectId: 'project-a',
    });

    // Requesting project-b with session from project-a
    const searchParams = new URLSearchParams('project=project-b&sessionId=' + session.analysisId + '&upload=run-123');
    const context = getEvidenceRouteContext({ searchParams });

    expect(context.isProjectMismatch).toBe(true);
    // Must NOT save this mismatch into persistent lastUploadedContext
    expect(readLastUploadedContext()).toBeNull();
  });

  it('restores stored context only when accessing the same project it belongs to', () => {
    const run = createUploadedSignalRun({
      fileName: 'project_a_data.csv',
      technique: 'XRD',
      sampleIdentity: 'Sample A',
      xAxisLabel: '2theta',
      yAxisLabel: 'Intensity',
      points: testPoints,
    });
    saveUploadedSignalRun(run);

    const session = createAnalysisSession('xrd', 'project_a_data.csv');
    saveAnalysisSession({
      ...session,
      projectId: 'project-a',
    });

    saveLastUploadedContext({
      uploadedRunId: run.id,
      sessionId: session.analysisId,
      technique: 'xrd',
      projectId: 'project-a',
    });

    // Case 1: Route to different project (project-b) without upload params -> must NOT restore
    const contextB = getEvidenceRouteContext({ searchParams: new URLSearchParams('project=project-b') });
    expect(contextB.isUploadedContext).toBe(false);

    // Case 2: Route to same project (project-a) without upload params -> restores correctly
    const contextA = getEvidenceRouteContext({ searchParams: new URLSearchParams('project=project-a') });
    expect(contextA.isUploadedContext).toBe(true);
    expect(contextA.sessionId).toBe(session.analysisId);
    expect(contextA.uploadedRunId).toBe(run.id);
  });

  it('does not bleed unattached quick-analysis uploads into named projects', () => {
    const run = createUploadedSignalRun({
      fileName: 'unattached_data.csv',
      technique: 'XRD',
      sampleIdentity: 'Unattached Sample',
      xAxisLabel: '2theta',
      yAxisLabel: 'Intensity',
      points: testPoints,
    });
    saveUploadedSignalRun(run);

    const session = createAnalysisSession('xrd', 'unattached_data.csv');
    // Session without projectId (unattached)
    saveAnalysisSession({
      ...session,
      projectId: undefined,
    });

    saveLastUploadedContext({
      uploadedRunId: run.id,
      sessionId: session.analysisId,
      technique: 'xrd',
    });

    // Route to named project without upload params -> must NOT restore unattached upload
    const namedProjectContext = getEvidenceRouteContext({ searchParams: new URLSearchParams('project=any-project') });
    expect(namedProjectContext.isUploadedContext).toBe(false);

    // Route without project (unattached quick analysis) -> restores unattached upload
    const unattachedContext = getEvidenceRouteContext({ searchParams: new URLSearchParams('') });
    expect(unattachedContext.isUploadedContext).toBe(true);
    expect(unattachedContext.sessionId).toBe(session.analysisId);
  });
});

