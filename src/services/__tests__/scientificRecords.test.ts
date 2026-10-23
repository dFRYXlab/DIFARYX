/** Real runner / mocked HTTP durability tests. These are NOT staging acceptance. */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { XRD_DEMO_DATASETS } from '../../data/xrdDemoDatasets';
import { runXrdPhaseIdentificationAgent } from '../../agents/xrdAgent/runner';
import { createUploadedSignalRun, readUploadedSignalRuns } from '../../data/uploadedSignalRuns';
import { clearCanonicalReadCache, cachedCanonicalDataset, cacheCanonicalDataset, cachedServerDatasetMetadata } from '../../data/canonicalScientificCache';
import { setRecordScope } from '../../utils/recordNamespace';
import { computeSha256FromArrayBuffer } from '../../utils/cryptoSha256';
import { persistServerProcessing, cacheSavedServerResult, restoreServerScientificRecords, canonicalResultReference } from '../api/scientificRecords';
import { uploadedAgentDataset, sourceFromDataset } from '../../components/agent-demo/agentSourceContext';
import { getProjectEvidenceSnapshot } from '../../utils/evidenceSnapshot';
import { compactRunForStorage } from '../../utils/localStorageSafe';
import { executeAgentInvestigation } from '../agentOrchestrator';
import { createCanonicalRunBinding } from '../../components/agent-demo/agentRunFoundation';
import { saveCanonicalAgentInvestigationDurably, getCanonicalAgentInvestigation } from '../../data/agentInvestigationRepository';
import { createAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntryDurably } from '../../data/agentInvestigationHandoffs';
import { saveProjectAuthoredRecord, restoreAuthoredRecords } from '../api/authoredRecords';
import { clearAuthoredReadCache, cachedAuthoredRecords } from '../../data/authoredRecordCache';
import { getNotebookEntry } from '../../data/workflowPipeline';

const transport = vi.hoisted(() => ({ request: vi.fn(), projects: vi.fn() }));
vi.mock('../api/client', () => ({ makeRequest: transport.request }));
vi.mock('../api/projects', () => ({ listProjects: transport.projects }));
vi.mock('../../utils/indexedDbStorage', () => ({
  saveCanonicalDatasetRecord: vi.fn(async () => ({ ok: false, error: 'Browser cache intentionally unavailable' })),
  getCanonicalDatasetRecord: vi.fn(async (id: string) => (await import('../../data/canonicalScientificCache')).cachedCanonicalDataset(id)),
  listAllCanonicalDatasetRecords: vi.fn(async () => []),
}));

