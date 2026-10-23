import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, BookOpen, CheckCircle2, FileText, LockKeyhole, Play, Save, Upload, X } from 'lucide-react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { Graph } from '../components/ui/Graph';
import { useAuth } from '../contexts/AuthContext';
import { LockedScientificContext } from '../components/locked-context/LockedScientificContext';
import {
  DEFAULT_PROJECT_ID,
  Technique,
  demoProjects,
  getDatasetsByTechnique,
  getNotebookPath,
  getProject,
  getDataset,
  getWorkspaceRoute,
  type DemoDataset,
  type DemoPeak,
  type DemoProject,
  type TechniqueMetadata,
  type ProcessingRun,
} from '../data/demoProjects';
import { formatChemicalFormula } from '../utils';
import { evaluateFusionEngine, type FusedFinding, type FusionTier, type EvidenceNode, type FusionResult } from '../engines/fusionEngine';
import type { UniversalEvidenceNode } from '../types/universalEvidence';
import { resolveFusionSource, fusionObservationNodes, fusionTechniqueBoundary, fusionIntensityLabel } from '../utils/fusionSourceSelection';
import { formatScientificMeasurement, formatScientificTimestamp, MEASUREMENT_DISPLAY_NOTE } from '../utils/scientificPresentation';
import {
  getLatestProcessingResult,
  type ProcessingResult,
} from '../data/workflowPipeline';
import {
  readAllXrdBackendEvidenceResults,
  type XRDBackendEvidenceRecord,
} from '../data/xrdBackendEvidence';
import {
  readXpsElementEvidenceForProject,
  type XpsElementEvidenceRecord,
} from '../data/xpsElementEvidence';
import { getProcessingRuns } from '../data/demoProjects';
import {
  readProjectWorkspaceParameters,
} from '../utils/workspaceParameterOverrides';
import { getProjectTechniques } from '../utils/projectEvidence';
import {
  AXIS_DEFAULTS_BY_TECHNIQUE,
  BETA_TECHNIQUES,
  CLAIM_BOUNDARY_BY_TECHNIQUE,
  EVIDENCE_ROLE_BY_TECHNIQUE,
  FEATURE_TABLE_TITLES,
  INSUFFICIENT_EVIDENCE_MESSAGE,
  QUALITY_LABELS,
  createUploadedSignalRun,
  getUploadedSignalStorageStatus,
  mapUploadedSignalColumns,
  parseUploadedSignalText,
  persistCanonicalUploadedDataset,
  readUploadedSignalRuns,
  updateUploadedDatasetDerivedState,
  type ParsedUploadedSignalSuccess,
  type Technique as UploadedTechnique,
  type UploadedSignalRun,
} from '../data/uploadedSignalRuns';
import {
  demoProjectRegistry,
  getRegistryProject,
  isKnownProjectId,
  normalizeRegistryProjectId,
  agreementLabel,
  agreementBadgeClass,
  jobTypeLabel,
  jobTypeBadgeClass,
  claimStatusLabel,
} from '../data/demoProjectRegistry';
import {
  getConditionBoundaryNotes,
  getConditionLockStatusLabel,
  getLatestExperimentConditionLock,
} from '../data/experimentConditionLock';
import { getProjectEvidenceSnapshot } from '../utils/evidenceSnapshot';
import {
  createEvidenceBundleFromSnapshot,
  getEvidenceBundleBadgeLabel,
  getTechniqueCoverageFromBundle,
} from '../runtime/evidenceBundle';
import {
  getStoredWorkspaceMode,
  setWorkspaceMode,
} from '../utils/workspaceMode';
import {
  buildEvidenceRouteSearch,
  getEvidenceRouteContext,
  type EvidenceRouteContext,
} from '../utils/evidenceRouteContext';
import { runWhenIdle } from '../utils/idle';

export type SampleProvenanceTier =
  | 'EXPLICIT_STABLE_IDENTITY'
  | 'EXPLICIT_SAMPLE_NAME'
  | 'DISPLAY_FALLBACK'
  | 'PROJECT_FALLBACK'
  | 'FILENAME_FALLBACK'
  | 'SENTINEL'
  | 'MISSING';

export type SampleAlignmentState = 'ALIGNED' | 'UNVERIFIED' | 'MISMATCHED';

export type SampleIdentitySourceType =
  | 'stable_id'
  | 'dataset_sample_name'
  | 'uploaded_run_identity'
  | 'route_param'
  | 'session_param'
  | 'project_fallback'
  | 'filename_fallback'
  | 'display_fallback'
  | 'sentinel'
  | 'missing'
  | 'unspecified';

export interface SampleIdentityInput {
  value?: string | null;
  sourceType?: SampleIdentitySourceType;
  datasetId?: string;
  technique?: string;
}

export interface SampleProvenanceClassification {
  tier: SampleProvenanceTier;
  value: string;
  isExplicit: boolean;
  sourceType?: SampleIdentitySourceType;
}

const SENTINEL_VALUES = new Set([
  'unknown sample',
  'unassigned',
  'unknown',
  'none',
  'n/a',
  'na',
  'undefined',
  'null',
  'test sample',
  'sample',
  'default',
]);

const DISPLAY_FALLBACK_VALUES = new Set([
  'selected sample',
  'current specimen',
  'display sample',
  'demo sample',
  'workspace specimen',
]);

export function classifySampleProvenance(
  input: string | SampleIdentityInput | undefined | null,
  project?: { title?: string; name?: string; material?: string; materialSystem?: string }
): SampleProvenanceClassification {
  const isInputObj = typeof input === 'object' && input !== null;
  const rawValue = isInputObj ? input.value : input;
  const sourceType = isInputObj ? input.sourceType : undefined;

  if (!rawValue || typeof rawValue !== 'string') {
    return { tier: 'MISSING', value: '', isExplicit: false, sourceType: sourceType || 'missing' };
  }
  const trimmed = rawValue.trim();
  if (trimmed.length === 0 || sourceType === 'missing') {
    return { tier: 'MISSING', value: '', isExplicit: false, sourceType: sourceType || 'missing' };
  }

  const lower = trimmed.toLowerCase();

  // 1. Sentinels (by explicit source or value match)
  if (sourceType === 'sentinel' || SENTINEL_VALUES.has(lower)) {
    return { tier: 'SENTINEL', value: trimmed, isExplicit: false, sourceType: sourceType || 'sentinel' };
  }

  // 2. Display fallbacks
  if (sourceType === 'display_fallback' || DISPLAY_FALLBACK_VALUES.has(lower)) {
    return { tier: 'DISPLAY_FALLBACK', value: trimmed, isExplicit: false, sourceType: sourceType || 'display_fallback' };
  }

  // 3. Filename fallback
  if (sourceType === 'filename_fallback' || /\.(csv|xy|txt|dat|json|raw|xrdml|ras|spc)$/i.test(trimmed)) {
    return { tier: 'FILENAME_FALLBACK', value: trimmed, isExplicit: false, sourceType: sourceType || 'filename_fallback' };
  }

  // 4. Project fallback: applies when the identity was actually derived from project metadata as fallback
  if (sourceType === 'project_fallback') {
    return { tier: 'PROJECT_FALLBACK', value: trimmed, isExplicit: false, sourceType: 'project_fallback' };
  }

  // 5. Explicit stable identity
  if (
    sourceType === 'stable_id' ||
    /^(SMP|SAM|SPEC|BATCH|SAMPLE|ID|REF)[-_][A-Za-z0-9-_]+/i.test(trimmed) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
  ) {
    return { tier: 'EXPLICIT_STABLE_IDENTITY', value: trimmed, isExplicit: true, sourceType: sourceType || 'stable_id' };
  }

  // 6. Explicit sample name
  return { tier: 'EXPLICIT_SAMPLE_NAME', value: trimmed, isExplicit: true, sourceType: sourceType || 'dataset_sample_name' };
}

export interface SampleAlignmentItem {
  technique: string;
  sampleValue?: string | null;
  sourceType?: SampleIdentitySourceType;
  datasetId?: string;
}

export function checkSampleAlignment(
  items: (SampleAlignmentItem | { technique: string; sampleValue?: string | null })[],
  project?: { title?: string; name?: string; material?: string; materialSystem?: string }
): {
  state: SampleAlignmentState;
  sampleName?: string;
  reason: string;
  classifications: Record<string, SampleProvenanceClassification>;
} {
  const classifications: Record<string, SampleProvenanceClassification> = {};
  if (!items || items.length === 0) {
    return {
      state: 'UNVERIFIED',
      reason: 'No technique datasets provided for alignment.',
      classifications,
    };
  }

  for (const item of items) {
    const input: SampleIdentityInput = {
      value: item.sampleValue,
      sourceType: 'sourceType' in item ? (item.sourceType as SampleIdentitySourceType) : undefined,
      technique: item.technique,
      datasetId: 'datasetId' in item ? (item as SampleAlignmentItem).datasetId : undefined,
    };
    classifications[item.technique] = classifySampleProvenance(input, project);
  }

  const nonExplicit = items.filter((it) => !classifications[it.technique].isExplicit);
  if (nonExplicit.length > 0) {
    const details = nonExplicit.map((it) => `${it.technique} (${classifications[it.technique].tier})`).join(', ');
    return {
      state: 'UNVERIFIED',
      reason: `Sample identity unverified across techniques: ${details}`,
      classifications,
    };
  }

  const explicitValues = items.map((it) => classifications[it.technique].value.trim());
  const normalizedSet = new Set(explicitValues.map((v) => v.toLowerCase()));

  if (normalizedSet.size === 1) {
    return {
      state: 'ALIGNED',
      sampleName: explicitValues[0],
      reason: `Sample identity aligned across all techniques: ${explicitValues[0]}`,
      classifications,
    };
  }

  return {
    state: 'MISMATCHED',
    reason: `Mismatched sample identities across techniques: ${items.map((it) => `${it.technique}=${classifications[it.technique].value}`).join(', ')}`,
    classifications,
  };
}

export type DatasetResolutionResult =
  | { state: 'EXPLICIT_ROUTE_DATASET'; dataset: DemoDataset }
  | { state: 'EXPLICIT_SESSION_DATASET'; dataset: DemoDataset }
  | { state: 'UNIQUE_ACTIVE_DATASET'; dataset: DemoDataset }
  | { state: 'SAMPLE_MISMATCH'; dataset?: undefined; reason: string }
  | { state: 'AMBIGUOUS_DATASET_SELECTION'; dataset?: undefined; candidates: DemoDataset[]; reason: string }
  | { state: 'UNVERIFIED_SAMPLE'; dataset?: undefined; reason: string }
  | { state: 'NO_DATASET'; dataset?: undefined };

export function resolveActiveDataset(
  project: { id: string; title?: string; name?: string; material?: string; materialSystem?: string },
  technique: Technique,
  searchParams?: URLSearchParams | Record<string, string | null>,
  sampleAlignment?: { state: SampleAlignmentState; sampleName?: string }
): DatasetResolutionResult {
  const allTechniqueDatasets = getDatasetsByTechnique(project.id, technique);
  if (!allTechniqueDatasets || allTechniqueDatasets.length === 0) {
    return { state: 'NO_DATASET' };
  }

  const getParam = (key: string): string | null => {
    if (!searchParams) return null;
    if (typeof (searchParams as URLSearchParams).get === 'function') {
      return (searchParams as URLSearchParams).get(key);
    }
    return (searchParams as Record<string, string | null>)[key] ?? null;
  };

  const techniqueDatasetId = getParam(`${technique.toLowerCase()}DatasetId`);
  const genericDatasetId = getParam('dataset') || getParam('datasetId');
  const genericDataset = genericDatasetId ? getDataset(genericDatasetId) : null;
  if (genericDatasetId && (!genericDataset || genericDataset.projectId !== project.id)) {
    return { state: 'NO_DATASET' };
  }
  const routeDatasetId = techniqueDatasetId || (genericDataset?.technique === technique ? genericDatasetId : null);
  if (routeDatasetId) {
    const matched = allTechniqueDatasets.find((d) => d.id === routeDatasetId);
    if (matched) {
      if (sampleAlignment?.state === 'MISMATCHED'
        || (sampleAlignment?.state === 'ALIGNED' && sampleAlignment.sampleName
          && matched.sampleName.trim().toLowerCase() !== sampleAlignment.sampleName.trim().toLowerCase())) {
        return { state: 'SAMPLE_MISMATCH', reason: 'Selected dataset does not match the active sample metadata.' };
      }
      return { state: 'EXPLICIT_ROUTE_DATASET', dataset: matched };
    }
    return { state: 'NO_DATASET' };
  }

  const sessionId = getParam('upload') || getParam('uploadedRunId') || getParam('sessionId') || getParam('analysisId');
  if (sessionId) {
    const matched = allTechniqueDatasets.find((d) => d.id === sessionId || d.savedRuns?.includes(sessionId));
    if (matched) {
      if (sampleAlignment?.state === 'MISMATCHED'
        || (sampleAlignment?.state === 'ALIGNED' && sampleAlignment.sampleName
          && matched.sampleName.trim().toLowerCase() !== sampleAlignment.sampleName.trim().toLowerCase())) {
        return { state: 'SAMPLE_MISMATCH', reason: 'Selected session dataset does not match the active sample metadata.' };
      }
      return { state: 'EXPLICIT_SESSION_DATASET', dataset: matched };
    }
  }

  if (sampleAlignment?.state === 'ALIGNED' && sampleAlignment.sampleName) {
    const targetSample = sampleAlignment.sampleName.trim().toLowerCase();
    const matchingDatasets = allTechniqueDatasets.filter((d) => {
      const s1 = (d.sampleName || '').trim().toLowerCase();
      const s2 = (d.metadata?.sampleName || '').trim().toLowerCase();
      return s1 === targetSample || s2 === targetSample;
    });

    if (matchingDatasets.length === 1) {
      return { state: 'UNIQUE_ACTIVE_DATASET', dataset: matchingDatasets[0] };
    }
    if (matchingDatasets.length === 0) {
      return {
        state: 'SAMPLE_MISMATCH',
        reason: `No dataset for ${technique} matches active sample identity "${sampleAlignment.sampleName}".`,
      };
    }
    return {
      state: 'AMBIGUOUS_DATASET_SELECTION',
      candidates: matchingDatasets,
      reason: `Multiple (${matchingDatasets.length}) datasets found for ${technique} with sample "${sampleAlignment.sampleName}". Select an explicit dataset.`,
    };
  }

  if (sampleAlignment?.state === 'MISMATCHED') {
    return {
      state: 'SAMPLE_MISMATCH',
      reason: (sampleAlignment as any).reason || 'Sample identity mismatch across techniques.',
    };
  }

  if (allTechniqueDatasets.length > 1) {
    return {
      state: 'AMBIGUOUS_DATASET_SELECTION',
      candidates: allTechniqueDatasets,
      reason: `Multiple (${allTechniqueDatasets.length}) datasets available for ${technique}, but sample identity is unverified.`,
    };
  }

  return {
    state: 'UNVERIFIED_SAMPLE',
    reason: `Dataset exists for ${technique}, but sample identity is unverified. Fusion requires proven sample alignment.`,
  };
}
/**
 * Verifies whether a persisted XRD backend evidence record is truthfully bound
 * to the resolved active dataset and sample context.
 *
 * Rules:
 * 1. Project match alone is NOT sufficient.
 * 2. Record must have narrow binding (uploadedRunId, matching fileName, or matching sample).
 * 3. If uploadedRunId is present, it MUST match dataset.id.
 * 4. If fileName is present and dataset has fileName, they MUST match.
 * 5. If record carries sample identity, it MUST match targetSample.
 */
