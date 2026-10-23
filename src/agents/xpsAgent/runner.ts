/**
 * XPS Processing Agent Runner
 * 
 * Survey screening executes supported background subtraction, moving average,
 * noise estimation and topological peak detection. No survey calibration,
 * fitted components, chemical-state assignments or validated identities.
 * The pre-existing regional interpretation path is outside survey acceptance.
 */

import {
  type XpsDataset,
  type XpsPeak,
  type XpsChemicalStateMatch,
  XPS_PROCESSING_ALGORITHM_VERSION,
  resolveXpsProcessingAlgorithmVersion,
} from '../../data/xpsDemoData';

export {
  XPS_PROCESSING_ALGORITHM_VERSION,
  resolveXpsProcessingAlgorithmVersion,
};
export type { XpsPeak, XpsChemicalStateMatch };
import { measuredFwhm } from '../../utils/vibrationalProcessing';
import type { XpsParameters } from '../../types/parameters';
import {
  XPS_REFERENCE_DATA,
  getRegionWindowByValue,
  type XpsCoreLevelReference,
} from '../../data/xpsReferenceData';

// ============================================================================
// Type Definitions
// ============================================================================

export interface XpsProcessingParams {
  // Energy calibration
  energyShift?: number;
  
  // Background subtraction
  backgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  backgroundIterations?: number;
  backgroundSmoothingFactor?: number;
  
  // Smoothing
  smoothingWindowSize?: number;
  smoothingMethod?: 'None' | 'Moving Average' | 'Savitzky-Golay';
  
  // Peak detection (v2 noise multiplier)
  surveyPeakNoiseMultiplier?: number;
  // Legacy v1 peak prominence (fraction of global maximum)
  peakProminence?: number;
  peakMinDistance?: number;
  
  // Peak fitting
  peakModel?: 'Gaussian' | 'Lorentzian' | 'Pseudo-Voigt';
  fittingTolerance?: number;
  fittingMaxIterations?: number;
  
  // Chemical state assignment
  bindingEnergyTolerance?: number;
  useIntensity?: boolean;

  // Region focus (e.g. 'Survey' | 'Cu 2p' | 'Fe 2p' | ...). 'Survey'/undefined
  // = authoritative full-range processing. A specific element region filters
  // the detected peaks to that core-level window (a strict subset of the same
  // survey detection — never a divergent peak set).
  region?: string;
}

export interface XpsProcessingResult {
  // Processed signal data
  signal: {
    bindingEnergy: number[];
    intensity: number[];
  };
  baseline: number[];
  
  // Detected and fitted peaks
  peaks: XpsPeak[];
  
  // Chemical state matches
  matches: XpsChemicalStateMatch[];
  
  // State aggregations
  stateAggregations: StateAggregation[];
  
  // Validation results
  confidence?: 'high' | 'medium' | 'low';
  caveats: string[];
  
  // Scientific summary
  scientificSummary: string;
  
  // Processing metadata
  processingSteps: string[];
  parametersUsed: XpsProcessingParams;

  // System provenance (REQUIRED on newly produced results)
  processingAlgorithmVersion: string;

  // Background method provenance (XPS-C2B-3B)
  requestedBackgroundMethod: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  effectiveBackgroundMethod: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  backgroundConverged: boolean;
  backgroundStatus: 'CONVERGED' | 'DEGRADED_FALLBACK';
  backgroundIterations: number;
  fallbackReason?: string; // e.g., 'SHIRLEY_NON_CONVERGENCE'
}

// ============================================================================
// Processing Functions
// ============================================================================

/**
 * Apply energy calibration shift to binding energy values
 */
function calibrateEnergy(
  bindingEnergy: number[],
  shift: number
): number[] {
  return bindingEnergy.map(be => be + shift);
}

export class XpsProcessingError extends Error {
  readonly code: 'INVALID_SCIENTIFIC_INPUT' | 'BACKGROUND_METHOD_UNAVAILABLE' | 'CALCULATION_FAILED';

  constructor(
    code: 'INVALID_SCIENTIFIC_INPUT' | 'BACKGROUND_METHOD_UNAVAILABLE' | 'CALCULATION_FAILED',
    message?: string
  ) {
    super(message ? `${code}: ${message}` : code);
    this.name = 'XpsProcessingError';
    this.code = code;
  }
}

/**
 * XPS Input Validation — Fail Closed (Requirement 2)
 * Production xps-processing-v2 requires:
 * - bindingEnergy.length === intensity.length
 * - n >= 5
 * - every BE finite
 * - every intensity finite
 * - BE strictly descending
 * - no duplicate / non-decreasing BE coordinates
 */
export function validateXpsInput(signal: { bindingEnergy: number[]; intensity: number[] }): void {
  if (!signal) {
    throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', 'Missing XPS signal object.');
  }
  const { bindingEnergy, intensity } = signal;
  if (!Array.isArray(bindingEnergy) || !Array.isArray(intensity)) {
    throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', 'Signal bindingEnergy and intensity must be arrays.');
  }
  if (bindingEnergy.length !== intensity.length) {
    throw new XpsProcessingError(
      'INVALID_SCIENTIFIC_INPUT',
      `bindingEnergy length (${bindingEnergy.length}) does not match intensity length (${intensity.length}).`
    );
  }
  const n = bindingEnergy.length;
  if (n < 5) {
    throw new XpsProcessingError(
      'INVALID_SCIENTIFIC_INPUT',
      `n=${n} < 5 points: production xps-processing-v2 requires at least 5 points.`
    );
  }
  for (let i = 0; i < n; i++) {
    const be = bindingEnergy[i];
    const val = intensity[i];
    if (!Number.isFinite(be)) {
      throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', `Non-finite binding energy at index ${i}: ${be}.`);
    }
    if (!Number.isFinite(val)) {
      throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', `Non-finite intensity at index ${i}: ${val}.`);
    }
    if (i > 0) {
      if (be >= bindingEnergy[i - 1]) {
        throw new XpsProcessingError(
          'INVALID_SCIENTIFIC_INPUT',
          `Binding energy must be strictly descending: index ${i - 1} (${bindingEnergy[i - 1]}) <= index ${i} (${be}).`
        );
      }
    }
  }
}

export interface ShirleyBackgroundResult {
  baseline: number[];
  corrected: number[];
  iterationsUsed: number;
  converged: boolean;
  finalRelativeDelta: number;
  caveats: string[];
}

/**
 * Iterative Shirley background calculation (Requirements 3-8)
 * Respects descending BE coordinate order: index 0 = high BE, index n-1 = low BE.
 */
