/** Display-only rounding. Never use these strings as processing or persistence input. */
export function formatXpsIntensity(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const magnitude = Math.abs(value);
  if (magnitude > 0 && (magnitude < 0.01 || magnitude >= 1e6)) return value.toExponential(2);
  return value.toFixed(2).replace(/\.?0+$/, '') || '0';
}
export function formatXpsPosition(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(2);
}
export function formatXpsPeakLabel(label: string | undefined, position: number): string | undefined {
  return label && /^Peak at .* eV$/.test(label) ? `Peak at ${formatXpsPosition(position)} eV` : label;
}

/** Keep visible and accessibility inspection text bound to the selected record. */
export function formatXpsPeakInspection(peak: {position: number; intensity: number; fwhm?: number}, intensityLabel: string): string {
  return `Peak candidate ${formatXpsPosition(peak.position)} eV · Intensity ${formatXpsIntensity(peak.intensity)} ${intensityLabel} · FWHM ${peak.fwhm === undefined ? 'unavailable' : `${formatXpsPosition(peak.fwhm)} eV`}`;
}
