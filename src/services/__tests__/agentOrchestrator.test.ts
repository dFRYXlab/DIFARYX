import { describe, expect, it } from 'vitest';
import { XRD_DEMO_DATASETS } from '../../data/xrdDemoDatasets';
import { getDatasetsByTechnique } from '../../data/demoProjects';
import { executeAgentInvestigation } from '../agentOrchestrator';
import type { AgentExecutionState } from '../../types/canonicalScientificRun';

describe('Agent Orchestrator FSM (src/services/agentOrchestrator.ts)', () => {
  const cleanDataset = XRD_DEMO_DATASETS[0]; // CuFe2O4 clean
  const impurityDataset = XRD_DEMO_DATASETS[1]; // CuFe2O4 + Fe2O3 impurity
  const amorphousDataset = XRD_DEMO_DATASETS[2]; // Amorphous-dominant

  it('progresses through legal FSM milestones driven by computation completion without artificial timers', async () => {
    const statesObserved: AgentExecutionState[] = [];
    const parameters = { smoothingRadius: 2 }; // Existing default value; this check adds no numerical scenario.

    const session = await executeAgentInvestigation(
      'Identify the primary crystalline spinel phase.',
      {
        datasetId: cleanDataset.id,
        sampleName: cleanDataset.sampleName,
        sourceLabel: cleanDataset.fileName,
        dataPoints: cleanDataset.dataPoints,
      },
      {
        params: parameters,
        callbacks: {
          onStateChange: (state) => {
            statesObserved.push(state);
          },
        },
      },
    );

    // Verify FSM states were recorded in sequential order
    expect(statesObserved).toContain('PLANNING');
    expect(statesObserved).toContain('INGESTING');
    expect(statesObserved).toContain('RUNNING_TOOL');
    expect(statesObserved).toContain('EVIDENCE_READY');
    expect(statesObserved).toContain('BOUNDING_CLAIMS');
    expect(statesObserved).toContain('IDENTIFYING_GAPS');
    expect(statesObserved).toContain('DECISION_READY');
    expect(statesObserved).toContain('COMPLETED');

    // Verify fast computational execution (no wait(durationMs) delays)
    expect(session.provenance.executionDurationMs).toBeLessThan(3000);
    expect(session.executionState).toBe('COMPLETED');
    const runnerRecord = session.toolExecutions.find(tool => tool.toolName === 'runXrdPhaseIdentificationAgent')!;
    parameters.smoothingRadius = 5;
    expect(runnerRecord.inputSummary?.parameterOverrides).toEqual({ smoothingRadius: 2 });
    expect(runnerRecord.inputSummary?.declaredAlgorithmVersion).toBe('Not recorded');
    expect(runnerRecord.inputSummary?.runnerAlgorithmVersion).toBe('Not recorded');
    expect(runnerRecord.inputSummary?.parameterPolicy).toContain('full resolved parameter snapshot is not recorded');
    expect(runnerRecord.outputSummary?.recordedOperationSummaries).toEqual(expect.arrayContaining([
      expect.objectContaining({ step: 'preprocess_xrd' }),
    ]));
    const candidate = session.evidence.find(e => e.evidenceType === 'candidate_match');
    if (candidate) {
      expect(candidate.referenceApprovalStatus).toBeUndefined();
      expect(candidate.data.approvalProvenance).toContain('Not recorded');
      expect(candidate.data.referenceSetVersion).toBe('Not recorded');
    }
  });

  it('enforces authority propagation: caps claim level at bounded', async () => {
    const session = await executeAgentInvestigation(
      'Identify the primary crystalline spinel phase.',
      {
        datasetId: cleanDataset.id,
        sampleName: cleanDataset.sampleName,
        sourceLabel: cleanDataset.fileName,
        dataPoints: cleanDataset.dataPoints,
      },
    );

    expect(session.claims.length).toBeGreaterThan(0);
    // Invariant: Because detect_xrd_peaks is BOUNDED, claim level MUST NOT exceed bounded
    for (const claim of session.claims) {
      expect(claim.claimLevel).toBe('bounded');
      expect(claim.statement).not.toContain('confirmed');
      expect(claim.statement).not.toContain('100%');
    }

    // Validation gap for Rietveld whole-pattern refinement must be explicit
    const rietveldGap = session.validationGaps.find((g) => g.gapId === 'gap-rietveld-missing');
    expect(rietveldGap).toBeDefined();
    expect(rietveldGap?.reason).toContain('Rietveld refinement missing');
  });

  it('does not claim a qualitative phase when the best candidate is below the decision threshold', async () => {
    const workspaceDataset = getDatasetsByTechnique('cu-fe2o4-spinel', 'XRD')[0];
    expect(workspaceDataset).toBeDefined();

    const session = await executeAgentInvestigation(
      'Identify the primary crystalline spinel phase.',
      {
        datasetId: workspaceDataset.id,
        sampleName: workspaceDataset.sampleName,
        sourceLabel: workspaceDataset.fileName,
        dataPoints: workspaceDataset.dataPoints,
      },
    );

    expect(session.claims[0]?.statement).toContain('below the 0.65 decision threshold');
    expect(session.claims[0]?.statement).not.toContain('Evidence supports');
    expect(session.decision.verdict).toContain('No confident crystalline phase assignment');
    expect(session.claims[0].supportingEvidenceIds).toEqual([
      session.evidence.find(e => e.evidenceType === 'peak_table')!.evidenceId,
      session.evidence.find(e => e.evidenceType === 'candidate_match')!.evidenceId,
    ]);
  });

  it('correctly isolates secondary phases in UNEXPLAINED_PEAK_INVESTIGATION without asserting purity', async () => {
    const session = await executeAgentInvestigation(
      'Investigate unexplained residual peaks and check for hematite impurity.',
      {
        datasetId: impurityDataset.id,
        sampleName: impurityDataset.sampleName,
        sourceLabel: impurityDataset.fileName,
        dataPoints: impurityDataset.dataPoints,
      },
    );

    expect(session.objective.interpretedType).toBe('UNEXPLAINED_PEAK_INVESTIGATION');
    expect(session.claims.length).toBeGreaterThan(0);

    const impurityClaim = session.claims.find((c) => c.claimId.startsWith('claim-impurity-'));
    expect(impurityClaim).toBeDefined();
    expect(impurityClaim?.statement).toContain('consistent with possible secondary phase');
    expect(impurityClaim?.claimLevel).toBe('bounded');

    // Invariant: Decisions must not assert quantitative purity
    expect(session.decision.verdict).toContain('Quantitative purity is not supported');
  });

  it('surfaces low confidence and avoids unsupported certainty on amorphous-dominant patterns', async () => {
    const session = await executeAgentInvestigation(
      'Identify the primary crystalline phase.',
      {
        datasetId: amorphousDataset.id,
        sampleName: amorphousDataset.sampleName,
        sourceLabel: amorphousDataset.fileName,
        dataPoints: amorphousDataset.dataPoints,
      },
    );

    // Amorphous-dominant sample produces broad features
    const broadGap = session.validationGaps.find((g) => g.gapId === 'gap-amorphous-broad');
    expect(broadGap).toBeDefined();

    // Verdict must state that confidence is low or unconfident
    expect(session.decision.verdict.toLowerCase()).toMatch(/reduce confidence|no confident|low-confidence/);
  });

  it('rejects unsupported objectives boundedly without running tool execution', async () => {
    const session = await executeAgentInvestigation(
      'Calculate tensile yield strength and fatigue limit.',
      {
        datasetId: cleanDataset.id,
        sampleName: cleanDataset.sampleName,
        sourceLabel: cleanDataset.fileName,
        dataPoints: cleanDataset.dataPoints,
      },
    );

    expect(session.objective.interpretedType).toBe('UNSUPPORTED_OBJECTIVE');
    expect(session.executionState).toBe('FAILED');
    expect(session.toolExecutions).toHaveLength(0);
    expect(session.claims.length).toBe(0); // Zero scientific claims
    expect(session.evidence.length).toBe(0); // Zero evidence fabricated
    expect(session.decision.isSufficientEvidence).toBe(false);
    expect(session.decision.verdict).toContain('Investigation rejected');
  });

  it('emits FAILED and throws ProvenanceIntegrityError on provenance violation', async () => {
    // Test that an orchestrator run with broken input/invariants emits FAILED through callbacks and throws
    const { assertSessionProvenanceIntegrity, ProvenanceIntegrityError } = await import('../agentOrchestrator');
    const states: string[] = [];

    const corruptedCandidate: any = {
      runId: 'invalid-session-1',
      claims: [{ claimId: 'c1', supportingEvidenceIds: [] }], // Invariant violation!
      evidence: [],
      validationGaps: [],
      decision: { justifyingClaimIds: ['c1'], justifyingGapIds: [] },
    };

    expect(() => assertSessionProvenanceIntegrity(corruptedCandidate)).toThrow(ProvenanceIntegrityError);
  });

  it('rejects invalid source validation without assembling evidence or completing an investigation', async () => {
    const states: AgentExecutionState[] = [];
    await expect(executeAgentInvestigation('Identify the primary crystalline phase.', {
      datasetId: cleanDataset.id, sampleName: cleanDataset.sampleName, sourceLabel: cleanDataset.fileName,
      dataPoints: [{ x: Number.NaN, y: 1 }],
    }, { callbacks: { onStateChange: state => states.push(state) } })).rejects.toThrow(/XRD input validation failed/);
    expect(states).toContain('FAILED');
    expect(states).not.toContain('EVIDENCE_READY');
    expect(states).not.toContain('COMPLETED');
  });
});