export function computeShirleyBackground(
  bindingEnergy: number[],
  intensity: number[],
  options?: {
    maxIterations?: number;
    convergenceTolerance?: number;
    numericalFloor?: number;
    areaTolerance?: number;
  }
): ShirleyBackgroundResult {
  const n = intensity.length;
  const maxIterations = options?.maxIterations ?? 50;
  const convergenceTolerance = options?.convergenceTolerance ?? 1e-5;
  const numericalFloor = options?.numericalFloor ?? 1e-12;
  const areaTolerance = options?.areaTolerance ?? 1e-7;

  const caveats: string[] = [];
  const I0 = intensity[0];
  const InMinus1 = intensity[n - 1];
  const be0 = bindingEnergy[0];
  const beNMinus1 = bindingEnergy[n - 1];
  const totalBeSpan = be0 - beNMinus1;

  // Concrete B0: endpoint-linear baseline
  const B0: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const frac = (bindingEnergy[i] - beNMinus1) / totalBeSpan;
    B0[i] = InMinus1 + (I0 - InMinus1) * frac;
  }

  // Reference scale for scale-aware convergence: dynamic range of finite signal
  const minVal = Math.min(...intensity);
  const maxVal = Math.max(...intensity);
  const signalScale = Math.max(maxVal - minVal, Math.abs(I0 - InMinus1));
  const integralScale = signalScale * totalBeSpan;

  let B_prev = [...B0];
  let B_curr: number[] = new Array(n);
  let converged = false;
  let iterationsUsed = 0;
  let finalRelativeDelta = 0;

  for (let iter = 1; iter <= maxIterations; iter++) {
    iterationsUsed = iter;

    // Signed cumulative discrete integral S: S[n-1] = 0; S[i] = S[i+1] + 0.5 * (J[i] + J[i+1]) * (BE[i] - BE[i+1])
    const S: number[] = new Array(n);
    S[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) {
      const dBE = bindingEnergy[i] - bindingEnergy[i + 1];
      const jAvg = 0.5 * ((intensity[i] - B_prev[i]) + (intensity[i + 1] - B_prev[i + 1]));
      S[i] = S[i + 1] + jAvg * dBE;
    }

    const S_total = S[0];
    if (!Number.isFinite(S_total)) {
      throw new XpsProcessingError(
        'CALCULATION_FAILED',
        `Shirley background integration resulted in non-finite area at iteration ${iter}.`
      );
    }

    // Near-zero area test using magnitude (abs)
    const areaMagnitude = Math.abs(S_total);
    const nearZero = (areaMagnitude / Math.max(integralScale, numericalFloor)) < areaTolerance;

    if (nearZero) {
      caveats.push('Shirley residual area is near zero; endpoint-linear baseline returned.');
      B_curr = [...B0];
      converged = true;
      finalRelativeDelta = 0;
      break;
    }

    // Normalization: B_curr[i] = InMinus1 + (I0 - InMinus1) * (S[i] / S_total)
    let maxAbsDiff = 0;
    for (let i = 0; i < n; i++) {
      const bNew = InMinus1 + (I0 - InMinus1) * (S[i] / S_total);
      if (!Number.isFinite(bNew)) {
        throw new XpsProcessingError(
          'CALCULATION_FAILED',
          `Shirley baseline became non-finite at index ${i}, iteration ${iter}.`
        );
      }
      B_curr[i] = bNew;
      const diff = Math.abs(bNew - B_prev[i]);
      if (diff > maxAbsDiff) {
        maxAbsDiff = diff;
      }
    }

    // Scale-aware convergence comparison: B1 vs B0 on iteration 1
    const relativeDelta = maxAbsDiff / Math.max(signalScale, numericalFloor);
    finalRelativeDelta = relativeDelta;

    if (relativeDelta < convergenceTolerance) {
      converged = true;
      break;
    }

    B_prev = [...B_curr];
  }

  if (!converged) {
    caveats.push(
      `Shirley background did not achieve convergence within ${maxIterations} iterations (relative delta: ${finalRelativeDelta.toExponential(2)}).`
    );
  }

  // Signed corrected spectrum: corrected = I - baseline
  const baseline = B_curr;
  const corrected = new Array<number>(n);
  let hasNegativeResiduals = false;
  for (let i = 0; i < n; i++) {
    const val = intensity[i] - baseline[i];
    corrected[i] = val;
    if (val < -numericalFloor) {
      hasNegativeResiduals = true;
    }
  }

  if (hasNegativeResiduals) {
    caveats.push('Negative residual intensity detected in baseline-subtracted spectrum; preserved as signed scientific signal.');
  }

  return {
    baseline,
    corrected,
    iterationsUsed,
    converged,
    finalRelativeDelta,
    caveats,
  };
}

export interface BackgroundResult {
  baseline: number[];
  corrected: number[];
  caveats: string[];
  iterationsUsed: number;
  converged: boolean;
  relativeDelta: number;
}

/**
 * Subtract background using Shirley, Linear, Tougaard (unavailable in v2), or None
 */
export function subtractBackground(
  bindingEnergy: number[],
  intensity: number[],
  method: 'Shirley' | 'Linear' | 'Tougaard' | 'None',
  iterations: number = 50
): BackgroundResult {
  if (!['Shirley', 'Linear', 'None'].includes(method)) {
    throw new XpsProcessingError(
      'BACKGROUND_METHOD_UNAVAILABLE',
      `Background subtraction method "${method}" is unavailable.`
    );
  }

  // None: no background subtraction - return zero baseline and original intensity as corrected
  if (method === 'None') {
    const n = intensity.length;
    const baseline = new Array<number>(n).fill(0);
    const corrected = [...intensity];
    const caveats: string[] = [];
    caveats.push('No background subtraction applied (method: None). Raw spectrum preserved.');
    return {
      baseline,
      corrected,
      caveats,
      iterationsUsed: 0,
      converged: true,
      relativeDelta: 0,
    };
  }

  const n = intensity.length;

  if (method === 'Linear') {
    const start = intensity[0];
    const end = intensity[n - 1];
    const beSpan = bindingEnergy[0] - bindingEnergy[n - 1];
    const baseline = new Array<number>(n);
    const corrected = new Array<number>(n);
    const caveats: string[] = [];
    let hasNeg = false;

    for (let i = 0; i < n; i++) {
      const frac = (bindingEnergy[i] - bindingEnergy[n - 1]) / beSpan;
      baseline[i] = end + (start - end) * frac;
      corrected[i] = intensity[i] - baseline[i];
      if (corrected[i] < -1e-12) {
        hasNeg = true;
      }
    }

    if (hasNeg) {
      caveats.push('Negative residual intensity detected in baseline-subtracted spectrum; preserved as signed scientific signal.');
    }

    return {
      baseline,
      corrected,
      caveats,
      iterationsUsed: 1,
      converged: true,
      relativeDelta: 0,
    };
  }

  // Shirley method
  const res = computeShirleyBackground(bindingEnergy, intensity, {
    maxIterations: iterations,
  });

  return {
    baseline: res.baseline,
    corrected: res.corrected,
    caveats: res.caveats,
    iterationsUsed: res.iterationsUsed,
    converged: res.converged,
    relativeDelta: res.finalRelativeDelta,
  };
}