export function isXrdBackendRecordBoundToActiveDataset(
  record: XRDBackendEvidenceRecord,
  dataset: DemoDataset,
  targetSample?: string | null,
): boolean {
  if (!record || !dataset) return false;
  if (record.projectId !== dataset.projectId) return false;

  const hasUploadedRunId = Boolean(record.uploadedRunId);
  const hasMatchingFileName = Boolean(
    record.fileName && dataset.fileName && record.fileName.trim() === dataset.fileName.trim()
  );
  const recordSample = (
    record.datasetContextEcho?.sample_name ||
    record.datasetContextEcho?.sample_id ||
    ''
  )?.trim();
  const normalizedTargetSample = targetSample?.trim();

  // Rule: Project match alone is NOT sufficient.
  // If record contains only projectId and cannot be bound more narrowly: EXCLUDE.
  if (!hasUploadedRunId && !hasMatchingFileName && !recordSample) {
    return false;
  }

  // If uploadedRunId is present, it MUST match dataset.id
  if (hasUploadedRunId && record.uploadedRunId !== dataset.id) {
    return false;
  }

  // If fileName is present and dataset has fileName, they MUST match
  if (record.fileName && dataset.fileName && record.fileName.trim() !== dataset.fileName.trim()) {
    return false;
  }

  // If record carries sample identity, it MUST match the active target sample
  if (recordSample && normalizedTargetSample) {
    if (recordSample.toLowerCase() !== normalizedTargetSample.toLowerCase()) {
      return false;
    }
  }

  return (
    (hasUploadedRunId && record.uploadedRunId === dataset.id) ||
    hasMatchingFileName ||
    Boolean(
      recordSample &&
        normalizedTargetSample &&
        recordSample.toLowerCase() === normalizedTargetSample.toLowerCase()
    )
  );
}

/**
 * Verifies whether a persisted ProcessingResult is truthfully bound
 * to the resolved active dataset and sample context.
 *
 * Rules:
 * 1. Project match alone is NOT sufficient.
 * 2. Result must have technique === 'XRD'.
 * 3. Result must have explicit non-empty sampleId.
 * 4. sampleId MUST match targetSample.
 */
export function isProcessingResultBoundToActiveDataset(
  result: ProcessingResult | null | undefined,
  dataset: DemoDataset,
  targetSample?: string | null,
): boolean {
  if (!result || !dataset) return false;
  if (result.projectId !== dataset.projectId) return false;
  if (result.technique !== 'XRD') return false;

  const resultSample = result.sampleId?.trim();
  const normalizedTargetSample = targetSample?.trim();

  if (!resultSample || !normalizedTargetSample) {
    return false;
  }

  return resultSample.toLowerCase() === normalizedTargetSample.toLowerCase();
}

/**
 * Verifies whether a persisted XPS element evidence record is truthfully bound
 * to the resolved active dataset and sample context.
 *
 * Rules:
 * 1. Project match alone is NOT sufficient.
 * 2. Record must have narrow binding (datasetId, sourceId, sampleName, or sampleId).
 * 3. If record carries only projectId and cannot distinguish specimens: EXCLUDE
 * 4. If datasetId is present, it MUST match dataset.id.
 * 5. If sample identity is present, it MUST match targetSample.
 */
export function isXpsRecordBoundToActiveDataset(
  record: XpsElementEvidenceRecord,
  dataset: DemoDataset,
  targetSample?: string | null,
): boolean {
  if (!record || !dataset) return false;
  if (record.projectId !== dataset.projectId) return false;

  const recDatasetId =
    (record as any).datasetId ||
    (record as any).evidence?.datasetId ||
    (record as any).evidence?.sourceId;
  const recSample = (
    (record as any).sampleName ||
    (record as any).sampleId ||
    (record as any).evidence?.sampleName ||
    (record as any).evidence?.sampleId ||
    ''
  )?.trim();
  const normalizedTargetSample = targetSample?.trim();

  // Rule: Project match alone is NOT sufficient.
  // If record contains only projectId and cannot be bound more narrowly: EXCLUDE
  if (!recDatasetId && !recSample) {
    return false;
  }

  // If datasetId is present, it MUST match dataset.id
  if (recDatasetId && recDatasetId !== dataset.id) {
    return false;
  }

  // If sample is present, it MUST match targetSample
  if (recSample && normalizedTargetSample) {
    if (recSample.toLowerCase() !== normalizedTargetSample.toLowerCase()) {
      return false;
    }
  }

  return Boolean(
    (recDatasetId && recDatasetId === dataset.id) ||
      (recSample &&
        normalizedTargetSample &&
        recSample.toLowerCase() === normalizedTargetSample.toLowerCase())
  );
}


export function getUnitForTechnique(technique: Technique): string {
  switch (technique) {
    case 'XRD':
      return '°2θ';
    case 'FTIR':
    case 'Raman':
      return 'cm⁻¹';
    case 'XPS':
      return 'eV';
    default:
      return 'a.u.';
  }
}

export const CROSS_TECH_TABS = ['fusion', 'matrix'] as const;
export type CrossTechTab = (typeof CROSS_TECH_TABS)[number];

// Cross-tech evidence types
interface CrossTechEvidence {
  id: string;
  technique: Technique;
  description: string;
  linkedEvidenceIds: string[];
  claimId?: string;
  xValue?: number | number[];
  xUnit?: string;
  highlightLabel?: string;
  highlightRole?: 'primary' | 'supporting';
}

interface CrossTechClaim {
  id: string;
  title: string;
  description: string;
  linkedEvidenceIds: string[];
  interpretation?: string;
  evidenceBasis?: string;
  limitations?: string;
  recommendedValidation?: string;
}

interface MatrixCell {
  claimId: string;
  technique: Technique;
  status: 'Supports' | 'Context' | 'Ambiguous' | 'Not addressed' | 'Potential limitation';
  evidenceId?: string;
}

interface GraphHighlight {
  position: number;
  intensity: number;
  label?: string;
  role: 'selected' | 'linked';
}

const INTELLIGENCE_TABS = CROSS_TECH_TABS;
type IntelligenceTab = CrossTechTab;

// Local interaction anchors for graph highlighting. Project claims and summaries come from the registry.
const demoEvidenceItems: CrossTechEvidence[] = [
  {
    id: 'raman-a1g',
    technique: 'Raman',
    description: 'A1g mode at ~690 cm-1 characteristic of spinel structure',
    linkedEvidenceIds: ['xrd-spinel', 'ftir-mo-band'],
    claimId: 'spinel-ferrite',
    xValue: 690,
    xUnit: 'cm-1',
    highlightLabel: 'A1g spinel',
    highlightRole: 'primary',
  },
  {
    id: 'xrd-spinel',
    technique: 'XRD',
    description: 'Spinel phase reflections at 2theta = 30.1, 35.5, 43.2, 57.1 deg',
    linkedEvidenceIds: ['raman-a1g'],
    claimId: 'spinel-ferrite',
    xValue: [30.1, 35.5, 43.2, 57.1],
    xUnit: '2theta',
    highlightLabel: 'Spinel reflections',
    highlightRole: 'primary',
  },
  {
    id: 'xps-surface',
    technique: 'XPS',
    description: 'Metal 2p and iron 2p regions provide oxidation-state context',
    linkedEvidenceIds: ['ftir-mo-band'],
    claimId: 'oxidation-state',
    xValue: [933.8, 710.5],
    xUnit: 'eV',
    highlightLabel: 'Surface chemistry',
    highlightRole: 'primary',
  },
  {
    id: 'ftir-mo-band',
    technique: 'FTIR',
    description: 'Metal-oxygen stretching band at 580 cm-1 supports ferrite framework context',
    linkedEvidenceIds: ['raman-a1g', 'xps-surface'],
    claimId: 'metal-oxygen',
    xValue: 580,
    xUnit: 'cm-1',
    highlightLabel: 'M-O stretch',
    highlightRole: 'primary',
  },
  {
    id: 'ftir-hydroxyl',
    technique: 'FTIR',
    description: 'Hydroxyl/water bands at 3400 cm-1 indicate surface-adsorbed species',
    linkedEvidenceIds: [],
    claimId: 'surface-hydroxyl',
    xValue: 3400,
    xUnit: 'cm-1',
    highlightLabel: 'OH/H2O',
    highlightRole: 'primary',
  },
  {
    id: 'ftir-carbonate',
    technique: 'FTIR',
    description: 'Carbonate/carboxylate bands at 1380 cm-1 and 1580 cm-1',
    linkedEvidenceIds: [],
    claimId: 'carbonate-surface',
    xValue: [1380, 1580],
    xUnit: 'cm-1',
    highlightLabel: 'Carbonate',
    highlightRole: 'primary',
  },
];
const demoClaims: CrossTechClaim[] = [
  {
    id: 'spinel-ferrite',
    title: 'Spinel ferrite assignment',
    description: 'Convergent structural evidence from Raman and XRD',
    linkedEvidenceIds: ['raman-a1g', 'xrd-spinel'],
    interpretation: 'Raman local-symmetry evidence and XRD long-range-order evidence provide complementary support for the selected project assignment.',
    evidenceBasis: 'Raman and XRD independently support the same structural working interpretation while retaining validation boundaries.',
    limitations: 'XRD provides bulk-averaged structure; Raman probes local vibrational symmetry. Neither technique alone closes all surface or phase-purity questions.',
    recommendedValidation: 'High-resolution imaging, refinement, or complementary spectroscopy to close project-specific validation gaps.',
  },
  {
    id: 'oxidation-state',
    title: 'Surface chemistry consistency',
    description: 'XPS binding-energy regions provide oxidation-state context',
    linkedEvidenceIds: ['xps-surface'],
    interpretation: 'XPS provides surface-sensitive chemistry context for the selected project, with surface-versus-bulk consistency still validation-limited.',
    evidenceBasis: 'Core-level peak positions and satellite context are treated as surface-sensitive evidence, not a complete bulk oxidation-state proof.',
    limitations: 'XPS is surface-sensitive and peak fitting is model-dependent. Bulk consistency requires additional validation.',
    recommendedValidation: 'Depth profiling, angle-resolved XPS, or bulk-sensitive spectroscopy to assess surface versus bulk consistency.',
  },
  {
    id: 'metal-oxygen',
    title: 'Metal-oxygen bonding',
    description: 'FTIR metal-oxygen band reinforces framework context',
    linkedEvidenceIds: ['ftir-mo-band'],
    interpretation: 'The FTIR metal-oxygen stretching band provides bonding context for the selected framework.',
    evidenceBasis: 'Metal-oxygen stretching is treated as supporting vibrational evidence rather than a standalone structural proof.',
    limitations: 'Band assignment is empirical and may overlap with other oxide phases.',
    recommendedValidation: 'Complementary vibrational analysis or structural refinement to confirm the assignment.',
  },
  {
    id: 'surface-hydroxyl',
    title: 'Surface hydroxyl/water species',
    description: 'FTIR hydroxyl bands indicate surface hydration',
    linkedEvidenceIds: ['ftir-hydroxyl'],
    interpretation: 'Broad FTIR hydroxyl bands indicate surface hydration context.',
    evidenceBasis: 'O-H stretching evidence is treated as surface context and requires controlled-condition validation.',
    limitations: 'FTIR cannot distinguish physisorbed water from chemisorbed hydroxyl groups without additional controls.',
    recommendedValidation: 'Controlled-atmosphere FTIR, temperature-programmed desorption, or O 1s XPS checks.',
  },
  {
    id: 'carbonate-surface',
    title: 'Carbonate/carboxylate surface contribution',
    description: 'FTIR carbonate bands suggest surface species or CO2 adsorption',
    linkedEvidenceIds: ['ftir-carbonate'],
    interpretation: 'FTIR carbonate/carboxylate bands indicate possible surface species or preparation residue.',
    evidenceBasis: 'Carbonate-band context remains validation-limited without a corresponding surface chemistry check.',
    limitations: 'FTIR cannot distinguish carbonate, bicarbonate, and carboxylate without additional controls.',
    recommendedValidation: 'XPS C 1s and O 1s, thermal treatment, or in situ FTIR with CO2 exposure.',
  },
  {
    id: 'carbonaceous-residue',
    title: 'Carbonaceous residue/disorder',
    description: 'Potential Raman D/G bands if present',
    linkedEvidenceIds: [],
    interpretation: 'No clear carbonaceous-residue marker is represented in the current Raman context.',
    evidenceBasis: 'Raman D/G checks are treated as a supporting contamination screen, not a full carbon quantification method.',
    limitations: 'Raman may not detect trace carbon if fluorescence or low cross-section masks weak bands.',
    recommendedValidation: 'Combustion analysis, TEM, or XPS C 1s for carbon speciation.',
  },
];
// Review output interface
interface ReviewOutput {
  conclusion: string;
  basis: string[];
  crossTechConsistency: string;
  limitations: string[];
  decision: string;
  recommendedValidation: string[];
}

// Fusion reasoning output interface
interface FusionReasoningOutput {
  scope: 'claim' | 'evidence' | 'project';
  title: string;
  conclusion: string;
  reasoningTrace: {
    claim: string;
    observed: string[];
    linked: string[];
    crossCheck: string[];
    limitation: string[];
    decision: string;
  };
  basis: string[];
  limitations: string[];
  decision: string;
  recommendedValidation: string[];
  notebookDraft: string;
  highlightedEvidenceIds: string[];
}

// Deterministic cross-tech review function
function runCrossTechReview(context: {
  selectedClaim?: CrossTechClaim | null;
  selectedEvidence?: CrossTechEvidence | null;
  linkedEvidence?: CrossTechEvidence[];
  activeTechniques: Set<Technique>;
  projectName: string;
}): ReviewOutput {
  const { selectedClaim, selectedEvidence, linkedEvidence = [], activeTechniques, projectName } = context;

  // If specific claim or evidence is selected
  if (selectedClaim || selectedEvidence) {
    const claim = selectedClaim || demoClaims.find((c) => c.id === selectedEvidence?.claimId);

    if (claim) {
      // Generate claim-specific review
      const claimEvidence = demoEvidenceItems.filter((e) => claim.linkedEvidenceIds.includes(e.id));

      return {
        conclusion: claim.interpretation || claim.description,
        basis: claimEvidence.map((e) => `${e.technique}: ${e.description}`),
        crossTechConsistency: generateCrossTechConsistency(claim, claimEvidence),
        limitations: parseLimitations(claim.limitations || ''),
        decision: generateDecision(claim),
        recommendedValidation: parseValidation(claim.recommendedValidation || ''),
      };
    }
  }

  // Default: project-level review using all active techniques
  const activeTechniquesList = Array.from(activeTechniques);
  const projectEvidence = demoEvidenceItems.filter((e) => activeTechniques.has(e.technique));

  return {
    conclusion: `Multi-technique characterization of ${projectName} provides convergent evidence for spinel ferrite structure with mixed Cu/Fe oxidation states. ${activeTechniquesList.join(', ')} techniques yield complementary structural, chemical, and vibrational information.`,
    basis: projectEvidence.map((e) => `${e.technique}: ${e.description}`),
    crossTechConsistency: `${activeTechniquesList.length} techniques provide complementary evidence. Raman and XRD independently confirm spinel structure. XPS provides surface oxidation-state information. FTIR supports metal-oxygen framework and detects surface species. No major contradictions observed across techniques.`,
    limitations: [
      'XRD provides bulk-averaged structure; surface may differ',
      'XPS is surface-sensitive (~5 nm); bulk composition may vary',
      'FTIR band assignments are empirical',
      'Raman selection rules may obscure certain modes',
      'Surface species (hydroxyl, carbonate) may be ambient artifacts',
    ],
    decision: `Use spinel ferrite assignment as a working interpretation for ${projectName}; phase purity and surface-state claims remain validation-limited. Recommend validation experiments to confirm surface vs bulk consistency.`,
    recommendedValidation: [
      'High-resolution TEM for direct lattice imaging',
      'Depth-profiling XPS for surface vs bulk oxidation states',
      'Temperature-programmed desorption for surface species quantification',
      'In situ characterization under controlled atmosphere',
    ],
  };
}

