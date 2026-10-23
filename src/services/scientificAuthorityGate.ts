/**
 * Scientific Authority Gate for DIFARYX Agent Mode P0.
 *
 * Enforces runtime authority boundaries and the authority propagation lattice:
 * - VERIFIED dependencies: permitted for full supported claims
 * - BOUNDED dependencies: permitted, but imposes a ceiling of 'bounded' on downstream claims
 * - VALIDATION_BLOCKED: strictly forbidden from supporting authoritative claims
 * - UNAVAILABLE: forbidden from being scheduled
 */

import type { ScientificCapabilityStatus, ClaimLevel } from '../types/canonicalScientificRun';

export interface CapabilityAuthorityRule {
  capabilityId: string;
  technique: 'xrd' | 'xps' | 'ftir' | 'raman' | 'system';
  status: ScientificCapabilityStatus;
  description: string;
}

export const CAPABILITY_AUTHORITY_REGISTRY: Record<string, CapabilityAuthorityRule> = {
  plan_raman_peaks: { capabilityId: 'plan_raman_peaks', technique: 'raman', status: 'BOUNDED', description: 'Approved in-memory Raman peak screening objective only.' },
  validate_raman_source: { capabilityId: 'validate_raman_source', technique: 'raman', status: 'BOUNDED', description: 'Exact source authority, original units and full-resolution input required. Only the independently registered Raman synthetic Demo may use the Demo exception; it is not instrument acquisition.' },
  runRamanProcessing: { capabilityId: 'runRamanProcessing', technique: 'raman', status: 'BOUNDED', description: 'Existing pure single-spectrum spike/baseline/smoothing/peak runner only; no scientific validation, fitting or commit.' },
  inspect_raman_reference_context: { capabilityId: 'inspect_raman_reference_context', technique: 'raman', status: 'BOUNDED', description: 'Actual candidate mode ranges, not confirmed assignments, crystal structure or material identity.' },
  plan_ftir_bands: { capabilityId: 'plan_ftir_bands', technique: 'ftir', status: 'BOUNDED', description: 'Approved in-memory FTIR band screening objective only.' },
  validate_ftir_source: { capabilityId: 'validate_ftir_source', technique: 'ftir', status: 'BOUNDED', description: 'Require exact source provenance, explicit representation and valid full-resolution input. Only the independently approved FTIR synthetic Demo registration can use the Demo exception; it is not instrument acquisition.' },
  runFtirProcessing: { capabilityId: 'runFtirProcessing', technique: 'ftir', status: 'BOUNDED', description: 'Existing pure representation-safe runner only; no commit, fitting or scientific validation.' },
  inspect_ftir_reference_context: { capabilityId: 'inspect_ftir_reference_context', technique: 'ftir', status: 'BOUNDED', description: 'Actual recorded vibrational range matches, not confirmed assignments.' },
  // Approved XPS Survey amendment: schedulable only within the source-gated, in-memory coordinator.
  plan_xps_survey: { capabilityId: 'plan_xps_survey', technique: 'xps', status: 'BOUNDED', description: 'Plan Survey feature screening only; no chemical-state objective.' },
  validate_xps_survey_source: { capabilityId: 'validate_xps_survey_source', technique: 'xps', status: 'BOUNDED', description: 'Require exact source identity, acquisition authority, units and full-resolution valid points; not scientific validation.' },
  runXpsProcessing: { capabilityId: 'runXpsProcessing', technique: 'xps', status: 'BOUNDED', description: 'Existing pure runner in Survey scope only, zero energy shift; no fitting, assignment or canonical commit.' },
  inspect_xps_reference_windows: { capabilityId: 'inspect_xps_reference_windows', technique: 'xps', status: 'BOUNDED', description: 'Reference-window context for existing Survey features; no elemental confirmation.' },
  validate_xrd_input: {
    capabilityId: 'validate_xrd_input',
    technique: 'xrd',
    status: 'VERIFIED',
    description: 'Data completeness, finite-check, and 2theta window validation.',
  },
  preprocess_xrd: {
    capabilityId: 'preprocess_xrd',
    technique: 'xrd',
    status: 'VERIFIED',
    description: 'Moving average smoothing and rolling-percentile baseline subtraction.',
  },
  detect_xrd_peaks: {
    capabilityId: 'detect_xrd_peaks',
    technique: 'xrd',
    status: 'BOUNDED',
    description: 'Peak detection using adaptive noise floor; bounded on overlapping features (F1=66.7%).',
  },
  search_phase_database: {
    capabilityId: 'search_phase_database',
    technique: 'xrd',
    status: 'VERIFIED',
    description: 'Reference phase search against XRD_PHASE_DATABASE with ±0.2° tolerance.',
  },
  score_phase_candidates: {
    capabilityId: 'score_phase_candidates',
    technique: 'xrd',
    status: 'VERIFIED',
    description: 'Weighted candidate figure-of-merit scoring and strong reflection match ratio.',
  },
  findImpurityFlags: {
    capabilityId: 'findImpurityFlags',
    technique: 'xrd',
    status: 'BOUNDED',
    description: 'Secondary candidate matching on residual unexplained peaks (I >= 12).',
  },
  analyze_peak_conflicts: {
    capabilityId: 'analyze_peak_conflicts',
    technique: 'xrd',
    status: 'BOUNDED',
    description: 'Conflict analysis on missing strong peaks, residual peaks, and score ambiguity.',
  },
  local_reference_gating: {
    capabilityId: 'local_reference_gating',
    technique: 'xrd',
    status: 'VERIFIED',
    description: 'Approval gating requiring user-approved status and >= 3 valid peaks.',
  },
  claim_boundary_service: {
    capabilityId: 'claim_boundary_service',
    technique: 'xrd',
    status: 'VERIFIED',
    description: 'ClaimBoundaryService formulation of bounded claims and validation gaps.',
  },
  xps_chemical_state_deconvolution: {
    capabilityId: 'xps_chemical_state_deconvolution',
    technique: 'xps',
    status: 'VALIDATION_BLOCKED',
    description: 'Survey vs. high-resolution scope mismatch; blocked from authoritative claims in P0.',
  },
  xrd_rietveld_refinement: {
    capabilityId: 'xrd_rietveld_refinement',
    technique: 'xrd',
    status: 'UNAVAILABLE',
    description: 'Whole-pattern least-squares profile fitting disabled in web client.',
  },
};