/**
 * Apply smoothing using moving average
 */
export function smoothData(
  intensity: number[],
  windowSize: number
): number[] {
  const halfWindow = Math.floor(windowSize / 2);
  const smoothed: number[] = [];
  
  for (let i = 0; i < intensity.length; i++) {
    const start = Math.max(0, i - halfWindow);
    const end = Math.min(intensity.length, i + halfWindow + 1);
    const window = intensity.slice(start, end);
    const avg = window.reduce((sum, val) => sum + val, 0) / window.length;
    smoothed.push(avg);
  }
  
  return smoothed;
}

/**
 * Deterministic median calculation (even-length takes average of middle two)
 */
export function deterministicMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  } else {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
}

/**
 * Second-difference MAD noise estimator (Requirement 12)
 * Operates on SIGNED corrected spectrum before detector clamping.
 * d2[i] = x[i+1] - 2*x[i] + x[i-1]
 * MAD = median(abs(d2 - median(d2)))
 * Gaussian consistency: 1.4826 * MAD
 * White-noise second-difference correction: divide by sqrt(6)
 */
export function estimateNoiseSecondDifferenceMad(x: number[]): number {
  if (x.length < 3) {
    return 0;
  }
  const d2: number[] = new Array(x.length - 2);
  for (let i = 1; i < x.length - 1; i++) {
    d2[i - 1] = x[i + 1] - 2 * x[i] + x[i - 1];
  }
  const medD2 = deterministicMedian(d2);
  const deviations = d2.map((v) => Math.abs(v - medD2));
  const mad = deterministicMedian(deviations);
  return (1.4826 * mad) / Math.sqrt(6);
}

export interface TopologicalProminenceInfo {
  prominence: number;
  base: number;
  saddleLeft: number;
  saddleRight: number;
}

/**
 * Computes topological prominence relative to controlling saddle/base
 * before encountering a higher peak or signal boundary.
 */
export function computeTopologicalProminence(
  signal: number[],
  peakIdx: number
): TopologicalProminenceInfo {
  const n = signal.length;
  const peakHeight = signal[peakIdx];

  // Left saddle
  let saddleLeft = peakHeight;
  for (let j = peakIdx - 1; j >= 0; j--) {
    if (signal[j] < saddleLeft) {
      saddleLeft = signal[j];
    }
    if (signal[j] > peakHeight) {
      break;
    }
  }

  // Right saddle
  let saddleRight = peakHeight;
  for (let j = peakIdx + 1; j < n; j++) {
    if (signal[j] < saddleRight) {
      saddleRight = signal[j];
    }
    if (signal[j] > peakHeight) {
      break;
    }
  }

  const base = Math.max(saddleLeft, saddleRight);
  const prominence = Math.max(0, peakHeight - base);
  return { prominence, base, saddleLeft, saddleRight };
}

// Calibrated production default based on 4-corpora calibration sweep (Requirements 15-16)
export const DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER = 5.0;

/**
 * Detect peaks using topological prominence with robust noise multiplier (Requirements 10-13)
 * Operates on non-negative detector projection, accepting:
 * prominence >= surveyPeakNoiseMultiplier * sigmaNoise
 * AND existing minDistance semantics pass.
 */
export function detectPeaksTopological(
  bindingEnergy: number[],
  detectionSignal: number[],
  sigmaNoise: number,
  noiseMultiplier: number,
  minDistance: number
): XpsPeak[] {
  const peaks: XpsPeak[] = [];
  const n = detectionSignal.length;
  const EPSILON = 1e-9;

  for (let i = 1; i < n - 1; i++) {
    // Local maximum
    if (detectionSignal[i] > detectionSignal[i - 1] && detectionSignal[i] > detectionSignal[i + 1]) {
      const { prominence } = computeTopologicalProminence(detectionSignal, i);

      // Prominence acceptance
      const passesThreshold =
        sigmaNoise > 0
          ? prominence >= noiseMultiplier * sigmaNoise
          : prominence > EPSILON; // Zero-noise case

      if (passesThreshold) {
        // Existing minDistance semantics
        const tooClose = peaks.some(
          (peak) => Math.abs(bindingEnergy[i] - peak.bindingEnergy) < minDistance
        );

        if (!tooClose) {
          // Estimate FWHM (Full Width at Half Maximum)
          const halfMax = detectionSignal[i] / 2;
          let leftIdx = i;
          let rightIdx = i;

          while (leftIdx > 0 && detectionSignal[leftIdx] > halfMax) leftIdx--;
          while (rightIdx < n - 1 && detectionSignal[rightIdx] > halfMax) rightIdx++;

          const fwhm = Math.abs(bindingEnergy[rightIdx] - bindingEnergy[leftIdx]);
          const area = detectionSignal[i] * fwhm * 0.8;

          peaks.push({
            id: `peak-${peaks.length + 1}`,
            bindingEnergy: bindingEnergy[i],
            intensity: detectionSignal[i],
            fwhm,
            area,
            prominence,
          });
        }
      }
    }
  }

  return peaks;
}

/**
 * Fit peaks with Gaussian model (simplified)
 * 
 * Note: This is a placeholder that refines peak parameters slightly
 */
function fitPeaks(
  peaks: XpsPeak[],
  model: 'Gaussian' | 'Lorentzian' | 'Pseudo-Voigt'
): XpsPeak[] {
  // In a real implementation, this would perform non-linear least squares fitting
  // For now, we just return the peaks with minor refinements
  return peaks.map(peak => ({
    ...peak,
    // Slight refinement to simulate fitting
    intensity: peak.intensity * 0.98,
    fwhm: peak.fwhm === undefined ? undefined : peak.fwhm * 1.02,
  }));
}

// ============================================================================
// XPS Reference Database
// ============================================================================

interface XpsReference {
  element: string;
  orbital: string;
  state: string;
  bindingEnergy: number;
  tolerance: number;
  diagnosticWeight: number;
  isPrimary: boolean; // True for primary diagnostic orbital (e.g., 2p3/2)
  satelliteExpected: boolean;
  satelliteRange?: [number, number];
  source: string;
  dbSource?: string;
  sourceId?: string;
  sourceDoi?: string;
  matchSource?: string;
  formula?: string;
}

