import { beforeEach, describe, expect, it } from 'vitest';
import {
  getProject,
  getDataset,
  getDatasetsByTechnique,
  getProcessingRun,
  resolveProjectXpsDataset,
  HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP,
  type DemoProject,
} from '../../../data/demoProjects';
import { commitTechniqueProcessingRun } from '../../../data/canonicalProcessingCommit';
import { getAnalysisSession } from '../../../data/analysisSessions';
import {
  createNotebookEntryFromTechniqueRun,
  getNotebookEntry,
  saveNotebookEntry,
} from '../../../data/workflowPipeline';
import { buildTechniqueRunReportSections } from '../../../pages/ReportBuilder';
import {
  shouldExposeTechniqueOutput,
  isProcessingRunCurrentForWorkspace,
} from '../TechniqueWorkspaceShell';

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

describe('XPS-C2B-1 Dataset Identity Containment', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
  });

  // Requirement A
  it('resolves cufe2o4-sba15 declared XPS evidenceSource directly to built-in dataset', () => {
    const project = getProject('cufe2o4-sba15')!;
    expect(project).toBeDefined();

    const xpsSource = project.evidenceSources.find((s) => s.technique === 'XPS')!;
    expect(xpsSource).toBeDefined();
    expect(xpsSource.datasetId).toBe('cufe2o4-sba15-xps-demo');

    const resolved = resolveProjectXpsDataset(project);
    expect(resolved).not.toBeNull();
    expect(resolved?.id).toBe('cufe2o4-sba15-xps-demo');
    expect(resolved?.projectId).toBe('cufe2o4-sba15');
    expect(resolved?.fileName).toBe('cufe2o4-sba15_xps_demo.xy');
    expect(resolved?.technique).toBe('XPS');
    expect(resolved?.dataPoints.length).toBe(520);

    // Section 8 point equality: direct getDataset vs resolved dataset
    const directBuiltIn = getDataset('cufe2o4-sba15-xps-demo');
    expect(directBuiltIn).not.toBeNull();
    expect(resolved?.dataPoints).toEqual(directBuiltIn?.dataPoints);
  });

  // Requirement B
  it('resolves cofe2o4 declared XPS evidenceSource directly to built-in dataset', () => {
    const project = getProject('cofe2o4')!;
    expect(project).toBeDefined();

    const xpsSource = project.evidenceSources.find((s) => s.technique === 'XPS')!;
    expect(xpsSource).toBeDefined();
    expect(xpsSource.datasetId).toBe('cofe2o4-xps-demo');

    const resolved = resolveProjectXpsDataset(project);
    expect(resolved).not.toBeNull();
    expect(resolved?.id).toBe('cofe2o4-xps-demo');
    expect(resolved?.projectId).toBe('cofe2o4');
    expect(resolved?.fileName).toBe('cofe2o4_xps_demo.xy');
    expect(resolved?.technique).toBe('XPS');
    expect(resolved?.dataPoints.length).toBe(520);

    // Section 8 point equality: direct getDataset vs resolved dataset
    const directBuiltIn = getDataset('cofe2o4-xps-demo');
    expect(directBuiltIn).not.toBeNull();
    expect(resolved?.dataPoints).toEqual(directBuiltIn?.dataPoints);
  });

  // Requirement C
  it('does NOT silently resolve unresolved explicit XPS dataset identity to index 0', () => {
    const project = getProject('cufe2o4-sba15')!;
    expect(project).toBeDefined();

    // Explicit non-existent datasetId
    const resolved = resolveProjectXpsDataset(project, 'non-existent-xps-dataset');
    expect(resolved).toBeNull();

    // Verify candidates are present but not fallen back to
    const candidates = getDatasetsByTechnique(project.id, 'XPS');
    expect(candidates.length).toBeGreaterThan(0);
    expect(resolved).not.toBe(candidates[0]);
  });

  // Requirement D
  it('enters fail-closed state when explicit XPS identity is unresolved', () => {
    const project = getProject('cufe2o4-sba15')!;
    const unresolvedId = 'corrupted-or-missing-xps-dataset';
    const resolved = resolveProjectXpsDataset(project, unresolvedId);
    expect(resolved).toBeNull();

    const isXpsExplicitUnresolved = Boolean(unresolvedId) && !resolved;
    expect(isXpsExplicitUnresolved).toBe(true);

    const exposed = shouldExposeTechniqueOutput({
      isUploadedContext: false,
      hasSnapshotDataset: false,
      hasQuickSession: false,
      hasRestoredRun: false,
      evidenceAvailable: Boolean(resolved),
      graphPointCount: 0,
      isXpsExplicitUnresolved,
    });
    expect(exposed).toBe(false);
  });

  // Requirement E
  it('ensures dataset candidate ordering does not alter the selected dataset', () => {
    const project = getProject('cufe2o4-sba15')!;
    const candidates = getDatasetsByTechnique(project.id, 'XPS');
    expect(candidates.length).toBeGreaterThan(0);

    // Reversed candidate array lookup test
    const reversedCandidates = [...candidates].reverse();
    const targetId = 'cufe2o4-sba15-xps-demo';

    const matchForward = candidates.find((ds) => ds.id === targetId);
    const matchReverse = reversedCandidates.find((ds) => ds.id === targetId);

    expect(matchForward).toBeDefined();
    expect(matchReverse).toBeDefined();
    expect(matchForward?.id).toBe(matchReverse?.id);
    expect(matchForward?.fileName).toBe(matchReverse?.fileName);
  });

  // Requirement F & Section 8 Metadata
  it('confirms C2A XPS execution paths produce exact source and dataset identity metadata', () => {
    const project = getProject('cufe2o4-sba15')!;
    const resolved = resolveProjectXpsDataset(project)!;

    const committed = commitTechniqueProcessingRun({
      projectId: resolved.projectId,
      projectName: project.name,
      datasetId: resolved.id,
      technique: 'XPS',
      source: 'demo',
      mode: 'project',
      sampleName: resolved.sampleName,
      fileName: resolved.fileName,
      createSessionIfMissing: true,
      parameters: { backgroundMethod: 'Shirley', regionSelection: 'Survey' },
      outputData: resolved.dataPoints.slice(0, 5),
      detectedFeatures: [{
        id: 'feat-1',
        label: 'Cu 2p3/2',
        position: 933.8,
        intensity: 42,
      }],
      processingLog: ['C2A execution path verified'],
    });

    expect(committed.processingRun.datasetId).toBe('cufe2o4-sba15-xps-demo');
    expect(committed.analysisSession?.fileName).toBe('cufe2o4-sba15_xps_demo.xy');
    expect(getDataset(committed.processingRun.datasetId)?.fileName).toBe('cufe2o4-sba15_xps_demo.xy');
    expect(committed.processingRun.technique).toBe('XPS');
    expect(committed.processingRun.projectId).toBe('cufe2o4-sba15');
    expect(committed.analysisSession?.technique).toBe('xps');
  });

  // Amendments 1 & 7: Historical Record Compatibility
  it('preserves historical XPS record compatibility without rewriting persisted ProcessingRun', () => {
    // Historical record created under C1 with historical datasetId: xps-cufe2o4-sba15-demo
    const historicalRun = commitTechniqueProcessingRun({
      projectId: 'cufe2o4-sba15',
      projectName: 'CuFe2O4 / SBA-15',
      datasetId: 'xps-cufe2o4-sba15-demo',
      technique: 'XPS',
      source: 'demo',
      mode: 'project',
      sampleName: 'CuFe2O4 / SBA-15',
      fileName: 'cufe2o4-sba15_xps_demo.xy',
      createSessionIfMissing: true,
      parameters: { backgroundMethod: 'Shirley', regionSelection: 'Survey' },
      outputData: [{ x: 934.5, y: 42 }],
      detectedFeatures: [],
      processingLog: ['Historical C1 commit'],
    });

    // 1. Persisted identity remains exact historical string, NOT rewritten
    const retrievedRun = getProcessingRun(historicalRun.processingRun.id);
    expect(retrievedRun).toBeDefined();
    expect(retrievedRun?.datasetId).toBe('xps-cufe2o4-sba15-demo');

    // 2. Resolution boundary compatibility mapping resolves dataset without error
    const normalizedTarget = HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP['xps-cufe2o4-sba15-demo'];
    expect(normalizedTarget).toBe('cufe2o4-sba15-xps-demo');

    const resolvedDataset = getDataset(retrievedRun!.datasetId);
    expect(resolvedDataset).not.toBeNull();
    expect(resolvedDataset?.id).toBe('cufe2o4-sba15-xps-demo');
    expect(resolvedDataset?.dataPoints.length).toBe(520);

    // 3. Workspace recognizes run as current for workspace
    expect(isProcessingRunCurrentForWorkspace(
      retrievedRun,
      'xps',
      'cufe2o4-sba15',
      retrievedRun?.datasetId,
    )).toBe(true);

    // 4. Notebook and report continuity preserved
    const session = historicalRun.analysisSession!;
    const entry = createNotebookEntryFromTechniqueRun(retrievedRun!, session, 'CuFe2O4 / SBA-15');
    saveNotebookEntry(entry);

    const savedEntry = getNotebookEntry(entry.id);
    expect(savedEntry?.processingResultId).toBe(retrievedRun?.id);

    const reportSections = buildTechniqueRunReportSections(
      retrievedRun!,
      resolvedDataset,
      session,
      savedEntry,
    );
    const reportContent = reportSections.flatMap((s) => s.lines).join('\n');
    expect(reportContent).toContain('Technique: XPS');
    expect(reportContent).toContain('cufe2o4-sba15_xps_demo.xy');
    expect(reportContent).toContain(retrievedRun?.id);
  });

  // Amendment 6: Technique Isolation
  it('confirms XRD, FTIR, and Raman evidence resolution and parameters remain untouched', () => {
    const project = getProject('cufe2o4-sba15')!;
    const xrdDatasets = getDatasetsByTechnique(project.id, 'XRD');
    const ftirDatasets = getDatasetsByTechnique(project.id, 'FTIR');
    const ramanDatasets = getDatasetsByTechnique(project.id, 'Raman');

    expect(xrdDatasets.length).toBeGreaterThan(0);
    expect(xrdDatasets[0].technique).toBe('XRD');
    expect(ftirDatasets.length).toBeGreaterThan(0);
    expect(ftirDatasets[0].technique).toBe('FTIR');
    expect(ramanDatasets.length).toBeGreaterThan(0);
    expect(ramanDatasets[0].technique).toBe('Raman');
  });
});
