import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as eligibility from '../ftirSourceEligibility';
import * as runner from '../../agents/ftirAgent/runner';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { sourceFromDataset, datasetFromSource, withRecordedFtirAcquisition } from '../../components/agent-demo/agentSourceContext';
import { assertAgentPersistenceAllowed, createCanonicalRunBinding, isCanonicalRunCurrentForDraft, isCanonicalRunCurrentForSource, type CanonicalRunBinding } from '../../components/agent-demo/agentRunFoundation';
import { executeWorkspaceInvestigation, type WorkspaceInvestigationRequest } from '../agentExecutionDispatch';
import { FTIR_BAND_OBJECTIVE, FtirInvestigationExecutionError, ftirInvestigationResult, recordedFtirParameterOverrides, projectFtirReferenceContext } from '../ftirInvestigation';
import { assertSessionProvenanceIntegrity } from '../agentOrchestrator';
import { areAgentParametersCurrent } from '../../pages/AgentWorkspace';
import { FtirInvestigationGraph } from '../../components/agent-demo/FtirInvestigationGraph';
import { FtirEvidence } from '../../components/agent-demo/FtirEvidence';
import { FtirParameters } from '../../components/agent-demo/FtirParameters';
import { RightPanel } from '../../components/agent-demo/RightPanel/RightPanel';
import { CenterColumn } from '../../components/agent-demo/CenterColumn/CenterColumn';
import { saveCanonicalAgentInvestigation, saveCanonicalAgentInvestigationDurably, type PersistedAgentInvestigation } from '../../data/agentInvestigationRepository';
import { createAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntryDurably } from '../../data/agentInvestigationHandoffs';
import { canScheduleStage } from '../scientificAuthorityGate';

// Existing generated catalog data only. No metadata, source, scientific fixture or record is created.
const dataset = getDatasetsByTechnique('cufe2o4-sba15', 'FTIR')[0];
const source = { ...sourceFromDataset(dataset), fidelity: 'FULL_RESOLUTION' as const };
const settings = { baselineMethod: 'Rubberband', smoothingMethod: 'Moving Average', smoothingWindowSize: 5, bandProminence: 0.18, bandMinDistance: 10, normalization: 'None' } as const;
const request = () => ({ technique: 'FTIR' as const, source, objective: FTIR_BAND_OBJECTIVE, params: settings });
beforeEach(() => vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Unmocked FTIR source authority stays fail closed', () => {
  it('identifies the existing native %T representation without granting synthetic execution authority', () => {
    expect(source.dataPoints).toHaveLength(520);
    expect(eligibility.inspectFtirInput(source)).toMatchObject({ representation: 'Percent transmittance', xUnit: 'cm⁻¹', sourceIntensityUnit: '%T' });
    expect(eligibility.assessFtirSource(source)).toMatchObject({ eligible: false, reason: expect.stringContaining('provenance prerequisite') });
    expect(withRecordedFtirAcquisition(dataset, []).agentSourceContext?.acquisitionContext).toBeUndefined();
  });
  it('rejects direct dispatch before processing and retains failed actual tool records', async () => {
    const compute = vi.spyOn(runner, 'runFtirProcessing'), write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    const states: string[] = [], before = structuredClone(source);
    const failure = await executeWorkspaceInvestigation(request(), { onStateChange: s => states.push(s) }).catch(e => e);
    expect(failure).toBeInstanceOf(FtirInvestigationExecutionError);
    expect(failure.toolExecutions.map((t: { status: string }) => t.status)).toEqual(['completed', 'failed']);
    expect(states.at(-1)).toBe('FAILED'); expect(states).not.toContain('COMPLETED');
    expect(compute).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled(); expect(source).toEqual(before);
  });
  it.each([{ technique: 'XPS' }, { projectId: '' }, { datasetId: '' }, { sourceLabel: '' }, { sampleIdentity: '' }, { fidelity: 'LEGACY_COMPACTED' as const }, { xLabel: 'Binding Energy (eV)' }, { xLabel: 'Wavenumber' }, { yLabel: 'Reflectance (%)' }, { yLabel: 'Transmittance' }])('rejects incompatible input metadata %j', change => {
    expect(() => eligibility.inspectFtirInput({ ...source, ...change })).toThrow();
  });
  it('validates every pair, monotonicity and %T bounds without altering invalid input', () => {
    for (const value of [0, -1, 101, NaN, Infinity]) {
      const changed = structuredClone(source); changed.dataPoints[3].y = value;
      expect(() => eligibility.inspectFtirInput(changed)).toThrow(); expect(changed.dataPoints[3].y).toBe(value);
    }
    const duplicate = structuredClone(source); duplicate.dataPoints[3].x = duplicate.dataPoints[2].x;
    expect(() => eligibility.inspectFtirInput(duplicate)).toThrow('monotonic');
    expect(eligibility.inspectFtirInput({ ...source, dataPoints: [...source.dataPoints].reverse() }).pointCount).toBe(520);
  });
  it('does not accept relabeling as experimental, a filename, or a technique default as authority', () => {
    expect(eligibility.assessFtirSource({ ...source, sourceOrigin: 'experimental' })).toMatchObject({ eligible: false, reason: expect.stringContaining('acquisition provenance') });
    for (const origin of ['synthetic', 'DIFARYX demo', 'unknown']) expect(eligibility.assessFtirSource({ ...source, sourceOrigin: origin }).eligible).toBe(false);
  });
  it('keeps incompatible Raman requests rejected and rejects cross-technique binding', async () => {
    await expect(executeWorkspaceInvestigation({ ...request(), technique: 'XPS' } as WorkspaceInvestigationRequest)).rejects.toThrow('does not match');
    await expect(executeWorkspaceInvestigation({ ...request(), technique: 'Raman', source: { ...source, technique: 'Raman' } } as unknown as WorkspaceInvestigationRequest)).rejects.toThrow('Unsupported Raman objective');
    expect(canScheduleStage('raman_structure_confirmation').allowed).toBe(false);
  });
});