/**
 * Retrieve the scientific authority status for a capability.
 */
export function getCapabilityAuthorityStatus(capabilityId: string): ScientificCapabilityStatus {
  return CAPABILITY_AUTHORITY_REGISTRY[capabilityId]?.status ?? 'UNAVAILABLE';
}

/**
 * Check if a scientific capability is legally schedulable in P0.
 */
export function canScheduleStage(capabilityId: string): { allowed: boolean; reason?: string } {
  const status = getCapabilityAuthorityStatus(capabilityId);

  if (status === 'UNAVAILABLE') {
    return {
      allowed: false,
      reason: `Capability '${capabilityId}' is UNAVAILABLE in the current client runtime.`,
    };
  }

  if (status === 'VALIDATION_BLOCKED') {
    return {
      allowed: false,
      reason: `Capability '${capabilityId}' is VALIDATION_BLOCKED and cannot be scheduled for authoritative investigation.`,
    };
  }

  return { allowed: true };
}

/**
 * Calculates the maximum permitted scientific claim level according to the authority propagation lattice.
 *
 * Invariant: If ANY capability in the dependency chain is BOUNDED, the claim ceiling is 'bounded'.
 * If any dependency is VALIDATION_BLOCKED or UNAVAILABLE, no scientific claim is permitted ('preliminary' or blocked).
 */
export function calculatePropagatedClaimCeiling(capabilityIds: string[]): ClaimLevel {
  let hasBounded = false;

  for (const id of capabilityIds) {
    const status = getCapabilityAuthorityStatus(id);

    if (status === 'UNAVAILABLE' || status === 'VALIDATION_BLOCKED') {
      return 'preliminary';
    }

    if (status === 'BOUNDED') {
      hasBounded = true;
    }
  }

  return hasBounded ? 'bounded' : 'validated';
}

/**
 * Verify whether an authoritative claim is allowed given the dependency capabilities.
 */
export function isAuthoritativeClaimAllowed(capabilityIds: string[]): boolean {
  for (const id of capabilityIds) {
    const status = getCapabilityAuthorityStatus(id);
    if (status === 'VALIDATION_BLOCKED' || status === 'UNAVAILABLE') {
      return false;
    }
  }
  return true;
}
