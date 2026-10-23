import { describe, expect, it } from 'vitest';
import {
  classifyObjective,
  planObjective,
  getSupportedObjectives,
} from '../objectivePlanner';

describe('Objective Planner (src/services/objectivePlanner.ts)', () => {
  it('maps phase identification queries to PHASE_IDENTIFICATION with verified steps', () => {
    const queries = [
      'Identify the primary crystalline spinel phase from the diffraction pattern.',
      'What crystal phase matches this XRD pattern?',
      'Determine phase identification for copper ferrite.',
    ];

    for (const query of queries) {
      const type = classifyObjective(query);
      expect(type).toBe('PHASE_IDENTIFICATION');

      const plan = planObjective(query);
      expect(plan.interpretedType).toBe('PHASE_IDENTIFICATION');
      expect(plan.investigationPlan.length).toBe(6);

      const toolNames = plan.investigationPlan.map((s) => s.toolName);
      expect(toolNames).toEqual([
        'validate_xrd_input',
        'preprocess_xrd',
        'detect_xrd_peaks',
        'search_phase_database',
        'score_phase_candidates',
        'claim_boundary_service',
      ]);
    }
  });

  it('maps impurity queries to UNEXPLAINED_PEAK_INVESTIGATION with conflict analysis', () => {
    const queries = [
      'Investigate unexplained residual peaks and check for hematite impurity.',
      'Screen for secondary impurity reflections in this pattern.',
      'Are there unindexed extra peaks present?',
    ];

    for (const query of queries) {
      const type = classifyObjective(query);
      expect(type).toBe('UNEXPLAINED_PEAK_INVESTIGATION');

      const plan = planObjective(query);
      expect(plan.interpretedType).toBe('UNEXPLAINED_PEAK_INVESTIGATION');
      expect(plan.investigationPlan.length).toBe(6);

      const toolNames = plan.investigationPlan.map((s) => s.toolName);
      expect(toolNames).toEqual([
        'validate_xrd_input',
        'preprocess_xrd',
        'detect_xrd_peaks',
        'analyze_peak_conflicts',
        'findImpurityFlags',
        'claim_boundary_service',
      ]);
    }
  });

  it('rejects unsupported objectives boundedly without running a generic pipeline', () => {
    const unsupportedQueries = [
      'Calculate tensile yield strength from the peak broadening.',
      'Prove 100% phase purity with no trace impurities.',
      'Evaluate material cytotoxicity.',
      'Run quantitative Rietveld refinement lattice fitting.',
      '',
    ];

    for (const query of unsupportedQueries) {
      const type = classifyObjective(query);
      expect(type).toBe('UNSUPPORTED_OBJECTIVE');

      const plan = planObjective(query);
      expect(plan.interpretedType).toBe('UNSUPPORTED_OBJECTIVE');
      expect(plan.investigationPlan).toEqual([]);
      expect(plan.rejectionReason).toBeDefined();
      expect(plan.rejectionReason).toContain('outside supported XRD');
    }
  });

  it('exposes supported objectives metadata for UI prompts', () => {
    const objectives = getSupportedObjectives();
    expect(objectives.length).toBe(2);
    expect(objectives.map((o) => o.type)).toEqual([
      'PHASE_IDENTIFICATION',
      'UNEXPLAINED_PEAK_INVESTIGATION',
    ]);
  });
});
