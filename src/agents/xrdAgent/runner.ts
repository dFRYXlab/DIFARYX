import { XRD_PHASE_DATABASE } from '../../data/xrdPhaseDatabase';
import { applyBaseline, applySmoothing } from '../../hooks/useX7UniversalHook';
import {
  calculateDSpacing,
  clamp,
  estimateNoise,
  movingAverage,
  rollingPercentileBaseline,
  roundTo,
} from '../../utils/xrdMath';
import {
  XrdAgentInput,
  XrdAgentResult,
  XrdConflictAnalysis,
  XrdConfidenceLevel,
  XrdDetectedPeak,
  XrdExecutionLogEntry,
  XrdInterpretation,
  XrdPeakMatch,
  XrdPhaseCandidate,
  XrdPhaseReference,
  XrdPhaseSearchResult,
  XrdPoint,
  XrdPreprocessedPoint,
  XrdReferencePeak,
  XrdValidationResult,
} from './types';

// Task 19.7: Peak position tolerance matching (±0.2° for XRD)
export const MATCH_TOLERANCE = 0.2;

// Task 19.1: Strong peaks threshold (relative intensity > 30 weighted more heavily)
const STRONG_PEAK_THRESHOLD = 30;
const STRONG_OBSERVED_THRESHOLD = 28;
const MIN_PHASE_IDENTIFICATION_MATCHES = 3;

function confidenceLevel(score: number): XrdConfidenceLevel {
  if (score >= 0.85) return 'high';
  if (score >= 0.65) return 'medium';
  return 'low';
}

function emptyInterpretation(message: string): XrdInterpretation {
  return {
    primaryPhase: 'No assignment',
    decision: 'No defensible crystalline phase assignment.',
    confidenceScore: 0,
    confidenceLevel: 'low',
    evidence: [],
    conflicts: [message],
    caveats: ['The agent did not have enough valid XRD evidence to search the phase database.'],
    summary: message,
  };
}

function makeLog(step: string, status: XrdExecutionLogEntry['status'], summary: string): XrdExecutionLogEntry {
  return { step, status, summary };
}

function formatPeak(peak: { position: number; relativeIntensity?: number; intensity?: number; hkl?: string }) {
  const intensity = peak.relativeIntensity ?? peak.intensity ?? 0;
  return `${peak.position.toFixed(2)} 2theta${peak.hkl ? ` ${peak.hkl}` : ''} (${Math.round(intensity)})`;
}

function sortPoints(dataPoints: XrdPoint[]) {
  return [...dataPoints].sort((a, b) => a.x - b.x);
}

export function validate_xrd_input(input: XrdAgentInput): XrdValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const validPoints = input.dataPoints.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));

  if (!input.datasetId) errors.push('Dataset id is required.');
  if (!input.sampleName) warnings.push('Sample name is missing; using dataset id as provenance.');
  if (validPoints.length < 80) errors.push('At least 80 numeric XRD points are required for peak detection.');
  if (validPoints.length !== input.dataPoints.length) warnings.push('Non-numeric rows were ignored during validation.');

  const sorted = sortPoints(validPoints);
  const xRange: [number, number] | null = sorted.length > 0 ? [sorted[0].x, sorted[sorted.length - 1].x] : null;

  if (xRange) {
    if (xRange[0] > 15 || xRange[1] < 70) {
      warnings.push('The 2theta range does not fully cover the 10-80 degree demo reference window.');
    }
    if (xRange[0] < 0 || xRange[1] > 130) {
      warnings.push('The 2theta range is unusual for the compact Cu K-alpha reference database.');
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    pointCount: validPoints.length,
    xRange,
  };
}

export interface XrdProcessingParams {
  algorithmVersion?: string;
  twoThetaMin?: number;
  twoThetaMax?: number;
  baselineMethod?: 'none' | 'polynomial' | 'rolling_ball' | 'asymmetric_ls';
  smoothingMethod?: 'none' | 'moving_average' | 'savitzky_golay';
  smoothingPolynomialOrder?: number;
  maxPeakCount?: number;
  referenceMatchEnabled?: boolean;
  referenceSource?: 'internal_curated' | 'project_local_reference' | 'uploaded_reference';
  matchTolerance?: number;
  candidatePhaseIds?: string[];
  minMatchedPeaks?: number;
  minCoverageRatio?: number;
  minCandidateScore?: number;
  useRelativeIntensity?: boolean;
  // Baseline correction parameters
  baselineRadius?: number;
  baselineFraction?: number;
  
  // Smoothing parameters
  smoothingRadius?: number;
  
  // Peak detection parameters
  minProminence?: number;
  minDistance?: number;
  minHeight?: number;

  // Radiation
  wavelengthAngstrom?: number;
}

export interface XrdParameterImpact {
  // Applied parameters
  appliedParams: XrdProcessingParams | null;
  
  // Baseline impact
  baselineShift: {
    meanShift: number;
    maxShift: number;
    description: string;
  };
  
  // Peak detection impact
  peakCount: {
    detected: number;
    sharp: number;
    broad: number;
    description: string;
  };
  
  // Noise level
  noiseLevel: {
    estimated: number;
    description: string;
  };
  
  // Processing summary
  summary: string;
}

export function selectedXrdProcessingPoints(dataPoints: XrdPoint[], params?: XrdProcessingParams): XrdPoint[] {
  return sortPoints(dataPoints).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= (params?.twoThetaMin ?? -Infinity) && point.x <= (params?.twoThetaMax ?? Infinity));
}