function generateReasoningTrace(context: {
  selectedClaim?: CrossTechClaim | null;
  selectedEvidence?: CrossTechEvidence | null;
  linkedEvidence?: CrossTechEvidence[];
  activeTechniques: Set<Technique>;
}): {
  claim: string;
  observed: string[];
  linked: string[];
  crossCheck: string[];
  limitation: string[];
  decision: string;
} {
  const { selectedClaim, selectedEvidence, linkedEvidence = [], activeTechniques } = context;

  // Claim-level reasoning
  if (selectedClaim) {
    const claimEvidence = demoEvidenceItems.filter((e) => selectedClaim.linkedEvidenceIds.includes(e.id));
    const techniques = [...new Set(claimEvidence.map((e) => e.technique))];

    // Separate primary and supporting evidence
    const primaryEvidence = claimEvidence.filter((e) => e.highlightRole === 'primary');
    const supportingEvidence = claimEvidence.filter((e) => e.highlightRole === 'supporting');

    return {
      claim: selectedClaim.title,
      observed: primaryEvidence.map((e) => e.description),
      linked: primaryEvidence.length > 1
        ? [`${techniques.join(' and ')} evidence converge on ${selectedClaim.title.toLowerCase()}`]
        : [],
      crossCheck: supportingEvidence.map((e) => `${e.technique}: ${e.description}`),
      limitation: parseLimitations(selectedClaim.limitations || ''),
      decision: generateDecision(selectedClaim),
    };
  }

  // Evidence-level reasoning
  if (selectedEvidence) {
    const claim = demoClaims.find((c) => c.id === selectedEvidence.claimId);
    const allEvidence = [selectedEvidence, ...linkedEvidence];

    return {
      claim: claim?.title || 'Evidence-driven interpretation',
      observed: [selectedEvidence.description],
      linked: linkedEvidence.map((e) => `${e.technique}: ${e.description}`),
      crossCheck: linkedEvidence.length > 0
        ? [`${linkedEvidence.length} technique${linkedEvidence.length === 1 ? '' : 's'} provide${linkedEvidence.length === 1 ? 's' : ''} corroborating evidence`]
        : ['No direct cross-technique corroboration available'],
      limitation: claim ? parseLimitations(claim.limitations || '') : ['Technique-specific limitations apply'],
      decision: claim ? generateDecision(claim) : 'Proceed with current interpretation',
    };
  }

  // Project-level reasoning
  const activeTechniquesList = Array.from(activeTechniques);
  const projectEvidence = demoEvidenceItems.filter((e) => activeTechniques.has(e.technique));

  return {
    claim: 'Project-level multi-technique interpretation',
    observed: projectEvidence.slice(0, 4).map((e) => `${e.technique}: ${e.description}`),
    linked: ['All active techniques provide complementary structural, vibrational, surface-chemical, and bonding information'],
    crossCheck: [
      'Raman and XRD independently confirm spinel structure',
      'XPS provides surface oxidation-state information',
      'FTIR supports metal-oxygen framework and detects surface species',
    ],
    limitation: [
      'XRD provides bulk-averaged structure; surface may differ',
      'XPS is surface-sensitive (~5 nm); bulk composition may vary',
      'FTIR band assignments are empirical',
      'Raman selection rules may obscure certain modes',
    ],
    decision: 'Proceed with spinel ferrite structural assignment; recommend validation experiments',
  };
}

// Deterministic fusion reasoning runner
function runFusionReasoning(context: {
  selectedClaim?: CrossTechClaim | null;
  selectedEvidence?: CrossTechEvidence | null;
  linkedEvidence?: CrossTechEvidence[];
  activeTechniques: Set<Technique>;
  projectName: string;
}): FusionReasoningOutput {
  const { selectedClaim, selectedEvidence, linkedEvidence = [], activeTechniques, projectName } = context;

  // Generate reasoning trace
  const reasoningTrace = generateReasoningTrace({
    selectedClaim,
    selectedEvidence,
    linkedEvidence,
    activeTechniques,
  });

  // Claim-level reasoning
  if (selectedClaim) {
    const claimEvidence = demoEvidenceItems.filter((e) => selectedClaim.linkedEvidenceIds.includes(e.id));

    return {
      scope: 'claim',
      title: `Cross-Tech Review: ${selectedClaim.title}`,
      conclusion: selectedClaim.interpretation || selectedClaim.description,
      reasoningTrace,
      basis: claimEvidence.map((e) => `${e.technique}: ${e.description}`),
      limitations: parseLimitations(selectedClaim.limitations || ''),
      decision: generateDecision(selectedClaim),
      recommendedValidation: parseValidation(selectedClaim.recommendedValidation || ''),
      notebookDraft: generateNotebookDraft('claim', selectedClaim, claimEvidence, projectName),
      highlightedEvidenceIds: claimEvidence.map((e) => e.id),
    };
  }

  // Evidence-level reasoning
  if (selectedEvidence) {
    const claim = demoClaims.find((c) => c.id === selectedEvidence.claimId);
    const allEvidence = [selectedEvidence, ...linkedEvidence];

    return {
      scope: 'evidence',
      title: `Cross-Tech Review: ${selectedEvidence.technique} Evidence`,
      conclusion: claim?.interpretation || selectedEvidence.description,
      reasoningTrace,
      basis: allEvidence.map((e) => `${e.technique}: ${e.description}`),
      limitations: claim ? parseLimitations(claim.limitations || '') : ['Technique-specific limitations apply'],
      decision: claim ? generateDecision(claim) : 'Proceed with current interpretation.',
      recommendedValidation: claim ? parseValidation(claim.recommendedValidation || '') : [],
      notebookDraft: generateNotebookDraft('evidence', claim, allEvidence, projectName),
      highlightedEvidenceIds: allEvidence.map((e) => e.id),
    };
  }

  // Project-level reasoning
  const activeTechniquesList = Array.from(activeTechniques);
  const projectEvidence = demoEvidenceItems.filter((e) => activeTechniques.has(e.technique));

  return {
    scope: 'project',
    title: `Cross-Tech Review: ${projectName}`,
    conclusion: `Multi-technique characterization of ${projectName} provides convergent evidence for spinel ferrite structure with mixed Cu/Fe oxidation states. ${activeTechniquesList.join(', ')} techniques yield complementary structural, chemical, and vibrational information.`,
    reasoningTrace,
    basis: projectEvidence.map((e) => `${e.technique}: ${e.description}`),
    limitations: [
      'XRD provides bulk-averaged structure; surface may differ',
      'XPS is surface-sensitive (~5 nm); bulk composition may vary',
      'FTIR band assignments are empirical',
      'Raman selection rules may obscure certain modes',
      'Surface species (hydroxyl, carbonate) may be ambient artifacts',
    ],
    decision: `Use spinel ferrite assignment as a working interpretation for ${projectName}; phase purity and surface-state claims remain validation-limited. Recommend validation experiments to confirm surface vs bulk consistency.`,
    recommendedValidation: [
      'High-resolution TEM for direct lattice imaging',
      'Depth-profiling XPS for surface vs bulk oxidation states',
      'Temperature-programmed desorption for surface species quantification',
      'In situ characterization under controlled atmosphere',
    ],
    notebookDraft: generateNotebookDraft('project', null, projectEvidence, projectName),
    highlightedEvidenceIds: projectEvidence.map((e) => e.id),
  };
}

function generateNotebookDraft(
  scope: 'claim' | 'evidence' | 'project',
  claim: CrossTechClaim | null | undefined,
  evidence: CrossTechEvidence[],
  projectName: string,
): string {
  const techniques = [...new Set(evidence.map((e) => e.technique))];

  if (scope === 'claim' && claim) {
    return `# Cross-Tech Review: ${claim.title}

## Summary
${claim.interpretation || claim.description}

## Supporting Data
${evidence.map((e) => `- **${e.technique}**: ${e.description}`).join('\n')}

## Cross-Technique Consistency
${generateCrossTechConsistency(claim, evidence)}

## Limitations
${parseLimitations(claim.limitations || '').map((l) => `- ${l}`).join('\n')}

## Recommended Validation
${parseValidation(claim.recommendedValidation || '').map((v) => `- ${v}`).join('\n')}

## Decision
${generateDecision(claim)}
`;
  }

  if (scope === 'evidence') {
    return `# Cross-Tech Review: Evidence-Driven Interpretation

## Summary
${claim?.interpretation || 'Evidence-driven interpretation from selected observation'}

## Supporting Data
${evidence.map((e) => `- **${e.technique}**: ${e.description}`).join('\n')}

## Cross-Technique Consistency
${evidence.length > 1 ? `${evidence.length} techniques provide complementary evidence for this interpretation.` : 'Single-technique observation; cross-validation recommended.'}

## Limitations
${claim ? parseLimitations(claim.limitations || '').map((l) => `- ${l}`).join('\n') : '- Technique-specific limitations apply'}

## Decision
${claim ? generateDecision(claim) : 'Proceed with current interpretation; recommend cross-technique validation.'}
`;
  }

  // Project-level
  return `# Cross-Tech Review: ${projectName}

## Summary
Multi-technique characterization of ${projectName} provides convergent evidence for spinel ferrite structure with mixed Cu/Fe oxidation states. ${techniques.join(', ')} techniques yield complementary structural, chemical, and vibrational information.

## Evidence by Technique

${techniques.map((tech) => {
  const techEvidence = evidence.filter((e) => e.technique === tech);
  return `### ${tech}\n${techEvidence.map((e) => `- ${e.description}`).join('\n')}`;
}).join('\n\n')}

## Cross-Technique Consistency
${techniques.length} techniques provide complementary evidence. Raman and XRD independently confirm spinel structure. XPS provides surface oxidation-state information. FTIR supports metal-oxygen framework and detects surface species. No major contradictions observed across techniques.

## Limitations
- XRD provides bulk-averaged structure; surface may differ
- XPS is surface-sensitive (~5 nm); bulk composition may vary
- FTIR band assignments are empirical
- Raman selection rules may obscure certain modes
- Surface species (hydroxyl, carbonate) may be ambient artifacts

## Recommended Validation
- High-resolution TEM for direct lattice imaging
- Depth-profiling XPS for surface vs bulk oxidation states
- Temperature-programmed desorption for surface species quantification
- In situ characterization under controlled atmosphere

