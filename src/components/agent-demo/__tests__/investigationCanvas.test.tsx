import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { XRD_DEMO_DATASETS } from '../../../data/xrdDemoDatasets';
import { executeAgentInvestigation } from '../../../services/agentOrchestrator';
import type { DemoDataset } from '../../../data/demoProjects';
import { createCanonicalRunBinding, isCanonicalRunCurrentForDraft, type CanonicalRunBinding } from '../agentRunFoundation';
import { CenterColumn } from '../CenterColumn/CenterColumn';
import { RightPanel } from '../RightPanel/RightPanel';
import { InvestigationGraph } from '../InvestigationGraph';
import { displayAgentValue, displayAgentReferenceList, formatAgentMeasurement } from '../agentPresentation';
import { agentObjectivePresentations, buildInvestigationMap, decisionVerdict, objectiveLabel, objectivePurpose, orderedGaps, recordedPeaks, records, selectedObject, supportingEvidenceIds, validationGapReason } from '../investigationModel';

async function run(index = 0): Promise<CanonicalRunBinding> {
  const data = XRD_DEMO_DATASETS[index];
  const objective = index === 1 ? 'Investigate unexplained residual peaks and check for hematite impurity.' : 'Identify the primary crystalline phase.';
  const session = await executeAgentInvestigation(objective, { datasetId: data.id, sampleName: data.sampleName, sourceLabel: data.fileName, dataPoints: data.dataPoints });
  const dataset = { ...data, projectId: 'test-project', technique: 'XRD', xLabel: '2θ (°)', yLabel: 'Intensity (a.u.)', detectedFeatures: [] } as unknown as DemoDataset;
  return createCanonicalRunBinding(session, { projectId: 'test-project', sampleIdentity: data.sampleName, objective, datasetId: data.id, sourceLabel: data.fileName, technique: 'XRD' }, dataset);
}
function render(binding: CanonicalRunBinding | null, overrides: Partial<React.ComponentProps<typeof CenterColumn>> = {}) {
  return renderToStaticMarkup(<CenterColumn binding={binding} draftSource={binding?.source ?? null} draftObjective="Identify the primary crystalline phase." executionState={binding ? 'COMPLETED' : 'IDLE'} milestones={[]} errorMessage="" selection={null} onSelect={() => {}} onAddData={() => {}} onOpenExample={() => {}} reopenedStoredInvestigation={false} persistenceState="idle" persistenceMessage="" persistenceError={false} onSaveInvestigation={() => {}} onAddToNotebook={() => {}} onCreateReport={() => {}} onViewHistory={() => {}} {...overrides} />);
}