/** The same source constraints used by preprocessing; no numerical work or writes. */
export function getXrdPreprocessingSourceError(sorted: XrdPoint[], params?: XrdProcessingParams): string | null {
  if (params?.smoothingMethod === 'savitzky_golay' && sorted.length > 2) {
    const step = (sorted[sorted.length - 1].x - sorted[0].x) / (sorted.length - 1);
    const tolerance = Math.max(1e-8, Math.abs(step) * 1e-4);
    if (step <= 0 || sorted.some((point, index) => index > 0 && Math.abs(point.x - sorted[index - 1].x - step) > tolerance)) {
      return 'Savitzky-Golay requires evenly spaced, distinct 2θ points. Choose None or Moving Average to inspect this source without resampling.';
    }
  }
  if (sorted.length === 0) return 'The selected 2θ range contains no data. Choose a range within the measured pattern.';
  if (params?.smoothingMethod === 'savitzky_golay' && 2 * (params.smoothingRadius ?? 2) + 1 > sorted.length) {
    return 'The smoothing window exceeds the number of points in the selected range. Choose a smaller window.';
  }
  return null;
}

export function selectedXrdInput(input: XrdAgentInput, params?: XrdProcessingParams): XrdAgentInput {
  return params?.twoThetaMin !== undefined || params?.twoThetaMax !== undefined
    ? { ...input, dataPoints: input.dataPoints.filter(point => point.x >= (params.twoThetaMin ?? -Infinity) && point.x <= (params.twoThetaMax ?? Infinity)) }
    : input;
}

/** Predict only existing admission failures, using the runtime rules in runtime order. */
export function getXrdProcessingEligibilityError(input: XrdAgentInput, params?: XrdProcessingParams): string | null {
  const parameterError = getXrdProcessingParameterError(params);
  if (parameterError) return parameterError;
  const validation = validate_xrd_input(selectedXrdInput(input, params));
  if (!validation.ok) return validation.errors.join(' ');
  return getXrdPreprocessingSourceError(selectedXrdProcessingPoints(input.dataPoints, params), params);
}

export function preprocess_xrd(dataPoints: XrdPoint[], params?: XrdProcessingParams): XrdPreprocessedPoint[] {
  const error = getXrdProcessingParameterError(params);
  if (error) throw new Error(error);
  const sorted = selectedXrdProcessingPoints(dataPoints, params);
  const sourceError = getXrdPreprocessingSourceError(sorted, params);
  if (sourceError) throw new Error(sourceError);
  
  const smoothed = smoothXrdProcessingPoints(sorted, params);
  const { baseline, corrected } = correctXrdProcessingBaseline(smoothed, params);
  return normalizeXrdProcessingPoints(sorted, smoothed, baseline, corrected);
}

/** Pure numerical kernels; callers retain source admission and runtime parameter guards. */
export function smoothXrdProcessingPoints(sorted: XrdPoint[], params?: XrdProcessingParams): XrdPoint[] {
  const error = getXrdStageParameterError('smooth', params ?? {}) ?? getXrdPreprocessingSourceError(sorted, params);
  if (error) throw new Error(error);
  // Use provided smoothing radius or default to 2
  const smoothingRadius = params?.smoothingRadius ?? 2;
  return params?.smoothingMethod === 'none' ? sorted.map(point => ({ ...point }))
    : params?.smoothingMethod === 'savitzky_golay'
      ? applySmoothing(sorted, 'Savitzky-Golay', 2 * smoothingRadius + 1, params.smoothingPolynomialOrder ?? 3)
      : movingAverage(sorted, smoothingRadius);
}

export function correctXrdProcessingBaseline(smoothed: XrdPoint[], params?: XrdProcessingParams): { baseline: XrdPoint[]; corrected: number[] } {
  const error = getXrdStageParameterError('baseline', params ?? {});
  if (error) throw new Error(error);
  // Use provided baseline parameters or defaults
  const baselineRadius = params?.baselineRadius ?? 42;
  const baselineFraction = params?.baselineFraction ?? 0.16;
  const baseline = params?.baselineMethod === 'none' ? smoothed.map(point => ({ x: point.x, y: 0 }))
    : params?.baselineMethod === 'polynomial' || params?.baselineMethod === 'rolling_ball'
      ? applyBaseline(smoothed, params.baselineMethod === 'polynomial' ? 'Polynomial' : 'Rolling Ball')
        .map((point, index) => ({ x: point.x, y: smoothed[index].y - point.y }))
      : rollingPercentileBaseline(smoothed, baselineRadius, baselineFraction);
  
  const corrected = smoothed.map((point, index) => Math.max(0, point.y - baseline[index].y));
  return { baseline, corrected };
}

/** Keep full precision until this existing output-packing/rounding boundary. */
export function normalizeXrdProcessingPoints(sorted: XrdPoint[], smoothed: XrdPoint[], baseline: XrdPoint[], corrected: number[]): XrdPreprocessedPoint[] {
  const maxCorrected = Math.max(...corrected, 1);

  return sorted.map((point, index) => ({
    x: roundTo(point.x, 3),
    rawIntensity: roundTo(point.y, 3),
    smoothedIntensity: roundTo(smoothed[index].y, 3),
    baselineIntensity: roundTo(baseline[index].y, 3),
    correctedIntensity: roundTo(corrected[index], 3),
    normalizedIntensity: roundTo((corrected[index] / maxCorrected) * 100, 3),
  }));
}

