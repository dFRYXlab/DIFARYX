import { describe, expect, it } from 'vitest';
import {
  canScheduleStage,
  calculatePropagatedClaimCeiling,
  getCapabilityAuthorityStatus,
  isAuthoritativeClaimAllowed,
  CAPABILITY_AUTHORITY_REGISTRY,
} from '../scientificAuthorityGate';

describe('Scientific Authority Gate (src/services/scientificAuthorityGate.ts)', () => {
  it('identifies VERIFIED capabilities and permits scheduling', () => {
    const verified = [
      'validate_xrd_input',
      'preprocess_xrd',
      'search_phase_database',
      'score_phase_candidates',
      'local_reference_gating',
      'claim_boundary_service',
    ];

    for (const id of verified) {
      expect(getCapabilityAuthorityStatus(id)).toBe('VERIFIED');
      expect(canScheduleStage(id)).toEqual({ allowed: true });
    }
  });

  it('identifies BOUNDED capabilities and allows scheduling with bounded constraint', () => {
    const bounded = ['detect_xrd_peaks', 'findImpurityFlags', 'analyze_peak_conflicts'];

    for (const id of bounded) {
      expect(getCapabilityAuthorityStatus(id)).toBe('BOUNDED');
      expect(canScheduleStage(id)).toEqual({ allowed: true });
    }
  });

  it('blocks scheduling and authoritative claims for VALIDATION_BLOCKED capabilities (XPS chemical state)', () => {
    const status = getCapabilityAuthorityStatus('xps_chemical_state_deconvolution');
    expect(status).toBe('VALIDATION_BLOCKED');

    const scheduleCheck = canScheduleStage('xps_chemical_state_deconvolution');
    expect(scheduleCheck.allowed).toBe(false);
    expect(scheduleCheck.reason).toContain('VALIDATION_BLOCKED');

    expect(isAuthoritativeClaimAllowed(['xps_chemical_state_deconvolution'])).toBe(false);
  });

  it('forbids scheduling of UNAVAILABLE capabilities (Rietveld refinement)', () => {
    const status = getCapabilityAuthorityStatus('xrd_rietveld_refinement');
    expect(status).toBe('UNAVAILABLE');

    const scheduleCheck = canScheduleStage('xrd_rietveld_refinement');
    expect(scheduleCheck.allowed).toBe(false);
    expect(scheduleCheck.reason).toContain('UNAVAILABLE');

    expect(isAuthoritativeClaimAllowed(['xrd_rietveld_refinement'])).toBe(false);
  });

  it('enforces authority propagation: caps claim ceiling at bounded if any dependency is BOUNDED', () => {
    // Phase identification dependency chain contains detect_xrd_peaks (BOUNDED)
    const phaseIdChain = [
      'validate_xrd_input',
      'preprocess_xrd',
      'detect_xrd_peaks',
      'search_phase_database',
      'score_phase_candidates',
      'claim_boundary_service',
    ];
    const ceiling = calculatePropagatedClaimCeiling(phaseIdChain);
    expect(ceiling).toBe('bounded');

    // Chain with all verified dependencies
    const allVerifiedChain = [
      'validate_xrd_input',
      'preprocess_xrd',
      'search_phase_database',
      'score_phase_candidates',
      'claim_boundary_service',
    ];
    expect(calculatePropagatedClaimCeiling(allVerifiedChain)).toBe('validated');

    // Chain with blocked capability demotes to preliminary
    const blockedChain = ['detect_xrd_peaks', 'xps_chemical_state_deconvolution'];
    expect(calculatePropagatedClaimCeiling(blockedChain)).toBe('preliminary');
  });
});
