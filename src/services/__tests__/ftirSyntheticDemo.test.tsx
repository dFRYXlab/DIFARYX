import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FTIR_SYNTHETIC_DEMO, prepareFtirSyntheticDemoSource } from '../../data/ftirSyntheticDemoSource';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { sourceFromDataset, datasetFromSource } from '../../components/agent-demo/agentSourceContext';
import type { CanonicalRunSource } from '../../components/agent-demo/agentRunFoundation';
import { createCanonicalRunBinding, isCanonicalRunCurrentForSource } from '../../components/agent-demo/agentRunFoundation';
import { assessFtirSource } from '../ftirSourceEligibility';
import * as runner from '../../agents/ftirAgent/runner';
import { executeWorkspaceInvestigation } from '../agentExecutionDispatch';
import { FTIR_BAND_OBJECTIVE, ftirInvestigationResult, recordedFtirParameterOverrides } from '../ftirInvestigation';
import { assertSessionProvenanceIntegrity } from '../agentOrchestrator';
import { areAgentParametersCurrent } from '../../pages/AgentWorkspace';
import { FtirInvestigationGraph } from '../../components/agent-demo/FtirInvestigationGraph';
import { saveCanonicalAgentInvestigation, saveCanonicalAgentInvestigationDurably, type PersistedAgentInvestigation } from '../../data/agentInvestigationRepository';
import { createAgentInvestigationNotebookEntry, saveAgentInvestigationNotebookEntryDurably } from '../../data/agentInvestigationHandoffs';