describe('Isolated FTIR coordinator engineering checks (source authority mocked, not accepted provenance)', () => {
  beforeEach(() => {
    // Test-only orchestration isolation. Runtime intake remains tested above and blocked in the product.
    vi.spyOn(eligibility, 'assessFtirSource').mockReturnValue({ eligible: true, reason: 'Test-only authority substitution; not a source approval' });
  });
  async function completedBinding(): Promise<CanonicalRunBinding> {
    const session = await executeWorkspaceInvestigation(request());
    return createCanonicalRunBinding(session, { projectId: source.projectId, datasetId: source.datasetId, sampleIdentity: source.sampleIdentity, sourceLabel: source.sourceLabel, technique: 'FTIR', objective: FTIR_BAND_OBJECTIVE }, datasetFromSource(source));
  }
  it('invokes the real pure runner with exact original arrays and selected parameters; records actual outputs with zero writes', async () => {
    const compute = vi.spyOn(runner, 'runFtirProcessing'), write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    const before = structuredClone(source), session = await executeWorkspaceInvestigation(request());
    expect(compute).toHaveBeenCalledTimes(1);
    expect(compute.mock.calls[0][0].signal).toMatchObject({ wavenumber: source.dataPoints.map(p => p.x), percentTransmittance: source.dataPoints.map(p => p.y), absorbance: [] });
    expect(compute.mock.calls[0][1]).toEqual(settings);
    const result = ftirInvestigationResult(session)!;
    expect(result).toEqual(compute.mock.results[0].value);
    expect(result.parametersUsed).toMatchObject({ ...settings, sourceSignalRepresentation: 'Percent transmittance', signalTransformationVersion: 'percent-transmittance-to-absorbance-v1', sourceIntensityUnit: '%T', processedIntensityUnit: 'dimensionless absorbance' });
    expect(result.processingAlgorithmVersion).toBe('ftir-processing-v3');
    expect(recordedFtirParameterOverrides(session)).toEqual(settings);
    const features = session.evidence.find(e => e.evidenceType === 'peak_table')!.data.peaks as Array<Record<string, unknown>>;
    result.bands.forEach((b, i) => expect(features[i]).toMatchObject({ position: b.wavenumber, intensity: b.intensity, rawIntensity: b.rawIntensity, prominence: b.prominence, runnerBandId: b.id }));
    expect(result.bands.length).toBeGreaterThan(0); expect(result.bands.every(b => b.area === undefined)).toBe(true);
    expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow();
    expect(session.decision.isSufficientEvidence).toBe(false); expect(session.decision.screeningAssessment?.scientificValidation).toBe('NOT_RUN');
    expect(session.claims.every(c => c.claimLevel === 'bounded' && c.confidenceScore === undefined)).toBe(true);
    expect(session.sourceScientificRunIds).toEqual([]); expect(source).toEqual(before);
    expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
  });
  it('keeps parameter compatibility technique-specific and invalidates source/objective changes', async () => {
    const binding = await completedBinding();
    expect(areAgentParametersCurrent(binding.session, { ftir: settings, xps: { backgroundMethod: 'Linear' } })).toBe(true);
    expect(areAgentParametersCurrent(binding.session, { ftir: { ...settings, smoothingWindowSize: 11 }, xps: {} })).toBe(false);
    expect(isCanonicalRunCurrentForDraft(binding, { ...binding.submitted, objective: 'Different objective' })).toBe(false);
    expect(isCanonicalRunCurrentForSource(binding, source)).toBe(true);
    const changed = structuredClone(source); changed.dataPoints[1].y += 0.1;
    expect(isCanonicalRunCurrentForSource(binding, changed)).toBe(false);
    expect(isCanonicalRunCurrentForSource(binding, { ...source, projectId: 'other-project' })).toBe(false);
    expect(recordedFtirParameterOverrides(binding.session)).toEqual(settings);
  });
  it('rejects orphan, altered measurement, producer, candidate and decision references clearly', async () => {
    const session = (await completedBinding()).session;
    const defects = [
      (s: typeof session) => { s.claims[0].supportingEvidenceIds.push('missing'); },
      (s: typeof session) => { s.decision.justifyingGapIds.push('missing'); },
      (s: typeof session) => { s.evidence.find(e => e.evidenceType === 'peak_table')!.producingToolExecutionId = 'other-session:tool:0'; },
      (s: typeof session) => { (s.evidence.find(e => e.evidenceType === 'peak_table')!.data.peaks as Array<Record<string, unknown>>)[0].rawIntensity = -1; },
      (s: typeof session) => { s.evidence.find(e => e.evidenceType === 'reference_context')!.data.featureEvidenceId = 'missing'; },
      (s: typeof session) => { (s.evidence.find(e => e.evidenceType === 'reference_context')!.data.matches as Array<Record<string, unknown>>)[0].featureId = 'missing'; },
    ];
    for (const defect of defects) { const changed = structuredClone(session); defect(changed); expect(() => assertSessionProvenanceIntegrity(changed)).toThrow(); }
    const orphan = structuredClone(ftirInvestigationResult(session)!); orphan.bands = [];
    expect(() => projectFtirReferenceContext(orphan, session.runId)).toThrow('missing observed band');
  });
  it.each(['ALS', 'Linear'] as const)('preserves actual unsupported %s failures without completed results', async method => {
    const states: string[] = [];
    const failure = await executeWorkspaceInvestigation({ ...request(), params: { ...settings, baselineMethod: method } }, { onStateChange: s => states.push(s) }).catch(e => e);
    expect(failure).toBeInstanceOf(FtirInvestigationExecutionError);
    expect(failure.toolExecutions.at(-1)).toMatchObject({ toolName: 'runFtirProcessing', status: 'failed' });
    expect(states).not.toContain('COMPLETED'); expect(states.at(-1)).toBe('FAILED');
    const trace = renderToStaticMarkup(<RightPanel binding={null} selection={null} open onOpenChange={() => {}} milestones={[]} errorMessage={failure.message} failedTools={failure.toolExecutions} technique="FTIR" initialTab="Trace" />);
    expect(trace).toContain('runFtirProcessing'); expect(trace).toContain('failed');
    expect(trace).not.toContain('No execution has occurred');
  });
  it('treats no bands as completed computation with insufficient interpretation', async () => {
    const session = await executeWorkspaceInvestigation({ ...request(), params: { baselineMethod: 'None', smoothingMethod: 'None', bandProminence: 1, bandMinHeight: 1 } });
    expect(ftirInvestigationResult(session)!.bands).toEqual([]);
    expect(session.executionState).toBe('COMPLETED'); expect(session.decision.screeningAssessment?.outcome).toBe('no_features');
    expect(session.validationGaps.some(g => g.blockingLevel === 'decision_blocking')).toBe(true);
  });
  it('blocks direct repository and handoff calls before storage or network operations', async () => {
    const binding = await completedBinding(), write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    const record = { binding } as PersistedAgentInvestigation;
    expect(() => assertAgentPersistenceAllowed(binding)).toThrow('in-memory only');
    expect(() => saveCanonicalAgentInvestigation(binding, 'Project')).toThrow('in-memory only');
    await expect(saveCanonicalAgentInvestigationDurably(binding, 'Project')).rejects.toThrow('in-memory only');
    expect(() => createAgentInvestigationNotebookEntry(record)).toThrow('in-memory only');
    expect(() => saveAgentInvestigationNotebookEntry(record)).toThrow('in-memory only');
    await expect(saveAgentInvestigationNotebookEntryDurably(record)).rejects.toThrow('in-memory only');
    expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
  });
  it('renders distinct source/processed graphs, exact feature controls and truthful Inspector views', async () => {
    const binding = await completedBinding(), session = binding.session, before = structuredClone(session);
    const bands = session.evidence.find(e => e.evidenceType === 'peak_table')!, selected = (bands.data.peaks as Array<{ id: string }>)[0];
    const selection = { kind: 'evidence' as const, id: bands.evidenceId, featureId: selected.id };
    const graph = renderToStaticMarkup(<FtirInvestigationGraph source={source} session={session} selection={selection} onSelect={() => {}} />);
    expect(graph).toContain('Original representation: Transmittance (%)'); expect(graph).toContain('Computed FTIR absorbance signal');
    expect(graph).toContain('aria-pressed="true"'); expect(graph).toContain('cm⁻¹');
    const details = renderToStaticMarkup(<RightPanel binding={binding} selection={selection} open onOpenChange={() => {}} milestones={[]} errorMessage="" technique="FTIR" />);
    expect(details).toContain(selected.id); expect(details).toContain('dimensionless absorbance'); expect(details).toContain('%T'); expect(details).not.toContain('threshold: 0.65');
    const provenance = renderToStaticMarkup(<RightPanel binding={binding} selection={selection} open onOpenChange={() => {}} milestones={[]} errorMessage="" technique="FTIR" initialTab="Provenance" />);
    expect(provenance).toContain('percent-transmittance-to-absorbance-v1'); expect(provenance).toContain('ftir-processing-v3');
    const trace = renderToStaticMarkup(<RightPanel binding={binding} selection={selection} open onOpenChange={() => {}} milestones={[]} errorMessage="" technique="FTIR" initialTab="Trace" />);
    expect(trace).toContain('runFtirProcessing'); expect(trace).toContain('completed');
    expect(trace).toContain('Execution milestones were not retained for this restored view.');
    expect(trace).not.toContain('No execution has occurred');
    const table = renderToStaticMarkup(<FtirEvidence evidence={bands} onSelect={() => {}} />);
    expect(table).toContain('Original source: %T'); expect(table).toContain('Locate band');
    const canvas = renderToStaticMarkup(<CenterColumn binding={binding} draftSource={source} draftObjective={FTIR_BAND_OBJECTIVE} draftTechnique="FTIR" executionState="COMPLETED" milestones={[]} errorMessage="" selection={selection} onSelect={() => {}} onAddData={() => {}} reopenedStoredInvestigation={false} persistenceState="idle" persistenceMessage="" persistenceError={false} onSaveInvestigation={() => {}} onAddToNotebook={() => {}} onCreateReport={() => {}} onViewHistory={() => {}} />);
    expect(canvas).toContain('Vibrational-band screening'); expect(canvas).not.toContain('reference integrity error');
    expect(canvas).toMatch(/<button[^>]*disabled[^>]*>Save investigation/);
    expect(canvas).toMatch(/<button[^>]*disabled[^>]*>Save and open notebook/);
    expect(canvas).toMatch(/<button[^>]*disabled[^>]*>Save and open report preview/);
    const reference = session.evidence.find(e => e.evidenceType === 'reference_context')!;
    const referenceView = renderToStaticMarkup(<FtirEvidence evidence={reference} onSelect={() => {}} />);
    expect(referenceView).toContain('None recorded');
    expect(referenceView).not.toContain('Companion-band requirements: .');
    expect(session).toEqual(before);
  });
});

it('FTIR controls offer supported methods and preserve empty overrides/default disclosure', () => {
  const html = renderToStaticMarkup(<FtirParameters value={{}} onChange={() => {}} disabled={false} />);
  expect(html).toContain('Runner default (Rubberband)'); expect(html).toContain('Runner default (Savitzky-Golay)');
  expect(html).toContain('Blank controls send no override'); expect(html).not.toContain('<option>ALS</option>');
});
