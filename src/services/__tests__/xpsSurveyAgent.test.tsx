import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as xpsRunner from '../../agents/xpsAgent/runner';
import { prepareXpsSyntheticDemoSource, XPS_SYNTHETIC_DEMO } from '../../data/xpsSyntheticDemoSource';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { demoDatasetToXpsDataset } from '../../utils/techniqueDatasetAdapters';
import { runXpsProcessing } from '../../agents/xpsAgent/runner';
import { assessXpsSurveySource, executeXpsSurveyInvestigation, projectXpsSurveyFeatures, XPS_SURVEY_OBJECTIVE, XpsSurveyExecutionError, isXpsParameterSelectionCurrent, recordedXpsParameterOverrides } from '../xpsSurveyInvestigation';
import { XpsSurveyParameters, selectXpsBackground, selectXpsSmoothing } from '../../components/agent-demo/XpsSurveyParameters';
import { executeWorkspaceInvestigation, type WorkspaceInvestigationRequest } from '../agentExecutionDispatch';
import { assertSessionProvenanceIntegrity } from '../agentOrchestrator';
import { sourceFromDataset } from '../../components/agent-demo/agentSourceContext';
import { assertAgentPersistenceAllowed, isCanonicalRunCurrentForDraft, isCanonicalRunCurrentForSource, type CanonicalRunBinding, type CanonicalRunSource } from '../../components/agent-demo/agentRunFoundation';
import { InvestigationGraph } from '../../components/agent-demo/InvestigationGraph';
import { RightPanel } from '../../components/agent-demo/RightPanel/RightPanel';
import { XpsSurveyEvidence } from '../../components/agent-demo/XpsSurveyEvidence';
import { CenterColumn } from '../../components/agent-demo/CenterColumn/CenterColumn';
import { saveCanonicalAgentInvestigation, saveCanonicalAgentInvestigationDurably, type PersistedAgentInvestigation } from '../../data/agentInvestigationRepository';
import { createAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntryDurably } from '../../data/agentInvestigationHandoffs';
import type { AgentRunSession, ToolExecutionRecord } from '../../types/canonicalScientificRun';
import { canScheduleStage, calculatePropagatedClaimCeiling, getCapabilityAuthorityStatus } from '../scientificAuthorityGate';
import { areAgentParametersCurrent } from '../../pages/AgentWorkspace';

const dataset = getDatasetsByTechnique('cufe2o4-sba15', 'XPS')[0];
const source = sourceFromDataset(dataset);
const settings = { region: 'Survey', backgroundMethod: 'None', smoothingWindowSize: 1 } as const;