const dataset = getDatasetsByTechnique('cufe2o4-sba15', 'FTIR')[0];
const raw = { ...sourceFromDataset(dataset), fidelity: 'FULL_RESOLUTION' as const };
const selected = { baselineMethod: 'None', smoothingMethod: 'Moving Average', smoothingWindowSize: 5, normalization: 'None' } as const;
beforeEach(() => vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'));
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
async function approved(): Promise<CanonicalRunSource> {
  const syntheticDemo = await prepareFtirSyntheticDemoSource(raw);
  expect(syntheticDemo).toBeDefined();
  return { ...raw, syntheticDemo, sourceOrigin: FTIR_SYNTHETIC_DEMO.origin };
}
it('accepts the independently reviewed FTIR registration in Demo mode only', async () => {
  const input = await approved();
  expect(assessFtirSource(input).eligible).toBe(true);
  for (const mode of ['server', '', 'unknown']) {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', mode);
    expect(assessFtirSource(input).eligible).toBe(false);
    expect(await prepareFtirSyntheticDemoSource(raw)).toBeUndefined();
  }
});
it('rejects tampered arrays, source IDs, labels, origin, imported authority and registration configuration', async () => {
  const input = await approved();
  const changed = structuredClone(input); changed.dataPoints[100].y += 0.001;
  expect(assessFtirSource(changed).eligible).toBe(false); expect(await prepareFtirSyntheticDemoSource(changed)).toBeUndefined();
  for (const change of [{ projectId: 'other' }, { datasetId: 'other' }, { sourceLabel: 'other.xy' }, { sampleIdentity: 'other' }, { yLabel: 'Absorbance' },
    { sourceOrigin: 'Uploaded source; acquisition origin requires independent review' }, { sourceContentSha256: 'a'.repeat(64) },
    { syntheticDemo: { ...input.syntheticDemo!, generator: { ...input.syntheticDemo!.generator, configuration: 'modified' } } }]) {
    const candidate = { ...input, ...change } as CanonicalRunSource;
    expect(assessFtirSource(candidate).eligible).toBe(false);
  }
  expect(await prepareFtirSyntheticDemoSource({ ...raw, sourceOrigin: 'unknown' })).toBeUndefined();
  expect(await prepareFtirSyntheticDemoSource({ ...raw, datasetId: 'another-synthetic' })).toBeUndefined();
});
it('does not silently approve an edited registration even if its numeric array is unchanged', async () => {
  await approved();
  const generator = FTIR_SYNTHETIC_DEMO.generator as unknown as { configuration: string };
  const before = generator.configuration;
  try { generator.configuration = 'unreviewed'; expect(await prepareFtirSyntheticDemoSource(raw)).toBeUndefined(); }
  finally { generator.configuration = before; }
});
it('keeps experimental authority strict when the exact source lacks a synthetic registration', () => {
  expect(assessFtirSource(raw).eligible).toBe(false);
  expect(assessFtirSource({ ...raw, sourceOrigin: 'experimental' })).toMatchObject({ eligible: false, reason: expect.stringContaining('acquisition provenance') });
});
it('executes the real runner through unmocked eligibility with the exact controlled settings and no writes', async () => {
  const input = await approved(), before = structuredClone(input);
  const compute = vi.spyOn(runner, 'runFtirProcessing'), write = vi.spyOn(localStorage, 'setItem'), fetch = vi.spyOn(globalThis, 'fetch');
  const session = await executeWorkspaceInvestigation({ technique: 'FTIR', source: input, objective: FTIR_BAND_OBJECTIVE, params: selected });
  expect(compute).toHaveBeenCalledTimes(1); expect(compute.mock.calls[0][1]).toEqual(selected);
  expect(compute.mock.calls[0][0].signal.percentTransmittance).toEqual(input.dataPoints.map(p => p.y));
  const result = ftirInvestigationResult(session)!;
  expect(result).toEqual(compute.mock.results[0].value); expect(result.parametersUsed).toMatchObject({ ...selected, bandProminence: 0.1, bandMinDistance: 20, bandMinHeight: 0.05,
    sourceSignalRepresentation: 'Percent transmittance', signalTransformationVersion: 'percent-transmittance-to-absorbance-v1', processedIntensityUnit: 'dimensionless absorbance' });
  expect(result.bands.length).toBeGreaterThan(0); expect(result.processingAlgorithmVersion).toBe('ftir-processing-v3');
  expect(recordedFtirParameterOverrides(session)).toEqual(selected);
  expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow();
  expect(session.claims.every(c => c.statement.startsWith('Synthetic demonstration:'))).toBe(true);
  expect(session.validationGaps.some(g => g.gapId.endsWith(':synthetic'))).toBe(true);
  expect(session.decision.screeningAssessment?.scientificValidation).toBe('NOT_RUN'); expect(session.decision.isSufficientEvidence).toBe(false);
  const binding = createCanonicalRunBinding(session, { ...input, objective: FTIR_BAND_OBJECTIVE }, datasetFromSource(input));
  expect(isCanonicalRunCurrentForSource(binding, input)).toBe(true);
  expect(areAgentParametersCurrent(session, { xps: {}, ftir: { ...selected, baselineMethod: 'Rubberband' } })).toBe(false);
  const altered = structuredClone(input); altered.dataPoints[0].y += 0.01; expect(isCanonicalRunCurrentForSource(binding, altered)).toBe(false);
  expect(() => saveCanonicalAgentInvestigation(binding, 'Project')).toThrow('in-memory only');
  await expect(saveCanonicalAgentInvestigationDurably(binding, 'Project')).rejects.toThrow('in-memory only');
  const record = { binding } as PersistedAgentInvestigation;
  expect(() => createAgentInvestigationNotebookEntry(record)).toThrow('in-memory only');
  await expect(saveAgentInvestigationNotebookEntryDurably(record)).rejects.toThrow('in-memory only');
  const graph = renderToStaticMarkup(<FtirInvestigationGraph source={input} session={session} selection={null} onSelect={() => {}} />);
  expect(graph).toContain('FTIR original source signal · synthetic %T'); expect(graph).toContain('derived from synthetic %T');
  expect(graph).toContain('Computed FTIR absorbance signal'); expect(graph).toContain('Scientific validation: NOT_RUN');
  expect(write).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled(); expect(input).toEqual(before);
});