export function getXrdProcessingParameterError(params?: XrdProcessingParams): string | null {
  if (params?.baselineMethod === 'asymmetric_ls') {
    return 'Asymmetric LS is unavailable in browser XRD processing. Choose None, Polynomial or Rolling Ball; no replacement baseline will be applied.';
  }
  if (params?.twoThetaMin !== undefined && !Number.isFinite(params.twoThetaMin)
    || params?.twoThetaMax !== undefined && !Number.isFinite(params.twoThetaMax)
    || (params?.twoThetaMin ?? -Infinity) >= (params?.twoThetaMax ?? Infinity)) {
    return 'Enter a finite 2θ range with the minimum below the maximum.';
  }
  if (params?.smoothingMethod !== 'none' && params?.smoothingRadius !== undefined
    && (!Number.isInteger(params.smoothingRadius) || params.smoothingRadius < 0 || params.smoothingRadius > 25)) {
    return 'Choose an odd smoothing window from 1 to 51 points.';
  }
  if (params?.smoothingMethod === 'savitzky_golay') {
    const order = params.smoothingPolynomialOrder ?? 3;
    if (!Number.isInteger(order) || order < 0 || order >= 2 * (params.smoothingRadius ?? 2) + 1) {
      return 'The Savitzky-Golay polynomial order must be smaller than the smoothing window.';
    }
  }
  if (params?.wavelengthAngstrom !== undefined && (!Number.isFinite(params.wavelengthAngstrom) || params.wavelengthAngstrom <= 0)) {
    return 'Enter a positive, finite X-ray wavelength in Å.';
  }
  if ([params?.minHeight, params?.minProminence].some(value => value !== undefined && (!Number.isFinite(value) || value < 0 || value > 100))) {
    return 'Peak height and prominence ratios must be between 0 and 1.';
  }
  if (params?.maxPeakCount !== undefined && (!Number.isInteger(params.maxPeakCount) || params.maxPeakCount < 1)) {
    return 'Maximum peak count must be a positive whole number.';
  }
  if (params?.minDistance !== undefined && (!Number.isFinite(params.minDistance) || params.minDistance < 0)) {
    return 'Minimum peak distance must be a finite, non-negative angle.';
  }
  if (params?.matchTolerance !== undefined && (!Number.isFinite(params.matchTolerance) || params.matchTolerance <= 0)) {
    return 'Reference-match tolerance must be a positive, finite angle.';
  }
  if (params?.minMatchedPeaks !== undefined && (!Number.isInteger(params.minMatchedPeaks) || params.minMatchedPeaks < 1)) {
    return 'Minimum matched peaks must be a positive whole number. At least three sharp reflections remain required.';
  }
  if ([params?.minCoverageRatio, params?.minCandidateScore].some(value => value !== undefined && (!Number.isFinite(value) || value < 0 || value > 1))) {
    return 'Candidate coverage and score thresholds must be between 0 and 1.';
  }
  return null;
}

/** Project consumed fields into the unchanged full validator; no second rule implementation. */
export function getXrdStageParameterError(stage: 'range' | 'smooth' | 'baseline' | 'normalization' | 'peaks', params: XrdProcessingParams): string | null {
  const keys: Record<typeof stage, (keyof XrdProcessingParams)[]> = {
    range: ['twoThetaMin', 'twoThetaMax'],
    smooth: ['smoothingMethod', 'smoothingRadius', 'smoothingPolynomialOrder'],
    baseline: ['baselineMethod', 'baselineRadius', 'baselineFraction'],
    normalization: [],
    peaks: ['minHeight', 'minProminence', 'maxPeakCount', 'minDistance', 'wavelengthAngstrom'],
  };
  const consumed = Object.fromEntries(keys[stage].filter(key => key in params).map(key => [key, params[key]]));
  return getXrdProcessingParameterError(consumed);
}

function interpolateHalfHeight(left: XrdPreprocessedPoint, right: XrdPreprocessedPoint, target: number) {
  const span = right.normalizedIntensity - left.normalizedIntensity;
  if (Math.abs(span) < 0.0001) return left.x;
  const fraction = (target - left.normalizedIntensity) / span;
  return left.x + (right.x - left.x) * clamp(fraction, 0, 1);
}

function findFwhm(data: XrdPreprocessedPoint[], index: number) {
  const apex = data[index].normalizedIntensity;
  const halfHeight = apex / 2;
  let leftIndex = index;
  let rightIndex = index;

  while (leftIndex > 0 && data[leftIndex].normalizedIntensity > halfHeight) {
    leftIndex -= 1;
  }

  while (rightIndex < data.length - 1 && data[rightIndex].normalizedIntensity > halfHeight) {
    rightIndex += 1;
  }

  const left = leftIndex === index
    ? data[index].x
    : interpolateHalfHeight(data[leftIndex], data[leftIndex + 1], halfHeight);
  const right = rightIndex === index
    ? data[index].x
    : interpolateHalfHeight(data[rightIndex - 1], data[rightIndex], halfHeight);

  return Math.max(0.05, right - left);
}

function localProminence(data: XrdPreprocessedPoint[], index: number, radius: number) {
  const start = Math.max(0, index - radius);
  const end = Math.min(data.length - 1, index + radius);
  let leftMin = data[index].normalizedIntensity;
  let rightMin = data[index].normalizedIntensity;

  for (let i = start; i <= index; i += 1) {
    leftMin = Math.min(leftMin, data[i].normalizedIntensity);
  }
  for (let i = index; i <= end; i += 1) {
    rightMin = Math.min(rightMin, data[i].normalizedIntensity);
  }

  return data[index].normalizedIntensity - Math.max(leftMin, rightMin);
}