describe('Canonical investigation presentation', () => {
  it('formats recorded measurements without inventing precision, missing values or probabilities', () => {
    expect([84.72080000000001, 65.30540000000002, 64.87087675926159, 380.7, 0].map(formatAgentMeasurement)).toEqual(['84.72', '65.31', '64.87', '380.7', '0']);
    expect(formatAgentMeasurement(0.0000001234)).toBe('1.23e-7');
    expect(formatAgentMeasurement(12345678)).toBe('1.23e+7');
    for (const value of [null, undefined, NaN, Infinity, '']) expect(formatAgentMeasurement(value)).toBe('Not recorded');
    for (const value of [[], '', null, undefined]) expect(displayAgentValue(value)).toBe('Not recorded');
    for (const value of [[], '', null, undefined]) expect(displayAgentReferenceList(value)).toBe('None recorded');
    expect(displayAgentReferenceList(['A1g', 'F2g'])).toBe('A1g, F2g');
    expect(displayAgentValue(0.10625000000000284)).toBe('0.10625000000000284');
  });
  it('inspects the selected XRD measurement and discloses missing historical units without altering records', async () => {
    const binding = await run(), before = structuredClone(binding), peak = recordedPeaks(binding.session.evidence)[0];
    const html = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'evidence', id: peak.evidenceId, featureId: peak.id }} open onOpenChange={() => {}} milestones={[]} errorMessage="" />);
    expect(html).toContain('Exact recorded feature values');
    expect(html).toContain('° 2θ'); expect(html).toContain('original Source Intensity Axis');
    expect(html).toContain('intensity Unit</dt><dd><span>Not recorded');
    expect(html).toContain(`Exact recorded value: ${peak.position}`);
    expect(binding).toEqual(before);
  });
  it('keeps genuine completed tool history visible when transient milestones were not retained', async () => {
    const binding = await run(), before = structuredClone(binding);
    const html = renderToStaticMarkup(<RightPanel binding={binding} selection={null} open onOpenChange={() => {}} milestones={[]} errorMessage="" initialTab="Trace" />);
    expect(html).toContain('Execution milestones were not retained for this restored view.');
    expect(html).toContain(binding.session.runId); expect(html).toContain(binding.session.createdAt);
    for (const tool of binding.session.toolExecutions) expect(html).toContain(tool.toolName);
    expect(html).not.toContain('No execution has occurred');
    expect(binding).toEqual(before);
    const draft = renderToStaticMarkup(<RightPanel binding={null} selection={null} open onOpenChange={() => {}} milestones={[]} errorMessage="" initialTab="Trace" />);
    expect(draft).toContain('No execution has occurred for this draft.');
  });
  it('distinguishes screening input from phase sufficiency and exposes recorded scores without mutating the session', async () => {
    const binding = await run();
    const before = structuredClone(binding);
    const match = binding.session.evidence.find(e => e.evidenceType === 'candidate_match')!;
    expect(match.data.score).toBeLessThan(0.65);
    expect(binding.session.decision.isSufficientEvidence).toBe(true);
    const html = render(binding);
    expect(html).toContain('Insufficient for phase identification: recorded candidate score is below 0.65.');
    expect(html).toContain('Screening input sufficient: true');
    expect(html).toContain(`>${match.data.score}; screening threshold 0.65.`);
    const inspector = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'evidence', id: match.evidenceId }} open onOpenChange={() => {}} milestones={[]} errorMessage="" />);
    expect(inspector).toContain('Recorded heuristic matching score (not probability)');
    expect(inspector).toContain(`>${match.data.score}</span>`);
    const decision = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'decision', id: `${binding.session.runId}:decision` }} open onOpenChange={() => {}} milestones={[]} errorMessage="" />);
    expect(decision).toContain('screening Input Sufficient');
    expect(decision).toContain('Insufficient for phase identification');
    expect(decision).not.toContain('is Sufficient Evidence');
    expect(binding).toEqual(before);
  });
  it('reports missing scores and unverified historical approval labels, and fails clearly on orphan citations', async () => {
    const binding = await run();
    const match = binding.session.evidence.find(e => e.evidenceType === 'candidate_match')!;
    delete match.data.score;
    match.referenceApprovalStatus = 'approved';
    const html = render(binding);
    expect(html).toContain('Not recorded; screening threshold 0.65.');
    expect(html).toContain('Recorded label: approved; reviewer approval provenance not recorded');
    expect(html).toContain('candidate score not recorded');
    const inspector = renderToStaticMarkup(<RightPanel binding={binding} selection={{ kind: 'evidence', id: match.evidenceId }} open onOpenChange={() => {}} milestones={[]} errorMessage="" />);
    expect(inspector).toContain('Recorded heuristic matching score (not probability)</dt><dd><span>Not recorded</span>');
    match.data.score = 0;
    expect(render(binding)).toContain('>0; screening threshold 0.65.');
    binding.session.claims[0].supportingEvidenceIds.push('missing-evidence');
    expect(render(binding)).toContain('Investigation reference integrity error');
    expect(render(binding)).not.toContain('canonical-decision-card');
  });
  it('shows the Raman objective without a source or an inactive XRD objective', () => {
    for (const technique of ['Raman']) {
      const html = render(null, { draftTechnique: technique });
      expect(html).toContain('data-state="EMPTY"');
      expect(html).toContain('Raman peak and mode screening');
      expect(html).not.toContain('Inactive XRD objective');
      expect(html).not.toContain(objectivePurpose('PHASE_IDENTIFICATION'));
      expect(html).toContain('Selected objective');
    }
  });
  it.each([0, 1, 2])('renders scenario %i directly from its session, preserving all boundaries and exact source', async index => {
    const binding = await run(index);
    const html = render(binding);
    expect(html).toContain('data-state="COMPLETED"');
    expect(html).toContain(`data-dataset-id="${binding.source.datasetId}"`);
    expect(html).toContain('BOUNDED');
    for (const claim of binding.session.claims) expect(html).toContain(claim.claimId);
    for (const gap of binding.session.validationGaps) expect(html).toContain(validationGapReason(binding.session, gap));
    const textOrder = ['canonical-decision-card', 'run-source-graph', 'investigation-details-dock', 'agent-dock-panel-evidence', 'agent-dock-panel-claims', 'agent-dock-panel-validation', 'agent-dock-panel-action', 'agent-dock-panel-map', 'agent-dock-panel-outputs'].map(text => html.indexOf(text));
    expect(textOrder.every((position, i) => position >= 0 && (i === 0 || position > textOrder[i - 1]))).toBe(true);
    expect((html.match(/data-testid="investigation-details-dock"/g) || []).length).toBe(1);
    expect(html).not.toContain('agent-band');
    expect(html).not.toMatch(/GPT-|No LLM|Publication readiness|Multi-tech Evidence Review|\d+% confidence/);
    const graph = InvestigationGraph({ source: binding.source, session: binding.session, selection: null, onSelect: () => {} });
    const graphElement = graph.props.children[1].props.children;
    expect(graphElement.props.externalData).toBe(binding.source.dataPoints);
    expect(graphElement.props.showCalculated).toBe(false);
    expect(graphElement.props.showResidual).toBe(false);
  });
  it('uses the selected canonical objective for Ready and completed presentation', async () => {
    const phase = await run(0);
    const unexplained = await run(1);
    const phaseReady = render(null, { draftSource: phase.source, draftObjective: agentObjectivePresentations[0].rawInput });
    const unexplainedReady = render(null, { draftSource: unexplained.source, draftObjective: agentObjectivePresentations[1].rawInput });
    expect(phaseReady).toContain('Phase identification is ready');
    expect(phaseReady).toContain(objectivePurpose('PHASE_IDENTIFICATION'));
    expect(unexplainedReady).toContain('Investigate unexplained peaks is ready');
    expect(unexplainedReady).toContain(objectivePurpose('UNEXPLAINED_PEAK_INVESTIGATION'));
    expect(render(unexplained)).toContain(objectiveLabel('UNEXPLAINED_PEAK_INVESTIGATION'));
    expect(render(unexplained)).toContain('residual evidence emphasized');
  });
  it('keeps the Agent graph container height synchronized with its responsive plot region', () => {
    const css = readFileSync('src/components/agent-demo/investigation.css', 'utf8');
    expect(css).toContain('height:clamp(280px,36vh,360px)');
    expect(css).toContain('.agent-graph-plot .graph-container{height:100%;min-height:0}');
    expect(css).toContain('.agent-graph-result .agent-graph-plot{height:clamp(200px,26vh,280px)}');
  });
  it('renders one six-tab Investigation details dock with exactly one visible panel', async () => {
    const binding = await run();
    const html = render(binding);
    expect((html.match(/data-testid="investigation-details-dock"/g) || []).length).toBe(1);
    for (const tab of ['evidence', 'claims', 'validation', 'action', 'map', 'outputs']) {
      expect(html).toContain(`id="agent-dock-tab-${tab}"`);
      expect(html).toContain(`id="agent-dock-panel-${tab}"`);
      expect(html).toContain(`aria-controls="agent-dock-panel-${tab}"`);
    }
    expect(html).toContain('Investigation details');
    expect(html).toContain('Evidence<span class="agent-dock-count"> · ');
    expect(html).toContain(`Interpretation<span class="agent-dock-count"> · ${binding.session.claims.length}`);
    expect(html).toContain('Scientific interpretation from recorded evidence.');
    expect(html).toContain(`Validation<span class="agent-dock-count"> · ${binding.session.validationGaps.length}`);
    expect(html).toContain('Next action');
    expect(html).toContain('>Map</button>');
    expect(html).toContain('>Outputs</button>');
    expect((html.match(/role="tab"/g) || []).length).toBe(6);
    expect((html.match(/role="tabpanel"/g) || []).length).toBe(6);
    expect(html).toMatch(/id="agent-dock-tab-validation"[^>]*aria-selected="true"/);
    expect((html.match(/aria-selected="true"/g) || []).length).toBe(1);
    expect(html).toMatch(/aria-expanded="true"[^>]*aria-controls="agent-dock-panels"/);
    expect(html).toMatch(/id="agent-dock-panel-validation" role="tabpanel" aria-labelledby="agent-dock-tab-validation" class="agent-dock-panel agent-dock-validation"/);
    expect((html.match(/aria-labelledby="[^"]+" class="agent-dock-panel/g) || []).length).toBe(1);
    expect(html).toContain('id="agent-dock-panel-evidence" role="tabpanel" aria-labelledby="agent-dock-tab-evidence" hidden');
    expect(html).toContain(`title="${binding.session.runId}:decision"`);
    expect(html).toContain('Save investigation');
    expect(html).toContain('Save and open notebook');
    expect(html).toContain('Save and open report preview');
    expect(html).toContain('Opening a preview does not save a report version or approve its interpretation.');
    expect(html).toContain('Review interpretation');
    expect(html).toContain('Why this decision?');
    expect(html).not.toContain('agent-band');
    expect(html).not.toContain('Demo Mode');
  });
  it('wires dock expansion, contextual tab focus and persistence auto-focus in the canonical canvas', () => {
    const source = readFileSync('src/components/agent-demo/CenterColumn/CenterColumn.tsx', 'utf8');
    expect(source).toContain("useState<DockTabId>('validation')");
    expect(source).toContain('const [dockOpen, setDockOpen] = useState(true)');
    expect(source).toContain('const openTab = (id: DockTabId) => { setActiveTab(id); setDockOpen(true); };');
    expect(source).toContain("onClick={() => openTab('claims')}>Review interpretation");
    expect(source).toContain("onClick={() => openTab('validation')}>Why this decision?");
    expect(source).toContain("if (persistenceState !== 'idle') { setActiveTab('outputs'); setDockOpen(true); }");
    expect(source).toContain('onClick={() => setDockOpen(!dockOpen)}');
    expect(source).not.toContain("band('");
    expect(source).not.toContain('agent-band');
    expect(source).not.toMatch(/RichWorkflow|CompactWorkflowStepper|activeStage|agentContext/);
  });
  it('does not show conclusions in empty, ready, running, blocked or failed states', async () => {
    const binding = await run();
    for (const state of ['IDLE', 'PLANNING', 'RUNNING_TOOL', 'FAILED'] as const) {
      const html = render(null, { executionState: state, draftSource: binding.source, errorMessage: state === 'FAILED' ? 'Recorded failure' : '' });
      expect(html).not.toContain('canonical-decision-card');
      expect(html).not.toContain('Scientific claims');
      expect(html).not.toContain(binding.session.claims[0].statement);
    }
    const empty = render(null);
    expect(empty).toContain('data-state="EMPTY"');
    expect(empty).toContain('Phase identification');
    expect(empty).toContain('Investigate unexplained peaks');
    const blocked = render(null, { draftSource: { ...binding.source, technique: 'XPS' } });
    expect(blocked).toContain('data-state="BLOCKED"');
    expect(blocked).toContain('XPS source signal');
    expect(blocked).not.toContain('canonical-decision-card');
  });
  it('invalidates the entire result for draft mutations without rebinding its graph', async () => {
    const binding = await run();
    for (const field of ['projectId', 'sampleIdentity', 'objective', 'datasetId', 'sourceLabel', 'technique'] as const) {
      expect(isCanonicalRunCurrentForDraft(binding, { ...binding.submitted, [field]: 'changed' })).toBe(false);
    }
    expect(binding.source.datasetId).toBe(binding.session.sourceScientificRunIds[0]);
  });
  it('maps only recorded scientific relationships and labels contextual links', async () => {
    const { session } = await run(1);
    const { nodes, edges } = buildInvestigationMap(session);
    expect(new Set(nodes.map(n => n.id)).size).toBe(nodes.length);
    expect(edges.every(e => nodes.some(n => n.id === e.from) && nodes.some(n => n.id === e.to))).toBe(true);
    for (const claim of session.claims) for (const id of claim.supportingEvidenceIds) expect(edges).toContainEqual({ from: id, to: claim.claimId, label: 'Supports', contextual: false });
    expect(edges.filter(e => e.label === 'Limits').map(e => e.from)).toEqual(session.decision.justifyingGapIds);
    expect(edges.some(e => session.contradictions.some(c => c.contradictionId === e.from) && session.claims.some(c => c.claimId === e.to))).toBe(false);
    const claim = session.claims[0];
    const selection = { kind: 'claim' as const, id: claim.claimId };
    expect(selectedObject(session, selection)).toBe(claim);
    expect(supportingEvidenceIds(session, selection)).toEqual(claim.supportingEvidenceIds);
  });
  it('sorts boundaries by severity without dropping or mutating records', () => {
    const gaps = [{ gapId: 'a', reason: 'a', blockingLevel: 'advisory' as const }, { gapId: 'b', reason: 'b', blockingLevel: 'decision_blocking' as const }, { gapId: 'c', reason: 'c', blockingLevel: 'claim_limiting' as const }];
    expect(orderedGaps(gaps).map(g => g.gapId)).toEqual(['b', 'c', 'a']);
    expect(gaps[0].gapId).toBe('a');
  });
  it('presents impurity validation from recorded residual evidence without contradicting the canonical run', async () => {
    const binding = await run(1);
    const conflict = binding.session.evidence.find(evidence => evidence.evidenceType === 'conflict_analysis')!;
    expect(records(conflict.data.unexplainedPeaks)).toHaveLength(3);
    expect(records(conflict.data.possibleImpurities)).toHaveLength(1);
    const presentedGap = validationGapReason(binding.session, binding.session.validationGaps.find(gap => gap.gapId === 'gap-purity-absence')!);
    expect(presentedGap).toContain('3 residual reflections');
    expect(presentedGap).toContain('1 possible secondary phase candidate');
    expect(presentedGap).not.toContain('Absence of detected secondary reflections');
    const html = render(binding);
    expect(html).toContain(presentedGap);
    expect(html).toContain('Residual reflections are consistent with secondary phase Hematite');
    expect(html).toContain('Quantitative purity is not supported');
    expect(html).toContain('BOUNDED');
  });
  it('surfaces a recorded near-tie in the primary decision without using the source filename as proof', async () => {
    const index = XRD_DEMO_DATASETS.findIndex(dataset => dataset.id === 'xrd-nife2o4-control');
    expect(index).toBeGreaterThanOrEqual(0);
    const binding = await run(index);
    const nearTie = binding.session.contradictions.find(contradiction => /similar confidence scores\s*\(within 5%\)/i.test(contradiction.description));
    expect(nearTie).toBeDefined();
    const presented = decisionVerdict(binding.session);
    expect(presented).toContain('Evidence does not distinguish confidently between');
    expect(presented).toContain('within the 5% ambiguity boundary');
    expect(presented).not.toContain(binding.source.sourceLabel);
    const html = render(binding);
    expect(html).toContain(presented);
    expect(html).not.toContain(`<h3>${binding.session.decision.verdict}</h3>`);
    expect(html).toContain('BOUNDED');
  });
  it('highlights only recorded feature coordinates, never template features', async () => {
    const binding = await run();
    binding.source.detectedFeatures = [{ position: 999, intensity: 999 }];
    const peaks = recordedPeaks(binding.session.evidence);
    expect(peaks.length).toBeGreaterThan(0);
    expect(peaks.some(p => p.position === 999)).toBe(false);
    const graph = InvestigationGraph({ source: binding.source, session: binding.session, selection: { kind: 'evidence', id: peaks[0].evidenceId, featureId: peaks[0].id }, onSelect: () => {} });
    expect(graph.props.children[1].props.children.props.peakMarkers[0].position).toBe(peaks[0].position);
  });
});