## Decision
Use spinel ferrite assignment as a working interpretation for ${projectName}; phase purity and surface-state claims remain validation-limited. Recommend validation experiments to confirm surface vs bulk consistency.
`;
}

export function generateCrossTechConsistency(claim: CrossTechClaim, evidence: CrossTechEvidence[]): string {
  // Legacy narrative objects have no exact saved Result contract. Never run Demo processors here.
  return 'No source-bound phase matches available for unweighted fusion evaluation. Review exact saved Results; narrative context is not scientific validation.';
}

function generateDecision(claim: CrossTechClaim): string {
  if (claim.id === 'spinel-ferrite') {
    return 'Use spinel ferrite assignment as a working interpretation; phase purity and surface-state claims remain validation-limited.';
  } else if (claim.id === 'oxidation-state') {
    return 'Use the XPS oxidation-state context as a working surface model; recommend depth-profiling or bulk-sensitive validation.';
  } else if (claim.id === 'metal-oxygen') {
    return 'Metal-oxygen bonding framework is consistent with ferrite structure; proceed with structural model.';
  } else if (claim.id === 'surface-hydroxyl') {
    return 'Document surface hydration as ambient condition; assess impact on functional properties if relevant.';
  } else if (claim.id === 'carbonate-surface') {
    return 'Flag surface carbonate as potential artifact; recommend XPS C 1s and thermal treatment for validation.';
  } else if (claim.id === 'carbonaceous-residue') {
    return 'No action required for carbonaceous contamination; proceed with current dataset.';
  }

  return 'Proceed with current interpretation; recommend validation experiments before stronger assignment.';
}

function parseLimitations(text: string): string[] {
  if (!text) return [];
  return text.split('.').filter((s) => s.trim().length > 0).map((s) => s.trim());
}

function parseValidation(text: string): string[] {
  if (!text) return [];
  return text.split('.').filter((s) => s.trim().length > 0).map((s) => s.trim());
}

// Matrix cell definitions
const matrixCells: MatrixCell[] = [
  { claimId: 'spinel-ferrite', technique: 'XRD', status: 'Supports', evidenceId: 'xrd-spinel' },
  { claimId: 'spinel-ferrite', technique: 'Raman', status: 'Supports', evidenceId: 'raman-a1g' },
  { claimId: 'spinel-ferrite', technique: 'XPS', status: 'Context' },
  { claimId: 'spinel-ferrite', technique: 'FTIR', status: 'Context', evidenceId: 'ftir-mo-band' },

  { claimId: 'oxidation-state', technique: 'XRD', status: 'Context' },
  { claimId: 'oxidation-state', technique: 'Raman', status: 'Context' },
  { claimId: 'oxidation-state', technique: 'XPS', status: 'Supports', evidenceId: 'xps-cu-fe' },
  { claimId: 'oxidation-state', technique: 'FTIR', status: 'Context' },

  { claimId: 'metal-oxygen', technique: 'XRD', status: 'Context' },
  { claimId: 'metal-oxygen', technique: 'Raman', status: 'Context', evidenceId: 'raman-a1g' },
  { claimId: 'metal-oxygen', technique: 'XPS', status: 'Context', evidenceId: 'xps-cu-fe' },
  { claimId: 'metal-oxygen', technique: 'FTIR', status: 'Supports', evidenceId: 'ftir-mo-band' },

  { claimId: 'surface-hydroxyl', technique: 'XRD', status: 'Not addressed' },
  { claimId: 'surface-hydroxyl', technique: 'Raman', status: 'Not addressed' },
  { claimId: 'surface-hydroxyl', technique: 'XPS', status: 'Context' },
  { claimId: 'surface-hydroxyl', technique: 'FTIR', status: 'Supports', evidenceId: 'ftir-hydroxyl' },

  { claimId: 'carbonate-surface', technique: 'XRD', status: 'Not addressed' },
  { claimId: 'carbonate-surface', technique: 'Raman', status: 'Ambiguous' },
  { claimId: 'carbonate-surface', technique: 'XPS', status: 'Not addressed' },
  { claimId: 'carbonate-surface', technique: 'FTIR', status: 'Supports', evidenceId: 'ftir-carbonate' },

  { claimId: 'carbonaceous-residue', technique: 'XRD', status: 'Not addressed' },
  { claimId: 'carbonaceous-residue', technique: 'Raman', status: 'Not addressed' },
  { claimId: 'carbonaceous-residue', technique: 'XPS', status: 'Potential limitation' },
  { claimId: 'carbonaceous-residue', technique: 'FTIR', status: 'Ambiguous' },
];

function getUploadedGraphType(technique: UploadedTechnique): 'xrd' | 'xps' | 'ftir' | 'raman' {
  if (technique === 'XPS') return 'xps';
  if (technique === 'FTIR') return 'ftir';
  if (technique === 'Raman') return 'raman';
  return 'xrd';
}

function formatUploadedRunTime(value: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function getUploadedTechniqueLimitations(technique: UploadedTechnique): string[] {
  if (technique === 'XPS') {
    return [
      'Binding-energy calibration should be reviewed before oxidation-state interpretation.',
      'Surface-sensitive XPS evidence cannot establish bulk composition or phase identity alone.',
    ];
  }

  if (technique === 'FTIR') {
    return [
      'Band assignments are qualitative in this beta workflow.',
      'Support and bonding context cannot independently establish crystalline phase purity.',
    ];
  }

  if (technique === 'Raman') {
    return [
      'Fluorescence, baseline, and noise can mask or shift mode regions.',
      'Local vibrational consistency does not replace crystallographic assignment.',
    ];
  }

  if (technique === 'Unknown') {
    return [
      'Technique is unknown, so only generic signal feature inspection is available.',
      'No material-specific claim is generated from this upload.',
    ];
  }

  return [
    'Peak positions support phase-assignment review only within the selected reference scope.',
    'Phase purity remains validation-limited.',
  ];
}

function MultiTechDemoProjectPrompt({ projectId }: { projectId: string }) {
  return (
    <DashboardLayout>
      <div className="h-full overflow-y-auto bg-slate-50 p-6">
        <Card className="mx-auto max-w-4xl rounded-lg bg-white p-6">
          <h1 className="text-xl font-bold text-text-main">Demo project requires Demo Mode</h1>
          <p className="mt-2 text-sm text-text-muted">
            User Workspace will not auto-load the preloaded multi-tech comparison after Google sign-in.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to={`/workspace/multi?project=${projectId}&mode=demo`}
              onClick={() => setWorkspaceMode('demo')}
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90"
            >
              Open in Demo Mode
            </Link>
            <Link
              to="/workspace"
              className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50"
            >
              Return to User Workspace
            </Link>
          </div>
        </Card>
      </div>
    </DashboardLayout>
  );
}

function UploadedMultiTechWorkspace({ routeContext }: { routeContext: EvidenceRouteContext }) {
  const snapshot = getProjectEvidenceSnapshot(null, {
    source: routeContext.source,
    analysisSessionId: routeContext.sessionId,
    uploadedRunId: routeContext.uploadedRunId,
    driveFileId: routeContext.driveFileId,
    projectIdExplicit: false,
  });
  const activeDataset = snapshot.activeDataset;
  const evidenceQuery = buildEvidenceRouteSearch(routeContext);
  const suffix = evidenceQuery ? `?${evidenceQuery}` : '';
  const technique = snapshot.primaryTechnique.toLowerCase();
  const techniquePath = `/workspace/${technique}?mode=quick${evidenceQuery ? `&${evidenceQuery}` : ''}`;

  return (
    <DashboardLayout>
      <div className="h-full overflow-y-auto bg-slate-50 p-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">User-uploaded evidence</p>
              <h1 className="mt-1 text-2xl font-bold text-text-main">Multi-Tech Workspace</h1>
              <p className="mt-1 text-sm text-text-muted">Single uploaded evidence source is active. No demo comparison package is loaded.</p>
            </div>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
              source=user_uploaded
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Card className="rounded-lg bg-white p-5">
              <h2 className="text-lg font-bold text-text-main">No evidence bundle created yet</h2>
              <p className="mt-2 text-sm text-text-muted">Saved multi-technique Result selection is unavailable in this User workflow. The current view inspects one uploaded source.</p>
              <div className="mt-4 rounded-md border border-border bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Uploaded coverage</p>
                <p className="mt-1 text-sm font-bold text-text-main">{activeDataset?.fileName ?? snapshot.sampleIdentity}</p>
                <p className="mt-1 text-xs text-text-muted">
                  {snapshot.availableTechniques.join(', ') || 'Metadata only'} / {snapshot.sourceLabel ?? 'User-uploaded evidence'}
                </p>
              </div>
              <div className="mt-4 h-[280px] rounded-md border border-border bg-white">
                {activeDataset?.dataPoints.length ? (
                  <Graph
                    type={technique as 'xrd' | 'xps' | 'ftir' | 'raman'}
                    height="100%"
                    externalData={activeDataset.dataPoints}
                    showCalculated={false}
                    showResidual={false}
                    showLegend={false}
                    peakMarkers={activeDataset.detectedFeatures.map((feature) => ({
                      position: feature.position,
                      intensity: feature.intensity,
                      label: feature.label,
                    }))}
                    xAxisLabel={activeDataset.xLabel}
                    yAxisLabel={activeDataset.yLabel}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm font-semibold text-text-muted">Metadata-only upload</div>
                )}
              </div>
            </Card>

            <Card className="rounded-lg bg-white p-4">
              <h2 className="text-sm font-bold text-text-main">Next actions</h2>
              <div className="mt-3 grid gap-2">
                <Link to={techniquePath} className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90">
                  Open technique workspace
                </Link>
                <Link to={`/demo/agent${suffix}`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                  Send to Agent
                </Link>
                <Link to={`/notebook${suffix}${suffix ? '&' : '?'}template=research`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                  Send to Notebook
                </Link>
                <Link to={`/report${suffix}${suffix ? '&' : '?'}template=xrd-summary`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                  Create Report
                </Link>
                <Link to="/workspace?action=upload&source=user_uploaded" className="inline-flex h-9 items-center justify-center rounded-md border border-primary bg-primary/10 px-3 text-xs font-bold text-primary hover:bg-primary/20">
                  Open upload workspace
                </Link>
              </div>
              <p className="mt-4 text-xs font-semibold text-amber-700">External writes disabled</p>
            </Card>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function TechniqueGraphCard({
  project,
  technique,
  metadata,
  resolution,
  highlights,
  height,
  withDemoMode,
  hasNodes,
  isEvidenceUnavailable,
  source,
  onSelectRun,
}: {
  project: DemoProject;
  technique: Technique;
  metadata?: TechniqueMetadata;
  resolution: DatasetResolutionResult;
  highlights: GraphHighlight[];
  height: string;
  withDemoMode: (path: string) => string;
  hasNodes?: boolean;
  isEvidenceUnavailable?: boolean;
  source?: ReturnType<typeof resolveFusionSource>;
  onSelectRun?: (technique: Technique, runId: string) => void;
}) {
  const isResolved =
    resolution.state === 'EXPLICIT_ROUTE_DATASET' ||
    resolution.state === 'EXPLICIT_SESSION_DATASET' ||
    resolution.state === 'UNIQUE_ACTIVE_DATASET';
  const dataset = isResolved ? resolution.dataset : undefined;
  const displayedPoints = source?.run?.outputData ?? dataset?.dataPoints;

  const compactStatus = !dataset
    ? resolution.state === 'AMBIGUOUS_DATASET_SELECTION'
      ? 'Ambiguous dataset selection'
      : resolution.state === 'UNVERIFIED_SAMPLE' || resolution.state === 'SAMPLE_MISMATCH'
      ? 'Sample unverified'
      : 'No dataset available'
    : source?.run
    ? `${technique} saved observations available`
    : isEvidenceUnavailable
    ? `${technique} evidence unavailable (sample mismatch)`
    : `${technique} Result unavailable: ${source?.reason ?? 'No saved Result selected.'}`;

  return (
    <Card className="min-w-0 max-w-full overflow-hidden">
      <div className="border-b border-border bg-surface-hover/40 px-3 py-1.5">
        <div className="flex items-center justify-between">
          <h2 className="min-w-0 truncate text-sm font-bold text-text-main">
            {technique} - {metadata?.role || 'Analysis'}
          </h2>
          {dataset ? (
            <Link to={`${withDemoMode(getWorkspaceRoute(project, technique, source?.run?.datasetId ?? dataset.id))}${source?.run ? `&run=${encodeURIComponent(source.run.id)}` : ''}`}>
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs px-3">
                Open <ArrowRight size={12} />
              </Button>
            </Link>
          ) : (
            <Link to={withDemoMode(getWorkspaceRoute(project, technique))}>
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs px-3">
                Open <ArrowRight size={12} />
              </Button>
            </Link>
          )}
        </div>
      </div>
      <div className="p-2">
        {dataset ? (
          <>
            <div style={{ height }} className="rounded-md border border-border">
              {displayedPoints?.length ? (
              <Graph
                type={technique.toLowerCase() as 'xrd' | 'xps' | 'ftir' | 'raman'}
                height="100%"
                externalData={displayedPoints}
                xAxisLabel={dataset.xLabel}
                yAxisLabel={source?.run ? fusionIntensityLabel(source.run, dataset) : dataset.yLabel}
                showCalculated={false}
                showResidual={false}
                showLegend={false}
                peakMarkers={highlights.map((h) => ({
                  position: h.position,
                  intensity: h.intensity,
                  label: h.role === 'selected' ? h.label : undefined,
                }))}
              />
              ) : <p className="p-3 text-xs text-slate-700">No signal points recorded for this source.</p>}
            </div>
            <div className="mt-2 space-y-1 text-xs text-slate-700 break-words">
              <p>{source?.run ? 'Saved ProcessingRun output' : 'Preloaded or raw dataset context; no saved Result selected'}</p>
              <p>Dataset: {dataset.id}</p>
              <p>{compactStatus}</p>
              {source && source.candidates.length > 1 && <label className="block">
                <span>Select {technique} saved run</span>
                <select aria-label={`Select ${technique} saved run`} value={source.run?.id ?? ''}
                  onChange={event => onSelectRun?.(technique, event.target.value)} className="mt-1 w-full rounded border border-border bg-white p-1 text-xs">
                  <option value="" disabled>Select an exact saved run</option>
                  {source.candidates.map(run => <option key={run.id} value={run.id}>{run.id} · {run.timestamp}</option>)}
                </select>
              </label>}
              {source?.run && <p>Run: {source.run.id}<br />Result: {source.run.canonicalResult?.resultId ?? 'Local ProcessingRun output; no separate canonical Result ID'}</p>}
            </div>
          </>
        ) : resolution.state === 'AMBIGUOUS_DATASET_SELECTION' ? (
          <div style={{ height }} className="flex flex-col justify-center rounded-md border border-dashed border-amber-300 bg-amber-50/40 p-3 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-amber-800">
              <AlertTriangle size={14} /> Multiple Datasets Available
            </div>
            <p className="mt-1 text-[10px] text-amber-700">
              Select explicit dataset via <code>?dataset=</code> query parameter.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-1">
              {resolution.candidates.map((c) => (
                <Link
                  key={c.id}
                  to={`/workspace/multi?project=${project.id}&dataset=${c.id}`}
                  className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[9px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  {c.id}
                </Link>
              ))}
            </div>
          </div>
        ) : resolution.state === 'SAMPLE_MISMATCH' ? (
          <div style={{ height }} className="flex flex-col justify-center rounded-md border border-dashed border-rose-300 bg-rose-50/40 p-3 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-rose-800">
              <AlertTriangle size={14} /> Sample Mismatch
            </div>
            <p className="mt-1 text-[10px] text-rose-700">{resolution.reason}</p>
          </div>
        ) : resolution.state === 'UNVERIFIED_SAMPLE' ? (
          <div style={{ height }} className="flex flex-col justify-center rounded-md border border-dashed border-slate-300 bg-slate-50/40 p-3 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-text-muted">
              <AlertTriangle size={14} /> Unverified Sample Identity
            </div>
            <p className="mt-1 text-[10px] text-text-muted">
              Sample identity unverified across techniques.
            </p>
          </div>
        ) : (
          <div style={{ height }} className="flex items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50/40 text-[10px] text-text-muted">
            No dataset available for {technique}
          </div>
        )}
      </div>
    </Card>
  );
}

export default function MultiTechWorkspace() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const requestedProjectId = searchParams.get('project');
  const routeContext = getEvidenceRouteContext({
    authUser: user,
    searchParams,
    storedMode: getStoredWorkspaceMode(),
  });
  const effectiveWorkspaceMode = routeContext.effectiveWorkspaceMode;

  if (routeContext.isUploadedContext) {
    return <UploadedMultiTechWorkspace routeContext={routeContext} />;
  }

  if (effectiveWorkspaceMode === 'user' && requestedProjectId && isKnownProjectId(requestedProjectId)) {
    return <MultiTechDemoProjectPrompt projectId={requestedProjectId} />;
  }

  if (effectiveWorkspaceMode === 'user') {
    return (
      <DashboardLayout>
        <div className="h-full overflow-y-auto bg-slate-50 p-6">
          <Card className="mx-auto max-w-5xl rounded-lg border-dashed bg-white p-10 text-center">
            <Upload size={42} className="mx-auto text-text-dim" />
            <h1 className="mt-4 text-lg font-bold text-text-main">No active user project</h1>
            <p className="mt-2 text-sm text-text-muted">Saved multi-technique Result selection is unavailable in User Workspace. Upload opens single-source analysis.</p>
            <div className="mt-6 flex justify-center">
              <Link
                to="/workspace?action=upload&source=user_uploaded&next=workspace"
                className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90"
              >
                Upload evidence
              </Link>
            </div>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  if (requestedProjectId && !isKnownProjectId(requestedProjectId)) {
    return <DashboardLayout><div className="p-6"><Card className="bg-white p-6">
      <h1 className="text-lg font-semibold">Project unavailable</h1>
      <p className="mt-2 text-sm text-slate-700">The requested project is not available in this Demo comparison workflow. Select an existing project from Workspace.</p>
      <Link to="/workspace?mode=demo" className="mt-4 inline-block text-sm font-semibold text-primary">Open Workspace</Link>
    </Card></div></DashboardLayout>;
  }

  return <MultiTechWorkspaceContent key={requestedProjectId ?? DEFAULT_PROJECT_ID} />;
}

function MultiTechWorkspaceContent() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedProjectId = searchParams.get('project');
  const resolvedProjectId = normalizeRegistryProjectId(requestedProjectId) ?? DEFAULT_PROJECT_ID;
  const invalidProjectRequested =
    Boolean(requestedProjectId) && !isKnownProjectId(requestedProjectId);
  const project = getProject(resolvedProjectId) ?? getProject(DEFAULT_PROJECT_ID)!;
  const withDemoMode = (path: string) => path.includes('?') ? `${path}&mode=demo` : `${path}?mode=demo`;

  // Canonical registry project - shared source of truth for cross-page data.
  const registryProject = useMemo(() => getRegistryProject(project.id), [project.id]);
  const crossTech = registryProject.crossTechniqueComparison;
  const initialEvidenceSnapshot = useMemo(() => getProjectEvidenceSnapshot(project.id, {
    source: searchParams.get('source'),
    uploadedRunId: searchParams.get('upload') ?? searchParams.get('uploadedRunId'),
    analysisSessionId: searchParams.get('sessionId') ?? searchParams.get('analysisId'),
    driveFileId: searchParams.get('driveFileId') ?? searchParams.get('driveImportId'),
    deferStoredContext: true,
  }), [project.id, searchParams]);
  const [evidenceSnapshot, setEvidenceSnapshot] = useState(initialEvidenceSnapshot);

  useEffect(() => {
    setEvidenceSnapshot(initialEvidenceSnapshot);
    return runWhenIdle(() => {
      setEvidenceSnapshot(getProjectEvidenceSnapshot(project.id, {
        source: searchParams.get('source'),
        uploadedRunId: searchParams.get('upload') ?? searchParams.get('uploadedRunId'),
        analysisSessionId: searchParams.get('sessionId') ?? searchParams.get('analysisId'),
        driveFileId: searchParams.get('driveFileId') ?? searchParams.get('driveImportId'),
      }));
    });
  }, [initialEvidenceSnapshot, project.id, searchParams]);

  const evidenceBundle = useMemo(() => {
    const techniqueCount = evidenceSnapshot.availableTechniques.length;
    const hasDemoPreloadedBundle = project.id === 'cu-fe2o4-spinel';
    const hasMixedIntent = searchParams.get('bundle') === 'mixed' || searchParams.get('source') === 'mixed';
    const isSingleFileContext = Boolean(
      searchParams.get('upload') ||
      searchParams.get('uploadedRunId') ||
      searchParams.get('driveFileId') ||
      searchParams.get('driveImportId') ||
      searchParams.get('analysisId') ||
      searchParams.get('sessionId'),
    );

    if (!hasDemoPreloadedBundle && isSingleFileContext && techniqueCount < 2) {
      return null;
    }

    const shouldPreview = hasDemoPreloadedBundle || hasMixedIntent || techniqueCount >= 2;
    if (!shouldPreview) return null;

    return createEvidenceBundleFromSnapshot(evidenceSnapshot, {
      includeDemoContext: hasMixedIntent,
      lifecycleState: 'preview',
      creationReason: hasDemoPreloadedBundle
        ? 'demo_preloaded'
        : hasMixedIntent
          ? 'mixed_source_comparison'
          : 'multi_tech_comparison',
    });
  }, [evidenceSnapshot, searchParams, project.id]);
  const bundleTechniqueCoverage = useMemo(
    () => evidenceBundle ? getTechniqueCoverageFromBundle(evidenceBundle) : [],
    [evidenceBundle],
  );

  // Get available techniques from project
  const availableTechniques = project.techniqueMetadata.map(t => t.key);
  const techniqueCount = availableTechniques.length;

  // Cross-tech interaction state
  const [activeTechniques, setActiveTechniques] = useState<Set<Technique>>(() => new Set(availableTechniques));
  const [primaryTechniqueKey, setPrimaryTechniqueKey] = useState<Technique>(() => {
    // Default primary: XRD if available, otherwise first available technique
    return availableTechniques.includes('XRD') ? 'XRD' : availableTechniques[0];
  });
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);
  const [hoveredEvidenceId, setHoveredEvidenceId] = useState<string | null>(null);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'conclusion' | 'justification' | 'evidence' | 'interpretation'>('conclusion');
  const [activeRightTab, setActiveRightTab] = useState<CrossTechTab>('fusion');
  const [reviewOutput, setReviewOutput] = useState<FusionResult | null>(null);
  const [isTechniqueDropdownOpen, setIsTechniqueDropdownOpen] = useState(false);
  const [workflowFeedback, setWorkflowFeedback] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  // DATA-R1B-2: store the original File object for canonical ingest with exact source bytes
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [parsedUpload, setParsedUpload] = useState<ParsedUploadedSignalSuccess | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadErrorQuality, setUploadErrorQuality] = useState<UploadedSignalRun['evidenceQuality'] | null>(null);

  // Read workspace parameters for the current project
  const workspaceParameters = useMemo(
    () => readProjectWorkspaceParameters(project.id, getProjectTechniques(project)),
    [project.id],
  );
  const [selectedUploadTechnique, setSelectedUploadTechnique] = useState<UploadedTechnique>('Unknown');
  const [sampleIdentity, setSampleIdentity] = useState('');
  const [xAxisLabel, setXAxisLabel] = useState(AXIS_DEFAULTS_BY_TECHNIQUE.Unknown.xAxisLabel);
  const [yAxisLabel, setYAxisLabel] = useState(AXIS_DEFAULTS_BY_TECHNIQUE.Unknown.yAxisLabel);
  const [xColumn, setXColumn] = useState(1);
  const [yColumn, setYColumn] = useState(2);
  const [referenceScope, setReferenceScope] = useState('');
  const [latestUploadedRun, setLatestUploadedRun] = useState<UploadedSignalRun | null>(null);
  const [uploadedRuns, setUploadedRuns] = useState<UploadedSignalRun[]>([]);
  const [uploadStorageStatus, setUploadStorageStatus] = useState(() => ({
    available: true,
    corrupted: false,
    savedCount: 0,
    message: 'Checking saved beta uploads...',
  }));
  const [handoffPrepared, setHandoffPrepared] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState('');
  const [uploadPanelExpanded, setUploadPanelExpanded] = useState(false);
  // DATA-R1B-2: truthful canonical-persistence-in-progress gate for the confirm button
  const [isPersistingUpload, setIsPersistingUpload] = useState(false);
  const experimentConditionLock = useMemo(
    () => getLatestExperimentConditionLock(project.id),
    [project.id],
  );
  const conditionAvailableTechniques =
    latestUploadedRun && latestUploadedRun.technique !== 'Unknown'
      ? [latestUploadedRun.technique]
      : [];
  const conditionBoundaryNotes = getConditionBoundaryNotes(
    experimentConditionLock,
    conditionAvailableTechniques,
  );
  const conditionLockStatus = getConditionLockStatusLabel(experimentConditionLock);

  const sampleAlignment = useMemo(() => {
    const items: SampleAlignmentItem[] = availableTechniques.filter(technique => activeTechniques.has(technique)).map((technique) => {
      const techniqueDatasets = getDatasetsByTechnique(project.id, technique);
      const explicitId =
        searchParams.get('dataset') ||
        searchParams.get('datasetId') ||
        searchParams.get(`${technique.toLowerCase()}DatasetId`);
      const explicitDataset = explicitId
        ? techniqueDatasets.find((d) => d.id === explicitId)
        : undefined;
      const targetDataset =
        explicitDataset || (techniqueDatasets.length === 1 ? techniqueDatasets[0] : undefined);

      if (targetDataset?.sampleName && targetDataset.sampleName.trim()) {
        return {
          technique,
          sampleValue: targetDataset.sampleName,
          sourceType: 'dataset_sample_name' as const,
          datasetId: targetDataset.id,
        };
      }

      if (targetDataset?.metadata?.sampleName && targetDataset.metadata.sampleName.trim()) {
        return {
          technique,
          sampleValue: targetDataset.metadata.sampleName,
          sourceType: 'dataset_sample_name' as const,
          datasetId: targetDataset.id,
        };
      }

      if (targetDataset?.fileName && targetDataset.fileName.trim()) {
        return {
          technique,
          sampleValue: targetDataset.fileName,
          sourceType: 'filename_fallback' as const,
          datasetId: targetDataset.id,
        };
      }

      if (project?.name || project?.material) {
        return {
          technique,
          sampleValue: project.name || project.material,
          sourceType: 'project_fallback' as const,
          datasetId: targetDataset?.id,
        };
      }

      return {
        technique,
        sampleValue: '',
        sourceType: 'missing' as const,
      };
    });

    const alignment = checkSampleAlignment(items, project);
    const requestedSample = searchParams.get('sample') || searchParams.get('sampleId');
    if (requestedSample && alignment.state === 'ALIGNED'
      && requestedSample.trim().toLowerCase() !== alignment.sampleName?.trim().toLowerCase()) {
      return { ...alignment, state: 'MISMATCHED' as const, reason: 'Requested sample does not match dataset sample metadata.' };
    }
    return alignment;
  }, [project, availableTechniques, activeTechniques, searchParams]);

  const savedRunCatalog = useMemo(() => {
    try { return { runs: getProcessingRuns(undefined, { strict: true }), error: '' }; }
    catch { return { runs: [] as ProcessingRun[], error: 'Saved processing catalog is unavailable or invalid.' }; }
  }, [project.id]);

  const sourceSelections = availableTechniques.map(technique => {
    const resolution = resolveActiveDataset(project, technique, searchParams, sampleAlignment);
    const dataset = resolution.dataset;
    const explicitRun = searchParams.get(`${technique.toLowerCase()}RunId`);
    const genericRun = searchParams.get('run') || searchParams.get('runId');
    const genericRecord = genericRun ? savedRunCatalog.runs.find(run => run.id === genericRun) : undefined;
    const requestedRun = explicitRun || (genericRecord?.technique === technique || (genericRun && !genericRecord) ? genericRun : null);
    return { technique, resolution, dataset, source: dataset ? resolveFusionSource(dataset, savedRunCatalog.runs, requestedRun) : undefined };
  });
  const selectedSources = sourceSelections.filter(item => activeTechniques.has(item.technique));
  const availableResultCount = selectedSources.filter(item => item.source?.state === 'AVAILABLE').length;
  const activeTechniqueNodes = selectedSources.flatMap(item => item.dataset && item.source?.run
    && sampleAlignment.state === 'ALIGNED' ? fusionObservationNodes(item.source.run, item.dataset) : []);
  const selectSavedRun = (technique: Technique, runId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('mode', 'demo');
    next.delete('run'); next.delete('runId');
    next.set(`${technique.toLowerCase()}RunId`, runId);
    setSearchParams(next);
  };

  useEffect(() => { setWorkflowFeedback(''); }, [searchParams, activeTechniques]);

  const fusedFindings: FusedFinding[] = useMemo(() => {
    if (activeTechniqueNodes.length === 0) {
      return [];
    }
    return evaluateFusionEngine(activeTechniqueNodes);
  }, [activeTechniqueNodes]);

  useEffect(() => {
    setActiveTechniques(new Set(availableTechniques));
    setPrimaryTechniqueKey(availableTechniques.includes('XRD') ? 'XRD' : availableTechniques[0]);
    setSelectedEvidenceId(null);
    setHoveredEvidenceId(null);
    setSelectedClaimId(null);
    setActiveRightTab('fusion');
  }, [project.id]);

  useEffect(() => {
    return runWhenIdle(() => {
      const runs = readUploadedSignalRuns();
      setUploadedRuns(runs);
      setLatestUploadedRun((current) => current ?? runs[0] ?? null);
      setUploadStorageStatus(getUploadedSignalStorageStatus());
    });
  }, []);

  const claimBoundary = CLAIM_BOUNDARY_BY_TECHNIQUE[selectedUploadTechnique];
  const activeUploadQuality = latestUploadedRun?.evidenceQuality ?? uploadErrorQuality;
  const canAnalyzeUpload = Boolean(
    parsedUpload &&
    sampleIdentity.trim() &&
    xAxisLabel.trim() &&
    yAxisLabel.trim() &&
    xColumn !== yColumn,
  );
  const uploadGraphRun = latestUploadedRun ?? null;
  const uploadMatrixRows = BETA_TECHNIQUES.map((technique) => {
    const isUploaded = latestUploadedRun?.technique === technique;
    const isSelectedPending = !latestUploadedRun && parsedUpload && selectedUploadTechnique === technique;

    return {
      technique,
      evidenceRole: EVIDENCE_ROLE_BY_TECHNIQUE[technique],
      status: isUploaded ? 'Uploaded' : isSelectedPending ? 'Context required' : 'Not uploaded',
      boundary: CLAIM_BOUNDARY_BY_TECHNIQUE[technique],
    };
  });

  const showUploadFallback =
    latestUploadedRun &&
    (!latestUploadedRun.evidenceQuality.canInterpret || latestUploadedRun.technique === 'Unknown');
  const contextReady = Boolean(sampleIdentity.trim() && selectedUploadTechnique && xAxisLabel.trim() && yAxisLabel.trim());
  const mappingReady = Boolean(parsedUpload && xColumn !== yColumn);
  const uploadWorkflowStatuses = [
    { label: 'File selected', ready: Boolean(uploadedFileName), fallback: 'No file selected' },
    { label: 'Signal parsed', ready: Boolean(parsedUpload), fallback: uploadError ? 'Parse blocked' : 'Parse pending' },
    { label: `Technique: ${selectedUploadTechnique}`, ready: selectedUploadTechnique !== 'Unknown', fallback: 'Technique unknown' },
    { label: 'Columns mapped', ready: mappingReady, fallback: parsedUpload ? 'Mapping required' : 'Pending parse' },
    { label: 'Context locked', ready: Boolean(latestUploadedRun), fallback: contextReady ? 'Ready to lock' : 'Context required' },
    { label: 'Conditions explicitly tied', ready: false, fallback: 'Conditions not attached' },
    { label: 'Quality assessed', ready: Boolean(latestUploadedRun?.evidenceQuality), fallback: 'Gate pending' },
    { label: 'Handoff preview', ready: handoffPrepared, fallback: latestUploadedRun ? 'Preview available' : 'Pending analysis' },
  ];
  const compactUploadStatus = [
    uploadedFileName ? 'File selected' : 'No file selected',
    'Conditions not attached',
    latestUploadedRun?.evidenceQuality ? 'Gate assessed' : 'Gate pending',
  ].join(' - ');

  const setTemporaryUploadFeedback = (message: string) => {
    setUploadFeedback(message);
    window.setTimeout(() => setUploadFeedback(''), 2200);
  };

  const handleUploadedTechniqueChange = (technique: UploadedTechnique) => {
    setSelectedUploadTechnique(technique);
    setXAxisLabel(AXIS_DEFAULTS_BY_TECHNIQUE[technique].xAxisLabel);
    setYAxisLabel(AXIS_DEFAULTS_BY_TECHNIQUE[technique].yAxisLabel);
  };

  const handleUploadFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setLatestUploadedRun(null);
    setHandoffPrepared(false);
    setUploadError('');
    setUploadErrorQuality(null);
    setParsedUpload(null);
    setUploadedFile(null);
    setXColumn(1);
    setYColumn(2);

    if (!file) {
      setUploadedFileName('');
      return;
    }

    setUploadedFileName(file.name);
    // DATA-R1B-2: retain the exact selected File object so canonical ingest can hash the
    // original source bytes (VERIFIED_SOURCE_BYTES) instead of parsed text.
    setUploadedFile(file);
    setUploadPanelExpanded(true);

    try {
      const text = await file.text();
      const parsed = parseUploadedSignalText(file.name, text);

      if (parsed.ok === false) {
        setUploadError(parsed.error);
        setUploadErrorQuality(parsed.evidenceQuality);
        return;
      }

      setParsedUpload(parsed);
      setXColumn(parsed.columnMapping.xColumn);
      setYColumn(parsed.columnMapping.yColumn);
      handleUploadedTechniqueChange(parsed.suggestedTechnique);

      if (!sampleIdentity.trim()) {
        setSampleIdentity(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
    } catch {
      setUploadError('DIFARYX could not read the selected file in the browser.');
      setUploadErrorQuality({
        state: 'insufficient_numeric_data',
        label: QUALITY_LABELS.insufficient_numeric_data,
        canInterpret: false,
        messages: [
          'Interpretation is bounded by current evidence coverage.',
          'The selected file could not be read by the public-beta upload workflow.',
        ],
      });
    }
  };

  // DATA-R1B-2 CANONICAL_RAW_INGEST (Multi-Tech narrow persistence exception CT-R1):
  // Confirmation now awaits canonical IndexedDB persistence before any success state.
  // No legacy saveUploadedSignalRun call represents user scientific persistence here.
  const handleConfirmContextAndAnalyze = async () => {
    if (!parsedUpload || !canAnalyzeUpload || isPersistingUpload) return;
    setIsPersistingUpload(true);
    try {
      const mappedPoints = mapUploadedSignalColumns(parsedUpload, xColumn, yColumn);

      const run = createUploadedSignalRun({
        fileName: parsedUpload.fileName,
        technique: selectedUploadTechnique,
        sampleIdentity,
        xAxisLabel,
        yAxisLabel,
        referenceScope,
        points: mappedPoints,
      });

      // rawPoints provenance (pre-binning invariant): mappedPoints comes from
      // parseUploadedSignalText().numericRowsData (original file row order) projected 1:1
      // by mapUploadedSignalColumns with a finite-value filter. No grouping/binning, no
      // sorting, and no compaction has been applied at this point, so it is the pre-binning
      // full-resolution coordinate set. run.points is binned/sorted only for runtime
      // display/processing and is NOT stored canonically (DATA-R1B-3 will cutover runtime).
      const persisted = await persistCanonicalUploadedDataset({
        fileName: parsedUpload.fileName,
        technique: selectedUploadTechnique,
        file: uploadedFile ?? undefined,
        run,
        rawPoints: mappedPoints,
        sampleName: sampleIdentity.trim() || null,
      });

      if (!persisted.ok) {
        // Truthful persistence failure: no run success state, no legacy fallback,
        // no synthetic dataset. The upload is NOT reported as persisted.
        setUploadError(
          'Canonical persistence failed and the upload was NOT persisted. ' +
          (persisted.error ?? 'IndexedDB storage was unavailable.'),
        );
        setTemporaryUploadFeedback('Evidence not persisted - canonical storage error. No success was recorded.');
        return;
      }

      setLatestUploadedRun(run);
      setUploadedRuns((current) => [
        run,
        ...current.filter((existingRun) => existingRun.id !== run.id),
      ].slice(0, 12));
      setUploadStorageStatus(getUploadedSignalStorageStatus());
      setHandoffPrepared(false);
      setTemporaryUploadFeedback(
        run.evidenceQuality.canInterpret
          ? 'Bounded feature extraction ready; canonical dataset persisted'
          : 'Evidence gate applied; canonical dataset persisted',
      );
    } finally {
      setIsPersistingUpload(false);
    }
  };

  // DATA-R1B-2 DERIVED_UPDATE: canonical raw evidence was already persisted to IndexedDB
  // in handleConfirmContextAndAnalyze. Association must NOT re-ingest or mutate the
  // canonical dataset (rawPoints, originalSourceBlob, contentSha256, parserContractVersion
  // remain immutable in updateUploadedDatasetDerivedState).
  const handleAddUploadedRunToEvidenceBundle = async () => {
    if (!latestUploadedRun) return;

    setUploadedRuns((current) => [
      latestUploadedRun,
      ...current.filter((run) => run.id !== latestUploadedRun.id),
    ].slice(0, 12));

    const associated = await updateUploadedDatasetDerivedState({
      datasetInstanceId: latestUploadedRun.id,
      projectId: project.id,
    });
    setUploadStorageStatus(getUploadedSignalStorageStatus());
    setTemporaryUploadFeedback(
      associated
        ? 'Uploaded signal added to evidence bundle; canonical dataset linked to project'
        : 'Uploaded signal added to evidence bundle in this session; canonical dataset not found',
    );
  };

  const handlePrepareNotebookEntry = () => {
    if (!latestUploadedRun) return;
    setHandoffPrepared(true);
    setTemporaryUploadFeedback('Notebook/Report handoff preview prepared');
  };

  // Compute graph highlights for a technique
  const getGraphHighlights = (technique: Technique): GraphHighlight[] => {
    const highlights: GraphHighlight[] = [];
    const activeEvidenceId = selectedEvidenceId ?? hoveredEvidenceId;

    if (!activeEvidenceId) return highlights;

    const selectedEvidence = demoEvidenceItems.find((e) => e.id === activeEvidenceId);
    if (!selectedEvidence) return highlights;

    // Add selected evidence highlight if it matches this technique
    if (selectedEvidence.technique === technique && selectedEvidence.xValue !== undefined) {
      const values = Array.isArray(selectedEvidence.xValue) ? selectedEvidence.xValue : [selectedEvidence.xValue];
      values.forEach((val) => {
        highlights.push({
          position: val,
          intensity: 100,
          label: selectedEvidence.highlightLabel,
          role: 'selected',
        });
      });
    }

    // Add linked evidence highlights
    const linkedIds = selectedEvidence.linkedEvidenceIds;
    linkedIds.forEach((linkedId) => {
      const linkedEvidence = demoEvidenceItems.find((e) => e.id === linkedId);
      if (linkedEvidence && linkedEvidence.technique === technique && linkedEvidence.xValue !== undefined) {
        const values = Array.isArray(linkedEvidence.xValue) ? linkedEvidence.xValue : [linkedEvidence.xValue];
        values.forEach((val) => {
          highlights.push({
            position: val,
            intensity: 80,
            label: linkedEvidence.highlightLabel,
            role: 'linked',
          });
        });
      }
    });

    // If claim is selected, add all evidence for that claim
    if (selectedClaimId) {
      const claimEvidence = demoEvidenceItems.filter((e) => e.claimId === selectedClaimId && e.technique === technique);
      claimEvidence.forEach((evidence) => {
        if (evidence.xValue !== undefined) {
          const values = Array.isArray(evidence.xValue) ? evidence.xValue : [evidence.xValue];
          values.forEach((val) => {
            // Check if already added
            const exists = highlights.some((h) => Math.abs(h.position - val) < 0.1);
            if (!exists) {
              highlights.push({
                position: val,
                intensity: 70,
                label: evidence.highlightLabel,
                role: 'linked',
              });
            }
          });
        }
      });
    }

    return highlights;
  };

  // Cross-tech interaction helpers
  const getLinkedEvidenceIds = (evidenceId: string): string[] => {
    const evidence = demoEvidenceItems.find((e) => e.id === evidenceId);
    return evidence?.linkedEvidenceIds ?? [];
  };

  const getEvidencesByClaimId = (claimId: string): string[] => {
    const claim = demoClaims.find((c) => c.id === claimId);
    return claim?.linkedEvidenceIds ?? [];
  };

  const isEvidenceHighlighted = (evidenceId: string): boolean => {
    // Check if evidence is highlighted by fusionEngine output
    if (reviewOutput && reviewOutput.highlightedEvidenceIds.includes(evidenceId)) {
      return true;
    }

    // Check if evidence is highlighted by user interaction (hover/click)
    const activeEvidenceId = selectedEvidenceId ?? hoveredEvidenceId;
    if (!activeEvidenceId) return false;
    if (evidenceId === activeEvidenceId) return true;

    // Check if this evidence is linked to the active evidence
    const linkedIds = getLinkedEvidenceIds(activeEvidenceId);
    return linkedIds.includes(evidenceId);
  };

  const isEvidenceRelatedToClaim = (evidenceId: string, claimId: string): boolean => {
    const claimEvidenceIds = getEvidencesByClaimId(claimId);
    return claimEvidenceIds.includes(evidenceId);
  };

  const handleEvidenceClick = (evidenceId: string) => {
    setSelectedEvidenceId(selectedEvidenceId === evidenceId ? null : evidenceId);
    setSelectedClaimId(null);
  };

  const handleEvidenceHover = (evidenceId: string | null) => {
    if (!selectedEvidenceId) {
      setHoveredEvidenceId(evidenceId);
    }
  };

  const handleClaimClick = (claimId: string) => {
    setSelectedClaimId(selectedClaimId === claimId ? null : claimId);
    setSelectedEvidenceId(null);
  };

  const handleMatrixCellClick = (claimId: string, technique: Technique, evidenceId?: string) => {
    setSelectedClaimId(claimId);
    if (evidenceId) {
      setSelectedEvidenceId(evidenceId);
    } else {
      setSelectedEvidenceId(null);
    }
  };

  const handleClaimRowClick = (claimId: string) => {
    setSelectedClaimId(selectedClaimId === claimId ? null : claimId);
    setSelectedEvidenceId(null);
  };

  const getMatrixCell = (claimId: string, technique: Technique): MatrixCell | undefined => {
    return matrixCells.find((cell) => cell.claimId === claimId && cell.technique === technique);
  };

  const toggleTechnique = (technique: Technique) => {
    setActiveTechniques((prev) => {
      const next = new Set(prev);
      if (next.has(technique)) {
        next.delete(technique);
      } else {
        next.add(technique);
      }
      return next;
    });
  };

  const handleRunReview = () => {
    setWorkflowFeedback(availableResultCount < 2
      ? 'Cross-technique review unavailable: select saved Results from at least two techniques. No review or validation was executed.'
      : 'Saved observations inspected. Scientific compatibility and independent validation remain unestablished. No review record was saved.');
  };

  const handleOpenInAgent = () => {
    setWorkflowFeedback('Fusion execution in Agent is unavailable. Inspect the original saved Results below.');
  };

  const handleIntelligenceTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentTab: CrossTechTab,
  ) => {
    const currentIndex = CROSS_TECH_TABS.indexOf(currentTab);
    const nextIndex = event.key === 'ArrowRight'
      ? (currentIndex + 1) % CROSS_TECH_TABS.length
      : event.key === 'ArrowLeft'
        ? (currentIndex - 1 + CROSS_TECH_TABS.length) % CROSS_TECH_TABS.length
        : -1;

    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = CROSS_TECH_TABS[nextIndex];
    setActiveRightTab(nextTab);
    requestAnimationFrame(() => document.getElementById(`intelligence-tab-${nextTab}`)?.focus());
  };

  // Build notebook draft from FusionResult
  const buildNotebookDraftFromFusionResult = (result: FusionResult, projectName: string): string => {
    return `# Cross-Tech Review: ${projectName}