function mergeNearbyPeaks(peaks: XrdDetectedPeak[], minSeparation: number) {
  const merged: XrdDetectedPeak[] = [];

  peaks.forEach((peak) => {
    const nearbyIndex = merged.findIndex((item) => Math.abs(item.position - peak.position) < minSeparation);
    if (nearbyIndex === -1) {
      merged.push(peak);
      return;
    }

    if (peak.intensity > merged[nearbyIndex].intensity) {
      merged[nearbyIndex] = peak;
    }
  });

  return merged.sort((a, b) => a.position - b.position).map((peak, index) => ({
    ...peak,
    id: `p${index + 1}`,
    label: peak.classification === 'broad' ? `broad feature ${index + 1}` : `peak ${index + 1}`,
  }));
}

export function detect_xrd_peaks(preprocessedData: XrdPreprocessedPoint[], params?: XrdProcessingParams): XrdDetectedPeak[] {
  return detectXrdProcessingPeaks(preprocessedData, params).peaks;
}

export function detectXrdProcessingPeaks(preprocessedData: XrdPreprocessedPoint[], params?: XrdProcessingParams) {
  if (preprocessedData.length < 5) return { peaks: [] as XrdDetectedPeak[], effectiveParameters: null };

  const normalizedValues = preprocessedData.map((point) => point.normalizedIntensity);
  const noise = estimateNoise(normalizedValues);
  
  // Use provided parameters or defaults
  const minHeight = params?.minHeight ?? Math.max(5.5, noise * 4);
  const minProminence = params?.minProminence ?? Math.max(3.2, noise * 3.5);
  const minSeparation = params?.minDistance ?? 0.44;
  const wavelength = params?.wavelengthAngstrom;
  
  const candidates: XrdDetectedPeak[] = [];

  for (let i = 2; i < preprocessedData.length - 2; i += 1) {
    const previous = preprocessedData[i - 1].normalizedIntensity;
    const current = preprocessedData[i].normalizedIntensity;
    const next = preprocessedData[i + 1].normalizedIntensity;

    if (current < minHeight || current <= previous || current < next) continue;

    const prominence = localProminence(preprocessedData, i, 18);
    if (prominence < minProminence) continue;

    const fwhm = findFwhm(preprocessedData, i);
    const position = preprocessedData[i].x;

    candidates.push({
      id: `candidate-${i}`,
      position: roundTo(position, 3),
      intensity: roundTo(current, 1),
      rawIntensity: roundTo(preprocessedData[i].rawIntensity, 3),
      prominence: roundTo(prominence, 2),
      fwhm: roundTo(fwhm, 3),
      dSpacing: roundTo(calculateDSpacing(position, wavelength), 4),
      classification: fwhm > 1.25 ? 'broad' : 'sharp',
      label: 'peak',
    });
  }

  const merged = mergeNearbyPeaks(candidates, minSeparation);
  const peaks = params?.maxPeakCount === undefined ? merged : merged
    .sort((a, b) => b.intensity - a.intensity).slice(0, params.maxPeakCount).sort((a, b) => a.position - b.position);
  return { peaks, effectiveParameters: {
    minHeight, minProminence, minDistance: minSeparation, maxPeakCount: params?.maxPeakCount ?? null,
    wavelengthAngstrom: wavelength ?? 1.5406, estimatedNoise: noise,
    prominenceRadiusPoints: 18, broadFeatureWidthDeg: 1.25,
  } };
}

function matchReferencePeaks(phase: XrdPhaseReference, observedPeaks: XrdDetectedPeak[], tolerance = MATCH_TOLERANCE): XrdPhaseSearchResult {
  const sharpPeaks = observedPeaks.filter((peak) => peak.classification === 'sharp');
  const usedPeakIds = new Set<string>();
  const matches: XrdPeakMatch[] = [];
  const missingPeaks: XrdReferencePeak[] = [];

  phase.peaks.forEach((referencePeak) => {
    const possibleMatches = sharpPeaks
      .filter((peak) => !usedPeakIds.has(peak.id))
      .map((peak) => ({
        peak,
        delta: Math.abs(peak.position - referencePeak.position),
      }))
      .filter((item) => item.delta <= tolerance)
      .sort((a, b) => a.delta - b.delta);

    const best = possibleMatches[0];
    if (!best) {
      missingPeaks.push(referencePeak);
      return;
    }

    usedPeakIds.add(best.peak.id);
    matches.push({
      referencePeak,
      observedPeak: best.peak,
      delta: roundTo(best.delta, 3),
    });
  });

  return {
    phase,
    matches,
    missingPeaks,
    explainedObservedPeakIds: [...usedPeakIds],
  };
}

export function search_phase_database(
  detectedPeaks: XrdDetectedPeak[],
  phaseDatabase: XrdPhaseReference[] = XRD_PHASE_DATABASE,
  tolerance = MATCH_TOLERANCE,
): XrdPhaseSearchResult[] {
  return phaseDatabase.map((phase) => matchReferencePeaks(phase, detectedPeaks, tolerance));
}

