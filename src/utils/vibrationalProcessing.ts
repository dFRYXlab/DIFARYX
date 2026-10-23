/** Guards and measurements for the existing FTIR/Raman array runners. No storage. */
export type SpectralPoint = { x: number; y: number };

export function validateSpectralInput(axis: number[], intensity: number[], technique: string): void {
  if (axis.length < 3 || axis.length !== intensity.length) {
    throw new Error(`INVALID_SCIENTIFIC_INPUT: ${technique} requires at least three paired points.`);
  }
  const direction = Math.sign(axis[1] - axis[0]);
  for (let i = 0; i < axis.length; i++) {
    if (!Number.isFinite(axis[i]) || !Number.isFinite(intensity[i]) ||
        (i > 0 && Math.sign(axis[i] - axis[i - 1]) !== direction) || direction === 0) {
      throw new Error(`INVALID_SCIENTIFIC_INPUT: ${technique} requires finite intensities and a strictly monotonic cm⁻¹ axis.`);
    }
  }
}

export function validateSpectralParameters(input: {
  baselineMethod: string; polynomialOrder: number; baselineIterations: number;
  smoothingMethod: string; smoothingWindowSize: number; smoothingPolynomialOrder: number;
  prominence: number; minHeight: number; minDistance: number;
}, points: SpectralPoint[]): void {
  if (input.baselineMethod === 'ALS') {
    throw new Error('UNSUPPORTED_BASELINE_METHOD: ALS is unavailable. No Rolling Ball substitution was performed. Select Rubberband, Polynomial or None.');
  }
  if (!['Rubberband', 'Polynomial', 'Rolling Ball', 'None'].includes(input.baselineMethod)) {
    throw new Error(`UNSUPPORTED_BASELINE_METHOD: ${input.baselineMethod}`);
  }
  if (!['None', 'Moving Average', 'Savitzky-Golay'].includes(input.smoothingMethod)) {
    throw new Error(`UNSUPPORTED_SMOOTHING_METHOD: ${input.smoothingMethod}`);
  }
  for (const [name, value] of [['prominence', input.prominence], ['minimum height', input.minHeight]] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`INVALID_PROCESSING_PARAMETER: ${name} must be between 0 and 1.`);
  }
  if (!Number.isFinite(input.minDistance) || input.minDistance < 1 || input.minDistance > 50) throw new Error('INVALID_PROCESSING_PARAMETER: minimum distance must be between 1 and 50 cm⁻¹.');
  if (input.baselineMethod === 'Polynomial' && (!Number.isInteger(input.polynomialOrder) || input.polynomialOrder < 1 || input.polynomialOrder > 8 || input.polynomialOrder >= points.length)) {
    throw new Error('INVALID_PROCESSING_PARAMETER: polynomial order must be an integer from 1 to 8, smaller than the point count.');
  }
  if (!Number.isInteger(input.baselineIterations) || input.baselineIterations < 1 || input.baselineIterations > 100) {
    throw new Error('INVALID_PROCESSING_PARAMETER: baseline iterations must be an integer from 1 to 100.');
  }
  if (input.smoothingMethod !== 'None') {
    if (points.length < 5) throw new Error('INVALID_PROCESSING_PARAMETER: smoothing requires at least five points; select None.');
    if (!Number.isInteger(input.smoothingWindowSize) || input.smoothingWindowSize < 3 || input.smoothingWindowSize > 25 || input.smoothingWindowSize % 2 !== 1 || input.smoothingWindowSize > points.length) {
      throw new Error('INVALID_PROCESSING_PARAMETER: smoothing window must be odd, between 3 and 25, and no larger than the point count.');
    }
    if (input.smoothingMethod === 'Savitzky-Golay') {
      if (!Number.isInteger(input.smoothingPolynomialOrder) || input.smoothingPolynomialOrder < 1 || input.smoothingPolynomialOrder >= input.smoothingWindowSize) {
        throw new Error('INVALID_PROCESSING_PARAMETER: smoothing polynomial order must be positive and smaller than the window.');
      }
      const step = points[1].x - points[0].x;
      if (points.slice(2).some((p, i) => Math.abs((p.x - points[i + 1].x) - step) > Math.abs(step) * 0.02)) {
        throw new Error('UNSUPPORTED_SAMPLING: Savitzky-Golay requires uniformly spaced points (2% tolerance). Select Moving Average or None.');
      }
    }
  }
}

/** Half-height crossings of the processed trace, linearly interpolated, not a fit.
 * A truncated peak has no measured FWHM. No profile-based area is invented. */
export function measuredFwhm(points: SpectralPoint[], index: number): number | undefined {
  const half = points[index].y / 2;
  let left = index, right = index;
  while (left > 0 && points[left].y > half) left--;
  while (right < points.length - 1 && points[right].y > half) right++;
  if (points[left].y > half || points[right].y > half || left === index || right === index) return undefined;
  const crossing = (a: SpectralPoint, b: SpectralPoint) => a.x + (half - a.y) * (b.x - a.x) / (b.y - a.y);
  return Math.abs(crossing(points[right], points[right - 1]) - crossing(points[left], points[left + 1]));
}

export function localProminence(points: SpectralPoint[], index: number): number {
  // Existing 50-sample local window; use the higher of the two valley floors.
  const left = Math.min(...points.slice(Math.max(0, index - 50), index + 1).map(p => p.y));
  const right = Math.min(...points.slice(index, Math.min(points.length, index + 51)).map(p => p.y));
  return points[index].y - Math.max(left, right);
}

export function assertVibrationalAxes(xLabel: string | undefined, yLabel: string | undefined, technique: 'ftir' | 'raman'): void {
  if (xLabel && /eV|2theta|2θ|wavelength|\bnm\b/i.test(xLabel)) {
    throw new Error('INCOMPATIBLE_SPECTRAL_AXIS: processing requires wavenumber / Raman shift in cm⁻¹.');
  }
  if (technique === 'ftir' && yLabel && /reflectance/i.test(yLabel)) {
    throw new Error('UNSUPPORTED_FTIR_REPRESENTATION: reflectance is not transmittance; no processing result was computed.');
  }
}