## Summary
${result.conclusion}

## Supporting Data
${result.basis.map((b) => `- ${b}`).join('\n')}

## Cross-Technique Consistency
${result.crossTech}

## Limitations
${result.limitations.map((l) => `- ${l}`).join('\n')}

## Decision
${result.decision}
`;
  };

  // Get selected evidence details for interpretation log
  const selectedEvidence = selectedEvidenceId ? demoEvidenceItems.find((e) => e.id === selectedEvidenceId) : null;
  const linkedEvidence = selectedEvidence ? demoEvidenceItems.filter((e) => selectedEvidence.linkedEvidenceIds.includes(e.id)) : [];
  const selectedClaim = selectedClaimId ? demoClaims.find((c) => c.id === selectedClaimId) : null;

  return (
    <DashboardLayout>
      <div className="flex h-full flex-col overflow-hidden bg-background p-2">
        {/* Header */}
        <div className="mb-2 shrink-0 border border-border bg-white">
          <div className="flex h-10 min-w-0 flex-nowrap items-center gap-2 px-3">
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap">
              <Link to={`/workspace?project=${project.id}&mode=demo`} className="shrink-0 text-[12px] font-semibold text-text-muted hover:text-primary">&lsaquo; Workspace</Link>
              <span className="shrink-0 text-xs text-border">/</span>
              <h1 className="min-w-0 truncate text-[13px] font-bold text-text-main">Cross-Technique Intelligence</h1>
            </div>
            <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
              {evidenceBundle ? (
                <div
                  className="inline-flex h-8 max-w-[320px] items-center gap-1.5 rounded border border-cyan-200 bg-cyan-50 px-2.5 text-[10px] font-semibold text-cyan-700"
                  title="Counts exact selected saved Results. Preloaded context is excluded. Scientific validation is not established."
                >
                  <span className="truncate">Saved Results {availableResultCount}/{selectedSources.length} selected techniques</span>
                  {evidenceBundle.lifecycleState === 'preview' && (
                    <span className="rounded border border-cyan-200 bg-cyan-100 px-1.5 py-0.5 text-[9px] font-bold text-cyan-700">
                      Validation-limited
                    </span>
                  )}
                </div>
              ) : (
                <div className="inline-flex h-8 max-w-[360px] items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 text-[10px] font-semibold text-slate-600">
                  <span className="truncate">Saved Results {availableResultCount}/{selectedSources.length} selected techniques</span>
                </div>
              )}
              <select
                aria-label="Select project"
                value={project.id}
                onChange={(event) => {
                  const newProjectId = event.target.value;
                  navigate(`/workspace/multi?project=${newProjectId}&mode=demo`);
                }}
                className="h-7 max-w-[180px] rounded-[5px] border border-border bg-background px-2 text-[11px] font-semibold text-text-main outline-none hover:border-primary/40 focus:border-primary"
              >
                {demoProjectRegistry.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {formatChemicalFormula(proj.title)}
                  </option>
                ))}
              </select>
              <div className="relative">
                <details className="group">
                  <summary className="cursor-pointer list-none rounded-[5px] border border-border bg-background px-2 py-1.5 text-[11px] font-semibold text-text-main hover:border-primary/40 inline-flex min-w-fit">
                    <span className="whitespace-nowrap">{Array.from(activeTechniques).join(', ') || 'No techniques'}</span>
                  </summary>
                  <div className="absolute right-0 z-10 mt-1 rounded border border-border bg-white shadow-lg">
                    <div className="p-2 flex gap-3 whitespace-nowrap">
                      {availableTechniques.map((technique) => (
                        <label key={technique} className="flex items-center gap-1.5 cursor-pointer px-2 py-1 hover:bg-gray-50 rounded">
                          <input
                            type="checkbox"
                            checked={activeTechniques.has(technique)}
                            onChange={() => toggleTechnique(technique)}
                            className="h-4 w-4 rounded border-gray-300 bg-white text-primary focus:ring-primary"
                          />
                          <span className="text-sm font-medium text-text-main">{technique}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </details>
              </div>
              <button
                type="button"
                onClick={() => setUploadPanelExpanded(true)}
                className="tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-border bg-background text-text-muted transition-colors hover:border-primary/40 hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                title="Add Dataset"
                aria-label="Add Dataset"
                data-tip="Import comparison package"
              >
                <Upload size={14} />
              </button>
              <button
                onClick={handleRunReview}
                className="tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] bg-indigo text-white transition-colors hover:bg-indigo/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo"
                title="Inspect evidence status"
                aria-label="Inspect evidence status"
                data-tip="Inspect evidence status"
              >
                <Play size={14} />
              </button>
              <button
                type="button"
                onClick={handleOpenInAgent}
                className="tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-border bg-background text-text-muted transition-colors hover:border-primary/40 hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                disabled
                title="Fusion execution in Agent is unavailable"
                aria-label="Open in Agent"
                data-tip="Open in Agent"
              >
                <FileText size={14} />
              </button>
              <Link to={`/notebook?project=${project.id}&mode=demo&source=fusion&template=research`}>
                <button
                  type="button"
                  className="tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-border bg-background text-text-muted transition-colors hover:border-primary/40 hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  title="Open project notebook; Fusion observations are not transferred or saved"
                  aria-label="Notebook"
                  data-tip="Open project notebook"
                >
                  <Save size={14} />
                </button>
              </Link>
            </div>
          </div>
          <div className="comparisonToolbar flex h-9 min-w-0 items-center gap-2 border-t border-border px-3">
            <div className="comparisonStatus flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[10px] text-text-muted">
              <span className="shrink-0 rounded-full bg-green-soft px-2 py-1 font-bold text-green">
                {availableResultCount === 0 ? 'No saved Result selected'
                  : availableResultCount === 1 ? 'Single saved Result selected' : 'Saved observations selected'}
              </span>
              <span className="shrink-0 rounded-full bg-soft px-2 py-1">Techniques {Array.from(activeTechniques).length}</span>
              <span className="shrink-0 rounded-full bg-soft px-2 py-1">Saved Results {availableResultCount}/{selectedSources.length}</span>
              <span className="max-w-[260px] shrink truncate rounded-full bg-soft px-2 py-1">Project context: {project.name}</span>
              <span className="shrink-0 rounded-full bg-soft px-2 py-1">Agreement not evaluated</span>
              <span className="shrink-0 rounded-full bg-orange-soft px-2 py-1 text-orange">Validation-limited</span>
            </div>
          </div>
          {workflowFeedback && <p role="status" aria-live="polite" className="border-t border-border px-3 py-2 text-xs text-slate-800">{workflowFeedback}</p>}
        </div>

        {invalidProjectRequested && (
          <div className="mb-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <span className="font-semibold">Project not found.</span>{' '}
            Showing {registryProject.title} demo dataset.
          </div>
        )}

        {uploadPanelExpanded && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setUploadPanelExpanded(false)}>
          <div className="relative mx-4 max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-xl border border-border bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-surface px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-text-main">Add supporting dataset</h2>
                <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary">Public beta</span>
              </div>
              <button type="button" aria-label="Close" onClick={() => setUploadPanelExpanded(false)} className="rounded-md p-1 text-text-muted hover:bg-surface-hover hover:text-text-main transition-colors">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 p-4 xl:grid-cols-[320px_1fr]">
            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-background p-3">
                <h3 className="text-xs font-bold text-text-main">Scientific context confirmation</h3>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                      Technique
                    </label>
                    <select
                      aria-label="Select technique"
                      value={selectedUploadTechnique}
                      onChange={(event) => handleUploadedTechniqueChange(event.target.value as UploadedTechnique)}
                      className="mt-1 h-9 w-full rounded border border-border bg-surface px-3 text-sm text-text-main outline-none focus:border-primary"
                    >
                      {BETA_TECHNIQUES.map((technique) => (
                        <option key={technique} value={technique}>
                          {technique}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                      Sample identity
                    </label>
                    <input
                      value={sampleIdentity}
                      onChange={(event) => setSampleIdentity(event.target.value)}
                      placeholder="Required before analysis"
                      className="mt-1 h-9 w-full rounded border border-border bg-surface px-3 text-sm text-text-main outline-none placeholder:text-text-muted/60 focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                      Source dataset / file name
                    </label>
                    <div className="mt-1 rounded border border-border bg-surface px-3 py-2 text-xs text-text-main">
                      {uploadedFileName || 'No file selected'}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                        X-axis label
                      </label>
                      <input
                        aria-label="X-axis label"
                        value={xAxisLabel}
                        onChange={(event) => setXAxisLabel(event.target.value)}
                        className="mt-1 h-9 w-full rounded border border-border bg-surface px-3 text-sm text-text-main outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                        Y-axis label
                      </label>
                      <input
                        aria-label="Y-axis label"
                        value={yAxisLabel}
                        onChange={(event) => setYAxisLabel(event.target.value)}
                        className="mt-1 h-9 w-full rounded border border-border bg-surface px-3 text-sm text-text-main outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                      Reference scope, optional
                    </label>
                    <input
                      value={referenceScope}
                      onChange={(event) => setReferenceScope(event.target.value)}
                      placeholder="Example: internal screening, calibration review, support interaction"
                      className="mt-1 h-9 w-full rounded border border-border bg-surface px-3 text-sm text-text-main outline-none placeholder:text-text-muted/60 focus:border-primary"
                    />
                  </div>
                  <div className="rounded border border-amber-500/30 bg-amber-500/5 p-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                      Claim boundary
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-text-main">{claimBoundary}</p>
                  </div>
                  <Button
                    type="button"
                    className="w-full gap-2"
                    onClick={handleConfirmContextAndAnalyze}
                    disabled={!canAnalyzeUpload || isPersistingUpload}
                  >
                    <LockKeyhole size={14} /> Confirm context and analyze
                  </Button>
                  {!canAnalyzeUpload && (
                    <p className="text-[10px] leading-relaxed text-text-muted">
                      Upload a supported numeric signal and confirm sample identity, technique, and axis labels before analysis.
                    </p>
                  )}
                </div>
              </div>

              <LockedScientificContext
                sampleIdentity={sampleIdentity || 'Pending user confirmation'}
                technique={selectedUploadTechnique}
                sourceDataset={uploadedFileName || 'Pending upload'}
                sourceProcessingPath={`Public beta upload / numeric columns X:${xColumn}, Y:${yColumn}`}
                referenceScope={referenceScope || 'User-provided beta upload context'}
                claimBoundary={claimBoundary}
                variant="compact"
              />
              <div className="rounded border border-border bg-background p-2 text-[10px] leading-relaxed text-text-muted">
                <p>User-confirmed context is treated as a locked scientific constraint.</p>
                <p>DIFARYX may test analytical paths, but source context remains unchanged.</p>
                <p>Suggested changes require explicit user action.</p>
              </div>
              <div className="rounded border border-border bg-background p-2 text-[10px] leading-relaxed text-text-muted">
                <div className="font-semibold text-text-main">Experiment condition awareness</div>
                <p className="mt-1">{conditionLockStatus}</p>
                <p className="mt-1">
                  Upload-derived signal evidence remains separate until the user explicitly ties it to the current
                  experiment condition record.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_320px]">
                <div className="rounded-lg border border-border bg-background p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-text-main">Column mapping summary</h3>
                      <p className="mt-1 text-[11px] text-text-muted">
                        Default mapping uses the first numeric column as X and second numeric column as Y.
                      </p>
                    </div>
                    {parsedUpload && (
                      <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        Parsed
                      </span>
                    )}
                  </div>
                  {parsedUpload && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                          X column
                        </label>
                        <select
                          aria-label="Map X-axis column"
                          value={xColumn}
                          onChange={(event) => setXColumn(Number(event.target.value))}
                          className="mt-1 h-8 w-full rounded border border-border bg-surface px-2 text-xs text-text-main outline-none focus:border-primary"
                        >
                          {Array.from({ length: parsedUpload.numericColumnCount }, (_, index) => index + 1).map((column) => (
                            <option key={column} value={column}>
                              Numeric column {column}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                          Y column
                        </label>
                        <select
                          aria-label="Map Y-axis column"
                          value={yColumn}
                          onChange={(event) => setYColumn(Number(event.target.value))}
                          className="mt-1 h-8 w-full rounded border border-border bg-surface px-2 text-xs text-text-main outline-none focus:border-primary"
                        >
                          {Array.from({ length: parsedUpload.numericColumnCount }, (_, index) => index + 1).map((column) => (
                            <option key={column} value={column}>
                              Numeric column {column}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {parsedUpload && xColumn === yColumn && (
                    <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-800">
                      X and Y must use different numeric columns before analysis.
                    </div>
                  )}
                  <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                    <div className="rounded border border-border bg-surface p-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Rows</div>
                      <div className="mt-1 font-bold text-text-main">{parsedUpload?.numericRows ?? 0}</div>
                    </div>
                    <div className="rounded border border-border bg-surface p-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Mapping</div>
                      <div className="mt-1 font-bold text-text-main">
                        {parsedUpload ? `X: col ${xColumn}, Y: col ${yColumn}` : 'Pending'}
                      </div>
                    </div>
                    <div className="rounded border border-border bg-surface p-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Ignored</div>
                      <div className="mt-1 font-bold text-text-main">{parsedUpload?.ignoredRows ?? 0}</div>
                    </div>
                  </div>
                  {parsedUpload?.warnings.map((warning) => (
                    <p key={warning} className="mt-2 text-[10px] text-text-muted">{warning}</p>
                  ))}
                  {uploadError && (
                    <div className="mt-3 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-800">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle size={13} /> Controlled upload state
                      </div>
                      <p className="mt-1">{uploadError}</p>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-border bg-background p-3">
                  <h3 className="text-xs font-bold text-text-main">Evidence quality</h3>
                  <div className="mt-2 rounded border border-border bg-surface p-2">
                    <div className={`text-sm font-bold ${
                      activeUploadQuality?.state === 'ready' ? 'text-emerald-600' :
                      activeUploadQuality ? 'text-amber-600' : 'text-text-muted'
                    }`}>
                      {activeUploadQuality?.label ?? 'Context required'}
                    </div>
                    <div className="mt-1 text-[10px] text-text-muted">
                      Interpretation is bounded by current evidence coverage.
                    </div>
                  </div>
                  <ul className="mt-2 space-y-1 text-[10px] leading-relaxed text-text-muted">
                    {(activeUploadQuality?.messages ?? [
                      'Upload and confirm context before evidence-quality gating.',
                    ]).map((message) => (
                      <li key={message} className="flex gap-1.5">
                        <span className="text-primary">-</span>
                        <span>{message}</span>
                      </li>
                    ))}
                  </ul>
                  {uploadStorageStatus.corrupted && (
                    <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] leading-relaxed text-amber-800">
                      {uploadStorageStatus.message}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-background p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-text-main">Uploaded signal plot</h3>
                    <p className="mt-1 text-[11px] text-text-muted">
                      The plot uses the selected technique and locked axis labels.
                    </p>
                  </div>
                  {latestUploadedRun && (
                    <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                      {latestUploadedRun.technique} uploaded
                    </span>
                  )}
                </div>
                <div className="mt-3 h-64 rounded-md border border-border bg-surface p-2">
                  {uploadGraphRun ? (
                    <Graph
                      type={getUploadedGraphType(uploadGraphRun.technique)}
                      height="100%"
                      externalData={uploadGraphRun.points}
                      showCalculated={false}
                      showResidual={false}
                      showLegend={false}
                      xAxisLabel={uploadGraphRun.xAxisLabel}
                      yAxisLabel={uploadGraphRun.yAxisLabel}
                      peakMarkers={uploadGraphRun.extractedFeatures.map((feature) => ({
                        position: feature.position,
                        intensity: feature.intensity,
                        label: feature.label,
                        role: 'selected',
                      }))}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-center text-xs text-text-muted">
                      Upload a supported signal, confirm locked context, then analyze to plot the uploaded dataset.
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="rounded-lg border border-border bg-background p-3">
                  <h3 className="text-xs font-bold text-text-main">
                    {latestUploadedRun ? FEATURE_TABLE_TITLES[latestUploadedRun.technique] : 'Extracted features'}
                  </h3>
                  {latestUploadedRun && latestUploadedRun.extractedFeatures.length > 0 ? (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-[10px]">
                        <thead>
                          <tr className="border-b border-border text-left text-text-muted">
                            <th className="py-1.5 pr-2 font-semibold">Feature</th>
                            <th className="py-1.5 pr-2 font-semibold">Position</th>
                            <th className="py-1.5 pr-2 font-semibold">Relative</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {latestUploadedRun.extractedFeatures.slice(0, 10).map((feature) => (
                            <tr key={feature.id}>
                              <td className="py-2 pr-2 text-text-main">
                                <div className="font-semibold">{feature.label}</div>
                                <div className="mt-0.5 text-[9px] leading-relaxed text-text-muted">{feature.context}</div>
                              </td>
                              <td className="py-2 pr-2 font-mono text-text-main">{feature.position}</td>
                              <td className="py-2 pr-2 text-text-main">{feature.relativeIntensity}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs leading-relaxed text-text-muted">
                      {latestUploadedRun ? INSUFFICIENT_EVIDENCE_MESSAGE : 'No uploaded signal has been analyzed yet.'}
                    </p>
                  )}
                  {showUploadFallback && (
                    <div className="mt-3 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] leading-relaxed text-amber-800">
                      {latestUploadedRun.technique === 'Unknown'
                        ? CLAIM_BOUNDARY_BY_TECHNIQUE.Unknown
                        : INSUFFICIENT_EVIDENCE_MESSAGE}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-border bg-background p-3">
                  <h3 className="text-xs font-bold text-text-main">Claim boundary</h3>
                  <div className="mt-3 rounded border border-border bg-surface p-2 text-xs leading-relaxed text-text-main">
                    {latestUploadedRun?.claimBoundary[0] ?? claimBoundary}
                  </div>
                  <div className="mt-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Technique limitations</div>
                    <ul className="mt-2 space-y-1 text-[10px] leading-relaxed text-text-muted">
                      {getUploadedTechniqueLimitations(latestUploadedRun?.technique ?? selectedUploadTechnique).map((item) => (
                        <li key={item} className="flex gap-1.5">
                          <span className="text-primary">-</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Condition boundary</div>
                    <ul className="mt-2 space-y-1 text-[10px] leading-relaxed text-text-muted">
                      {conditionBoundaryNotes.slice(0, 3).map((item) => (
                        <li key={item} className="flex gap-1.5">
                          <span className="text-primary">-</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={handleAddUploadedRunToEvidenceBundle}
                      disabled={!latestUploadedRun}
                    >
                      <CheckCircle2 size={13} /> Add to evidence bundle
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={handlePrepareNotebookEntry}
                      disabled={!latestUploadedRun}
                    >
                      <Save size={13} /> Prepare Notebook entry
                    </Button>
                  </div>
                  {uploadFeedback && (
                    <p className="mt-2 text-[10px] font-semibold text-primary">{uploadFeedback}</p>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-background p-3">
                <h3 className="text-xs font-bold text-text-main">Notebook/Report handoff preview</h3>
                {latestUploadedRun ? (
                  <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[1fr_280px]">
                    <div className="rounded border border-border bg-surface p-3">
                      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        {[
                          ['File name', latestUploadedRun.fileName],
                          ['Technique', latestUploadedRun.technique],
                          ['Sample identity', latestUploadedRun.sampleIdentity],
                          ['Evidence quality', latestUploadedRun.evidenceQuality.label],
                          ['Locked source context', 'Source context was preserved during analysis.'],
                          ['Experiment conditions', `${conditionLockStatus}; explicit attachment required for uploaded runs.`],
                          ['Beta limitation', 'Uploaded-data interpretation is beta-limited and bounded by current evidence coverage.'],
                        ].map(([label, value]) => (
                          <div key={label} className="rounded border border-border bg-background p-2">
                            <div className="text-[9px] font-semibold uppercase tracking-wider text-text-muted">{label}</div>
                            <div className="mt-1 text-text-main">{value}</div>
                          </div>
                        ))}
                      </div>
                      <div className="mt-3 rounded border border-border bg-background p-2">
                        <div className="text-[9px] font-semibold uppercase tracking-wider text-text-muted">Extracted features</div>
                        <div className="mt-1 text-xs text-text-main">
                          {latestUploadedRun.extractedFeatures.length > 0
                            ? latestUploadedRun.extractedFeatures.slice(0, 5).map((feature) => feature.label).join('; ')
                            : INSUFFICIENT_EVIDENCE_MESSAGE}
                        </div>
                      </div>
                      <div className="mt-3 rounded border border-amber-500/30 bg-amber-500/5 p-2">
                        <div className="text-[9px] font-semibold uppercase tracking-wider text-amber-700">Claim boundary</div>
                        <div className="mt-1 text-xs leading-relaxed text-text-main">
                          {[...latestUploadedRun.claimBoundary, ...conditionBoundaryNotes.slice(0, 2)].join(' ')}
                        </div>
                      </div>
                    </div>
                    <div className="rounded border border-border bg-surface p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Handoff status</div>
                      <div className={`mt-2 text-sm font-bold ${handoffPrepared ? 'text-emerald-600' : 'text-text-main'}`}>
                        {handoffPrepared ? 'Notebook entry prepared' : 'Preview ready'}
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-text-muted">
                        This preview packages upload-derived signal evidence for the existing Notebook/Report flow without mixing in canonical demo evidence.
                      </p>
                      <ul className="mt-3 space-y-1 text-[10px] leading-relaxed text-text-muted">
                        <li>File name: {latestUploadedRun.fileName}</li>
                        <li>Locked context: {latestUploadedRun.lockedContext.referenceScope}</li>
                        <li>Features: {latestUploadedRun.extractedFeatures.length}</li>
                        <li>Evidence gate: {latestUploadedRun.evidenceQuality.label}</li>
                        <li>Experiment conditions: {conditionLockStatus}</li>
                        <li>Limitations retained for report/export review.</li>
                      </ul>
                      <Link to={`/notebook?source=user_uploaded&upload=${encodeURIComponent(latestUploadedRun.id)}&template=analytical`}>
                        <Button variant="outline" size="sm" className="mt-3 w-full gap-1.5">
                          <BookOpen size={13} /> Continue to Notebook
                        </Button>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-text-muted">
                    Confirm context and analyze an uploaded signal to prepare a report-ready preview.
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-border bg-background p-3">
                <h3 className="text-xs font-bold text-text-main">Multi-technique public-beta coverage</h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="border-b border-border text-left text-text-muted">
                        <th className="py-2 pr-3 font-semibold">Technique</th>
                        <th className="py-2 pr-3 font-semibold">Evidence role</th>
                        <th className="py-2 pr-3 font-semibold">Current status</th>
                        <th className="py-2 pr-3 font-semibold">Boundary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {uploadMatrixRows.map((row) => (
                        <tr key={row.technique}>
                          <td className="py-2 pr-3 font-bold text-text-main">{row.technique}</td>
                          <td className="py-2 pr-3 text-text-muted">{row.evidenceRole}</td>
                          <td className="py-2 pr-3">
                            <span className={`rounded px-2 py-0.5 font-semibold ${
                              row.status === 'Uploaded'
                                ? 'bg-emerald-500/10 text-emerald-700'
                                : row.status === 'Context required'
                                ? 'bg-amber-500/10 text-amber-700'
                                : 'bg-surface-hover text-text-muted'
                            }`}>
                              {row.status}
                            </span>
                          </td>
                          <td className="py-2 pr-3 leading-relaxed text-text-muted">{row.boundary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {uploadedRuns.length > 0 && (
                  <div className="mt-3 rounded border border-border bg-surface p-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Saved beta uploads</div>
                    <p className="mt-1 text-[10px] text-text-muted">{uploadStorageStatus.message}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {uploadedRuns.slice(0, 4).map((run) => (
                        <span key={run.id} className="rounded border border-border bg-background px-2 py-1 text-[10px] text-text-muted">
                          {run.technique} - {run.fileName} - {formatUploadedRunTime(run.createdAt)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        </div>
        )}

        {/* Main 2-column layout: Left (technique grid) | Right (vertical sections) */}
        <div className="grid min-h-0 max-w-full flex-1 grid-cols-1 gap-2 overflow-hidden lg:grid-cols-[minmax(0,1.62fr)_minmax(340px,1fr)]">
          {/* Left Panel: Adaptive technique grid */}
          <div className="min-h-0 min-w-0 max-w-full overflow-y-auto overflow-x-hidden">
            <div className="mb-1.5 flex items-center justify-between gap-2 rounded-[5px] border border-border bg-white px-2.5 py-1.5">
              <div className="min-w-0">
                <h2 className="text-[13px] font-bold text-text-main">Selected scientific sources</h2>
                <p className="truncate text-[10px] text-text-muted">Signals retain technique-specific axes. Preloaded context and reference markers are not saved experimental Results.</p>
              </div>
              <button
                type="button"
                onClick={() => { setHoveredEvidenceId(null); setSelectedEvidenceId(null); }}
                className="tip shrink-0 rounded-[5px] border border-border bg-surface px-2 py-1 text-[10px] font-semibold text-text-muted transition-colors hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                data-tip="Clear active graph highlights"
              >
                Clear
              </button>
            </div>
            {availableTechniques.length === 0 ? (
              <EmptyStateCard
                type="missing_evidence"
                title="No processed technique data available"
                description="Add or process data before evidence review."
                actionText="Add Data"
                onAction={() => setUploadPanelExpanded(true)}
                className="h-full min-h-[300px] bg-white"
              />
            ) : (() => {
              const selectedTechniques = availableTechniques.filter(t => activeTechniques.has(t));
              const techniqueCount = selectedTechniques.length;

              if (techniqueCount === 0) {
                return <p className="p-3 text-sm text-slate-700">No techniques selected. Choose a technique to inspect its original source.</p>;
              }
              if (techniqueCount === 1) {
                const technique = selectedTechniques[0];
                const metadata = project.techniqueMetadata.find((t) => t.key === technique);
                const resolution = resolveActiveDataset(project, technique, searchParams, sampleAlignment);
                return (
                  <TechniqueGraphCard
                    project={project}
                    technique={technique}
                    metadata={metadata}
                    resolution={resolution}
                    highlights={getGraphHighlights(technique)}
                    height="250px"
                    source={sourceSelections.find(item => item.technique === technique)?.source}
                    onSelectRun={selectSavedRun}
                    withDemoMode={withDemoMode}
                    hasNodes={activeTechniqueNodes.some((n) => n.technique === technique)}
                  />
                );
              } else if (techniqueCount === 2) {
                return (
                  <div className="space-y-1">
                    {selectedTechniques.map((technique) => {
                      const metadata = project.techniqueMetadata.find((t) => t.key === technique);
                      const resolution = resolveActiveDataset(project, technique, searchParams, sampleAlignment);
                      return (
                        <TechniqueGraphCard
                          key={technique}
                          project={project}
                          technique={technique}
                          metadata={metadata}
                          resolution={resolution}
                          highlights={getGraphHighlights(technique)}
                          height="155px"
                          source={sourceSelections.find(item => item.technique === technique)?.source}
                          onSelectRun={selectSavedRun}
                          withDemoMode={withDemoMode}
                          hasNodes={activeTechniqueNodes.some((n) => n.technique === technique)}
                        />
                      );
                    })}
                  </div>
                );
              } else if (techniqueCount === 3) {
                const displayedPrimary = selectedTechniques.includes(primaryTechniqueKey) ? primaryTechniqueKey : selectedTechniques[0];
                const supportingTechniques = selectedTechniques.filter((t) => t !== displayedPrimary);
                const primaryMetadata = project.techniqueMetadata.find((t) => t.key === displayedPrimary);
                const primaryResolution = resolveActiveDataset(project, displayedPrimary, searchParams, sampleAlignment);

                return (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 px-1">
                      <span className="text-[10px] font-semibold text-text-muted">Primary:</span>
                      <select
                        aria-label="Select primary technique"
                        value={displayedPrimary}
                        onChange={(e) => setPrimaryTechniqueKey(e.target.value as Technique)}
                        className="h-7 rounded border border-border bg-background px-2 text-xs font-semibold text-text-main outline-none hover:border-primary/40 focus:border-primary"
                      >
                        {selectedTechniques.map((tech) => (
                          <option key={tech} value={tech}>{tech}</option>
                        ))}
                      </select>
                    </div>

                    <TechniqueGraphCard
                      project={project}
                      technique={displayedPrimary}
                      metadata={primaryMetadata}
                      resolution={primaryResolution}
                      highlights={getGraphHighlights(displayedPrimary)}
                      height="155px"
                      source={sourceSelections.find(item => item.technique === displayedPrimary)?.source}
                      onSelectRun={selectSavedRun}
                      withDemoMode={withDemoMode}
                      hasNodes={activeTechniqueNodes.some((n) => n.technique === displayedPrimary)}
                    />

                    <div className="grid min-w-0 grid-cols-2 gap-1 overflow-hidden">
                      {supportingTechniques.map((technique) => {
                        const metadata = project.techniqueMetadata.find((t) => t.key === technique);
                        const resolution = resolveActiveDataset(project, technique, searchParams, sampleAlignment);
                        return (
                          <TechniqueGraphCard
                            key={technique}
                            project={project}
                            technique={technique}
                            metadata={metadata}
                            resolution={resolution}
                            highlights={getGraphHighlights(technique)}
                            height="120px"
                            source={sourceSelections.find(item => item.technique === technique)?.source}
                            onSelectRun={selectSavedRun}
                            withDemoMode={withDemoMode}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              } else {
                return (
                  <div className="grid h-full min-w-0 grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden">
                    {selectedTechniques.map((technique) => {
                      const metadata = project.techniqueMetadata.find((t) => t.key === technique);
                      const resolution = resolveActiveDataset(project, technique, searchParams, sampleAlignment);
                      return (
                        <TechniqueGraphCard
                          key={technique}
                          project={project}
                          technique={technique}
                          metadata={metadata}
                          resolution={resolution}
                          highlights={getGraphHighlights(technique)}
                          height="125px"
                          source={sourceSelections.find(item => item.technique === technique)?.source}
                          onSelectRun={selectSavedRun}
                          withDemoMode={withDemoMode}
                          hasNodes={activeTechniqueNodes.some((n) => n.technique === technique)}
                        />
                      );
                    })}
                  </div>
                );
              }
            })()}
          </div>

          {/* Right Panel: Tabbed Scientific Interface */}
          <div className="min-h-0 min-w-0 max-w-full overflow-hidden">
            <Card className="flex h-full min-w-0 max-w-full flex-col overflow-hidden bg-white shadow-none">
              {/* Tab Navigation */}
              <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-white px-2 py-1.5">
                <div className="flex gap-1" role="tablist" aria-label="Cross-technique evidence fusion">
                  {CROSS_TECH_TABS.map((tab) => (
                    <button
                      key={tab}
                      id={`intelligence-tab-${tab}`}
                      type="button"
                      role="tab"
                      aria-selected={activeRightTab === tab}
                      aria-controls={`intelligence-panel-${tab}`}
                      tabIndex={activeRightTab === tab ? 0 : -1}
                      onClick={() => setActiveRightTab(tab)}
                      onKeyDown={(event) => handleIntelligenceTabKeyDown(event, tab)}
                      className={`rounded-[5px] px-2.5 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        activeRightTab === tab
                          ? 'bg-primary/10 text-primary'
                          : 'text-text-muted hover:bg-surface-hover hover:text-text-main'
                      }`}
                    >
                      {tab === 'fusion' ? 'Evidence Fusion' : 'Alignment Matrix'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tab Content */}
              <div
                id={`intelligence-panel-${activeRightTab}`}
                role="tabpanel"
                aria-labelledby={`intelligence-tab-${activeRightTab}`}
                className="panelScroll min-h-0 flex-1 overflow-y-auto p-3"
              >
                {activeRightTab === 'fusion' && (
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-xs font-bold text-text-main">Multi-Technique Evidence Fusion</h3>
                      <p className="mt-0.5 text-[10px] text-text-muted">
                        Read-only saved observations. Source count is not scientific agreement, confidence or validation.
                      </p>
                    </div>

                    {/* Sample Alignment Status */}
                    {sampleAlignment.state === 'ALIGNED' ? (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                            <CheckCircle2 size={14} className="text-emerald-600" />
                            Matching sample metadata: {sampleAlignment.sampleName}
                          </span>
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">
                            IDENTITY NOT INDEPENDENTLY VERIFIED
                          </span>
                        </div>
                      </div>
                    ) : sampleAlignment.state === 'MISMATCHED' ? (
                      <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-2 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-rose-800">
                          <AlertTriangle size={14} className="text-rose-600" />
                          Sample Mismatch Across Techniques
                        </div>
                        <p className="mt-1 text-[10px] text-rose-700">{sampleAlignment.reason}</p>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-amber-800">
                          <AlertTriangle size={14} className="text-amber-600" />
                          Sample Identity Unverified
                        </div>
                        <p className="mt-1 text-[10px] text-amber-700">
                          Multi-technique fusion unavailable: Sample identity unverified across techniques.
                        </p>
                      </div>
                    )}

                    {/* Condition Lock Status */}
                    <div className="flex items-center justify-between rounded border border-border bg-background px-2.5 py-1 text-[10px]">
                      <span className="text-text-muted flex items-center gap-1">
                        <LockKeyhole size={11} /> Project conditions (run linkage unverified):
                      </span>
                      <span className="font-semibold text-text-main">{conditionLockStatus}</span>
                    </div>

                    {/* Fused Findings */}
                    <div className="space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                        Fused Findings ({fusedFindings.length})
                      </div>

                      {sampleAlignment.state !== 'ALIGNED' ? (
                        <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50/30 p-3 text-center text-xs text-amber-800">
                          Multi-technique fusion unavailable: Sample identity unverified across techniques.
                        </div>
                      ) : fusedFindings.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-border bg-surface p-3 text-center text-xs text-text-muted">
                          No eligible source-bound phase findings. Saved feature observations do not establish phase or oxidation-state assignments. Missing, conflicting and unreviewed evidence require Human Review.
                        </div>
                      ) : (
                        fusedFindings.map((finding) => {
                          const supportingOrigins = new Set(finding.supportingContributions.map((c) => c.technique)).size;
                          return (
                            <div key={`${finding.canonicalFormula}:${finding.canonicalPolymorph ?? ''}`} className="rounded-lg border border-border bg-surface p-2.5 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-text-main">
                                  {formatChemicalFormula(finding.canonicalFormula)}
                                  {finding.canonicalPolymorph ? ` (${finding.canonicalPolymorph})` : ''}
                                </span>
                                <span className={`rounded border px-2 py-0.5 text-[9px] font-semibold ${
                                  finding.formulaTier === 'CORROBORATED'
                                    ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                                    : finding.formulaTier === 'SUPPORTED'
                                    ? 'border-blue-300 bg-blue-100 text-blue-800'
                                    : finding.formulaTier === 'SINGLE-SOURCE'
                                    ? 'border-amber-300 bg-amber-100 text-amber-800'
                                    : finding.formulaTier === 'CONTESTED'
                                    ? 'border-rose-300 bg-rose-100 text-rose-800'
                                    : 'border-slate-300 bg-slate-100 text-slate-800'
                                }`}>
                                  {finding.formulaTier}
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted">
                                Supporting techniques count: <span className="font-semibold text-text-main">{supportingOrigins} technique{supportingOrigins === 1 ? '' : 's'}</span>
                              </div>

                              {/* Surface vs Bulk Discrepancy Alert */}
                              {finding.isSurfaceBulkDiscrepancy && (
                                <div className="rounded border border-amber-300 bg-amber-50/80 p-2 text-[10px] text-amber-800 flex items-start gap-1.5">
                                  <AlertTriangle size={13} className="shrink-0 text-amber-600 mt-0.5" />
                                  <div>
                                    <span className="font-bold">Surface vs Bulk Discrepancy:</span> Surface chemistry (XPS) shows conflicting state with bulk crystallographic assignment.
                                  </div>
                                </div>
                              )}

                              {/* Supporting Contributions */}
                              {finding.supportingContributions.length > 0 && (
                                <div className="space-y-1">
                                  <span className="text-[9px] font-bold text-text-muted uppercase">Supporting Evidence:</span>
                                  {finding.supportingContributions.map((c, cIdx) => (
                                    <div key={cIdx} className="rounded border border-border bg-background px-2 py-1 text-[10px]">
                                      <span className="font-bold text-text-main">{c.technique}: </span>
                                      <span className="text-text-muted">{c.sourceNode.label || c.contributionType.replace(/_/g, ' ')}</span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Contesting Contributions */}
                              {finding.contestingContributions.length > 0 && (
                                <div className="space-y-1">
                                  <span className="text-[9px] font-bold text-rose-700 uppercase">Contesting Evidence:</span>
                                  {finding.contestingContributions.map((c, cIdx) => (
                                    <div key={cIdx} className="rounded border border-rose-200 bg-rose-50/50 px-2 py-1 text-[10px]">
                                      <span className="font-bold text-rose-800">{c.technique}: </span>
                                      <span className="text-rose-700">{c.sourceNode.label || c.contributionType.replace(/_/g, ' ')}</span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Absent Techniques */}
                              {finding.absentTechniques.length > 0 && (
                                <div className="text-[9px] text-text-muted">
                                  <span className="font-semibold">Absent techniques: </span>
                                  {finding.absentTechniques.join(', ')}
                                </div>
                              )}

                              {/* Inherited Caveats */}
                              {finding.inheritedCaveats.length > 0 && (
                                <ul className="space-y-0.5 text-[9px] text-text-muted">
                                  {finding.inheritedCaveats.map((cav, idx) => (
                                    <li key={idx} className="flex gap-1">
                                      <span>•</span>
                                      <span>{cav}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Technique Evidence Coverage */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                        Technique Evidence Coverage
                      </div>
                      {sourceSelections.map(item => <div key={item.technique} className="rounded border border-border bg-background px-2 py-1 text-xs text-slate-700">
                        <span className="font-semibold">{item.technique}: </span>
                        {!activeTechniques.has(item.technique) ? 'Not selected' : item.source?.state === 'AVAILABLE' ? 'Saved observations available' : item.source?.state === 'AMBIGUOUS' ? 'Run selection required' : 'Result unavailable'}
                      </div>)}
                      {savedRunCatalog.error && <p role="alert" className="text-xs text-rose-800">{savedRunCatalog.error}</p>}

                    </div>
                    {/* Agent Handoff Button */}
                    <p className="text-xs text-slate-700">Fusion execution in Agent and durable Fusion output are unavailable. The Notebook action opens project context only; these observations are not transferred or saved.</p>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="w-full gap-1.5"
                      disabled
                      title="Fusion execution in Agent is unavailable"
                      onClick={handleOpenInAgent}
                    >
                      <FileText size={14} /> Open in Agent
                    </Button>
                  </div>
                )}

                {activeRightTab === 'matrix' && (
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-xs font-bold text-text-main">Technique Alignment Matrix</h3>
                      <p className="mt-0.5 text-[10px] text-text-muted">
                        Exact saved observations and their source text. No cross-technique validation or new interpretation is performed.
                      </p>
                    </div>

                    <div className="space-y-2">
                      {selectedSources.map(item => <div key={item.technique} className="rounded-lg border border-border bg-surface p-3 text-xs text-slate-700 break-words">
                        <h4 className="font-semibold text-slate-900">{item.technique}</h4>
                        <p>Dataset: {item.dataset?.id ?? 'Unavailable'}</p>
                        <p>{item.source?.reason ?? item.resolution.state.replaceAll('_', ' ')}</p>
                        <p className="mt-2">{fusionTechniqueBoundary(item.technique)}</p>
                        {item.source?.run && <>
                          <p className="mt-2">Run: {item.source.run.id}</p>
                          <p>Result: {item.source.run.canonicalResult?.resultId ?? 'Local ProcessingRun output; no separate canonical Result ID'}</p>
                          <p>Algorithm version: {item.source.run.processingAlgorithmVersion ?? 'Not recorded'}</p>
                          <p>Source file: {item.dataset?.fileName}</p>
                          <p>Processing time: <time dateTime={item.source.run.timestamp} title={item.source.run.timestamp}>{formatScientificTimestamp(item.source.run.timestamp)}</time></p>
                          <p>Source validation: {item.source.run.canonicalResult?.validationStatus ?? 'Not recorded'}. Fusion validation not run. Uncertainty not recorded.</p>
                          <details><summary className="cursor-pointer font-semibold">Recorded processing parameters</summary>
                            <pre className="whitespace-pre-wrap break-words">{JSON.stringify(item.source.run.parameters, null, 2)}</pre>
                          </details>
                          <ul className="my-2 space-y-1">
                            {item.source.run.detectedFeatures.map((feature, index) => <li key={index}>
                              Feature {index + 1}: {formatScientificMeasurement(feature.position)} {getUnitForTechnique(item.technique)}; intensity {formatScientificMeasurement(feature.intensity)} ({item.dataset && item.source?.run ? fusionIntensityLabel(item.source.run, item.dataset) : 'Unit unavailable'}).
                            </li>)}
                          </ul>
                          {item.source.run.detectedFeatures.length === 0 && <p>No features recorded in this saved run.</p>}
                          <p>{MEASUREMENT_DISPLAY_NOTE}</p>
                          <details><summary className="cursor-pointer font-semibold">Recorded source text (unreviewed)</summary>
                            <p>Historical wording is transcribed unchanged. It is not an independently validated Fusion conclusion. Survey screening does not confirm oxidation state.</p>
                            {item.source.run.evidence.map(evidence => <div key={evidence.id} className="mt-2">
                              <p>Evidence ID: {evidence.id} · Dataset: {evidence.datasetId} · {evidence.technique}</p>
                              <p>{evidence.claim}</p><p>{evidence.support}</p><p>{evidence.limitations ?? 'No source limitation recorded.'}</p>
                            </div>)}
                            {item.source.run.matchResult && <p className="mt-2">Recorded candidate: {item.source.run.matchResult.phase}. {item.source.run.matchResult.caveat}</p>}
                          </details>
                        </>}
                      </div>)}
                      {selectedSources.length === 0 && <p className="text-xs text-slate-700">No techniques selected.</p>}

                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