// Task 19.1: Implement weighted scoring for strong peaks
// Strong peaks (relative intensity > 30) are weighted more heavily in the confidence calculation
function calculateWeightedPeakScore(matches: XrdPeakMatch[], phase: XrdPhaseReference): number {
  if (phase.peaks.length === 0) return 0;

  let totalWeight = 0;
  let matchedWeight = 0;

  phase.peaks.forEach((referencePeak) => {
    // Strong peaks get weight of 2.0, weak peaks get weight of 1.0
    const weight = referencePeak.relativeIntensity > STRONG_PEAK_THRESHOLD ? 2.0 : 1.0;
    totalWeight += weight;

    const isMatched = matches.some((match) => match.referencePeak === referencePeak);
    if (isMatched) {
      matchedWeight += weight;
    }
  });

  return totalWeight > 0 ? matchedWeight / totalWeight : 0;
}

// Task 19.1: Calculate strong peak match ratio for threshold rules
function calculateStrongPeakMatchRatio(matches: XrdPeakMatch[], phase: XrdPhaseReference): number {
  const strongReferencePeaks = phase.peaks.filter((peak) => peak.relativeIntensity > STRONG_PEAK_THRESHOLD);
  if (strongReferencePeaks.length === 0) return 1.0; // No strong peaks to match

  const matchedStrongPeaks = strongReferencePeaks.filter((referencePeak) =>
    matches.some((match) => match.referencePeak === referencePeak),
  );

  return matchedStrongPeaks.length / strongReferencePeaks.length;
}

// Task 19.2: Implement penalty for missing strong peaks
// Reduces confidence when strong reference peaks (relative intensity > 30) are not matched
function calculateMissingStrongPeaksPenalty(matches: XrdPeakMatch[], phase: XrdPhaseReference): number {
  const strongReferencePeaks = phase.peaks.filter((peak) => peak.relativeIntensity > STRONG_PEAK_THRESHOLD);
  if (strongReferencePeaks.length === 0) return 0;

  const missingStrongPeaks = strongReferencePeaks.filter(
    (referencePeak) => !matches.some((match) => match.referencePeak === referencePeak),
  );

  // Penalty is proportional to the number of missing strong peaks
  return missingStrongPeaks.length / strongReferencePeaks.length;
}

// Task 19.3: Implement penalty for unexplained peaks
// Reduces confidence when observed peaks cannot be matched to reference
function calculateUnexplainedPeaksPenalty(explainedPeakIds: string[], detectedPeaks: XrdDetectedPeak[]): number {
  const sharpPeaks = detectedPeaks.filter((peak) => peak.classification === 'sharp');
  if (sharpPeaks.length === 0) return 0;

  const explained = new Set(explainedPeakIds);
  const unexplainedPeaks = sharpPeaks.filter((peak) => !explained.has(peak.id));

  // Penalty is proportional to the number of unexplained peaks
  return unexplainedPeaks.length / sharpPeaks.length;
}

export function score_phase_candidates(
  searchResults: XrdPhaseSearchResult[],
  detectedPeaks: XrdDetectedPeak[],
): XrdPhaseCandidate[] {
  return searchResults
    .map((result) => {
      // Task 19.1: Calculate weighted peak score (strong peaks weighted more heavily)
      const weightedPeakScore = calculateWeightedPeakScore(result.matches, result.phase);

      // Calculate basic match ratio
      const matchedReferencePeakRatio = result.phase.peaks.length > 0
        ? result.matches.length / result.phase.peaks.length
        : 0;

      // Task 19.1: Calculate strong peak match ratio for threshold rules
      const strongPeakMatchRatio = calculateStrongPeakMatchRatio(result.matches, result.phase);

      // Task 19.2: Calculate penalty for missing strong peaks
      const missingStrongPeakPenalty = calculateMissingStrongPeaksPenalty(result.matches, result.phase);

      // Task 19.3: Calculate penalty for unexplained peaks
      const unexplainedPeakPenalty = calculateUnexplainedPeaksPenalty(result.explainedObservedPeakIds, detectedPeaks);

      // Calculate raw score using weighted components
      let rawScore = clamp(
        weightedPeakScore * 0.60 +
          matchedReferencePeakRatio * 0.40 -
          missingStrongPeakPenalty * 0.35 -
          unexplainedPeakPenalty * 0.35,
        0,
        1,
      );

      // Task 19.5: Implement confidence threshold rules
      // Confidence > 85% only when ≥80% of strong peaks matched
      if (rawScore > 0.85 && strongPeakMatchRatio < 0.80) {
        rawScore = Math.min(rawScore, 0.85);
      }

      // Confidence < 50% when <50% of reference peaks matched
      if (matchedReferencePeakRatio < 0.50) {
        rawScore = Math.min(rawScore, 0.49);
      }

      const score = roundTo(rawScore, 3);

      // Store strong peaks for conflict analysis
      const strongReferencePeaks = result.phase.peaks.filter((peak) => peak.relativeIntensity > STRONG_PEAK_THRESHOLD);
      const missingStrongPeaks = result.missingPeaks.filter((peak) => peak.relativeIntensity > STRONG_PEAK_THRESHOLD);

      return {
        ...result,
        matchedReferencePeakRatio: roundTo(matchedReferencePeakRatio, 3),
        strongestPeakAgreement: roundTo(weightedPeakScore, 3), // Reusing field for weighted score
        missingStrongPeakPenalty: roundTo(missingStrongPeakPenalty, 3),
        unexplainedStrongPeakPenalty: roundTo(unexplainedPeakPenalty, 3),
        score,
        confidenceLevel: confidenceLevel(score),
        dbSource: result.phase.dbSource ?? 'COD',
        sourceId: result.phase.codId ?? result.phase.jcpdsCard ?? result.phase.icddPdf ?? result.phase.id,
        matchSource: result.phase.referenceNote,
        formula: result.phase.formula,
        summary: `${result.phase.name} (${result.phase.formula})`,
        rawConfidence: score,
      };
    })
    .sort((a, b) => b.score - a.score);
}

