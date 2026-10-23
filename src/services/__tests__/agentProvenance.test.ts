import { describe, expect, it } from 'vitest';
import { XRD_DEMO_DATASETS } from '../../data/xrdDemoDatasets';
import { executeAgentInvestigation, assertSessionProvenanceIntegrity, ProvenanceIntegrityError } from '../agentOrchestrator';
import type { AgentRunSession } from '../../types/canonicalScientificRun';

/**
 * Validates the provenance integrity of an AgentRunSession.
 */
function validateSessionProvenance(session: AgentRunSession): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const knownEvidenceIds = new Set(session.evidence.map((e) => e.evidenceId));
  const knownClaimIds = new Set(session.claims.map((c) => c.claimId));
  const knownGapIds = new Set(session.validationGaps.map((g) => g.gapId));

  // 1. Invariant: Every scientific claim must cite >= 1 evidence IDs that actually exist
  for (const claim of session.claims) {
    if (!claim.supportingEvidenceIds || claim.supportingEvidenceIds.length === 0) {
      errors.push(`Orphan claim detected: Claim ${claim.claimId} has no supportingEvidenceIds.`);
    } else {
      for (const evId of claim.supportingEvidenceIds) {
        if (!knownEvidenceIds.has(evId)) {
          errors.push(
            `Broken reference: Claim ${claim.claimId} references non-existent evidenceId '${evId}'.`,
          );
        }
      }
    }
  }

  // 2. Invariant: Decision must cite at least one claim or gap
  if (
    session.decision.justifyingClaimIds.length === 0 &&
    session.decision.justifyingGapIds.length === 0
  ) {
    errors.push('Orphan decision detected: Decision references zero justifying claims or gaps.');
  }

  for (const claimId of session.decision.justifyingClaimIds) {
    if (!knownClaimIds.has(claimId)) {
      errors.push(`Broken reference: Decision references non-existent claimId '${claimId}'.`);
    }
  }

  for (const gapId of session.decision.justifyingGapIds) {
    if (!knownGapIds.has(gapId)) {
      errors.push(`Broken reference: Decision references non-existent gapId '${gapId}'.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

describe('Agent Provenance & Traceability (src/services/__tests__/agentProvenance.test.ts)', () => {
  const cleanDataset = XRD_DEMO_DATASETS[0];
  const impurityDataset = XRD_DEMO_DATASETS[1];

  it('guarantees complete evidence-to-claim-to-decision provenance on phase identification', async () => {
    const session = await executeAgentInvestigation(
      'Identify the primary crystalline spinel phase.',
      {
        datasetId: cleanDataset.id,
        sampleName: cleanDataset.sampleName,
        sourceLabel: cleanDataset.fileName,
        dataPoints: cleanDataset.dataPoints,
      },
    );

    const validation = validateSessionProvenance(session);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    expect(session.evidence.length).toBeGreaterThan(0);
    expect(session.claims.length).toBeGreaterThan(0);
    expect(session.decision.justifyingClaimIds.length).toBeGreaterThan(0);

    // Runtime assertion must also pass without throwing
    expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow();
  });

  it('guarantees complete evidence-to-claim-to-decision provenance on impurity investigation', async () => {
    const session = await executeAgentInvestigation(
      'Investigate unexplained residual peaks.',
      {
        datasetId: impurityDataset.id,
        sampleName: impurityDataset.sampleName,
        sourceLabel: impurityDataset.fileName,
        dataPoints: impurityDataset.dataPoints,
      },
    );

    const validation = validateSessionProvenance(session);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    // Runtime assertion must also pass without throwing
    expect(() => assertSessionProvenanceIntegrity(session)).not.toThrow();
  });

  it('rejects simulated orphan claims with missing or broken evidence references', () => {
    const corruptedSession: AgentRunSession = {
      runId: 'corrupt-session',
      createdAt: new Date().toISOString(),
      sourceScientificRunIds: ['demo-01'],
      objective: {
        rawInput: 'Test',
        interpretedType: 'PHASE_IDENTIFICATION',
        investigationPlan: [],
      },
      executionState: 'COMPLETED',
      toolExecutions: [],
      evidence: [
        {
          evidenceId: 'ev-real-01',
          technique: 'xrd',
          evidenceType: 'raw_spectrum',
          data: {},
        },
      ],
      claims: [
        {
          claimId: 'claim-orphan',
          statement: 'Unsupported claim with zero evidence.',
          claimLevel: 'bounded',
          supportingEvidenceIds: [], // Empty!
        },
        {
          claimId: 'claim-broken',
          statement: 'Claim referencing missing evidence.',
          claimLevel: 'bounded',
          supportingEvidenceIds: ['ev-non-existent-99'], // Missing!
        },
      ],
      contradictions: [],
      validationGaps: [],
      decision: {
        verdict: 'Orphan verdict',
        justifyingClaimIds: ['claim-non-existent'], // Broken!
        justifyingGapIds: [],
        isSufficientEvidence: true,
      },
      nextRecommendedAction: { actionType: '', description: '', rationale: '' },
      provenance: { engineVersion: '', executionDurationMs: 0, datasetProvenance: '' },
    };

    const result = validateSessionProvenance(corruptedSession);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('Orphan claim detected'))).toBe(true);
    expect(result.errors.some((e) => e.includes("non-existent evidenceId 'ev-non-existent-99'"))).toBe(true);
    expect(result.errors.some((e) => e.includes("non-existent claimId 'claim-non-existent'"))).toBe(true);

    // assertSessionProvenanceIntegrity must throw ProvenanceIntegrityError
    expect(() => assertSessionProvenanceIntegrity(corruptedSession)).toThrow(ProvenanceIntegrityError);
  });

  it('assertSessionProvenanceIntegrity throws ProvenanceIntegrityError on broken gap reference', () => {
    const sessionWithBrokenGap: AgentRunSession = {
      runId: 'broken-gap-session',
      createdAt: new Date().toISOString(),
      sourceScientificRunIds: ['demo-01'],
      objective: {
        rawInput: 'Test',
        interpretedType: 'PHASE_IDENTIFICATION',
        investigationPlan: [],
      },
      executionState: 'COMPLETED',
      toolExecutions: [],
      evidence: [
        {
          evidenceId: 'ev-01',
          technique: 'xrd',
          evidenceType: 'raw_spectrum',
          data: {},
        },
      ],
      claims: [
        {
          claimId: 'c-01',
          statement: 'Valid claim with evidence',
          claimLevel: 'bounded',
          supportingEvidenceIds: ['ev-01'],
        },
      ],
      contradictions: [],
      validationGaps: [],
      decision: {
        verdict: 'Test verdict',
        justifyingClaimIds: ['c-01'],
        justifyingGapIds: ['gap-does-not-exist'],
        isSufficientEvidence: true,
      },
      nextRecommendedAction: { actionType: '', description: '', rationale: '' },
      provenance: { engineVersion: '', executionDurationMs: 0, datasetProvenance: '' },
    };

    expect(() => assertSessionProvenanceIntegrity(sessionWithBrokenGap)).toThrow(ProvenanceIntegrityError);
  });

  it('throws ProvenanceIntegrityError when a claim has empty supportingEvidenceIds', () => {
    const invalidSession: AgentRunSession = {
      runId: 'empty-evidence-ids-session',
      createdAt: new Date().toISOString(),
      sourceScientificRunIds: ['demo-01'],
      objective: { rawInput: 'Test', interpretedType: 'PHASE_IDENTIFICATION', investigationPlan: [] },
      executionState: 'COMPLETED',
      toolExecutions: [],
      evidence: [{ evidenceId: 'ev-01', technique: 'xrd', evidenceType: 'raw_spectrum', data: {} }],
      claims: [
        {
          claimId: 'c-empty',
          statement: 'Claim without supporting evidence',
          claimLevel: 'bounded',
          supportingEvidenceIds: [],
        },
      ],
      contradictions: [],
      validationGaps: [],
      decision: { verdict: 'V', justifyingClaimIds: ['c-empty'], justifyingGapIds: [], isSufficientEvidence: true },
      nextRecommendedAction: { actionType: '', description: '', rationale: '' },
      provenance: { engineVersion: '', executionDurationMs: 0, datasetProvenance: '' },
    };

    expect(() => assertSessionProvenanceIntegrity(invalidSession)).toThrow(ProvenanceIntegrityError);
    expect(() => assertSessionProvenanceIntegrity(invalidSession)).toThrow(/has no supportingEvidenceIds/);
  });

  it('throws ProvenanceIntegrityError when a claim references a missing evidence ID', () => {
    const invalidSession: AgentRunSession = {
      runId: 'missing-ev-id-session',
      createdAt: new Date().toISOString(),
      sourceScientificRunIds: ['demo-01'],
      objective: { rawInput: 'Test', interpretedType: 'PHASE_IDENTIFICATION', investigationPlan: [] },
      executionState: 'COMPLETED',
      toolExecutions: [],
      evidence: [{ evidenceId: 'ev-01', technique: 'xrd', evidenceType: 'raw_spectrum', data: {} }],
      claims: [
        {
          claimId: 'c-missing-ev',
          statement: 'Claim with missing evidence reference',
          claimLevel: 'bounded',
          supportingEvidenceIds: ['ev-does-not-exist'],
        },
      ],
      contradictions: [],
      validationGaps: [],
      decision: { verdict: 'V', justifyingClaimIds: ['c-missing-ev'], justifyingGapIds: [], isSufficientEvidence: true },
      nextRecommendedAction: { actionType: '', description: '', rationale: '' },
      provenance: { engineVersion: '', executionDurationMs: 0, datasetProvenance: '' },
    };

    expect(() => assertSessionProvenanceIntegrity(invalidSession)).toThrow(ProvenanceIntegrityError);
    expect(() => assertSessionProvenanceIntegrity(invalidSession)).toThrow(/references non-existent supportingEvidenceId/);
  });

  it('throws ProvenanceIntegrityError when decision references a missing claim ID', () => {
    const invalidSession: AgentRunSession = {
      runId: 'missing-claim-id-session',
      createdAt: new Date().toISOString(),
      sourceScientificRunIds: ['demo-01'],
      objective: { rawInput: 'Test', interpretedType: 'PHASE_IDENTIFICATION', investigationPlan: [] },
      executionState: 'COMPLETED',
      toolExecutions: [],
      evidence: [{ evidenceId: 'ev-01', technique: 'xrd', evidenceType: 'raw_spectrum', data: {} }],
      claims: [
        {
          claimId: 'c-01',
          statement: 'Valid claim',
          claimLevel: 'bounded',
          supportingEvidenceIds: ['ev-01'],
        },
      ],
      contradictions: [],
      validationGaps: [],
      decision: { verdict: 'V', justifyingClaimIds: ['claim-ghost-id'], justifyingGapIds: [], isSufficientEvidence: true },
      nextRecommendedAction: { actionType: '', description: '', rationale: '' },
      provenance: { engineVersion: '', executionDurationMs: 0, datasetProvenance: '' },
    };

    expect(() => assertSessionProvenanceIntegrity(invalidSession)).toThrow(ProvenanceIntegrityError);
    expect(() => assertSessionProvenanceIntegrity(invalidSession)).toThrow(/references non-existent justifyingClaimId/);
  });

  it('throws ProvenanceIntegrityError when decision references a missing gap ID in justifyingGapIds', () => {
    const sessionWithMissingGap: AgentRunSession = {
      runId: 'missing-gap-id-session',
      createdAt: new Date().toISOString(),
      sourceScientificRunIds: ['demo-01'],
      objective: { rawInput: 'Test', interpretedType: 'PHASE_IDENTIFICATION', investigationPlan: [] },
      executionState: 'COMPLETED',
      toolExecutions: [],
      evidence: [{ evidenceId: 'ev-01', technique: 'xrd', evidenceType: 'raw_spectrum', data: {} }],
      claims: [
        {
          claimId: 'c-01',
          statement: 'Valid claim with evidence',
          claimLevel: 'bounded',
          supportingEvidenceIds: ['ev-01'],
        },
      ],
      contradictions: [],
      validationGaps: [
        {
          gapId: 'gap-existing-01',
          reason: 'Existing validation gap',
          blockingLevel: 'claim_limiting',
        },
      ],
      decision: {
        verdict: 'Valid verdict',
        justifyingClaimIds: ['c-01'],
        justifyingGapIds: ['gap-non-existent-99'],
        isSufficientEvidence: true,
      },
      nextRecommendedAction: { actionType: 'test', description: 'desc', rationale: 'rat' },
      provenance: { engineVersion: '1.0.0', executionDurationMs: 10, datasetProvenance: 'test' },
    };

    expect(() => assertSessionProvenanceIntegrity(sessionWithMissingGap)).toThrow(ProvenanceIntegrityError);
    expect(() => assertSessionProvenanceIntegrity(sessionWithMissingGap)).toThrow(/references non-existent justifyingGapId 'gap-non-existent-99'/);
  });
});
