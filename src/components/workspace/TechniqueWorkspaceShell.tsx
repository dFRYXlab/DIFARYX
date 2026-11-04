import { xrdStagePanelIds, projectXrdStageStates } from '../../utils/workspaceStageInteraction';
import { getRecordStorage } from '../../utils/recordNamespace';
import { useProjectContext } from '../../contexts/ProjectContext';
import { formatFtirIntensity } from '../../utils/ftirSignalRepresentation';
import { resolveWorkspaceDataset } from '../../utils/workspaceSourceContract';
import { workspaceRecordedParameterRows } from '../../utils/workspaceRecordedParameters';
import { scientificDisplayState } from '../../contexts/projectContextModel';
import { formatXpsIntensity, formatXpsPosition, formatXpsPeakLabel } from '../../utils/xpsDisplayFormatting';
import { displayProcessingDescription, workspaceEvidencePresentation } from '../../utils/workspaceEvidencePresentation';
import { uploadedFeaturesForWorkspace, uploadedSourceMatchesWorkspace, sessionMatchesUploadedSource } from '../../utils/uploadedFeaturePresentation';
import { loadManualPeakDraft, type ManualPeakDraft } from '../../utils/manualPeakDraft';
import React, { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Download,
  FileText,
  FlaskConical,
  GitBranch,
  Layers,
  Lock,
  Maximize2,
  MousePointer2,
  Move,
  Play,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
const Graph = lazy(() => import('../ui/Graph').then((module) => ({ default: module.Graph })));
import {
  getFocusedEvidenceSource,
  getRegistryProject,
  isKnownProjectId,
  type DemoFocusedEvidenceSource,
  type RegistryProject,
} from '../../data/demoProjectRegistry';
import { formatChemicalFormula } from '../../utils/chemicalFormula';
import {
  getTechniqueWorkspaceConfig,
  type TechniqueParameterControl,
  type TechniqueParameterValue,
  type TechniqueWorkspaceId,
  type TechniqueWorkspaceConfig,
} from '../../data/techniqueWorkspaceContent';
import { getWorkspaceParameterControls } from '../../data/parameterDefinitions';
import { DEFAULT_XRD_PARAMETERS } from '../../config/xrdDefaults';
import {
  XRD_BASELINE_METHOD_OPTIONS,
  XRD_MATCH_MODE_OPTIONS,
  XRD_PEAK_FIT_MODEL_OPTIONS,
  XRD_REFERENCE_SOURCE_OPTIONS,
  XRD_SMOOTHING_METHOD_OPTIONS,
  type XRDParameterOption,
} from '../../config/xrdParameterOptions';
import { ParameterControlField } from './ParameterControlField';
import { XrdScientificDataInspection } from './XrdScientificDataInspection';
import { TechniqueEvidenceRail } from './TechniqueEvidenceRail';
import { PeriodicTablePicker } from './PeriodicTablePicker';
import {
  getAnalysisSession,
  getStatusLabel,
  saveAnalysisSession,
  createAnalysisSession,
  type AnalysisSession,
  type PipelineStepStatus,
  type ProcessingPipelineStep,
} from '../../data/analysisSessions';
import type { DemoDataset, Technique } from '../../data/demoProjects';
import type { TechniqueId } from '../../data/demoProjectRegistry';
import {
  readParameterState,
  setParameterOverride,
  resetParameters as resetParameterState,
  getParameterStateStorageKey,
  readParameterHistory,
  type ParameterHistoryEntry,
} from '../../utils/parameterStateManager';
import {
  shouldTriggerReprocessOnApply,
  buildReprocessUnwiredNotice,
  computeSaveSessionUpdate,
} from '../../utils/ramanReprocessState';
import { getProjectEvidenceSnapshot, type ProjectEvidenceSnapshot } from '../../utils/evidenceSnapshot';
import { useAuth } from '../../contexts/AuthContext';
import { useXrdWorkflowRuntime } from '../../context/XrdWorkflowRuntimeContext';
import {
  getEffectiveWorkspaceMode,
  getStoredWorkspaceMode,
  setWorkspaceMode,
} from '../../utils/workspaceMode';
import {
  buildEvidenceRouteSearch,
  getEvidenceRouteContext,
} from '../../utils/evidenceRouteContext';
import { readLastUploadedContext } from '../../utils/uploadedContextStore';
import {
  getRuntimeBadgeClass,
  getRuntimeBadgeLabel,
  getRuntimeContextForEvidenceSource,
} from '../../runtime/difaryxRuntimeMode';
import { sanitizeScientificWording } from '../../utils/claimBoundaryPresentation';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { exportGraph, generateGraphFilename, type GraphExportOptions } from '../../utils/graphExport';
import {
  readUploadedSignalRuns,
  updateUploadedRunProcessingResults,
  getUploadedRunById,
  // DATA-R1B-2: canonical ingest is the persistence authority; saveUploadedSignalRun is
  // used strictly as CACHE_COMPATIBILITY after canonical IndexedDB success so the existing
  // Phase-2 runtime representation keeps working until the DATA-R1B-3 cutover.
  saveUploadedSignalRun,
  persistCanonicalUploadedDataset,
  parseUploadedSignalText,
  mapUploadedSignalColumns,
  type TechniqueFeature,
  type UploadedSignalRun,
} from '../../data/uploadedSignalRuns';
import { getCanonicalDatasetRecord, openCanonicalDatabase } from '../../utils/indexedDbStorage';
import { prepareCanonicalForProcessing } from '../../utils/processingInputPreparation';
import { useCanonicalXrdInput } from './useCanonicalXrdInput';
import type { DatasetFidelity, UploadedSignalPoint } from '../../data/uploadedSignalRuns';
import { RawFileUpload } from './RawFileUpload';
import { RawFileUploadModal } from './RawFileUploadModal';
import { ScientificFeatureTable, xrdPeakToScientificFeature, xpsPeakToScientificFeature, ramanPeakToScientificFeature, type ScientificTechnique, type ScientificFeature } from './ScientificFeatureTable';
import { XpsElementAnalysisPanel, XPS_REGIONAL_FITTING_UNAVAILABLE } from './xps/XpsElementAnalysisPanel';
import { listReferenceElements, getElementRegionWindow } from '../../data/xpsReferenceData';
import type { XpsElementEvidence } from '../../agent/mcp/types';
import type { XrdDetectedPeak } from '../../agents/xrdAgent/types';
import { runXrdPhaseIdentificationAgent, type XrdProcessingParams } from '../../agents/xrdAgent/runner';
import { annotateXrdCandidateMatches } from '../../agents/xrdAgent/peakAnnotations';
import { type CanonicalDetectedFeature, type CommitTechniqueProcessingRunInput } from '../../data/canonicalProcessingCommit';
import { getXrdProcessingParams, getXrdParameterSnapshot, xrdToFlatParameters, flatToXrdParameters, buildWorkspaceXrdProcessingParams } from '../../utils/xrdParameterAdapter';
import {
  processXrdSkillEvidence,
  checkXrdBackendHealth,
  XRDBackendError,
  type XRDHealthStatus,
} from '../../services/xrdBackendClient';
import { useBackendStatus, BackendStatusBadge } from '../../utils/backendStatus';
import type { XRDLocalReferencePayload, XRDNormalizedResult, XRDReferenceMatchV2, XRDReferenceMatchV2Candidate } from '../../types/xrdBackend';
import type { XRDDatasetContext } from '../../types/xrdDatasetContext';
import type { XRDClaimMode, XRDMatchMode, XRDParameters, XRDBaselineMethod, XRDSmoothingMethod, XRDPeakFitModel } from '../../types/xrdParameters';
import {
  PLANNED_XRD_LOCAL_REFERENCES,
  createEmptyXrdLocalReferenceParseResult,
  getXrdLocalReferenceValidationStatusLabel,
  type XRDLocalReferenceParseResult,
} from '../../types/xrdLocalReference';
import {
  createXrdLocalReferenceImportErrorResult,
  parseXrdLocalReferenceText,
} from '../../utils/xrdLocalReferenceParser';
import {
  approveXrdLocalReferenceDraftForMatching,
  buildXrdLocalReferenceDraftFromParseResult,
  buildXrdLocalReferencePayloadFromDraft,
  canUseXrdLocalReferenceDraftForBackendMatching,
  deleteXrdLocalReferenceDraft,
  getXrdLocalReferenceApprovalStatusLabel,
  getXrdLocalReferenceDraftMatchingBlockers,
  getXrdLocalReferenceValidationLevel,
  getXrdLocalReferenceValidationLevelLabel,
  isXrdLocalReferenceDraftEligibleForBackend,
  listXrdLocalReferenceDrafts,
  getXrdLocalReferenceStorageIssue,
  rejectXrdLocalReferenceDraft,
  saveXrdLocalReferenceDraft,
  type XRDStoredLocalReferenceRecord,
} from '../../data/xrdLocalReferences';
import { XRDReadinessPanel } from './xrd/XRDReadinessPanel';
import { XRDBoundaryPanel } from './xrd/XRDBoundaryPanel';
import { XpsBoundaryPanel } from './xps/XpsBoundaryPanel';
import { FtirBoundaryPanel } from './ftir/FtirBoundaryPanel';
import { RamanBoundaryPanel } from './raman/RamanBoundaryPanel';
import { XRDLocalReferencePanel } from './xrd/XRDLocalReferencePanel';
import { XRDReferenceMatchPanel } from './xrd/XRDReferenceMatchPanel';
import { XrdMatchInspection, XrdReferenceSelector, recordedXrdMatchParameters, xrdReferenceMarkers } from './xrd/XrdMatchInspection';
import { XRDProcessingParametersPanel } from './xrd/XRDProcessingParametersPanel';
import { saveXrdBackendEvidenceResult } from '../../data/xrdBackendEvidence';
import { type UploadProgress } from '../../services/uploadService';
import { ingestScientificSource } from '../../services/scientificSourceIntake';
import { usesServerScientificAuthority, ProcessingSaveError, uploadServerSource, commitTechniqueResultDurably, recoverServerDataset, loadProjectScientificRecords, canonicalResultReference } from '../../services/api/scientificRecords';
import { runRamanProcessing } from '../../agents/ramanAgent/runner';
import type { RamanProcessingResult } from '../../agents/ramanAgent/types';
import { getRamanProcessingParams, getRamanParameterSnapshot, convertToRamanProcessingParams } from '../../utils/ramanParameterAdapter';
import { assertXpsSourceAxes, assertXpsSourcePoints } from '../../utils/xpsSourceInput';
import { runXpsProcessing, type XpsProcessingResult } from '../../agents/xpsAgent/runner';
import { getXpsProcessingParams, getXpsParameterSnapshot, convertToXpsProcessingParams } from '../../utils/xpsParameterAdapter';
import { assertVibrationalAxes, validateSpectralInput } from '../../utils/vibrationalProcessing';
import { ftirSignalFromSource, processedFtirIntensityLabel } from '../../utils/ftirSignalRepresentation';
import { runFtirProcessing } from '../../agents/ftirAgent/runner';
import type { FtirProcessingResult } from '../../agents/ftirAgent/types';
import { getFtirProcessingParams, getFtirParameterSnapshot, convertToFtirProcessingParams } from '../../utils/ftirParameterAdapter';
import { demoDatasetToRamanDataset, demoDatasetToXpsDataset, demoDatasetToFtirDataset } from '../../utils/techniqueDatasetAdapters';
import { getDatasetsByTechnique, getDataset, getProcessingRun, getProcessingRuns, resolveProjectXpsDataset, type ProcessingRun } from '../../data/demoProjects';
import { calculateDSpacing } from '../../utils/xrdMath';
import { persistWorkspaceSettings } from '../../utils/workspaceSettings';
import type { GraphViewportAction } from '../../utils/graphViewport';
import { getTechniqueProcessingSupport } from '../../utils/techniqueProcessingSupport';
import { runWhenIdle } from '../../utils/idle';
import { identifyMaterialFeatures } from '../../hooks/useX7UniversalHook';

const RIGHT_TABS = ['Parameters', 'Evidence', 'Boundary'] as const;
type RightTab = (typeof RIGHT_TABS)[number];
type PipelineStepState = 'done' | 'active' | 'pending' | 'optional';

const RIGHT_PANEL_MIN_WIDTH = 300;
const RIGHT_PANEL_MAX_WIDTH = 520;
const RIGHT_PANEL_DEFAULT_WIDTH = 320;
const CENTER_PANEL_MIN_WIDTH = 520;

type GraphToolId = 'pan' | 'zoom' | 'select' | 'reset' | 'fit';
type GraphActionId = 'save-view' | 'export-graph' | 'focus-graph' | 'copy-view-link' | 'reset-layout' | 'restore-saved-view';

function debugXrdReprocessTrace(message: string, details?: Record<string, unknown>) {
  if (import.meta.env.DEV) {
    console.info(`[xrd-reprocess] ${message}`, details ?? {});
  }
}

const XRD_LOCAL_REFERENCE_PREVIEW_SUPPORTED_FORMATS = ['.csv', '.txt', '.xy', '.dat'];
const XRD_LOCAL_REFERENCE_PLANNED_CONVERTER_FORMATS = ['.raw', '.ras', '.xrdml', '.brml', '.uxd', '.cif'];
const XRD_LOCAL_REFERENCE_SELECTABLE_FORMATS = [
  ...XRD_LOCAL_REFERENCE_PREVIEW_SUPPORTED_FORMATS,
  ...XRD_LOCAL_REFERENCE_PLANNED_CONVERTER_FORMATS,
  '.card',
  '.jcpds',
  '.pdf',
  '.xml',
];
const XRD_LOCAL_REFERENCE_MAX_FILE_BYTES = 1024 * 1024;

const XRD_LOCAL_REFERENCE_EXPECTED_COLUMNS = [
  { column: 'two_theta', requirement: 'Required', detail: 'Reference peak position in degrees 2theta.' },
  { column: 'relative_intensity', requirement: 'Optional', detail: 'Relative peak intensity, usually 0-100.' },
  { column: 'hkl', requirement: 'Optional', detail: 'Miller index label for the reference reflection.' },
  { column: 'd_spacing', requirement: 'Optional', detail: 'Reference d-spacing in angstroms.' },
];

const XRD_LOCAL_REFERENCE_STATUS_PREVIEW = [
  { label: 'Not uploaded', detail: 'No local reference file is attached.' },
  { label: 'Parsed preview', detail: 'A supported text peak list was parsed for frontend review.' },
  { label: 'Partial preview', detail: 'Readable peak rows were kept and malformed rows were reported.' },
  { label: 'Peak extraction required', detail: 'Measured pattern imports need peak extraction before backend local-reference matching.' },
  { label: 'Requires converter', detail: 'Instrument-native, CIF, or reference-card files need a converter before preview or matching.' },
  { label: 'Unsupported or corrupted', detail: 'Damaged, binary, or unsupported files remain blocked from backend matching.' },
];

const GRAPH_TOOLS: Array<{ id: GraphToolId; label: string; Icon: React.ElementType }> = [
  { id: 'pan', label: 'Pan', Icon: Move },
  { id: 'zoom', label: 'Zoom', Icon: ZoomIn },
  { id: 'select', label: 'Select', Icon: MousePointer2 },
  { id: 'reset', label: 'Reset', Icon: RotateCcw },
  { id: 'fit', label: 'Fit to data', Icon: Maximize2 },
];

const GRAPH_ACTIONS: Array<{ id: GraphActionId; label: string; Icon: React.ElementType }> = [
  { id: 'save-view', label: 'Save View', Icon: Save },
  { id: 'export-graph', label: 'Export Graph', Icon: Download },
  { id: 'focus-graph', label: 'Focus Graph', Icon: Maximize2 },
  { id: 'copy-view-link', label: 'Copy View Link', Icon: Copy },
  { id: 'reset-layout', label: 'Reset Layout', Icon: RotateCcw },
  { id: 'restore-saved-view', label: 'Restore Saved View', Icon: RotateCcw },
];

function getCompactCenterTabLabel(label: string) {
  const compactLabels: Record<string, string> = {
    Residual: 'Resid.',
    Rietveld: 'Rietv.',
    'Chemical States': 'Chem.',
    Assignment: 'Assign.',
    'Functional Groups': 'Func.',
    'Mode Assignments': 'Modes',
  };
  return compactLabels[label] ?? label;
}

interface TechniqueWorkspaceShellProps {
  technique: TechniqueWorkspaceId;
  mode?: 'project' | 'quick';
  fileName?: string;
  sessionId?: string;
}

interface ProcessingLogEntry {
  id: string;
  timeLabel: string;
  message: string;
}

interface WorkspaceSessionState {
  storageKey: string;
  parameters: Record<string, TechniqueParameterValue>;
  pipelineStates: Record<string, PipelineStepState>;
  processingLog: ProcessingLogEntry[];
  dirty: boolean;
  pendingRecalculation: boolean;
  autoMode: boolean;
  lastProcessedLabel: string;
  lastAffectedStepIds: string[];
  presetSavedLabel?: string;
}

interface PaneLayoutState {
  storageKey: string;
  rightPanelWidth: number;
  rightPanelCollapsed: boolean;
  leftPanelCollapsed: boolean;
  graphFocusMode: boolean;
  lastUpdatedAt: string;
}

interface XRDBackendSignalSource {
  x: number[];
  y: number[];
  fileName?: string;
  uploadedRunId?: string;
}

type XRDReadinessAnalysisMode =
  | 'signal_processing_only'
  | 'candidate_screening'
  | 'targeted_candidate_match'
  | 'not_ready';

interface XRDReadinessState {
  hasSignal: boolean;
  hasKnownElements: boolean;
  hasDeclaredPhases: boolean;
  hasReferenceSet: boolean;
  referenceMatchEnabled: boolean;
  analysisMode: XRDReadinessAnalysisMode;
  message: string;
  tone: 'neutral' | 'info' | 'warning';
}

function statusBadgeClass(status: string) {
  const normalized = status.toLowerCase();
  if (normalized.includes('available') || normalized.includes('supported') || normalized.includes('ready')) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
  if (normalized.includes('required') || normalized.includes('pending') || normalized.includes('limited')) {
    return 'border-amber-200 bg-amber-50 text-amber-700';
  }
  if (normalized.includes('unsaved')) {
    return 'border-red-200 bg-red-50 text-red-700';
  }
  return 'border-slate-200 bg-slate-50 text-slate-700';
}

function formatStateLabel(state: PipelineStepState) {
  if (state === 'done') return 'done';
  if (state === 'active') return 'active';
  if (state === 'optional') return 'optional';
  return 'pending';
}

function makeTimeLabel() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const REFERENCE_MATCH_V2_BOUNDARY_NOTES = [
  'Candidate evidence only; not identity confirmation.',
  'Not phase purity confirmation.',
  'Composition-sensitive evidence required for stronger assignment.',
];

const REFERENCE_LIMITATION_REPLACEMENTS = [
  { pattern: new RegExp(`\\b${['confirmed', 'phase'].join(' ')}\\b`, 'gi'), replacement: 'phase assignment' },
  { pattern: new RegExp(`\\b${['identified', 'as'].join(' ')}\\b`, 'gi'), replacement: 'assigned as' },
  { pattern: new RegExp(`\\b${['pure', 'phase'].join(' ')}\\b`, 'gi'), replacement: 'single-phase material' },
  { pattern: new RegExp(`\\b${['definitive', 'match'].join(' ')}\\b`, 'gi'), replacement: 'strongest candidate' },
  { pattern: new RegExp(`\\b${['phase', 'purity', 'confirmed'].join(' ')}\\b`, 'gi'), replacement: 'phase purity assignment' },
];

function formatReferenceMatchNumber(value: number | null | undefined, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not available';
  return value.toFixed(digits);
}

function formatReferenceMatchPeakCount(candidate: XRDReferenceMatchV2Candidate | null) {
  const matchedCount = candidate?.matched_peak_count ?? candidate?.matched_peaks?.length;
  const referenceCount = candidate?.reference_peak_count;

  if (typeof matchedCount === 'number' && typeof referenceCount === 'number') {
    return `${matchedCount} / ${referenceCount}`;
  }
  if (typeof matchedCount === 'number') return String(matchedCount);
  return 'Not available';
}

function cleanReferenceLimitation(limitation: string) {
  return REFERENCE_LIMITATION_REPLACEMENTS.reduce(
    (text, { pattern, replacement }) => text.replace(pattern, replacement),
    limitation.trim(),
  );
}

function getReferenceMatchBoundaryNotes(referenceMatch: XRDReferenceMatchV2) {
  const backendLimitations = referenceMatch.limitations
    ?.map(cleanReferenceLimitation)
    .filter(Boolean) ?? [];

  return Array.from(new Set([...REFERENCE_MATCH_V2_BOUNDARY_NOTES, ...backendLimitations]));
}

function getProjectFromQuery(projectId: string | null): RegistryProject | null {
  if (!projectId || !isKnownProjectId(projectId)) return null;
  return getRegistryProject(projectId);
}

function getEvidenceSource(project: RegistryProject | null, technique: TechniqueWorkspaceId) {
  if (!project) return null;
  const techniqueLabel = technique === 'raman' ? 'Raman' : technique.toUpperCase();
  return project._raw.evidenceSources.find((source) => source.technique === techniqueLabel) ?? null;
}

function getTechniqueProjectState(project: RegistryProject | null, technique: TechniqueWorkspaceId) {
  if (!project) return null;
  return project.techniques.find((item) => item.id === technique) ?? null;
}

function getComparisonRow(project: RegistryProject | null, technique: TechniqueWorkspaceId) {
  if (!project) return null;
  return project.crossTechniqueComparison.matrix.find((row) => row.techniqueId === technique) ?? null;
}

function getFeatureRows(project: RegistryProject | null, focusedEvidence: DemoFocusedEvidenceSource | null, technique: TechniqueWorkspaceId) {
  if (!project || !focusedEvidence) {
    return [
      {
        label: 'Dataset',
        value: 'No project-linked dataset',
        detail: 'Open from a project to load registry evidence.',
      },
    ];
  }

  const graphPeaks = focusedEvidence.graphData?.peaks ?? [];
  if (graphPeaks.length > 0) {
    return graphPeaks.slice(0, 6).map((peak) => ({
      label: peak.label || `${technique.toUpperCase()} feature`,
      value: `${peak.position.toFixed(2)}`,
      detail: `Intensity ${peak.intensity.toFixed(0)}`,
    }));
  }

  const row = getComparisonRow(project, technique);
  const evidence = project.evidenceResults.find((item) => item.techniqueId === technique);
  const findings = evidence?.findings?.length ? evidence.findings : focusedEvidence.structuredEvidence?.bulletEvidence ?? [];
  return findings.slice(0, 5).map((finding, index) => ({
    label: row?.techniqueLabel || evidence?.displayName || technique.toUpperCase(),
    value: `Evidence ${index + 1}`,
    detail: finding,
  }));
}

function getDatasetLabel(project: RegistryProject | null, technique: TechniqueWorkspaceId) {
  const source = getEvidenceSource(project, technique);
  if (source?.datasetLabel) return source.datasetLabel;
  const techniqueState = getTechniqueProjectState(project, technique);
  if (techniqueState?.datasetLabel) return techniqueState.datasetLabel;
  if (project) return `${technique.toUpperCase()} evidence required`;
  return 'Untitled analysis';
}

function getTraceId(project: RegistryProject | null, technique: TechniqueWorkspaceId) {
  if (!project) return `standalone-${technique}-session`;
  const source = getEvidenceSource(project, technique);
  return source?.datasetId || `${project.id}-${technique}-required`;
}

function getDefaultParameters(config: TechniqueWorkspaceConfig) {
  return config.parameters.reduce<Record<string, TechniqueParameterValue>>((acc, control) => {
    acc[control.id] = Array.isArray(control.defaultValue)
      ? [...control.defaultValue]
      : control.defaultValue;
    return acc;
  }, {});
}

function coerceSharedOverrideValue(control: TechniqueParameterControl, value: unknown): TechniqueParameterValue {
  if (control.type === 'number' || control.type === 'range') {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : control.defaultValue;
  }
  if (control.type === 'toggle') {
    return value === true || String(value).toLowerCase() === 'true';
  }
  if (control.type === 'checkbox-group') {
    if (Array.isArray(value)) return value.map(String);
    return String(value).split(',').map((item) => item.trim()).filter(Boolean);
  }
  return String(value);
}

function mapSharedOverridesToSessionParameters(
  config: TechniqueWorkspaceConfig,
  overrides: Record<string, unknown>,
) {
  return config.parameters.reduce<Record<string, TechniqueParameterValue>>((acc, control) => {
    const value = overrides[control.label] ?? overrides[control.id];
    if (value !== undefined) {
      acc[control.id] = coerceSharedOverrideValue(control, value);
    }
    return acc;
  }, {});
}

export function mapPipelineStepStatusToState(status: PipelineStepStatus): PipelineStepState {
  if (status === 'completed') return 'done';
  if (status === 'active' || status === 'error') return 'active';
  if (status === 'skipped') return 'optional';
  return 'pending';
}

export function mapPipelineStatesToProcessingPipeline(
  pipelineConfig: { id: string; label: string }[],
  pipelineStates: Record<string, PipelineStepState>,
  existingProcessingPipeline: ProcessingPipelineStep[] = []
): ProcessingPipelineStep[] {
  return pipelineConfig.map((step) => {
    const state = pipelineStates[step.id] || 'pending';
    let status: PipelineStepStatus = 'pending';
    if (state === 'done') status = 'completed';
    else if (state === 'active') status = 'active';
    else if (state === 'optional') status = 'skipped';
    
    const existingStep = existingProcessingPipeline.find(p => p.id === step.id) || ({} as Partial<ProcessingPipelineStep>);
    
    return {
      id: step.id,
      label: step.label,
      status,
      timestamp: existingStep.timestamp,
      notes: existingStep.notes,
    };
  });
}

function getQuickSessionParameters(config: TechniqueWorkspaceConfig, quickSession: AnalysisSession | null) {
  const defaults = getDefaultParameters(config);
  if (!quickSession) return defaults;

  (quickSession.processingParameters ?? []).forEach((parameter) => {
    const control = config.parameters.find(
      (candidate) =>
        candidate.id.toLowerCase() === parameter.id.toLowerCase() ||
        candidate.label.toLowerCase() === parameter.label.toLowerCase(),
    );
    if (!control) return;

    if (control.type === 'number' || control.type === 'range') {
      const numeric = Number.parseFloat(parameter.value);
      defaults[control.id] = Number.isFinite(numeric) ? numeric : control.defaultValue;
      return;
    }

    if (control.type === 'toggle') {
      defaults[control.id] = parameter.value.toLowerCase() === 'true';
      return;
    }

    defaults[control.id] = parameter.value;
  });

  return defaults;
}

export function getDefaultPipelineStates(
  config: TechniqueWorkspaceConfig,
  hasProjectEvidence: boolean,
  hasProject: boolean,
  quickSession: AnalysisSession | null = null,
) {
  if (quickSession) {
    return config.pipeline.reduce<Record<string, PipelineStepState>>((acc, step) => {
      const sessionStep = (quickSession.processingPipeline ?? []).find((s) => s.id === step.id);
      acc[step.id] = sessionStep ? mapPipelineStepStatusToState(sessionStep.status) : 'pending';
      return acc;
    }, {});
  }

  return config.pipeline.reduce<Record<string, PipelineStepState>>((acc, step, index) => {
    const isLast = index === config.pipeline.length - 1;
    if (isLast) {
      acc[step.id] = 'optional';
    } else if (hasProjectEvidence && config.id !== 'xrd' && config.id !== 'ftir' && config.id !== 'raman') {
      acc[step.id] = index < 3 ? 'done' : 'pending';
    } else {
      acc[step.id] = 'pending';
    }
    return acc;
  }, {});
}

export function buildDefaultSession(
  storageKey: string,
  config: TechniqueWorkspaceConfig,
  hasProjectEvidence: boolean,
  hasProject: boolean,
  quickSession: AnalysisSession | null = null,
): WorkspaceSessionState {
  return {
    storageKey,
    parameters: getQuickSessionParameters(config, quickSession),
    pipelineStates: getDefaultPipelineStates(config, hasProjectEvidence, hasProject, quickSession),
    processingLog: [
      ...((quickSession?.processingLog ?? []).map((message, index) => ({
        id: `${storageKey}-quick-${index}`,
        timeLabel: makeTimeLabel(),
        message,
      }))),
      {
        id: `${storageKey}-init`,
        timeLabel: makeTimeLabel(),
        message: quickSession
          ? `${config.label} quick analysis session ${quickSession.analysisId} loaded.`
          : hasProject
            ? `${config.label} workspace loaded from project registry.`
            : `${config.label} standalone workspace initialized.`,
      },
    ].slice(0, 12),
    dirty: false,
    pendingRecalculation: quickSession?.status === 'draft' || quickSession?.status === 'processing',
    autoMode: true,
    lastProcessedLabel: quickSession ? quickSession.updatedLabel : 'Not processed in this session',
    lastAffectedStepIds: config.pipeline.slice(0, 3).map((step) => step.id),
  };
}

export function loadSessionState(
  storageKey: string,
  config: TechniqueWorkspaceConfig,
  hasProjectEvidence: boolean,
  hasProject: boolean,
  quickSession: AnalysisSession | null = null,
) {
  if (typeof window === 'undefined') {
    return buildDefaultSession(storageKey, config, hasProjectEvidence, hasProject, quickSession);
  }

  try {
    const raw = getRecordStorage().getItem(storageKey);
    if (!raw) return buildDefaultSession(storageKey, config, hasProjectEvidence, hasProject, quickSession);
    const parsed = JSON.parse(raw) as WorkspaceSessionState;
    return {
      ...buildDefaultSession(storageKey, config, hasProjectEvidence, hasProject, quickSession),
      ...parsed,
      storageKey,
      parameters: {
        ...getQuickSessionParameters(config, quickSession),
        ...parsed.parameters,
      },
      pipelineStates: {
        ...getDefaultPipelineStates(config, hasProjectEvidence, hasProject, quickSession),
        ...parsed.pipelineStates,
      },
    };
  } catch {
    return buildDefaultSession(storageKey, config, hasProjectEvidence, hasProject, quickSession);
  }
}

function addLog(state: WorkspaceSessionState, message: string): WorkspaceSessionState {
  return {
    ...state,
    processingLog: [
      {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        timeLabel: makeTimeLabel(),
        message,
      },
      ...state.processingLog,
    ].slice(0, 12),
  };
}

function markAffectedSteps(
  pipelineStates: Record<string, PipelineStepState>,
  affectedStepIds: string[],
  firstState: PipelineStepState,
  restState: PipelineStepState,
) {
  return Object.fromEntries(
    Object.entries(pipelineStates).map(([stepId, state]) => {
      const index = affectedStepIds.indexOf(stepId);
      if (index === 0) return [stepId, firstState];
      if (index > 0) return [stepId, restState];
      return [stepId, state];
    }),
  ) as Record<string, PipelineStepState>;
}

function getRunnerCompletedStepIds(technique: TechniqueWorkspaceId, hasReferenceMatch = false, applied?: { baselineMethod?: string; smoothingMethod?: string }): string[] {
  switch (technique) {
    case 'xrd':
      return [...(applied?.baselineMethod && applied.baselineMethod !== 'none' ? ['baseline'] : []),
        ...(applied?.smoothingMethod && applied.smoothingMethod !== 'none' ? ['smooth'] : []),
        'peaks', ...(hasReferenceMatch ? ['match'] : [])];
    case 'xps':
      return ['peak-detection'];
    case 'ftir':
      return [...(applied?.baselineMethod && applied.baselineMethod !== 'None' ? ['baseline-correction'] : []), ...(applied?.smoothingMethod && applied.smoothingMethod !== 'None' ? ['smoothing'] : []), 'band-detection', ...(hasReferenceMatch ? ['band-assignment'] : [])];
    case 'raman':
      return ['artifact-removal', ...(applied?.baselineMethod && applied.baselineMethod !== 'None' ? ['baseline-correction'] : []), ...(applied?.smoothingMethod && applied.smoothingMethod !== 'None' ? ['smoothing'] : []), 'peak-detection', ...(hasReferenceMatch ? ['mode-assignment'] : [])];
  }
}

function completeVibrationalPipeline(states: Record<string, PipelineStepState>, executed: string[]) {
  return Object.fromEntries(Object.entries(states).map(([id, state]) =>
    [id, executed.includes(id) ? 'done' : state === 'optional' ? 'optional' : 'pending'])) as Record<string, PipelineStepState>;
}

function acknowledgeProcessingSession(previous: WorkspaceSessionState, executedSelection: WorkspaceSessionState, steps: string[]): WorkspaceSessionState {
  if (previous.storageKey !== executedSelection.storageKey) return previous;
  const selectionChanged = JSON.stringify(previous.parameters) !== JSON.stringify(executedSelection.parameters);
  return { ...previous, dirty: selectionChanged ? previous.dirty : false,
    pendingRecalculation: selectionChanged,
    pipelineStates: selectionChanged ? previous.pipelineStates : completeVibrationalPipeline(previous.pipelineStates, steps),
    lastProcessedLabel: makeTimeLabel() };
}

function clampPaneWidth(width: number) {
  if (!Number.isFinite(width)) return RIGHT_PANEL_DEFAULT_WIDTH;
  return Math.min(RIGHT_PANEL_MAX_WIDTH, Math.max(RIGHT_PANEL_MIN_WIDTH, width));
}

function buildDefaultPaneLayout(storageKey: string): PaneLayoutState {
  return {
    storageKey,
    rightPanelWidth: RIGHT_PANEL_DEFAULT_WIDTH,
    rightPanelCollapsed: false,
    leftPanelCollapsed: false,
    graphFocusMode: false,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function loadPaneLayout(storageKey: string) {
  if (typeof window === 'undefined') return buildDefaultPaneLayout(storageKey);

  try {
    const raw = getRecordStorage().getItem(storageKey);
    if (!raw) return buildDefaultPaneLayout(storageKey);
    const parsed = JSON.parse(raw) as Partial<PaneLayoutState> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return buildDefaultPaneLayout(storageKey);
    return {
      ...buildDefaultPaneLayout(storageKey),
      storageKey,
      rightPanelWidth: typeof parsed.rightPanelWidth === 'number' ? clampPaneWidth(parsed.rightPanelWidth) : RIGHT_PANEL_DEFAULT_WIDTH,
      rightPanelCollapsed: parsed.rightPanelCollapsed === true,
      leftPanelCollapsed: parsed.leftPanelCollapsed === true,
      graphFocusMode: parsed.graphFocusMode === true,
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : new Date().toISOString(),
    };
  } catch {
    return buildDefaultPaneLayout(storageKey);
  }
}

function buildQuickGraphData(session: AnalysisSession | null, uploadedRuns: UploadedSignalRun[] = []) {
  if (!session) return null;

  const uploadedRun = session.uploadedRunId
    ? uploadedRuns.find((run) => run.id === session.uploadedRunId) ?? null
    : null;

  if (uploadedRun && uploadedRun.points.length > 0) {
    return {
      kind: 'graph' as const,
      type: session.technique.toUpperCase() as TechniqueId,
      data: uploadedRun.points,
      peaks: uploadedRun.extractedFeatures.map((feature) => ({
        position: feature.position,
        intensity: feature.intensity,
        label: feature.label,
        role: 'selected' as const,
      })),
      xLabel: uploadedRun.xAxisLabel,
      yLabel: uploadedRun.yAxisLabel,
    };
  }

  // ZERO-SUBSTITUTION / DATA INTEGRITY (DATA-R1A):
  // If this session represents an uploaded run or user upload, but the run is missing, deleted,
  // or empty: NEVER synthesize Gaussian curves. Return null so the truthful EmptyStateCard is shown.
  if (
    session.uploadedRunId ||
    session.source === 'user_uploaded' ||
    session.source === 'quick_analysis' ||
    session.origin === 'quick-analysis' ||
    session.origin === 'imported'
  ) {
    return null;
  }

  const markers = session.graphData?.markers ?? [];
  if (!markers.length) return null;
  const defaultMin = session.technique === 'xps' ? 0 : session.technique === 'ftir' ? 400 : 10;
  const defaultMax = session.technique === 'xps' ? 1000 : session.technique === 'ftir' ? 4000 : session.technique === 'raman' ? 3200 : 80;
  let min = defaultMin;
  let max = defaultMax;
  for (const marker of markers) {
    if (marker.position < min) min = marker.position;
    if (marker.position > max) max = marker.position;
  }
  const span = Math.max(1, max - min);
  const points = Array.from({ length: 240 }, (_, index) => {
    const x = min + (span * index) / 239;
    const baseline = 18 + Math.sin(index / 12) * 2;
    const peakSignal = markers.reduce((sum, marker) => {
      const width = span / 90;
      const distance = (x - marker.position) / width;
      return sum + marker.intensity * Math.exp(-0.5 * distance * distance);
    }, 0);
    return { x, y: baseline + peakSignal };
  });

  return {
    kind: 'graph' as const,
    type: session.technique.toUpperCase() as TechniqueId,
    data: points,
    peaks: markers.map((marker) => ({
      position: marker.position,
      intensity: marker.intensity,
      label: marker.label,
      role: 'selected' as const,
    })),
    xLabel: session.graphData.axisLabel,
    yLabel: session.graphData.yLabel,
  };
}

function buildSnapshotGraphData(dataset: DemoDataset | null) {
  if (!dataset?.dataPoints.length) return null;
  return {
    kind: 'graph' as const,
    type: dataset.technique.toUpperCase() as TechniqueId,
    data: dataset.dataPoints,
    peaks: dataset.detectedFeatures.map((feature) => ({
      position: feature.position,
      intensity: feature.intensity,
      label: feature.label,
      role: 'selected' as const,
    })),
    xLabel: dataset.xLabel,
    yLabel: dataset.yLabel,
  };
}

function getQuickFeatureRows(session: AnalysisSession | null, fallbackRows: Array<{ label: string; value: string; detail: string }>) {
  if (!session) return fallbackRows;
  if (!session.extractedFeatures.length) {
    return [
      {
        label: session.fileName,
        value: 'Raw upload',
        detail: displayProcessingDescription(session.processingState),
      },
    ];
  }

  return session.extractedFeatures.map((feature) => {
    const values = Object.entries(feature.values);
    const [firstKey, firstValue] = values[0] ?? ['Result', feature.label];
    return {
      label: feature.label,
      value: firstValue,
      detail: values.map(([key, value]) => `${key}: ${value}`).join(' | ') || firstKey,
    };
  });
}

function buildXrdBackendSignalSource(
  points: Array<{ x: number; y: number }>,
  source: Omit<XRDBackendSignalSource, 'x' | 'y'>,
): XRDBackendSignalSource | null {
  const finitePoints = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (finitePoints.length === 0) return null;

  return {
    ...source,
    x: finitePoints.map((point) => point.x),
    y: finitePoints.map((point) => point.y),
  };
}

function hasFiniteXrdSignalPoints(points: Array<{ x: number; y: number }> | undefined | null) {
  return Boolean(points?.some((point) => Number.isFinite(point.x) && Number.isFinite(point.y)));
}

function getXrdReadinessState({
  hasSignal,
  datasetContext,
  parameters,
}: {
  hasSignal: boolean;
  datasetContext: XRDDatasetContext;
  parameters: XRDParameters;
}): XRDReadinessState {
  const hasKnownElements = datasetContext.knownElements.length > 0;
  const hasDeclaredPhases = datasetContext.declaredPhases.length > 0;
  const hasReferenceSet = Boolean(parameters.referenceMatch.referenceSetId || datasetContext.referenceSetId);
  const referenceMatchEnabled = parameters.referenceMatch.enabled;

  if (!hasSignal) {
    return {
      hasSignal,
      hasKnownElements,
      hasDeclaredPhases,
      hasReferenceSet,
      referenceMatchEnabled,
      analysisMode: 'not_ready',
      message: 'Attach or load an XRD signal to enable processing.',
      tone: 'warning',
    };
  }

  if (!hasReferenceSet) {
    return {
      hasSignal,
      hasKnownElements,
      hasDeclaredPhases,
      hasReferenceSet,
      referenceMatchEnabled,
      analysisMode: 'signal_processing_only',
      message: 'XRD signal processing is available. Reference matching requires a selected reference set and sample context.',
      tone: 'neutral',
    };
  }

  if (!hasKnownElements) {
    return {
      hasSignal,
      hasKnownElements,
      hasDeclaredPhases,
      hasReferenceSet,
      referenceMatchEnabled,
      analysisMode: 'candidate_screening',
      message: 'Reference candidate screening is available. Add known elements to improve candidate filtering.',
      tone: 'info',
    };
  }

  return {
    hasSignal,
    hasKnownElements,
    hasDeclaredPhases,
    hasReferenceSet,
    referenceMatchEnabled,
    analysisMode: 'targeted_candidate_match',
    message: 'Targeted candidate matching is available under user-declared sample context.',
    tone: 'info',
  };
}

export interface ShouldExposeTechniqueOutputOptions {
  isUploadedContext: boolean;
  hasSnapshotDataset: boolean;
  hasQuickSession: boolean;
  hasRestoredRun: boolean;
  evidenceAvailable: boolean;
  graphPointCount: number;
  isXpsExplicitUnresolved?: boolean;
}

export function shouldExposeTechniqueOutput(options: ShouldExposeTechniqueOutputOptions): boolean {
  if (options.isXpsExplicitUnresolved) {
    return false;
  }
  if (options.isUploadedContext) {
    return options.hasSnapshotDataset || options.hasQuickSession || options.graphPointCount > 0;
  }
  if (!options.evidenceAvailable && !options.hasSnapshotDataset && !options.hasRestoredRun) {
    return false;
  }
  return options.evidenceAvailable || options.hasSnapshotDataset || options.hasRestoredRun || options.graphPointCount > 0;
}

export function isProcessingRunCurrentForWorkspace(
  run: { projectId?: string; technique?: string; datasetId?: string } | null | undefined,
  technique: string,
  projectId: string | null | undefined,
  datasetId: string | null | undefined,
): boolean {
  if (!run) return false;
  if (run.technique?.toLowerCase() !== technique.toLowerCase()) return false;
  if (projectId && run.projectId !== projectId) return false;
  if (datasetId && run.datasetId !== datasetId) return false;
  return true;
}

/** Reopen recorded peak measurements; do not substitute bundled reference rows. */
export function savedXrdRunToScientificFeatures(run: ProcessingRun): ScientificFeature[] {
  const wavelength = Number(run.parameters.wavelength);
  return run.detectedFeatures.map((peak, index) => ({
    id: `${run.id}-peak-${index}`, technique: 'xrd', position: peak.position,
    intensity: peak.intensity, fwhm: peak.fwhm, label: peak.label,
    dSpacing: Number.isFinite(wavelength) && wavelength > 0 ? calculateDSpacing(peak.position, wavelength) : undefined,
    assignment: peak.label?.startsWith('Candidate match:') ? peak.label : undefined,
  }));
}

/** The existing graph callback supplies a coordinate; ambiguous identities fail closed. */
export function resolveXrdInspectionFeature(features: ScientificFeature[], id: string | null): ScientificFeature | null {
  if (!id) return null;
  const matches = features.filter(feature => feature.id === id);
  if (matches.length !== 1 || !Number.isFinite(matches[0].position)) return null;
  return features.filter(feature => feature.position === matches[0].position).length === 1 ? matches[0] : null;
}

function formatXrdMeasurement(value: number | undefined, decimals: number): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(decimals) : 'unavailable';
}

/** Availability check only: never estimate a replacement width or modify a run. */
export function getXrdWidthLimitation(feature: ScientificFeature, processedTrace?: Array<{x: number; y: number}>): string | null {
  if (!Number.isFinite(feature.fwhm)) return 'FWHM unavailable: no finite recorded width.';
  if (feature.fwhm! <= 0.05) return 'FWHM unavailable: the recorded width reaches the runner minimum breadth floor.';
  const apex = processedTrace?.findIndex(point => point.x === feature.position) ?? -1;
  if (!processedTrace || apex < 0 || !Number.isFinite(processedTrace[apex].y)) return 'FWHM unavailable: the processed apex and crossing evidence are unavailable.';
  const halfHeight = processedTrace[apex].y / 2;
  const hasLeft = processedTrace.slice(0, apex).some(point => Number.isFinite(point.y) && point.y <= halfHeight);
  const hasRight = processedTrace.slice(apex + 1).some(point => Number.isFinite(point.y) && point.y <= halfHeight);
  return hasLeft && hasRight ? null : 'FWHM unavailable: both half-height crossings are not present in the processed range. Recorded breadth is boundary-limited.';
}

/** Saved spectra retain recorded measurements; missing assignments/scores stay missing. */
export function savedSpectralRunToScientificFeatures(run: ProcessingRun, technique: ScientificTechnique): ScientificFeature[] {
  return run.detectedFeatures.map((peak, index) => ({
    id: `${run.id}-feature-${index}`, technique, position: peak.position,
    intensity: peak.intensity, fwhm: peak.fwhm, label: peak.label,
  }));
}

/** An opened run's graph uses its persisted output, including an empty result. */
export function savedRunGraphData(run: ProcessingRun, labels?: { xLabel?: string; yLabel?: string }) {
  return { kind: 'graph' as const, type: run.technique.toLowerCase() as TechniqueId,
    data: run.outputData, peaks: run.detectedFeatures.map(peak => ({
      position: peak.position, intensity: peak.intensity, label: peak.label, role: 'selected' as const,
    })), xLabel: labels?.xLabel, yLabel: run.technique === 'FTIR' && run.processingAlgorithmVersion === 'ftir-processing-v3'
      ? processedFtirIntensityLabel(run.parameters.normalization) : labels?.yLabel };
}

/** Uploaded results retain measured widths and use their recorded radiation. */
export function savedUploadedXrdFeatures(run: UploadedSignalRun): ScientificFeature[] {
  const wavelength = Number(run.parameterSnapshot?.wavelength);
  return run.extractedFeatures.map((peak, index) => ({
    ...xrdPeakToScientificFeature(peak, index),
    dSpacing: Number.isFinite(wavelength) && wavelength > 0 ? calculateDSpacing(peak.position, wavelength) : undefined,
  }));
}

export function TechniqueWorkspaceShell({ technique, mode = 'project', fileName, sessionId }: TechniqueWorkspaceShellProps) {
  const projectContext = useProjectContext();
  const isQuickMode = mode === 'quick';
  const config = useMemo(() => getTechniqueWorkspaceConfig(technique), [technique]);
  const EvidenceDisclosure = technique === 'xrd' ? React.Fragment : 'div';
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Phase X6B: Access runtime context for reactive event dispatching
  const {
    updateRuntimeEvidence,
    setActiveStage,
    setProcessingStatus,
    set7E4ValidationStatus,
  } = useXrdWorkflowRuntime();
  const routeContext = getEvidenceRouteContext({
    authUser: user,
    searchParams,
    storedMode: getStoredWorkspaceMode(),
  });
  const effectiveWorkspaceMode = routeContext.effectiveWorkspaceMode;
  const isUploadedContext = routeContext.isUploadedContext;
  const querySessionId = routeContext.sessionId ?? sessionId;
  const nextIntent = searchParams.get('next');
  const localSession = useMemo(
    () => {
      try {
        const session = (isQuickMode || isUploadedContext) && querySessionId ? getAnalysisSession(querySessionId) : null;
        if (session && isUploadedContext && technique !== 'xrd' && !sessionMatchesUploadedSource(session, {
          technique, datasetId: routeContext.uploadedRunId, projectId: searchParams.get('project'),
        })) return { session: null, error: 'The saved session does not match the selected dataset, technique or project. Scientific records are unchanged.' };
        return { session, error: '' };
      }
      catch (reason) { return { session: null, error: reason instanceof Error ? reason.message : 'Local session catalog unavailable' }; }
    },
    [isQuickMode, isUploadedContext, querySessionId, technique, routeContext.uploadedRunId, searchParams],
  );
  const quickAnalysisSession = localSession.session;
  const requestedProjectId = searchParams.get('project');
  const requestedDatasetId = searchParams.get('dataset') || searchParams.get('datasetId');
  const requestedRunId = searchParams.get('run') || searchParams.get('runId');
  const [reReadTrigger, setReReadTrigger] = useState(0);
  const requestedCanonicalRunId = technique === 'xrd' ? searchParams.get('canonicalRun') : null;
  const xrdSelectionKey = requestedCanonicalRunId ?? requestedRunId ?? '';
  const xrdLocalCatalog = useMemo(() => {
    if (technique !== 'xrd' || usesServerScientificAuthority()) return { runs: [] as ProcessingRun[], error: '' };
    try { return { runs: getProcessingRuns(undefined, { strict: true }), error: '' }; }
    catch { return { runs: [] as ProcessingRun[], error: 'Saved results could not be read. No replacement result is displayed.' }; }
  // A successful explicit execution refreshes this read projection below.
  }, [technique, searchParams, reReadTrigger]);
  const restoredProcessingRun = useMemo(
    () => requestedRunId ? technique === 'xrd'
      ? xrdLocalCatalog.runs.find(run => run.id === requestedRunId) ?? null : getProcessingRun(requestedRunId) : null,
    [requestedRunId, technique, xrdLocalCatalog],
  );
  const blocksDemoProject = !isQuickMode && !isUploadedContext && effectiveWorkspaceMode === 'user' && Boolean(requestedProjectId) && isKnownProjectId(requestedProjectId);
  const project = useMemo(
    () => (blocksDemoProject || isUploadedContext ? null : getProjectFromQuery(requestedProjectId)),
    [blocksDemoProject, isUploadedContext, requestedProjectId],
  );
  // Uploaded sources keep their explicit Project even though no demo Project projection is loaded.
  // The durable commit still verifies this identity against the canonical source record.
  const projectId = project?.id ?? (isUploadedContext || usesServerScientificAuthority() ? requestedProjectId : null);
  const uploadProjectRef = useRef(projectId); uploadProjectRef.current = projectId;
  const resolvedWorkspaceDataset = useMemo(() => isUploadedContext ? null : resolveWorkspaceDataset(
    project, technique, requestedDatasetId ?? restoredProcessingRun?.datasetId),
    [isUploadedContext, project, technique, requestedDatasetId, restoredProcessingRun?.datasetId]);
  const projectSourceUnavailable = !isUploadedContext && Boolean(project || requestedDatasetId || requestedRunId) && (
    !resolvedWorkspaceDataset || Boolean(requestedRunId && !isProcessingRunCurrentForWorkspace(
      restoredProcessingRun, technique, projectId, resolvedWorkspaceDataset?.id)));

  const initialEvidenceSnapshot = useMemo<ProjectEvidenceSnapshot | null>(
    () => (projectId || isUploadedContext ? getProjectEvidenceSnapshot(isUploadedContext ? null : projectId, {
      source: routeContext.source,
      analysisSessionId: querySessionId,
      uploadedRunId: routeContext.uploadedRunId,
      driveFileId: routeContext.driveFileId,
      projectIdExplicit: Boolean(projectId) && !isUploadedContext,
      deferStoredContext: !isUploadedContext,
    }) : null),
    [projectId, isUploadedContext, routeContext.source, routeContext.uploadedRunId, routeContext.driveFileId, querySessionId],
  );
  const [evidenceSnapshot, setEvidenceSnapshot] = useState<ProjectEvidenceSnapshot | null>(initialEvidenceSnapshot);

  useEffect(() => {
    setEvidenceSnapshot(initialEvidenceSnapshot);
    if (!projectId || isUploadedContext) return;

    return runWhenIdle(() => {
      setEvidenceSnapshot(getProjectEvidenceSnapshot(projectId, {
        source: routeContext.source,
        analysisSessionId: querySessionId,
        uploadedRunId: routeContext.uploadedRunId,
        driveFileId: routeContext.driveFileId,
        projectIdExplicit: true,
      }));
    });
  }, [initialEvidenceSnapshot, isUploadedContext, projectId, querySessionId, routeContext.source, routeContext.uploadedRunId, routeContext.driveFileId]);
  const focusedEvidence = useMemo(
    () => (project && !isUploadedContext ? getFocusedEvidenceSource(project, technique) : null),
    [project, isUploadedContext, technique],
  );
  const techniqueState = getTechniqueProjectState(project, technique);
  const evidenceSource = getEvidenceSource(project, technique);
  const snapshotDataset =
    isUploadedContext && evidenceSnapshot?.activeDataset?.technique.toLowerCase() === technique
      ? evidenceSnapshot.activeDataset
      : null;

  const resolvedProjectXpsDataset = useMemo(() => {
    if (technique !== 'xps' || isUploadedContext) return null;
    return resolveProjectXpsDataset(project, requestedDatasetId);
  }, [technique, isUploadedContext, project, requestedDatasetId]);

  const isRestoredXpsRun = technique === 'xps' && Boolean(restoredProcessingRun || snapshotDataset);

  const isXpsExplicitUnresolved = useMemo(() => {
    if (technique !== 'xps' || isUploadedContext || isRestoredXpsRun) {
      return false;
    }
    if (requestedDatasetId) {
      return !resolvedProjectXpsDataset;
    }
    if (project) {
      const source = getEvidenceSource(project, 'xps');
      return Boolean(source) && !resolvedProjectXpsDataset;
    }
    return false;
  }, [technique, isUploadedContext, isRestoredXpsRun, requestedDatasetId, project, resolvedProjectXpsDataset]);

  const datasetLabel = isUploadedContext
    ? snapshotDataset?.fileName || evidenceSnapshot?.activeDataset?.fileName || quickAnalysisSession?.fileName || fileName || 'Uploaded dataset'
    : isQuickMode
      ? quickAnalysisSession?.fileName || fileName || 'Uploaded dataset'
      : (technique === 'xps' && resolvedProjectXpsDataset?.fileName)
        ? resolvedProjectXpsDataset.fileName
        : resolvedWorkspaceDataset?.fileName || requestedDatasetId || getDatasetLabel(project, technique);
  const activeUploadedRunId = routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? null;
  const activeUploadedRun = activeUploadedRunId ? getUploadedRunById(activeUploadedRunId) : null;
  const xrdResultProjectId = isUploadedContext
    ? requestedProjectId ?? activeUploadedRun?.projectId ?? (usesServerScientificAuthority() ? null : 'user-workspace') : projectId;
  const uploadedRunMismatch = technique === 'xrd' && isUploadedContext && Boolean(requestedRunId) && !isProcessingRunCurrentForWorkspace(
    restoredProcessingRun, 'xrd', xrdResultProjectId, activeUploadedRunId);
  const workspaceSourceUnavailable = projectSourceUnavailable || uploadedRunMismatch
    || (technique === 'xrd' && isUploadedContext && !uploadedSourceMatchesWorkspace(activeUploadedRun, {
      datasetId: activeUploadedRunId ?? '', technique: 'xrd', projectId: requestedProjectId ?? projectContext?.selectedProjectId,
    }))
    || (technique === 'xrd' && !usesServerScientificAuthority() && Boolean(requestedCanonicalRunId));
  const datasetStatus = workspaceSourceUnavailable ? 'Unavailable' : isUploadedContext
    ? quickAnalysisSession ? getStatusLabel(quickAnalysisSession.status) : evidenceSnapshot?.activeDataset ? 'Available' : 'Metadata only'
    : isQuickMode
      ? quickAnalysisSession ? getStatusLabel(quickAnalysisSession.status) : 'Processing'
      : focusedEvidence?.status || (project ? 'Required' : 'Standalone');
  const runtimeContext = isUploadedContext
    ? {
      sourceMode: evidenceSnapshot?.sourceMode ?? 'user_uploaded',
      runtimeMode: evidenceSnapshot?.runtimeMode ?? 'demo',
      permissionMode: evidenceSnapshot?.permissionMode ?? 'read_only',
      sourceLabel: evidenceSnapshot?.sourceLabel ?? 'User-uploaded evidence',
      approvalStatus: evidenceSnapshot?.approvalStatus ?? 'not_required',
    } as const
    : isQuickMode
      ? getRuntimeContextForEvidenceSource('user_uploaded')
      : effectiveWorkspaceMode === 'user' && !project
        ? getRuntimeContextForEvidenceSource('user_uploaded')
        : {
          sourceMode: evidenceSnapshot?.sourceMode ?? 'demo_preloaded',
          runtimeMode: evidenceSnapshot?.runtimeMode ?? 'demo',
          permissionMode: evidenceSnapshot?.permissionMode ?? 'read_only',
          sourceLabel: evidenceSnapshot?.sourceLabel ?? 'Demo evidence',
          approvalStatus: evidenceSnapshot?.approvalStatus ?? 'not_required',
        } as const;

  const rawSampleIdentity =
    activeUploadedRun?.sampleIdentity ||
    activeUploadedRun?.lockedContext?.sampleIdentity ||
    project?.title ||
    project?.context.sampleDescription;
  const isSentinelIdentity = !rawSampleIdentity || /^(unknown\s*sample|unknown|n\/?a|none|unassigned)$/i.test(rawSampleIdentity.trim());
  const activeSampleIdentity = isSentinelIdentity ? null : rawSampleIdentity.trim();

  const contextRows = useMemo(() => {
    if (technique === 'xrd') return undefined;
    const rows: { label: string; value: string }[] = [];
    if (activeSampleIdentity) {
      rows.push({ label: 'Sample name', value: activeSampleIdentity });
    }
    if (technique === 'ftir' || technique === 'raman') {
      const rawMaterial = project?.materialSystem || project?.context.sampleDescription;
      if (rawMaterial && rawMaterial.trim().length > 0 && rawMaterial !== activeSampleIdentity) {
        rows.push({ label: 'Provided Material', value: rawMaterial });
      }
    }
    return rows;
  }, [technique, activeSampleIdentity, project?.materialSystem, project?.context.sampleDescription]);

  // XRD Backend integration state (XRD workspace only)
  const isXrdBackendEnabled =
    technique === 'xrd' &&
    Boolean(import.meta.env.VITE_XRD_API_URL || import.meta.env.VITE_XRD_BACKEND_URL);
  const [xrdParameters, setXrdParameters] = useState<XRDParameters>(cloneDefaultXrdParameters);
  const [xrdDatasetContext, setXrdDatasetContext] = useState<XRDDatasetContext>(createDefaultXrdDatasetContext);
  const [xrdBackendHealth, setXrdBackendHealth] = useState<XRDHealthStatus | null>(null);
  const [xrdBackendResult, setXrdBackendResult] = useState<XRDNormalizedResult | null>(null);
  const [xrdBackendLoading, setXrdBackendLoading] = useState(false);
  const [xrdBackendError, setXrdBackendError] = useState<string | null>(null);
  const [xrdProcessingFailure, setXrdProcessingFailure] = useState<{ sourceKey: string; message: string } | null>(null);
  const [xrdExecutingSource, setXrdExecutingSource] = useState<string | null>(null);
  const xrdExecutionRef = useRef<string | null>(null);
  const [xrdBackendSaved, setXrdBackendSaved] = useState(false);
  const [useXrdLocalReferenceForBackend, setUseXrdLocalReferenceForBackend] = useState(false);
  const [xrdPipelineResult, setXrdPipelineResult] = useState<{
    datasetId: string;
    peaks: (XrdDetectedPeak & { assignment?: string; confidence?: number })[];
    result: ReturnType<typeof runXrdPhaseIdentificationAgent>;
    parameters: XrdProcessingParams;
    processingRunId?: string;
    selectionKey: string;
    sourceProjectId: string;
  } | null>(null);
  const [serverSaveState, setServerSaveState] = useState<'unsaved' | 'saving' | 'saved' | 'failed' | 'completion-unknown' | 'processing-failed'>('unsaved');
  const commitDurably = async (input: CommitTechniqueProcessingRunInput) => {
    if (usesServerScientificAuthority()) setServerSaveState('saving');
    try {
      const committed = await commitTechniqueResultDurably(input);
      if (usesServerScientificAuthority()) setServerSaveState('saved');
      return committed;
    } catch (error) {
      if (usesServerScientificAuthority()) setServerSaveState(error instanceof ProcessingSaveError && error.stage === 'COMPLETION_UNKNOWN' ? 'completion-unknown' : 'failed');
      throw error;
    }
  };

  // PARITY-R1: Demo runtime result state bound strictly to active dataset identity
  const activeDemoDatasetId = isUploadedContext ? null : resolvedWorkspaceDataset?.id ?? requestedDatasetId ?? null;

  const [demoXpsState, setDemoXpsState] = useState<{ datasetId: string; result: XpsProcessingResult } | null>(null);
  const [vibrationalProcessingError, setVibrationalProcessingError] = useState<string | null>(null);
  const [vibrationalProcessingBusy, setVibrationalProcessingBusy] = useState(false);
  const [demoFtirState, setDemoFtirState] = useState<{ datasetId: string; result: FtirProcessingResult } | null>(null);
  const [demoRamanState, setDemoRamanState] = useState<{ datasetId: string; result: RamanProcessingResult } | null>(null);

  // Invariant: Result produced from Dataset A must never render after switching to Dataset B
  useEffect(() => {
    setXrdPipelineResult(null);
    setXrdProcessingError(null);
    setXrdBackendResult(null);
    setXrdBackendError(null);
    setDemoXpsState(null);
    setDemoFtirState(null);
    setVibrationalProcessingError(null);
    setDemoRamanState(null);
  }, [projectId, activeDemoDatasetId, technique]);

  const demoXpsResult = (demoXpsState && demoXpsState.datasetId === (isUploadedContext ? activeUploadedRunId : activeDemoDatasetId)) ? demoXpsState.result : null;
  const demoFtirResult = (demoFtirState && demoFtirState.datasetId === (isUploadedContext ? activeUploadedRunId : activeDemoDatasetId)) ? demoFtirState.result : null;
  const demoRamanResult = (demoRamanState && demoRamanState.datasetId === activeDemoDatasetId) ? demoRamanState.result : null;
  const currentRestoredRun = !isUploadedContext && isProcessingRunCurrentForWorkspace(
    restoredProcessingRun, technique, projectId, activeDemoDatasetId) ? restoredProcessingRun : null;

  // Backend Status Hook
  const { xrdStatus, agentStatus } = useBackendStatus(
    false,
    xrdBackendLoading,
    false
  );

  const triggerReRead = () => setReReadTrigger((prev) => prev + 1);

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  // DATA-R1B-2: async hydration state machine for uploaded dataset resolution
  type UploadHydrationState = 'IDLE' | 'LOADING' | 'AVAILABLE' | 'UNAVAILABLE' | 'ERROR';
  const [uploadHydrationState, setUploadHydrationState] = useState<UploadHydrationState>('IDLE');
  const [uploadHydrationError, setUploadHydrationError] = useState<string | null>(null);

  // DATA-R1B-2: IDB-authoritative hydration — ids whose canonical record has been
  // confirmed AVAILABLE from IndexedDB (either via this tab's ingest or a reload read).
  const resolvedCanonicalIdsRef = useRef<Set<string>>(new Set());

  // DATA-R1B-3: canonical processing coordinates from IndexedDB.
  // These are the IDB-authoritative rawPoints and fidelity for the CURRENTLY active
  // dataset. Cleared on dataset/run change, LOADING, IDLE, UNAVAILABLE, ERROR.
  // A previous dataset's canonical coordinates must never be usable while the current
  // dataset is unresolved.
  const [canonicalRawPoints, setCanonicalRawPoints] = useState<ReadonlyArray<UploadedSignalPoint> | null>(null);
  const [canonicalFidelity, setCanonicalFidelity] = useState<DatasetFidelity | null>(null);
  // Track which dataset id the canonical state belongs to, for stale-async guard
  const canonicalOwnerIdRef = useRef<string | null>(null);

  // DATA-R1B-2: CANONICAL_RAW_INGEST
  // handleUploadSuccess receives the run AND the original File so that exact source bytes
  // are committed to IndexedDB (VERIFIED_SOURCE_BYTES). Canonical persistence is the
  // authority: on failure the upload is NOT treated as persisted evidence.
  const handleUploadSuccess = async (run: UploadedSignalRun, file: File, onProgress?: UploadProgress, signal?: AbortSignal) => {
    setUploadHydrationState('LOADING');
    setUploadHydrationError(null);

    let intake: Awaited<ReturnType<typeof ingestScientificSource>>;
    try {
      intake = await ingestScientificSource(run, file, projectId, onProgress, signal);
    } catch (error) {
      setUploadHydrationState('ERROR');
      setUploadHydrationError(error instanceof Error ? error.message : 'Source intake failed');
      throw error;
    }
    run = intake.run;
    if (signal?.aborted || uploadProjectRef.current !== projectId) throw new DOMException('Intake context changed', 'AbortError');
    const { rawPoints, ingestResult } = intake;

    resolvedCanonicalIdsRef.current.add(run.id);

    // DATA-R1B-3: set canonical processing coordinates from the just-ingested record.
    // rawPoints here is the pre-binning full-resolution parse (no grouping/binning).
    canonicalOwnerIdRef.current = run.id;
    setCanonicalRawPoints(rawPoints);
    setCanonicalFidelity('FULL_RESOLUTION');

    setUploadHydrationState('AVAILABLE');

    const techLower = technique.toLowerCase() as 'xrd' | 'xps' | 'ftir' | 'raman';
    const created = createAnalysisSession(techLower, run.fileName);
    const session = saveAnalysisSession({
      ...created,
      fileSizeLabel: 'Uploaded file',
      source: 'user_uploaded',
      uploadedRunId: run.id,
      origin: 'quick-analysis',
      projectId: projectId ?? undefined,
      projectName: project?.title,
      status: 'draft',
      processingState: 'Source saved; no persisted processing Result selected',
      processingLog: [
        `User-uploaded evidence session ${created.analysisId} created from ${run.fileName}`,
        `Source: user_uploaded`,
        `Upload run: ${run.id}`,
        `Canonical IDB commit: ${ingestResult.ok ? 'confirmed' : 'failed'}`,
        `Parse status: ${run.parserExecution?.message ?? 'Parser origin unavailable'}`,
        `Project: ${projectId ?? 'No project'}`,
        ...created.processingLog,
      ],
    });

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('source', 'user_uploaded');
    nextParams.set('upload', run.id);
    nextParams.set('sessionId', session.analysisId);
    nextParams.set('technique', techLower);
    setSearchParams(nextParams);

    triggerReRead();
    setIsUploadModalOpen(false);
  };

  const [uploadedRunsForGraph, setUploadedRunsForGraph] = useState<UploadedSignalRun[]>([]);
  useEffect(() => {
    if (!quickAnalysisSession?.uploadedRunId) {
      setUploadedRunsForGraph([]);
      return;
    }

    return runWhenIdle(() => {
      setUploadedRunsForGraph(readUploadedSignalRuns());
    });
  }, [quickAnalysisSession?.uploadedRunId, reReadTrigger]);

  // DATA-R1B-2/R1B-3: IDB-authoritative hydration for a referenced uploaded dataset.
  // IndexedDB is the persistence/hydration authority: localStorage presence alone never
  // establishes AVAILABLE. LOADING keeps processing disabled; UNAVAILABLE/ERROR never
  // substitute demo or synthetic data.
  // DATA-R1B-3: On AVAILABLE, canonical rawPoints and fidelity are loaded from the IDB
  // record and set in component state for processing input. Canonical state is cleared on
  // any non-AVAILABLE state or dataset change to prevent stale coordinates from a previous
  // dataset leaking into the current processing path.
  const activeHydrationRunId =
    routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? null;
  useEffect(() => {
    if (!activeHydrationRunId) {
      setUploadHydrationState('IDLE');
      setUploadHydrationError(null);
      // DATA-R1B-3: clear canonical state on IDLE
      setCanonicalRawPoints(null);
      setCanonicalFidelity(null);
      canonicalOwnerIdRef.current = null;
      return;
    }

    // DATA-R1B-3: if the active dataset changed, clear stale canonical state immediately
    if (canonicalOwnerIdRef.current !== activeHydrationRunId) {
      setCanonicalRawPoints(null);
      setCanonicalFidelity(null);
      canonicalOwnerIdRef.current = null;
    }

    if (resolvedCanonicalIdsRef.current.has(activeHydrationRunId)) {
      // Already resolved in this session — but canonical state may have been cleared
      // (e.g. by a dataset switch and back). Re-load from IDB if needed.
      if (canonicalOwnerIdRef.current === activeHydrationRunId && canonicalRawPoints !== null) {
        setUploadHydrationState('AVAILABLE');
        setUploadHydrationError(null);
        return;
      }
      // Fall through to IDB load below
    }

    let cancelled = false;
    setUploadHydrationState('LOADING');
    setUploadHydrationError(null);
    // DATA-R1B-3: clear canonical state while LOADING
    setCanonicalRawPoints(null);
    setCanonicalFidelity(null);
    canonicalOwnerIdRef.current = null;

    void (async () => {
      try {
        // Storage-level check first: an IndexedDB failure is a truthful ERROR, not
        // UNAVAILABLE (getCanonicalDatasetRecord returns null when storage is unavailable).
        if (!usesServerScientificAuthority()) await openCanonicalDatabase();
        const record = await getCanonicalDatasetRecord(activeHydrationRunId, { fresh: !usesServerScientificAuthority() });
        // Inspection does not migrate or create scientific source records. Missing
        // canonical raw data remains unavailable until a separately authorized action.
        if (cancelled) return;
        // DATA-R1B-3: stale-async guard — ignore if activeHydrationRunId changed
        if (record && record.availability === 'AVAILABLE') {
          if (usesServerScientificAuthority()) setServerSaveState(requestedCanonicalRunId && record.canonicalResult?.runId === requestedCanonicalRunId ? 'saved' : 'unsaved');
          resolvedCanonicalIdsRef.current.add(activeHydrationRunId);
          // DATA-R1B-3: set canonical processing coordinates from IDB
          canonicalOwnerIdRef.current = activeHydrationRunId;
          setCanonicalRawPoints(record.rawPoints ?? null);
          setCanonicalFidelity(record.fidelity);
          setUploadHydrationState('AVAILABLE');
        } else {
          // Canonical record missing or RAW_UNAVAILABLE: no processing, no synthetic fallback.
          setCanonicalRawPoints(null);
          setCanonicalFidelity(null);
          canonicalOwnerIdRef.current = null;
          setUploadHydrationState('UNAVAILABLE');
        }
      } catch (error) {
        if (cancelled) return;
        setCanonicalRawPoints(null);
        setCanonicalFidelity(null);
        canonicalOwnerIdRef.current = null;
        setUploadHydrationState('ERROR');
        setUploadHydrationError(
          error instanceof Error ? error.message : 'IndexedDB read failed while resolving the uploaded dataset.',
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeHydrationRunId, reReadTrigger]);


  const serverXrdCatalogKey = `${user?.userId ?? ''}:${projectContext?.selectedProjectId ?? ''}:${activeHydrationRunId ?? ''}:${activeUploadedRun?.datasetSha256 ?? ''}`;
  const [serverXrdCatalog, setServerXrdCatalog] = useState<{ key: string; runs: ProcessingRun[]; error: string } | null>(null);
  useEffect(() => {
    if (technique !== 'xrd' || !usesServerScientificAuthority() || !activeHydrationRunId || !projectContext?.selectedProjectId) return;
    const controller = new AbortController();
    const selectedProjectId = projectContext.selectedProjectId;
    setServerXrdCatalog(null);
    void loadProjectScientificRecords(selectedProjectId, controller.signal).then(records => {
      const selected = records.datasets.find(item => item.dataset.id === activeHydrationRunId);
      if (!selected || selected.dataset.projectId !== selectedProjectId || selected.dataset.technique.toLowerCase() !== 'xrd') throw new Error('Dataset unavailable');
      const runs: ProcessingRun[] = selected.results.map(result => {
        if (!activeUploadedRun?.datasetSha256 || result.sourceSha256 !== activeUploadedRun.datasetSha256) throw new Error('Result/source mismatch');
        return { id: result.runId, datasetId: result.datasetId, projectId: result.projectId, technique: 'XRD',
          timestamp: result.createdAt, parameters: result.parameters as ProcessingRun['parameters'],
          outputData: result.outputPoints, detectedFeatures: result.features, evidence: [], log: [],
          processingAlgorithmVersion: result.runnerVersion ?? undefined, canonicalResult: canonicalResultReference(result) };
      });
      if (new Set(runs.map(run => run.id)).size !== runs.length) throw new Error('Ambiguous Result catalog');
      if (!controller.signal.aborted) setServerXrdCatalog({ key: serverXrdCatalogKey, runs, error: '' });
    }).catch(() => {
      if (!controller.signal.aborted) setServerXrdCatalog({ key: serverXrdCatalogKey, runs: [], error: 'Saved results could not be loaded. No replacement result is displayed.' });
    });
    return () => controller.abort();
  }, [technique, serverXrdCatalogKey, reReadTrigger]);
  const currentServerXrdCatalog = serverXrdCatalog?.key === serverXrdCatalogKey ? serverXrdCatalog : null;
  const xrdSavedRuns = (usesServerScientificAuthority() ? currentServerXrdCatalog?.runs ?? [] : xrdLocalCatalog.runs)
    .filter(run => Boolean(activeHydrationRunId ?? activeDemoDatasetId) && isProcessingRunCurrentForWorkspace(
      run, 'xrd', xrdResultProjectId, activeHydrationRunId ?? activeDemoDatasetId));
  const savedDemoXrdRun = technique === 'xrd' && xrdSelectionKey && !workspaceSourceUnavailable
    ? xrdSavedRuns.find(run => run.id === xrdSelectionKey) ?? null : null;
  const xrdSelectedRunUnavailable = technique === 'xrd' && Boolean(xrdSelectionKey) && !savedDemoXrdRun;
  const currentXrdPipeline = xrdPipelineResult?.datasetId === (activeHydrationRunId ?? activeDemoDatasetId)
    && xrdPipelineResult.selectionKey === xrdSelectionKey && !workspaceSourceUnavailable && !xrdSelectedRunUnavailable ? xrdPipelineResult : null;
  const xrdRawView = technique === 'xrd' && !currentXrdPipeline && !savedDemoXrdRun;
  const displayedXrdRecordedRun = currentXrdPipeline?.processingRunId
    ? xrdSavedRuns.find(run => run.id === currentXrdPipeline.processingRunId) ?? null
    : savedDemoXrdRun;
  const quickGraphData = useMemo(
    () => buildQuickGraphData(quickAnalysisSession, uploadedRunsForGraph),
    [quickAnalysisSession, uploadedRunsForGraph],
  );
  const uploadedGraphData = useMemo(() => buildSnapshotGraphData(snapshotDataset), [snapshotDataset]);
  const savedGraphRun = technique === 'xrd' ? displayedXrdRecordedRun : currentRestoredRun;
  const savedGraphData = useMemo(() => savedGraphRun ? savedRunGraphData(savedGraphRun, focusedEvidence?.graphData) : null,
    [savedGraphRun, focusedEvidence?.graphData]);
  const selectedSourceGraph = useMemo(() => buildSnapshotGraphData(resolvedWorkspaceDataset), [resolvedWorkspaceDataset]);
  const rawXrdGraph = useMemo(() => {
    if (technique !== 'xrd') return null;
    if (!isUploadedContext) return selectedSourceGraph ? { ...selectedSourceGraph, peaks: [] } : null;
    if (uploadHydrationState !== 'AVAILABLE' || canonicalOwnerIdRef.current !== activeHydrationRunId || !canonicalRawPoints?.length) return null;
    return { kind: 'graph' as const, type: 'xrd' as const, peaks: [],
      data: canonicalRawPoints.map(point => ({ x: point.x, y: point.y })),
      xLabel: activeUploadedRun?.xAxisLabel, yLabel: activeUploadedRun?.yAxisLabel };
  }, [technique, isUploadedContext, selectedSourceGraph, uploadHydrationState, activeHydrationRunId, canonicalRawPoints, activeUploadedRun?.xAxisLabel, activeUploadedRun?.yAxisLabel]);
  const rawGraphData = workspaceSourceUnavailable || xrdSelectedRunUnavailable ? null : savedGraphData ?? (technique === 'xrd'
    ? rawXrdGraph : isUploadedContext ? quickGraphData ?? uploadedGraphData : selectedSourceGraph);
  const graphData = useMemo(() => {
    if (workspaceSourceUnavailable || xrdSelectedRunUnavailable) return null;
    // After acknowledgement, inspect the exact Saved record using its existing feature mapping.
    // Runner/transient identifiers remain distinct and are never rewritten into persisted IDs.
    if (technique === 'xrd' && savedGraphData) return savedGraphData;
    if (rawGraphData && technique === 'xrd' && currentXrdPipeline) {
      return { ...rawGraphData,
        data: currentXrdPipeline.result.preprocessedData.map(point => ({ x: point.x, y: point.normalizedIntensity })),
        peaks: currentXrdPipeline.peaks.map(peak => ({ ...peak, role: 'selected' as const })),
      };
    }
    if (technique === 'xps') {
      if (isXpsExplicitUnresolved) return null;
      if (!isUploadedContext && !isRestoredXpsRun && !resolvedProjectXpsDataset) return null;
    }
    if (rawGraphData && technique === 'xps' && demoXpsResult) {
      return { ...rawGraphData,
        data: demoXpsResult.signal.bindingEnergy.map((x, i) => ({ x, y: demoXpsResult.signal.intensity[i] })),
        peaks: demoXpsResult.peaks.map(p => ({ position: p.bindingEnergy, intensity: p.intensity,
          label: p.assignment ?? `Peak at ${p.bindingEnergy.toFixed(1)} eV`, fwhm: p.fwhm, prominence: p.prominence })),
        yLabel: `Processed ${rawGraphData.yLabel ?? 'intensity (a.u.)'}` };
    }
    if (rawGraphData && (demoFtirResult || (!isUploadedContext && demoRamanResult))) {
      const axis = demoFtirResult ? demoFtirResult.signal.wavenumber : demoRamanResult!.signal.ramanShift;
      const intensity = demoFtirResult ? demoFtirResult.signal.absorbance : demoRamanResult!.signal.intensity;
      return { ...rawGraphData, data: axis.map((x, i) => ({ x, y: intensity[i] })),
        yLabel: demoFtirResult ? processedFtirIntensityLabel(demoFtirResult.parametersUsed.normalization) : 'Processed intensity (a.u.)' };
    }
    return rawGraphData;
  }, [workspaceSourceUnavailable, xrdSelectedRunUnavailable, savedGraphData, currentXrdPipeline, demoXpsResult, demoFtirResult, demoRamanResult, technique, isXpsExplicitUnresolved, isUploadedContext, isRestoredXpsRun, resolvedProjectXpsDataset, rawGraphData]);

  const hasActiveTechniqueData = useMemo(() => {
    if (isUploadedContext && technique !== 'xrd' && activeUploadedRunId && !uploadedSourceMatchesWorkspace(
      activeUploadedRun, { datasetId: activeUploadedRunId, technique, projectId: projectId ?? projectContext?.selectedProjectId },
    )) return false;
    if (workspaceSourceUnavailable) return false;
    return shouldExposeTechniqueOutput({
      isUploadedContext,
      hasSnapshotDataset: Boolean(snapshotDataset),
      hasQuickSession: Boolean(quickAnalysisSession),
      hasRestoredRun: Boolean(restoredProcessingRun),
      evidenceAvailable: !isUploadedContext ? Boolean(resolvedWorkspaceDataset) : Boolean(evidenceSource?.available),
      graphPointCount: graphData?.data?.length ?? 0,
      isXpsExplicitUnresolved,
    });
  }, [
    workspaceSourceUnavailable,
    resolvedWorkspaceDataset,
    isUploadedContext,
    snapshotDataset,
    quickAnalysisSession,
    restoredProcessingRun,
    technique,
    isRestoredXpsRun,
    resolvedProjectXpsDataset,
    evidenceSource?.available,
    graphData?.data?.length,
    isXpsExplicitUnresolved,
    activeUploadedRunId, activeUploadedRun, projectId, projectContext?.selectedProjectId,
  ]);

  const canonicalXrdPoints = useCanonicalXrdInput(
    technique,
    activeHydrationRunId,
    uploadHydrationState === 'AVAILABLE',
    canonicalOwnerIdRef.current,
    canonicalRawPoints,
    canonicalFidelity,
  );

  // DATA-R1B-3: rawXrdPoints for XRD display/preview processing.
  // For uploaded FULL_RESOLUTION / LEGACY_COMPACTED datasets: use canonical IDB rawPoints
  // via prepareCanonicalForProcessing — NO 0.005 binning, no re-grouping.
  // For demo/non-uploaded datasets: use graphData with existing sort (backward compat).
  const rawXrdPoints = useMemo<{ x: number; y: number }[]>(() => {
    if (technique !== 'xrd') return [];

    const uploadedRunId = routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? null;

    // A display-result reread must return the SAME canonical processing array.
    // Uploaded data that has not hydrated stays blocked; never process its display copy.
    if (uploadedRunId) return canonicalXrdPoints;

    // Fallback: demo dataset or non-uploaded context — use graphData display path.
    if (resolvedWorkspaceDataset?.dataPoints) {
      // Copy acquisition data; a saved processed graph is never processing input.
      const pts = resolvedWorkspaceDataset.dataPoints.map(p => ({ x: p.x, y: p.y }));
      pts.sort((a, b) => a.x - b.x);
      return pts;
    }

    return [];
  }, [
    technique,
    routeContext.uploadedRunId,
    quickAnalysisSession?.uploadedRunId,
    canonicalXrdPoints,
    resolvedWorkspaceDataset,
  ]);

  // Rendering and parameter selection never execute scientific processing.
  const xrdHasFiniteSignal = useMemo(() => {
    if (technique !== 'xrd') return false;

    const uploadedRunId = routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? null;
    const uploadedRun = uploadedRunId ? getUploadedRunById(uploadedRunId) : null;

    if (uploadedRun?.technique === 'XRD' && hasFiniteXrdSignalPoints(uploadedRun.points)) {
      return true;
    }

    return graphData?.type?.toLowerCase() === 'xrd' && hasFiniteXrdSignalPoints(graphData.data);
  }, [graphData, quickAnalysisSession?.uploadedRunId, routeContext.uploadedRunId, technique]);
  const hasProjectEvidence = Boolean(
    isUploadedContext ||
    evidenceSnapshot?.availableTechniques.includes(technique.toUpperCase() as Technique) ||
    techniqueState?.available,
  );
  const [quickSessionKey] = useState(() => {
    if (!isQuickMode && !isUploadedContext) return '';
    if (querySessionId) return querySessionId;
    if (routeContext.uploadedRunId) return routeContext.uploadedRunId;
    const storedCtx = readLastUploadedContext();
    if (storedCtx && storedCtx.technique === technique) {
      return storedCtx.sessionId || storedCtx.uploadedRunId || `quick-${technique}-${Date.now()}`;
    }
    const safeFileName = fileName ? fileName.replace(/[^a-zA-Z0-9_-]/g, '_') : 'unknown';
    return `quick-${technique}-${safeFileName}-${Date.now()}`;
  });
  const uploadedContextKey = routeContext.uploadedRunId ?? querySessionId ?? 'uploaded';
  const sessionStorageKey = useMemo(() => isQuickMode
    ? `difaryx-technique-session:${technique}:quick:${quickSessionKey}`
    : isUploadedContext
      ? `difaryx-technique-session:${technique}:uploaded:${uploadedContextKey}`
      : `difaryx-technique-session:${technique}:${projectId ?? 'standalone'}:${requestedDatasetId ?? getTraceId(project, technique)}`,
    [isQuickMode, isUploadedContext, uploadedContextKey, technique, quickSessionKey, projectId, project, requestedDatasetId],
  );
  const paneLayoutStorageKey = useMemo(() => isQuickMode
    ? `difaryx-technique-pane-layout:${technique}:quick:${quickSessionKey}`
    : isUploadedContext
      ? `difaryx-technique-pane-layout:${technique}:uploaded:${uploadedContextKey}`
      : `difaryx-technique-pane-layout:${technique}:${projectId ?? 'standalone'}:${requestedDatasetId ?? getTraceId(project, technique)}`,
    [isQuickMode, isUploadedContext, uploadedContextKey, technique, quickSessionKey, projectId, project, requestedDatasetId],
  );
  const [activeCenterTab, setActiveCenterTab] = useState(config.centerTabs[0].id);
  // XPS element-selection (survey-first view-layer focus; no recalculation).
  const [selectedElement, setSelectedElement] = useState<string | null>(null);
  const [xpsSelectedPeak, setXpsSelectedPeak] = useState<{sourceKey: string; position: number} | null>(null);
  const [xrdSelectedFeature, setXrdSelectedFeature] = useState<{scope: string; id: string} | null>(null);
  const [xrdReferenceSelection, setXrdReferenceSelection] = useState<{scope:string;id:string;index:number|null}|null>(null);
  const [xpsRegionalError, setXpsRegionalError] = useState<string | null>(null);
  const xpsInspectionSourceKey = `${sessionStorageKey}:${activeHydrationRunId ?? activeDemoDatasetId}`;
  const xpsViewSourceIdentity = technique === 'xps' ? xpsInspectionSourceKey : null;
  const xpsSelectedPosition = xpsSelectedPeak?.sourceKey === xpsInspectionSourceKey ? xpsSelectedPeak.position : null;
  const selectXpsPeak = (position: number | null) => setXpsSelectedPeak(position === null ? null : {sourceKey: xpsInspectionSourceKey, position});
  const xpsRegionViewActive = technique === 'xps' && activeCenterTab === 'element-analysis' && selectedElement !== null;
  const [activeRightTab, setActiveRightTab] = useState<RightTab>(technique === 'xrd' ? 'Parameters' : 'Evidence');
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const inspectorScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (technique === 'xrd' && inspectorScrollRef.current) inspectorScrollRef.current.scrollTop = 0;
  }, [technique, activeRightTab, selectedStepId, xrdSelectionKey]);

  useEffect(() => {
    setSelectedStepId(null);
  }, [technique, fileName, sessionId]);

  const handleStepClick = (stepId: string) => {
    setSelectedStepId(stepId);
    setActiveRightTab('Parameters');

    updatePaneLayout({ rightPanelCollapsed: false, graphFocusMode: false });
  };

  const [activeGraphTool, setActiveGraphTool] = useState<GraphToolId>('pan');
  const [graphViewportCommand, setGraphViewportCommand] = useState<{ sequence: number; action: GraphViewportAction; sourceKey: string } | null>(null);
  const graphViewportSequence = useRef(0);
  const [workspaceSettingsError, setWorkspaceSettingsError] = useState<string | null>(null);
  const [workspaceSaveNotice, setWorkspaceSaveNotice] = useState<string | null>(null);
  const [paneLayoutError, setPaneLayoutError] = useState<string | null>(null);
  const [graphExportNotice, setGraphExportNotice] = useState<{ error: boolean; message: string } | null>(null);
  const [graphExporting, setGraphExporting] = useState(false);
  const [leftPanelCollapsed, setLeftPanelCollapsedState] = useState(false);
  const [isGraphActionsOpen, setIsGraphActionsOpen] = useState(false);
  const graphContainerRef = useRef<HTMLDivElement>(null);

  // Manual peak selection configuration (specifically for FTIR)
  const manualPeaksStorageKey = `difaryx-manual-peaks:${technique}:${isUploadedContext
    ? activeHydrationRunId || querySessionId || 'unselected' : requestedDatasetId || projectId || quickSessionKey || 'standalone'}`;
  const [ftirDraftState, setFtirDraftState] = useState(() => ({ key: manualPeaksStorageKey,
    draft: loadManualPeakDraft(getRecordStorage(), manualPeaksStorageKey) }));
  const ftirPeakConfig: ManualPeakDraft = ftirDraftState.key === manualPeaksStorageKey
    ? ftirDraftState.draft : { isManual: false, peaks: [] };
  // Source changes only read the matching draft. Opening a view performs no save.
  useEffect(() => {
    setFtirDraftState({ key: manualPeaksStorageKey, draft: loadManualPeakDraft(getRecordStorage(), manualPeaksStorageKey) });
  }, [manualPeaksStorageKey]);
  const setFtirPeakConfig = (draft: ManualPeakDraft) => {
    try {
      getRecordStorage().setItem(manualPeaksStorageKey, JSON.stringify(draft));
      setFtirDraftState({ key: manualPeaksStorageKey, draft });
    } catch {
      setWorkspaceSettingsError('Manual marker settings could not be saved on this browser. Scientific results are unchanged.');
    }
  };

  const handleChartClick = (clickedX: number, clickedY: number) => {
    if (technique !== 'ftir' || activeGraphTool !== 'select') return;

    const dataPoints = graphData?.data || [];
    if (dataPoints.length === 0) return;

    // Find the closest point in the spectrum data
    let closestPt = dataPoints[0];
    let minDistance = Math.abs(dataPoints[0].x - clickedX);

    for (let i = 1; i < dataPoints.length; i++) {
      const dist = Math.abs(dataPoints[i].x - clickedX);
      if (dist < minDistance) {
        minDistance = dist;
        closestPt = dataPoints[i];
      }
    }

    if (minDistance > 100) return;

    // Initialize with auto-detected peaks if transitioning to manual mode for the first time
    let currentPeaks = ftirPeakConfig.isManual
      ? [...ftirPeakConfig.peaks]
      : [...(graphData?.peaks || [])];

    const tolerance = 25; // 25 cm-1 proximity tolerance
    const existingIndex = currentPeaks.findIndex(
      (p) => Math.abs(p.position - closestPt.x) < tolerance
    );

    if (existingIndex > -1) {
      // Toggle off: remove peak
      const removed = currentPeaks.splice(existingIndex, 1)[0];
      setSessionState((prev) =>
        addLog(prev, `[peaks] Manually removed peak near ${removed.position.toFixed(0)} cm⁻¹`),
      );
    } else {
      // Toggle on: add peak
      currentPeaks.push({
        position: Number(closestPt.x.toFixed(1)),
        intensity: closestPt.y, // y is observed transmittance
        label: 'Manual Peak',
      });
      currentPeaks.sort((a, b) => b.position - a.position);
      setSessionState((prev) =>
        addLog(prev, `[peaks] Manually added peak at ${closestPt.x.toFixed(0)} cm⁻¹`),
      );
    }

    setFtirPeakConfig({
      isManual: true,
      peaks: currentPeaks,
    });
  };

  const [sessionState, setSessionState] = useState(() =>
    buildDefaultSession(sessionStorageKey, config, hasProjectEvidence, Boolean(project), quickAnalysisSession),
  );
  const [paneLayout, setPaneLayout] = useState(() => buildDefaultPaneLayout(paneLayoutStorageKey));
  const [sharedOverrideCount, setSharedOverrideCount] = useState(0);

  useEffect(() => {
    const effectiveDatasetId = activeHydrationRunId ?? requestedDatasetId ?? undefined;
    const effectiveProjectId = projectId ?? 'user-uploaded-workspace';
    if (!projectId && !effectiveDatasetId) {
      setSharedOverrideCount(0);
      return;
    }

    return runWhenIdle(() => {
      setSharedOverrideCount(Object.keys(readParameterState(effectiveProjectId, technique, effectiveDatasetId).overrides).length);
    });
  }, [projectId, technique, activeHydrationRunId, requestedDatasetId]);

  useEffect(() => {
    if (!isXrdBackendEnabled) return;
    let active = true;
    setXrdBackendHealth(null);

    const cancel = runWhenIdle(() => {
      checkXrdBackendHealth()
        .then((status) => {
          if (active) setXrdBackendHealth(status);
        })
        .catch(() => {
          if (!active) return;
          setXrdBackendHealth({
            ok: false,
            status: 'unreachable',
            error: 'XRD backend health check failed',
          });
        });
    });

    return () => {
      active = false;
      cancel();
    };
  }, [isXrdBackendEnabled]);

  useEffect(() => {
    setUseXrdLocalReferenceForBackend(false);
  }, [projectId, routeContext.uploadedRunId, quickAnalysisSession?.uploadedRunId]);

  useEffect(() => {
    setActiveCenterTab(config.centerTabs[0].id);
    setActiveRightTab(technique === 'xrd' && !xrdSelectionKey ? 'Parameters' : 'Evidence');
    setIsGraphActionsOpen(false);
    setSelectedElement(null);
    setXpsSelectedPeak(null);
    setXpsRegionalError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technique, xpsViewSourceIdentity]);

  useEffect(() => {
    const loaded = loadSessionState(sessionStorageKey, config, hasProjectEvidence, Boolean(project), quickAnalysisSession);
    const effectiveDatasetId = activeHydrationRunId ?? requestedDatasetId ?? undefined;
    const effectiveProjectId = projectId ?? 'user-uploaded-workspace';
    if (projectId || effectiveDatasetId) {
      const paramState = readParameterState(effectiveProjectId, technique, effectiveDatasetId);
      setSessionState({
        ...loaded,
        parameters: {
          ...loaded.parameters,
          ...paramState.effectiveValues,
          ...(usesServerScientificAuthority() ? (() => {
            const saved = getUploadedRunById(effectiveDatasetId ?? '')?.parameterSnapshot ?? {};
            return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || Array.isArray(value))) as Record<string, TechniqueParameterValue>;
          })() : {}),
        },
      });
    } else {
      setSessionState(loaded);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionStorageKey, quickAnalysisSession?.analysisId, projectId, technique, activeHydrationRunId, requestedDatasetId]);

  useEffect(() => {
    const effectiveDatasetId = activeHydrationRunId ?? requestedDatasetId ?? undefined;
    const effectiveProjectId = projectId ?? 'user-uploaded-workspace';
    if ((!projectId && !effectiveDatasetId) || typeof window === 'undefined') return;
    const paramStateKey = getParameterStateStorageKey(effectiveProjectId, technique, effectiveDatasetId);

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== paramStateKey) return;
      const paramState = readParameterState(effectiveProjectId, technique, effectiveDatasetId);
      setSessionState((prev) => {
        if (prev.storageKey !== sessionStorageKey) return prev;
        return {
          ...prev,
          parameters: {
            ...prev.parameters,
            ...paramState.effectiveValues,
          },
        };
      });
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [config, projectId, sessionStorageKey, technique, activeHydrationRunId, requestedDatasetId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (sessionState.storageKey !== sessionStorageKey) return;
    try { persistWorkspaceSettings(sessionStorageKey, sessionState); setWorkspaceSettingsError(null); }
    catch { setWorkspaceSettingsError('Session settings could not be saved on this browser. Check browser storage before leaving. Scientific results have not been changed.'); }
  }, [sessionState, sessionStorageKey]);

  // Restore flat parameters into the nested view. User edits write back through
  // the event handler below, so restoration cannot echo stale nested values back.
  useEffect(() => {
    if (technique !== 'xrd' || sessionState.storageKey !== sessionStorageKey) return;

    // Check if flat parameters differ from what xrdParameters represents
    const mappedFlat = xrdToFlatParameters(xrdParameters);
    const differs = Object.keys(mappedFlat).some(key => {
      const flatVal = sessionState.parameters[key];
      const mappedVal = mappedFlat[key];
      if (Array.isArray(flatVal) && Array.isArray(mappedVal)) {
        return JSON.stringify(flatVal) !== JSON.stringify(mappedVal);
      }
      return flatVal !== mappedVal;
    });

    if (differs) {
      // Sync from flat parameters to nested xrdParameters
      // The adapter updates nested fields; never give it the live React state.
      const newXrd = flatToXrdParameters(sessionState.parameters, structuredClone(xrdParameters));
      if (JSON.stringify(newXrd) !== JSON.stringify(xrdParameters)) {
        setXrdParameters(newXrd);
      }
    }
  }, [sessionState.parameters, sessionState.storageKey, sessionStorageKey, technique]);

  const handleXrdParametersChange: React.Dispatch<React.SetStateAction<XRDParameters>> = (update) => {
    if (technique !== 'xrd' || sessionState.storageKey !== sessionStorageKey) return;

    const nextXrd = typeof update === 'function' ? update(xrdParameters) : update;
    setXrdParameters(nextXrd);
    const mappedFlat = xrdToFlatParameters(nextXrd);
    const differs = Object.keys(mappedFlat).some(key => {
      const flatVal = sessionState.parameters[key];
      const mappedVal = mappedFlat[key];
      if (Array.isArray(flatVal) && Array.isArray(mappedVal)) {
        return JSON.stringify(flatVal) !== JSON.stringify(mappedVal);
      }
      return flatVal !== mappedVal;
    });

    if (differs) {
      // Persist only an intentional control edit, never an effect-driven restore.
      setSessionState((prev) => {
        const nextParams = { ...prev.parameters, ...mappedFlat };

        // Also update local storage parameterState if project or uploaded dataset is active
        const effectiveDatasetId = activeHydrationRunId ?? requestedDatasetId ?? undefined;
        const effectiveProjectId = projectId ?? 'user-uploaded-workspace';
        if (projectId || effectiveDatasetId) {
          Object.entries(mappedFlat).forEach(([key, val]) => {
            if (prev.parameters[key] !== val) {
              setParameterOverride(effectiveProjectId, 'xrd', key, val, 'workspace', undefined, effectiveDatasetId);
            }
          });
        }

        return {
          ...prev,
          parameters: nextParams,
          dirty: true,
          pendingRecalculation: true,
        };
      });
    }
  };

  // Navigation can request a reproduction draft; execution remains an explicit user action.
  const isReproduceSession = searchParams.get('reproduce') === 'true';

  useEffect(() => {
    const loaded = loadPaneLayout(paneLayoutStorageKey);
    setPaneLayout(loaded);
    setLeftPanelCollapsedState(loaded.leftPanelCollapsed);
    setPaneLayoutError(null);
    setWorkspaceSaveNotice(null);
    setGraphExportNotice(null);
    setGraphViewportCommand(null);
  }, [paneLayoutStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (paneLayout.storageKey !== paneLayoutStorageKey) return;
    try { persistWorkspaceSettings(paneLayoutStorageKey, paneLayout); setPaneLayoutError(null); }
    catch { setPaneLayoutError('This layout could not be saved on this browser. Your scientific data is unchanged.'); }
  }, [paneLayout, paneLayoutStorageKey]);

  const projectFeatureRows = getFeatureRows(project, focusedEvidence, technique);
  const snapshotFeatureRows = snapshotDataset
    ? snapshotDataset.detectedFeatures.map((feature) => ({
      label: feature.label,
      value: `${feature.position}`,
      detail: `Intensity ${feature.intensity}`,
    }))
    : projectFeatureRows;

  const ftirManualFeatureRows = useMemo(() => {
    if (technique !== 'ftir' || !ftirPeakConfig.isManual) return null;
    return ftirPeakConfig.peaks.map((p) => ({
      label: p.label || 'Manual Peak',
      value: `${p.position.toFixed(1)}`,
      detail: `Intensity ${p.intensity.toFixed(2)}`,
    }));
  }, [technique, ftirPeakConfig]);

  const featureRows = (technique === 'ftir' && !isUploadedContext && ftirPeakConfig.isManual && ftirManualFeatureRows)
    ? ftirManualFeatureRows
    : (isUploadedContext
      ? getQuickFeatureRows(quickAnalysisSession, snapshotFeatureRows)
      : isQuickMode ? getQuickFeatureRows(quickAnalysisSession, projectFeatureRows) : projectFeatureRows);

  const [industryFilter, setIndustryFilter] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return getRecordStorage().getItem('difaryx_selected_industry_mode') || 'All';
    }
    return 'All';
  });

  const handleIndustryFilterChange = (val: string) => {
    setIndustryFilter(val);
    if (typeof window !== 'undefined') {
      getRecordStorage().setItem('difaryx_selected_industry_mode', val);
    }
    setSessionState((prev) =>
      addLog(prev, `[industry] Switched Analysis Mode / Industry to: ${val}`),
    );
  };

  // Industry filters and manual markers are presentation drafts, never scientific commits.

  // Only the current dataset's restored parameters may initiate processing.
  const xrdParametersSynchronized = useMemo(() =>
    sessionState.storageKey === sessionStorageKey &&
    JSON.stringify(flatToXrdParameters(sessionState.parameters, structuredClone(xrdParameters))) === JSON.stringify(xrdParameters),
    [sessionState.storageKey, sessionStorageKey, sessionState.parameters, xrdParameters],
  );

  // Scientific execution and commits belong exclusively to explicit Apply/Reprocess actions.
  const xrdProcessingRequest = {
    sourceKey: `${sessionStorageKey}:${activeHydrationRunId ?? activeDemoDatasetId}:${xrdSelectionKey}`,
    parameters: xrdParameters,
    input: {
      datasetId: activeHydrationRunId ?? activeDemoDatasetId ?? '',
      sampleName: resolvedWorkspaceDataset?.sampleName ?? activeUploadedRun?.sampleIdentity ?? '',
      dataPoints: rawXrdPoints,
    },
    sourceAvailable: hasActiveTechniqueData && !workspaceSourceUnavailable && !xrdSelectedRunUnavailable,
    parametersSynchronized: xrdParametersSynchronized,
  };
  const xrdProcessingError = xrdProcessingFailure?.sourceKey === xrdProcessingRequest.sourceKey ? xrdProcessingFailure.message : null;
  const setXrdProcessingError = (message: string | null) => setXrdProcessingFailure(message ? { sourceKey: xrdProcessingRequest.sourceKey, message } : null);
  const xrdProcessingRequestRef = useRef(xrdProcessingRequest);
  xrdProcessingRequestRef.current = xrdProcessingRequest;
  const getXrdProcessingBlockReason = () => {
    const current = xrdProcessingRequestRef.current;
    // A delayed callback must never execute its old source or parameter closure.
    if (current.sourceKey !== xrdProcessingRequest.sourceKey || current.parameters !== xrdProcessingRequest.parameters
      || current.input.dataPoints !== xrdProcessingRequest.input.dataPoints) {
      return 'The selected dataset or parameters changed. Review them before processing.';
    }
    if (!current.sourceAvailable || !current.input.datasetId) return 'Choose an available XRD dataset before processing.';
    if (!current.parametersSynchronized) return 'Wait for the selected dataset’s parameters to load before processing.';
    return null; // Numerical admission remains exclusively in the Original full-run implementation.
  };
  const xrdPreflightReason = useMemo(() => technique === 'xrd' ? getXrdProcessingBlockReason() : null,
    [technique, rawXrdPoints, xrdParameters, xrdParametersSynchronized, hasActiveTechniqueData,
      workspaceSourceUnavailable, xrdSelectedRunUnavailable, sessionStorageKey, activeHydrationRunId, activeDemoDatasetId, xrdSelectionKey]);

  const mappedPeakMarkers = useMemo(() => {
    if (technique === 'xrd' && xrdRawView) return [];
    if (isUploadedContext && technique !== 'xrd') {
      if (technique === 'ftir' && ftirPeakConfig.isManual) return ftirPeakConfig.peaks.map(peak => ({
        ...peak, label: `Draft marker: ${peak.label}`, role: 'selected' as const,
      }));
      const id = routeContext.uploadedRunId || quickAnalysisSession?.uploadedRunId;
      return id ? uploadedFeaturesForWorkspace(getUploadedRunById(id), { datasetId: id, technique,
        projectId: projectId ?? projectContext?.selectedProjectId }).map(feature => ({
          position: feature.position!, intensity: feature.intensity!, label: feature.label || 'Recorded feature', role: 'selected' as const,
        })) : [];
    }
    let demoPeaks: Array<{ position: number; intensity: number; label: string; role: 'selected' }> | undefined = undefined;
    if (!isUploadedContext) {
      if (technique === 'xps' && demoXpsResult) {
        demoPeaks = demoXpsResult.peaks.map((p) => ({
          position: p.bindingEnergy,
          intensity: p.intensity,
          label: p.assignment ? `${p.assignment} (${p.bindingEnergy.toFixed(1)} eV)` : `Peak at ${p.bindingEnergy.toFixed(1)} eV`,
          role: 'selected' as const,
        }));
      } else if (technique === 'ftir' && demoFtirResult) {
        demoPeaks = demoFtirResult.bands.map((b) => ({
          position: b.wavenumber,
          intensity: b.intensity,
          label: b.assignment ? `${b.assignment} (${b.wavenumber.toFixed(0)} cm⁻¹)` : `Band at ${b.wavenumber.toFixed(0)} cm⁻¹`,
          role: 'selected' as const,
        }));
      } else if (technique === 'raman' && demoRamanResult) {
        demoPeaks = demoRamanResult.peaks.map((p) => ({
          position: p.ramanShift,
          intensity: p.intensity,
          label: p.assignment ? `${p.assignment} (${p.ramanShift.toFixed(0)} cm⁻¹)` : `Peak at ${p.ramanShift.toFixed(1)} cm⁻¹`,
          role: 'selected' as const,
        }));
      }
    }

    const peaksToMap = (technique === 'ftir' && ftirPeakConfig.isManual)
      ? ftirPeakConfig.peaks.map(p => ({ ...p, role: 'selected' as const }))
      : (demoPeaks || graphData?.peaks || []);

    // Computed labels belong to the runner. A display filter must not replace
    // them with unrelated material guesses and different percentage scores.
    if (demoPeaks && !(technique === 'ftir' && ftirPeakConfig.isManual)) return demoPeaks;
    if (peaksToMap.length === 0) return [];
    if (technique !== 'ftir' && technique !== 'raman') {
      return peaksToMap;
    }

    const matched = identifyMaterialFeatures(
      peaksToMap,
      technique.toUpperCase() as 'XRD' | 'FTIR' | 'RAMAN',
      industryFilter
    );

    return peaksToMap.map((peak, index) => {
      const match = matched[index];
      if (match && match.assignment !== 'Unassigned') {
        return {
          ...peak,
          label: `${match.assignment} (${match.confidence}%)`,
        };
      }
      return {
        ...peak,
        label: peak.label || 'Unassigned',
      };
    });
  }, [resolvedWorkspaceDataset, currentXrdPipeline, savedDemoXrdRun, xrdRawView, graphData?.peaks, ftirPeakConfig, technique, industryFilter, isUploadedContext, demoXpsResult, demoFtirResult, demoRamanResult,
    routeContext.uploadedRunId, quickAnalysisSession?.uploadedRunId, projectId, projectContext?.selectedProjectId]);

  const mappedFeatureRows = useMemo(() => {
    if (!featureRows || featureRows.length === 0) return [];
    if (isUploadedContext || (technique !== 'ftir' && technique !== 'raman')) {
      return featureRows;
    }

    const matched = identifyMaterialFeatures(
      featureRows.map(row => ({
        position: parseFloat(row.value) || 0,
        intensity: 100
      })),
      technique.toUpperCase() as 'XRD' | 'FTIR' | 'RAMAN',
      industryFilter
    );

    return featureRows.map((row, index) => {
      const match = matched[index];
      if (match && match.assignment !== 'Unassigned') {
        return {
          ...row,
          label: match.assignment,
          detail: match.details || row.detail
        };
      }
      return row;
    });
  }, [featureRows, technique, industryFilter, isUploadedContext]);

  // XRD ScientificFeatureTable integration — same execution as the graph.
  const xrdPipelineDetectedPeaks = currentXrdPipeline?.peaks ?? null;

  const xrdScientificFeatures = useMemo<ScientificFeature[]>(() => {
    if (technique !== 'xrd') return [];
    if (displayedXrdRecordedRun) {
      const recorded = savedXrdRunToScientificFeatures(displayedXrdRecordedRun);
      // Preserve the Original runner's live numerical metadata, without treating its IDs as Saved IDs.
      // Only the exact acknowledged record supplies identity; mismatched measurements use that record alone.
      if (xrdPipelineDetectedPeaks?.length === recorded.length && xrdPipelineDetectedPeaks.every((peak, index) =>
        peak.position === recorded[index].position && peak.intensity === recorded[index].intensity
        && peak.fwhm === recorded[index].fwhm)) {
        return xrdPipelineDetectedPeaks.map((peak, index) => ({
          ...xrdPeakToScientificFeature(peak, index), id: recorded[index].id,
        }));
      }
      return recorded;
    }

    // PRIORITY 1: Structured detected peaks from local pipeline
    // A completed zero-peak run is still authoritative; don't revive stale upload features.
    if (xrdPipelineDetectedPeaks !== null) {
      return xrdPipelineDetectedPeaks.map((peak, index) => xrdPeakToScientificFeature(peak, index));
    }
    if (savedDemoXrdRun) return savedXrdRunToScientificFeatures(savedDemoXrdRun);
    if (xrdRawView || xrdSelectedRunUnavailable) return [];
    if (requestedRunId && !isUploadedContext) return [];
    if (isUploadedContext && activeUploadedRun?.technique === 'XRD') {
      return savedUploadedXrdFeatures(activeUploadedRun);
    }

    // PRIORITY 2: Structured detected peaks from backend
    if (xrdBackendResult?.raw?.detected_peaks && xrdBackendResult.raw.detected_peaks.length > 0) {
      return xrdBackendResult.raw.detected_peaks.map((peak, index) => xrdPeakToScientificFeature(peak as any, index));
    }

    // FALLBACKS
    if (graphData?.peaks?.length) {
      return graphData.peaks.map((peak, index) => ({ id: `preloaded-xrd-marker-${index}`, technique: 'xrd' as const,
        position: peak.position, intensity: peak.intensity, label: resolvedWorkspaceDataset && !resolvedWorkspaceDataset.processingState.imported ? `Demo annotation: ${peak.label || 'Unlabelled'}` : peak.label, source: 'imported' as const }));
    }
    return [];
  }, [resolvedWorkspaceDataset, technique, displayedXrdRecordedRun, xrdPipelineDetectedPeaks, savedDemoXrdRun, xrdRawView, xrdSelectedRunUnavailable, requestedRunId, isUploadedContext, activeUploadedRun, xrdBackendResult, graphData?.peaks]);

  const xrdInspectionFeatures = !workspaceSourceUnavailable && (currentXrdPipeline || savedDemoXrdRun)
    ? xrdScientificFeatures : [];
  const xrdInspectionScope = `${sessionStorageKey}:${xrdSelectionKey}:${currentXrdPipeline?.processingRunId ?? savedDemoXrdRun?.id ?? 'no-recorded-run'}:${JSON.stringify(xrdInspectionFeatures)}`;
  useEffect(() => { setXrdSelectedFeature(null); setXrdReferenceSelection(null); }, [xrdInspectionScope]);
  const xrdReference = xrdReferenceSelection?.scope === xrdInspectionScope ? xrdReferenceSelection : null;
  const selectXrdReference = (id:string) => setXrdReferenceSelection(id && xrdReferenceMarkers(id,null).length
    ? {scope:xrdInspectionScope,id,index:null} : null);
  const selectXrdReferenceReflection = (index:number) => {
    if (xrdReference && Number.isInteger(index) && index >= 0 && index < xrdReferenceMarkers(xrdReference.id,null).length)
      setXrdReferenceSelection({...xrdReference,index});
  };
  const xrdInspectedFeature = xrdSelectedFeature?.scope === xrdInspectionScope
    ? resolveXrdInspectionFeature(xrdInspectionFeatures, xrdSelectedFeature.id) : null;
  const selectXrdFeature = (id: string | null) => {
    const feature = resolveXrdInspectionFeature(xrdInspectionFeatures, id);
    if (feature?.id) {
      setActiveRightTab('Evidence');
      updatePaneLayout({ rightPanelCollapsed: false, graphFocusMode: false });
    }
    setXrdSelectedFeature(previous => feature?.id
      ? previous?.scope === xrdInspectionScope && previous.id === feature.id ? previous : {scope: xrdInspectionScope, id: feature.id}
      : null);
  };
  const selectXrdPeak = (position: number | null) => {
    const matches = xrdInspectionFeatures.filter(feature => feature.position === position);
    selectXrdFeature(matches.length === 1 ? matches[0].id ?? null : null);
  };
  const xrdProcessedInspectionTrace = currentXrdPipeline || savedDemoXrdRun ? graphData?.data : undefined;
  const xrdWidthLimitations = new Map(xrdInspectionFeatures.map(feature => [feature.id, getXrdWidthLimitation(feature, xrdProcessedInspectionTrace)]));
  const xrdDisplayedFeatures = xrdScientificFeatures.map(feature => xrdWidthLimitations.get(feature.id) ? {...feature, fwhm: undefined} : feature);
  const xrdInspectionMarkers = mappedPeakMarkers.map(marker => {
    if ('referenceId' in marker || 'referenceName' in marker || 'referencePosition' in marker) return marker;
    const feature = xrdInspectionFeatures.find(item => item.position === marker.position);
    const resolved = resolveXrdInspectionFeature(xrdInspectionFeatures, feature?.id ?? null);
    return resolved ? {...marker, id: resolved.id, fwhm: xrdWidthLimitations.get(resolved.id) ? undefined : resolved.fwhm} : {...marker, id: undefined};
  });

  // FTIR ScientificFeatureTable integration — read-only feature data for BAND LIST tab
  const ftirScientificFeatures = useMemo<ScientificFeature[]>(() => {
    if (technique !== 'ftir') return [];

    // Uploaded views display the identity-matched saved measurements, including zero features.
    if (isUploadedContext) {
      const id = routeContext.uploadedRunId || quickAnalysisSession?.uploadedRunId;
      return id ? uploadedFeaturesForWorkspace(getUploadedRunById(id), { datasetId: id, technique: 'ftir',
        projectId: projectId ?? projectContext?.selectedProjectId }) : [];
    }

    // Priority 2: Real runtime results from demo runner
    if (!isUploadedContext && demoFtirResult) {
      return demoFtirResult.bands.map((band, index) => {
        const match = demoFtirResult.matches.find(
          (m) => m.observedBand.id === band.id || Math.abs(m.observedBand.wavenumber - band.wavenumber) < 1
        );
        return {
          id: band.id ?? `ftir-band-${index}`,
          technique: 'ftir' as const,
          position: band.wavenumber,
          intensity: band.intensity,
          width: band.fwhm,
          label: band.assignment ? `${band.assignment} (${band.wavenumber.toFixed(0)} cm⁻¹)` : `Band at ${band.wavenumber.toFixed(0)} cm⁻¹`,
          assignment: band.assignment,
          confidence: match?.overallScore,
          source: 'auto' as const,
        };
      });
    }

    if (currentRestoredRun) return savedSpectralRunToScientificFeatures(currentRestoredRun, 'ftir');

    const activePeaks = ftirPeakConfig.isManual
      ? ftirPeakConfig.peaks
      : (graphData?.peaks || []);

    if (activePeaks.length === 0) {
      return [];
    }

    const matched = identifyMaterialFeatures(
      activePeaks,
      'FTIR',
      industryFilter
    );

    return activePeaks.map((peak, index) => {
      const match = matched[index];
      const hasAssignment = match && match.assignment !== 'Unassigned';
      return {
        id: `ftir-peak-${index}`,
        technique: 'ftir',
        position: peak.position,
        intensity: peak.intensity,
        width: (peak as any).width ?? (peak as any).fwhm ?? undefined,
        label: hasAssignment ? match.assignment : (peak.label || 'Unassigned'),
        assignment: match ? match.details : undefined,
        confidence: match ? match.confidence : 0,
        source: ftirPeakConfig.isManual ? 'manual' : 'auto'
      };
    });
  }, [technique, ftirPeakConfig, graphData?.peaks, industryFilter, isUploadedContext, demoFtirResult, currentRestoredRun, routeContext.uploadedRunId, quickAnalysisSession?.uploadedRunId, projectId, projectContext?.selectedProjectId]);

  // XPS ScientificFeatureTable integration — read-only feature data for PEAK LIST tab
  const xpsScientificFeatures = useMemo<ScientificFeature[]>(() => {
    if (technique !== 'xps') return [];

    // Uploaded views display the identity-matched saved measurements, including zero features.
    if (isUploadedContext) {
      const id = routeContext.uploadedRunId || quickAnalysisSession?.uploadedRunId;
      return id ? uploadedFeaturesForWorkspace(getUploadedRunById(id), { datasetId: id, technique: 'xps',
        projectId: projectId ?? projectContext?.selectedProjectId }) : [];
    }

    // Priority 2: Real runtime results from demo runner
    if (!isUploadedContext && demoXpsResult) {
      return demoXpsResult.peaks.map((peak, index) => {
        const match = demoXpsResult.matches.find((m) => m.peakId === peak.id);
        return {
          id: peak.id ?? `xps-peak-${index}`,
          technique: 'xps' as const,
          position: peak.bindingEnergy,
          intensity: peak.intensity,
          fwhm: peak.fwhm,
          label: peak.assignment ? `${peak.assignment} (${peak.bindingEnergy.toFixed(1)} eV)` : `Peak at ${peak.bindingEnergy.toFixed(1)} eV`,
          assignment: peak.assignment,
          confidence: match?.confidence,
          source: 'auto' as const,
        };
      });
    }

    if (currentRestoredRun) return savedSpectralRunToScientificFeatures(currentRestoredRun, 'xps');

    // Priority 3: graphData.peaks as display fallback
    const activePeaks = graphData?.peaks || [];
    if (activePeaks.length > 0) {
      return activePeaks.map((peak, index) => xpsPeakToScientificFeature(peak, index));
    }

    // Real detected peaks only; no narrative text fallback coercion.
    // When no real peaks are detected, return empty array to render truthful empty state.
    return [];
  }, [technique, graphData?.peaks, routeContext.uploadedRunId, quickAnalysisSession?.uploadedRunId, isUploadedContext, demoXpsResult, currentRestoredRun, projectId, projectContext?.selectedProjectId]);

  // Raman ScientificFeatureTable integration — read-only feature data for ACTIVE MODES tab
  const ramanScientificFeatures = useMemo<ScientificFeature[]>(() => {
    if (technique !== 'raman') return [];

    // Uploaded views display the identity-matched saved measurements, including zero features.
    if (isUploadedContext) {
      const id = routeContext.uploadedRunId || quickAnalysisSession?.uploadedRunId;
      return id ? uploadedFeaturesForWorkspace(getUploadedRunById(id), { datasetId: id, technique: 'raman',
        projectId: projectId ?? projectContext?.selectedProjectId }) : [];
    }

    // Priority 2: Real runtime results from demo runner
    if (!isUploadedContext && demoRamanResult) {
      return demoRamanResult.peaks.map((peak, index) => {
        const match = demoRamanResult.matches.find(
          (m) => m.observedPeak.id === peak.id || Math.abs(m.observedPeak.ramanShift - peak.ramanShift) < 1
        );
        return {
          id: peak.id ?? `raman-mode-${index}`,
          technique: 'raman' as const,
          position: peak.ramanShift,
          positionUnit: 'cm⁻¹',
          intensity: peak.intensity,
          fwhm: peak.fwhm,
          label: peak.assignment ? `${peak.assignment} (${peak.ramanShift.toFixed(0)} cm⁻¹)` : `Peak at ${peak.ramanShift.toFixed(1)} cm⁻¹`,
          assignment: peak.assignment,
          confidence: match?.overallScore,
          source: 'auto' as const,
        };
      });
    }

    if (currentRestoredRun) return savedSpectralRunToScientificFeatures(currentRestoredRun, 'raman');

    // Priority 3: graphData.peaks as display fallback
    const activePeaks = graphData?.peaks || [];
    if (activePeaks.length > 0) {
      return activePeaks.map((peak, index) => ramanPeakToScientificFeature(peak, index));
    }

    // Real detected peaks only; no narrative text fallback coercion.
    // When no real peaks are detected, return empty array to render truthful empty state.
    return [];
  }, [technique, routeContext.uploadedRunId, quickAnalysisSession?.uploadedRunId, graphData?.peaks, isUploadedContext, demoRamanResult, currentRestoredRun, projectId, projectContext?.selectedProjectId]);

  // ── XPS element-selection analysis (survey-first, view-layer) ──
  // Reuse the exact displayed source/result points; region filtering does not transform them.
  const xpsSpectrumPoints = useMemo<{ x: number; y: number }[]>(() => {
    if (technique !== 'xps' || !graphData?.data) return [];
    return graphData.data;
  }, [technique, graphData?.data]);

  const xpsInspectionInputError = useMemo(() => {
    if (technique !== 'xps' || !graphData?.data?.length) return null;
    try { assertXpsSourceAxes(graphData.xLabel, graphData.yLabel); assertXpsSourcePoints(graphData.data); return null; }
    catch (error) { return error instanceof Error ? error.message : 'XPS source metadata or points are incompatible.'; }
  }, [technique, graphData?.data, graphData?.xLabel, graphData?.yLabel]);
  const availableXpsElements = technique === 'xps' && !xpsInspectionInputError && xpsSpectrumPoints.length > 1
    ? listReferenceElements().filter(element => {
      const window = getElementRegionWindow(element);
      return window && xpsSpectrumPoints.some(p => p.x >= window.min && p.x <= window.max);
    }) : [];
  const xpsInspectionMarkers = xpsScientificFeatures.map(feature => ({position: feature.position!,
    intensity: feature.intensity!, fwhm: feature.fwhm, label: feature.label, role: 'selected' as const}));
  const xpsSpectrumLabel = demoXpsResult ? 'Processed survey' : currentRestoredRun
    ? currentRestoredRun.parameters.region && currentRestoredRun.parameters.region !== 'Survey' ? 'Processed XPS spectrum' : 'Processed survey'
    : isUploadedContext ? 'Selected XPS spectrum' : 'Raw survey measurements';

  // Elements detected in the survey = canonical elements whose core-level window
  // contains at least one detected survey feature.
  const detectedXpsElements = useMemo<string[]>(() => {
    if (technique !== 'xps') return [];
    const positions = xpsScientificFeatures.length > 0
      ? xpsScientificFeatures.map((feature) => feature.position).filter(Number.isFinite)
      : mappedFeatureRows
          .map((row) => parseFloat(String(row.value)))
          .filter((v) => Number.isFinite(v));
    if (positions.length === 0) return [];
    return listReferenceElements().filter((element) => {
      const window = getElementRegionWindow(element);
      return window ? positions.some((p) => p >= window.min && p <= window.max) : false;
    });
  }, [technique, mappedFeatureRows, xpsScientificFeatures]);

  const handleElementSelect = (element: string) => {
    if (!availableXpsElements.includes(element)) return;
    setSelectedElement(element);
    setActiveCenterTab('element-analysis');
    setGraphViewportCommand(null);
    setXpsRegionalError(null);
  };

  const handleBackToSurvey = () => {
    setSelectedElement(null);
    setActiveCenterTab(config.centerTabs[0].id);
    setGraphViewportCommand(null);
    setXpsRegionalError(null);
  };

  // Regional previews have no evidence-write callback. Opening a view is not a scientific commit.

  const inspectedSourcePoints = workspaceSourceUnavailable ? undefined : isUploadedContext
    ? uploadHydrationState === 'AVAILABLE' && canonicalOwnerIdRef.current === activeHydrationRunId ? canonicalRawPoints ?? undefined : undefined
    : resolvedWorkspaceDataset?.dataPoints;
  const inspectedSourceProjectId = workspaceSourceUnavailable ? null : isUploadedContext
    ? activeUploadedRun?.projectId ?? null : resolvedWorkspaceDataset?.projectId ?? null;
  const inspectedSourceProjectTitle = inspectedSourceProjectId
    ? project?.id === inspectedSourceProjectId ? project.title : projectContext?.projects?.find(item => item.id === inspectedSourceProjectId)?.title ?? inspectedSourceProjectId
    : null;
  const localAssociationPath = !workspaceSourceUnavailable && activeHydrationRunId && quickAnalysisSession?.technique === technique && quickAnalysisSession?.uploadedRunId === activeHydrationRunId
    ? `/analysis/session/${encodeURIComponent(quickAnalysisSession.analysisId)}/attach` : null;
  const recordedXrdParameters = currentXrdPipeline?.parameters ?? recordedXrdMatchParameters(savedDemoXrdRun);
  const demoLinkSuffix = project && effectiveWorkspaceMode !== 'user' ? '&mode=demo' : '';
  const evidenceRouteSearch = isUploadedContext
    ? buildEvidenceRouteSearch(routeContext)
    : '';
  const evidenceRouteSuffix = evidenceRouteSearch ? `?${evidenceRouteSearch}` : '';
  const notebookPath = isUploadedContext && evidenceRouteSuffix
    ? `/notebook${evidenceRouteSuffix}&template=research`
    : project ? `/notebook?project=${project.id}${demoLinkSuffix}` : '/notebook';
  const agentPath = isUploadedContext && evidenceRouteSuffix
    ? `/demo/agent${evidenceRouteSuffix}`
    : project ? `/demo/agent?project=${project.id}${demoLinkSuffix}` : '/demo/agent';
  const reportPath = isUploadedContext && evidenceRouteSuffix
    ? `/report${evidenceRouteSuffix}&template=xrd-summary`
    : project ? `/reports?project=${project.id}${demoLinkSuffix}` : '/reports';
  const analysisReturnPath = isUploadedContext && evidenceRouteSearch
    ? `/workspace?${evidenceRouteSearch}`
    : '/analysis';
  const workspacePath = isUploadedContext && evidenceRouteSearch
    ? `/workspace?${evidenceRouteSearch}`
    : project ? `/workspace?project=${project.id}${demoLinkSuffix}` : '/workspace';
  const quickStatusLabel = isQuickMode ? (sessionState.dirty ? 'Draft · Unsaved' : 'Draft') : '';
  const currentServerRun = usesServerScientificAuthority() && routeContext.uploadedRunId ? getUploadedRunById(routeContext.uploadedRunId) : null;
  const currentServerResult = currentServerRun?.canonicalResult?.projectId === projectContext?.selectedProjectId
    ? currentServerRun?.canonicalResult : undefined;
  const serverDatasetStates = currentServerRun && currentServerRun.projectId === projectContext?.selectedProjectId
    ? [{ id: currentServerRun.id, projectId: currentServerRun.projectId, technique, displayFilename: currentServerRun.fileName,
        createdAt: currentServerRun.createdAt, datasetStatus: projectContext?.datasets.find(dataset => dataset.id === currentServerRun.id)?.datasetStatus ?? 'unknown', result: currentServerResult }]
    : (projectContext?.datasets ?? []).filter(dataset => dataset.technique.toLowerCase() === technique);
  const serverScientificState = scientificDisplayState({ projectId: projectContext?.selectedProjectId ?? null,
    datasets: serverDatasetStates, loading: !currentServerRun && projectContext?.scienceLoading,
    error: !currentServerRun && Boolean(projectContext?.scienceError),
    activity: serverSaveState === 'saving' ? 'processing' : serverSaveState === 'failed' ? 'save_failed' : serverSaveState === 'processing-failed' ? 'failed' : null });
  const hasCurrentComputedResult = technique === 'xrd' ? Boolean(currentXrdPipeline) : !isUploadedContext && Boolean(
    technique === 'xps' ? demoXpsResult : technique === 'ftir' ? demoFtirResult : demoRamanResult);
  const hasCurrentSavedResult = Boolean(savedDemoXrdRun || currentRestoredRun);
  const displayedParameterRecord = xrdRawView ? undefined : currentXrdPipeline?.parameters ?? demoXpsResult?.parametersUsed
    ?? demoFtirResult?.parametersUsed ?? demoRamanResult?.parametersUsed ?? savedGraphRun?.parameters
    ?? (isUploadedContext ? activeUploadedRun?.parameterSnapshot : undefined);
  const displayedParameterRows = displayedParameterRecord
    ? workspaceRecordedParameterRows(displayedParameterRecord as Record<string, unknown>) : [];
  const displayedScientificFeatures = workspaceSourceUnavailable ? [] : technique === 'xrd' ? xrdScientificFeatures : technique === 'xps'
    ? xpsScientificFeatures : technique === 'ftir' ? ftirScientificFeatures : ramanScientificFeatures;
  const evidencePresentation = workspaceEvidencePresentation({ hasComputedResult: hasCurrentComputedResult,
    hasSavedResult: hasCurrentSavedResult, isUploaded: isUploadedContext,
    hasPreloadedContext: !workspaceSourceUnavailable && Boolean(focusedEvidence), featureCount: displayedScientificFeatures.length,
    markerCount: workspaceSourceUnavailable ? 0 : mappedPeakMarkers.length,
    sourceOnly: xrdRawView,
    validationStatus: usesServerScientificAuthority() && !xrdRawView ? savedDemoXrdRun?.canonicalResult?.validationStatus ?? currentServerResult?.validationStatus ?? 'not_available' : undefined });
  const displayedEvidenceRows = workspaceSourceUnavailable ? [] : isUploadedContext || hasCurrentComputedResult || hasCurrentSavedResult
    ? displayedScientificFeatures.map(feature => ({ label: (technique === 'xps' && feature.position !== undefined ? formatXpsPeakLabel(feature.label, feature.position) : feature.label) || 'Feature',
      value: `${technique === 'xps' ? formatXpsPosition(feature.position) : formatXpsPosition(feature.position)} ${technique === 'xrd' ? '° 2θ' : technique === 'xps' ? 'eV' : 'cm⁻¹'}`,
      detail: `Intensity ${technique === 'xps' ? `${formatXpsIntensity(feature.intensity)} · ${graphData?.yLabel ?? 'unit unavailable'}` : formatFtirIntensity(feature.intensity)}${feature.assignment ? `; candidate: ${feature.assignment}` : ''}` }))
    : mappedFeatureRows;
  const xrdExecutionSourceKey = `${sessionStorageKey}:${activeHydrationRunId ?? activeDemoDatasetId}`;
  // Read projection only: existing source/run guards remain the authority for access.
  const xrdStageProjection = projectXrdStageStates({
    source: { projectId: xrdResultProjectId, datasetId: activeHydrationRunId ?? activeDemoDatasetId ?? '',
      points: rawXrdPoints, available: !workspaceSourceUnavailable && !xrdSelectedRunUnavailable && hasActiveTechniqueData },
    selectedRunId: currentXrdPipeline?.processingRunId ?? xrdSelectionKey,
    record: xrdSavedRuns.find(run => run.id === (currentXrdPipeline?.processingRunId ?? xrdSelectionKey)),
    live: currentXrdPipeline?.processingRunId ? {
      runId: currentXrdPipeline.processingRunId, projectId: currentXrdPipeline.sourceProjectId,
      datasetId: currentXrdPipeline.result.input.datasetId, inputPoints: currentXrdPipeline.result.input.dataPoints,
      parameters: { ...currentXrdPipeline.parameters }, executionLog: currentXrdPipeline.result.executionLog,
    } : null,
    draft: { ...buildWorkspaceXrdProcessingParams(xrdParameters) },
  });
  // Whole-workflow computation is distinct from stage receipts and saved identity.
  const currentXrdWorkflowCompleted = Boolean(currentXrdPipeline) && currentXrdPipeline?.sourceProjectId === xrdResultProjectId
    && currentXrdPipeline.result.validation.ok && !workspaceSourceUnavailable
    && currentXrdPipeline.result.input.dataPoints.length === rawXrdPoints.length
    && currentXrdPipeline.result.input.dataPoints.every((point, index) => point.x === rawXrdPoints[index].x && point.y === rawXrdPoints[index].y);
  const processingStateLabel = technique === 'xrd' && xrdExecutingSource
    ? xrdExecutingSource === xrdExecutionSourceKey ? 'In progress' : 'Previous Dataset execution in progress'
    : technique === 'xrd' && xrdProcessingError ? 'Failed — displayed result unchanged'
    : technique === 'xrd' ? xrdStageProjection.view === 'unavailable' ? 'Unavailable'
      : currentXrdWorkflowCompleted ? 'Completed full workflow' : xrdStageProjection.view === 'raw' ? 'Raw source' : xrdStageProjection.persistence
    : (technique === 'ftir' || technique === 'raman' || technique === 'xps') && vibrationalProcessingError ? 'Failed — no new result'
    : (technique === 'ftir' || technique === 'raman' || technique === 'xps') && vibrationalProcessingBusy ? 'In progress'
    : usesServerScientificAuthority() ? serverScientificState : sessionState.pendingRecalculation
    ? 'Pending recalculation'
    : sessionState.dirty
      ? 'Unsaved changes'
      : Object.values(sessionState.pipelineStates).some((state) => state === 'active')
        ? 'In progress'
        : hasCurrentSavedResult && !hasCurrentComputedResult
          ? 'Saved result'
        : hasCurrentComputedResult ? 'Completed'
          : isUploadedContext ? sessionState.lastProcessedLabel === 'Not processed in this session' ? 'Not run' : 'Completed'
          : 'Not run';
  const saveStateLabel = sessionState.dirty
    ? 'Unsaved'
    : sessionState.pendingRecalculation
      ? 'Reprocess needed'
      : 'Autosaved';
  const previewAffectedSteps = sessionState.lastAffectedStepIds.length > 0
    ? sessionState.lastAffectedStepIds
    : config.pipeline.slice(0, 3).map((step) => step.id);
  const rightPanelVisible = !paneLayout.rightPanelCollapsed && !paneLayout.graphFocusMode;

  const updateParameter = (control: TechniqueParameterControl, value: TechniqueParameterValue) => {
    if (technique === 'xps') setVibrationalProcessingError(null); // A new selection is pending, not the failed execution.
    const effectiveDatasetId = activeHydrationRunId ?? requestedDatasetId ?? undefined;
    const effectiveProjectId = projectId ?? 'user-uploaded-workspace';
    setSessionState((prev) => {
      if (projectId || effectiveDatasetId) {
        setParameterOverride(effectiveProjectId, technique, control.id, value, 'workspace', undefined, effectiveDatasetId);
      }

      const affectedStepIds = control.active ? control.affectedStepIds : [];
      const next = addLog(
        {
          ...prev,
          parameters: {
            ...prev.parameters,
            [control.id]: value,
          },
          dirty: true,
          pendingRecalculation: control.active ? true : prev.pendingRecalculation,
          autoMode: false,
          lastAffectedStepIds: affectedStepIds,
          pipelineStates: control.active
            ? markAffectedSteps(prev.pipelineStates, affectedStepIds, 'active', 'pending')
            : prev.pipelineStates,
        },
        control.active
          ? `${control.label} changed; recalculation pending.`
          : `${control.label} stored with status stored_but_not_active; current results are unchanged.`,
      );
      return next;
    });
  };

  const toggleCheckboxValue = (control: TechniqueParameterControl, option: string) => {
    const current = sessionState.parameters[control.id];
    const values = Array.isArray(current) ? current : [];
    const next = values.includes(option)
      ? values.filter((item) => item !== option)
      : [...values, option];
    updateParameter(control, next);
  };

  const toggleAutoMode = () => {
    setSessionState((prev) => {
      const nextAuto = !prev.autoMode;
      return addLog(
        {
          ...prev,
          autoMode: nextAuto,
          dirty: true,
          pendingRecalculation: true,
          lastAffectedStepIds: config.pipeline.slice(0, 3).map((step) => step.id),
          pipelineStates: markAffectedSteps(
            prev.pipelineStates,
            config.pipeline.slice(0, 3).map((step) => step.id),
            'active',
            'pending',
          ),
        },
        technique === 'xrd' ? 'Parameter mode flag changed. Selected parameters remain pending until explicit Reprocess Peaks.' : nextAuto ? 'Auto processing mode enabled; defaults pending recalculation.' : 'Manual processing mode enabled.',
      );
    });
  };

  const applyParameters = (overrideAffectedSteps?: string[]) => {
    if (technique === 'xrd' && (xrdExecutionRef.current || getXrdProcessingBlockReason())) return;
    const stepsToMark = overrideAffectedSteps ?? sessionState.lastAffectedStepIds;

    if (stepsToMark.length === 0) {
      setSessionState((prev) => addLog({ ...prev, dirty: false }, 'Stored inactive parameters; no processing step was affected.'));
      return;
    }

    setSessionState((prev) =>
      addLog(
        {
          ...prev,
          dirty: false,
          pendingRecalculation: true,
          pipelineStates: markAffectedSteps(prev.pipelineStates, stepsToMark, 'active', 'pending'),
        },
        'Processing requested with the selected parameters; awaiting execution.',
      ),
    );
    if (shouldTriggerReprocessOnApply(technique)) {
      reprocess();
    } else {
      const { logMessage } = buildReprocessUnwiredNotice(technique);
      setSessionState((prev) => addLog(prev, logMessage));
    }
  };

  const getXrdBackendSignalSource = (): XRDBackendSignalSource | null => {
    if (!isXrdBackendEnabled) return null;

    const uploadedRunId = routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? null;
    const uploadedRun = uploadedRunId ? getUploadedRunById(uploadedRunId) : null;

    if (uploadedRun?.technique === 'XRD') {
      // DATA-R1B-3: use canonical rawPoints if available, else this call is from a non-uploaded
      // context path and falls through to graphData below.
      if (
        canonicalRawPoints !== null &&
        canonicalFidelity !== null &&
        canonicalOwnerIdRef.current === uploadedRunId
      ) {
        const prepared = prepareCanonicalForProcessing({
          technique: 'XRD',
          rawPoints: canonicalRawPoints,
          fidelity: canonicalFidelity,
        });
        return buildXrdBackendSignalSource(prepared.points, {
          uploadedRunId: uploadedRun.id,
          fileName: uploadedRun.fileName,
        });
      }
      // No canonical coordinates available — do not substitute legacy points
      return null;
    }

    if (graphData?.type?.toLowerCase() === 'xrd') {
      return buildXrdBackendSignalSource(graphData.data, {
        uploadedRunId: uploadedRunId ?? undefined,
        fileName: datasetLabel,
      });
    }

    return null;
  };

  const getXrdLocalReferencePayloadForBackend = (
    signalSource: XRDBackendSignalSource,
  ): XRDLocalReferencePayload | undefined => {
    if (!useXrdLocalReferenceForBackend) return undefined;

    const latestDraft = getXrdLocalReferenceDraftsForContext(
      projectId ?? undefined,
      signalSource.uploadedRunId ?? routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? undefined,
    )[0];
    if (!latestDraft) return undefined;
    if (!canUseXrdLocalReferenceDraftForBackendMatching(latestDraft)) {
      debugXrdReprocessTrace('local reference draft blocked from backend payload', {
        sourceFileName: latestDraft.sourceFileName,
        validationStatus: latestDraft.validationStatus,
        approvalStatus: latestDraft.approvalStatus,
        userApprovedForMatching: latestDraft.userApprovedForMatching,
        isEligibleForBackendMatching: latestDraft.parseResult.isEligibleForBackendMatching,
      });
      return undefined;
    }

    return buildXrdLocalReferencePayloadFromDraft(latestDraft);
  };

  const runXrdBackendProcessing = (signalSource: XRDBackendSignalSource) => {
    const localReference = getXrdLocalReferencePayloadForBackend(signalSource);
    debugXrdReprocessTrace('backend process call started', {
      xLength: signalSource.x.length,
      yLength: signalSource.y.length,
      fileName: signalSource.fileName,
      uploadedRunId: signalSource.uploadedRunId,
      localReferenceEnabled: Boolean(localReference),
    });
    setXrdBackendLoading(true);
    setXrdBackendError(null);
    setXrdBackendSaved(false);

    // Phase X6B: Dispatch runtime processing start event
    if (technique === 'xrd') {
      setProcessingStatus(true);
      setActiveStage('baseline');
    }

    processXrdSkillEvidence({
      x: signalSource.x,
      y: signalSource.y,
      datasetContext: xrdDatasetContext,
      parameters: xrdParameters,
      localReference,
    })
      .then((normalized) => {
        setXrdBackendResult(normalized);
        setXrdBackendLoading(false);
        const savedRecord = saveXrdBackendEvidenceResult(
          projectId ?? undefined,
          signalSource.uploadedRunId,
          normalized,
          signalSource.fileName,
        );
        setXrdBackendSaved(true);
        setSessionState((prev) =>
          addLog(
            prev,
            `[backend] XRD backend processing complete - ${normalized.detectedPeakCount} peaks, S/N ${normalized.snRatio.toFixed(1)} (evidence saved for handoff)`,
          ),
        );

        // Phase X6B: Dispatch saved evidence record to runtime context
        if (technique === 'xrd') {
          updateRuntimeEvidence(savedRecord);
          setActiveStage(null);
          setProcessingStatus(false);
        }
      })
      .catch((err) => {
        const message = err instanceof XRDBackendError ? err.message : 'XRD backend unreachable';
        setXrdBackendError(message);
        setXrdBackendLoading(false);
        setSessionState((prev) =>
          addLog(prev, `[backend] XRD backend call failed (non-blocking): ${message}`),
        );

        // Phase X6B: Dispatch runtime processing end on error
        if (technique === 'xrd') {
          setActiveStage(null);
          setProcessingStatus(false);
        }
      });
  };

  const reprocess = async () => {
    // Revalidate at execution time, before pending-state changes, execution or commits.
    if (technique === 'xrd' && getXrdProcessingBlockReason()) return;
    if (technique === 'xps' && (xpsRegionViewActive || String(sessionState.parameters.regionSelection ?? 'Survey') !== 'Survey')) {
      setXpsRegionalError(XPS_REGIONAL_FITTING_UNAVAILABLE);
      return; // No numerical surrogate execution, pending-state change or scientific commit.
    }
    if (technique === 'xps' && vibrationalProcessingBusy) return;
    if (workspaceSourceUnavailable || sessionState.storageKey !== sessionStorageKey || (technique === 'xrd' && !xrdParametersSynchronized)) {
      setSessionState(prev => addLog(prev, '[blocked] The selected source or its parameter state is unavailable. No processing was executed.'));
      return;
    }
    if (technique === 'xps' && !hasActiveTechniqueData) {
      setSessionState((prev) =>
        addLog(
          prev,
          '[blocked] No project-linked XPS dataset found. Reprocessing stays disabled.',
        ),
      );
      return;
    }

    if (technique === 'xrd') {
      if (xrdExecutionRef.current) return;
      xrdExecutionRef.current = xrdExecutionSourceKey;
      setXrdExecutingSource(xrdExecutionSourceKey);
    }
    try {
    // DATA-R1B-2: uploaded datasets must resolve canonical (IndexedDB) availability before
    // Phase-2 processing may run. LOADING/UNAVAILABLE/ERROR keep processing disabled and
    // never substitute demo or synthetic evidence.
    if (
      isUploadedContext &&
      (routeContext.uploadedRunId || quickAnalysisSession?.uploadedRunId) &&
      uploadHydrationState !== 'AVAILABLE'
    ) {
      setSessionState((prev) =>
        addLog(
          prev,
          `[blocked] Uploaded dataset canonical availability not established (${uploadHydrationState}). Processing stays disabled until the dataset resolves from canonical storage.`,
        ),
      );
      return;
    }

    if (technique === 'xrd') {
      debugXrdReprocessTrace('Reprocess Peaks clicked', {
        routeUploadedRunId: routeContext.uploadedRunId,
        quickUploadedRunId: quickAnalysisSession?.uploadedRunId,
        graphType: graphData?.type,
        graphPointCount: graphData?.data?.length ?? 0,
      });
    }

    // For uploaded XRD context, run actual processing
    if (isUploadedContext && technique === 'xrd' && routeContext.uploadedRunId) {
      const uploadedRun = getUploadedRunById(routeContext.uploadedRunId);

      if (!uploadedRun) {
        setSessionState((prev) =>
          addLog(prev, `[error] Uploaded run ${routeContext.uploadedRunId} not found.`),
        );
        return;
      }

      try {
        setXrdProcessingError(null);
        // DATA-R1B-3: block if canonical rawPoints are not available for this run
        if (
          canonicalRawPoints === null ||
          canonicalFidelity === null ||
          canonicalOwnerIdRef.current !== routeContext.uploadedRunId
        ) {
          setSessionState((prev) =>
            addLog(prev, `[blocked] Canonical rawPoints not available for XRD processing (hydration state: ${uploadHydrationState}). Processing blocked — no synthetic fallback.`),
          );
          return;
        }

        // DATA-R1B-3: derive processing input from canonical IDB rawPoints
        if (usesServerScientificAuthority()) setServerSaveState('saving');
        const xrdProcessingInput = prepareCanonicalForProcessing({
          technique: 'XRD',
          rawPoints: canonicalRawPoints,
          fidelity: canonicalFidelity,
        });

        // Map live xrdParameters React state to XrdProcessingParams
        const processingParams = buildWorkspaceXrdProcessingParams(xrdParameters);

        const paramSnapshot = (projectId || activeHydrationRunId)
          ? getXrdParameterSnapshot(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

        // Run XRD processing with canonical processing-input coordinates
        const result = runXrdPhaseIdentificationAgent({
          datasetId: uploadedRun.id,
          sampleName: uploadedRun.sampleIdentity,
          sourceLabel: uploadedRun.fileName,
          dataPoints: xrdProcessingInput.points.map(p => ({
            x: p.x,
            y: p.y,
            twoTheta: p.x,
            intensity: p.y,
          })),
        }, processingParams);
        if (!result.validation.ok) throw new Error(result.validation.errors.join(' '));

        // Convert detected peaks to TechniqueFeature format
        const extractedFeatures: TechniqueFeature[] = result.detectedPeaks.map((peak, index) => ({
          id: `xrd-peak-${index}`,
          technique: 'XRD' as const,
          label: `Peak at ${peak.position.toFixed(2)}°`,
          position: peak.position,
          intensity: peak.intensity,
          relativeIntensity: peak.intensity,
          prominence: peak.prominence,
          fwhm: peak.fwhm,
          context: peak.label || 'Unknown phase',
        }));

        const annotatedPeaks = annotateXrdCandidateMatches(result.detectedPeaks, result.candidates[0]);

        const updatedFeatures = extractedFeatures.map((feature, index) => ({
          ...feature,
          label: annotatedPeaks[index].label,
          context: annotatedPeaks[index].assignment || 'Unassigned',
        }));

        // Commit canonically across ProcessingRun, Evidence, AnalysisSession, and UploadedSignalRun
        const commitResult = await commitDurably({
          processingAlgorithmVersion: processingParams.algorithmVersion,
          projectId,
          sessionId: quickAnalysisSession?.analysisId || querySessionId || routeContext.uploadedRunId,
          datasetId: uploadedRun.id,
          technique: 'XRD',
          source: 'user_uploaded',
          mode: isQuickMode ? 'quick' : 'project',
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          parameters: {
            ...sessionState.parameters,
            ...xrdToFlatParameters(xrdParameters),
            executionInputKey: JSON.stringify({ parameters: xrdToFlatParameters(xrdParameters), industryFilter }),
            runnerParameters: processingParams,
            baselineMethod: xrdParameters.baseline.method,
            wavelength: xrdParameters.radiation.wavelengthAngstrom,
            smoothingMethod: xrdParameters.smoothing.method,
            windowSize: xrdParameters.smoothing.windowSize,
            minProminence: xrdParameters.peakDetection.minProminence,
          },
          outputData: result.preprocessedData.map((p) => ({ x: p.x, y: p.normalizedIntensity })),
          detectedFeatures: updatedFeatures.map((f, idx) => ({
            id: f.id,
            label: f.label,
            position: f.position,
            intensity: f.intensity,
            relativeIntensity: f.relativeIntensity,
            prominence: f.prominence,
            fwhm: f.fwhm,
            assignment: annotatedPeaks[idx].assignment,
          })),
          matchResult: result.candidates[0] ? {
            phase: result.candidates[0].phase.name,
            claimStatus: result.candidates[0].score >= 0.85
              ? 'strongly_supported'
              : result.candidates[0].score >= 0.65 ? 'supported' : 'inconclusive',
            matchedPeaks: result.candidates[0].matches.length,
            missingPeaks: result.conflicts.missingStrongPeaks.map(p => `${p.position.toFixed(1)}°`),
            unexplainedPeaks: result.conflicts.unexplainedPeaks.map(p => `${p.position.toFixed(1)}°`),
            caveat: 'Reference matching is qualitative; quantitative phase-purity claims require whole-pattern validation.',
          } : undefined,
          processingLog: [
            `Reprocessed at ${new Date().toISOString()}`,
            `Detected ${result.detectedPeaks.length} peaks`,
            paramSnapshot.hasOverrides
              ? `Applied ${paramSnapshot.overrideCount} custom parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
              : 'Used default parameters',
          ],
          parameterSnapshot: paramSnapshot.hasOverrides
            ? { ...processingParams, provenance: paramSnapshot }
            : undefined,
          uploadedRunId: routeContext.uploadedRunId,
        });

        const updateSuccess = commitResult.uploadedRunUpdated;

        if (updateSuccess) {
          setXrdPipelineResult({ datasetId: uploadedRun.id, peaks: annotatedPeaks, result, parameters: processingParams, processingRunId: commitResult.processingRun?.id, selectionKey: xrdSelectionKey, sourceProjectId: xrdResultProjectId });
          triggerReRead();
          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, getRunnerCompletedStepIds('xrd', result.executionLog.some(entry => entry.step === 'search_phase_database' && entry.status === 'complete'), processingParams)),
              [
                `[processing] Reprocessed uploaded XRD evidence: ${uploadedRun.fileName}`,
                `[features] Detected ${updatedFeatures.length} peaks`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom XRD parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default XRD parameters',
              ].join('\n'),
            ),
          );

          // Fire-and-forget: run XRD backend alongside local agent
          if (isXrdBackendEnabled) {
            // DATA-R1B-3: backend signal source uses canonical processing-input coordinates
            const backendSignalSource = buildXrdBackendSignalSource(xrdProcessingInput.points, {
              uploadedRunId: routeContext.uploadedRunId,
              fileName: uploadedRun.fileName,
            });
            if (backendSignalSource) {
              debugXrdReprocessTrace('XRD signal found', {
                source: 'canonical-processing-input',
                pointCount: backendSignalSource.x.length,
              });
            } else {
              debugXrdReprocessTrace('XRD signal not found', {
                source: 'canonical-processing-input',
                pointCount: xrdProcessingInput.pointCount,
              });
              return;
            }
            setXrdBackendLoading(true);
            setXrdBackendError(null);
            setXrdBackendSaved(false);

            // Phase X6B: Dispatch runtime processing start event
            setProcessingStatus(true);
            setActiveStage('baseline');

            const localReference = getXrdLocalReferencePayloadForBackend(backendSignalSource);
            debugXrdReprocessTrace('backend process call started', {
              xLength: backendSignalSource.x.length,
              yLength: backendSignalSource.y.length,
              fileName: backendSignalSource.fileName,
              uploadedRunId: backendSignalSource.uploadedRunId,
              localReferenceEnabled: Boolean(localReference),
            });
            processXrdSkillEvidence({
              x: backendSignalSource.x,
              y: backendSignalSource.y,
              datasetContext: xrdDatasetContext,
              parameters: xrdParameters,
              localReference,
            })
              .then((normalized) => {
                setXrdBackendResult(normalized);
                setXrdBackendLoading(false);
                const savedRecord = saveXrdBackendEvidenceResult(
                  projectId ?? undefined,
                  routeContext.uploadedRunId ?? undefined,
                  normalized,
                  uploadedRun.fileName,
                );
                setXrdBackendSaved(true);
                setSessionState((prev) =>
                  addLog(
                    prev,
                    `[backend] XRD backend processing complete — ${normalized.detectedPeakCount} peaks, S/N ${normalized.snRatio.toFixed(1)} (evidence saved for handoff)`,
                  ),
                );

                // Phase X6B: Dispatch saved evidence record to runtime context
                updateRuntimeEvidence(savedRecord);
                setActiveStage(null);
                setProcessingStatus(false);
              })
              .catch((err) => {
                const message = err instanceof XRDBackendError ? err.message : 'XRD backend unreachable';
                setXrdBackendError(message);
                setXrdBackendLoading(false);
                setSessionState((prev) =>
                  addLog(prev, `[backend] XRD backend call failed (non-blocking): ${message}`),
                );

                // Phase X6B: Dispatch runtime processing end on error
                setActiveStage(null);
                setProcessingStatus(false);
              });
          }
        } else {
          setSessionState((prev) =>
            addLog(prev, `[error] Failed to update uploaded run ${routeContext.uploadedRunId}.`),
          );
        }
      } catch (error) {
        setXrdProcessingError(error instanceof Error ? error.message : 'XRD processing failed. No new result was saved.');
        if (usesServerScientificAuthority()) setServerSaveState(previous => previous === 'failed' || previous === 'completion-unknown' ? previous : 'processing-failed');
        console.error('XRD reprocessing error:', error);
        setSessionState((prev) =>
          addLog(prev, `[error] XRD reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
        );
      }
      return;
    }

    if (!isUploadedContext && technique === 'xrd') {
      try {
        setXrdProcessingError(null);
        const source = getEvidenceSource(project, technique);
        const activeDataset = resolvedWorkspaceDataset;
        const activePoints = rawXrdPoints;

        const demoDatasetId = activeDemoDatasetId ?? activeDataset?.id ?? source?.datasetId ?? `${projectId ?? 'demo'}-xrd-demo`;

        if (activePoints.length > 0) {
          const processingParams = buildWorkspaceXrdProcessingParams(xrdParameters);

          const paramSnapshot = projectId
            ? getXrdParameterSnapshot(projectId, requestedDatasetId ?? undefined)
            : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

          const result = runXrdPhaseIdentificationAgent({
            datasetId: demoDatasetId,
            sampleName: activeDataset?.sampleName ?? project?.title ?? 'Demo XRD Sample',
            sourceLabel: activeDataset?.fileName ?? datasetLabel,
            dataPoints: activePoints.map(p => ({
              x: p.x,
              y: p.y,
              twoTheta: p.x,
              intensity: p.y,
            })),
          }, processingParams);
          if (!result.validation.ok) throw new Error(result.validation.errors.join(' '));

          const annotatedPeaks = annotateXrdCandidateMatches(result.detectedPeaks, result.candidates[0]);

          const detectedFeatures: CanonicalDetectedFeature[] = annotatedPeaks.map((peak, index) => ({
            id: `xrd-peak-${index}`,
            label: peak.label || `Peak at ${peak.position.toFixed(2)}°`,
            position: peak.position,
            intensity: peak.intensity,
            relativeIntensity: peak.intensity,
            prominence: peak.prominence,
            fwhm: peak.fwhm,
            assignment: peak.assignment,
          }));

          const committed = await commitDurably({
            processingAlgorithmVersion: processingParams.algorithmVersion,
            projectId,
            sessionId: quickAnalysisSession?.analysisId || querySessionId,
            datasetId: demoDatasetId,
            technique: 'XRD',
            source: 'demo',
            mode: isQuickMode ? 'quick' : 'project',
            sampleName: activeDataset?.sampleName ?? project?.title ?? 'Demo Sample',
            fileName: activeDataset?.fileName ?? datasetLabel,
            parameters: {
              ...sessionState.parameters,
              ...xrdToFlatParameters(xrdParameters),
              runnerParameters: processingParams,
              baselineMethod: xrdParameters.baseline.method,
              wavelength: xrdParameters.radiation.wavelengthAngstrom,
              smoothingMethod: xrdParameters.smoothing.method,
              windowSize: xrdParameters.smoothing.windowSize,
              minProminence: xrdParameters.peakDetection.minProminence,
            },
            outputData: result.preprocessedData.map(p => ({ x: p.x, y: p.normalizedIntensity })),
            detectedFeatures,
            matchResult: result.candidates[0] ? {
              phase: result.candidates[0].phase.name,
              claimStatus: result.candidates[0].score >= 0.85
                ? 'strongly_supported'
                : result.candidates[0].score >= 0.65 ? 'supported' : 'inconclusive',
              matchedPeaks: result.candidates[0].matches.length,
              missingPeaks: result.conflicts.missingStrongPeaks.map(p => `${p.position.toFixed(1)}°`),
              unexplainedPeaks: result.conflicts.unexplainedPeaks.map(p => `${p.position.toFixed(1)}°`),
              caveat: 'Reference matching is qualitative; quantitative phase-purity claims require whole-pattern validation.',
            } : undefined,
            processingLog: [
              `[processing] Reprocessed demo XRD evidence: ${activeDataset?.fileName ?? datasetLabel}`,
              `[features] Detected ${result.detectedPeaks.length} peaks`,
              paramSnapshot.hasOverrides
                ? `[params] Applied ${paramSnapshot.overrideCount} custom XRD parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                : '[params] Used default XRD parameters',
            ],
          });
          setXrdPipelineResult({ datasetId: demoDatasetId, peaks: annotatedPeaks, result, parameters: processingParams, processingRunId: committed.processingRun?.id, selectionKey: xrdSelectionKey, sourceProjectId: xrdResultProjectId });
          triggerReRead();

          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, getRunnerCompletedStepIds('xrd', result.executionLog.some(entry => entry.step === 'search_phase_database' && entry.status === 'complete'), processingParams)),
              [
                `[processing] Reprocessed demo XRD evidence: ${activeDataset?.fileName ?? datasetLabel}`,
                `[features] Detected ${result.detectedPeaks.length} peaks`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom XRD parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default XRD parameters',
              ].join('\n'),
            ),
          );
        }

        // Fire-and-forget: run XRD backend alongside local runner if enabled
        if (isXrdBackendEnabled) {
          const backendSignalSource = getXrdBackendSignalSource();
          if (backendSignalSource) {
            runXrdBackendProcessing(backendSignalSource);
          }
        }
      } catch (error) {
        setXrdProcessingError(error instanceof Error ? error.message : 'XRD processing failed. No new result was saved.');
        console.error('Demo XRD reprocessing error:', error);
        setSessionState((prev) =>
          addLog(prev, `[error] Demo XRD reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
        );
      }
      return;
    }

    // For uploaded Raman context, run actual processing
    if (isUploadedContext && technique === 'raman' && routeContext.uploadedRunId) {
      const uploadedRun = getUploadedRunById(routeContext.uploadedRunId);

      if (!uploadedRun) {
        setSessionState((prev) =>
          addLog(prev, `[error] Uploaded run ${routeContext.uploadedRunId} not found.`),
        );
        return;
      }

      try {
        setVibrationalProcessingError(null);
        setVibrationalProcessingBusy(true);
        // DATA-R1B-3: block if canonical rawPoints are not available
        if (
          canonicalRawPoints === null ||
          canonicalFidelity === null ||
          canonicalOwnerIdRef.current !== routeContext.uploadedRunId
        ) {
          setSessionState((prev) =>
            addLog(prev, `[blocked] Canonical rawPoints not available for Raman processing (hydration state: ${uploadHydrationState}). Processing blocked — no synthetic fallback.`),
          );
          return;
        }

        // DATA-R1B-3: derive processing input from canonical IDB rawPoints.
        // Raman runner is direction-agnostic (index-based windows + abs() widths).
        // Canonical acquisition order is preserved.
        if (usesServerScientificAuthority()) setServerSaveState('saving');
        const ramanProcessingInput = prepareCanonicalForProcessing({
          technique: 'Raman',
          rawPoints: canonicalRawPoints,
          fidelity: canonicalFidelity,
        });

        const scopedRamanParams = (projectId || activeHydrationRunId)
          ? getRamanProcessingParams(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : undefined;
        const liveRamanParams = convertToRamanProcessingParams(sessionState.parameters);
        const processingParams = liveRamanParams ? { ...scopedRamanParams, ...liveRamanParams } : scopedRamanParams;
        const paramSnapshot = (projectId || activeHydrationRunId)
          ? getRamanParameterSnapshot(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

        assertVibrationalAxes(uploadedRun.xAxisLabel, uploadedRun.yAxisLabel, 'raman');
        const result = runRamanProcessing({
          id: uploadedRun.id,
          label: uploadedRun.fileName,
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          signal: {
            ramanShift: ramanProcessingInput.points.map(p => p.x),
            intensity: ramanProcessingInput.points.map(p => p.y),
          },
          baseline: [],
          peaks: [],
        }, processingParams);

        const extractedFeatures: TechniqueFeature[] = result.peaks.map((peak, index) => ({
          id: `raman-peak-${index}`,
          technique: 'Raman' as const,
          label: peak.assignment
            ? `${peak.assignment} (${peak.ramanShift.toFixed(0)} cm⁻¹)`
            : `Peak at ${peak.ramanShift.toFixed(1)} cm⁻¹`,
          position: peak.ramanShift,
          intensity: peak.intensity,
          relativeIntensity: peak.intensity,
          prominence: peak.prominence,
          context: peak.assignment || 'Unassigned',
        }));


        const commitResult = await commitDurably({
          projectId,
          sessionId: quickAnalysisSession?.analysisId || querySessionId || routeContext.uploadedRunId,
          datasetId: uploadedRun.id,
          technique: 'Raman',
          source: 'user_uploaded',
          mode: isQuickMode ? 'quick' : 'project',
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          parameters: result.parametersUsed as Record<string, string | number | boolean>,
          processingAlgorithmVersion: result.processingAlgorithmVersion,
          outputData: result.signal.ramanShift.map((shift, i) => ({ x: shift, y: result.signal.intensity[i] })),
          detectedFeatures: result.peaks.map((p, i) => ({
            id: p.id ?? `raman-peak-${i}`,
            label: p.assignment ? `${p.assignment} (${p.ramanShift.toFixed(0)} cm⁻¹)` : `Peak at ${p.ramanShift.toFixed(1)} cm⁻¹`,
            position: p.ramanShift,
            intensity: p.intensity,
            relativeIntensity: p.intensity,
            prominence: p.prominence,
            fwhm: p.fwhm,
            assignment: p.assignment,
            confidence: result.matches.find(m => m.observedPeak.id === p.id)?.overallScore,
          })),
          matchResult: result.matches[0] ? {
            phase: result.matches[0].referenceMode.modeName,
            claimStatus: 'supported',
            matchedPeaks: result.matches.length,
            missingPeaks: [],
            unexplainedPeaks: [],
            caveat: 'Raman vibrational modes provide local symmetry fingerprint; requires crystallographic validation.',
          } : undefined,
          processingLog: [
            `Reprocessed at ${new Date().toISOString()}`,
            `Detected ${result.peaks.length} peaks`,
            paramSnapshot.hasOverrides
              ? `Applied ${paramSnapshot.overrideCount} custom parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
              : 'Used default parameters',
          ],
          parameterSnapshot: paramSnapshot.hasOverrides
            ? { ...processingParams, provenance: paramSnapshot }
            : undefined,
          uploadedRunId: routeContext.uploadedRunId,
        });

        const updateSuccess = commitResult.uploadedRunUpdated;

        if (updateSuccess) {
          triggerReRead();
          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, getRunnerCompletedStepIds('raman', result.matches.length > 0, result.parametersUsed)),
              [
                `[processing] Reprocessed uploaded Raman evidence: ${uploadedRun.fileName}`,
                `[features] Detected ${extractedFeatures.length} peaks`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom Raman parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default Raman parameters',
              ].join('\n'),
            ),
          );
        } else {
          setSessionState((prev) =>
            addLog(prev, `[error] Failed to update uploaded run ${routeContext.uploadedRunId}.`),
          );
        }
      } catch (error) {
        setVibrationalProcessingError(error instanceof Error ? error.message : 'Processing failed.');
        if (usesServerScientificAuthority()) setServerSaveState(previous => previous === 'failed' || previous === 'completion-unknown' ? previous : 'processing-failed');
        console.error('Raman reprocessing error:', error);
        setSessionState((prev) =>
          addLog({ ...prev, pendingRecalculation: true }, `[error] Raman reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
        );
      } finally { setVibrationalProcessingBusy(false); }
      return;
    }

    // For uploaded XPS context, run actual processing
    if (isUploadedContext && technique === 'xps' && routeContext.uploadedRunId) {
      const uploadedRun = getUploadedRunById(routeContext.uploadedRunId);

      if (!uploadedRun) {
        setSessionState((prev) =>
          addLog(prev, `[error] Uploaded run ${routeContext.uploadedRunId} not found.`),
        );
        return;
      }

      try {
        setVibrationalProcessingError(null); setVibrationalProcessingBusy(true);
        // DATA-R1B-3: block if canonical rawPoints are not available
        if (
          canonicalRawPoints === null ||
          canonicalFidelity === null ||
          canonicalOwnerIdRef.current !== routeContext.uploadedRunId
        ) {
          setSessionState((prev) =>
            addLog(prev, `[blocked] Canonical rawPoints not available for XPS processing (hydration state: ${uploadHydrationState}). Processing blocked — no synthetic fallback.`),
          );
          return;
        }

        assertXpsSourceAxes(uploadedRun.xAxisLabel, uploadedRun.yAxisLabel);
        assertXpsSourcePoints(canonicalRawPoints);

        // DATA-R1B-3: derive processing input from canonical IDB rawPoints.
        // XPS runner accepts monotonic input in either direction (uses Math.abs() for FWHM).
        // Canonical acquisition order is preserved — do NOT force descending.
        if (usesServerScientificAuthority()) setServerSaveState('saving');
        const xpsProcessingInput = prepareCanonicalForProcessing({
          technique: 'XPS',
          rawPoints: canonicalRawPoints,
          fidelity: canonicalFidelity,
        });

        const scopedXpsParams = (projectId || activeHydrationRunId)
          ? getXpsProcessingParams(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : undefined;
        const liveXpsParams = convertToXpsProcessingParams(sessionState.parameters);
        const processingParams = liveXpsParams ? { ...scopedXpsParams, ...liveXpsParams } : scopedXpsParams;
        const paramSnapshot = (projectId || activeHydrationRunId)
          ? getXpsParameterSnapshot(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

        const result = runXpsProcessing({
          id: uploadedRun.id,
          label: uploadedRun.fileName,
          region: 'Survey',
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          signal: {
            bindingEnergy: xpsProcessingInput.points.map(p => p.x),
            intensity: xpsProcessingInput.points.map(p => p.y),
          },
          baseline: [],
          peaks: [],
          matches: [],
        }, processingParams);

        const xpsMaxIntensity = result.peaks.reduce((max, p) => Math.max(max, p.intensity), 0) || 1;
        const extractedFeatures: TechniqueFeature[] = result.peaks.map((peak, index) => ({
          id: `xps-peak-${index}`,
          technique: 'XPS' as const,
          label: `Peak at ${peak.bindingEnergy.toFixed(1)} eV`,
          position: peak.bindingEnergy,
          intensity: peak.intensity,
          relativeIntensity: (peak.intensity / xpsMaxIntensity) * 100,
          prominence: peak.prominence,
          context: peak.assignment || 'Unassigned',
        }));

        const commitResult = await commitDurably({
          projectId,
          sessionId: quickAnalysisSession?.analysisId || querySessionId || routeContext.uploadedRunId,
          datasetId: uploadedRun.id,
          technique: 'XPS',
          source: 'user_uploaded',
          mode: isQuickMode ? 'quick' : 'project',
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          processingAlgorithmVersion: result.processingAlgorithmVersion,
          parameters: result.parametersUsed as Record<string, string | number | boolean>,
          outputData: result.signal.bindingEnergy.map((be, i) => ({ x: be, y: result.signal.intensity[i] })),
          detectedFeatures: result.peaks.map((p, i) => ({
            id: p.id ?? `xps-peak-${i}`,
            label: p.assignment ? `${p.assignment} (${p.bindingEnergy.toFixed(1)} eV)` : `Peak at ${p.bindingEnergy.toFixed(1)} eV`,
            position: p.bindingEnergy,
            intensity: p.intensity,
            relativeIntensity: (p.intensity / xpsMaxIntensity) * 100,
            prominence: p.prominence,
            fwhm: p.fwhm,
            assignment: p.assignment,
            confidence: result.matches.find(m => m.peakId === p.id)?.confidence,
          })),
          matchResult: result.matches[0] ? {
            phase: `${result.matches[0].element} (${result.matches[0].oxidationState})`,
            claimStatus: 'supported',
            matchedPeaks: result.matches.length,
            missingPeaks: [],
            unexplainedPeaks: [],
            caveat: 'XPS evidence is surface-specific; bulk composition requires complementary verification.',
          } : undefined,
          processingLog: [
            `Reprocessed at ${new Date().toISOString()}`,
            `Detected ${result.peaks.length} peaks`, ...result.processingSteps,
            paramSnapshot.hasOverrides
              ? `Applied ${paramSnapshot.overrideCount} custom parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
              : 'Used default parameters',
          ],
          parameterSnapshot: paramSnapshot.hasOverrides
            ? { ...processingParams, provenance: paramSnapshot }
            : undefined,
          uploadedRunId: routeContext.uploadedRunId,
          // Background method execution provenance (XPS-C2B-3B)
          requestedBackgroundMethod: result.requestedBackgroundMethod,
          effectiveBackgroundMethod: result.effectiveBackgroundMethod,
          backgroundConverged: result.backgroundConverged,
          backgroundIterations: result.backgroundIterations,
          backgroundStatus: result.backgroundStatus,
          fallbackReason: result.fallbackReason,
        });

        const updateSuccess = commitResult.uploadedRunUpdated;

        if (updateSuccess) {
          setDemoXpsState({ datasetId: uploadedRun.id, result });
          triggerReRead();
          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, ['peak-detection', ...(result.parametersUsed.backgroundMethod !== 'None' ? ['background-subtraction'] : [])]),
              [
                `[processing] Reprocessed uploaded XPS evidence: ${uploadedRun.fileName}`,
                `[features] Detected ${extractedFeatures.length} peaks`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom XPS parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default XPS parameters',
              ].join('\n'),
            ),
          );
        } else {
          throw new Error('Scientific commit was not acknowledged; previous result retained.');
        }
      } catch (error) {
        setVibrationalProcessingError(error instanceof Error ? error.message : 'XPS processing failed.');
        if (usesServerScientificAuthority()) setServerSaveState(previous => previous === 'failed' || previous === 'completion-unknown' ? previous : 'processing-failed');
        console.error('XPS reprocessing error:', error);
        setSessionState((prev) =>
          addLog({ ...prev, pendingRecalculation: true }, `[error] XPS reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
        );
      } finally { setVibrationalProcessingBusy(false); }
      return;
    }

    // For uploaded FTIR context, run actual processing
    if (isUploadedContext && technique === 'ftir' && routeContext.uploadedRunId) {
      const uploadedRun = getUploadedRunById(routeContext.uploadedRunId);

      if (!uploadedRun) {
        setSessionState((prev) =>
          addLog(prev, `[error] Uploaded run ${routeContext.uploadedRunId} not found.`),
        );
        return;
      }

      try {
        setVibrationalProcessingError(null);
        setVibrationalProcessingBusy(true);
        // DATA-R1B-3: block if canonical rawPoints are not available
        if (
          canonicalRawPoints === null ||
          canonicalFidelity === null ||
          canonicalOwnerIdRef.current !== routeContext.uploadedRunId
        ) {
          setSessionState((prev) =>
            addLog(prev, `[blocked] Canonical rawPoints not available for FTIR processing (hydration state: ${uploadHydrationState}). Processing blocked — no synthetic fallback.`),
          );
          return;
        }

        // DATA-R1B-3: derive processing input from canonical IDB rawPoints.
        // FTIR runner accepts either direction (uses Math.abs() for FWHM).
        // Canonical acquisition order is preserved.
        if (usesServerScientificAuthority()) setServerSaveState('saving');
        // Reject invalid source values before the shared finite-guard can omit them.
        validateSpectralInput(canonicalRawPoints.map(p => p.x), canonicalRawPoints.map(p => p.y), 'FTIR source');
        const ftirProcessingInput = prepareCanonicalForProcessing({
          technique: 'FTIR',
          rawPoints: canonicalRawPoints,
          fidelity: canonicalFidelity,
        });

        const scopedFtirParams = (projectId || activeHydrationRunId)
          ? getFtirProcessingParams(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : undefined;
        const liveFtirParams = convertToFtirProcessingParams(sessionState.parameters);
        const processingParams = liveFtirParams ? { ...scopedFtirParams, ...liveFtirParams } : scopedFtirParams;
        const paramSnapshot = (projectId || activeHydrationRunId)
          ? getFtirParameterSnapshot(projectId ?? 'user-uploaded-workspace', activeHydrationRunId ?? undefined)
          : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

        assertVibrationalAxes(uploadedRun.xAxisLabel, uploadedRun.yAxisLabel, 'ftir');
        const result = runFtirProcessing({
          id: uploadedRun.id,
          label: uploadedRun.fileName,
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          signal: ftirSignalFromSource(ftirProcessingInput.points, uploadedRun.yAxisLabel),
          baseline: [],
          bands: [],
          matches: [],
        }, processingParams);

        const ftirMaxIntensity = result.bands.reduce((max, b) => Math.max(max, b.intensity), 0) || 1;
        const extractedFeatures: TechniqueFeature[] = result.bands.map((band, index) => ({
          id: `ftir-band-${index}`,
          technique: 'FTIR' as const,
          label: band.assignment
            ? `${band.assignment} (${band.wavenumber.toFixed(0)} cm⁻¹)`
            : `Band at ${band.wavenumber.toFixed(0)} cm⁻¹`,
          position: band.wavenumber,
          intensity: band.intensity,
          relativeIntensity: (band.intensity / ftirMaxIntensity) * 100,
          prominence: band.prominence,
          context: band.assignment || 'Unassigned',
        }));


        const commitResult = await commitDurably({
          projectId,
          sessionId: quickAnalysisSession?.analysisId || querySessionId || routeContext.uploadedRunId,
          datasetId: uploadedRun.id,
          technique: 'FTIR',
          source: 'user_uploaded',
          mode: isQuickMode ? 'quick' : 'project',
          sampleName: uploadedRun.sampleIdentity,
          fileName: uploadedRun.fileName,
          parameters: result.parametersUsed as Record<string, string | number | boolean>,
          processingAlgorithmVersion: result.processingAlgorithmVersion,
          outputData: result.signal.wavenumber.map((wn, i) => ({ x: wn, y: result.signal.absorbance[i] })),
          detectedFeatures: result.bands.map((b, i) => ({
            id: b.id ?? `ftir-band-${i}`,
            label: b.assignment ? `${b.assignment} (${b.wavenumber.toFixed(0)} cm⁻¹)` : `Band at ${b.wavenumber.toFixed(0)} cm⁻¹`,
            position: b.wavenumber,
            intensity: b.intensity,
            relativeIntensity: (b.intensity / ftirMaxIntensity) * 100,
            prominence: b.prominence,
            fwhm: b.fwhm,
            assignment: b.assignment,
            confidence: result.matches.find(m => m.observedBand.id === b.id)?.overallScore,
          })),
          matchResult: result.matches[0] ? {
            phase: result.matches[0].referenceRange.functionalGroup,
            claimStatus: 'supported',
            matchedPeaks: result.matches.length,
            missingPeaks: [],
            unexplainedPeaks: [],
            caveat: 'FTIR provides bonding and functional group evidence; crystal structure requires validation.',
          } : undefined,
          processingLog: [
            `Reprocessed at ${new Date().toISOString()}`,
            `Detected ${result.bands.length} bands`,
            `[representation] ${result.parametersUsed.sourceSignalRepresentation}; ${result.parametersUsed.signalTransformation}; processed ${result.parametersUsed.processedIntensityUnit}`,
            paramSnapshot.hasOverrides
              ? `Applied ${paramSnapshot.overrideCount} custom parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
              : 'Used default parameters',
          ],
          parameterSnapshot: paramSnapshot.hasOverrides
            ? { ...processingParams, provenance: paramSnapshot }
            : undefined,
          uploadedRunId: routeContext.uploadedRunId,
        });

        const updateSuccess = commitResult.uploadedRunUpdated;

        if (updateSuccess) {
          setDemoFtirState({ datasetId: uploadedRun.id, result });
          triggerReRead();
          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, getRunnerCompletedStepIds('ftir', result.matches.length > 0, result.parametersUsed)),
              [
                `[processing] Reprocessed uploaded FTIR evidence: ${uploadedRun.fileName}`,
                `[features] Detected ${extractedFeatures.length} bands`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom FTIR parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default FTIR parameters',
              ].join('\n'),
            ),
          );
        } else {
          setSessionState((prev) =>
            addLog(prev, `[error] Failed to update uploaded run ${routeContext.uploadedRunId}.`),
          );
        }
      } catch (error) {
        setVibrationalProcessingError(error instanceof Error ? error.message : 'Processing failed.');
        if (usesServerScientificAuthority()) setServerSaveState(previous => previous === 'failed' || previous === 'completion-unknown' ? previous : 'processing-failed');
        console.error('FTIR reprocessing error:', error);
        setSessionState((prev) =>
          addLog({ ...prev, pendingRecalculation: true }, `[error] FTIR reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
        );
      } finally { setVibrationalProcessingBusy(false); }
      return;
    }

    // PARITY-R1: Real processing runners for demo XPS, FTIR, and Raman
    if (!isUploadedContext && (technique === 'xps' || technique === 'ftir' || technique === 'raman')) {
      const source = getEvidenceSource(project, technique);
      const activeDataset = resolvedWorkspaceDataset;

      if (technique === 'xps' && (!activeDataset || isXpsExplicitUnresolved)) {
        setSessionState((prev) => addLog(prev, '[blocked] No project-linked XPS dataset found; runner skipped.'));
        return;
      }

      // Processing always starts from the selected source, never the displayed result.
      const activePoints = activeDataset?.dataPoints ?? [];

      const demoDatasetId = activeDemoDatasetId ?? activeDataset?.id ?? source?.datasetId ?? `${projectId ?? 'demo'}-${technique}-demo`;
      const demoDataset: DemoDataset = {
        id: demoDatasetId,
        projectId: projectId ?? 'demo-project',
        technique: technique.toUpperCase() as Technique,
        sampleName: activeDataset?.sampleName ?? project?.title ?? 'Demo Sample',
        fileName: activeDataset?.fileName ?? datasetLabel,
        xLabel: activeDataset?.xLabel,
        yLabel: activeDataset?.yLabel,
        dataPoints: activePoints,
        metadata: activeDataset?.metadata ?? {
          experimentTitle: project?.notebook?.title ?? 'Demo Experiment',
          sampleName: project?.title ?? 'Demo Sample',
          materialSystem: project?.materialSystem ?? 'Demo Material',
          operator: 'DIFARYX demo',
          date: new Date().toISOString(),
          notes: project?.objective ?? '',
        },
        processingState: { imported: true, baseline: true, smoothing: true, normalize: true },
        detectedFeatures: [],
        evidence: [],
        savedRuns: [],
      };

      if (technique === 'raman') {
        try {
          setVibrationalProcessingError(null);
          setVibrationalProcessingBusy(true);
          const adapted = demoDatasetToRamanDataset(demoDataset);
          if (!adapted.signal.ramanShift.length) throw new Error('INVALID_SCIENTIFIC_INPUT: Empty Raman source; no processing result was created.');
          const scopedRamanParams = projectId ? getRamanProcessingParams(projectId) : undefined;
          const liveRamanParams = convertToRamanProcessingParams(sessionState.parameters);
          const processingParams = liveRamanParams ? { ...scopedRamanParams, ...liveRamanParams } : scopedRamanParams;
          const paramSnapshot = projectId ? getRamanParameterSnapshot(projectId) : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

          const result = runRamanProcessing(adapted, processingParams);

          await commitDurably({
            projectId,
            sessionId: quickAnalysisSession?.analysisId || querySessionId,
            datasetId: demoDatasetId,
            technique: 'Raman',
            source: 'demo',
            mode: isQuickMode ? 'quick' : 'project',
            sampleName: demoDataset.sampleName,
            fileName: demoDataset.fileName,
            parameters: result.parametersUsed as Record<string, string | number | boolean>,
            processingAlgorithmVersion: result.processingAlgorithmVersion,
            outputData: result.signal.ramanShift.map((shift, i) => ({ x: shift, y: result.signal.intensity[i] })),
            detectedFeatures: result.peaks.map((p, i) => ({
              id: p.id ?? `raman-peak-${i}`,
              label: p.assignment ? `${p.assignment} (${p.ramanShift.toFixed(0)} cm⁻¹)` : `Peak at ${p.ramanShift.toFixed(1)} cm⁻¹`,
              position: p.ramanShift,
              intensity: p.intensity,
              relativeIntensity: p.intensity,
              prominence: p.prominence,
              fwhm: p.fwhm,
              assignment: p.assignment,
              confidence: result.matches.find(m => m.observedPeak.id === p.id)?.overallScore,
            })),
            matchResult: result.matches[0] ? {
              phase: result.matches[0].referenceMode.modeName,
              claimStatus: 'supported',
              matchedPeaks: result.matches.length,
              missingPeaks: [],
              unexplainedPeaks: [],
              caveat: 'Raman vibrational modes provide local symmetry fingerprint; requires crystallographic validation.',
            } : undefined,
            processingLog: [
              `[processing] Reprocessed demo Raman evidence: ${demoDataset.fileName}`,
              `[features] Detected ${result.peaks.length} modes`,
            ],
          });

          setDemoRamanState({ datasetId: demoDatasetId, result });

          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, getRunnerCompletedStepIds('raman', result.matches.length > 0, result.parametersUsed)),
              [
                `[processing] Reprocessed demo Raman evidence: ${demoDataset.fileName}`,
                `[features] Detected ${result.peaks.length} modes`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom Raman parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default Raman parameters',
              ].join('\n'),
            ),
          );
        } catch (error) {
          setVibrationalProcessingError(error instanceof Error ? error.message : 'Processing failed.');
          console.error('Raman demo reprocessing error:', error);
          setSessionState((prev) =>
            addLog({ ...prev, pendingRecalculation: true }, `[error] Raman demo reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
          );
        } finally { setVibrationalProcessingBusy(false); }
        return;
      }

      if (technique === 'xps') {
        try {
          setVibrationalProcessingError(null); setVibrationalProcessingBusy(true);
          const adapted = demoDatasetToXpsDataset(demoDataset);
          if (!adapted.signal.bindingEnergy.length) {
            throw new Error('INVALID_SCIENTIFIC_INPUT: Empty XPS source; no result created.');
          }
          const scopedXpsParams = projectId ? getXpsProcessingParams(projectId) : undefined;
          const liveXpsParams = convertToXpsProcessingParams(sessionState.parameters);
          const processingParams = liveXpsParams ? { ...scopedXpsParams, ...liveXpsParams } : scopedXpsParams;
          const paramSnapshot = projectId ? getXpsParameterSnapshot(projectId) : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

          const result = runXpsProcessing(adapted, processingParams);


          const xpsMaxIntensity = result.peaks.reduce((max, p) => Math.max(max, p.intensity), 0) || 1;
          await commitDurably({
            projectId,
            sessionId: quickAnalysisSession?.analysisId || querySessionId,
            datasetId: demoDatasetId,
            technique: 'XPS',
            source: 'demo',
            mode: isQuickMode ? 'quick' : 'project',
            sampleName: demoDataset.sampleName,
            fileName: demoDataset.fileName,
            processingAlgorithmVersion: result.processingAlgorithmVersion,
            parameters: result.parametersUsed as Record<string, string | number | boolean>,
            outputData: result.signal.bindingEnergy.map((be, i) => ({ x: be, y: result.signal.intensity[i] })),
            detectedFeatures: result.peaks.map((p, i) => ({
              id: p.id ?? `xps-peak-${i}`,
              label: p.assignment ? `${p.assignment} (${p.bindingEnergy.toFixed(1)} eV)` : `Peak at ${p.bindingEnergy.toFixed(1)} eV`,
              position: p.bindingEnergy,
              intensity: p.intensity,
              relativeIntensity: (p.intensity / xpsMaxIntensity) * 100,
              prominence: p.prominence,
              fwhm: p.fwhm,
              assignment: p.assignment,
              confidence: result.matches.find(m => m.peakId === p.id)?.confidence,
            })),
            matchResult: result.matches[0] ? {
              phase: `${result.matches[0].element} (${result.matches[0].oxidationState})`,
              claimStatus: 'supported',
              matchedPeaks: result.matches.length,
              missingPeaks: [],
              unexplainedPeaks: [],
              caveat: 'XPS evidence is surface-specific; bulk composition requires complementary verification.',
            } : undefined,
            processingLog: [
              `[processing] Reprocessed demo XPS evidence: ${demoDataset.fileName}`,
              `[features] Detected ${result.peaks.length} peaks`, ...result.processingSteps,
            ],
            // Background method execution provenance (XPS-C2B-3B)
            requestedBackgroundMethod: result.requestedBackgroundMethod,
            effectiveBackgroundMethod: result.effectiveBackgroundMethod,
            backgroundConverged: result.backgroundConverged,
            backgroundIterations: result.backgroundIterations,
            backgroundStatus: result.backgroundStatus,
            fallbackReason: result.fallbackReason,
          });

          setDemoXpsState({ datasetId: demoDatasetId, result });
          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, ['peak-detection', ...(result.parametersUsed.backgroundMethod !== 'None' ? ['background-subtraction'] : [])]),
              [
                `[processing] Reprocessed demo XPS evidence: ${demoDataset.fileName}`,
                `[features] Detected ${result.peaks.length} peaks`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom XPS parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default XPS parameters',
              ].join('\n'),
            ),
          );
        } catch (error) {
          setVibrationalProcessingError(error instanceof Error ? error.message : 'XPS processing failed.');
          console.error('XPS demo reprocessing error:', error);
          setSessionState((prev) =>
            addLog({ ...prev, pendingRecalculation: true }, `[error] XPS demo reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
          );
        } finally { setVibrationalProcessingBusy(false); }
        return;
      }

      if (technique === 'ftir') {
        try {
          setVibrationalProcessingError(null);
          setVibrationalProcessingBusy(true);
          const adapted = demoDatasetToFtirDataset(demoDataset);
          if (!adapted.signal.wavenumber.length) throw new Error('INVALID_SCIENTIFIC_INPUT: Empty FTIR source; no processing result was created.');
          const scopedFtirParams = projectId ? getFtirProcessingParams(projectId) : undefined;
          const liveFtirParams = convertToFtirProcessingParams(sessionState.parameters);
          const processingParams = liveFtirParams ? { ...scopedFtirParams, ...liveFtirParams } : scopedFtirParams;
          const paramSnapshot = projectId ? getFtirParameterSnapshot(projectId) : { hasOverrides: false, overrideCount: 0, lastUpdatedBy: 'default', updatedAt: null };

          const result = runFtirProcessing(adapted, processingParams);

          const ftirMaxIntensity = result.bands.reduce((max, b) => Math.max(max, b.intensity), 0) || 1;
          await commitDurably({
            projectId,
            sessionId: quickAnalysisSession?.analysisId || querySessionId,
            datasetId: demoDatasetId,
            technique: 'FTIR',
            source: 'demo',
            mode: isQuickMode ? 'quick' : 'project',
            sampleName: demoDataset.sampleName,
            fileName: demoDataset.fileName,
            parameters: result.parametersUsed as Record<string, string | number | boolean>,
            processingAlgorithmVersion: result.processingAlgorithmVersion,
            outputData: result.signal.wavenumber.map((wn, i) => ({ x: wn, y: result.signal.absorbance[i] })),
            detectedFeatures: result.bands.map((b, i) => ({
              id: b.id ?? `ftir-band-${i}`,
              label: b.assignment ? `${b.assignment} (${b.wavenumber.toFixed(0)} cm⁻¹)` : `Band at ${b.wavenumber.toFixed(0)} cm⁻¹`,
              position: b.wavenumber,
              intensity: b.intensity,
              relativeIntensity: (b.intensity / ftirMaxIntensity) * 100,
              prominence: b.prominence,
              fwhm: b.fwhm,
              assignment: b.assignment,
              confidence: result.matches.find(m => m.observedBand.id === b.id)?.overallScore,
            })),
            matchResult: result.matches[0] ? {
              phase: result.matches[0].referenceRange.functionalGroup,
              claimStatus: 'supported',
              matchedPeaks: result.matches.length,
              missingPeaks: [],
              unexplainedPeaks: [],
              caveat: 'FTIR provides bonding and functional group evidence; crystal structure requires validation.',
            } : undefined,
            processingLog: [
              `[processing] Reprocessed demo FTIR evidence: ${demoDataset.fileName}`,
              `[features] Detected ${result.bands.length} bands`,
              `[representation] ${result.parametersUsed.sourceSignalRepresentation}; ${result.parametersUsed.signalTransformation}; processed ${result.parametersUsed.processedIntensityUnit}`,
            ],
          });

          setDemoFtirState({ datasetId: demoDatasetId, result });

          setSessionState((prev) =>
            addLog(
              acknowledgeProcessingSession(prev, sessionState, getRunnerCompletedStepIds('ftir', result.matches.length > 0, result.parametersUsed)),
              [
                `[processing] Reprocessed demo FTIR evidence: ${demoDataset.fileName}`,
                `[features] Detected ${result.bands.length} bands`,
                paramSnapshot.hasOverrides
                  ? `[params] Applied ${paramSnapshot.overrideCount} custom FTIR parameter(s) (last updated by ${paramSnapshot.lastUpdatedBy})`
                  : '[params] Used default FTIR parameters',
              ].join('\n'),
            ),
          );
        } catch (error) {
          setVibrationalProcessingError(error instanceof Error ? error.message : 'Processing failed.');
          console.error('FTIR demo reprocessing error:', error);
          setSessionState((prev) =>
            addLog({ ...prev, pendingRecalculation: true }, `[error] FTIR demo reprocessing failed: ${error instanceof Error ? error.message : 'Unknown error'}`),
          );
        } finally { setVibrationalProcessingBusy(false); }
        return;
      }
    }

    setSessionState((prev) =>
      addLog(
        prev,
        `[blocked] No executable ${config.label} dataset is linked to this workspace. No processing result was created.`,
      ),
    );
    } finally {
      if (technique === 'xrd') { xrdExecutionRef.current = null; setXrdExecutingSource(null); }
    }
  };

  const resetParameters = () => {
    const effectiveDatasetId = activeHydrationRunId ?? requestedDatasetId ?? undefined;
    const effectiveProjectId = projectId ?? 'user-uploaded-workspace';
    if (projectId || effectiveDatasetId) {
      resetParameterState(effectiveProjectId, technique, effectiveDatasetId);
    }
    if (technique === 'xrd') {
      setXrdParameters(cloneDefaultXrdParameters());
      setXrdDatasetContext(createDefaultXrdDatasetContext());
    }

    setSessionState((prev) =>
      addLog(
        {
          ...prev,
          parameters: getDefaultParameters(config),
          dirty: true,
          pendingRecalculation: true,
          autoMode: true,
          lastAffectedStepIds: config.pipeline.slice(0, 5).map((step) => step.id),
          pipelineStates: markAffectedSteps(
            prev.pipelineStates,
            config.pipeline.slice(0, 5).map((step) => step.id),
            'active',
            'pending',
          ),
        },
        'Parameters reset to technique defaults.',
      ),
    );
  };

  const savePreset = () => {
    setSessionState((prev) =>
      addLog(
        {
          ...prev,
          presetSavedLabel: makeTimeLabel(),
        },
        'Processing preset saved locally.',
      ),
    );
  };

  const saveSession = () => {
    try {
      const update = computeSaveSessionUpdate({ dirty: sessionState.dirty, pendingRecalculation: sessionState.pendingRecalculation });
      const next = addLog({ ...sessionState, dirty: update.nextDirty, pendingRecalculation: update.nextPendingRecalculation }, update.logMessage);
      persistWorkspaceSettings(sessionStorageKey, next);
      setSessionState(next);
      setWorkspaceSettingsError(null);
      setWorkspaceSaveNotice(technique === 'xrd' ? 'Session settings saved on this browser. Scientific results are unchanged.' : update.logMessage);
    } catch {
      setWorkspaceSaveNotice(null);
      setWorkspaceSettingsError('Session settings could not be saved on this browser. Check browser storage before leaving. Scientific results have not been changed.');
    }
  };

  const updatePaneLayout = (patch: Partial<Omit<PaneLayoutState, 'storageKey'>>) => {
    setPaneLayout((prev) => ({
      ...prev,
      ...patch,
      rightPanelWidth: clampPaneWidth(patch.rightPanelWidth ?? prev.rightPanelWidth),
      lastUpdatedAt: new Date().toISOString(),
    }));
  };

  const setLeftPanelCollapsed = (collapsed: boolean) => {
    setLeftPanelCollapsedState(collapsed);
    updatePaneLayout({ leftPanelCollapsed: collapsed });
  };

  const setPanePreset = (preset: 'balanced' | 'wideGraph' | 'wideControls' | 'focusGraph') => {
    if (preset === 'balanced') {
      updatePaneLayout({
        rightPanelWidth: RIGHT_PANEL_DEFAULT_WIDTH,
        rightPanelCollapsed: false,
        graphFocusMode: false,
      });
      return;
    }

    if (preset === 'wideGraph') {
      updatePaneLayout({
        rightPanelWidth: RIGHT_PANEL_MIN_WIDTH,
        rightPanelCollapsed: false,
        graphFocusMode: false,
      });
      return;
    }

    if (preset === 'wideControls') {
      updatePaneLayout({
        rightPanelWidth: RIGHT_PANEL_MAX_WIDTH,
        rightPanelCollapsed: false,
        graphFocusMode: false,
      });
      return;
    }

    setLeftPanelCollapsed(true);
    updatePaneLayout({
      rightPanelCollapsed: true,
      graphFocusMode: true,
    });
  };

  const restorePaneLayout = () => {
    setLeftPanelCollapsed(false);
    updatePaneLayout({
      rightPanelCollapsed: false,
      graphFocusMode: false,
    });
  };

  const handleExportGraph = async () => {
    if (graphExporting) return;
    if (!hasActiveTechniqueData) {
      setGraphExportNotice({ error: true, message: 'The selected dataset has no available scientific graph to export. Open an available dataset first.' });
      return;
    }
    const chartElement = graphContainerRef.current;
    if (!chartElement) {
      setGraphExportNotice({ error: true, message: 'Open the scientific graph tab before exporting its image.' });
      return;
    }
    if (!chartElement.querySelector('svg.recharts-surface') || chartElement.getBoundingClientRect().width <= 0 || chartElement.getBoundingClientRect().height <= 0) {
      setGraphExportNotice({ error: true, message: 'The graph is not ready to export yet. Wait for the signal to appear, then try again.' });
      return;
    }

    // Determine region context
    let regionContext = 'Survey';
    if (technique === 'xps' && selectedElement) {
      regionContext = selectedElement;
    } else if (technique === 'xrd') {
      regionContext = 'Pattern';
    } else if (technique === 'ftir') {
      regionContext = 'Spectrum';
    } else if (technique === 'raman') {
      regionContext = 'Spectrum';
    }

    // Build identity from available data
    const identity = {
      projectId: usesServerScientificAuthority() ? projectContext?.selectedProjectId ?? undefined : project?.id,
      sampleId: activeSampleIdentity,
      datasetId: isUploadedContext ? activeHydrationRunId ?? undefined : activeDemoDatasetId,
      datasetInstanceId: isUploadedContext ? activeHydrationRunId ?? undefined : undefined,
    };

    const options: GraphExportOptions = {
      technique,
      regionContext,
      identity,
    };

    try {
      setGraphExporting(true);
      setGraphExportNotice({ error: false, message: 'Preparing the current graph image…' });
      const result = await exportGraph(chartElement, options, 'png');
      if (!result.success) throw new Error('Graph export unavailable');
      setGraphExportNotice({ error: false, message: `Graph image downloaded: ${result.filename}` });
    } catch (error) {
      console.error('Export Graph failed:', error);
      setGraphExportNotice({ error: true, message: 'The graph image could not be exported. Keep this workspace open and try the export again. Your scientific data is unchanged.' });
    } finally {
      setGraphExporting(false);
    }
  };

  const runGraphAction = async (actionId: GraphActionId) => {
    setIsGraphActionsOpen(false);

    if (actionId === 'save-view') {
      updatePaneLayout({
        rightPanelWidth: paneLayout.rightPanelWidth,
        rightPanelCollapsed: paneLayout.rightPanelCollapsed,
        graphFocusMode: paneLayout.graphFocusMode,
      });
      return;
    }

    if (actionId === 'focus-graph') {
      setPanePreset('focusGraph');
      return;
    }

    if (actionId === 'export-graph') {
      await handleExportGraph();
      return;
    }

    if (actionId === 'copy-view-link') {
      if (typeof window !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(window.location.href);
      }
      return;
    }

    if (actionId === 'reset-layout') {
      setPanePreset('balanced');
      return;
    }

    if (actionId === 'restore-saved-view') {
      setPaneLayout(loadPaneLayout(paneLayoutStorageKey));
    }
  };

  const startRightPanelResize = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = paneLayout.rightPanelWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = startX - moveEvent.clientX;
      updatePaneLayout({
        rightPanelWidth: startWidth + deltaX,
        rightPanelCollapsed: false,
        graphFocusMode: false,
      });
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  return (
    <div className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background ${technique === 'xps' ? 'xps-workspace' : technique === 'xrd' ? '[&_.uppercase]:normal-case [&_.tracking-wide]:tracking-normal [&_.tracking-wider]:tracking-normal' : ''}`}>
      <header className={technique === 'xps' ? 'flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-white px-3 py-2' : 'flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-white px-3'}>
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap">
          <Link
            to={isQuickMode ? analysisReturnPath : workspacePath}
            className="shrink-0 text-[12px] font-semibold text-text-muted transition-colors hover:text-primary"
            title="Return to Workspace"
          >
            &lsaquo; Workspace
          </Link>
          <span className="shrink-0 text-xs text-border">/</span>
          <span
            className="min-w-0 truncate text-[12px] font-bold text-text-main"
            title={config.title}
          >
            {config.title}
          </span>
          <select
            aria-label="Switch technique workspace"
            value={technique}
            onChange={(event) => {
              const nextTechnique = event.target.value as TechniqueWorkspaceId;
              if (nextTechnique === technique) return;
              navigate(`/workspace/${nextTechnique}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`);
            }}
            className="h-7 min-w-0 max-w-[150px] shrink rounded-[5px] border border-border bg-surface px-2 text-[11px] font-semibold text-text-main outline-none transition-colors hover:border-primary/40 focus:border-primary"
          >
            <option value="xrd">XRD Workspace</option>
            <option value="xps">XPS Workspace</option>
            <option value="ftir">FTIR Workspace</option>
            <option value="raman">Raman Workspace</option>
          </select>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {paneLayout.graphFocusMode && (
            <button
              type="button"
              onClick={restorePaneLayout}
              className="inline-flex h-7 items-center rounded-[5px] border border-primary/30 bg-blue-soft px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Exit focus
            </button>
          )}
          <Link
            to={`/workspace/multi${project ? `?project=${project.id}&mode=demo` : ''}`}
            className="tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-border bg-white text-text-muted transition-colors hover:border-primary/40 hover:bg-blue-soft hover:text-primary"
            data-tip="Compare across techniques"
            aria-label="Compare across techniques"
          >
            <Layers size={14} />
          </Link>
          <button
            type="button"
            onClick={reprocess}
            disabled={technique === 'xrd' ? Boolean(xrdPreflightReason) || Boolean(xrdExecutingSource) : technique === 'xps' && (!hasActiveTechniqueData || vibrationalProcessingBusy)}
            aria-describedby={xrdPreflightReason ? 'xrd-processing-preflight' : undefined}
            className={`tip inline-flex ${technique === 'xrd' ? 'h-8 gap-1 border-primary bg-primary px-3 text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50' : 'h-7 w-7 border-border bg-white text-text-muted hover:border-primary/40 hover:bg-blue-soft hover:text-primary'} items-center justify-center rounded-[5px] border transition-colors ${technique === 'xps' && !hasActiveTechniqueData ? 'opacity-50 cursor-not-allowed' : ''}`}
            data-tip={xpsRegionViewActive ? 'Fit region (unavailable)' : technique === 'xps' && String(sessionState.parameters.regionSelection ?? 'Survey') === 'Survey' ? 'Screen Survey Peaks' : config.reprocessLabel}
            aria-label={xpsRegionViewActive ? 'Fit region' : technique === 'xps' && String(sessionState.parameters.regionSelection ?? 'Survey') === 'Survey' ? 'Screen Survey Peaks' : config.reprocessLabel}
          >
            <Play size={13} />{technique === 'xrd' && <span className="ml-1 text-xs font-semibold">Run</span>}
          </button>
          <button
            type="button"
            onClick={() => setIsUploadModalOpen(true)}
            className="tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-border bg-white text-text-muted transition-colors hover:border-primary/40 hover:bg-blue-soft hover:text-primary"
            data-tip="Upload file"
            aria-label="Upload file"
          >
            <Upload size={13} />
          </button>
          <button
            type="button"
            onClick={saveSession}
            className={`tip inline-flex h-7 w-7 items-center justify-center rounded-[5px] transition-colors ${technique === 'xrd' ? 'border border-border bg-white text-text-muted hover:bg-blue-soft hover:text-primary' : 'bg-primary text-white hover:bg-primary/90'}`}
            data-tip="Save session settings on this browser; scientific results are unchanged"
            aria-label="Save session"
          >
            <Save size={13} />
          </button>
        </div>
      </header>

      {blocksDemoProject && (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-bold">Demo project requires Demo Mode.</span>
              <span className="ml-1">User Workspace will not auto-load the preloaded project after Google sign-in.</span>
            </div>
            <Link
              to={`/workspace/${technique}?project=${requestedProjectId}&mode=demo`}
              onClick={() => setWorkspaceMode('demo')}
              className="inline-flex h-8 items-center rounded-md border border-amber-300 bg-white px-3 text-xs font-bold text-amber-800 hover:bg-amber-100"
            >
              Open in Demo Mode
            </Link>
          </div>
        </div>
      )}

      {localSession.error && <div role="alert" className="p-3">{localSession.error} <Link to="/analysis">Retry from local catalog</Link></div>}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <TechniqueEvidenceRail
          config={config}
          dataset={{
            fileName: datasetLabel,
            sessionId: quickAnalysisSession?.analysisId || querySessionId || evidenceSource?.datasetId || getTraceId(project, technique),
            source: runtimeContext.sourceMode,
            parseState: datasetStatus,
            processingState: usesServerScientificAuthority() ? processingStateLabel : quickAnalysisSession ? displayProcessingDescription(quickAnalysisSession.processingState) : processingStateLabel,
            projectAttachment: usesServerScientificAuthority() ? projectContext?.selectedProject?.title ?? 'No project selected' : project ? project.title : 'Not attached',
            lifecycleState: usesServerScientificAuthority() ? processingStateLabel : quickAnalysisSession ? getStatusLabel(quickAnalysisSession.status) : quickStatusLabel || processingStateLabel,
            permissionState: getRuntimeBadgeLabel(runtimeContext, 'permission'),
            saveState: saveStateLabel,
            nextIntent,
          }}
          pipelineStates={sessionState.pipelineStates}
          xrdStages={technique === 'xrd' ? xrdStageProjection.stages : undefined}
          autoMode={sessionState.autoMode}
          onToggleAutoMode={toggleAutoMode}
          onSaveSession={saveSession}
          attachProjectPath="/workspace"
          agentPath={technique === 'xrd' && workspaceSourceUnavailable ? '' : agentPath}
          notebookPath={notebookPath}
          reportPath={reportPath}
          exportPath={analysisReturnPath}
          multiTechPath={`/workspace/multi${project ? `?project=${project.id}&mode=demo` : ''}`}
          collapsed={paneLayout.graphFocusMode || leftPanelCollapsed}
          onExpand={() => {
            setLeftPanelCollapsed(false);
            if (paneLayout.graphFocusMode) restorePaneLayout();
          }}
          onCollapse={() => setLeftPanelCollapsed(true)}
          onStepClick={handleStepClick}
          selectedStepId={technique === 'xrd' ? selectedStepId ?? 'calibration' : selectedStepId}
          contextRows={contextRows}
          extraMetadata={technique === 'xrd' ? [
            { label: 'Project', value: inspectedSourceProjectId ? <Link className="text-primary underline" to={`/project/${encodeURIComponent(inspectedSourceProjectId)}${usesServerScientificAuthority() ? '' : '?mode=demo'}`}>{inspectedSourceProjectTitle}</Link> : 'No verified project association' },
            { label: 'Source', value: workspaceSourceUnavailable ? 'Unavailable' : isUploadedContext ? 'Imported source' : resolvedWorkspaceDataset?.processingState.imported ? 'Imported local dataset' : 'Demo example' },
            { label: 'Points', value: inspectedSourcePoints?.length ?? 'Unavailable' },
            { label: 'Provenance', value: <details className="text-xs"><summary className="cursor-pointer font-medium">Identity and import details</summary>
                        <dl className="mt-2 space-y-2"><div><dt>Original axes and units</dt><dd><>{resolvedWorkspaceDataset?.xLabel ?? activeUploadedRun?.xAxisLabel ?? 'Not recorded'}<br/>{resolvedWorkspaceDataset?.yLabel ?? activeUploadedRun?.yAxisLabel ?? 'Not recorded'}</></dd></div><div><dt>Original coordinate range</dt><dd>{inspectedSourcePoints?.length ? `${inspectedSourcePoints.reduce((value, point) => Math.min(value, point.x), Infinity)} to ${inspectedSourcePoints.reduce((value, point) => Math.max(value, point.x), -Infinity)}` : 'Unavailable'}</dd></div><div><dt>Dataset</dt><dd className="break-all">{workspaceSourceUnavailable ? 'Unavailable' : activeHydrationRunId ?? resolvedWorkspaceDataset?.id ?? 'Not selected'}</dd></div><div><dt>Original filename</dt><dd className="break-words">{isUploadedContext ? activeUploadedRun?.fileName ?? 'Unavailable' : resolvedWorkspaceDataset?.fileName ?? 'Unavailable'}</dd></div><div><dt>Recorded import/acquisition date</dt><dd>{activeUploadedRun?.createdAt ?? resolvedWorkspaceDataset?.metadata.date ?? 'Not recorded'}</dd></div><div><dt>Source-byte SHA-256</dt><dd className="break-all">{activeUploadedRun?.datasetSha256 ?? (isUploadedContext ? 'Not recorded' : 'Not retained for this Demo source')}</dd></div><div><dt>Original sample</dt><dd>{activeUploadedRun?.sampleIdentity ?? resolvedWorkspaceDataset?.sampleName ?? 'Not recorded'}</dd></div><div><dt>Operator</dt><dd>{resolvedWorkspaceDataset?.metadata.operator ?? 'Not recorded'}</dd></div><div><dt>Source notes</dt><dd>{resolvedWorkspaceDataset?.metadata.notes ?? 'Not recorded'}</dd></div></dl>
                      </details> },
            { label: 'Association', value: <section aria-label="Spectrum project insertion" className="space-y-2"><span title="No canonical insertion or move operation is implemented; Dataset ownership is unchanged.">Project insertion unavailable</span>{localAssociationPath && <><Link className="block font-medium text-primary underline" to={localAssociationPath}>Associate local session</Link><span className="block text-text-muted">Session only; does not insert or move the spectrum.</span></>}</section> },
          ] : undefined}
          onInspectSource={technique === 'xrd' ? () => handleStepClick('calibration') : undefined}

        />
        <style>{`
          .xps-workspace .uppercase { text-transform: none; letter-spacing: normal; }
          .workspace-center-panel { min-width: min(${technique === 'xrd' ? 400 : CENTER_PANEL_MIN_WIDTH}px, 30%); }
          @container (max-width: 520px) {
            .xps-plot-toolbar, .xrd-plot-toolbar { flex-wrap: wrap; height: auto; padding-top: 4px; padding-bottom: 4px; }
            .xps-plot-tabs, .xrd-plot-tabs { flex-basis: 100%; min-height: 30px; }
            .xps-plot-tools, .xrd-plot-tools { flex-wrap: wrap; margin-left: auto; }
          }
          @container (max-width: 350px) {
            .xps-plot-tabs { flex-wrap: wrap; white-space: normal; overflow: visible; }
          }
          .workspace-right-panel { width: ${paneLayout.rightPanelWidth}px; min-width: min(${RIGHT_PANEL_MIN_WIDTH}px, 45%); max-width: min(${RIGHT_PANEL_MAX_WIDTH}px, 45%); }
        `}</style>
        <main
          style={technique === 'xps' || technique === 'xrd' ? { containerType: 'inline-size' } : undefined}
          className={`workspace-center-panel min-w-0 flex-1 ${technique === 'xps' ? 'overflow-y-auto' : 'overflow-hidden'} bg-background p-2 transition-[width] duration-150 flex flex-col gap-2`}
        >
          {technique === 'xrd' && <label className="flex min-w-0 shrink-0 items-center gap-2 px-1 text-xs font-medium">
            View
            <select aria-label="XRD source or saved result" className="h-8 min-w-0 flex-1 rounded border border-border bg-surface px-2 text-xs"
              value={currentXrdPipeline?.processingRunId ?? xrdSelectionKey}
              onChange={event => {
                const next = new URLSearchParams(searchParams);
                next.delete('run'); next.delete('runId'); next.delete('canonicalRun'); next.delete('reproduce');
                if (event.target.value) next.set(usesServerScientificAuthority() ? 'canonicalRun' : 'run', event.target.value);
                setXrdPipelineResult(null); setXrdSelectedFeature(null); setXrdReferenceSelection(null);
                setActiveRightTab(event.target.value ? 'Evidence' : 'Parameters');
                navigate(`?${next.toString()}`);
              }}>
              <option value="">Raw source</option>
              {xrdSelectedRunUnavailable && <option value={xrdSelectionKey} disabled>Result unavailable</option>}
              {xrdSavedRuns.map(run => <option key={run.id} value={run.id}>Saved result: {run.timestamp || 'Time not recorded'} · {run.id}</option>)}
            </select>
          </label>}
          {technique === 'xrd' && (xrdStageProjection.draftChanged || (sessionState.storageKey === sessionStorageKey && sessionState.pendingRecalculation)) && <p role="status" aria-label="XRD draft state" className="shrink-0 px-2 text-xs text-amber-950">Draft: Pending recalculation. {xrdRawView ? 'No processing result selected.' : 'The displayed Result and its recorded parameters are unchanged.'}</p>}
          {technique === 'xrd' && (xrdLocalCatalog.error || currentServerXrdCatalog?.error) && <p role="alert" className="shrink-0 px-2 text-xs text-amber-950">{xrdLocalCatalog.error || currentServerXrdCatalog?.error}</p>}
          {xrdSelectedRunUnavailable && <p role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">The selected result is unavailable for this dataset and project. No replacement result is displayed.</p>}
          {xrdPreflightReason && <p id="xrd-processing-preflight" role="status" aria-label="XRD processing availability" className="shrink-0 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            {xrdPreflightReason}
          </p>}
          {(workspaceSettingsError || paneLayoutError) && <div role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">{workspaceSettingsError || paneLayoutError}</div>}
          {workspaceSaveNotice && !workspaceSettingsError && <div role="status" className="shrink-0 rounded border border-border px-3 py-2 text-xs">{workspaceSaveNotice}</div>}
          {graphExportNotice && <div role={graphExportNotice.error ? 'alert' : 'status'} className="shrink-0 rounded border border-border px-3 py-2 text-xs">{graphExportNotice.message}</div>}
          {xpsInspectionInputError && <div role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">Regional inspection unavailable: {xpsInspectionInputError}</div>}
          {technique === 'xps' && xpsRegionalError && !xpsRegionViewActive && <div role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">{xpsRegionalError}</div>}
          {vibrationalProcessingError && <div role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            {vibrationalProcessingError} No new processing result was saved. Any displayed saved result is from the previous successful run.
          </div>}
          {workspaceSourceUnavailable && <p role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            Dataset unavailable. The requested project, dataset or saved run does not match an available source for this technique. No substitute source is displayed.
          </p>}
          {technique !== 'xrd' && !workspaceSourceUnavailable && displayedParameterRows.length > 0 && <details className="shrink-0 px-2 text-[11px] text-text-muted">
            <summary className="cursor-pointer focus-visible:outline focus-visible:outline-primary">Parameters recorded for displayed data</summary>
            <p>Parameter edits remain pending until processing succeeds. Recorded parameters do not establish scientific validation. Older saved records may include requested controls without complete execution metadata.</p>
            <dl className="grid max-h-40 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 overflow-auto py-1">
              {displayedParameterRows.map(row => <React.Fragment key={row.label}><dt>{row.label}</dt><dd className="break-words font-mono text-text-main">{row.value}</dd></React.Fragment>)}
            </dl>
          </details>}
          {!isUploadedContext && resolvedWorkspaceDataset && technique !== 'xrd' && <p className="shrink-0 break-words px-2 text-[11px] text-text-muted">
            Source: {resolvedWorkspaceDataset.processingState.imported ? 'Imported local dataset' : 'Demo dataset'} · {projectId} / {resolvedWorkspaceDataset.id}. Raw source: {resolvedWorkspaceDataset.dataPoints.length} points; {resolvedWorkspaceDataset.xLabel}; {resolvedWorkspaceDataset.yLabel}.
            {evidenceSource?.datasetId && evidenceSource.datasetId !== resolvedWorkspaceDataset.id && <> Project context reference: {evidenceSource.datasetId}; separate from this selected dataset.</>}
          </p>}
          {technique === 'xps' && demoXpsResult && <p role="status" className="shrink-0 px-2 text-[11px] text-text-muted">
            No binding-energy calibration or charge correction applied. Last successful survey: {demoXpsResult.effectiveBackgroundMethod} background; moving-average window {demoXpsResult.parametersUsed.smoothingWindowSize} (1 = none).
            {' '}Selected background: {String(sessionState.parameters.backgroundMethod)}.
            {' '}{vibrationalProcessingError ? 'Selected execution failed; previous result retained.' : sessionState.pendingRecalculation ? 'Selected parameters pending recalculation; previous result retained.' : 'Selected processing parameters applied.'}
            {' '}Computed candidates, not fitted peaks or validated elements/chemical states. Widths are interpolated half-height estimates; truncated widths, integrated areas and assignment confidence are unavailable.
          </p>}
          {demoFtirResult && <p className="shrink-0 px-2 text-[11px] text-text-muted">
            Source: {demoFtirResult.parametersUsed.sourceSignalRepresentation} ({demoFtirResult.parametersUsed.sourceIntensityUnit}), unchanged.
            {' '}Processing: {demoFtirResult.parametersUsed.signalTransformation}; output: {demoFtirResult.parametersUsed.processedIntensityUnit}.
          </p>}
          {(demoFtirResult || demoRamanResult) && <p role="status" className="shrink-0 px-2 text-[11px] text-text-muted">
            Last successful result: baseline {(demoFtirResult ?? demoRamanResult)?.parametersUsed.baselineMethod}.
            {' '}Selected baseline: {String(sessionState.parameters.baselineMethod ?? 'Not selected')}.
            {' '}{vibrationalProcessingError ? 'Selected execution failed; the previous result is retained.' : sessionState.pendingRecalculation ? 'Selected parameters are pending recalculation; the previous result is retained.' : 'Selected processing parameters have been applied.'}
          </p>}
          {(demoFtirResult || demoRamanResult) && <p className="shrink-0 px-2 text-[11px] text-text-muted">
            Computed detections, not fitted or validated identities. FWHM estimates use the processed trace; truncated widths and integrated areas are unavailable. Candidate scores are heuristic matching scores.
          </p>}
          {xrdProcessingError && <div role="alert" className="shrink-0 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            {xrdProcessingError} No new processing result was acknowledged for this view. The previous successful result or raw source remains displayed.
          </div>}
          {usesServerScientificAuthority() && isUploadedContext && <div role={serverSaveState === 'failed' || serverSaveState === 'completion-unknown' ? 'alert' : 'status'} className="shrink-0 border rounded px-3 py-2 text-xs">
            {serverSaveState === 'completion-unknown' ? 'Save acknowledgement unknown. Reload to reconcile the authoritative Result.' : serverSaveState === 'failed' ? 'Result save was rejected. Reprocess to retry saving.' : serverSaveState === 'processing-failed' ? 'Processing failed. No new result was saved.' : serverSaveState === 'saving' ? 'Processing locally / saving to project…' : xrdRawView ? 'Raw source; no processing result selected.' : serverSaveState === 'saved' ? 'Saved to project — canonical server result' : 'Source uploaded to project; no saved processing result yet.'}
          </div>}
          {isReproduceSession && (
            <div className="shrink-0 flex items-center justify-between rounded border border-blue-200 bg-blue-50 px-3 py-2 shadow-sm">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
                </span>
                <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Reproduction draft</span>
                <span className="text-[11px] text-blue-900 font-medium">Review the recorded context and parameters, then use the explicit Run control. Navigation has not executed processing.</span>
              </div>
              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-800 uppercase tracking-wide">Audit View</span>
            </div>
          )}
          <section aria-label={technique === 'xps' ? 'Scientific plot and results' : undefined} tabIndex={technique === 'xps' ? 0 : undefined}
            className={`flex flex-1 min-h-0 flex-col ${technique === 'xps' ? 'overflow-y-auto' : 'overflow-hidden'} rounded border border-border bg-surface`}>
            <div className={`flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-hover/40 px-2 ${technique === 'xps' ? 'xps-plot-toolbar sticky top-0 z-10' : technique === 'xrd' ? 'xrd-plot-toolbar' : ''}`}>
              <div aria-label="Scientific result views" tabIndex={0}
                className={`flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap pr-1 ${technique === 'xps' ? 'xps-plot-tabs' : technique === 'xrd' ? 'xrd-plot-tabs' : ''}`}>
                {config.centerTabs.map((tab) => {
                  const tabLabel = technique === 'xps' ? tab.id === 'element-analysis' ? 'Regional preview' : tab.id === 'peak-list' ? 'Peak list' : 'Survey spectrum' : getCompactCenterTabLabel(tab.label);
                  if (tab.disabled) {
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        disabled
                        title={tab.tooltip || tab.label}
                        className="shrink-0 rounded px-1.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 opacity-60 cursor-not-allowed border border-dashed border-slate-300"
                      >
                        {tabLabel}
                      </button>
                    );
                  }
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      title={technique === 'xps' && tab.id === 'element-analysis' ? 'Survey-derived regional preview; not validated fitting or chemical-state determination' : tab.label}
                      onClick={() => { setActiveCenterTab(tab.id); if (technique === 'xrd' && tab.id === 'match') handleStepClick('match'); }}
                      className={`shrink-0 rounded px-1.5 py-1 ${technique === 'xrd' ? 'text-xs font-medium' : 'text-[10px] font-bold uppercase tracking-wide'} transition-colors ${activeCenterTab === tab.id
                        ? 'bg-primary text-white'
                        : 'text-text-muted hover:bg-white hover:text-text-main'
                        }`}
                    >
                      {tabLabel}
                    </button>
                  );
                })}
              </div>

              <div className={`flex shrink-0 items-center gap-1 whitespace-nowrap ${technique === 'xps' ? 'xps-plot-tools' : technique === 'xrd' ? 'xrd-plot-tools' : ''}`}>
                {GRAPH_TOOLS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    title={id === 'pan' ? 'Focus the graph, then use the arrow keys to pan' : id === 'zoom' ? 'Zoom in; use minus to zoom out' : id === 'select' && technique === 'xps' ? 'Select a candidate marker or Peak List row; measurements remain unchanged' : id === 'select' && technique !== 'ftir' ? 'Manual band selection is available in FTIR only' : label}
                    aria-label={label}
                    disabled={(!xpsRegionViewActive && activeCenterTab !== config.centerTabs[0].id && !(technique === 'xrd' && activeCenterTab === 'match')) || (technique === 'xrd' && workspaceSourceUnavailable) || (id === 'select' && technique !== 'ftir' && technique !== 'xps')}
                    onClick={() => {
                      setActiveGraphTool(id);
                      graphContainerRef.current?.querySelector<HTMLElement>('.graph-container')?.focus();
                      if (id === 'zoom' || id === 'reset' || id === 'fit') {
                        setGraphViewportCommand({ sequence: ++graphViewportSequence.current, action: id === 'zoom' ? 'zoomIn' : 'reset', sourceKey: `${technique}:${activeHydrationRunId ?? activeDemoDatasetId}` });
                      }
                    }}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded border transition-colors ${activeGraphTool === id
                      ? 'border-primary bg-blue-50 text-primary'
                      : 'border-border bg-white text-text-muted hover:border-primary/40 hover:text-primary'
                      }`}
                  >
                    <Icon size={13} />
                  </button>
                ))}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsGraphActionsOpen((open) => !open)}
                    className="inline-flex h-6 items-center gap-1 rounded border border-border bg-white px-2 text-[9px] font-bold text-text-main transition-colors hover:border-primary/40 hover:text-primary"
                    aria-haspopup="menu"
                    {...{ 'aria-expanded': isGraphActionsOpen ? 'true' : 'false' }}
                  >
                    Actions <ChevronDown size={11} />
                  </button>

                  {isGraphActionsOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-7 z-30 w-44 overflow-hidden rounded-md border border-border bg-white py-1 shadow-lg shadow-slate-900/10"
                    >
                      {GRAPH_ACTIONS.map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          role="menuitem"
                          onClick={() => runGraphAction(id)}
                          className="flex h-8 w-full items-center gap-2 px-2.5 text-left text-[11px] font-semibold text-text-main transition-colors hover:bg-surface-hover hover:text-primary"
                        >
                          <Icon size={13} className="shrink-0" />
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {technique === 'xps' && activeCenterTab === 'element-analysis' ? (
              selectedElement ? (
                <div className="min-h-0 flex-1 overflow-y-auto" ref={graphContainerRef}>
                <XpsElementAnalysisPanel
                  element={selectedElement}
                  spectrumPoints={xpsSpectrumPoints}
                  features={xpsScientificFeatures}
                  intensityLabel={graphData?.yLabel ?? 'Intensity unit unavailable'}
                  spectrumLabel={xpsSpectrumLabel}
                  sourceLabel={datasetLabel}
                  elements={availableXpsElements}
                  selectedPeakPosition={xpsSelectedPosition}
                  onPeakSelect={selectXpsPeak}
                  onElementSelect={handleElementSelect}
                  viewportCommand={graphViewportCommand}
                  processingError={xpsRegionalError}
                  onBackToSurvey={handleBackToSurvey}
                />
                </div>
              ) : (
                <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center p-8 text-center">
                  <p className="text-sm font-bold text-text-main">No element selected</p>
                  <p className="mt-1 max-w-sm text-xs text-text-muted">
                    Select an element reference window in Survey spectrum to inspect a crop of the same source. No fitted components or chemical states are established.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveCenterTab(config.centerTabs[0].id)}
                    className="mt-4 inline-flex items-center rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text-main hover:bg-surface-hover"
                  >
                    Go to Survey
                  </button>
                </div>
              )
            ) : (activeCenterTab === config.centerTabs[0].id || (technique === 'xrd' && activeCenterTab === 'match')) && graphData && hasActiveTechniqueData ? (
              <div className={`flex-1 p-2 flex flex-col ${technique === 'xps' || (technique === 'xrd' && activeCenterTab === 'match') ? 'min-h-0 overflow-y-auto' : technique === 'xrd' ? 'min-h-0' : 'min-h-[420px]'}`}>
                {technique === 'xps' && availableXpsElements.length > 0 && (
                  <div className="mb-2 flex flex-col gap-1.5">
                    <label className="flex flex-wrap items-center gap-2 text-xs">Inspect element window
                      <select aria-label="Inspect element window" value="" onChange={event => handleElementSelect(event.target.value)} className="min-w-0 max-w-full rounded border border-border bg-surface px-2 py-1.5">
                        <option value="">Choose reference window</option>
                        {availableXpsElements.map(element => <option key={element} value={element}>{getElementRegionWindow(element)?.label}</option>)}
                      </select>
                    </label>
                    <p className="text-xs text-text-muted">Inspect a marker by pointer or Tab and Enter; Escape clears selection. Peak list contains every recorded candidate.</p>
                    <div className="flex flex-wrap items-center gap-1.5 rounded border border-border bg-surface-hover/30 px-2 py-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                        Candidate reference windows
                      </span>
                      {detectedXpsElements.map((element) => (
                        <button
                          key={element}
                          type="button"
                          onClick={() => handleElementSelect(element)}
                          className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-text-main transition-colors hover:border-primary hover:bg-primary/10"
                          title={`Open ${element} survey-derived regional preview; no validated fitting or chemical-state determination`}
                        >
                          {element}
                        </button>
                      ))}
                      <span className="ml-auto text-[10px] italic text-text-muted">
                        Reference-window proximity is not elemental confirmation
                      </span>
                    </div>
                    {/* C3-2: Regional discoverability - contextual helper */}
                    <div className="rounded border border-amber-200 bg-amber-50/50 px-2.5 py-1.5 text-[10px] text-amber-800">
                      <span className="font-semibold">Survey = elemental screening.</span>{' '}
                      Regional inspection crops this spectrum and reuses recorded candidates unchanged. Component fitting and chemical-state interpretation are unavailable.
                    </div>
                  </div>
                )}

                {technique === 'ftir' && (
                  <div className="mb-2 flex flex-wrap items-center gap-2 rounded border border-red-100 bg-red-50/50 px-2.5 py-1.5 dark:border-red-950/20 dark:bg-red-950/5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                      Manual Marker Draft
                    </span>
                    <span className="text-[11px] text-text-muted">
                      {activeGraphTool === 'select'
                        ? 'Click to edit draft markers. Saved scientific results remain unchanged.'
                        : '💡 Select the pointer tool (Pointer icon) above to edit peaks.'}
                    </span>

                    <div className="ml-auto flex items-center gap-1.5">
                      {ftirPeakConfig.isManual && (
                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9.5px] font-bold text-red-800 uppercase tracking-wide dark:bg-red-900/25 dark:text-red-300">
                          {ftirPeakConfig.peaks.length} draft markers
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setFtirPeakConfig({
                            isManual: true,
                            peaks: []
                          });
                          setSessionState((prev) =>
                            addLog(prev, '[peaks] Cleared all manual peaks'),
                          );
                        }}
                        className="rounded border border-red-200 bg-white px-2 py-0.5 text-[10px] font-bold text-red-700 transition-colors hover:bg-red-50"
                        title="Clear all manual peaks"
                      >
                        Clear Peaks
                      </button>

                      {ftirPeakConfig.isManual && (
                        <button
                          type="button"
                          onClick={() => {
                            setFtirPeakConfig({
                              isManual: false,
                              peaks: []
                            });
                            setSessionState((prev) =>
                              addLog(prev, '[peaks] Reset to automatically detected peaks'),
                            );
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 transition-colors hover:bg-slate-50"
                          title="Reset to automatically detected peaks"
                        >
                          Reset to Auto
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className={technique === 'xrd' && activeCenterTab === 'match' ? 'h-[340px] min-h-[300px] shrink-0' : 'flex-1 min-h-0'} ref={graphContainerRef}>
                  <React.Suspense fallback={<div className="h-full min-h-[240px] animate-pulse rounded bg-slate-100" />}>
                    <Graph
                      key={`${technique}:${activeHydrationRunId ?? activeDemoDatasetId}`}
                      viewportCommand={graphViewportCommand?.sourceKey === `${technique}:${activeHydrationRunId ?? activeDemoDatasetId}` ? graphViewportCommand : null}
                      type={technique}
                      height="100%"
                      externalData={graphData.data}
                      peakMarkers={technique === 'xps' ? xpsInspectionMarkers : technique === 'xrd' ? [...xrdInspectionMarkers,...xrdReferenceMarkers(xrdReference?.id ?? '',xrdReference?.index ?? null)] : mappedPeakMarkers}
                      showReferencePeaks={technique !== 'xrd' || xrdInspectionMarkers.length > 0 || Boolean(xrdReference)}
                      selectedPeakPosition={technique === 'xps' ? xpsSelectedPosition : technique === 'xrd' ? xrdInspectedFeature?.position ?? null : undefined}
                      onPeakSelect={technique === 'xps' ? selectXpsPeak : technique === 'xrd' && xrdInspectionFeatures.length > 0 ? selectXrdPeak : undefined}
                      xAxisLabel={graphData.xLabel}
                      yAxisLabel={graphData.yLabel}
                      primarySeriesLabel={technique === 'xps' ? xpsSpectrumLabel : hasCurrentComputedResult ? 'Processed data' : hasCurrentSavedResult ? 'Saved processed data' : xrdRawView ? 'Raw source data' : isUploadedContext ? 'Selected source/result' : 'Raw source data'}
                      showBackground={false}
                      showCalculated={false}
                      showResidual={false}
                      onChartClick={handleChartClick}
                      isLoading={technique === 'xrd' && xrdBackendLoading}
                    />
                  </React.Suspense>
                </div>
                {technique === 'xrd' && activeCenterTab === 'match' && <XrdMatchInspection key={xrdInspectionScope} run={savedDemoXrdRun}
                  runId={currentXrdPipeline?.processingRunId ?? savedDemoXrdRun?.id} result={currentXrdPipeline?.result}
                  parameters={currentXrdPipeline ? {...currentXrdPipeline.parameters} : undefined}
                  datasetId={currentXrdPipeline?.datasetId ?? resolvedWorkspaceDataset?.id ?? activeHydrationRunId ?? ''}
                  sourceUnavailable={workspaceSourceUnavailable} pending={sessionState.pendingRecalculation}
                  referenceId={xrdReference?.id ?? ''} onReferenceChange={selectXrdReference}
                  selectedFeature={xrdInspectedFeature} selectedReferenceIndex={xrdReference?.index ?? null} onSelectReference={selectXrdReferenceReflection}/>}
              </div>
            ) : activeCenterTab === config.centerTabs[0].id ? (
              <div className="flex-1 min-h-[420px] bg-background/25 p-8 flex flex-col justify-center overflow-y-auto">
                <div className="mx-auto w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                  {/* Left Column: Standardized Empty State (5 cols) */}
                  <div className="md:col-span-5 text-left">
                    {isUploadedContext ? (
                      evidenceSnapshot?.activeDataset ? (
                        <EmptyStateCard
                          type="generic"
                          title="Graph data unavailable"
                          description="The uploaded evidence snapshot loaded, but it does not include graph points for this technique."
                          actionText="Open Workspace Hub"
                          onAction={() => { window.location.href = workspacePath; }}
                          className="border-0 bg-transparent p-0"
                        />
                      ) : (
                        <EmptyStateCard
                          type="missing_evidence"
                          title="Uploaded evidence not found"
                          description="The requested session/upload pair was not found in local browser storage. Re-upload the evidence or open a saved user-uploaded session."
                          actionText="Open Workspace Hub"
                          onAction={() => { window.location.href = workspacePath; }}
                          className="border-0 bg-transparent p-0"
                        />
                      )
                    ) : (
                      <EmptyStateCard
                        type="missing_evidence"
                        title={project || projectContext?.selectedProject ? `No project-linked ${config.label} dataset` : "No Active Dataset"}
                        description={project || projectContext?.selectedProject
                          ? `${config.label} evidence is not available for the selected project. The route remains project-linked and records the evidence gap instead of loading an unrelated dataset.`
                          : `Open this workspace from a project or attach a dataset to begin ${config.label} processing.`
                        }
                        actionText="Open Workspace Hub"
                        onAction={() => { window.location.href = workspacePath; }}
                        className="border-0 bg-transparent p-0"
                      />
                    )}
                  </div>

                  {/* Divider line for md and larger */}
                  <div className="hidden md:block col-span-1 h-32 border-r border-border justify-self-center" />

                  {/* Right Column: Upload Area (6 cols) */}
                  <div className="md:col-span-6 space-y-3">
                    <div className="text-left">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Ingest raw signals</span>
                      <h3 className="text-sm font-bold text-text-main mt-0.5 font-mono">UPLOAD RAW {technique.toUpperCase()} DATA FILE</h3>
                    </div>
                    <RawFileUpload
                      technique={technique}
                      projectId={projectId}
                      onUploadSuccess={handleUploadSuccess}
                    />
                    {/* DATA-R1B-2: canonical ingest state feedback */}
                    {uploadHydrationState === 'LOADING' && (
                      <div className="mt-2 text-xs text-text-muted text-center">
                        Committing dataset to canonical storage…
                      </div>
                    )}
                    {uploadHydrationState === 'UNAVAILABLE' && (
                      <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50/60 px-3 py-2 text-[11px] text-amber-800 leading-snug">
                        <span className="font-semibold">Dataset unavailable: </span>
                        The referenced upload has no available canonical record, so processing stays disabled. No substitute dataset is used.
                      </div>
                    )}
                    {uploadHydrationState === 'ERROR' && uploadHydrationError && (
                      <div className="mt-2 rounded-lg border border-red-200 bg-red-50/50 px-3 py-2 text-[11px] text-red-700 leading-snug">
                        <span className="font-semibold">Storage error: </span>{uploadHydrationError}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto p-2">
                {(technique === 'xrd' && activeCenterTab === 'peaks') || (technique === 'ftir' && activeCenterTab === 'band-list') || (technique === 'xps' && activeCenterTab === 'peak-list') || (technique === 'raman' && activeCenterTab === 'peak-list') ? (
                  <div className="overflow-hidden rounded border border-border bg-background">
                    {technique !== 'xrd' && <p className="px-3 py-2 text-[11px] text-text-muted">{evidencePresentation.rowsTitle}. Candidate scores do not establish scientific validation.</p>}
                    {technique === 'xps' && <p className="px-3 pb-2 text-[11px] text-text-muted">Intensity: {graphData?.yLabel ?? 'unit unavailable'}. Display rounding is not measurement uncertainty.</p>}
                    {technique === 'xrd' ? <XrdScientificDataInspection key={xrdInspectionScope}
                      datasetId={isUploadedContext ? activeHydrationRunId ?? '' : resolvedWorkspaceDataset?.id ?? ''}
                      sourceName={isUploadedContext ? activeUploadedRun?.fileName ?? 'Source unavailable' : resolvedWorkspaceDataset?.fileName ?? 'Source unavailable'}
                      rawPoints={workspaceSourceUnavailable ? undefined : isUploadedContext
                        ? uploadHydrationState === 'AVAILABLE' && canonicalOwnerIdRef.current === activeHydrationRunId ? canonicalRawPoints ?? undefined : undefined
                        : resolvedWorkspaceDataset?.dataPoints}
                      recordedRun={!workspaceSourceUnavailable ? displayedXrdRecordedRun : null}
                      selectedFeature={xrdInspectedFeature}>
                      <p className="px-3 py-2 text-[11px] text-text-muted">{evidencePresentation.rowsTitle}. Candidate scores do not establish scientific validation.</p>
                      <p className="px-3 pb-2 text-[11px] text-text-muted">Intensity in a.u. Width is the recorded processed half-height breadth in degrees 2θ; overlap, baseline and smoothing affect it. Missing crossings and minimum-floor widths are unavailable as FWHM; inspect the selected feature for its retained recorded value. Display rounding is not uncertainty. Area and measurement uncertainty are unavailable.</p>
                      {displayedScientificFeatures.length === 0 ? <p className="px-3 py-4 text-[11px] text-text-muted">{evidencePresentation.emptyMessage}</p> : <ScientificFeatureTable
                        features={xrdDisplayedFeatures} technique="xrd" selectedFeatureId={xrdInspectedFeature?.id ?? null}
                        onSelectFeature={xrdInspectionFeatures.length > 0 ? feature => selectXrdFeature(feature.id ?? null) : undefined} className="p-2" />}
                    </XrdScientificDataInspection> : displayedScientificFeatures.length === 0 ? <p className="px-3 py-4 text-[11px] text-text-muted">{evidencePresentation.emptyMessage}</p> : <ScientificFeatureTable
                      features={technique === 'ftir' ? ftirScientificFeatures : technique === 'xps' ? xpsScientificFeatures : ramanScientificFeatures}
                      technique={technique as ScientificTechnique}
                      selectedPosition={technique === 'xps' ? xpsSelectedPosition : undefined}
                      onSelectFeature={technique === 'xps' ? feature => selectXpsPeak(feature.position!) : undefined}
                      className="p-2"
                    />}
                  </div>
                ) : technique === 'xrd' && activeCenterTab === 'match' ? (
                  <XrdMatchInspection key={xrdInspectionScope} run={savedDemoXrdRun}
                    runId={currentXrdPipeline?.processingRunId ?? savedDemoXrdRun?.id}
                    result={currentXrdPipeline?.result} parameters={currentXrdPipeline ? {...currentXrdPipeline.parameters} : undefined}
                    datasetId={currentXrdPipeline?.datasetId ?? resolvedWorkspaceDataset?.id ?? activeHydrationRunId ?? ''}
                    sourceUnavailable={workspaceSourceUnavailable} pending={sessionState.pendingRecalculation} />
                ) : (
                <div className="overflow-hidden rounded border border-border bg-background">
                  <table className="w-full text-left">
                    <thead className="bg-surface-hover text-[10px] uppercase tracking-wide text-text-muted">
                      <tr>
                        <th className="px-3 py-2 font-bold">{config.featureLabel}</th>
                        <th className="px-3 py-2 font-bold">{config.unitLabel}</th>
                        <th className="px-3 py-2 font-bold">Evidence Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mappedFeatureRows.map((row, index) => (
                        <tr key={`${row.label}-${index}`} className="border-t border-border/60 text-xs">
                          <td className="px-3 py-2 font-semibold text-text-main">{row.label}</td>
                          <td className="px-3 py-2 font-mono text-text-main">{row.value}</td>
                          <td className="px-3 py-2 text-text-muted">{formatChemicalFormula(row.detail)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                )}
              </div>
            )}
          </section>
        </main>

        {rightPanelVisible && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize graph and controls"
            tabIndex={0}
            aria-valuemin={RIGHT_PANEL_MIN_WIDTH}
            aria-valuemax={RIGHT_PANEL_MAX_WIDTH}
            aria-valuenow={paneLayout.rightPanelWidth}
            aria-valuetext={`${paneLayout.rightPanelWidth}px preferred controls width; adapts to available space`}
            onKeyDown={event => {
              const width = event.key === 'Home' ? RIGHT_PANEL_MIN_WIDTH : event.key === 'End' ? RIGHT_PANEL_MAX_WIDTH
                : event.key === 'ArrowLeft' ? paneLayout.rightPanelWidth + 20 : event.key === 'ArrowRight' ? paneLayout.rightPanelWidth - 20 : null;
              if (width !== null) { event.preventDefault(); updatePaneLayout({ rightPanelWidth: width }); }
            }}
            onMouseDown={startRightPanelResize}
            className="group flex w-2 shrink-0 cursor-col-resize items-center justify-center border-x border-border bg-slate-50 transition-colors hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="h-12 w-1 rounded-full bg-slate-300 transition-colors group-hover:bg-primary" />
          </div>
        )}

        {!rightPanelVisible && (
          <aside className="flex w-11 shrink-0 flex-col items-center border-l border-border bg-surface py-3">
            <button
              type="button"
              onClick={restorePaneLayout}
              className="mb-2 flex h-8 w-8 items-center justify-center rounded bg-primary text-[10px] font-bold text-white"
              title="Expand panel"
            >
              +
            </button>
            <button
              type="button"
              onClick={restorePaneLayout}
              className="[writing-mode:vertical-rl] rounded border border-border bg-background px-1.5 py-2 text-[10px] font-bold text-text-muted hover:text-primary"
            >
              Expand panel
            </button>
          </aside>
        )}

        {rightPanelVisible && (
          <aside
            aria-label="Workspace inspector" tabIndex={-1}
            className="workspace-right-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50 flex shrink-0 flex-col overflow-hidden border-l border-border bg-surface transition-[width] duration-150"
          >
            <div className="border-b border-border px-3 py-2">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div>
                  <p className={technique === 'xrd' ? 'text-sm font-semibold text-text-main' : 'text-xs font-semibold text-text-main'}>{technique === 'xrd' ? 'Inspector' : 'Controls'}</p>
                  {technique !== 'xrd' && <p className="text-[9px] text-text-muted">Preferred width {paneLayout.rightPanelWidth}px</p>}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updatePaneLayout({ rightPanelCollapsed: true, graphFocusMode: false })}
                    className={technique === 'xrd' ? 'h-8 rounded border border-border bg-background px-2 text-xs font-semibold text-text-muted hover:text-primary' : 'h-6 rounded border border-border bg-background px-2 text-[9px] font-bold text-text-muted hover:text-primary'}
                    title="Collapse panel"
                  >
                    Collapse
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanePreset('focusGraph')}
                    className={technique === 'xrd' ? 'h-8 rounded border border-border bg-background px-2 text-xs font-semibold text-text-muted hover:text-primary' : 'h-6 rounded border border-border bg-background px-2 text-[9px] font-bold text-text-muted hover:text-primary'}
                    title="Focus graph"
                  >
                    Focus Graph
                  </button>
                </div>
              </div>
              {technique === 'xrd' && <div className="mb-2 space-y-0.5 text-xs leading-4 text-text-muted">
                <p aria-label="XRD workflow persistence">{xrdStageProjection.persistence}</p>
                <p aria-label="XRD scientific validation">Scientific validation: {evidencePresentation.validationLabel}</p>
              </div>}
              <div className="grid grid-cols-3 gap-1">
                {RIGHT_TABS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveRightTab(tab)}
                    aria-pressed={activeRightTab === tab}
                    className={`rounded px-1.5 ${technique === 'xrd' ? 'h-8 text-xs font-medium' : 'py-1.5 text-[9px] font-bold'} transition-colors ${activeRightTab === tab
                      ? 'bg-primary text-white'
                      : 'text-text-muted hover:bg-surface-hover hover:text-text-main'
                      }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div ref={inspectorScrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
              {technique !== 'xrd' && !xrdRawView && <details className="group mb-3 rounded border border-border bg-background" open>
                <summary className="flex h-8 cursor-pointer list-none items-center justify-between px-2.5 text-[10px] font-bold text-text-main [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5"><FileText size={12} className="text-primary" /> {technique === 'xps' ? 'Survey result' : 'Output'}</span>
                  <ChevronDown size={13} className="text-text-muted transition-transform group-open:rotate-180" />
                </summary>
                <div className="grid grid-cols-2 gap-px border-t border-border bg-border text-[10px]">
                  <div className="bg-background px-2.5 py-2"><span className="block text-text-muted">State</span><span className="font-semibold text-text-main">{processingStateLabel}</span></div>
                  <div className="bg-background px-2.5 py-2"><span className="block text-text-muted">Features</span><span className="font-semibold text-text-main">{usesServerScientificAuthority()
                    ? currentServerResult && serverSaveState === 'saved' ? `${currentServerResult.featureCount} persisted features` : 'No current persisted result'
                    : evidencePresentation.featureLabel}</span></div>
                </div>
              </details>}

              {activeRightTab === 'Evidence' && (
                <>
                  {technique === 'xrd' && !workspaceSourceUnavailable && <section aria-label="Selected XRD evidence" className="space-y-3 text-xs">
                    <h2 className="text-sm font-semibold">{xrdRawView ? 'No Result selected' : 'Recorded evidence'}</h2>
                    {xrdRawView ? <p className="text-text-muted">Source annotations are not computed evidence.</p> : <>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2"><div><dt className="text-text-muted">Features</dt><dd className="text-base font-semibold tabular-nums">{xrdInspectionFeatures.length}</dd></div><div><dt className="text-text-muted">Processing</dt><dd>{processingStateLabel}</dd></div><div><dt className="text-text-muted">Baseline</dt><dd>{String(recordedXrdParameters?.baselineMethod ?? 'Not recorded')}</dd></div><div><dt className="text-text-muted">Smoothing</dt><dd>{String(recordedXrdParameters?.smoothingMethod ?? 'Not recorded')}</dd></div></dl>
                      <div role="region" aria-label="Recorded feature values" tabIndex={0} className="max-h-52 overflow-auto border-y border-border focus-visible:outline focus-visible:outline-primary">
                        <table className="w-full text-left text-xs tabular-nums"><caption className="py-2 text-left font-medium">Recorded peaks</caption><thead className="sticky top-0 bg-surface"><tr><th scope="col" className="py-1 font-medium">2θ (°)</th><th scope="col" className="py-1 text-right font-medium">Intensity (a.u.)</th></tr></thead><tbody>{xrdInspectionFeatures.map(feature => <tr key={feature.id} className={xrdInspectedFeature?.id === feature.id ? 'bg-primary/10' : 'hover:bg-surface-hover'}><td className="border-t border-border/60"><button type="button" disabled={!feature.id} aria-label={`Inspect feature ${feature.id}`} aria-pressed={xrdInspectedFeature?.id === feature.id} onClick={() => selectXrdFeature(feature.id ?? null)} className="min-h-8 w-full text-left font-medium text-primary focus-visible:outline focus-visible:outline-primary">{formatXrdMeasurement(feature.position,3)}</button></td><td className="border-t border-border/60 text-right">{formatXrdMeasurement(feature.intensity,1)}</td></tr>)}</tbody></table>
                        {xrdInspectionFeatures.length === 0 && <p className="py-2 text-text-muted">No detected features.</p>}
                      </div>
                      {xrdInspectedFeature && <div role="status" aria-label="Selected XRD feature" className="text-xs leading-relaxed">
                        <details><summary className="cursor-pointer font-medium">Selected {xrdInspectedFeature.label ?? 'computed feature'} · {formatXrdMeasurement(xrdInspectedFeature.position,3)}° 2θ</summary>
                          <dl className="mt-2 space-y-2"><div><dt className="text-text-muted">Recorded feature</dt><dd className="break-all">{xrdInspectedFeature.id}</dd></div><div><dt className="text-text-muted">Recorded breadth (° 2θ)</dt><dd>{formatXrdMeasurement(xrdInspectedFeature.fwhm,3)}</dd></div><div><dt className="text-text-muted">Signal-to-noise ratio</dt><dd>{formatXrdMeasurement(xrdInspectedFeature.snr,1)}</dd></div></dl>
                          <p className="mt-2 text-text-muted">Breadth is a processed half-height estimate, not a fitted or instrument-corrected width. Area and uncertainty are unavailable.</p>
                          {xrdWidthLimitations.get(xrdInspectedFeature.id) && <p className="mt-2 text-amber-900">{xrdWidthLimitations.get(xrdInspectedFeature.id)} The recorded value is retained for provenance, not substituted as a valid FWHM.</p>}
                        </details>
                      </div>}
                      {xrdInspectedFeature && <dl className="grid grid-cols-2 gap-2"><div><dt className="text-text-muted">Breadth estimate (°)</dt><dd>{xrdWidthLimitations.get(xrdInspectedFeature.id) ? 'Unavailable' : formatXrdMeasurement(xrdInspectedFeature.fwhm,3)}</dd></div><div><dt className="text-text-muted">d (Å)</dt><dd>{formatXrdMeasurement(xrdInspectedFeature.dSpacing,4)}</dd></div></dl>}
                      {xrdInspectedFeature && xrdWidthLimitations.get(xrdInspectedFeature.id) && <p role="status" className="text-amber-900">{xrdWidthLimitations.get(xrdInspectedFeature.id)}</p>}

                      <dl className="space-y-2 border-t border-border pt-2"><div className="flex justify-between gap-3"><dt>Phase validation</dt><dd>Not established</dd></div><div className="flex justify-between gap-3"><dt>Measurement uncertainty</dt><dd>Unavailable</dd></div><div className="flex justify-between gap-3"><dt>Human review</dt><dd>Not established by processing</dd></div></dl>
                      <details className="border-t border-border pt-2"><summary className="cursor-pointer font-medium">Parameters recorded for displayed data</summary><dl className="mt-2 space-y-2"><div><dt className="text-text-muted">Displayed processing run:</dt><dd className="break-all">{currentXrdPipeline?.processingRunId ?? savedDemoXrdRun?.id ?? 'Not recorded'}</dd></div><div><dt className="text-text-muted">Algorithm</dt><dd className="break-all">{String(recordedXrdParameters?.algorithmVersion ?? savedDemoXrdRun?.parameters.algorithmVersion ?? 'Not recorded')}</dd></div></dl><p className="my-2 text-text-muted">Half-height breadth only; no fitted or instrument-corrected width. Older records may lack effective settings.</p><dl className="grid max-h-48 grid-cols-2 gap-2 overflow-auto py-2">{displayedParameterRows.map(row => <React.Fragment key={row.label}><dt>{row.label}</dt><dd className="break-words">{row.value}</dd></React.Fragment>)}</dl></details>
                    </>}
                    <details className="border-t border-border pt-2"><summary className="cursor-pointer font-medium">Parameter history</summary><ParameterHistoryPanel projectId={projectId ?? null} technique="xrd"/></details>
                  </section>}
                  <EvidenceDisclosure>
                  {(technique !== 'xrd' || isXrdBackendEnabled || workspaceSourceUnavailable) && <EvidencePanel
                    config={config}
                    focusedEvidence={workspaceSourceUnavailable ? null : focusedEvidence}
                    featureRows={displayedEvidenceRows}
                    evidencePresentation={evidencePresentation}
                    graphData={graphData}
                    datasetStatus={datasetStatus}
                    project={project}
                    isUploadedContext={isUploadedContext}
                    quickSession={quickAnalysisSession}
                    xrdBackendEnabled={isXrdBackendEnabled}
                    xrdBackendHealth={xrdBackendHealth}
                    xrdBackendResult={xrdBackendResult}
                    xrdBackendLoading={xrdBackendLoading}
                    xrdBackendError={xrdBackendError}
                    xrdBackendSaved={xrdBackendSaved}
                    datasetContext={xrdDatasetContext}
                    serverProjectTitle={usesServerScientificAuthority() ? projectContext?.selectedProject?.title : undefined}
                  />}
                  </EvidenceDisclosure>
                  <details className="group mt-3 rounded border border-border bg-background">
                    <summary className="flex h-8 cursor-pointer list-none items-center justify-between px-2.5 text-[10px] font-bold text-text-main [&::-webkit-details-marker]:hidden">
                      Processing trace <ChevronDown size={13} className="text-text-muted transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="border-t border-border p-2">
                      <TracePanel
                        config={config}
                        project={project}
                        datasetLabel={datasetLabel}
                        evidenceSourceId={workspaceSourceUnavailable ? undefined : activeHydrationRunId ?? activeDemoDatasetId ?? undefined}
                        traceId={activeHydrationRunId ?? activeDemoDatasetId ?? 'Not selected'}
                        datasetStatus={datasetStatus}
                        sessionState={sessionState}
                        xrdProjection={technique === 'xrd' ? xrdStageProjection : undefined}
                      />
                    </div>
                  </details>
                </>
              )}

              {activeRightTab === 'Parameters' && (
                <>

                  {technique === 'xrd' && <>
                    {(!selectedStepId || selectedStepId === 'calibration') && <h2 className="mb-3 text-sm font-semibold">Source and range</h2>}
                    {(!selectedStepId || selectedStepId === 'calibration') && <section aria-label="Dataset context" className="mb-3 space-y-3 [&_.uppercase]:normal-case [&_.tracking-wide]:tracking-normal">
      <div>
              <div className="grid grid-cols-1 gap-1">
                <XRDTextField
                  label="Sample name"
                  value={xrdDatasetContext.sampleName ?? ''}
                  onChange={(sampleName) => setXrdDatasetContext(current => ({ ...current, sampleName: sampleName || undefined }))}
                  placeholder={project?.title || "e.g. CoFe2O4/SBA-15"}
                  variant="compact"
                />
                <p className="text-xs text-text-muted">Declared context; original source unchanged.</p>
              </div>
            </div>

                      <details><summary className="cursor-pointer text-xs font-semibold">Graph layout</summary><GraphLayoutPanel paneLayout={paneLayout} onPreset={setPanePreset} onRestore={restorePaneLayout} onWidthChange={width => updatePaneLayout({ rightPanelWidth: width, rightPanelCollapsed: false, graphFocusMode: false })}/></details>
                    </section>}
                    {selectedStepId === 'match' && <section aria-label="Reference inspection" className="mb-3 space-y-3">
                      <XrdReferenceSelector value={xrdReference?.id ?? ''} onChange={selectXrdReference}/>
                      <button type="button" onClick={() => setActiveCenterTab('match')} className="rounded border border-primary/30 px-3 py-2 text-xs font-semibold text-primary hover:bg-surface-hover focus-visible:outline focus-visible:outline-primary">Inspect comparison</button>
                      <p className="text-xs text-text-muted">Reference reflections are catalogue data, not measured peaks or validated phase assignments.</p>
                      {resolvedWorkspaceDataset && resolvedWorkspaceDataset.detectedFeatures.length > 0 && <details className="py-1"><summary className="cursor-pointer">Supplied annotations</summary><p>Source metadata only; not computed features or validated indexing.</p><ul>{resolvedWorkspaceDataset.detectedFeatures.map((feature, index) => <li key={index}>{feature.label || 'Unlabelled annotation'}: {feature.position} ° 2θ</li>)}</ul></details>}
                    </section>}
                    {selectedStepId === 'refinement' && <p role="status" className="text-xs text-amber-900">Refinement is unavailable in this browser workflow. Processing does not establish scientific validation.</p>}
                  </>}

                  <ParametersPanel
                    config={config}
                    sessionState={sessionState}
                    affectedStepLabels={previewAffectedSteps.map((stepId) => config.pipeline.find((step) => step.id === stepId)?.label || stepId)}
                    onChange={updateParameter}
                    onToggleCheckbox={toggleCheckboxValue}
                    onApply={applyParameters}
                    onReprocess={reprocess}
                    reprocessActionLabel={xpsRegionViewActive ? 'Fit region' : undefined}
                    onReset={resetParameters}
                    onSavePreset={savePreset}
                    processingStateLabel={processingStateLabel}
                    sharedOverrideCount={sharedOverrideCount}
                    xrdParameters={xrdParameters}
                    xrdDatasetContext={xrdDatasetContext}
                    xrdHasFiniteSignal={xrdHasFiniteSignal}
                    xrdLocalReferenceProjectId={projectId ?? undefined}
                    xrdLocalReferenceUploadedRunId={routeContext.uploadedRunId ?? quickAnalysisSession?.uploadedRunId ?? undefined}
                    useXrdLocalReferenceForBackend={useXrdLocalReferenceForBackend}
                    onUseXrdLocalReferenceForBackendChange={setUseXrdLocalReferenceForBackend}
                    onXrdParametersChange={handleXrdParametersChange}
                    onXrdDatasetContextChange={setXrdDatasetContext}
                    onXrdValidationStatusChange={set7E4ValidationStatus}
                    selectedStepId={selectedStepId}
                    industryFilter={industryFilter}
                    onIndustryFilterChange={handleIndustryFilterChange}
                  />
                  {technique !== 'xrd' && <details className="group mt-3 rounded border border-border bg-background">
                    <summary className="flex h-8 cursor-pointer list-none items-center justify-between px-2.5 text-[10px] font-bold text-text-main [&::-webkit-details-marker]:hidden">
                      Graph layout <ChevronDown size={13} className="text-text-muted transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="border-t border-border p-2">
                      <GraphLayoutPanel
                        paneLayout={paneLayout}
                        onPreset={setPanePreset}
                        onRestore={restorePaneLayout}
                        onWidthChange={(width) => updatePaneLayout({ rightPanelWidth: width, rightPanelCollapsed: false, graphFocusMode: false })}
                      />
                    </div>
                  </details>}
                </>
              )}

              {activeRightTab === 'Boundary' && (
                technique === 'xrd' ? (
                  <XRDBoundaryPanel
                    allowIdentityClaim={xrdParameters.boundary.allowIdentityClaim}
                    allowPhasePurityClaim={xrdParameters.boundary.allowPhasePurityClaim}
                    hasResult={!xrdRawView}
                    sourceUnavailable={workspaceSourceUnavailable}
                    boundaryNotes={xrdBackendResult?.referenceMatchV2 ? getReferenceMatchBoundaryNotes(xrdBackendResult.referenceMatchV2) : REFERENCE_MATCH_V2_BOUNDARY_NOTES}
                  />
                ) : technique === 'xps' ? (
                  <XpsBoundaryPanel />
                ) : technique === 'ftir' ? (
                  <FtirBoundaryPanel />
                ) : (
                  <RamanBoundaryPanel />
                )
              )}

            </div>
          </aside>
        )}
      </div>

      <RawFileUploadModal
        projectId={projectId}
        open={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        technique={technique}
        onUploadSuccess={handleUploadSuccess}
      />
    </div>
  );
}

function EvidencePanel({
  config,
  focusedEvidence,
  featureRows,
  evidencePresentation,
  graphData,
  datasetStatus,
  project,
  isUploadedContext,
  quickSession,
  xrdBackendEnabled,
  xrdBackendHealth,
  xrdBackendResult,
  xrdBackendLoading,
  xrdBackendError,
  xrdBackendSaved,
  datasetContext,
  serverProjectTitle,
}: {
  config: TechniqueWorkspaceConfig;
  focusedEvidence: DemoFocusedEvidenceSource | null;
  featureRows: Array<{ label: string; value: string; detail: string }>;
  evidencePresentation: ReturnType<typeof workspaceEvidencePresentation>;
  graphData: DemoFocusedEvidenceSource['graphData'] | undefined;
  datasetStatus: string;
  project: RegistryProject | null;
  isUploadedContext: boolean;
  quickSession: AnalysisSession | null;
  xrdBackendEnabled: boolean;
  xrdBackendHealth: XRDHealthStatus | null;
  xrdBackendResult: XRDNormalizedResult | null;
  xrdBackendLoading: boolean;
  xrdBackendError: string | null;
  xrdBackendSaved: boolean;
  datasetContext: XRDDatasetContext;
  serverProjectTitle?: string;
}) {
  const evidenceTitle = focusedEvidence?.title
    || (isUploadedContext && (quickSession || graphData?.data?.length)
      ? `${config.label} uploaded evidence linked`
      : `${config.label} evidence not linked`);

  if (evidencePresentation.origin === 'source') return <Panel title="Source" icon={<Database size={13} />}>
    <Metric label="Source availability" value={datasetStatus} />
    <Metric label="Processing result" value="Not selected" />
    <Metric label="Scientific validation" value={evidencePresentation.validationLabel} />
  </Panel>;

  return (
    <div className="space-y-2">
      <Panel title="Evidence summary" icon={<Layers size={13} />}>
        <p className="text-xs font-bold text-text-main">
          {formatChemicalFormula(evidenceTitle)}
        </p>
        {focusedEvidence && <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
          Preloaded sample context from the demo project. This description is not output from the current processing run.
        </p>}
        <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
          {serverProjectTitle ? `Selected project: ${serverProjectTitle}. Processing does not establish scientific validation.` : formatChemicalFormula(isUploadedContext
            ? 'Uploaded source context is separate from saved scientific results. Project attachment remains separate.'
            : focusedEvidence?.role || config.purpose)}
        </p>
      </Panel>
      {config.id !== 'xrd' && (
        <Panel title={evidencePresentation.rowsTitle} icon={<Search size={13} />}>
          <div className="space-y-1.5">
            {featureRows.length === 0 && <p className="text-[11px] text-text-muted">{evidencePresentation.emptyMessage}</p>}
            {featureRows.slice(0, 4).map((row, index) => (
              <div key={`${row.value}-${index}`} className="rounded bg-background px-2 py-1.5 text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-text-main">{row.label}</span>
                  <span className="font-mono text-primary">{row.value}</span>
                </div>
                <p className="mt-0.5 text-text-muted">{formatChemicalFormula(serverProjectTitle && row.value === 'No project-linked dataset' ? `No ${config.label} dataset is selected in this project. Upload or select a project dataset.` : row.detail)}</p>
              </div>
            ))}
          </div>
        </Panel>
      )}
      <Panel title="Availability and validation" icon={<CheckCircle2 size={13} />}>
        <div className="space-y-1 text-[11px] text-text-muted">
          <Metric label="Source availability" value={serverProjectTitle && datasetStatus === 'Standalone' ? 'No dataset selected' : datasetStatus} />
          <Metric label="Scientific validation" value={evidencePresentation.validationLabel} />
          {(isUploadedContext || serverProjectTitle) && <Metric label="Project" value={serverProjectTitle ?? 'Not attached'} literal />}
          <Metric label={evidencePresentation.origin === 'preloaded' ? 'Preloaded markers' : 'Displayed markers'} value={graphData?.peaks?.length ? `${graphData.peaks.length} markers` : 'None supplied'} />
          {isUploadedContext && quickSession?.technique === 'xrd' && !quickSession.qualityChecks.length && (
            <Metric label="Quality metrics" value="Not evaluated" />
          )}
          {(quickSession?.qualityChecks ?? []).slice(0, 3).map((metric) => (
            <Metric key={metric.label} label={metric.label} value={metric.value} />
          ))}
        </div>
      </Panel>

      {/* XRD Backend Processing & Results */}
      {xrdBackendEnabled && (
        <>
          {xrdBackendError && (
            <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              {xrdBackendError}
            </div>
          )}

          {xrdBackendLoading && (
            <Panel title="XRD Backend Processing" icon={<Sparkles size={13} />}>
              <p className="text-[11px] text-text-muted">Running backend analysis…</p>
            </Panel>
          )}

          <XRDReferenceCandidateEvidence
            referenceMatch={xrdBackendResult?.referenceMatchV2}
            materialSystem={datasetContext.sampleName || datasetContext.declaredPhases.join(' / ') || 'TiO₂'}
          />

          {xrdBackendResult && (
            <>
              <Panel title="Backend Analysis Results" icon={<Search size={13} />}>
                <div className="space-y-1 text-[11px]">
                  <Metric label="Detected peaks" value={String(xrdBackendResult.detectedPeakCount)} />
                  <Metric label="Fitted peaks" value={String(xrdBackendResult.fittedPeakCount)} />
                  <Metric label="S/N ratio" value={xrdBackendResult.snRatio.toFixed(1)} />
                  <Metric label="Baseline deviation" value={xrdBackendResult.baselineDeviation.toFixed(4)} />
                  <Metric label="Peak resolution" value={xrdBackendResult.peakResolution} />
                </div>
              </Panel>

              {xrdBackendResult.isPhaseMatched && (
                <Panel title="Phase Match Indication" icon={<FlaskConical size={13} />}>
                  <div className="space-y-1.5 text-[11px]">
                    <Metric
                      label="Primary phase"
                      value={xrdBackendResult.primaryPhase || 'Not determined'}
                    />
                    <Metric
                      label="Matched peaks"
                      value={String(xrdBackendResult.matchedPeakCount)}
                    />
                    {xrdBackendResult.phaseSummary && (
                      <p className="mt-1 rounded bg-background px-2 py-1.5 text-[10px] text-text-muted">
                        {xrdBackendResult.phaseSummary}
                      </p>
                    )}
                    <p className="mt-1 rounded border border-blue-200 bg-blue-50 px-2 py-1.5 text-[10px] text-blue-900">
                      <span className="font-bold">Reference-supported phase indication.</span>
                    </p>
                  </div>
                </Panel>
              )}

              {xrdBackendResult.peakResolution === 'screening-grade' && (
                <Panel title="Resolution Caveat" icon={<AlertTriangle size={13} />}>
                  <p className="text-[10px] leading-relaxed text-text-muted">
                    Screening-level phase match. Peak resolution is limited.
                  </p>
                </Panel>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function XRDReferenceCandidateEvidence({
  referenceMatch,
  materialSystem = 'TiO₂'
}: {
  referenceMatch: XRDReferenceMatchV2 | null | undefined;
  materialSystem?: string;
}) {
  const status = referenceMatch?.status;
  const primaryCandidate = referenceMatch?.primary_candidate ?? referenceMatch?.ranked_candidates?.[0] ?? null;
  const matchedPeaks = primaryCandidate?.matched_peaks ?? [];
  const visibleMatchedPeaks = matchedPeaks.slice(0, 5);
  const boundaryNotes = referenceMatch ? getReferenceMatchBoundaryNotes(referenceMatch) : [];

  // Scenario 3: Not Yet Executed
  if (!referenceMatch || !status) {
    return (
      <Panel title="Reference Candidate Evidence" icon={<Search size={13} />}>
        <div className="rounded border border-dashed border-border bg-slate-50/50 p-3 text-center">
          <p className="text-xs font-bold text-slate-500">Reference Matching Not Yet Executed</p>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
            User has not run reference matching. Apply parameters to run a backend reference matching check.
          </p>
        </div>
        <div className="mt-2 space-y-1 rounded border border-border bg-background p-2 text-[10px]">
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Material System:</span>
            <span className="font-medium text-text-main">{materialSystem}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Approved References:</span>
            <span className="font-medium text-text-main">0</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Reference Status:</span>
            <span className="font-semibold text-slate-500 uppercase tracking-wider">
              Not Executed
            </span>
          </div>
        </div>
      </Panel>
    );
  }

  // Scenario 1: Unavailable
  if (status === 'unavailable' || status === 'blocked') {
    return (
      <Panel title="Reference Candidate Evidence" icon={<Search size={13} />}>
        <div className="rounded border border-red-200 bg-red-50/50 p-3 text-center">
          <p className="text-xs font-bold text-red-700">Reference Matching Unavailable</p>
          <p className="mt-1 text-[10px] leading-relaxed text-red-800/80">
            No approved reference patterns were found for the current material system.
          </p>
        </div>
        <div className="mt-2 space-y-1 rounded border border-border bg-background p-2 text-[10px]">
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Material System:</span>
            <span className="font-medium text-text-main">{materialSystem}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Approved References:</span>
            <span className="font-medium text-text-main">0</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Reference Status:</span>
            <span className="font-bold text-red-600 uppercase tracking-wider">
              Unavailable
            </span>
          </div>
        </div>
      </Panel>
    );
  }

  // Scenario 2: No Match Found
  if (status === 'no_match' || !primaryCandidate) {
    return (
      <Panel title="Reference Candidate Evidence" icon={<Search size={13} />}>
        <div className="rounded border border-amber-200 bg-amber-50/50 p-3 text-center">
          <p className="text-xs font-bold text-amber-800">No Match Found</p>
          <p className="mt-1 text-[10px] leading-relaxed text-amber-900/80">
            Curated reference database scanned, but no candidates met the matching thresholds.
          </p>
        </div>
        <div className="mt-2 space-y-1 rounded border border-border bg-background p-2 text-[10px]">
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Material System:</span>
            <span className="font-medium text-text-main">{materialSystem}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Approved References:</span>
            <span className="font-medium text-text-main">{referenceMatch.candidate_count ?? 0}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-text-dim">Reference Status:</span>
            <span className="font-bold text-amber-600 uppercase tracking-wider">
              No Match
            </span>
          </div>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Reference Candidate Evidence" icon={<Search size={13} />}>
      <div className="space-y-2 text-[11px]">
        <div className="space-y-1">
          <Metric label="Status" value={referenceMatch.status || 'Not available'} />
          <Metric label="Claim level" value={referenceMatch.claim_level || 'Not available'} />
          <Metric label="Reference set" value={referenceMatch.reference_set_id || 'Not available'} />
          <Metric label="Candidate count" value={typeof referenceMatch.candidate_count === 'number' ? String(referenceMatch.candidate_count) : 'Not available'} />
          <Metric label="Primary candidate" value={primaryCandidate?.phase_label || primaryCandidate?.phase_id || 'Not available'} />
          {primaryCandidate?.formula && <Metric label="Formula" value={primaryCandidate.formula} />}
          {primaryCandidate?.structure_family && <Metric label="Family" value={primaryCandidate.structure_family} />}
          {primaryCandidate?.database_ref && <Metric label="Database ref" value={primaryCandidate.database_ref} />}
          <Metric label="Score" value={formatReferenceMatchNumber(primaryCandidate?.score)} />
          <Metric label="Matched peaks" value={formatReferenceMatchPeakCount(primaryCandidate)} />
          <Metric label="Coverage ratio" value={formatReferenceMatchNumber(primaryCandidate?.coverage_ratio)} />
          <Metric label="Mean delta 2theta" value={formatReferenceMatchNumber(primaryCandidate?.mean_delta_two_theta, 3)} />
        </div>

        {referenceMatch.reason && (referenceMatch.status === 'blocked' || referenceMatch.status === 'unavailable' || referenceMatch.status === 'no_match') && (
          <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5">
            <p className="text-[9px] font-bold uppercase tracking-wide text-amber-900">Status note</p>
            <p className="mt-1 text-[10px] leading-relaxed text-amber-900">{referenceMatch.reason}</p>
          </div>
        )}

        {visibleMatchedPeaks.length > 0 && (
          <div className="space-y-1">
            <p className="text-[9px] font-bold uppercase tracking-wide text-text-muted">Matched peak candidates</p>
            <div className="overflow-x-auto rounded border border-border">
              <table className="min-w-full table-fixed text-[9px]">
                <thead className="bg-surface text-text-muted">
                  <tr>
                    <th className="px-1.5 py-1 text-left font-bold">Measured 2theta</th>
                    <th className="px-1.5 py-1 text-left font-bold">Reference 2theta</th>
                    <th className="px-1.5 py-1 text-left font-bold">Delta 2theta</th>
                    <th className="px-1.5 py-1 text-left font-bold">hkl</th>
                    <th className="px-1.5 py-1 text-left font-bold">Ref. intensity</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMatchedPeaks.map((peak, index) => (
                    <tr key={`${peak.measured_two_theta}-${peak.reference_two_theta}-${peak.hkl ?? index}`} className="border-t border-border/60">
                      <td className="px-1.5 py-1 font-mono text-text-main">{formatReferenceMatchNumber(peak.measured_two_theta, 2)}</td>
                      <td className="px-1.5 py-1 font-mono text-text-main">{formatReferenceMatchNumber(peak.reference_two_theta, 2)}</td>
                      <td className="px-1.5 py-1 font-mono text-text-main">{formatReferenceMatchNumber(peak.delta_two_theta, 3)}</td>
                      <td className="px-1.5 py-1 font-semibold text-text-main">{peak.hkl || '-'}</td>
                      <td className="px-1.5 py-1 font-mono text-text-main">{formatReferenceMatchNumber(peak.reference_relative_intensity, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {matchedPeaks.length > visibleMatchedPeaks.length && (
              <p className="text-[9px] font-semibold text-text-muted">
                Showing first {visibleMatchedPeaks.length} of {matchedPeaks.length} matched peak candidates.
              </p>
            )}
          </div>
        )}

        <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase tracking-wide text-amber-900">Claim boundary</p>
          <ul className="mt-1 space-y-0.5 text-[10px] leading-relaxed text-amber-900">
            {boundaryNotes.map((note) => (
              <li key={note}>- {note}</li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

function ParameterHistoryPanel({ projectId, technique }: { projectId: string | null; technique: string }) {
  // Edits update the parent but not project/technique; do not memoize stale history.
  const history = projectId ? readParameterHistory(projectId, technique) : [];

  if (history.length === 0) {
    return (
      <Panel title="Parameter history" icon={<RotateCcw size={13} />}>
        <div className="text-[10px] text-text-muted p-1">No browser parameter edits recorded for this project. Applied scientific settings are recorded separately with the processing run.</div>
      </Panel>
    );
  }

  return (
    <Panel title="Parameter history" icon={<RotateCcw size={13} />}>
      <p className="mb-1 text-[10px] text-text-muted">Browser edit history for this project; may include other datasets. This is not proof of scientific execution.</p>
      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
        {history.map((entry, idx) => {
          const dateLabel = new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          return (
            <div key={idx} className="rounded bg-surface-hover/30 p-1.5 text-[10px] leading-tight border border-border/50">
              <div className="flex justify-between text-text-muted mb-0.5 font-semibold">
                <span className="truncate max-w-[120px]" title={entry.parameter}>
                  {entry.parameter === 'all_parameters' ? 'All parameters' : entry.parameter}
                </span>
                <span className="shrink-0">{dateLabel}</span>
              </div>
              <div className="flex items-center gap-1 text-text-main">
                <span className="text-red-600 truncate max-w-[80px] inline-block font-mono" title={String(entry.oldValue)}>{String(entry.oldValue)}</span>
                <span className="text-text-muted font-mono">&rarr;</span>
                <span className="text-emerald-700 font-bold truncate max-w-[80px] inline-block font-mono" title={String(entry.newValue)}>{String(entry.newValue)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function ParametersPanel({
  config,
  sessionState,
  affectedStepLabels,
  onChange,
  onToggleCheckbox,
  onApply,
  onReprocess,
  reprocessActionLabel,
  onReset,
  onSavePreset,
  processingStateLabel,
  sharedOverrideCount,
  xrdParameters,
  xrdDatasetContext,
  xrdHasFiniteSignal,
  xrdLocalReferenceProjectId,
  xrdLocalReferenceUploadedRunId,
  useXrdLocalReferenceForBackend,
  onUseXrdLocalReferenceForBackendChange,
  onXrdParametersChange,
  onXrdDatasetContextChange,
  onXrdValidationStatusChange,
  selectedStepId = null,
  industryFilter,
  onIndustryFilterChange,
}: {
  config: TechniqueWorkspaceConfig;
  sessionState: WorkspaceSessionState;
  affectedStepLabels: string[];
  onChange: (control: TechniqueParameterControl, value: TechniqueParameterValue) => void;
  onToggleCheckbox: (control: TechniqueParameterControl, option: string) => void;
  onApply: (overrideAffectedSteps?: string[]) => void;
  onReprocess: () => void;
  reprocessActionLabel?: string;
  onReset: () => void;
  onSavePreset: () => void;
  processingStateLabel: string;
  sharedOverrideCount: number;
  xrdParameters: XRDParameters;
  xrdDatasetContext: XRDDatasetContext;
  xrdHasFiniteSignal: boolean;
  xrdLocalReferenceProjectId?: string;
  xrdLocalReferenceUploadedRunId?: string;
  useXrdLocalReferenceForBackend: boolean;
  onUseXrdLocalReferenceForBackendChange: (enabled: boolean) => void;
  onXrdParametersChange: React.Dispatch<React.SetStateAction<XRDParameters>>;
  onXrdDatasetContextChange: React.Dispatch<React.SetStateAction<XRDDatasetContext>>;
  onXrdValidationStatusChange: (status: boolean) => void;
  selectedStepId?: string | null;
  industryFilter: string;
  onIndustryFilterChange: (val: string) => void;
}) {
  if (config.id === 'xrd') {
    return (
      <XRDParametersPanel
        config={config}
        sessionState={sessionState}
        affectedStepLabels={affectedStepLabels}
        onApply={onApply}
        onReprocess={onReprocess}
        onReset={onReset}
        onSavePreset={onSavePreset}
        processingStateLabel={processingStateLabel}
        sharedOverrideCount={sharedOverrideCount}
        parameters={xrdParameters}
        datasetContext={xrdDatasetContext}
        hasFiniteSignal={xrdHasFiniteSignal}
        projectId={xrdLocalReferenceProjectId}
        uploadedRunId={xrdLocalReferenceUploadedRunId}
        useLocalReferenceForBackend={useXrdLocalReferenceForBackend}
        onUseLocalReferenceForBackendChange={onUseXrdLocalReferenceForBackendChange}
        onParametersChange={onXrdParametersChange}
        onDatasetContextChange={onXrdDatasetContextChange}
        onValidationStatusChange={onXrdValidationStatusChange}
        selectedStepId={selectedStepId}
        industryFilter={industryFilter}
        onIndustryFilterChange={onIndustryFilterChange}
      />
    );
  }

  const contextualParameters = React.useMemo(
    () => config.id === 'xps'
      ? getWorkspaceParameterControls('xps', sessionState.parameters)
      : config.parameters,
    [config.id, config.parameters, sessionState.parameters],
  );

  // Sort parameters: if selectedStepId is active, put affected ones first
  const sortedParameters = React.useMemo(() => {
    if (!selectedStepId) return contextualParameters;
    return contextualParameters.filter((p) => p.affectedStepIds.includes(selectedStepId));
  }, [contextualParameters, selectedStepId]);

  return (
    <div className="space-y-2">
      <Panel title="Processing controls" icon={<FlaskConical size={13} />}>
        {config.id === 'xps' && <p className="mb-2 text-xs text-text-muted">Use Inspect element window for view-only regional inspection. Component fitting and chemical-state interpretation are unavailable.</p>}
        <div className="grid grid-cols-1 gap-2">
          {sortedParameters.map((control) => (
            <ParameterControlField
              key={control.id}
              control={control}
              value={sessionState.parameters[control.id] ?? control.defaultValue}
              onChange={onChange}
              onToggleCheckbox={onToggleCheckbox}
              disabled={control.locked}
              highlighted={selectedStepId ? control.affectedStepIds.includes(selectedStepId) : false}
            />
          ))}
        </div>
      </Panel>

      <Panel title="Preview impact" icon={<GitBranch size={13} />}>
        <div className="space-y-1.5 text-[11px]">
          <Metric label="Affected step" value={affectedStepLabels.join(', ')} />
          <Metric label="Status" value={processingStateLabel} />
          <Metric label="Shared overrides" value={sharedOverrideCount > 0 ? `${sharedOverrideCount} active` : 'None'} />
          <Metric
            label={config.id === 'xps' ? 'Recalculation needed' : 'Recalculated'}
            value={sessionState.pendingRecalculation || sessionState.dirty
              ? `${config.id === 'xps' ? 'Pending: ' : ''}${config.graphLabel}, ${config.featureLabel}, evidence boundary`
              : 'No pending recalculation'}
          />
          <Metric label="Preset" value={sessionState.presetSavedLabel ? `Saved ${sessionState.presetSavedLabel}` : 'No preset saved'} />
        </div>
      </Panel>

      <Panel title="Actions" icon={<Play size={13} />}>
        <div className="grid grid-cols-2 gap-2">
          {selectedStepId && (
            <button
              type="button"
              onClick={() => {
                onApply([selectedStepId]);
              }}
              className="col-span-2 h-8 rounded bg-green-600 px-2 text-[11px] font-bold text-white hover:bg-green-700"
            >
              Run with selected parameters
            </button>
          )}
          <button
            type="button"
            onClick={() => onApply()}
            className="h-8 rounded bg-primary px-2 text-[11px] font-bold text-white hover:bg-primary/90"
          >
            Apply Parameters
          </button>
          <button
            type="button"
            onClick={onReprocess}
            aria-label={reprocessActionLabel ?? (config.id === 'xps' && String(sessionState.parameters.regionSelection ?? 'Survey') === 'Survey' ? 'Screen Survey Peaks' : config.reprocessLabel)}
            className="h-8 rounded border border-blue-200 bg-blue-50 px-2 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
          >
            {reprocessActionLabel ?? (config.id === 'xps' && String(sessionState.parameters.regionSelection ?? 'Survey') === 'Survey' ? 'Screen survey peaks' : config.reprocessLabel)}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="h-8 rounded border border-border bg-background px-2 text-[11px] font-bold text-text-main hover:bg-surface-hover"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onSavePreset}
            className="h-8 rounded border border-border bg-background px-2 text-[11px] font-bold text-text-main hover:bg-surface-hover"
          >
            Save Preset
          </button>
        </div>
      </Panel>

      <ParameterHistoryPanel projectId={xrdLocalReferenceProjectId ?? null} technique={config.id} />
    </div>
  );
}

function cloneDefaultXrdParameters(): XRDParameters {
  return {
    ...DEFAULT_XRD_PARAMETERS,
    range: { ...DEFAULT_XRD_PARAMETERS.range },
    radiation: { ...DEFAULT_XRD_PARAMETERS.radiation },
    baseline: { ...DEFAULT_XRD_PARAMETERS.baseline },
    smoothing: { ...DEFAULT_XRD_PARAMETERS.smoothing },
    peakDetection: { ...DEFAULT_XRD_PARAMETERS.peakDetection },
    peakFitting: { ...DEFAULT_XRD_PARAMETERS.peakFitting },
    referenceMatch: {
      ...DEFAULT_XRD_PARAMETERS.referenceMatch,
      candidatePhaseIds: [...DEFAULT_XRD_PARAMETERS.referenceMatch.candidatePhaseIds],
    },
    boundary: { ...DEFAULT_XRD_PARAMETERS.boundary },
  };
}

function createDefaultXrdDatasetContext(): XRDDatasetContext {
  return {
    sampleName: '',
    materialClass: '',
    knownElements: [],
    expectedElements: [],
    excludedElements: [],
    declaredPhases: [],
    candidatePhaseIds: [],
    excludedPhaseIds: [],
    referenceSource: DEFAULT_XRD_PARAMETERS.referenceMatch.referenceSource,
    referenceSetId: DEFAULT_XRD_PARAMETERS.referenceMatch.referenceSetId,
    identitySource: 'user_declared',
    identityConfidence: 'declared',
  };
}

function parseXrdListInput(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseXrdNumberInput(value: string, fallback: number) {
  const nextValue = Number.parseFloat(value);
  return Number.isFinite(nextValue) ? nextValue : fallback;
}

function getXrdRadiationSourceLabel(source: XRDParameters['radiation']['source']) {
  if (source === 'cu_ka') return 'Cu Kα';
  return source;
}

function formatXrdLocalReferenceTimestamp(value: string | undefined) {
  if (!value) return 'Not saved';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatXrdReferenceFileKind(value: string | undefined) {
  if (!value) return 'Unknown';
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatXrdReferenceTextBinaryLikelihood(value: string | undefined) {
  switch (value) {
    case 'likely_text':
      return 'Likely text';
    case 'likely_binary':
      return 'Likely binary';
    case 'mixed':
      return 'Mixed text/binary';
    case 'unknown':
    default:
      return 'Unknown';
  }
}

function formatXrdReferenceFileSize(bytes: number | undefined) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return 'Not available';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatXrdCifCellParameters(parseResult: XRDLocalReferenceParseResult) {
  const cell = parseResult.cellParameters;
  if (!cell) return 'Not available';
  const lengths = [
    cell.a !== undefined ? `a=${formatReferenceMatchNumber(cell.a, 4)}` : null,
    cell.b !== undefined ? `b=${formatReferenceMatchNumber(cell.b, 4)}` : null,
    cell.c !== undefined ? `c=${formatReferenceMatchNumber(cell.c, 4)}` : null,
  ].filter(Boolean);
  const angles = [
    cell.alpha !== undefined ? `alpha=${formatReferenceMatchNumber(cell.alpha, 2)}` : null,
    cell.beta !== undefined ? `beta=${formatReferenceMatchNumber(cell.beta, 2)}` : null,
    cell.gamma !== undefined ? `gamma=${formatReferenceMatchNumber(cell.gamma, 2)}` : null,
  ].filter(Boolean);
  return [...lengths, ...angles].join(', ') || 'Not available';
}

function formatXrdCifConversionMode(mode: string | undefined) {
  switch (mode) {
    case 'metadata_only':
      return 'Metadata only';
    case 'estimated_peak_preview':
      return 'Estimated peak preview';
    case 'not_supported_yet':
      return 'Not supported yet';
    default:
      return 'Not available';
  }
}

function formatXrdmlRange(parseResult: XRDLocalReferenceParseResult) {
  const preview = parseResult.xrdmlPatternPreview;
  if (!preview || preview.twoThetaMin === undefined || preview.twoThetaMax === undefined) return 'Not available';
  return `${formatReferenceMatchNumber(preview.twoThetaMin, 3)} to ${formatReferenceMatchNumber(preview.twoThetaMax, 3)} deg`;
}

function formatXrdmlIntensityRange(parseResult: XRDLocalReferenceParseResult) {
  const preview = parseResult.xrdmlPatternPreview;
  if (!preview || preview.intensityMin === undefined || preview.intensityMax === undefined) return 'Not available';
  return `${formatReferenceMatchNumber(preview.intensityMin, 1)} to ${formatReferenceMatchNumber(preview.intensityMax, 1)}`;
}

function formatXrdmlStep(value: number | undefined) {
  return value !== undefined ? `${formatReferenceMatchNumber(value, 5)} deg` : 'Not available';
}

function getXrdLocalReferenceDraftsForContext(projectId?: string, uploadedRunId?: string) {
  const drafts = listXrdLocalReferenceDrafts(projectId);
  if (uploadedRunId) {
    return drafts.filter((draft) => draft.uploadedRunId === uploadedRunId);
  }
  if (!projectId) {
    return drafts.filter((draft) => !draft.uploadedRunId);
  }
  return drafts;
}

function XRDParametersPanel({
  config,
  sessionState,
  affectedStepLabels,
  onApply,
  onReprocess,
  onReset,
  onSavePreset,
  processingStateLabel,
  sharedOverrideCount,
  parameters,
  datasetContext,
  hasFiniteSignal,
  projectId,
  uploadedRunId,
  useLocalReferenceForBackend,
  onUseLocalReferenceForBackendChange,
  onParametersChange,
  onDatasetContextChange,
  onValidationStatusChange,
  selectedStepId = null,
  industryFilter,
  onIndustryFilterChange,
}: {
  config: TechniqueWorkspaceConfig;
  sessionState: WorkspaceSessionState;
  affectedStepLabels: string[];
  onApply: (overrideAffectedSteps?: string[]) => void;
  onReprocess: () => void;
  onReset: () => void;
  onSavePreset: () => void;
  processingStateLabel: string;
  sharedOverrideCount: number;
  parameters: XRDParameters;
  datasetContext: XRDDatasetContext;
  hasFiniteSignal: boolean;
  projectId?: string;
  uploadedRunId?: string;
  useLocalReferenceForBackend: boolean;
  onUseLocalReferenceForBackendChange: (enabled: boolean) => void;
  onParametersChange: React.Dispatch<React.SetStateAction<XRDParameters>>;
  onDatasetContextChange: React.Dispatch<React.SetStateAction<XRDDatasetContext>>;
  onValidationStatusChange: (status: boolean) => void;
  selectedStepId?: string | null;
  industryFilter: string;
  onIndustryFilterChange: (val: string) => void;
}) {
  const readiness = getXrdReadinessState({
    hasSignal: hasFiniteSignal,
    datasetContext,
    parameters,
  });
  const backendConfigured = Boolean(import.meta.env.VITE_XRD_API_URL || import.meta.env.VITE_XRD_BACKEND_URL);
  const [localReferenceParsePreview, setLocalReferenceParsePreview] = useState<XRDLocalReferenceParseResult>(
    () => createEmptyXrdLocalReferenceParseResult(),
  );
  const [localReferenceDrafts, setLocalReferenceDrafts] = useState<XRDStoredLocalReferenceRecord[]>(() => (
    getXrdLocalReferenceDraftsForContext(projectId, uploadedRunId)
  ));
  const [localReferenceSaveStatus, setLocalReferenceSaveStatus] = useState<string | null>(null);
  const localReferenceValidationLevel = getXrdLocalReferenceValidationLevel(localReferenceParsePreview);
  const hasSavableXrdmlPreview = Boolean(localReferenceParsePreview.xrdmlMetadata)
    && localReferenceParsePreview.status === 'requires_peak_extraction'
    && localReferenceParsePreview.validation.errors.length === 0;
  const canSaveLocalReferencePreview = ((
    localReferenceParsePreview.status === 'parsed_preview'
    || localReferenceParsePreview.status === 'partial_preview'
    || localReferenceParsePreview.status === 'repaired_preview'
  )
    && localReferenceParsePreview.peaks.length > 0
    && localReferenceValidationLevel !== 'invalid_preview')
    || hasSavableXrdmlPreview;
  const latestLocalReferenceDraft = localReferenceDrafts[0] ?? null;
  const latestLocalReferenceDraftEligible = isXrdLocalReferenceDraftEligibleForBackend(latestLocalReferenceDraft);
  const latestLocalReferenceDraftApprovedForBackend = canUseXrdLocalReferenceDraftForBackendMatching(latestLocalReferenceDraft);
  const latestLocalReferenceDraftBlockers = getXrdLocalReferenceDraftMatchingBlockers(latestLocalReferenceDraft);
  const localReferencePreviewIssueCount = localReferenceParsePreview.validation.errors.length
    + localReferenceParsePreview.validation.warnings.length;
  const localReferencePreviewIssues = [
    ...localReferenceParsePreview.validation.errors.map((message) => ({ message, tone: 'error' as const })),
    ...localReferenceParsePreview.validation.warnings.map((message) => ({ message, tone: 'warning' as const })),
  ];
  const localReferenceBackendUseStatus = latestLocalReferenceDraftApprovedForBackend
    ? useLocalReferenceForBackend ? 'Enabled for next run' : 'Ready, toggle off'
    : 'Locked';
  const localReferenceApprovalStatusLabel = latestLocalReferenceDraft
    ? getXrdLocalReferenceApprovalStatusLabel(latestLocalReferenceDraft.approvalStatus)
    : 'No saved draft';

  useEffect(() => {
    setLocalReferenceDrafts(getXrdLocalReferenceDraftsForContext(projectId, uploadedRunId));
    setLocalReferenceSaveStatus(null);
  }, [projectId, uploadedRunId]);

  function updateParameterStage<TStage extends keyof XRDParameters>(
    stage: TStage,
    updates: Partial<XRDParameters[TStage]>,
  ) {
    onParametersChange((current) => ({
      ...current,
      [stage]: {
        ...current[stage],
        ...updates,
      },
    }));
  }

  function updateDatasetField<TKey extends keyof XRDDatasetContext>(
    field: TKey,
    value: XRDDatasetContext[TKey],
  ) {
    onDatasetContextChange((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateReferenceSource(referenceSource: XRDDatasetContext['referenceSource']) {
    updateDatasetField('referenceSource', referenceSource);
    updateParameterStage('referenceMatch', { referenceSource });
  }

  function updateReferenceSetId(referenceSetId: string) {
    const nextReferenceSetId = referenceSetId || undefined;
    updateDatasetField('referenceSetId', nextReferenceSetId);
    updateParameterStage('referenceMatch', { referenceSetId: nextReferenceSetId });
  }

  function updateKnownElements(value: string) {
    updateDatasetField('knownElements', parseXrdListInput(value));
  }

  function updateDeclaredPhases(value: string) {
    updateDatasetField('declaredPhases', parseXrdListInput(value));
  }

  function updateCandidatePhaseIds(value: string) {
    const candidatePhaseIds = parseXrdListInput(value);
    updateParameterStage('referenceMatch', { candidatePhaseIds });
    updateDatasetField('candidatePhaseIds', candidatePhaseIds);
  }

  function buildLocalReferenceParseError(
    sourceFileName: string,
    errors: string[],
    fileSizeBytes?: number,
  ): XRDLocalReferenceParseResult {
    return createXrdLocalReferenceImportErrorResult(sourceFileName, errors, { fileSizeBytes });
  }

  function refreshLocalReferenceDrafts() {
    setLocalReferenceDrafts(getXrdLocalReferenceDraftsForContext(projectId, uploadedRunId));
  }

  function handleSaveLocalReferencePreview() {
    if (!canSaveLocalReferencePreview) {
      setLocalReferenceSaveStatus('Local reference preview is not ready to save.');
      return;
    }

    const draft = buildXrdLocalReferenceDraftFromParseResult(localReferenceParsePreview, {
      projectId,
      uploadedRunId,
    });
    const savedDraft = saveXrdLocalReferenceDraft(draft);
    if (!savedDraft) {
      setLocalReferenceSaveStatus('Unable to save this reference. Check browser storage and the limits of 8 drafts and 200 peaks per draft. Existing references were kept.');
      return;
    }

    refreshLocalReferenceDrafts();
    setLocalReferenceSaveStatus(`Local reference preview saved ${formatXrdLocalReferenceTimestamp(savedDraft.savedAt)}.`);
  }

  function handleClearLocalReferencePreview() {
    setLocalReferenceParsePreview(createEmptyXrdLocalReferenceParseResult());
    setLocalReferenceSaveStatus('Preview cleared. Saved local reference drafts were unchanged.');
  }

  function handleDeleteLocalReferenceDraft(draftId: string) {
    const deleted = deleteXrdLocalReferenceDraft(draftId);
    refreshLocalReferenceDrafts();
    if (deleted && latestLocalReferenceDraft?.id === draftId) {
      onUseLocalReferenceForBackendChange(false);
    }
    setLocalReferenceSaveStatus(deleted
      ? 'Saved local reference preview deleted.'
      : 'Reference removal failed or the draft was not found. Existing references were kept.');
  }

  function handleApproveLocalReferenceDraft(draftId: string) {
    const approved = approveXrdLocalReferenceDraftForMatching(draftId);
    refreshLocalReferenceDrafts();
    if (approved?.approvalStatus === 'approved_for_local_matching') {
      setLocalReferenceSaveStatus('Local reference peak list approved for request-scoped backend matching. Toggle remains off until explicitly enabled.');

      // Phase X6B: Dispatch 7E.4 validation approval
      onValidationStatusChange(true);
      return;
    }

    onUseLocalReferenceForBackendChange(false);
    setLocalReferenceSaveStatus('Local reference draft could not be approved for matching. It remains preview-only.');

    // Phase X6B: Dispatch 7E.4 validation rejection on failure
    onValidationStatusChange(false);
  }

  function handleRejectLocalReferenceDraft(draftId: string) {
    const rejected = rejectXrdLocalReferenceDraft(draftId);
    refreshLocalReferenceDrafts();
    onUseLocalReferenceForBackendChange(false);
    setLocalReferenceSaveStatus(rejected
      ? 'Local reference draft rejected for backend matching and kept as preview-only.'
      : 'Unable to save the review decision. Check browser storage; the saved reference was kept.');

    // Phase X6B: Dispatch 7E.4 validation rejection
    onValidationStatusChange(false);
  }

  async function handleLocalReferenceFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) {
      setLocalReferenceParsePreview(createEmptyXrdLocalReferenceParseResult());
      setLocalReferenceSaveStatus(null);
      return;
    }

    setLocalReferenceSaveStatus(null);

    if (file.size > XRD_LOCAL_REFERENCE_MAX_FILE_BYTES) {
      setLocalReferenceParsePreview(buildLocalReferenceParseError(
        file.name,
        ['File exceeds the 1 MB frontend preview parser limit.'],
        file.size,
      ));
      return;
    }

    try {
      const text = await file.text();
      setLocalReferenceParsePreview(parseXrdLocalReferenceText(text, file.name, { fileSizeBytes: file.size }));
    } catch {
      setLocalReferenceParsePreview(buildLocalReferenceParseError(
        file.name,
        ['Unable to read this file as text.'],
        file.size,
      ));
    }
  }

  const panelIds = xrdStagePanelIds(selectedStepId);

  const renderPanelElement = (panelId: string) => {
    switch (panelId) {
      case 'readiness':
        return (
          <XRDReadinessPanel
            analysisMode={readiness.analysisMode}
            hasSignal={readiness.hasSignal}
            hasReferenceSet={readiness.hasReferenceSet}
            hasKnownElements={readiness.hasKnownElements}
            hasDeclaredPhases={readiness.hasDeclaredPhases}
            referenceMatchEnabled={readiness.referenceMatchEnabled}
            message={readiness.message}
            tone={readiness.tone}
          />
        );
      case 'range_radiation':
        return (
          <XRDParameterSection title="Range and radiation" icon={<FlaskConical size={13} />}>
            <div className="grid grid-cols-2 gap-2">
              <XRDNumberField
                label="2θ minimum"
                value={parameters.range.twoThetaMin}
                min={0}
                max={180}
                step={0.1}
                unit="° 2θ"
                onChange={(twoThetaMin) => updateParameterStage('range', { twoThetaMin })}
              />
              <XRDNumberField
                label="2θ maximum"
                value={parameters.range.twoThetaMax}
                min={0}
                max={180}
                step={0.1}
                unit="° 2θ"
                onChange={(twoThetaMax) => updateParameterStage('range', { twoThetaMax })}
              />
              <XRDReadOnlyField label="Radiation source" value={getXrdRadiationSourceLabel(parameters.radiation.source)} />
              <XRDNumberField
                label="Wavelength"
                value={parameters.radiation.wavelengthAngstrom}
                min={0}
                step={0.0001}
                unit="Å"
                onChange={(wavelengthAngstrom) => updateParameterStage('radiation', { wavelengthAngstrom })}
              />
            </div>
          </XRDParameterSection>
        );
      case 'baseline':
        return (
          <XRDParameterSection title="Baseline" icon={<GitBranch size={13} />}>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <XRDSelectField
                  label="Method"
                  value={parameters.baseline.method}
                  options={XRD_BASELINE_METHOD_OPTIONS}
                  onChange={(method) => updateParameterStage('baseline', { method: method as XRDBaselineMethod })}
                />
              </div>
            </div>
            <details className="text-xs text-text-muted">
              <summary className="cursor-pointer font-medium focus-visible:outline focus-visible:outline-primary">Baseline method details</summary>
              <p className="mt-2">Asymmetric LS is unavailable in the browser and fails explicitly. Lambda and p are configuration only; supported browser baselines use their existing fixed settings.</p>
              <div className="mt-3 grid grid-cols-2 gap-3">
              <XRDNumberField
                label="Lambda"
                disabled={!backendConfigured}
                value={parameters.baseline.lambda}
                min={0}
                step={1000}
                onChange={(lambda) => updateParameterStage('baseline', { lambda })}
              />
              <XRDNumberField
                label="p"
                disabled={!backendConfigured}
                value={parameters.baseline.p}
                min={0}
                max={1}
                step={0.01}
                onChange={(p) => updateParameterStage('baseline', { p })}
              />
              </div>
            </details>
          </XRDParameterSection>
        );
      case 'smooth':
        return (
          <XRDParameterSection title="Smoothing" icon={<GitBranch size={13} />}>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <XRDSelectField
                  label="Method"
                  value={parameters.smoothing.method}
                  options={XRD_SMOOTHING_METHOD_OPTIONS}
                  onChange={(method) => updateParameterStage('smoothing', { method: method as XRDSmoothingMethod })}
                />
              </div>
              {parameters.smoothing.method !== 'none' && <XRDNumberField
                label="Window size"
                value={parameters.smoothing.windowSize}
                min={1}
                max={51}
                step={2}
                onChange={(windowSize) => updateParameterStage('smoothing', { windowSize })}
              />}
              {parameters.smoothing.method === 'savitzky_golay' && <XRDNumberField
                label="Polynomial order"
                value={parameters.smoothing.polynomialOrder}
                min={0}
                step={1}
                onChange={(polynomialOrder) => updateParameterStage('smoothing', { polynomialOrder })}
              />}
            </div>
            <details className="text-xs text-text-muted"><summary className="cursor-pointer font-medium focus-visible:outline focus-visible:outline-primary">Smoothing requirements</summary><p className="mt-2">Moving Average uses a point window. Savitzky–Golay requires evenly spaced, distinct coordinates and an order below the odd window size; irregular sources fail without resampling or substitution. Inactive values are retained when the method changes.</p></details>
          </XRDParameterSection>
        );
      case 'peaks':
        return (
          <XRDParameterSection title="Peak detection" icon={<Search size={13} />}>
            <p className="mb-2 text-xs text-text-muted">Height and prominence ratios use the max-normalized processed trace. Recorded thresholds are applied directly; detection is not profile fitting.</p>
            <div className="grid grid-cols-2 gap-2">
              <XRDNumberField
                label="Min prominence"
                value={parameters.peakDetection.minProminence}
                min={0}
                max={1}
                step={0.01}
                unit="ratio"
                onChange={(minProminence) => updateParameterStage('peakDetection', { minProminence })}
              />
              <XRDNumberField
                label="Min distance"
                value={parameters.peakDetection.minDistanceDeg}
                min={0}
                step={0.01}
                unit="° 2θ"
                onChange={(minDistanceDeg) => updateParameterStage('peakDetection', { minDistanceDeg })}
              />
              <XRDNumberField
                label="Min height ratio"
                value={parameters.peakDetection.minHeightRatio}
                min={0}
                max={1}
                step={0.01}
                unit="ratio"
                onChange={(minHeightRatio) => updateParameterStage('peakDetection', { minHeightRatio })}
              />
              <XRDNumberField
                label="Max peak count"
                value={parameters.peakDetection.maxPeakCount}
                min={1}
                step={1}
                onChange={(maxPeakCount) => updateParameterStage('peakDetection', { maxPeakCount })}
              />
            </div>
          </XRDParameterSection>
        );
      case 'fit':
        return (
          <XRDParameterSection title="Peak fitting configuration" icon={<Sparkles size={13} />}>
            <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">Reprocess Peaks measures detected peak breadth. It does not execute profile fitting or crystallite-size/strain calculations from these controls.</p>
            <fieldset disabled={!backendConfigured} className="grid grid-cols-2 gap-2 disabled:opacity-70">
              <div className="col-span-2">
                <XRDSelectField
                  label="Model"
                  value={parameters.peakFitting.model}
                  options={XRD_PEAK_FIT_MODEL_OPTIONS}
                  onChange={(model) => updateParameterStage('peakFitting', { model: model as XRDPeakFitModel })}
                />
              </div>
              <XRDNumberField
                label="Fit window"
                value={parameters.peakFitting.fitWindowDeg}
                min={0}
                step={0.1}
                unit="deg"
                onChange={(fitWindowDeg) => updateParameterStage('peakFitting', { fitWindowDeg })}
              />
              <XRDNumberField
                label="Max iterations"
                value={parameters.peakFitting.maxIterations}
                min={1}
                step={1}
                onChange={(maxIterations) => updateParameterStage('peakFitting', { maxIterations })}
              />

              <div className="col-span-2 flex items-center justify-between border-t border-border pt-2 mt-1">
                <span className="text-xs font-semibold text-text-muted">Refinement constraints</span>
              </div>
              <div className="col-span-2">
                <XRDToggleField
                  label="Refine FWHM"
                  checked={parameters.peakFitting.refineFWHM ?? true}
                  onChange={(refineFWHM) => updateParameterStage('peakFitting', { refineFWHM })}
                />
              </div>
              <div className="col-span-2">
                <XRDToggleField
                  label="Refine peak shape (eta)"
                  checked={parameters.peakFitting.refineShape ?? true}
                  onChange={(refineShape) => updateParameterStage('peakFitting', { refineShape })}
                />
              </div>

              <div className="col-span-2 flex items-center justify-between border-t border-border pt-2 mt-1">
                <span className="text-xs font-semibold text-text-muted">Microstructure configuration</span>
              </div>
              <div className="col-span-2">
                <XRDToggleField
                  label="Calculate crystallite size"
                  checked={parameters.peakFitting.calculateCrystalliteSize}
                  onChange={(calculateCrystalliteSize) => updateParameterStage('peakFitting', { calculateCrystalliteSize })}
                />
              </div>
              {parameters.peakFitting.calculateCrystalliteSize && (
                <>
                  <XRDNumberField
                    label="Scherrer constant (K)"
                    value={parameters.peakFitting.scherrerConstant ?? 0.89}
                    min={0.5}
                    max={1.5}
                    step={0.01}
                    onChange={(scherrerConstant) => updateParameterStage('peakFitting', { scherrerConstant })}
                  />
                  <XRDNumberField
                    label="Instrumental broadening"
                    value={parameters.peakFitting.instrumentalBroadening ?? 0.05}
                    min={0}
                    max={2}
                    step={0.01}
                    unit="deg"
                    onChange={(instrumentalBroadening) => updateParameterStage('peakFitting', { instrumentalBroadening })}
                  />
                </>
              )}
              <div className="col-span-2">
                <XRDToggleField
                  label="Calculate microstrain"
                  checked={parameters.peakFitting.calculateMicrostrain ?? false}
                  onChange={(calculateMicrostrain) => updateParameterStage('peakFitting', { calculateMicrostrain })}
                />
              </div>
            </fieldset>
          </XRDParameterSection>
        );
      case 'match_ref':
        return (
          <XRDReferenceMatchPanel
            referenceSetId={parameters.referenceMatch.referenceSetId}
            knownElements={datasetContext.knownElements.join(', ')}
            declaredPhases={datasetContext.declaredPhases.join(', ')}
            onKnownElementsChange={updateKnownElements}
            onDeclaredPhasesChange={updateDeclaredPhases}
            enabled={parameters.referenceMatch.enabled}
            matchMode={parameters.referenceMatch.matchMode}
            referenceSource={parameters.referenceMatch.referenceSource}
            candidatePhaseIds={parameters.referenceMatch.candidatePhaseIds}
            toleranceTwoTheta={parameters.referenceMatch.toleranceTwoTheta}
            minMatchedPeaks={parameters.referenceMatch.minMatchedPeaks}
            minCoverageRatio={parameters.referenceMatch.minCoverageRatio}
            minScore={parameters.referenceMatch.minScore}
            useRelativeIntensity={parameters.referenceMatch.useRelativeIntensity}
            intensityToleranceRatio={parameters.referenceMatch.intensityToleranceRatio}
            allowUnknownSearch={parameters.referenceMatch.allowUnknownSearch}
            allowIdentityClaim={parameters.referenceMatch.allowIdentityClaim}
            allowPhasePurityClaim={parameters.referenceMatch.allowPhasePurityClaim}
            matchModeOptions={XRD_MATCH_MODE_OPTIONS}
            referenceSourceOptions={XRD_REFERENCE_SOURCE_OPTIONS}
            analysisMode={industryFilter}
            analysisModeOptions={[
              { value: 'All', label: 'Standard' },
              { value: 'Semiconductors', label: 'Semiconductors' },
              { value: 'Energy Storage', label: 'Energy Storage' },
              { value: 'Pharmaceuticals', label: 'Pharmaceuticals' },
              { value: 'Advanced Ceramics', label: 'Advanced Ceramics' },
            ]}
            onEnabledChange={(enabled) => updateParameterStage('referenceMatch', { enabled })}
            onMatchModeChange={(matchMode) => updateParameterStage('referenceMatch', { matchMode: matchMode as XRDMatchMode })}
            onReferenceSourceChange={updateReferenceSource}
            onAnalysisModeChange={onIndustryFilterChange}
            onCandidatePhaseIdsChange={updateCandidatePhaseIds}
            onToleranceTwoThetaChange={(toleranceTwoTheta) => updateParameterStage('referenceMatch', { toleranceTwoTheta })}
            onMinMatchedPeaksChange={(minMatchedPeaks) => updateParameterStage('referenceMatch', { minMatchedPeaks })}
            onMinCoverageRatioChange={(minCoverageRatio) => updateParameterStage('referenceMatch', { minCoverageRatio })}
            onMinScoreChange={(minScore) => updateParameterStage('referenceMatch', { minScore })}
            onUseRelativeIntensityChange={(useRelativeIntensity) => updateParameterStage('referenceMatch', { useRelativeIntensity })}
            onIntensityToleranceRatioChange={(intensityToleranceRatio) => updateParameterStage('referenceMatch', { intensityToleranceRatio })}
            onAllowUnknownSearchChange={(allowUnknownSearch) => updateParameterStage('referenceMatch', { allowUnknownSearch })}
            requireReferenceSetForMatch={parameters.boundary.requireReferenceSetForMatch}
            requireSampleContextForTargetedMatch={parameters.boundary.requireSampleContextForTargetedMatch}
            onRequireReferenceSetForMatchChange={(requireReferenceSetForMatch) => updateParameterStage('boundary', { requireReferenceSetForMatch })}
            onRequireSampleContextForTargetedMatchChange={(requireSampleContextForTargetedMatch) => updateParameterStage('boundary', { requireSampleContextForTargetedMatch })}
          />
        );
      case 'local_ref':
        return (
          <XRDLocalReferencePanel
            storageIssue={getXrdLocalReferenceStorageIssue()}
            parsePreview={localReferenceParsePreview}
            validationLevel={localReferenceValidationLevel}
            validationLevelLabel={getXrdLocalReferenceValidationLevelLabel(localReferenceValidationLevel)}
            canSavePreview={canSaveLocalReferencePreview}
            saveStatus={localReferenceSaveStatus}
            previewIssueCount={localReferencePreviewIssueCount}
            previewIssues={localReferencePreviewIssues}
            savedDrafts={localReferenceDrafts}
            latestDraft={latestLocalReferenceDraft}
            latestDraftEligible={latestLocalReferenceDraftEligible}
            latestDraftApprovedForBackend={latestLocalReferenceDraftApprovedForBackend}
            latestDraftBlockers={latestLocalReferenceDraftBlockers}
            approvalStatusLabel={localReferenceApprovalStatusLabel}
            backendUseStatusLabel={localReferenceBackendUseStatus}
            useLocalReferenceForBackend={useLocalReferenceForBackend}
            curatedReferenceSetId={parameters.referenceMatch.referenceSetId}
            plannedLocalReferences={PLANNED_XRD_LOCAL_REFERENCES}
            previewSupportedFormats={XRD_LOCAL_REFERENCE_PREVIEW_SUPPORTED_FORMATS}
            selectableFormats={XRD_LOCAL_REFERENCE_SELECTABLE_FORMATS}
            expectedColumns={XRD_LOCAL_REFERENCE_EXPECTED_COLUMNS}
            statusPreview={XRD_LOCAL_REFERENCE_STATUS_PREVIEW}
            onFileChange={handleLocalReferenceFileChange}
            onSavePreview={handleSaveLocalReferencePreview}
            onClearPreview={handleClearLocalReferencePreview}
            onDeleteDraft={handleDeleteLocalReferenceDraft}
            onApproveDraft={handleApproveLocalReferenceDraft}
            onRejectDraft={handleRejectLocalReferenceDraft}
            onToggleUseForBackend={onUseLocalReferenceForBackendChange}
            formatFileKind={formatXrdReferenceFileKind}
            formatTimestamp={formatXrdLocalReferenceTimestamp}
            formatNumber={formatReferenceMatchNumber}
            formatCifConversionMode={formatXrdCifConversionMode}
            formatCifCellParameters={formatXrdCifCellParameters}
            formatXrdmlRange={formatXrdmlRange}
            formatXrdmlStep={formatXrdmlStep}
            formatXrdmlIntensityRange={formatXrdmlIntensityRange}
            getValidationStatusLabel={getXrdLocalReferenceValidationStatusLabel}
          />
        );
      case 'history':
        return (
          <ParameterHistoryPanel
            projectId={projectId ?? null}
            technique="xrd"
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-2  ">
      {panelIds.map((panelId) => {
        return (
          <div
            key={panelId}
            id={`param-panel-${panelId}`}
            className="rounded"
          >
            {panelId === 'local_ref' ? <details><summary className="cursor-pointer text-xs font-semibold">Local reference import and review</summary>{renderPanelElement(panelId)}</details> : renderPanelElement(panelId)}
          </div>
        );
      })}
    </div>
  );
}

function XRDFieldLabel({ label, unit }: { label: string; unit?: string }) {
  return (
    <span className="flex items-center justify-between gap-2 text-xs font-semibold   text-text-muted">
      {label}
      {unit && <span className="normal-case tracking-normal">{unit}</span>}
    </span>
  );
}

function XRDTextField({
  label,
  value,
  onChange,
  placeholder,
  variant = 'default',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  variant?: 'default' | 'compact';
}) {
  if (variant === 'compact') {
    return (
      <label className="block">
        <XRDFieldLabel label={label} />
        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="mt-0.5 h-8 w-full rounded border border-border bg-white px-2 text-sm font-semibold text-text-main placeholder:font-medium placeholder:text-text-muted focus:border-primary focus:outline-none"
        />
      </label>
    );
  }

  return (
    <label className="block">
      <XRDFieldLabel label={label} />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="mt-1 h-8 w-full rounded border border-border bg-white px-2 text-sm font-semibold text-text-main placeholder:font-medium placeholder:text-text-muted focus:border-primary focus:outline-none"
      />
    </label>
  );
}

function XRDNumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <XRDFieldLabel label={label} unit={unit} />
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(parseXrdNumberInput(event.target.value, value))}
        className="mt-1 h-8 w-full rounded border border-border bg-white px-2 text-sm font-semibold text-text-main focus:border-primary focus:outline-none"
      />
    </label>
  );
}

function XRDSelectField<TValue extends string>({
  label,
  value,
  options,
  onChange,
  variant = 'default',
}: {
  label: string;
  value: TValue;
  options: XRDParameterOption<TValue>[];
  onChange: (value: TValue) => void;
  variant?: 'default' | 'compact';
}) {
  if (variant === 'compact') {
    return (
      <label className="block">
        <XRDFieldLabel label={label} />
        <select
          value={value}
          aria-label={label}
          onChange={(event) => onChange(event.target.value as TValue)}
          className="mt-0.5 h-8 w-full rounded border border-border bg-white px-2 text-sm font-semibold text-text-main focus:border-primary focus:outline-none"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label className="block">
      <XRDFieldLabel label={label} />
      <select
        value={value}
        aria-label={label}
        onChange={(event) => onChange(event.target.value as TValue)}
        className="mt-1 h-8 w-full rounded border border-border bg-white px-2 text-sm font-semibold text-text-main focus:border-primary focus:outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function XRDReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="block">
      <XRDFieldLabel label={label} />
      <div className="mt-1 flex h-8 items-center rounded border border-border bg-slate-50 px-2 text-sm text-text-main">
        {value}
      </div>
    </div>
  );
}

function XRDToggleField({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="rounded border border-border bg-background px-2 py-1.5">
      <XRDFieldLabel label={label} />
      {checked ? (
        <button
          type="button"
          role="switch"
          aria-checked="true"
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`mt-1 inline-flex h-8 w-full items-center justify-between rounded border px-2 text-xs font-semibold ${disabled
            ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
        >
          <span>Enabled</span>
          <span className="h-4 w-8 rounded-full p-0.5 bg-emerald-500">
            <span className="block h-3 w-3 rounded-full bg-white transition-transform translate-x-4" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked="false"
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`mt-1 inline-flex h-8 w-full items-center justify-between rounded border px-2 text-xs font-semibold ${disabled
            ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
            : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
        >
          <span>Disabled</span>
          <span className="h-4 w-8 rounded-full p-0.5 bg-slate-300">
            <span className="block h-3 w-3 rounded-full bg-white transition-transform translate-x-0" />
          </span>
        </button>
      )}
    </div>
  );
}

function XRDStatusText({
  tone,
  children,
}: {
  tone: 'neutral' | 'info' | 'warning';
  children: React.ReactNode;
}) {
  const className = tone === 'warning'
    ? 'border-amber-200 bg-amber-50 text-amber-800'
    : tone === 'info'
      ? 'border-blue-200 bg-blue-50 text-blue-900'
      : 'border-slate-200 bg-slate-50 text-text-muted';

  return (
    <p className={`rounded border px-2 py-1.5 text-xs leading-relaxed ${className}`}>
      {children}
    </p>
  );
}

function GraphLayoutPanel({
  paneLayout,
  onPreset,
  onRestore,
  onWidthChange,
}: {
  paneLayout: PaneLayoutState;
  onPreset: (preset: 'balanced' | 'wideGraph' | 'wideControls' | 'focusGraph') => void;
  onRestore: () => void;
  onWidthChange: (width: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Panel title="Pane layout" icon={<Layers size={13} />}>
        <div className="space-y-2">
          <div>
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-text-muted">
              <span>Right panel width</span>
              <span>{paneLayout.rightPanelWidth}px</span>
            </div>
            <input
              type="range"
              min={RIGHT_PANEL_MIN_WIDTH}
              max={RIGHT_PANEL_MAX_WIDTH}
              step={10}
              value={paneLayout.rightPanelWidth}
              aria-label="Right panel width"
              onChange={(event) => onWidthChange(Number(event.target.value))}
              className="mt-1 w-full accent-blue-600"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onPreset('balanced')}
              className="h-8 rounded border border-border bg-background px-2 text-[11px] font-bold text-text-main hover:bg-surface-hover"
            >
              Balanced
            </button>
            <button
              type="button"
              onClick={() => onPreset('wideGraph')}
              className="h-8 rounded border border-border bg-background px-2 text-[11px] font-bold text-text-main hover:bg-surface-hover"
            >
              Wide Graph
            </button>
            <button
              type="button"
              onClick={() => onPreset('wideControls')}
              className="h-8 rounded border border-border bg-background px-2 text-[11px] font-bold text-text-main hover:bg-surface-hover"
            >
              Wide Controls
            </button>
            <button
              type="button"
              onClick={() => onPreset('focusGraph')}
              className="h-8 rounded bg-primary px-2 text-[11px] font-bold text-white hover:bg-primary/90"
            >
              Focus Graph
            </button>
          </div>
        </div>
      </Panel>

      <Panel title="Saved layout state" icon={<Save size={13} />}>
        <div className="space-y-1 text-[11px]">
          <Metric label="Collapsed" value={paneLayout.rightPanelCollapsed ? 'Yes' : 'No'} />
          <Metric label="Focus mode" value={paneLayout.graphFocusMode ? 'Enabled' : 'Disabled'} />
          <Metric label="Last saved" value={new Date(paneLayout.lastUpdatedAt).toLocaleString()} />
        </div>
        <button
          type="button"
          onClick={onRestore}
          className="mt-2 h-8 w-full rounded border border-border bg-background px-2 text-[11px] font-bold text-text-main hover:bg-surface-hover"
        >
          Restore layout
        </button>
      </Panel>

      <Panel title="Graph toolbar" icon={<Search size={13} />}>
        <p className="text-[11px] leading-relaxed text-text-muted">
          Pan, Zoom, Select, Reset, and Fit to data stay visible as compact graph controls. Save View, Export Graph, Focus Graph, link, and layout commands are grouped under Actions.
        </p>
      </Panel>
    </div>
  );
}

function TracePanel({
  config,
  project,
  datasetLabel,
  evidenceSourceId,
  traceId,
  datasetStatus,
  sessionState,
  xrdProjection,
}: {
  config: TechniqueWorkspaceConfig;
  project: RegistryProject | null;
  datasetLabel: string;
  evidenceSourceId?: string;
  traceId: string;
  datasetStatus: string;
  sessionState: WorkspaceSessionState;
  xrdProjection?: ReturnType<typeof projectXrdStageStates>;
}) {
  return (
    <div className="space-y-2">
      <Panel title="Source dataset" icon={<Database size={13} />}>
        <Metric label="Dataset" value={datasetLabel} literal />
        <Metric label="Registry ID" value={traceId} literal />
        <Metric label="Project" value={project?.title || 'No project linked'} literal />
      </Panel>
      <Panel title={xrdProjection ? "Recorded workflow evidence" : "Processing pipeline trace"} icon={<GitBranch size={13} />}>
        <div className="space-y-1.5">
          {config.pipeline.map((step, index) => (
            <div key={step.id} className="flex items-start gap-2 text-[10px]">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-600">{index + 1}</span>
              <div>
                <p className="font-bold text-text-main">{step.label}</p>
                <p className="text-text-muted">
                  {xrdProjection ? xrdProjection.stages[step.id]?.label ?? 'Not recorded' : `${formatStateLabel(sessionState.pipelineStates[step.id] ?? 'pending')} · ${step.summary}`}
                  {xrdProjection?.stages[step.id]?.configuration === 'changed' ? ' — draft changed' : xrdProjection?.stages[step.id]?.dependency === 'draft_changed' ? ' — upstream draft changed' : ''}
                </p>
              </div>
            </div>
          ))}
        </div>
      </Panel>
      {xrdProjection && <div className="space-y-1 text-xs" aria-label="Selected workflow trace"><p>{xrdProjection.persistence}. Independent stage outputs: not recorded.</p>{xrdProjection.executionLog.map((entry, index) => <p key={index}>{entry.step}: {entry.status} — {entry.summary}</p>)}</div>}
      <Panel title={xrdProjection ? "Session activity (not execution evidence)" : "Processing log"} icon={<FileText size={13} />}>
        <div className="space-y-1.5">
          {sessionState.processingLog.map((entry) => (
            <div key={entry.id} className="rounded bg-background px-2 py-1.5 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-text-main">{entry.timeLabel}</span>
                <span className="text-text-muted">{config.label}</span>
              </div>
              <p className="mt-0.5 text-text-muted">{entry.message}</p>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Registry references" icon={<FileText size={13} />}>
        <Metric label="Evidence source" value={evidenceSourceId || 'Evidence required'} />
        <Metric label="Workspace context" value={traceId} />
        <Metric label="Evidence status" value={datasetStatus} />
      </Panel>
    </div>
  );
}

function Panel({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded border border-border bg-background p-2">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-main">
        <span className="text-primary">{icon}</span>
        {title}
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value, literal = false }: { label: string; value: React.ReactNode; literal?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-2 text-[10px]">
      <span className="shrink-0 font-bold uppercase tracking-wide text-text-muted">{label}</span>
      <span className={`${typeof value === 'string' && value.length > 32 ? 'text-left' : 'text-right'} font-semibold text-text-main`}>
        {typeof value === 'string' && !literal ? formatChemicalFormula(value) : value}
      </span>
    </div>
  );
}

function XRDParameterSection({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return <section className="border-t border-border pt-3 first:border-t-0 first:pt-0"><h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-main"><span className="text-primary">{icon}</span>{title}</h3><div className="space-y-3 text-xs leading-relaxed">{children}</div></section>;
}
