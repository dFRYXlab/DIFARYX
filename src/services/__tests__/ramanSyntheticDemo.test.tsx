import React from 'react';
import { createHash } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RAMAN_SYNTHETIC_DEMO, prepareRamanSyntheticDemoSource } from '../../data/ramanSyntheticDemoSource';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { sourceFromDataset, datasetFromSource } from '../../components/agent-demo/agentSourceContext';
import type { CanonicalRunSource } from '../../components/agent-demo/agentRunFoundation';
import { createCanonicalRunBinding, isCanonicalRunCurrentForSource } from '../../components/agent-demo/agentRunFoundation';
import { assessRamanSource } from '../ramanSourceEligibility';
import * as runner from '../../agents/ramanAgent/runner';
import { executeWorkspaceInvestigation } from '../agentExecutionDispatch';
import { RAMAN_PEAK_OBJECTIVE, ramanInvestigationResult, recordedRamanParameterOverrides } from '../ramanInvestigation';
import { assertSessionProvenanceIntegrity } from '../agentOrchestrator';
import { areAgentParametersCurrent } from '../../pages/AgentWorkspace';
import { RamanInvestigationGraph } from '../../components/agent-demo/RamanInvestigationGraph';
import { RamanEvidence } from '../../components/agent-demo/RamanEvidence';
import { RightPanel } from '../../components/agent-demo/RightPanel/RightPanel';
import { saveCanonicalAgentInvestigation, saveCanonicalAgentInvestigationDurably, type PersistedAgentInvestigation } from '../../data/agentInvestigationRepository';
import { createAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntryDurably } from '../../data/agentInvestigationHandoffs';

