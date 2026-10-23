import { describe, expect, it } from 'vitest';
import type { DemoDataset } from '../../../data/demoProjects';
import type { AgentRunSession } from '../../../types/canonicalScientificRun';
import {
  createAgentDraftIdentity,
  createCanonicalRunBinding,
  isCanonicalRunCurrentForDraft,
  isSupportedAgentSource,
} from '../agentRunFoundation';

const dataset = {
  id: 'dataset-a',
  projectId: 'project-a',
  technique: 'XRD',
  fileName: 'dataset-a.xy',
  sampleName: 'Sample A',
  xLabel: '2theta',
  yLabel: 'Intensity',
  dataPoints: [{ x: 20, y: 10 }],
  metadata: {
    experimentTitle: 'Test',
    sampleName: 'Sample A',
    materialSystem: 'Test system',
    operator: 'Test',
    date: '2026-01-01',
    notes: '',
  },
  processingState: { imported: true, baseline: false, smoothing: false, normalize: false },
  detectedFeatures: [{ position: 20, intensity: 10, label: 'Peak A' }],
  evidence: [],
  savedRuns: [],
} satisfies DemoDataset;

const session = {
  runId: 'run-a',
  createdAt: '2026-01-01T00:00:00.000Z',
  sourceScientificRunIds: ['dataset-a'],
  objective: { rawInput: 'Identify phases', interpretedType: 'PHASE_IDENTIFICATION', investigationPlan: [] },
  executionState: 'COMPLETED',
  toolExecutions: [],
  evidence: [],
  claims: [],
  contradictions: [],
  validationGaps: [],
  decision: { verdict: 'Bounded decision', justifyingClaimIds: [], justifyingGapIds: [], isSufficientEvidence: false },
  nextRecommendedAction: { actionType: 'REVIEW', description: 'Review evidence', rationale: 'Boundary remains' },
  provenance: { engineVersion: 'test', executionDurationMs: 1, datasetProvenance: 'test' },
} satisfies AgentRunSession;

const draft = createAgentDraftIdentity({
  projectId: 'project-a',
  sampleIdentity: 'Sample A',
  objective: 'Identify phases',
  datasetId: 'dataset-a',
  sourceLabel: 'dataset-a.xy',
  technique: 'XRD',
});

describe('Agent connected-run foundation', () => {
  it('binds a completed session to an immutable snapshot of the submitted source', () => {
    const binding = createCanonicalRunBinding(session, draft, dataset);
    dataset.dataPoints[0].y = 99;

    expect(binding.source.datasetId).toBe('dataset-a');
    expect(binding.source.dataPoints).toEqual([{ x: 20, y: 10 }]);
    expect(binding.session.runId).toBe('run-a');
  });

  it('rejects a graph source that differs from the submitted dataset', () => {
    expect(() => createCanonicalRunBinding(session, draft, { ...dataset, id: 'dataset-b' }))
      .toThrow(/does not match the bound graph source/);
  });

  it('rejects a session that does not cite the submitted dataset', () => {
    expect(() => createCanonicalRunBinding({ ...session, sourceScientificRunIds: ['dataset-b'] }, draft, dataset))
      .toThrow(/does not reference the submitted dataset/);
  });

  it('does not bind failed or pending execution as a completed investigation', () => {
    for (const executionState of ['FAILED', 'PLANNING', 'RUNNING_TOOL'] as const) {
      expect(() => createCanonicalRunBinding({ ...session, executionState }, draft, dataset))
        .toThrow(/Only a completed Agent investigation/);
    }
  });

  it('invalidates a completed run when any draft identity field changes', () => {
    const binding = createCanonicalRunBinding(session, draft, dataset);

    expect(isCanonicalRunCurrentForDraft(binding, draft)).toBe(true);
    expect(isCanonicalRunCurrentForDraft(binding, { ...draft, datasetId: 'dataset-b' })).toBe(false);
    expect(isCanonicalRunCurrentForDraft(binding, { ...draft, objective: 'Investigate unexplained peaks' })).toBe(false);
    expect(isCanonicalRunCurrentForDraft(binding, { ...draft, projectId: 'project-b' })).toBe(false);
    expect(isCanonicalRunCurrentForDraft(binding, { ...draft, sampleIdentity: 'Sample B' })).toBe(false);
  });

  it('permits only populated XRD sources for Agent P0 execution', () => {
    expect(isSupportedAgentSource('XRD', 1)).toBe(true);
    expect(isSupportedAgentSource('XPS', 1)).toBe(false);
    expect(isSupportedAgentSource('FTIR', 1)).toBe(false);
    expect(isSupportedAgentSource('Raman', 1)).toBe(false);
    expect(isSupportedAgentSource('XRD', 0)).toBe(false);
  });
});