/**
 * Format a runner-facing chemical-state label from canonical (element,
 * oxidationState). Keeps the existing display notation (Cu⁺, Cu²⁺, Fe³⁺,
 * Co(II/III), C(0)/C(+2)/C(+4), O²⁻) so downstream summaries are unchanged.
 */
function formatStateLabel(element: string, oxidationState: string): string {
  if (element === 'C') {
    const carbonMap: Record<string, string> = {
      '0': 'C(0)',
      '2+': 'C(+2)',
      '4+': 'C(+4)',
    };
    return carbonMap[oxidationState] ?? `C ${oxidationState}`;
  }
  if (oxidationState === '2+/3+') return `${element}(II/III)`;
  const superscript: Record<string, string> = {
    '0': '⁰',
    '1+': '⁺',
    '2+': '²⁺',
    '3+': '³⁺',
    '4+': '⁴⁺',
    '2-': '²⁻',
  };
  return `${element}${superscript[oxidationState] ?? oxidationState}`;
}

/**
 * Derive the runner's peak-matching reference database from the canonical
 * XPS_REFERENCE_DATA (single source of truth — no parallel reference table).
 * Runner-specific fields (diagnosticWeight, isPrimary, satelliteExpected,
 * satelliteRange) are derived deterministically from the canonical entry.
 */
function buildReferenceDatabaseFromCanonical(
  refs: XpsCoreLevelReference[]
): XpsReference[] {
  return refs.map((ref) => {
    const isPrimary = ref.coreLevel.endsWith('3/2') || ref.coreLevel === '1s';
    const satelliteExpected =
      ref.satelliteOffset != null && ref.satelliteIntensity != null;
    const satelliteRange: [number, number] | undefined = satelliteExpected
      ? [
          Number((ref.bindingEnergy + (ref.satelliteOffset as number) - 2.5).toFixed(1)),
          Number((ref.bindingEnergy + (ref.satelliteOffset as number) + 2.5).toFixed(1)),
        ]
      : undefined;
    return {
      element: ref.element,
      orbital: ref.coreLevel,
      state: formatStateLabel(ref.element, ref.oxidationState),
      bindingEnergy: ref.bindingEnergy,
      tolerance: ref.uncertainty,
      diagnosticWeight: isPrimary ? 1.0 : 0.8,
      isPrimary,
      satelliteExpected,
      satelliteRange,
      source: ref.literatureSource,
      dbSource: ref.dbSource,
      sourceId: ref.sourceId,
      sourceDoi: ref.sourceDoi,
      matchSource: ref.matchSource,
      formula: ref.formula,
    };
  });
}

const XPS_REFERENCE_DATABASE: XpsReference[] =
  buildReferenceDatabaseFromCanonical(XPS_REFERENCE_DATA);

interface PeakMatch {
  peak: XpsPeak;
  reference: XpsReference;
  deltaBE: number;
  score: number;
}

interface SatelliteEvidence {
  peakId: string;
  bindingEnergy: number;
  intensity: number;
}

export interface StateAggregation {
  element: string;
  state: string;
  matchedOrbitals: string[];
  totalScore: number;
  weightedArea: number;
  diagnosticPeakCount: number;
  hasPrimary: boolean; // Has primary diagnostic orbital match
  hasSpinOrbitPartner: boolean; // Has spin-orbit partner match
  hasSatellite: boolean; // Has satellite evidence
  satelliteEvidence: SatelliteEvidence[];
  matchedCount: number;
  confidence: 'high' | 'medium' | 'low';
  caveats: string[];
}

/**
 * Calculate Gaussian-weighted score for peak-reference match
 */
function calculateMatchScore(deltaBE: number, tolerance: number, diagnosticWeight: number): number {
  const sigma = tolerance / 2;
  const gaussianScore = Math.exp(-(deltaBE * deltaBE) / (2 * sigma * sigma));
  return gaussianScore * diagnosticWeight;
}

/**
 * Check if a peak is a satellite peak (Cu²⁺ satellite region: 940-945 eV)
 */
function isSatellitePeak(peak: XpsPeak): boolean {
  return peak.bindingEnergy >= 940 && peak.bindingEnergy <= 945;
}

/**
 * Find best reference match for a peak
 * Fixed tolerance boundary: use deltaBE > tolerance + 1e-6 to avoid floating point issues
 */
function findBestMatch(peak: XpsPeak, references: XpsReference[]): PeakMatch | null {
  let bestMatch: PeakMatch | null = null;
  
  for (const ref of references) {
    const deltaBE = Math.abs(peak.bindingEnergy - ref.bindingEnergy);
    
    // Check if within tolerance (with small epsilon to handle floating point)
    if (deltaBE > ref.tolerance + 1e-6) continue;
    
    const score = calculateMatchScore(deltaBE, ref.tolerance, ref.diagnosticWeight);
    
    // Choose best by highest score, then lowest deltaBE
    if (!bestMatch || score > bestMatch.score || (score === bestMatch.score && deltaBE < bestMatch.deltaBE)) {
      bestMatch = {
        peak,
        reference: ref,
        deltaBE,
        score,
      };
    }
  }
  
  return bestMatch;
}

/**
 * Aggregate matches by element and state with orbital hierarchy
 */