const dataset = getDatasetsByTechnique('cufe2o4-sba15', 'Raman')[0];
const raw = { ...sourceFromDataset(dataset), fidelity: 'FULL_RESOLUTION' as const };
const selected = { baselineMethod: 'None', smoothingMethod: 'Moving Average', smoothingWindowSize: 5 } as const;
beforeEach(() => vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'));
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
async function approved(): Promise<CanonicalRunSource> {
  const syntheticDemo = await prepareRamanSyntheticDemoSource(raw);
  expect(syntheticDemo).toBeDefined();
  return { ...raw, syntheticDemo, sourceOrigin: RAMAN_SYNTHETIC_DEMO.origin };
}
it('independently matches reviewed numeric and registration hashes and accepts explicit Demo mode only', async () => {
  const numeric = JSON.stringify({ encoding: 'difaryx-generated-array-v1', projectId: raw.projectId, datasetId: raw.datasetId,
    sourceLabel: raw.sourceLabel, xLabel: raw.xLabel, yLabel: raw.yLabel, points: raw.dataPoints.map(p => [p.x, p.y]) });
  expect(createHash('sha256').update(numeric).digest('hex')).toBe('43012be880c0c7fc36aff8d9014715147ecababb1246e6ec37181333c2e0ffda');
  expect(createHash('sha256').update(JSON.stringify(RAMAN_SYNTHETIC_DEMO)).digest('hex')).toBe('b30cb85d5e0ecdeacd15fcf00b0388f227db237c4cbd3abd85ead4e17a012159');
  const input = await approved(); expect(assessRamanSource(input).eligible).toBe(true);
  for (const mode of ['server', '', 'unknown']) {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', mode);
    expect(assessRamanSource(input).eligible).toBe(false); expect(await prepareRamanSyntheticDemoSource(raw)).toBeUndefined();
  }
});
it('rejects altered points, order, units, identity, origin and incompatible source authority', async () => {
  const input = await approved();
  const modified = structuredClone(input); modified.dataPoints[111].y += 0.001;
  expect(assessRamanSource(modified).eligible).toBe(false); expect(await prepareRamanSyntheticDemoSource(modified)).toBeUndefined();
  const reverse = { ...input, dataPoints: [...input.dataPoints].reverse() };
  expect(assessRamanSource(reverse).eligible).toBe(false);
  for (const change of [{ projectId: 'other' }, { datasetId: 'other-synthetic' }, { sourceLabel: 'other.xy' }, { sampleIdentity: 'other' },
    { yLabel: 'Intensity (counts)' }, { xLabel: 'Wavenumber (cm⁻¹)' }, { fidelity: 'LEGACY_COMPACTED' },
    { sourceOrigin: 'unknown' }, { sourceOrigin: 'experimental' }, { sourceOrigin: 'Uploaded source; acquisition origin requires independent review' },
    { sourceContentSha256: 'a'.repeat(64) }, { canonicalResult: { projectId: raw.projectId } },
    { syntheticDemo: { ...input.syntheticDemo!, generator: { ...input.syntheticDemo!.generator, configuration: 'unreviewed' } } }]) {
    const s = { ...input, ...change } as CanonicalRunSource;
    expect(assessRamanSource(s).eligible).toBe(false); expect(await prepareRamanSyntheticDemoSource(s)).toBeUndefined();
  }
  expect(await prepareRamanSyntheticDemoSource({ ...raw, sourceOrigin: 'synthetic' })).toBeUndefined();
  expect(await prepareRamanSyntheticDemoSource({ ...raw, datasetId: 'another-synthetic' })).toBeUndefined();
});
it('does not silently reapprove an edited configuration even with unchanged points', async () => {
  await approved(); const generator = RAMAN_SYNTHETIC_DEMO.generator as unknown as { configuration: string };
  const before = generator.configuration;
  try { generator.configuration = 'unreviewed'; expect(await prepareRamanSyntheticDemoSource(raw)).toBeUndefined(); }
  finally { generator.configuration = before; }
});
it('preserves experimental requirements and rejects unknown origin without a registration', () => {
  expect(assessRamanSource(raw).eligible).toBe(false);
  expect(assessRamanSource({ ...raw, sourceOrigin: 'experimental' })).toMatchObject({ eligible: false, reason: expect.stringContaining('acquisition provenance') });
});
it('invokes the real runner under unmocked eligibility with controlled settings, actual lineage and zero writes', async () => {
  const input = await approved(), before = structuredClone(input);
  const compute = vi.spyOn(runner, 'runRamanProcessing'), write = vi.spyOn(localStorage, 'setItem'), fetch = vi.spyOn(globalThis, 'fetch');
  const session = await executeWorkspaceInvestigation({ technique: 'Raman', source: input, objective: RAMAN_PEAK_OBJECTIVE, params: selected });
  expect(compute).toHaveBeenCalledTimes(1); expect(compute.mock.calls[0][1]).toEqual(selected);
  expect(compute.mock.calls[0][0].signal).toEqual({ ramanShift: input.dataPoints.map(p => p.x), intensity: input.dataPoints.map(p => p.y) });
  const result = ramanInvestigationResult(session)!;
  expect(result).toEqual(compute.mock.results[0].value); expect(result.parametersUsed).toEqual({ ...selected, peakProminence: 0.12, peakMinDistance: 25, peakMinHeight: 0.10 });
  expect(result.processingAlgorithmVersion).toBe('raman-processing-v2'); expect(result.peaks.length).toBeGreaterThan(0);
  expect(recordedRamanParameterOverrides(session)).toEqual(selected); expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow();
  expect(session.claims.every(c => c.statement.startsWith('Synthetic demonstration:') && c.claimLevel === 'bounded' && c.confidenceScore === undefined)).toBe(true);
  expect(session.validationGaps.some(g => g.gapId.endsWith(':synthetic'))).toBe(true); expect(session.decision.isSufficientEvidence).toBe(false);
  expect(session.decision.screeningAssessment?.scientificValidation).toBe('NOT_RUN');
  expect(session.toolExecutions.find(t => t.toolName === 'runRamanProcessing')!.outputSummary?.fixedSpikeFilter).toContain('single-spectrum five-point');
  const binding = createCanonicalRunBinding(session, { ...input, objective: RAMAN_PEAK_OBJECTIVE }, datasetFromSource(input));
  expect(isCanonicalRunCurrentForSource(binding, input)).toBe(true);
  expect(areAgentParametersCurrent(session, { xps: {}, ftir: {}, raman: { ...selected, smoothingWindowSize: 7 } })).toBe(false);
  expect(() => saveCanonicalAgentInvestigation(binding, 'Project')).toThrow('in-memory only');
  await expect(saveCanonicalAgentInvestigationDurably(binding, 'Project')).rejects.toThrow('in-memory only');
  const record = { binding } as PersistedAgentInvestigation;
  expect(() => createAgentInvestigationNotebookEntry(record)).toThrow('in-memory only'); expect(() => saveAgentInvestigationNotebookEntry(record)).toThrow('in-memory only');
  await expect(saveAgentInvestigationNotebookEntryDurably(record)).rejects.toThrow('in-memory only');
  const graph = renderToStaticMarkup(<RamanInvestigationGraph source={input} session={session} selection={null} onSelect={() => {}} />);
  expect(graph).toContain('Raman original source signal · synthetic demonstration'); expect(graph).toContain('Computed processed Raman signal · synthetic demonstration');
  expect(graph).toContain('Intensity (a.u.)'); expect(graph).toContain('Scientific validation: NOT_RUN');
  const recordedBeforeRendering = structuredClone(session);
  const peakEvidence = session.evidence.find(e => e.evidenceType === 'peak_table')!;
  const peakView = renderToStaticMarkup(<RamanEvidence evidence={peakEvidence} onSelect={() => {}} />);
  expect(peakView).toContain('Exact recorded value: 84.72080000000001');
  expect(peakView).toContain('>84.72</span>'); expect(peakView).toContain('>65.31</span>'); expect(peakView).toContain('>64.87</span>');
  expect(peakView).toContain('Not recorded');
  const references = renderToStaticMarkup(<RamanEvidence evidence={session.evidence.find(e => e.evidenceType === 'reference_context')!} onSelect={() => {}} />);
  expect(references).toContain('CoFe2O4'); expect(references).toContain('0.10625000000000284');
  const trace = renderToStaticMarkup(<RightPanel binding={binding} selection={null} open onOpenChange={() => {}} milestones={[]} errorMessage="" initialTab="Trace" technique="Raman" />);
  expect(trace).toContain('Execution milestones were not retained for this restored view.'); expect(trace).toContain(session.runId);
  expect(session).toEqual(recordedBeforeRendering);
  expect(write).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled(); expect(input).toEqual(before);
});