describe('Founder-approved exact synthetic XPS Demo execution', () => {
  beforeEach(() => vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'));
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  async function approvedSource(): Promise<CanonicalRunSource> {
    const input = { ...source, fidelity: 'FULL_RESOLUTION' as const };
    const syntheticDemo = await prepareXpsSyntheticDemoSource(input);
    expect(syntheticDemo).toBeDefined();
    return { ...input, sourceOrigin: XPS_SYNTHETIC_DEMO.origin, syntheticDemo };
  }
  it('accepts only the registered generated array in explicit Demo mode and preserves experimental restrictions', async () => {
    const approved = await approvedSource();
    expect(assessXpsSurveySource(approved)).toMatchObject({ eligible: true, reason: expect.stringContaining('Synthetic demonstration') });
    for (const mode of ['server', '', 'unknown']) {
      vi.stubEnv('VITE_WORKSPACE_DATA_MODE', mode);
      expect(assessXpsSurveySource(approved).eligible).toBe(false);
      expect(await prepareXpsSyntheticDemoSource(approved)).toBeUndefined();
    }
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    const { syntheticDemo: _synthetic, sourceOrigin: _origin, ...experimental } = approved;
    expect(assessXpsSurveySource(experimental)).toMatchObject({ eligible: false, reason: expect.stringContaining('Authoritative Survey acquisition metadata is missing') });
    for (const change of [{ datasetId: 'unknown-synthetic' }, { projectId: 'other-project' }, { sourceLabel: 'other.xy' }, { sourceOrigin: 'unknown' },
      { syntheticDemo: { ...approved.syntheticDemo!, generator: { ...approved.syntheticDemo!.generator, configuration: 'modified-generator' } } },
      { sourceContentSha256: 'a'.repeat(64) }, { canonicalResult: {} }]) {
      expect(assessXpsSurveySource({ ...approved, ...change } as CanonicalRunSource).eligible).toBe(false);
    }
    const modified = structuredClone(approved); modified.dataPoints[100].y += 0.001;
    expect(assessXpsSurveySource(modified).eligible).toBe(false);
    expect(await prepareXpsSyntheticDemoSource(modified)).toBeUndefined();
    expect(assessXpsSurveySource({ ...experimental, sourceOrigin: 'unknown synthetic' }).eligible).toBe(false);
  });
  it('dispatches the actual runner with exact source/parameters, complete same-session lineage and no writes', async () => {
    const approved = await approvedSource(), before = structuredClone(approved);
    const selected = selectXpsSmoothing(selectXpsBackground({}, 'None'), 'None');
    expect(selected).toEqual({ backgroundMethod: 'None', smoothingMethod: 'None', smoothingWindowSize: 1 });
    const run = vi.spyOn(xpsRunner, 'runXpsProcessing');
    const write = vi.spyOn(localStorage, 'setItem'), network = vi.spyOn(globalThis, 'fetch');
    const states: string[] = [];
    const session = await executeWorkspaceInvestigation({ technique: 'XPS', source: approved, objective: XPS_SURVEY_OBJECTIVE, params: selected }, { onStateChange: s => states.push(s) });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].signal).toEqual({ bindingEnergy: approved.dataPoints.map(p => p.x), intensity: approved.dataPoints.map(p => p.y) });
    expect(run.mock.calls[0][1]).toEqual({ ...selected, region: 'Survey', energyShift: 0 });
    const output = session.toolExecutions.find(t => t.toolName === 'runXpsProcessing')!;
    expect(output.outputs!.processing).toEqual(run.mock.results[0].value);
    expect(output.outputSummary).toMatchObject({ algorithmVersion: 'xps-processing-v3', parametersUsed: expect.objectContaining(selected) });
    expect(recordedXpsParameterOverrides(session)).toEqual(selected);
    expect(isXpsParameterSelectionCurrent(session, { ...selected })).toBe(true);
    expect(areAgentParametersCurrent(session, { xps: selected, ftir: { baselineMethod: 'ALS' } })).toBe(true);
    expect(areAgentParametersCurrent(session, { xps: { ...selected, backgroundMethod: 'Linear' }, ftir: {} })).toBe(false);
    expect(isXpsParameterSelectionCurrent(session, { ...selected, backgroundMethod: 'Linear' })).toBe(false);
    expect(isXpsParameterSelectionCurrent(session, { ...selected, smoothingWindowSize: 5 })).toBe(false);
    expect(session.toolExecutions.map(t => t.status)).toEqual(['completed', 'completed', 'completed', 'completed']);
    expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow();
    expect(session.claims[0].statement).toContain('Synthetic demonstration');
    expect(session.evidence.find(e => e.evidenceType === 'processing_limitations')?.data.limitations).toContain('No background subtraction was applied. Computed peaks remain screening features, not confirmed elements.');
    expect(session.validationGaps.some(g => g.reason.includes('not an experimental measurement'))).toBe(true);
    expect(session.decision.isSufficientEvidence).toBe(false);
    expect(session.decision.screeningAssessment?.scientificValidation).toBe('NOT_RUN');
    expect(session.sourceScientificRunIds).toEqual([]);
    expect(states.at(-1)).toBe('COMPLETED'); expect(approved).toEqual(before);
    const binding: CanonicalRunBinding = { source: approved, submitted: { ...approved, objective: XPS_SURVEY_OBJECTIVE }, session };
    expect(() => saveCanonicalAgentInvestigation(binding, 'Project')).toThrow('in-memory only');
    const relabeled = structuredClone(binding);
    relabeled.source.technique = 'XRD'; relabeled.submitted.technique = 'XRD'; relabeled.session.executionKind = undefined;
    relabeled.session.objective.interpretedType = 'PHASE_IDENTIFICATION'; relabeled.session.evidence.forEach(e => { e.technique = 'xrd'; });
    expect(() => assertAgentPersistenceAllowed(relabeled)).toThrow('in-memory only');
    const html = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'source', id: approved.datasetId }} open onOpenChange={() => {}} milestones={[]} errorMessage="" initialTab="Provenance" technique="XPS" />);
    expect(html).toContain('Generated-source binding'); expect(html).toContain(XPS_SYNTHETIC_DEMO.generatedArraySha256);
    expect(html).toContain('not instrument acquisition'); expect(html).not.toContain('0.65');
    const graph = renderToStaticMarkup(<InvestigationGraph source={approved} session={session} selection={null} onSelect={() => {}} />);
    expect(graph).toContain('synthetic demonstration');
    // Responsive Graph SVG is not mounted by server rendering; verify its actual measurement props.
    const markerProps = InvestigationGraph({ source: approved, session, selection: null, onSelect: () => {} }).props.children[1].props.children.props;
    expect(markerProps.peakMarkers).toEqual(expect.arrayContaining(run.mock.results[0].value.peaks.map((p: { bindingEnergy: number; fwhm?: number }) => expect.objectContaining({ position: p.bindingEnergy, fwhm: p.fwhm }))));
    expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
    expect(isCanonicalRunCurrentForSource(binding, { ...approved, syntheticDemo: undefined })).toBe(false);
  });
  it('keeps empty overrides as runner defaults and exposes supported explicit choices without default substitution', () => {
    const defaults = selectXpsBackground(selectXpsSmoothing({ backgroundMethod: 'None', smoothingMethod: 'None', smoothingWindowSize: 1 }, ''), '');
    expect(defaults).toEqual({});
    const html = renderToStaticMarkup(<XpsSurveyParameters value={defaults} onChange={() => {}} disabled={false} />);
    expect(html).toContain('Runner default (Shirley)'); expect(html).toContain('Runner default (Moving Average, window 5)');
    expect(html).toContain('Tougaard (unavailable)'); expect(html).toContain('Savitzky-Golay (unavailable)');
    const selectedHtml = renderToStaticMarkup(<XpsSurveyParameters value={selectXpsSmoothing(selectXpsBackground({}, 'None'), 'None')} onChange={() => {}} disabled={false} />);
    expect(selectedHtml).toContain('No background subtraction selected'); expect(selectedHtml).toContain('window 1');
  });
  it('retains a genuine failed processing record without a completed result', async () => {
    const approved = await approvedSource(), states: string[] = [];
    let failure: unknown;
    try { await executeXpsSurveyInvestigation(approved, XPS_SURVEY_OBJECTIVE, { params: { backgroundMethod: 'Tougaard' }, callbacks: { onStateChange: s => states.push(s) } }); } catch (e) { failure = e; }
    expect(failure).toBeInstanceOf(XpsSurveyExecutionError);
    expect((failure as XpsSurveyExecutionError).toolExecutions.at(-1)).toMatchObject({ toolName: 'runXpsProcessing', status: 'failed' });
    expect(states.at(-1)).toBe('FAILED'); expect(states).not.toContain('COMPLETED');
  });
});