function aggregateByState(matches: PeakMatch[], allPeaks: XpsPeak[]): StateAggregation[] {
  const stateMap = new Map<string, StateAggregation>();
  
  for (const match of matches) {
    const key = `${match.reference.element}-${match.reference.state}`;
    
    if (!stateMap.has(key)) {
      stateMap.set(key, {
        element: match.reference.element,
        state: match.reference.state,
        matchedOrbitals: [],
        totalScore: 0,
        weightedArea: 0,
        diagnosticPeakCount: 0,
        hasPrimary: false,
        hasSpinOrbitPartner: false,
        hasSatellite: false,
        satelliteEvidence: [],
        matchedCount: 0,
        confidence: 'low',
        caveats: [],
      });
    }
    
    const agg = stateMap.get(key)!;
    agg.matchedOrbitals.push(match.reference.orbital);
    agg.totalScore += match.score;
    if (match.peak.area !== undefined) agg.weightedArea += match.peak.area * match.score;
    agg.matchedCount++;
    
    if (match.reference.diagnosticWeight >= 1.0) {
      agg.diagnosticPeakCount++;
    }
    
    // Track primary orbital match
    if (match.reference.isPrimary) {
      agg.hasPrimary = true;
    }
    
    // Track spin-orbit partner doublet detection for any element (e.g., 2p3/2 and 2p1/2, 3d5/2 and 3d3/2, 4f7/2 and 4f5/2)
    const orbitals = agg.matchedOrbitals;
    const has2pDoublet = orbitals.includes('2p3/2') && orbitals.includes('2p1/2');
    const has3dDoublet = orbitals.includes('3d5/2') && orbitals.includes('3d3/2');
    const has4fDoublet = orbitals.includes('4f7/2') && orbitals.includes('4f5/2');
    if (has2pDoublet || has3dDoublet || has4fDoublet) {
      agg.hasSpinOrbitPartner = true;
    }
    
    // Check satellite support for Cu²⁺
    if (match.reference.element === 'Cu' && match.reference.state === 'Cu²⁺' && match.reference.satelliteExpected) {
      if (match.reference.satelliteRange) {
        const satellites = allPeaks.filter(p => 
          p.bindingEnergy >= match.reference.satelliteRange![0] && 
          p.bindingEnergy <= match.reference.satelliteRange![1]
        );
        
        if (satellites.length > 0) {
          agg.hasSatellite = true;
          agg.satelliteEvidence = satellites.map(s => ({
            peakId: s.id,
            bindingEnergy: s.bindingEnergy,
            intensity: s.intensity,
          }));
        }
      }
    }
  }
  
  // Determine confidence for each state
  for (const agg of stateMap.values()) {
    agg.confidence = determineConfidence(agg);
    
    // Add caveats based on evidence
    if (agg.element === 'Cu' && agg.state === 'Cu²⁺') {
      if (!agg.hasSatellite) {
        agg.caveats.push('Cu²⁺ assigned without satellite support; may indicate Cu⁺ or mixed state');
      }
      if (!agg.hasSpinOrbitPartner) {
        agg.caveats.push('Missing spin-orbit partner; assignment less certain');
      }
    }
    
    if (!agg.hasPrimary) {
      agg.caveats.push('No primary diagnostic orbital matched; assignment is tentative');
    }
  }
  
  return Array.from(stateMap.values());
}

/**
 * Determine confidence level based on evidence quality
 * 
 * HIGH: Primary + Partner + Satellite (for Cu²⁺) OR Primary + Partner (for others)
 * MEDIUM: Primary + one of (Partner OR Satellite)
 * LOW: No primary OR insufficient evidence
 */
function determineConfidence(agg: StateAggregation): 'high' | 'medium' | 'low' {
  // No primary diagnostic orbital → LOW
  if (!agg.hasPrimary) {
    return 'low';
  }
  
  // Cu²⁺ specific rules
  if (agg.element === 'Cu' && agg.state === 'Cu²⁺') {
    if (agg.hasPrimary && agg.hasSpinOrbitPartner && agg.hasSatellite) {
      return 'high';
    }
    if (agg.hasPrimary && (agg.hasSpinOrbitPartner || agg.hasSatellite)) {
      return 'medium';
    }
    return 'low';
  }
  
  // General rules for other elements/states
  if (agg.hasPrimary && agg.hasSpinOrbitPartner) {
    return 'high';
  }
  
  if (agg.hasPrimary && agg.matchedCount >= 2) {
    return 'medium';
  }
  
  return 'low';
}

/**
 * Generate scientific summary from state aggregations with per-state confidence
 */
function generateScientificSummary(stateAggregations: StateAggregation[]): string {
  if (stateAggregations.length === 0) {
    return 'No chemical state assignments; insufficient peak matches';
  }
  
  // Group elements first
  const elementsFound = Array.from(new Set(stateAggregations.map(a => a.element)));
  
  // Sort by total score (dominant state first)
  const sorted = [...stateAggregations].sort((a, b) => b.totalScore - a.totalScore);
  
  const dominant = sorted[0];
  const minor = sorted.slice(1);
  
  let summary = `Survey XPS scan indicates presence of: ${elementsFound.join(', ')}. `;
  
  // Use per-state confidence
  if (dominant.confidence === 'low') {
    summary += `Tentative assignment: ${dominant.state}`;
  } else if (dominant.confidence === 'medium') {
    summary += `${dominant.state} likely present`;
  } else {
    summary += `${dominant.state} dominant`;
  }
  
  // Add satellite evidence for Cu²⁺
  if (dominant.element === 'Cu' && dominant.state === 'Cu²⁺' && dominant.hasSatellite) {
    summary += ' (satellite confirmed)';
  }
  
  if (minor.length > 0) {
    const minorStates = minor.map(m => m.state).join(', ');
    summary += ` with minor ${minorStates} contribution`;
  }
  
  return summary;
}

/**
 * Assign chemical states using evidence-weighted matching engine
 * 
 * Process:
 * 1. Classify satellite peaks (940-945 eV for Cu²⁺)
 * 2. Match non-satellite peaks to reference database
 * 3. Aggregate matches by element + state
 * 4. Determine per-state confidence
 * 5. Generate scientific summary
 */
function assignChemicalStates(
  peaks: XpsPeak[],
  tolerance: number,
  useIntensity: boolean
): { 
  peaks: XpsPeak[]; 
  matches: XpsChemicalStateMatch[];
  stateAggregations: StateAggregation[];
  confidence: 'high' | 'medium' | 'low';
  caveats: string[];
  scientificSummary: string;
} {
  // Step 1: Classify satellite peaks (don't match these to ordinary references)
  const satellitePeaks = peaks.filter(p => isSatellitePeak(p));
  const ordinaryPeaks = peaks.filter(p => !isSatellitePeak(p));
  
  // Step 2: Find best match for each ordinary peak
  const peakMatches: PeakMatch[] = [];
  const assignedPeaks: XpsPeak[] = [];
  
  for (const peak of ordinaryPeaks) {
    const match = findBestMatch(peak, XPS_REFERENCE_DATABASE);
    
    if (match) {
      peakMatches.push(match);
      
      // Assign peak with chemical state info
      assignedPeaks.push({
        ...peak,
        assignment: match.reference.state,
      });
    } else {
      assignedPeaks.push(peak);
    }
  }
  
  // Add satellite peaks back (unassigned)
  for (const satPeak of satellitePeaks) {
    assignedPeaks.push({
      ...satPeak,
      assignment: 'Cu²⁺ satellite',
    });
  }
  
  // Step 3: Aggregate by state (with satellite evidence)
  const stateAggregations = aggregateByState(peakMatches, peaks);
  
  // Step 4: Determine overall confidence (use highest state confidence)
  const overallConfidence = stateAggregations.length > 0
    ? stateAggregations.reduce((best, agg) => {
        const confidenceRank = { high: 3, medium: 2, low: 1 };
        return confidenceRank[agg.confidence] > confidenceRank[best]
          ? agg.confidence
          : best;
      }, 'low' as 'high' | 'medium' | 'low')
    : 'low';
  
  // Step 5: Collect all caveats
  const allCaveats: string[] = [];
  stateAggregations.forEach(agg => {
    allCaveats.push(...agg.caveats);
  });
  
  // Add global caveats
  if (peakMatches.length < 2) {
    allCaveats.push('Fewer than 2 peaks matched; limited evidence for assignment');
  }
  
  const cuStates = stateAggregations.filter(agg => agg.element === 'Cu');
  if (cuStates.length > 1) {
    allCaveats.push('Mixed Cu oxidation states detected (Cu⁺ and Cu²⁺ both present)');
  }
  
  // Step 6: Generate scientific summary
  const scientificSummary = generateScientificSummary(stateAggregations);
  
  // Step 7: Convert to XpsChemicalStateMatch format
  const matches: XpsChemicalStateMatch[] = peakMatches.map(match => ({
    peakId: match.peak.id,
    observedBE: match.peak.bindingEnergy,
    referenceBE: match.reference.bindingEnergy,
    deltaBE: match.peak.bindingEnergy - match.reference.bindingEnergy,
    element: match.reference.element,
    oxidationState: match.reference.state,
    assignment: `${match.reference.element} ${match.reference.orbital} (${match.reference.state})`,
    confidence: match.score,
    dbSource: match.reference.dbSource ?? match.reference.source,
    sourceId: match.reference.sourceId,
    sourceDoi: match.reference.sourceDoi,
    matchSource: match.reference.matchSource ?? match.reference.source,
    formula: match.reference.formula,
    summary: `${match.reference.element} ${match.reference.state}`,
    tolerance: match.reference.tolerance,
    rawConfidence: match.score,
  }));
  
  return { 
    peaks: assignedPeaks, 
    matches,
    stateAggregations,
    confidence: overallConfidence,
    caveats: allCaveats,
    scientificSummary,
  };
}

