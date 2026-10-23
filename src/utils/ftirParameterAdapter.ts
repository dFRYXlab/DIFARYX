/**
 * FTIR Parameter Adapter
 *
 * Converts parameter state effectiveValues to FtirProcessingParams format
 * for use with runFtirProcessing.
 */

import type { FtirProcessingParams } from '../agents/ftirAgent/types';
import type { TechniqueParameterValue } from '../data/techniqueWorkspaceContent';
import { readParameterState } from './parameterStateManager';

/**
 * Convert parameter state effective values to FtirProcessingParams
 */
export function convertToFtirProcessingParams(
  effectiveValues: Record<string, TechniqueParameterValue>
): FtirProcessingParams | undefined {
  const params: FtirProcessingParams = {};
  const mapping = {"baselineMethod": "baselineMethod", "smoothingMethod": "smoothingMethod", "smoothingWindow": "smoothingWindowSize", "bandThreshold": "bandProminence", "minimumBandDistance": "bandMinDistance", "normalization": "normalization", "wavenumberMin": "wavenumberMin", "wavenumberMax": "wavenumberMax", "signalRepresentation": "signalMode", "peakDirection": "peakDirection"} as const;
  for (const [control, target] of Object.entries(mapping)) {
    const value = effectiveValues[control];
    if (value !== undefined && value !== null) Object.assign(params, { [target]: value });
  }
  return Object.keys(params).length ? params : undefined;
}

/**
 * Get FTIR processing params for a project
 */
export function getFtirProcessingParams(
  projectId: string,
  datasetId?: string
): FtirProcessingParams | undefined {
  const paramState = readParameterState(projectId, 'ftir', datasetId);
  return convertToFtirProcessingParams(paramState.effectiveValues);
}

/**
 * Get parameter snapshot for logging/provenance
 */
export interface FtirParameterSnapshot {
  projectId: string;
  technique: 'ftir';
  datasetId?: string;
  effectiveValues: Record<string, TechniqueParameterValue>;
  processingParams: FtirProcessingParams | undefined;
  hasOverrides: boolean;
  overrideCount: number;
  lastUpdatedBy: 'workspace' | 'agent' | 'system';
  updatedAt: string;
  version: number;
}

export function getFtirParameterSnapshot(
  projectId: string,
  datasetId?: string
): FtirParameterSnapshot {
  const paramState = readParameterState(projectId, 'ftir', datasetId);
  const processingParams = convertToFtirProcessingParams(paramState.effectiveValues);

  return {
    projectId,
    technique: 'ftir',
    datasetId,
    effectiveValues: paramState.effectiveValues,
    processingParams,
    hasOverrides: Object.keys(paramState.overrides).length > 0,
    overrideCount: Object.keys(paramState.overrides).length,
    lastUpdatedBy: paramState.lastUpdatedBy,
    updatedAt: paramState.updatedAt,
    version: paramState.version,
  };
}
