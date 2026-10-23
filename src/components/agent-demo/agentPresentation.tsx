import React from 'react';
import { formatFtirIntensity } from '../../utils/ftirSignalRepresentation';
import { formatScientificMeasurement } from '../../utils/scientificPresentation';

export const AGENT_MEASUREMENT_DISPLAY_NOTE = 'Measurement display is rounded for readability, not instrument precision or uncertainty. Exact recorded values remain unchanged and are available in Details and Trace.';

/** Shared, presentation-only policy. Never feed display strings into calculation or persistence. */
export function formatAgentMeasurement(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not recorded';
  // Reuse existing scientific formatters: four significant digits, scientific notation at extremes.
  return Math.abs(value) >= 1e6 ? formatScientificMeasurement(value) : formatFtirIntensity(value);
}

export function displayAgentValue(value: unknown): string {
  if (value == null || (typeof value === 'number' && !Number.isFinite(value)) || (typeof value === 'string' && !value.trim())) return 'Not recorded';
  if (Array.isArray(value)) return value.length ? value.map(displayAgentValue).join(', ') : 'Not recorded';
  return String(value);
}

export function displayAgentReferenceList(value: unknown): string {
  return value == null || (Array.isArray(value) && !value.length) || (typeof value === 'string' && !value.trim())
    ? 'None recorded' : displayAgentValue(value);
}

export const referenceListFields = new Set(['supportingBands', 'overlappingGroups', 'supportingModes', 'overlappingModes']);

/** Exact number is an inspection aid, not an assertion of measured accuracy. */
export function AgentMeasurement({ value }: { value: unknown }) {
  return <span title={typeof value === 'number' && Number.isFinite(value) ? `Exact recorded value: ${String(value)}` : undefined}>{formatAgentMeasurement(value)}</span>;
}

export const measuredAgentFields = new Set(['position', 'ramanShift', 'wavenumber', 'bindingEnergy', 'intensity', 'rawIntensity', 'prominence', 'fwhm', 'area']);