// Existing numerical source and settings, computed only inside this test process.
// This view record does NOT certify acquisition eligibility or bypass the production execution gate.
function computedView(): CanonicalRunBinding {
  const result = runXpsProcessing(demoDatasetToXpsDataset(dataset), settings);
  const runId = 'test-process-computation', toolId = `${runId}:tool:processing`;
  const peaks = projectXpsSurveyFeatures(result, runId);
  const session: AgentRunSession = {
    executionKind: 'xps_survey', runId, createdAt: new Date(0).toISOString(), sourceDatasetIds: [source.datasetId], sourceScientificRunIds: [],
    sourceIdentity: { projectId: source.projectId, datasetId: source.datasetId, technique: 'XPS', sourceLabel: source.sourceLabel },
    objective: { rawInput: XPS_SURVEY_OBJECTIVE, interpretedType: 'XPS_SURVEY_SCREENING', investigationPlan: [] }, executionState: 'COMPLETED',
    toolExecutions: [{ toolExecutionId: toolId, toolName: 'runXpsProcessing', status: 'completed', startedAt: new Date(0).toISOString(),
      inputSummary: { projectId: source.projectId, datasetId: source.datasetId, parameterOverrides: settings }, outputSummary: { algorithmVersion: result.processingAlgorithmVersion, parametersUsed: result.parametersUsed, backgroundStatus: result.backgroundStatus }, outputs: { processing: result } }],
    evidence: [{ evidenceId: `${runId}:peaks`, evidenceType: 'peak_table', technique: 'xps', producingToolExecutionId: toolId, outputKey: 'processing',
      data: { projectId: source.projectId, datasetId: source.datasetId, peaks, intensityUnit: source.yLabel } }],
    claims: [], contradictions: [], validationGaps: [{ gapId: `${runId}:missing-acquisition`, blockingLevel: 'decision_blocking', reason: 'Acquisition eligibility is not established by this computation-only view.' }],
    decision: { verdict: 'Computed features require source eligibility and scientific review.', justifyingClaimIds: [], justifyingGapIds: [`${runId}:missing-acquisition`], isSufficientEvidence: false,
      screeningAssessment: { inputEligible: false, outcome: result.peaks.length ? 'features_detected' : 'no_features', scientificValidation: 'NOT_RUN', reason: 'Scientific sufficiency has not been established.' } },
    nextRecommendedAction: { actionType: 'human_review', description: 'Inspect computed measurements.', rationale: 'No elemental or chemical-state confirmation.' },
    provenance: { engineVersion: 'test-process-record', executionDurationMs: 0, datasetProvenance: source.datasetId },
  };
  return { source: structuredClone(source), submitted: { projectId: source.projectId, datasetId: source.datasetId, sampleIdentity: source.sampleIdentity, sourceLabel: source.sourceLabel, technique: 'XPS', objective: XPS_SURVEY_OBJECTIVE }, session };
}

