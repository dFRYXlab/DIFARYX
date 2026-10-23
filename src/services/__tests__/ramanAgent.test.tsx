import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as eligibility from '../ramanSourceEligibility';
import * as runner from '../../agents/ramanAgent/runner';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { sourceFromDataset, datasetFromSource, loadAgentDatasets, withRecordedRamanAcquisition } from '../../components/agent-demo/agentSourceContext';
import { assertAgentPersistenceAllowed, createCanonicalRunBinding, isCanonicalRunCurrentForDraft, isCanonicalRunCurrentForSource, type CanonicalRunBinding } from '../../components/agent-demo/agentRunFoundation';
import { executeWorkspaceInvestigation } from '../agentExecutionDispatch';
import { RAMAN_PEAK_OBJECTIVE, RamanInvestigationExecutionError, ramanInvestigationResult, recordedRamanParameterOverrides, projectRamanReferenceContext } from '../ramanInvestigation';
import { assertSessionProvenanceIntegrity } from '../agentOrchestrator';
import { areAgentParametersCurrent } from '../../pages/AgentWorkspace';
import { RamanInvestigationGraph } from '../../components/agent-demo/RamanInvestigationGraph';
import { RamanEvidence } from '../../components/agent-demo/RamanEvidence';
import { RamanParameters } from '../../components/agent-demo/RamanParameters';
import { RightPanel } from '../../components/agent-demo/RightPanel/RightPanel';
import { CenterColumn } from '../../components/agent-demo/CenterColumn/CenterColumn';
import { saveCanonicalAgentInvestigation, saveCanonicalAgentInvestigationDurably, type PersistedAgentInvestigation } from '../../data/agentInvestigationRepository';
import { createAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntryDurably } from '../../data/agentInvestigationHandoffs';
import { canScheduleStage } from '../scientificAuthorityGate';

// Existing generated catalog input only. No scientific fixture, metadata or persisted record is created.
const dataset = getDatasetsByTechnique('cufe2o4-sba15', 'Raman')[0];
const source = { ...sourceFromDataset(dataset), fidelity: 'FULL_RESOLUTION' as const };
const settings = { baselineMethod: 'Polynomial', polynomialOrder: 3, baselineIterations: 10, smoothingMethod: 'Moving Average', smoothingWindowSize: 9, peakProminence: 0.12, peakMinDistance: 25, peakMinHeight: 0.10 } as const;
const request = () => ({ technique: 'Raman' as const, source, objective: RAMAN_PEAK_OBJECTIVE, params: settings });
beforeEach(() => vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Unmocked Raman source authority remains fail closed', () => {
  it('reads original representation and only approves the exact independently registered catalog projection', async () => {
    expect(source.datasetId).toBe('cufe2o4-sba15-raman-demo'); expect(source.sourceLabel).toBe('cufe2o4-sba15_raman_demo.xy');
    expect(eligibility.inspectRamanInput(source)).toMatchObject({ pointCount: 520, xUnit: 'cm⁻¹', sourceIntensityUnit: 'a.u.', acquisitionOrder: 'increasing' });
    expect(eligibility.assessRamanSource(source)).toMatchObject({ eligible: false, reason: expect.stringContaining('separately approved Raman registration') });
    expect(withRecordedRamanAcquisition(dataset, []).agentSourceContext?.acquisitionContext).toBeUndefined();
    const projected = (await loadAgentDatasets(source.projectId, source.datasetId)).find(d => d.id === source.datasetId)!;
    expect(sourceFromDataset(projected).fidelity).toBe('FULL_RESOLUTION');
    expect(sourceFromDataset(projected).syntheticDemo?.registration).toBe('cufe2o4-sba15-raman-peak-screening-demo-v1');
    expect(eligibility.assessRamanSource(sourceFromDataset(projected)).eligible).toBe(true);
  });
  it('rejects before computation, with failed tool records and no completed or written result', async () => {
    const compute = vi.spyOn(runner, 'runRamanProcessing'), write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    const states: string[] = [], before = structuredClone(source);
    const failure = await executeWorkspaceInvestigation(request(), { onStateChange: s => states.push(s) }).catch(e => e);
    expect(failure).toBeInstanceOf(RamanInvestigationExecutionError);
    expect(failure.toolExecutions.map((t: { status: string }) => t.status)).toEqual(['completed', 'failed']);
    expect(states.at(-1)).toBe('FAILED'); expect(states).not.toContain('COMPLETED');
    expect(compute).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled(); expect(source).toEqual(before);
  });
  it.each([{ technique: 'FTIR' }, { projectId: '' }, { datasetId: '' }, { sourceLabel: '' }, { sampleIdentity: '' }, { fidelity: 'LEGACY_COMPACTED' as const }, { xLabel: 'Wavenumber (cm⁻¹)' }, { xLabel: 'Raman shift' }, { yLabel: 'Intensity' }, { yLabel: 'Counts (a.u.)' }, { yLabel: 'Absorbance' }])('rejects unsupported or incomplete input %j', change => {
    expect(() => eligibility.inspectRamanInput({ ...source, ...change })).toThrow();
  });
  it('retains explicit counts and arbitrary units separately and validates full arrays in either order', () => {
    expect(eligibility.inspectRamanInput({ ...source, yLabel: 'Intensity (counts)' }).sourceIntensityUnit).toBe('counts');
    expect(eligibility.inspectRamanInput({ ...source, dataPoints: [...source.dataPoints].reverse() }).acquisitionOrder).toBe('decreasing');
    for (const value of [NaN, Infinity]) { const s = structuredClone(source); s.dataPoints[3].y = value; expect(() => eligibility.inspectRamanInput(s)).toThrow(); }
    const duplicate = structuredClone(source); duplicate.dataPoints[3].x = duplicate.dataPoints[2].x;
    expect(() => eligibility.inspectRamanInput(duplicate)).toThrow('monotonic');
  });
  it('rejects origin relabeling and incompatible objectives without a processing fallback', async () => {
    for (const sourceOrigin of ['synthetic', 'demo', 'unknown', 'experimental']) expect(eligibility.assessRamanSource({ ...source, sourceOrigin }).eligible).toBe(false);
    await expect(executeWorkspaceInvestigation({ ...request(), objective: 'Identify phase' })).rejects.toThrow('Unsupported Raman objective');
    await expect(executeWorkspaceInvestigation({ ...request(), source: { ...source, technique: 'XPS' } })).rejects.toThrow('does not match');
    expect(canScheduleStage('raman_structure_confirmation').allowed).toBe(false);
  });
});

