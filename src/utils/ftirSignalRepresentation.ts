/** Explicit FTIR source representation and the standard decadic conversion. */
export type FtirSourceRepresentation = 'Absorbance' | 'Percent transmittance';

export function resolveFtirSourceRepresentation(label: string | undefined): FtirSourceRepresentation {
  const value = label?.trim() ?? '';
  if (/reflectance/i.test(value)) {
    throw new Error('UNSUPPORTED_FTIR_REPRESENTATION: reflectance is not transmittance; no conversion or processing result was created.');
  }
  if (/absorbance/i.test(value) && /transmittance|%\s*T\b/i.test(value)) {
    throw new Error('UNKNOWN_FTIR_REPRESENTATION: source metadata ambiguously names both absorbance and transmittance.');
  }
  if ((/transmittance/i.test(value) && /%|percent/i.test(value)) || /^%\s*T$/i.test(value)) return 'Percent transmittance';
  if (/absorbance/i.test(value) && !/%|transmittance/i.test(value)) return 'Absorbance';
  throw new Error('UNKNOWN_FTIR_REPRESENTATION: source metadata must explicitly identify absorbance or percent transmittance (%T). No representation was inferred from signal values.');
}

/** Adapter only copies the source; conversion is executed and logged by the runner. */
export function ftirSignalFromSource(points: ReadonlyArray<{ x: number; y: number }>, intensityLabel: string | undefined) {
  const representation = resolveFtirSourceRepresentation(intensityLabel);
  return {
    wavenumber: points.map(p => p.x),
    absorbance: representation === 'Absorbance' ? points.map(p => p.y) : [],
    ...(representation === 'Percent transmittance' ? { percentTransmittance: points.map(p => p.y) } : {}),
    representationEvidence: `Source intensity-axis label: ${intensityLabel}`,
  };
}

export function percentTransmittanceToAbsorbance(values: ReadonlyArray<number>): number[] {
  return values.map((value, index) => {
    if (!Number.isFinite(value) || value <= 0 || value > 100) {
      throw new Error(`INVALID_FTIR_TRANSMITTANCE: point ${index + 1} must have finite 0 < %T ≤ 100. Zero/negative values have no finite absorbance; values above 100%T require reference/measurement correction. No clamping was performed.`);
    }
    // A = -log10(%T / 100). Equivalent form avoids underflow for tiny positive %T.
    return 2 - Math.log10(value);
  });
}

export function processedFtirIntensityLabel(normalization?: unknown): string {
  return normalization && normalization !== 'None'
    ? `Processed absorbance (${normalization} normalized)` : 'Processed absorbance (dimensionless)';
}

/** Preserve meaningful sub-unit absorbance values in scientific displays. */
export function formatFtirIntensity(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  return Math.abs(value) < 0.001 ? value.toExponential(2) : String(Number(value.toPrecision(4)));
}