describe('XPS Survey Agent increment: strict intake and computed-output inspection', () => {
  it('schedules only the approved bounded Survey stages without weakening chemical-state or unknown capability gates', () => {
    const stages = ['plan_xps_survey', 'validate_xps_survey_source', 'runXpsProcessing', 'inspect_xps_reference_windows'];
    stages.forEach(stage => { expect(canScheduleStage(stage).allowed).toBe(true); expect(getCapabilityAuthorityStatus(stage)).toBe('BOUNDED'); });
    expect(calculatePropagatedClaimCeiling(stages)).toBe('bounded');
    expect(canScheduleStage('xps_chemical_state_deconvolution').allowed).toBe(false);
    expect(canScheduleStage('ftir_agent_execution').allowed).toBe(false); expect(canScheduleStage('raman_agent_execution').allowed).toBe(false);
  });
  it('does not infer Survey acquisition or full-resolution authority from the existing Demo catalog', () => {
    const before = structuredClone(dataset);
    expect(assessXpsSurveySource(source).eligible).toBe(false);
    expect(assessXpsSurveySource({ ...source, fidelity: 'FULL_RESOLUTION' })).toMatchObject({ eligible: false });
    // Reuse this existing catalog source as presented by loadAgentDatasets. No computation or acquisition record.
    const html = renderToStaticMarkup(<CenterColumn binding={null} draftSource={{ ...source, fidelity: 'FULL_RESOLUTION' }} draftObjective={XPS_SURVEY_OBJECTIVE} draftTechnique="XPS" executionState="IDLE" milestones={[]} errorMessage="" selection={null} onSelect={() => {}} onAddData={() => {}} reopenedStoredInvestigation={false} persistenceState="idle" persistenceMessage="" persistenceError={false} onSaveInvestigation={() => {}} onAddToNotebook={() => {}} onCreateReport={() => {}} onViewHistory={() => {}} />);
    expect(html).toContain('data-state="BLOCKED"');
    expect(html).toContain('XPS execution blocked');
    expect(html).toContain('Authoritative Survey acquisition metadata is missing.');
    expect(html).not.toContain('XPS source is not eligible');
    expect(dataset).toEqual(before);
  });

  it('rejects a user-confirmed Survey condition without authoritative source metadata', () => {
    // Deliberately invalid request, never an eligible metadata fixture or saved record.
    const invalid = { ...source, fidelity: 'FULL_RESOLUTION' as const, acquisitionContext: {
      mode: 'Survey', experimentId: 'unverified-condition', projectId: source.projectId, datasetId: source.datasetId,
      technique: 'XPS' as const, userConfirmed: true, recordedAt: new Date(0).toISOString(), origin: 'linked_experiment_condition' as const,
    } };
    expect(assessXpsSurveySource(invalid)).toMatchObject({ eligible: false, reason: expect.stringContaining('Authoritative Survey acquisition metadata is missing') });
  });

  it('retains failed tool diagnostics and cannot complete or invoke the runner for an ineligible source', async () => {
    const states: string[] = [], before = structuredClone(source);
    let failure: unknown;
    try { await executeXpsSurveyInvestigation(source, XPS_SURVEY_OBJECTIVE, { callbacks: { onStateChange: state => states.push(state) } }); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(XpsSurveyExecutionError);
    const tools = (failure as XpsSurveyExecutionError).toolExecutions;
    expect(tools.map(t => t.toolName)).toEqual(['plan_xps_survey', 'validate_xps_survey_source']);
    expect(tools[1].status).toBe('failed'); expect(tools[1].errorMessage).toBeTruthy();
    expect(states.at(-1)).toBe('FAILED'); expect(states).not.toContain('COMPLETED'); expect(source).toEqual(before);
  });

  it('rejects incompatible objectives, techniques and source identity before computation', async () => {
    await expect(executeXpsSurveyInvestigation(source, 'Determine oxidation states')).rejects.toThrow('Unsupported XPS objective');
    await expect(executeWorkspaceInvestigation({ technique: 'XRD', source, objective: XPS_SURVEY_OBJECTIVE })).rejects.toThrow('does not match');
    await expect(executeWorkspaceInvestigation({ technique: 'Raman', source: { ...source, technique: 'Raman' }, objective: 'Inspect' } as unknown as WorkspaceInvestigationRequest)).rejects.toThrow('Unsupported Raman objective');
    for (const changed of [{ technique: 'Raman' }, { datasetId: '' }, { projectId: '' }, { fidelity: 'LEGACY_COMPACTED' as const }]) expect(assessXpsSurveySource({ ...source, ...changed }).eligible).toBe(false);
  });

  it('checks units and every source pair independently of missing acquisition authority', () => {
    const fullSource = { ...source, fidelity: 'FULL_RESOLUTION' as const };
    expect(assessXpsSurveySource({ ...fullSource, xLabel: 'Kinetic energy (eV)' }).reason).toContain('binding-energy');
    expect(assessXpsSurveySource({ ...fullSource, yLabel: 'Intensity' }).reason).toContain('units');
    expect(assessXpsSurveySource({ ...fullSource, dataPoints: source.dataPoints.slice(0, 4) }).reason).toContain('five');
    expect(assessXpsSurveySource({ ...fullSource, dataPoints: [{ x: 1, y: NaN }, ...source.dataPoints.slice(1)] }).reason).toContain('Non-finite');
    expect(assessXpsSurveySource({ ...fullSource, dataPoints: [source.dataPoints[0], ...source.dataPoints] }).reason).toContain('monotonic');
  });

  it('projects exact returned peak measurements, never a new area, assignment or confidence', () => {
    const before = structuredClone(dataset), binding = computedView();
    const result = binding.session.toolExecutions[0].outputs!.processing as ReturnType<typeof runXpsProcessing>;
    const peaks = binding.session.evidence[0].data.peaks as ReturnType<typeof projectXpsSurveyFeatures>;
    expect(result.parametersUsed).toMatchObject(settings); expect(result.processingAlgorithmVersion).toBe('xps-processing-v3');
    expect(result.matches).toEqual([]); expect(result.confidence).toBeUndefined();
    peaks.forEach((p, i) => {
      expect(p.position).toBe(result.peaks[i].bindingEnergy); expect(p.intensity).toBe(result.peaks[i].intensity);
      expect(p.fwhm).toBe(result.peaks[i].fwhm); expect(p.prominence).toBe(result.peaks[i].prominence);
      expect(p).not.toHaveProperty('area'); expect(p).not.toHaveProperty('assignment'); expect(p).not.toHaveProperty('confidence');
    });
    expect(dataset).toEqual(before); expect(() => assertSessionProvenanceIntegrity(binding.session)).not.toThrow();
  });

  it('rejects missing producer/output, source mismatches, changed measurements and orphan claims', () => {
    const pristine = computedView().session;
    const mutations = [
      (s: AgentRunSession) => { s.evidence[0].producingToolExecutionId = 'missing'; },
      (s: AgentRunSession) => { s.evidence[0].outputKey = 'missing'; },
      (s: AgentRunSession) => { s.evidence[0].data.projectId = 'other-project'; },
      (s: AgentRunSession) => { (s.evidence[0].data.peaks as Array<{ position: number }>)[0].position += 1; },
      (s: AgentRunSession) => { s.claims.push({ claimId: 'orphan', statement: 'Unsupported', claimLevel: 'bounded', supportingEvidenceIds: ['missing'] }); },
    ];
    mutations.forEach(mutate => { const session = structuredClone(pristine); mutate(session); expect(() => assertSessionProvenanceIntegrity(session)).toThrow(); });
  });

  it('renders actual XPS graph/feature/decision/provenance fields without the XRD threshold', () => {
    const binding = computedView(), before = structuredClone(binding);
    const graph = renderToStaticMarkup(<InvestigationGraph source={binding.source} session={binding.session} selection={null} onSelect={() => {}} />);
    expect(graph).toContain('XPS Survey: raw and processed signals'); expect(graph).toContain('XPS signal graph'); expect(graph).not.toContain('2θ');
    const evidence = renderToStaticMarkup(<XpsSurveyEvidence evidence={binding.session.evidence[0]} onSelect={() => {}} />);
    expect(evidence).toContain('Binding energy (eV)'); expect(evidence).toContain('Half-height FWHM (eV)');
    const feature = (binding.session.evidence[0].data.peaks as Array<{ id: string; position: number }>)[0];
    const selected = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'evidence', id: binding.session.evidence[0].evidenceId, featureId: feature.id }} open onOpenChange={() => {}} milestones={[]} errorMessage="" technique="XPS" />);
    expect(selected).toContain('position Unit</dt><dd><span>eV</span>');
    expect(selected).toContain(feature.id); expect(selected).toContain('Exact recorded feature values');
    expect(selected).not.toContain('° 2θ'); expect(selected).not.toContain('cm⁻¹');
    for (const tab of ['Details', 'Provenance', 'Trace'] as const) {
      const html = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'decision', id: `${binding.session.runId}:decision` }} open onOpenChange={() => {}} milestones={[]} errorMessage="" initialTab={tab} technique="XPS" />);
      expect(html).not.toContain('0.65'); expect(html).not.toContain('three detected peaks');
      if (tab === 'Provenance') expect(html).toContain('xps-processing-v3');
      if (tab === 'Trace') expect(html).toContain('runXpsProcessing');
    }
    expect(binding).toEqual(before);
  });

  it('shows failed records in Trace without a completed binding', () => {
    const failed: ToolExecutionRecord = { toolExecutionId: 'failed-validation', toolName: 'validate_xps_survey_source', status: 'failed', startedAt: new Date(0).toISOString(), errorMessage: 'Missing acquisition metadata' };
    const html = renderToStaticMarkup(<RightPanel binding={null} selection={null} open onOpenChange={() => {}} milestones={[]} errorMessage={failed.errorMessage!} failedTools={[failed]} technique="XPS" initialTab="Trace" />);
    expect(html).toContain('validate_xps_survey_source'); expect(html).toContain('failed'); expect(html).toContain('Missing acquisition metadata');
    expect(html).toContain('Execution milestones were not retained. Recorded tool outcomes are shown below.');
    expect(html).not.toContain('No execution has occurred');
  });

  it('blocks every direct XPS save/handoff before storage or network writes', async () => {
    const binding = computedView();
    const record = { binding, technique: 'XPS' } as PersistedAgentInvestigation;
    const write = vi.spyOn(localStorage, 'setItem'); const network = vi.spyOn(globalThis, 'fetch');
    try {
      expect(() => assertAgentPersistenceAllowed(binding)).toThrow('in-memory only');
      expect(() => saveCanonicalAgentInvestigation(binding, 'Project')).toThrow('in-memory only');
      await expect(saveCanonicalAgentInvestigationDurably(binding, 'Project')).rejects.toThrow('in-memory only');
      expect(() => createAgentInvestigationNotebookEntry(record)).toThrow('in-memory only');
      expect(() => saveAgentInvestigationNotebookEntry(record)).toThrow('in-memory only');
      await expect(saveAgentInvestigationNotebookEntryDurably(record)).rejects.toThrow('in-memory only');
      expect(write).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled();
    } finally { write.mockRestore(); network.mockRestore(); }
  });

  it('disables all three XPS authored actions and invalidates changed drafts', () => {
    const binding = computedView();
    const html = renderToStaticMarkup(<CenterColumn binding={binding} draftSource={binding.source} draftObjective={XPS_SURVEY_OBJECTIVE} draftTechnique="XPS" executionState="COMPLETED" milestones={[]} errorMessage="" selection={null} onSelect={() => {}} onAddData={() => {}} reopenedStoredInvestigation={false} persistenceState="idle" persistenceMessage="" persistenceError={false} onSaveInvestigation={() => {}} onAddToNotebook={() => {}} onCreateReport={() => {}} onViewHistory={() => {}} />);
    expect(html).toMatch(/disabled="">Save investigation/); expect(html).toMatch(/disabled="">Save and open notebook/); expect(html).toMatch(/disabled="">Save and open report preview/);
    expect(html).toContain('Scientific validation: NOT_RUN'); expect(html).not.toContain('0.65');
    expect(isCanonicalRunCurrentForDraft(binding, binding.submitted)).toBe(true);
    for (const key of ['projectId', 'datasetId', 'technique', 'objective', 'sampleIdentity', 'sourceLabel']) expect(isCanonicalRunCurrentForDraft(binding, { ...binding.submitted, [key]: 'changed' })).toBe(false);
    expect(isCanonicalRunCurrentForSource(binding, binding.source)).toBe(true);
    expect(isCanonicalRunCurrentForSource(binding, { ...binding.source, sourceContentSha256: 'changed' })).toBe(false);
    expect(isCanonicalRunCurrentForSource(binding, { ...binding.source, dataPoints: [{ x: 1, y: 1 }] })).toBe(false);
  });
});