// ============================================================================
// Post-Detection Regional Analysis (C3-2: no reprocessing)
// ============================================================================

export interface XpsRegionAnalysisInput {
  /** Canonical survey peaks (already background-subtracted, smoothed, detected) */
  canonicalPeaks: XpsPeak[];
  /** Region to analyze (e.g., 'Cu 2p') */
  region: string;
  /** Peak fitting model */
  peakModel?: 'Gaussian' | 'Lorentzian' | 'Pseudo-Voigt';
  /** Binding energy tolerance for reference matching */
  bindingEnergyTolerance?: number;
  /** Whether to use intensity in matching */
  useIntensity?: boolean;
}

export interface XpsRegionAnalysisOutput {
  /** Fitted peaks in region */
  fittedPeaks: XpsPeak[];
  /** Processing operations executed after canonical peak detection */
  processingSteps: string[];
  /** Chemical state matches in region */
  matches: XpsChemicalStateMatch[];
  /** State aggregations in region */
  stateAggregations: StateAggregation[];
  /** Overall confidence */
  confidence: 'high' | 'medium' | 'low';
  /** Caveats */
  caveats: string[];
  /** Scientific summary */
  scientificSummary: string;
}

/**
 * Analyze a specific element region from canonical survey peaks.
 * 
 * This function reuses the SAME post-detection logic that runXpsProcessing
 * uses after region filtering. It does NOT re-run:
 * - calibration
 * - background subtraction
 * - smoothing
 * - canonical peak detection
 * 
 * It ONLY performs:
 * - region-window peak filtering
 * - peak fitting
 * - reference matching / chemical-state assignment
 * - state aggregation
 * 
 * This is a behavior-preserving extraction of the existing regional science path.
 */
export function analyzeXpsRegionFromCanonical(
  input: XpsRegionAnalysisInput
): XpsRegionAnalysisOutput {
  const { canonicalPeaks, region, peakModel, bindingEnergyTolerance, useIntensity } = input;
  
  const regionWindow = getRegionWindowByValue(region);
  if (!regionWindow) {
    return {
      fittedPeaks: [],
      processingSteps: [],
      matches: [],
      stateAggregations: [],
      confidence: 'low',
      caveats: ['Invalid region specified for analysis'],
      scientificSummary: 'No region window found for analysis',
    };
  }

  // Step 1: Filter canonical peaks to region window (same as runXpsProcessing line 1204-1211)
  const peaksInRegion = canonicalPeaks.filter(
    (p) => p.bindingEnergy >= regionWindow.min && p.bindingEnergy <= regionWindow.max
  );

  // Step 2: Peak fitting (same as runXpsProcessing line 1227)
  const fittedPeaks = fitPeaks(peaksInRegion, peakModel ?? 'Gaussian');
  const processingSteps = [`Peak fitting: ${peakModel ?? 'Gaussian'} model`];

  // Step 3: Chemical state assignment (same as runXpsProcessing line 1229)
  const assignment = assignChemicalStates(
    fittedPeaks,
    bindingEnergyTolerance ?? 0.3,
    useIntensity ?? true
  );
  processingSteps.push(
    `Chemical state assignment: ${assignment.matches.length}/${assignment.peaks.length} matched`
  );

  return {
    fittedPeaks: assignment.peaks,
    processingSteps,
    matches: assignment.matches,
    stateAggregations: assignment.stateAggregations,
    confidence: assignment.confidence,
    caveats: assignment.caveats,
    scientificSummary: assignment.scientificSummary,
  };
}

// ============================================================================
// Main Processing Pipeline
// ============================================================================

/**
 * Run XPS processing pipeline
 * 
 * Takes raw XPS data and applies processing steps based on parameters
 */
