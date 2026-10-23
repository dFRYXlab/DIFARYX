/**
 * processingInputPreparation.ts — DATA-R1B-3
 *
 * Pure helper that derives technique-specific processing input from canonical
 * IDB rawPoints without mutating them.
 *
 * DATA HIERARCHY LEVEL 3 — PROCESSING INPUT VIEW:
 *   - Derived from canonical rawPoints (Level 2)
 *   - May reorder/orient ONLY when the technique processor requires it
 *   - MUST NOT mutate canonical rawPoints
 *   - MUST NOT perform display-only compaction
 *   - MUST NOT perform 0.005 grouping/binning
 *
 * TECHNIQUE ORIENTATION CONTRACTS (verified from runner source):
 *   XRD  — Runner sorts internally (sortPoints L63-64). No external sort needed.
 *   XPS  — Runner does NOT sort. Uses Math.abs() for FWHM. Either direction accepted.
 *          Preserve canonical acquisition order.
 *   FTIR — Runner does NOT sort. Uses Math.abs() for FWHM. Either direction accepted.
 *          Preserve canonical acquisition order.
 *   Raman — Runner does NOT sort. Index-based median filter + abs() widths.
 *           Preserve canonical acquisition order.
 *
 * FIDELITY BEHAVIOR:
 *   FULL_RESOLUTION  — canonical rawPoints passed through with finite guard
 *   LEGACY_COMPACTED — canonical IDB legacy coordinates passed through unchanged
 *
 * CALLER RESPONSIBILITY:
 *   - Caller MUST verify availability === 'AVAILABLE' AND rawPoints !== null
 *     BEFORE invoking this helper.
 *   - RAW_UNAVAILABLE / null rawPoints: DO NOT call this helper. Block processing.
 */

import type { UploadedSignalPoint, Technique, DatasetFidelity } from '../data/uploadedSignalRuns';

export interface ProcessingInputPreparationInput {
  readonly technique: Technique;
  readonly rawPoints: ReadonlyArray<UploadedSignalPoint>;
  readonly fidelity: DatasetFidelity;
}

export interface ProcessingInputPreparationResult {
  readonly points: UploadedSignalPoint[];
  readonly technique: Technique;
  readonly fidelity: DatasetFidelity;
  readonly pointCount: number;
  readonly preparationApplied: string;
}

/**
 * Prepare canonical rawPoints for technique-specific scientific processing.
 *
 * Returns a NEW array. Canonical rawPoints are never mutated.
 *
 * Allowed transformations:
 *   - Shallow coordinate copy
 *   - Finite-value guard (consistent with parser contract)
 *
 * NOT allowed:
 *   - 0.005 grouping/binning
 *   - Arbitrary binning
 *   - Display decimation
 *   - Smoothing / interpolation / baseline correction
 *   - Scientific parameter changes
 */
export function prepareCanonicalForProcessing(
  input: ProcessingInputPreparationInput
): ProcessingInputPreparationResult {
  const { technique, rawPoints, fidelity } = input;

  // Finite-value guard: filter non-finite coordinates (consistent with parser contract).
  // This creates a new array — canonical rawPoints are never mutated.
  const finitePoints: UploadedSignalPoint[] = [];
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
      finitePoints.push({ x: p.x, y: p.y });
    }
  }

  // Technique-specific orientation preparation:
  //
  // XRD:   Runner sorts internally (sortPoints). No external sort needed.
  // XPS:   Preserve canonical acquisition order. Runner handles either direction.
  // FTIR:  Preserve canonical acquisition order. Runner handles either direction.
  // Raman: Preserve canonical acquisition order. Runner handles either direction.
  //
  // For ALL techniques: no 0.005 binning, no display decimation.
  // The canonical acquisition order is preserved for all techniques.

  let preparationApplied: string;

  switch (technique) {
    case 'XRD':
      // XRD runner sorts internally — no external orientation needed.
      preparationApplied = 'finite-guard (XRD runner sorts internally)';
      break;
    case 'XPS':
      // XPS runner accepts either direction — preserve canonical order.
      preparationApplied = 'finite-guard (XPS canonical order preserved)';
      break;
    case 'FTIR':
      // FTIR runner accepts either direction — preserve canonical order.
      preparationApplied = 'finite-guard (FTIR canonical order preserved)';
      break;
    case 'Raman':
      // Raman runner accepts either direction — preserve canonical order.
      preparationApplied = 'finite-guard (Raman canonical order preserved)';
      break;
    default:
      // Unknown technique — preserve canonical order, no processing expected.
      preparationApplied = 'finite-guard (unknown technique, canonical order preserved)';
      break;
  }

  if (fidelity === 'LEGACY_COMPACTED') {
    preparationApplied += ' [LEGACY_COMPACTED: IDB coordinates at available resolution]';
  }

  return {
    points: finitePoints,
    technique,
    fidelity,
    pointCount: finitePoints.length,
    preparationApplied,
  };
}