describe('Isolated Raman coordinator engineering checks (authority mocked; NOT source acceptance)', () => {
  beforeEach(() => vi.spyOn(eligibility, 'assessRamanSource').mockReturnValue({ eligible: true, reason: 'Test-only coordinator isolation; not scientific source approval' }));
  async function binding(): Promise<CanonicalRunBinding> {
    const session = await executeWorkspaceInvestigation(request());
    return createCanonicalRunBinding(session, { projectId: source.projectId, datasetId: source.datasetId, sampleIdentity: source.sampleIdentity, sourceLabel: source.sourceLabel, technique: 'Raman', objective: RAMAN_PEAK_OBJECTIVE }, datasetFromSource(source));
  }
  it('invokes the actual unchanged runner with exact arrays/settings and records measurements without writes', async () => {
    const compute = vi.spyOn(runner, 'runRamanProcessing'), write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    const before = structuredClone(source), session = await executeWorkspaceInvestigation(request());
    expect(compute).toHaveBeenCalledTimes(1); expect(compute.mock.calls[0][0].signal).toEqual({ ramanShift: source.dataPoints.map(p => p.x), intensity: source.dataPoints.map(p => p.y) }); expect(compute.mock.calls[0][1]).toEqual(settings);
    const result = ramanInvestigationResult(session)!; expect(result).toEqual(compute.mock.results[0].value);
    expect(result.parametersUsed).toEqual(settings); expect(recordedRamanParameterOverrides(session)).toEqual(settings); expect(result.processingAlgorithmVersion).toBe('raman-processing-v2');
    const features = session.evidence.find(e => e.evidenceType === 'peak_table')!.data.peaks as Array<Record<string, unknown>>;
    expect(features.length).toBeGreaterThan(0); expect(result.matches.length).toBeGreaterThan(0);
    result.peaks.forEach((p, i) => { expect(features[i]).toMatchObject({ position: p.ramanShift, intensity: p.intensity, rawIntensity: p.rawIntensity, prominence: p.prominence, fwhm: p.fwhm, runnerPeakId: p.id }); expect(p.area).toBeUndefined(); });
    expect(session.toolExecutions.find(t => t.toolName === 'runRamanProcessing')!.outputSummary).toMatchObject({ fixedSpikeFilter: expect.stringContaining('single-spectrum five-point'), scientificValidation: 'NOT_RUN' });
    expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow(); expect(session.sourceScientificRunIds).toEqual([]);
    expect(session.claims.every(c => c.claimLevel === 'bounded' && c.confidenceScore === undefined)).toBe(true); expect(session.decision.isSufficientEvidence).toBe(false);
    expect(source).toEqual(before); expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
  });
  it('keeps parameter compatibility separate across techniques and invalidates changed input', async () => {
    const b = await binding();
    expect(areAgentParametersCurrent(b.session, { raman: settings, xps: { backgroundMethod: 'Linear' }, ftir: { normalization: 'Area' } })).toBe(true);
    expect(areAgentParametersCurrent(b.session, { raman: { ...settings, smoothingWindowSize: 11 }, xps: {}, ftir: {} })).toBe(false);
    expect(isCanonicalRunCurrentForSource(b, source)).toBe(true);
    const changed = structuredClone(source); changed.dataPoints[1].y += 0.1;
    expect(isCanonicalRunCurrentForSource(b, changed)).toBe(false); expect(isCanonicalRunCurrentForSource(b, { ...source, projectId: 'other' })).toBe(false);
    expect(isCanonicalRunCurrentForSource(b, { ...source, fidelity: 'LEGACY_COMPACTED' })).toBe(false);
    expect(isCanonicalRunCurrentForDraft(b, { ...b.submitted, objective: 'Other' })).toBe(false);
    expect(isCanonicalRunCurrentForDraft(b, { ...b.submitted, technique: 'FTIR' })).toBe(false);
  });
  it('fails clearly on orphan or altered producer, measurement, candidate, claim and decision references', async () => {
    const session = (await binding()).session;
    const defects = [
      (s: typeof session) => { s.claims[0].supportingEvidenceIds.push('missing'); },
      (s: typeof session) => { s.decision.justifyingGapIds.push('missing'); },
      (s: typeof session) => { s.evidence.find(e => e.evidenceType === 'peak_table')!.producingToolExecutionId = 'other:tool:0'; },
      (s: typeof session) => { (s.evidence.find(e => e.evidenceType === 'peak_table')!.data.peaks as Array<Record<string, unknown>>)[0].rawIntensity = -1; },
      (s: typeof session) => { s.evidence.find(e => e.evidenceType === 'reference_context')!.data.featureEvidenceId = 'missing'; },
      (s: typeof session) => { (s.evidence.find(e => e.evidenceType === 'reference_context')!.data.matches as Array<Record<string, unknown>>)[0].featureId = 'missing'; },
      (s: typeof session) => { s.evidence.find(e => e.evidenceType === 'peak_table')!.data.intensityUnit = 'invented'; },
      (s: typeof session) => { s.claims[0].confidenceScore = 0.9; },
      (s: typeof session) => { s.decision.isSufficientEvidence = true; },
    ];
    for (const defect of defects) { const s = structuredClone(session); defect(s); expect(() => assertSessionProvenanceIntegrity(s)).toThrow(); }
    const orphan = structuredClone(ramanInvestigationResult(session)!); orphan.peaks = [];
    expect(() => projectRamanReferenceContext(orphan, session.runId)).toThrow('missing observed peak');
  });
  it.each(['ALS', 'Linear'] as const)('retains actual unsupported %s failure and never completes', async baselineMethod => {
    const states: string[] = [], failure = await executeWorkspaceInvestigation({ ...request(), params: { ...settings, baselineMethod } }, { onStateChange: s => states.push(s) }).catch(e => e);
    expect(failure).toBeInstanceOf(RamanInvestigationExecutionError); expect(failure.toolExecutions.at(-1)).toMatchObject({ toolName: 'runRamanProcessing', status: 'failed' }); expect(states.at(-1)).toBe('FAILED'); expect(states).not.toContain('COMPLETED');
  });
  it('rejects unsupported smoothing and nonexecuted fitting/interpretation settings', async () => {
    await expect(executeWorkspaceInvestigation({ ...request(), params: { smoothingMethod: 'invented' as never } })).rejects.toThrow('UNSUPPORTED_SMOOTHING_METHOD');
    await expect(executeWorkspaceInvestigation({ ...request(), params: { ...settings, enableDGDetection: true } as never })).rejects.toThrow('Unsupported Raman Agent parameter');
  });
  it('allows zero peaks as a completed computation with explicit insufficient interpretation', async () => {
    const session = await executeWorkspaceInvestigation({ ...request(), params: { baselineMethod: 'None', smoothingMethod: 'None', peakProminence: 1, peakMinHeight: 1 } });
    expect(ramanInvestigationResult(session)!.peaks).toEqual([]); expect(session.executionState).toBe('COMPLETED'); expect(session.decision.screeningAssessment?.outcome).toBe('no_features'); expect(session.validationGaps.some(g => g.blockingLevel === 'decision_blocking')).toBe(true);
  });
  it('rejects all direct save and handoff calls before storage or network', async () => {
    const b = await binding(), record = { binding: b } as PersistedAgentInvestigation, write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    expect(() => assertAgentPersistenceAllowed(b)).toThrow('in-memory only'); expect(() => saveCanonicalAgentInvestigation(b, 'Project')).toThrow('in-memory only');
    await expect(saveCanonicalAgentInvestigationDurably(b, 'Project')).rejects.toThrow('in-memory only');
    expect(() => createAgentInvestigationNotebookEntry(record)).toThrow('in-memory only'); expect(() => saveAgentInvestigationNotebookEntry(record)).toThrow('in-memory only'); await expect(saveAgentInvestigationNotebookEntryDurably(record)).rejects.toThrow('in-memory only');
    expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
  });
  it('renders actual graphs, feature controls, measured values, references, Inspector tabs and disabled outputs', async () => {
    const b = await binding(), session = b.session, before = structuredClone(session), peaks = session.evidence.find(e => e.evidenceType === 'peak_table')!, selected = (peaks.data.peaks as Array<{ id: string; position: number }>)[0], selection = { kind: 'evidence' as const, id: peaks.evidenceId, featureId: selected.id };
    const graph = renderToStaticMarkup(<RamanInvestigationGraph source={source} session={session} selection={selection} onSelect={() => {}} />);
    expect(graph).toContain('Original representation: Intensity (a.u.)'); expect(graph).toContain('Computed processed Raman signal'); expect(graph).toContain('Increasing Raman shift'); expect(graph).toContain('aria-pressed="true"');
    for (const initialTab of ['Details', 'Provenance', 'Trace'] as const) {
      const html = renderToStaticMarkup(<RightPanel binding={b} selection={selection} open onOpenChange={() => {}} milestones={[]} errorMessage="" technique="Raman" initialTab={initialTab} />);
      expect(html).toContain('Scientific validation: NOT_RUN'); expect(html).not.toContain('threshold: 0.65');
      if (initialTab === 'Details') { expect(html).toContain(selected.id); expect(html).toContain(String(selected.position)); expect(html).toContain('cm⁻¹'); }
      if (initialTab === 'Provenance') expect(html).toContain('raman-processing-v2');
      if (initialTab === 'Trace') { expect(html).toContain('runRamanProcessing'); expect(html).toContain('Execution milestones were not retained for this restored view.'); expect(html).toContain(session.runId); }
    }
    expect(renderToStaticMarkup(<RamanEvidence evidence={peaks} onSelect={() => {}} />)).toContain('Locate peak');
    expect(renderToStaticMarkup(<RamanEvidence evidence={session.evidence.find(e => e.evidenceType === 'reference_context')!} onSelect={() => {}} />)).toContain('Companion modes');
    const html = renderToStaticMarkup(<CenterColumn binding={b} draftSource={source} draftObjective={RAMAN_PEAK_OBJECTIVE} draftTechnique="Raman" executionState="COMPLETED" milestones={[]} errorMessage="" selection={selection} onSelect={() => {}} onAddData={() => {}} reopenedStoredInvestigation={false} persistenceState="idle" persistenceMessage="" persistenceError={false} onSaveInvestigation={() => {}} onAddToNotebook={() => {}} onCreateReport={() => {}} onViewHistory={() => {}} />);
    expect(html).toContain('Raman peak and mode screening'); expect(html).toContain('Raman peak input eligible'); expect(html).not.toContain('reference integrity error');
    for (const label of ['Save investigation', 'Save and open notebook', 'Save and open report preview']) expect(html).toMatch(new RegExp(`<button[^>]*disabled[^>]*>${label}`));
    expect(html).toContain('Raman investigations are in-memory only');
    expect(session).toEqual(before);
  });
});

it('discloses actual runner defaults and only existing supported Raman parameter controls', () => {
  const html = renderToStaticMarkup(<RamanParameters value={{}} onChange={() => {}} disabled={false} />);
  expect(html).toContain('Runner default (Polynomial)'); expect(html).toContain('Runner default (Moving Average)'); expect(html).toContain('prominence 0.12'); expect(html).not.toContain('<option>ALS</option>'); expect(html).toContain('single-spectrum five-point');
});