function findImpurityFlags(candidates: XrdPhaseCandidate[], primary: XrdPhaseCandidate | null, unexplainedPeaks: XrdDetectedPeak[]) {
  if (!primary || unexplainedPeaks.length === 0) return [];

  const unexplainedIds = new Set(unexplainedPeaks.map((peak) => peak.id));

  return candidates
    .filter((candidate) => candidate.phase.id !== primary.phase.id)
    .map((candidate) => {
      const explainedPeaks = candidate.matches.filter((match) => unexplainedIds.has(match.observedPeak.id));
      const strongExplained = explainedPeaks.filter((match) => match.observedPeak.intensity >= STRONG_OBSERVED_THRESHOLD);
      return {
        phase: candidate.phase,
        explainedPeaks,
        score: candidate.score,
        reason: `${candidate.phase.name} explains ${explainedPeaks.length} unexplained peak(s), including ${strongExplained.length} strong feature(s).`,
      };
    })
    .filter((flag) => flag.explainedPeaks.length >= 2 || flag.explainedPeaks.some((match) => match.observedPeak.intensity >= 45))
    .sort((a, b) => b.explainedPeaks.length - a.explainedPeaks.length)
    .slice(0, 3);
}

export function analyze_peak_conflicts(candidates: XrdPhaseCandidate[], detectedPeaks: XrdDetectedPeak[]): XrdConflictAnalysis {
  const primaryCandidate = candidates[0] ?? null;
  const explained = new Set(primaryCandidate?.explainedObservedPeakIds ?? []);
  const unexplainedPeaks = detectedPeaks.filter((peak) => !explained.has(peak.id) && peak.intensity >= 12);
  const broadFeatures = detectedPeaks.filter((peak) => peak.classification === 'broad');
  const missingStrongPeaks = primaryCandidate
    ? primaryCandidate.missingPeaks.filter((peak) => peak.relativeIntensity > STRONG_PEAK_THRESHOLD)
    : [];

  // Task 19.6: Enhanced ambiguity detection
  // Flag cases where multiple phases have similar confidence scores (within 5%)
  const ambiguousCandidates = primaryCandidate
    ? candidates.filter((candidate) => 
        candidate.phase.id !== primaryCandidate.phase.id && 
        primaryCandidate.score - candidate.score <= 0.05
      )
    : [];

  const possibleImpurities = findImpurityFlags(candidates, primaryCandidate, unexplainedPeaks);
  const notes: string[] = [];

  if (broadFeatures.length > 0) {
    notes.push('Broad scattering is present and is treated as uncertainty rather than a crystalline phase peak.');
  }
  if (missingStrongPeaks.length > 0) {
    notes.push('One or more strong reference peaks are missing from the observed trace.');
  }
  if (unexplainedPeaks.length > 0) {
    notes.push('Observed peaks remain unexplained by the primary phase assignment.');
  }

  // Task 19.6: Add recommendation for complementary techniques when ambiguity is detected
  if (ambiguousCandidates.length > 0) {
    notes.push(
      `Multiple phases have similar confidence scores (within 5%). ` +
      `Recommend complementary techniques (XPS for oxidation states, FTIR/Raman for vibrational modes) ` +
      `to resolve ambiguity between ${primaryCandidate?.phase.name} and ${ambiguousCandidates.map(c => c.phase.name).join(', ')}.`
    );
  }

  return {
    primaryCandidate,
    missingStrongPeaks,
    unexplainedPeaks,
    broadFeatures,
    possibleImpurities,
    ambiguousCandidates,
    notes,
  };
}

