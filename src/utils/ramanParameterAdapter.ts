/**
 * Raman Parameter Adapter
 *
 * Converts parameter state effectiveValues to RamanProcessingParams format
 * for use with runRamanProcessing.
 */

import type { RamanProcessingParams } from '../agents/ramanAgent/types';
import type { TechniqueParameterValue } from '../data/techniqueWorkspaceContent';
import { readParameterState } from './parameterStateManager';

/**
 * Convert parameter state effective values to RamanProcessingParams
 */
export function convertToRamanProcessingParams(
  effectiveValues: Record<string, TechniqueParameterValue>
): RamanProcessingParams | undefined {
  const params: RamanProcessingParams = {};
  const mapping = {"baselineMethod": "baselineMethod", "smoothingMethod": "smoothingMethod", "smoothingWindow": "smoothingWindowSize", "peakThreshold": "peakProminence", "minimumDistance": "peakMinDistance", "polynomialOrder": "polynomialOrder"} as const;
  for (const [control, target] of Object.entries(mapping)) {
    const value = effectiveValues[control];
    if (value !== undefined && value !== null) Object.assign(params, { [target]: value });
  }
  return Object.keys(params).length ? params : undefined;
}

/**
 * Get Raman processing params for a project
 */
export function getRamanProcessingParams(
  projectId: string,
  datasetId?: string
): RamanProcessingParams | undefined {
  const paramState = readParameterState(projectId, 'raman', datasetId);
  return convertToRamanProcessingParams(paramState.effectiveValues);
}

/**
 * Get parameter snapshot for logging/provenance
 */
export interface RamanParameterSnapshot {
  projectId: string;
  technique: 'raman';
  datasetId?: string;
  effectiveValues: Record<string, TechniqueParameterValue>;
  processingParams: RamanProcessingParams | undefined;
  hasOverrides: boolean;
  overrideCount: number;
  lastUpdatedBy: 'workspace' | 'agent' | 'system';
  updatedAt: string;
  version: number;
}

export function getRamanParameterSnapshot(
  projectId: string,
  datasetId?: string
): RamanParameterSnapshot {
  const paramState = readParameterState(projectId, 'raman', datasetId);
  const processingParams = convertToRamanProcessingParams(paramState.effectiveValues);

  return {
    projectId,
    technique: 'raman',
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