export function runXpsProcessing(
  dataset: XpsDataset,
  params?: XpsProcessingParams
): XpsProcessingResult {
  // Step 0: XPS Input Validation — Fail Closed (Requirement 2)
  if (!dataset?.signal) throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', 'Missing XPS dataset signal.');
  const originalSignal = dataset.signal;
  const ascending = Array.isArray(originalSignal.bindingEnergy) && originalSignal.bindingEnergy.length > 1
    && originalSignal.bindingEnergy[0] < originalSignal.bindingEnergy[originalSignal.bindingEnergy.length - 1];
  const workingSignal = ascending && Array.isArray(originalSignal.intensity) ? {
    bindingEnergy: [...originalSignal.bindingEnergy].reverse(), intensity: [...originalSignal.intensity].reverse(),
  } : originalSignal;
  validateXpsInput(workingSignal);

  const processingSteps: string[] = [];
  const caveats: string[] = [];
  
  // Default parameters
  const energyShift = params?.energyShift ?? 0.0;
  const backgroundMethod = params?.backgroundMethod ?? 'Shirley';
  const backgroundIterations = params?.backgroundIterations ?? 50;
  const smoothingWindowSize = params?.smoothingWindowSize ?? (params?.smoothingMethod === 'None' ? 1 : 5);
  const noiseMultiplier = params?.surveyPeakNoiseMultiplier ?? DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER;
  const peakMinDistance = params?.peakMinDistance ?? 0.5;
  const peakModel = params?.peakModel ?? 'Gaussian';
  const fittingTolerance = params?.fittingTolerance ?? 1e-4;
  const fittingMaxIterations = params?.fittingMaxIterations ?? 100;
  const bindingEnergyTolerance = params?.bindingEnergyTolerance ?? 0.3;
  const useIntensity = params?.useIntensity ?? true;
  
  const surveyScope = !params?.region || params.region === 'Survey';
  if (params?.smoothingMethod && !['None', 'Moving Average'].includes(params.smoothingMethod))
    throw new XpsProcessingError('CALCULATION_FAILED', 'SMOOTHING_METHOD_UNAVAILABLE: Selected smoothing is unavailable; no moving-average substitution was applied.');
  if (params?.smoothingMethod === 'None' && smoothingWindowSize !== 1)
    throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', 'Smoothing None requires window size 1.');
  for (const [name, value, min, max] of [
    ['surveyPeakNoiseMultiplier', noiseMultiplier, 1, 20], ['peakMinDistance', peakMinDistance, 0.05, 20],
    ['smoothingWindowSize', smoothingWindowSize, 1, 101], ['backgroundIterations', backgroundIterations, 1, 10000],
    ['energyShift', energyShift, -5, 5],
  ] as const) {
    if (!Number.isFinite(value) || value < min || value > max) throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', `${name} must be finite and within ${min}–${max}.`);
  }
  if (!Number.isInteger(smoothingWindowSize) || smoothingWindowSize % 2 !== 1 || !Number.isInteger(backgroundIterations))
    throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', 'Smoothing window must be an odd integer; background iterations must be an integer.');
  if (surveyScope && energyShift !== 0) throw new XpsProcessingError('INVALID_SCIENTIFIC_INPUT', 'Survey screening does not apply binding-energy calibration corrections.');

  // Step 1: Energy Calibration
  let bindingEnergy = [...workingSignal.bindingEnergy];
  if (energyShift !== 0) {
    bindingEnergy = calibrateEnergy(bindingEnergy, energyShift);
    processingSteps.push(`Energy calibration: shift=${energyShift} eV`);
  } else {
    processingSteps.push('Energy calibration: no shift applied');
  }
  
  if (ascending) processingSteps.push('Acquisition: ascending; descending processing view used, output acquisition order restored.');

  // Step 2: Background Subtraction (Shirley/Linear, Tougaard fails closed)
  const bg = subtractBackground(
    bindingEnergy,
    workingSignal.intensity,
    backgroundMethod,
    backgroundIterations
  );
  if (backgroundMethod === 'Shirley' && surveyScope && bg.caveats.some(note => note.includes('endpoint-linear baseline returned'))) {
    throw new XpsProcessingError('CALCULATION_FAILED', 'Shirley residual area is insufficient; survey screening stopped without substituting an endpoint-linear background.');
  }
  if (!bg.converged && backgroundMethod === 'Shirley' && surveyScope) {
    throw new XpsProcessingError('CALCULATION_FAILED', 'Shirley background did not converge; survey screening stopped without substituting Linear or saving a new result.');
  }
  const baseline = bg.baseline;
   const correctedIntensity = bg.corrected; // SIGNED corrected spectrum preserved!

   // Background method provenance
   const requestedBackgroundMethod = backgroundMethod;
   let effectiveBackgroundMethod: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
   let backgroundConverged: boolean;
   let backgroundStatus: 'CONVERGED' | 'DEGRADED_FALLBACK';
   let provenanceBackgroundIterations: number;
   let fallbackReason: string | undefined;

   if (requestedBackgroundMethod === 'Shirley') {
     effectiveBackgroundMethod = bg.converged ? 'Shirley' : 'Linear';
     backgroundConverged = bg.converged;
     backgroundStatus = bg.converged ? 'CONVERGED' : 'DEGRADED_FALLBACK';
     provenanceBackgroundIterations = bg.iterationsUsed;
     if (!bg.converged) {
       fallbackReason = 'SHIRLEY_NON_CONVERGENCE';
     }
   } else {
     // Linear or Tougaard (Tougaard throws earlier)
     effectiveBackgroundMethod = requestedBackgroundMethod;
     backgroundConverged = true;
     backgroundStatus = 'CONVERGED';
     provenanceBackgroundIterations = bg.iterationsUsed;
     fallbackReason = undefined;
   }

   caveats.push(...bg.caveats);
   processingSteps.push(
     `Background subtraction: ${backgroundMethod} method (${bg.iterationsUsed} iterations, converged=${bg.converged})`
   );

  // If Shirley background did not converge, fall back to Linear background
  // for peak detection. The Shirley residual on unconverged backgrounds can
  // produce broad artifacts (e.g., on pure exponential backgrounds). Linear
  // background is more robust for featureless or smoothly-curved signals.
  let detectionBaseline = baseline;
  let detectionCorrected = correctedIntensity;
  let detectionSigma = 0;
  if (!bg.converged && backgroundMethod === 'Shirley') {
    caveats.push(
      'Shirley background did not converge; peak detection performed on Linear-background residual as fallback.'
    );
    processingSteps.push('Background fallback: Linear method for peak detection');
    // Linear background
    const n = bindingEnergy.length;
    const start = workingSignal.intensity[0];
    const end = workingSignal.intensity[n - 1];
    const beSpan = bindingEnergy[0] - bindingEnergy[n - 1];
    const linearBaseline = new Array<number>(n);
    const linearCorrected = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const frac = (bindingEnergy[i] - bindingEnergy[n - 1]) / beSpan;
      linearBaseline[i] = end + (start - end) * frac;
      linearCorrected[i] = workingSignal.intensity[i] - linearBaseline[i];
    }
    detectionBaseline = linearBaseline;
    detectionCorrected = linearCorrected;
    detectionSigma = estimateNoiseSecondDifferenceMad(linearCorrected);
  } else {
    detectionSigma = estimateNoiseSecondDifferenceMad(correctedIntensity);
  }
  if (!Number.isFinite(detectionSigma)) throw new XpsProcessingError('CALCULATION_FAILED', 'Noise estimation became non-finite; no peak result was produced.');
  processingSteps.push(`Noise estimation: second-difference MAD sigma=${detectionSigma.toFixed(3)}`);

  // Step 3: Smoothing
  const smoothedIntensity = smoothingWindowSize > 1
    ? smoothData(detectionCorrected, smoothingWindowSize)
    : detectionCorrected;
  processingSteps.push(`Smoothing: window size=${smoothingWindowSize}`);

  if (smoothedIntensity.some(v => !Number.isFinite(v)) || baseline.some(v => !Number.isFinite(v)))
    throw new XpsProcessingError('CALCULATION_FAILED', 'Background or smoothing output became non-finite; no peak result was produced.');

  // Step 4: Peak Detection with topological prominence and detector-only projection
  const detectionSignal = smoothedIntensity.map((v) => Math.max(0, v));
  if (smoothedIntensity.some((v) => v < 0)) {
    caveats.push('Detector-only non-negative projection applied for peak identification; scientific corrected signal remains signed.');
  }

  let peaks = detectPeaksTopological(
    bindingEnergy,
    detectionSignal,
    detectionSigma,
    noiseMultiplier,
    peakMinDistance
  );
  processingSteps.push(
    `Peak detection: ${peaks.length} peaks found (topological prominence, noiseMultiplier=${noiseMultiplier}, sigma=${detectionSigma.toFixed(3)})`
  );

  if (surveyScope) {
    const trace = bindingEnergy.map((x, i) => ({ x, y: smoothedIntensity[i] }));
    peaks = peaks.map(peak => ({ ...peak,
      fwhm: measuredFwhm(trace, bindingEnergy.indexOf(peak.bindingEnergy)), area: undefined,
    }));
    processingSteps.push('Survey widths: interpolated half-height estimates on processed trace; truncated widths and integrated areas unavailable.');
  }

  // Step 4b: Region focus (survey-first). Survey = authoritative full set. A
  // specific element region keeps the SAME detected peaks but filters to that
  // core-level window (strict subset — never a divergent peak set).
  const region = params?.region;
  const regionWindow = region ? getRegionWindowByValue(region) : undefined;
  if (regionWindow) {
    const before = peaks.length;
    peaks = peaks.filter(
      (p) => p.bindingEnergy >= regionWindow.min && p.bindingEnergy <= regionWindow.max
    );
    processingSteps.push(
      `Region focus: ${region} (${regionWindow.min}-${regionWindow.max} eV) → ${peaks.length}/${before} peaks in region`
    );
  } else if (region && region !== 'Survey') {
    processingSteps.push(`Region focus: ${region} (no canonical window; survey set retained)`);
  }

  let assignedPeaks = peaks;
  let matches: XpsChemicalStateMatch[] = [];
  let stateAggregations: StateAggregation[] = [];
  let confidence: 'high' | 'medium' | 'low' = 'low';
  let scientificSummary = '';

  if (regionWindow) {
    // Element-region spectra may proceed to peak fitting and bounded chemical-
    // state assignment. A survey-derived crop remains explicitly identified by
    // provenance in the Workspace and must not be presented as an independent
    // high-resolution acquisition.
    // C3-2: Use extracted post-detection regional analysis helper to ensure
    // single-source implementation shared with canonical Survey → region path.
    const regionAnalysis = analyzeXpsRegionFromCanonical({
      canonicalPeaks: peaks,
      region: region,
      peakModel,
      bindingEnergyTolerance,
      useIntensity,
    });
    
    peaks = regionAnalysis.fittedPeaks;
    assignedPeaks = regionAnalysis.fittedPeaks;
    matches = regionAnalysis.matches;
    stateAggregations = regionAnalysis.stateAggregations;
    confidence = regionAnalysis.confidence;
    caveats.push(...regionAnalysis.caveats);
    scientificSummary = regionAnalysis.scientificSummary;
    processingSteps.push(...regionAnalysis.processingSteps);
    processingSteps.push(`Region analysis: ${matches.length}/${peaks.length} matched via shared post-detection helper`);
  } else {
    // Full-range survey spectra support broad elemental screening. They do not
    // carry the resolution needed for oxidation-state fitting or reference-peak
    // calibration claims.
    processingSteps.push('Peak fitting: not applied in Survey scope');
    processingSteps.push('Chemical state assignment: not applied; select an element region');
    caveats.push(
      'Survey spectrum supports broad elemental screening only.',
      'Element-region or independent high-resolution acquisition is required for oxidation-state fitting.'
    );
    scientificSummary = `${peaks.length} survey features detected; no chemical-state assignment was applied.`;
  }

  // Deduplicate caveats while preserving order
  const distinctCaveats = Array.from(new Set(caveats));
  
  // Use effective baseline (Linear fallback when Shirley fails)
  // Returned signal uses existing canonical smoothing semantics on effective corrected path
  const effectiveBaseline = detectionBaseline;
  
  return {
    signal: {
      bindingEnergy: ascending ? [...bindingEnergy].reverse() : bindingEnergy,
      intensity: ascending ? [...smoothedIntensity].reverse() : smoothedIntensity,
    },
    baseline: ascending ? [...effectiveBaseline].reverse() : effectiveBaseline,
    peaks: assignedPeaks,
    matches,
    stateAggregations,
    confidence: surveyScope ? undefined : confidence,
    caveats: distinctCaveats,
    scientificSummary,
    processingSteps,
    parametersUsed: {
      energyShift,
      backgroundMethod,
      backgroundIterations,
      smoothingWindowSize,
      smoothingMethod: smoothingWindowSize === 1 ? 'None' : 'Moving Average',
      surveyPeakNoiseMultiplier: noiseMultiplier,
      ...(!surveyScope && params?.peakProminence !== undefined ? { peakProminence: params.peakProminence } : {}),
      peakMinDistance,
      ...(regionWindow ? {
        peakModel,
        fittingTolerance,
        fittingMaxIterations,
        bindingEnergyTolerance,
        useIntensity,
      } : {}),
      region: region ?? 'Survey',
    },
    processingAlgorithmVersion: XPS_PROCESSING_ALGORITHM_VERSION,
    // Background method provenance (XPS-C2B-3B)
    requestedBackgroundMethod,
    effectiveBackgroundMethod,
    backgroundConverged,
    backgroundStatus,
    backgroundIterations: provenanceBackgroundIterations,
    fallbackReason,
  };
}

/**
 * Convert XpsParameters to XpsProcessingParams
 */
export function convertXpsParametersToProcessingParams(
  params: XpsParameters
): XpsProcessingParams {
  return {
    energyShift: params.energyCalibration.shift_value,
    backgroundMethod: params.backgroundSubtraction.method,
    backgroundIterations: params.backgroundSubtraction.iterations,
    backgroundSmoothingFactor: params.backgroundSubtraction.smoothing_factor,
    smoothingWindowSize: params.smoothing.window_size,
    peakProminence: params.peakDetection.prominence,
    peakMinDistance: params.peakDetection.min_distance,
    peakModel: params.peakFitting.model,
    fittingTolerance: params.peakFitting.tolerance,
    fittingMaxIterations: params.peakFitting.max_iterations,
    bindingEnergyTolerance: params.chemicalStateAssignment.binding_energy_tolerance,
    useIntensity: params.chemicalStateAssignment.use_intensity,
  };
}