export function generate_xrd_interpretation(conflicts: XrdConflictAnalysis, candidates: XrdPhaseCandidate[], tolerance = MATCH_TOLERANCE): XrdInterpretation {
  const primary = conflicts.primaryCandidate;
  if (!primary) return emptyInterpretation('No phase candidates were generated.');

  const confidenceScore = roundTo(primary.score * 100, 1);
  const phaseClaim = primary.score >= 0.65
    ? primary.phase.name
    : `Best low-confidence candidate: ${primary.phase.name}`;
  
  // Enhanced evidence with crystallographic metadata
  const matchedEvidence = primary.matches
    .sort((a, b) => b.referencePeak.relativeIntensity - a.referencePeak.relativeIntensity)
    .slice(0, 5)
    .map((match) =>
      `${match.observedPeak.position.toFixed(2)}° 2θ matches ${primary.phase.name} ${match.referencePeak.hkl} reflection at ${match.referencePeak.position.toFixed(2)}° (Δ2θ = ${match.delta.toFixed(2)}°, d = ${match.referencePeak.dSpacing.toFixed(3)} Å).`,
    );
  
  const conflictsText = [
    ...conflicts.missingStrongPeaks.map((peak) => `Missing strong ${primary.phase.name} reference peak ${formatPeak(peak)}.`),
    ...conflicts.unexplainedPeaks.slice(0, 6).map((peak) => `Unexplained observed ${peak.classification} feature at ${peak.position.toFixed(2)}° 2θ with relative intensity ${peak.intensity.toFixed(1)}.`),
    ...conflicts.possibleImpurities.map((flag) => `Possible impurity: ${flag.phase.name}; ${flag.reason}`),
    ...conflicts.ambiguousCandidates.slice(0, 3).map((candidate) => `Ambiguous close candidate: ${candidate.phase.name} scored ${(candidate.score * 100).toFixed(1)}%.`),
  ];
  
  // Enhanced caveats with crystallographic metadata and limitations
  const caveats = [
    ...conflicts.notes,
    `Crystallographic data: ${primary.phase.crystalSystem} crystal system, space group ${primary.phase.spaceGroup}, lattice parameter a = ${primary.phase.latticeParameters.a.toFixed(3)} Å.`,
    `Reference: JCPDS card ${primary.phase.jcpdsCard || 'not specified'}.`,
    `XRD provides bulk crystallographic information; peak positions matched using ±${tolerance}° tolerance.`,
    'Reference matching is position-based and deterministic. Reference intensities weight coverage; observed/reference intensity ratios are not compared. Candidate scores are not calibrated identity probabilities.',
  ];
  
  // Enhanced decision with crystallographic context
  const decision = primary.score >= 0.85
    ? `${primary.phase.name} (${primary.phase.crystalSystem}, space group ${primary.phase.spaceGroup}) is consistent with the detected XRD peaks.`
    : primary.score >= 0.65
      ? `${primary.phase.name} (${primary.phase.crystalSystem}, space group ${primary.phase.spaceGroup}) is supported, but conflicts or ambiguity reduce confidence.`
      : `No confident phase claim: ${primary.phase.name} is only a low-confidence best match.`;

  return {
    primaryPhase: phaseClaim,
    decision,
    confidenceScore,
    confidenceLevel: primary.confidenceLevel,
    evidence: matchedEvidence.length > 0 ? matchedEvidence : ['No reference peaks matched within tolerance.'],
    conflicts: conflictsText.length > 0 ? conflictsText : ['No strong missing or unexplained peaks were detected for the primary phase.'],
    caveats,
    summary: `${decision} Score ${confidenceScore.toFixed(1)}% from ${primary.matches.length}/${primary.phase.peaks.length} matched reference peaks.`,
  };
}