describe('server scientific authority and complete evidence', () => {
  const datasetId = '10000000-0000-4000-8000-000000000001';
  const projectId = '10000000-0000-4000-8000-000000000002';
  let durable: any;
  let bytes: ArrayBuffer;
  let run: ReturnType<typeof createUploadedSignalRun>;
  let features: any[];
  let authored: any[];
  beforeEach(async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    vi.stubGlobal('crypto', webcrypto);
    setRecordScope({ userId: 'user-a', organizationId: 'org-a' });
    clearCanonicalReadCache();
    clearAuthoredReadCache();
    authored=[];
    durable = null;
    const fixture = XRD_DEMO_DATASETS[0];
    const computed = runXrdPhaseIdentificationAgent({ datasetId: fixture.id, sampleName: fixture.sampleName,
      sourceLabel: fixture.fileName, dataPoints: fixture.dataPoints }, { minProminence: 0.1, minHeight: 0.1, minDistance: 0.05 });
    expect(computed.validation.ok).toBe(true);
    features = computed.detectedPeaks.map((peak, index) => ({ id: `peak-${index}`, technique: 'XRD', label: peak.label ?? '',
      position: peak.position, intensity: peak.intensity, fwhm: peak.fwhm, relativeIntensity: peak.intensity, prominence: peak.prominence, context: 'Detected peak' }));
    expect(features.length).toBeGreaterThan(12);
    bytes = new TextEncoder().encode(fixture.dataPoints.map((p) => `${p.x},${p.y}`).join('\n')).buffer as ArrayBuffer;
    run = { ...createUploadedSignalRun({ fileName: 'existing-xrd-fixture.xy', points: fixture.dataPoints, technique: 'XRD', sampleIdentity: 'Regression fixture', xAxisLabel: '2theta', yAxisLabel: 'Intensity' }),
      id: datasetId, projectId, datasetSha256: await computeSha256FromArrayBuffer(bytes) };
    transport.projects.mockResolvedValue({ projects: [{ id: projectId, title: 'Owned project', organizationId: 'org-a', ownerUserId: 'user-a', createdAt: run.createdAt, updatedAt: run.createdAt }], nextCursor: null });
    transport.request.mockImplementation(async (path: string, options: any) => {
      if (path==='/api/v1/authored-records?limit=100') return {items:structuredClone(authored),nextCursor:null};
      if (path.endsWith('/authored-records') && options.method==='POST') {
        const body=options.body;
        const saved={ recordId:crypto.randomUUID(),organizationId:'org-a',projectId,creatorId:'user-a',
          recordType:body.recordType,clientRecordId:body.clientRecordId,title:body.title,payload:body.payload,
          sourceRefs:[canonicalResultReference(durable)],version:1,linkedRecordId:null,
          createdAt:new Date().toISOString(),updatedAt:new Date().toISOString() };
        authored.push(structuredClone(saved)); return structuredClone(saved);
      }
      if (path.endsWith('/source')) return bytes.slice(0);
      if (path === '/api/v1/datasets?limit=100') return { items: [{ id: datasetId, projectId, technique: 'xrd', displayFilename: run.fileName, datasetStatus: 'pending_validation', createdAt: run.createdAt }], nextCursor: null };
      if (path.endsWith('/processing-results') && options.method === 'POST') {
        durable = { ...options.body, runId: crypto.randomUUID(), resultId: crypto.randomUUID(), organizationId: 'org-a',
          projectId, datasetId, technique: 'xrd', featureCount: options.body.features.length, validationStatus: 'not_run', createdAt: new Date().toISOString() };
        return structuredClone(durable);
      }
      if (path.endsWith('/processing-results')) return { items: durable ? [{ runId: durable.runId }] : [] };
      if (durable && path === `/api/v1/processing-results/${durable.runId}`) return structuredClone(durable);
      throw new Error(`Unexpected test request: ${path}`);
    });
  });
  afterEach(() => { clearCanonicalReadCache(); clearAuthoredReadCache(); setRecordScope(null); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
  it('preserves the real runner count through server save, Agent, Notebook and Report source', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    const source = cachedCanonicalDataset(datasetId)!;
    const result = await persistServerProcessing(run, features, { executionInputKey: 'fixture-parameters' }, [], 'initial', crypto.randomUUID());
    await cacheSavedServerResult(source, result);
    const canonical = cachedCanonicalDataset(datasetId)!;
    const agent = sourceFromDataset(uploadedAgentDataset(canonical)!);
    const notebook = getProjectEvidenceSnapshot(projectId, { source: 'user_uploaded', uploadedRunId: datasetId });
    const report = getProjectEvidenceSnapshot(projectId, { source: 'user_uploaded', uploadedRunId: datasetId });
    for (const count of [durable.featureCount, canonical.extractedFeatures.length, agent.detectedFeatures.length,
      notebook.activeDataset!.detectedFeatures.length, report.activeDataset!.detectedFeatures.length]) expect(count).toBe(features.length);
    for (const ref of [agent.canonicalResult, notebook.activeDataset!.canonicalResult, report.activeDataset!.canonicalResult]) expect(ref).toEqual(canonicalResultReference(result));
    const index = compactRunForStorage(readUploadedSignalRuns()[0]);
    expect(index.extractedFeatures).toEqual([]);
    expect(index.featureCount).toBe(features.length);
    console.info(`Batch 1C.3 existing fixture: processing/server/Agent/Notebook/Report = ${features.length}`);
  });
  it('restores the same result and all evidence after complete browser cache loss', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    const result = await persistServerProcessing(run, features, {}, [], 'initial', crypto.randomUUID());
    await cacheSavedServerResult(cachedCanonicalDataset(datasetId)!, result);
    clearCanonicalReadCache();
    expect(cachedCanonicalDataset(datasetId)).toBeNull();
    await restoreServerScientificRecords(undefined, datasetId, result.runId);
    expect(cachedCanonicalDataset(datasetId)!.canonicalResult?.resultId).toBe(result.resultId);
    expect(cachedCanonicalDataset(datasetId)!.extractedFeatures).toEqual(features);
    expect(cachedCanonicalDataset(datasetId)!.extractedFeatures[0].fwhm).toBe(features[0].fwhm);
    expect(cachedServerDatasetMetadata()).toHaveLength(1);
  });
  it('restores server-owned Agent, Notebook and Report records and their complete source after cache loss', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    const result = await persistServerProcessing(run, features, {}, [], 'initial', crypto.randomUUID());
    await cacheSavedServerResult(cachedCanonicalDataset(datasetId)!, result);
    const dataset = uploadedAgentDataset(cachedCanonicalDataset(datasetId)!)!;
    const objective = 'Identify candidate crystalline phases with limitations';
    const session = await executeAgentInvestigation(objective, { datasetId, sampleName: dataset.sampleName,
      sourceLabel: dataset.fileName, dataPoints: dataset.dataPoints });
    const binding = createCanonicalRunBinding(session, { projectId, sampleIdentity: dataset.sampleName,
      objective, datasetId, sourceLabel: dataset.fileName, technique: 'XRD' }, dataset);
    const saved = await saveCanonicalAgentInvestigationDurably(binding, 'Owned project');
    const storedSource = authored[0].payload.binding.source;
    expect(storedSource.dataPoints).toEqual([]);
    expect(storedSource.detectedFeatures).toEqual([]);
    expect(storedSource.canonicalResult.featureCount).toBe(features.length);
    expect(saved.sourceInvestigationRoute).toContain(`canonicalRun=${result.runId}`);
    const notebook = await saveAgentInvestigationNotebookEntryDurably(saved);
    const report = await saveProjectAuthoredRecord({kind:'report',clientRecordId:`report-${notebook.id}`,projectId,
      title:'Report draft',payload:{ id:`report-${notebook.id}`,projectId,title:'Report draft',sections:notebook.sections,
        notebookEntryId:notebook.id,canonicalResult:notebook.canonicalResult },refs:[notebook.canonicalResult!],linkedClientRecordId:notebook.id });
    clearCanonicalReadCache();
    clearAuthoredReadCache();
    expect(getCanonicalAgentInvestigation(saved.investigationId)).toBeNull();
    expect(getNotebookEntry(notebook.id)).toBeNull();
    await restoreAuthoredRecords();
    await restoreServerScientificRecords(undefined, datasetId, result.runId);
    const reopened = getCanonicalAgentInvestigation(saved.investigationId)!;
    expect(reopened.binding.source.detectedFeatures).toHaveLength(features.length);
    expect(createAgentInvestigationNotebookEntry(reopened).canonicalResult).toEqual(canonicalResultReference(result));
    expect(getNotebookEntry(notebook.id)?.canonicalResult?.featureCount).toBe(features.length);
    expect(cachedAuthoredRecords('report')[0].sourceRefs[0].featureCount).toBe(features.length);
    expect(cachedAuthoredRecords('report')[0].recordId).toBe(report.recordId);
    setRecordScope(null); expect(cachedAuthoredRecords()).toEqual([]);
    setRecordScope({userId:'user-a',organizationId:'org-a'});
    await restoreAuthoredRecords();
    expect(cachedAuthoredRecords()).toHaveLength(3);
    setRecordScope({userId:'user-b',organizationId:'org-b'});
    expect(cachedAuthoredRecords()).toEqual([]);
  });
  it('accepts a JSONB key-order round trip but still rejects changed immutable investigation context', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    const result = await persistServerProcessing(run, features, {}, [], 'initial', crypto.randomUUID());
    await cacheSavedServerResult(cachedCanonicalDataset(datasetId)!, result);
    const dataset = uploadedAgentDataset(cachedCanonicalDataset(datasetId)!)!;
    const objective = 'Identify candidate crystalline phases with limitations';
    const session = await executeAgentInvestigation(objective, { datasetId, sampleName: dataset.sampleName,
      sourceLabel: dataset.fileName, dataPoints: dataset.dataPoints });
    const binding = createCanonicalRunBinding(session, { projectId, sampleIdentity: dataset.sampleName,
      objective, datasetId, sourceLabel: dataset.fileName, technique: 'XRD' }, dataset);
    await saveCanonicalAgentInvestigationDurably(binding, 'Owned project');
    const reorder = (value: any): any => Array.isArray(value) ? value.map(reorder)
      : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).reverse().map(key => [key, reorder(value[key])])) : value;
    authored[0] = reorder(authored[0]);
    clearAuthoredReadCache();
    await restoreAuthoredRecords();
    await expect(saveCanonicalAgentInvestigationDurably(binding, 'Owned project')).resolves.toBeTruthy();
    const changed = { ...binding, submitted: { ...binding.submitted, sampleIdentity: 'Changed scientific context' } };
    await expect(saveCanonicalAgentInvestigationDurably(changed, 'Owned project')).rejects.toThrow();
  });
  it('does not replace an acknowledged authored record after a failed edit', async () => {
    await restoreServerScientificRecords(undefined,datasetId);
    const result=await persistServerProcessing(run,features,{},[],'initial',crypto.randomUUID());
    const ref=canonicalResultReference(result);
    const input={kind:'report' as const,clientRecordId:'report-failure',projectId,title:'Report',
      payload:{id:'report-failure',projectId,canonicalResult:ref,sections:[{heading:'Note',lines:['Original']}]},refs:[ref]};
    await saveProjectAuthoredRecord(input);
    transport.request.mockRejectedValueOnce(new Error('Injected authored outage'));
    await expect(saveProjectAuthoredRecord({...input,payload:{...input.payload,sections:[{heading:'Note',lines:['Unsaved edit']}]}})).rejects.toThrow('Injected authored outage');
    expect(cachedAuthoredRecords('report')[0].payload.sections[0].lines).toEqual(['Original']);
    expect(authored[0].payload.sections[0].lines).toEqual(['Original']);
  });
  it('rejects an authored acknowledgement after account switching', async () => {
    await restoreServerScientificRecords(undefined,datasetId);
    const result=await persistServerProcessing(run,features,{},[],'initial',crypto.randomUUID());
    const ref=canonicalResultReference(result);
    const pending=saveProjectAuthoredRecord({kind:'notebook',clientRecordId:'stale',projectId,title:'Notebook',
      payload:{id:'stale',projectId,canonicalResult:ref,sections:[]},refs:[ref]});
    setRecordScope({userId:'user-b',organizationId:'org-a'});
    await expect(pending).rejects.toThrow('previous account');
    expect(cachedAuthoredRecords()).toEqual([]);
  });
  it('restores all authored pages atomically, without accepting a partial failed catalog', async () => {
    await restoreServerScientificRecords(undefined,datasetId);
    const result=await persistServerProcessing(run,features,{},[],'initial',crypto.randomUUID());
    const ref=canonicalResultReference(result);
    await saveProjectAuthoredRecord({kind:'notebook',clientRecordId:'paged',projectId,title:'Notebook',
      payload:{id:'paged',projectId,canonicalResult:ref,sections:[]},refs:[ref]});
    const saved=structuredClone(authored[0]);
    clearAuthoredReadCache();
    transport.request.mockResolvedValueOnce({items:[saved],nextCursor:'next'}).mockRejectedValueOnce(new Error('Page outage'));
    await expect(restoreAuthoredRecords()).rejects.toThrow('Page outage');
    expect(cachedAuthoredRecords()).toEqual([]);
    transport.request.mockResolvedValueOnce({items:[],nextCursor:'next'}).mockResolvedValueOnce({items:[saved],nextCursor:null});
    await restoreAuthoredRecords();
    expect(cachedAuthoredRecords('notebook')).toHaveLength(1);
  });
  it('does not acknowledge a failed server save or replace the last canonical result', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    const saved = await persistServerProcessing(run, features, {}, [], 'initial', crypto.randomUUID());
    await cacheSavedServerResult(cachedCanonicalDataset(datasetId)!, saved);
    transport.request.mockRejectedValueOnce(new Error('Injected server outage'));
    await expect(persistServerProcessing(run, features, { changed: true }, [], 'parameter_change', crypto.randomUUID())).rejects.toThrow('Injected server outage');
    expect(cachedCanonicalDataset(datasetId)!.canonicalResult?.resultId).toBe(saved.resultId);
    expect(cachedCanonicalDataset(datasetId)!.extractedFeatures).toEqual(features);
    expect(durable.resultId).toBe(saved.resultId);
  });
  it('rejects a save response after the account changes, even in the same organization', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    const pending = persistServerProcessing(run, features, {}, [], 'initial', crypto.randomUUID());
    setRecordScope({ userId: 'user-b', organizationId: 'org-a' });
    await expect(pending).rejects.toThrow('previous account');
    expect(cachedCanonicalDataset(datasetId)).toBeNull();
    expect(readUploadedSignalRuns()).toEqual([]);
  });
  it('does not import A scientific cache into B or Demo', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    expect(readUploadedSignalRuns()).toHaveLength(1);
    setRecordScope({ userId: 'user-b', organizationId: 'org-b' });
    expect(readUploadedSignalRuns()).toEqual([]);
    expect(cachedServerDatasetMetadata()).toEqual([]);
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    expect(cachedCanonicalDataset(datasetId)).toBeNull();
  });
  it('keeps a completed zero-feature result distinct from no saved result', async () => {
    await restoreServerScientificRecords(undefined, datasetId);
    expect(cachedCanonicalDataset(datasetId)!.canonicalResult).toBeUndefined();
    const result = await persistServerProcessing(run, [], {}, [], 'initial', crypto.randomUUID());
    await cacheSavedServerResult(cachedCanonicalDataset(datasetId)!, result);
    clearCanonicalReadCache();
    await restoreServerScientificRecords(undefined, datasetId, result.runId);
    expect(cachedCanonicalDataset(datasetId)!.canonicalResult?.featureCount).toBe(0);
    expect(cachedCanonicalDataset(datasetId)!.canonicalResult?.resultId).toBe(result.resultId);
  });
});
