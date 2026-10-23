import { beforeEach, describe, expect, it } from 'vitest';
import { commitTechniqueProcessingRun } from '../../../data/canonicalProcessingCommit';
import { getAnalysisSession, saveAnalysisSession } from '../../../data/analysisSessions';
import { getDataset, getProcessingRun } from '../../../data/demoProjects';
import {
  createNotebookEntryFromTechniqueRun,
  getNotebookEntry,
  saveNotebookEntry,
} from '../../../data/workflowPipeline';
import { resolveNavigationProjectId } from '../../layout/DashboardLayout';
import {
  isProcessingRunCurrentForWorkspace,
  shouldExposeTechniqueOutput,
} from '../TechniqueWorkspaceShell';
import { buildTechniqueRunReportSections } from '../../../pages/ReportBuilder';
import { resolveNotebookMicroFlow } from '../../../pages/NotebookLab';

const memoryStorage: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (key: string) => memoryStorage[key] ?? null,
  setItem: (key: string, value: string) => { memoryStorage[key] = String(value); },
  removeItem: (key: string) => { delete memoryStorage[key]; },
  clear: () => { Object.keys(memoryStorage).forEach((key) => delete memoryStorage[key]); },
  get length() { return Object.keys(memoryStorage).length; },
  key: (index: number) => Object.keys(memoryStorage)[index] ?? null,
};

(globalThis as typeof globalThis & { window: typeof globalThis; localStorage: typeof mockLocalStorage }).window = globalThis;
(globalThis as typeof globalThis & { localStorage: typeof mockLocalStorage }).localStorage = mockLocalStorage;

function commitXpsRecord(sessionId?: string) {
  return commitTechniqueProcessingRun({
    projectId: 'cufe2o4-sba15',
    projectName: 'CuFe2O4 / SBA-15',
    datasetId: 'xps-cufe2o4-sba15-demo',
    technique: 'XPS',
    sessionId,
    source: 'demo',
    mode: 'project',
    sampleName: 'CuFe2O4 / SBA-15',
    fileName: 'cufe2o4-sba15_xps_demo.xy',
    createSessionIfMissing: true,
    parameters: { backgroundMethod: 'Shirley', regionSelection: 'Survey' },
    outputData: [{ x: 934.5, y: 42 }, { x: 710.8, y: 31 }],
    detectedFeatures: [{
      id: 'xps-feature-cu-2p',
      label: 'Cu 2p',
      position: 934.5,
      intensity: 42,
      assignment: 'Cu surface-state candidate',
    }],
    matchResult: {
      phase: 'Cu surface-state candidate',
      claimStatus: 'supported',
      matchedPeaks: 1,
      missingPeaks: [],
      unexplainedPeaks: [],
      caveat: 'XPS evidence is surface-specific; bulk composition requires complementary verification.',
    },
    processingLog: ['Processed XPS survey'],
  });
}

describe('XPS scientific record continuity and isolation', () => {
  beforeEach(() => mockLocalStorage.clear());

  it('creates one stable AnalysisSession for a committed XPS ProcessingRun and reopens both identities', () => {
    const committed = commitXpsRecord();

    expect(committed.analysisSession).not.toBeNull();
    expect(committed.analysisSession?.technique).toBe('xps');
    expect(committed.analysisSession?.projectId).toBe('cufe2o4-sba15');
    expect(getProcessingRun(committed.processingRun.id)?.datasetId).toBe('xps-cufe2o4-sba15-demo');
    expect(getAnalysisSession(committed.analysisSession?.analysisId)?.fileName).toBe('cufe2o4-sba15_xps_demo.xy');
  });

  it('projects the same XPS run/session into Notebook and Report without XRD substitution or percentages', () => {
    const committed = commitXpsRecord();
    const session = committed.analysisSession!;
    const entry = createNotebookEntryFromTechniqueRun(committed.processingRun, session, 'CuFe2O4 / SBA-15');
    saveNotebookEntry(entry);

    const reopenedEntry = getNotebookEntry(entry.id);
    expect(reopenedEntry?.processingResultId).toBe(committed.processingRun.id);
    expect(reopenedEntry?.sourceLabel).toContain(session.analysisId);
    expect(reopenedEntry?.sections.flatMap((section) => section.lines).join('\n')).toContain('Technique: XPS');

    const sections = buildTechniqueRunReportSections(
      committed.processingRun,
      getDataset(committed.processingRun.datasetId),
      session,
      entry,
    );
    const reportText = sections.flatMap((section) => section.lines).join('\n');
    expect(reportText).toContain('Technique: XPS');
    expect(reportText).toContain('cufe2o4-sba15_xps_demo.xy');
    expect(reportText).toContain(committed.processingRun.id);
    expect(reportText).not.toContain('Technique: XRD');
    expect(reportText).not.toMatch(/(?:overall score|evidence coverage|completeness):?\s*\d+%/i);
    expect(resolveNotebookMicroFlow(null)).toEqual([
      'Evidence',
      'Interpretation',
      'Validation boundary',
      'Scientific record',
    ]);
  });

  it('fails closed when an XPS context has no XPS dataset or graph', () => {
    expect(shouldExposeTechniqueOutput({
      isUploadedContext: false,
      hasSnapshotDataset: false,
      hasQuickSession: false,
      hasRestoredRun: false,
      evidenceAvailable: false,
      graphPointCount: 0,
    })).toBe(false);
  });

  it('saving processing output does not confer scientific validation', () => {
    const { analysisSession } = commitXpsRecord();
    expect(analysisSession?.processingState).toContain('Scientific validation not run');
    expect(analysisSession?.processingState).not.toContain('· Validated');
    for (const step of analysisSession?.processingPipeline ?? []) {
      if (/validat|refine|rietveld|pawley|le.?bail|fit|claim-boundary/i.test(step.id)) expect(step.status).toBe('pending');
    }
    saveAnalysisSession({ ...analysisSession!, processingPipeline: [
      { id: 'validation', label: 'Validation', status: 'active', notes: 'Not executed' },
      { id: 'peak-fitting', label: 'Fit', status: 'pending', notes: 'Not executed' },
      { id: 'unperformed-stage', label: 'Other operation', status: 'pending', notes: 'Not executed' },
    ] });
    const reopened = commitXpsRecord(analysisSession!.analysisId).analysisSession!;
    expect(reopened.processingPipeline.map(step => step.status)).toEqual(['pending', 'pending', 'pending']);
  });

  it('rejects cross-project, cross-technique, and cross-dataset processing runs', () => {
    const { processingRun } = commitXpsRecord();
    expect(isProcessingRunCurrentForWorkspace(processingRun, 'xps', 'cufe2o4-sba15', processingRun.datasetId)).toBe(true);
    expect(isProcessingRunCurrentForWorkspace(processingRun, 'xps', 'cofe2o4', processingRun.datasetId)).toBe(false);
    expect(isProcessingRunCurrentForWorkspace(processingRun, 'xrd', 'cufe2o4-sba15', processingRun.datasetId)).toBe(false);
    expect(isProcessingRunCurrentForWorkspace(processingRun, 'xps', 'cufe2o4-sba15', 'xrd-cufe2o4-clean')).toBe(false);
  });

  it('preserves the active known project in global navigation and never substitutes an unknown project', () => {
    expect(resolveNavigationProjectId('cufe2o4-sba15')).toBe('cufe2o4-sba15');
    expect(resolveNavigationProjectId('missing-project')).toBeNull();
  });
});