export function runXrdPhaseIdentificationAgent(input: XrdAgentInput, params?: XrdProcessingParams): XrdAgentResult {
  const executionLog: XrdExecutionLogEntry[] = [];
  const processingError = getXrdProcessingParameterError(params);
  if (processingError) throw new Error(processingError);
  const validation = validate_xrd_input(selectedXrdInput(input, params));
  executionLog.push(makeLog(
    'validate_xrd_input',
    validation.ok ? (validation.warnings.length > 0 ? 'warning' : 'complete') : 'error',
    validation.ok
      ? `Validated ${validation.pointCount} numeric points over ${validation.xRange?.[0].toFixed(1)}-${validation.xRange?.[1].toFixed(1)} 2theta.`
      : validation.errors.join(' '),
  ));

  if (!validation.ok) {
    const interpretation = emptyInterpretation(validation.errors.join(' '));
    return {
      input,
      validation,
      preprocessedData: [],
      baselineData: [],
      detectedPeaks: [],
      candidates: [],
      conflicts: {
        primaryCandidate: null,
        missingStrongPeaks: [],
        unexplainedPeaks: [],
        broadFeatures: [],
        possibleImpurities: [],
        ambiguousCandidates: [],
        notes: validation.errors,
      },
      interpretation,
      executionLog,
    };
  }

  // Preprocess with custom or default parameters
  const preprocessedData = preprocess_xrd(input.dataPoints, params);
  const baselineData = preprocessedData.map((point) => ({ x: point.x, y: point.baselineIntensity }));
  
  // Calculate baseline shift for parameter impact tracking
  const baselineShifts = preprocessedData.map(p => p.rawIntensity - p.baselineIntensity);
  const meanBaselineShift = baselineShifts.reduce((sum, val) => sum + val, 0) / baselineShifts.length;
  const maxBaselineShift = Math.max(...baselineShifts);
  
  executionLog.push(makeLog(
    'preprocess_xrd',
    'complete',
    `Applied ${params?.smoothingMethod ?? 'moving_average'} smoothing, ${params?.baselineMethod ?? 'rolling_percentile'} baseline correction, and max-intensity normalization.`,
  ));

  // Detect peaks with custom or default parameters
  const detectedPeaks = detect_xrd_peaks(preprocessedData, params);
  const sharpCount = detectedPeaks.filter((peak) => peak.classification === 'sharp').length;
  const broadCount = detectedPeaks.length - sharpCount;
  
  // Estimate noise level for parameter impact tracking
  const normalizedValues = preprocessedData.map((point) => point.normalizedIntensity);
  const noiseLevel = estimateNoise(normalizedValues);
  
  executionLog.push(makeLog(
    'detect_xrd_peaks',
    detectedPeaks.length > 0 ? 'complete' : 'warning',
    `Detected ${sharpCount} sharp peak(s) and ${broadCount} broad feature(s) from the processed trace.`,
  ));

  const matchingUnavailableReason = params?.referenceMatchEnabled === false
    ? 'Reference matching was disabled for this run.'
    : params?.referenceSource && params.referenceSource !== 'internal_curated'
      ? 'Local-reference matching requires the optional backend. Browser processing did not substitute curated references.'
      : params?.wavelengthAngstrom !== undefined && Math.abs(params.wavelengthAngstrom - 1.5406) > 0.00001
        ? 'The browser reference set uses Cu Kα (1.5406 Å). Candidate matching is unavailable for this wavelength.'
        : params?.useRelativeIntensity
          ? 'Observed/reference intensity-ratio matching is unavailable in the browser. Disable Relative intensity to use position-based candidate screening.'
        : null;
  const selectedPhases = params?.candidatePhaseIds?.length
    ? XRD_PHASE_DATABASE.filter(phase => params.candidatePhaseIds!.includes(phase.id)) : XRD_PHASE_DATABASE;
  const tolerance = params?.matchTolerance ?? MATCH_TOLERANCE;
  const requiredMatches = Math.max(MIN_PHASE_IDENTIFICATION_MATCHES, params?.minMatchedPeaks ?? MIN_PHASE_IDENTIFICATION_MATCHES);
  const searchResults = matchingUnavailableReason ? [] : search_phase_database(detectedPeaks, selectedPhases, tolerance);
  const eligibleSearchResults = searchResults.filter((result) => {
    if (result.phase.crystalSystem === 'amorphous') return false;

    const matchedSharpPeakIds = new Set(
      result.matches
        .filter((match) => match.observedPeak.classification === 'sharp')
        .map((match) => match.observedPeak.id),
    );
    return matchedSharpPeakIds.size >= requiredMatches
      && result.matches.length / Math.max(1, result.phase.peaks.length) >= (params?.minCoverageRatio ?? 0);
  });
  executionLog.push(makeLog(
    'search_phase_database',
    matchingUnavailableReason ? 'warning' : 'complete',
    matchingUnavailableReason ?? `Searched ${selectedPhases.length} selected reference phases at ±${tolerance}°; retained ${eligibleSearchResults.length} crystalline phase candidate(s) with at least ${requiredMatches} distinct matched sharp reflections and the requested reference-peak coverage. Amorphous broad-halo references are excluded from crystalline phase identification.`,
  ));

  const candidates = score_phase_candidates(eligibleSearchResults, detectedPeaks)
    .filter(candidate => candidate.score >= (params?.minCandidateScore ?? 0));
  executionLog.push(makeLog(
    'score_phase_candidates',
    candidates[0]?.score ? 'complete' : 'warning',
    candidates[0]
      ? `Top score: ${candidates[0].phase.name} at ${(candidates[0].score * 100).toFixed(1)}%.`
      : 'No candidate produced a non-zero score.',
  ));

  const conflicts = analyze_peak_conflicts(candidates, detectedPeaks);
  executionLog.push(makeLog(
    'analyze_peak_conflicts',
    conflicts.notes.length > 0 ? 'warning' : 'complete',
    conflicts.notes.length > 0
      ? conflicts.notes.join(' ')
      : 'No missing strong peaks or unexplained strong observed peaks found for the primary candidate.',
  ));

  const interpretation = generate_xrd_interpretation(conflicts, candidates, tolerance);
  executionLog.push(makeLog(
    'generate_xrd_interpretation',
    interpretation.confidenceLevel === 'low' ? 'warning' : 'complete',
    interpretation.summary,
  ));

  // Build parameter impact tracking (only when custom params provided)
  const parameterImpact = params ? {
    appliedParams: params,
    baselineShift: {
      meanShift: roundTo(meanBaselineShift, 2),
      maxShift: roundTo(maxBaselineShift, 2),
      description: `Baseline removed ${meanBaselineShift.toFixed(1)} counts on average (max: ${maxBaselineShift.toFixed(1)})`,
    },
    peakCount: {
      detected: detectedPeaks.length,
      sharp: sharpCount,
      broad: broadCount,
      description: `Detected ${detectedPeaks.length} total peaks (${sharpCount} sharp, ${broadCount} broad)`,
    },
    noiseLevel: {
      estimated: roundTo(noiseLevel, 3),
      description: `Estimated noise level: ${noiseLevel.toFixed(2)} (normalized intensity units)`,
    },
    summary: `Parameters: baseline radius=${params.baselineRadius ?? 42}, smoothing radius=${params.smoothingRadius ?? 2}, min prominence=${params.minProminence?.toFixed(1) ?? 'auto'}, min distance=${params.minDistance ?? 0.44}°`,
  } : undefined;

  // Generate FusionResult from XrdInterpretation for fusionEngine compatibility
  const fusionResult: import('../../engines/fusionEngine/types').FusionResult = {
    conclusion: interpretation.decision,
    basis: interpretation.evidence,
    crossTech: 'Single-technique XRD analysis. Complementary techniques (XPS for oxidation states, FTIR/Raman for vibrational modes) recommended for comprehensive characterization.',
    limitations: interpretation.caveats,
    decision: interpretation.primaryPhase,
    reasoningTrace: [{
      claimId: 'xrd-phase-claim',
      status: interpretation.confidenceLevel === 'high' ? 'active' : interpretation.confidenceLevel === 'medium' ? 'partial' : 'unsupported',
      evidenceIds: detectedPeaks.filter(peak => conflicts.primaryCandidate?.explainedObservedPeakIds.includes(peak.id)).map(peak => peak.id),
      contradictingEvidenceIds: conflicts.unexplainedPeaks.map(peak => peak.id),
      group: 'structure',
      isExclusiveConflict: false,
      categoryConflict: false,
      conceptMatch: true,
      conceptConflict: false,
      isDominant: true,
    }],
    highlightedEvidenceIds: conflicts.primaryCandidate?.explainedObservedPeakIds ?? [],
  };

  return {
    input,
    validation,
    preprocessedData,
    baselineData,
    detectedPeaks,
    candidates,
    conflicts,
    interpretation,
    executionLog,
    parameterImpact,
    fusionResult,
  };
}
