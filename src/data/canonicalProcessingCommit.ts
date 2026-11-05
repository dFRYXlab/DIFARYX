import {
  saveProcessingRun,
  saveEvidence,
  type Technique,
  type ProcessingRun,
  type Evidence,
  type EvidenceRole,
  type ClaimStatus,
  type DemoPeak,
  type SpectrumPoint,
} from './demoProjects';
import {
  createAnalysisSession,
  getAnalysisSession,
  getAnalysisSessions,
  saveAnalysisSession,
  ANALYSIS_SESSION_STORAGE_KEY,
  type AnalysisSession,
  type AnalysisFeature,
  type ProcessingPipelineStep,
  type ProcessingParameter,
} from './analysisSessions';
import {
  updateUploadedRunProcessingResults,
  getUploadedRunById,
  UPLOADED_SIGNAL_RUNS_KEY,
  type TechniqueFeature,
  type EvidenceQuality,
} from './uploadedSignalRuns';
import { resolveXpsProcessingAlgorithmVersion } from './xpsDemoData';
import { scopedRecordKey, observeRecordWrites } from '../utils/recordNamespace';
import { cacheCompleteUploadedRun } from './canonicalScientificCache';

export interface CanonicalDetectedFeature {
  id?: string;
  label: string;
  position: number;
  intensity: number;
  relativeIntensity?: number;
  prominence?: number;
  fwhm?: number;
  area?: number;
  context?: string;
  assignment?: string;
  confidence?: number;
  values?: Record<string, string>;
  metadata?: Record<string, unknown>;
}

export interface CommitTechniqueProcessingRunInput {
  projectId?: string | null;
  sessionId?: string | null;
  datasetId: string;
  technique: Technique;
  source: 'demo' | 'user_uploaded';
  mode?: 'quick' | 'project' | 'demo';
  sampleName?: string;
  projectName?: string;
  fileName: string;
  parameters: Record<string, unknown>;
  outputData: SpectrumPoint[];
  detectedFeatures: CanonicalDetectedFeature[];
  evidenceRole?: EvidenceRole;
  matchResult?: {
    phase: string;
    claimStatus: ClaimStatus;
    matchedPeaks: number;
    missingPeaks: string[];
    unexplainedPeaks: string[];
    caveat: string;
  };
  processingLog: string[];
  evidenceQuality?: EvidenceQuality;
  parameterSnapshot?: Record<string, unknown>;
  uploadedRunId?: string;
  createSessionIfMissing?: boolean;
  processingAlgorithmVersion?: string;

  // Background method execution provenance (XPS-C2B-3B)
  requestedBackgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  effectiveBackgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  backgroundConverged?: boolean;
  backgroundIterations?: number;
  backgroundStatus?: 'CONVERGED' | 'DEGRADED_FALLBACK';
  fallbackReason?: string;
}

export interface CommitTechniqueProcessingRunResult {
  processingRun: ProcessingRun;
  evidence: Evidence[];
  analysisSession: AnalysisSession | null;
  uploadedRunUpdated: boolean;
}

/** Existing catalogs only; this recovery context is never persisted. */
export function captureLocalProcessingStorage(): { storage: Storage; before: Array<[string, string | null]> } {
  const storage = typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage;
  const keys = ['difaryx-demo-processing-runs', 'difaryx-demo-evidence', ANALYSIS_SESSION_STORAGE_KEY, UPLOADED_SIGNAL_RUNS_KEY];
  return { storage, before: keys.map(key => { const ownedKey = scopedRecordKey(key); return [ownedKey, storage.getItem(ownedKey)]; }) };
}
export function restoreLocalProcessingStorage(snapshot: ReturnType<typeof captureLocalProcessingStorage>, intended: ReadonlyMap<string, string | null>): boolean {
  let restored = true;
  for (const [key, value] of snapshot.before) {
    try {
      const current = snapshot.storage.getItem(key);
      if (current === value) continue;
      if (current !== intended.get(key)) { restored = false; continue; }
      if (value === null) snapshot.storage.removeItem(key); else snapshot.storage.setItem(key, value);
      if (snapshot.storage.getItem(key) !== value) restored = false;
    } catch { restored = false; }
  }
  return restored;
}

/**
 * Technique boundary constraints per DIFARYX Scientific Operating Guide.
 * Avoids overclaiming while establishing clear empirical ground.
 */
export function getTechniqueLimitations(technique: Technique): string {
  switch (technique) {
    case 'XRD':
      return 'Crystallographic evidence; does not independently confirm phase purity, bulk stoichiometry, or performance.';
    case 'XPS':
      return 'Surface-specific oxidation state and elemental evidence; does not determine bulk composition or crystal structure.';
    case 'FTIR':
      return 'Bonding and functional group evidence; does not independently determine crystal structure or phase purity.';
    case 'Raman':
      return 'Vibrational fingerprint and local symmetry evidence; does not replace crystallographic phase validation.';
    default:
      return 'Signal observation evidence; material-specific conclusions require complementary technique validation.';
  }
}

/**
 * Format human-readable parameter labels from identifier keys.
 */
function formatParameterLabel(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]/g, ' ')
    .trim()
    .replace(/^./, (str) => str.toUpperCase());
}

/**
 * One Scientific Execution -> One Canonical Commit.
 * Synchronously commits runner results to:
 * 1. ProcessingRun (difaryx-demo-processing-runs)
 * 2. Evidence (difaryx-demo-evidence)
 * 3. AnalysisSession (difaryx-analysis-sessions-v1)
 * 4. UploadedSignalRun (difaryx-uploaded-signal-runs, if uploaded context)
 */
export function commitTechniqueProcessingRun(
  input: CommitTechniqueProcessingRunInput
): CommitTechniqueProcessingRunResult {
  let before: Array<[string, string | null]>;
  let storage: Storage;
  try {
    ({ storage, before } = captureLocalProcessingStorage());
  } catch { throw new Error('Local scientific storage is unavailable. No result was saved.'); }
  const previousSource = input.source === 'user_uploaded' ? getUploadedRunById(input.uploadedRunId ?? input.datasetId) : undefined;
  const snapshots = new Map(before);
  const intended = new Map<string, string>();
  const stopObserving = observeRecordWrites((target, key, value) => {
    if (!snapshots.has(key)) return;
    const expected = intended.has(key) ? intended.get(key) : snapshots.get(key);
    if (target.getItem(key) !== expected) throw new Error('Local scientific catalog changed during Save; no overwrite was authorized.');
    intended.set(key, value);
  });
  try {
    const committed = commitLocalProcessingRun(input);
    if (input.source === 'user_uploaded' && input.technique !== 'XRD' && !committed.uploadedRunUpdated) throw new Error('Uploaded result storage did not acknowledge the save');
    return committed;
  } catch (reason) {
    stopObserving();
    // One bounded rollback of these existing catalogs; no journal, retry or recovery subsystem.
    const restored = restoreLocalProcessingStorage({ storage, before }, intended);
    if (previousSource && restored) cacheCompleteUploadedRun(previousSource);
    if (!restored) throw new Error('Local scientific save was not acknowledged and previous records could not be fully restored. Stop editing this dataset and review storage availability.');
    if (reason instanceof Error && reason.message.includes('does not match')) throw reason;
    throw new Error('Local result could not be saved. Previous scientific records were preserved.');
  } finally { stopObserving(); }
}

function commitLocalProcessingRun(input: CommitTechniqueProcessingRunInput): CommitTechniqueProcessingRunResult {
  // Reject stale/cross-source upload commits before any local record is written.
  if (input.source === 'user_uploaded' && input.technique !== 'XRD') {
    const runId = input.uploadedRunId ?? input.datasetId;
    const source = getUploadedRunById(runId);
    const session = (input.sessionId ? getAnalysisSession(input.sessionId) : null)
      ?? getAnalysisSessions().find(item => item.analysisId === input.datasetId || item.uploadedRunId === input.datasetId);
    if (!source || source.id !== input.datasetId || source.technique !== input.technique
      || (source.projectId ? source.projectId !== input.projectId : Boolean(input.projectId)) || source.canonicalResult
      || (session && (session.technique !== input.technique.toLowerCase()
        || session.uploadedRunId !== source.id
        || (input.projectId && session.projectId && session.projectId !== input.projectId)))) {
      throw new Error('Processing source does not match the selected dataset, technique or project. No result was saved.');
    }
  }
  const limitation = getTechniqueLimitations(input.technique);
  const effectiveProjectId = input.projectId ?? (input.source === 'demo' ? 'demo-project' : 'user-workspace');

  // 1. Commit Evidence
  const createdEvidence: Evidence[] = [];

  if (input.matchResult) {
    const claim = input.matchResult.claimStatus === 'inconclusive'
      ? `Best-scoring ${input.technique} reference candidate: ${input.matchResult.phase}; assignment remains inconclusive`
      : `${input.technique} evidence supports ${input.matchResult.phase}`;
    const matchEvidence = saveEvidence({
      technique: input.technique,
      datasetId: input.datasetId,
      claim,
      evidenceRole: input.evidenceRole ?? 'primary',
      support: `Matched ${input.matchResult.matchedPeaks} peaks with ${input.matchResult.claimStatus.replace(/_/g, ' ')} confidence.`,
      limitations: input.matchResult.caveat || limitation,
    });
    createdEvidence.push(matchEvidence);
  }

  // Persist top detected features as supporting evidence (up to 8 features to preserve storage hygiene)
  const representativeFeatures = input.detectedFeatures.slice(0, 8);
  representativeFeatures.forEach((feat) => {
    const claim = feat.assignment && feat.assignment !== 'Unassigned'
      ? `${input.technique} assignment at ${feat.position.toFixed(1)}: ${feat.assignment}`
      : `${input.technique} feature detected at ${feat.position.toFixed(1)}`;
    const supportParts = [
      `Position: ${feat.position.toFixed(2)}`,
      `Intensity: ${feat.intensity.toFixed(1)}`,
    ];
    if (feat.relativeIntensity !== undefined) {
      supportParts.push(`Relative intensity: ${feat.relativeIntensity.toFixed(1)}%`);
    }
    if (feat.prominence !== undefined) {
      supportParts.push(`Prominence: ${feat.prominence.toFixed(1)}`);
    }
    if (feat.confidence !== undefined) {
      const confPercent = feat.confidence <= 1 ? (feat.confidence * 100).toFixed(0) : feat.confidence.toFixed(0);
      supportParts.push(`Confidence: ${confPercent}%`);
    }

    const featureEvidence = saveEvidence({
      technique: input.technique,
      datasetId: input.datasetId,
      claim,
      evidenceRole: 'supporting',
      support: supportParts.join('; '),
      limitations: limitation,
    });
    createdEvidence.push(featureEvidence);
  });

  // 2. Commit ProcessingRun
  const demoPeaks: DemoPeak[] = input.detectedFeatures.map((f) => ({
    position: f.position,
    intensity: f.intensity,
    relativeIntensity: f.relativeIntensity ?? 100,
    fwhm: f.fwhm,
    label: f.label,
  }));

  const sanitizedRunParameters: Record<string, string | number | boolean> = {};
  Object.entries(input.parameters).forEach(([k, v]) => {
    if (v === undefined || v === null) return;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      sanitizedRunParameters[k] = v;
    } else if (Array.isArray(v)) {
      sanitizedRunParameters[k] = v.join(', ');
    } else {
      sanitizedRunParameters[k] = JSON.stringify(v);
    }
  });

  // Provenance version: runner is the write-time source of truth for new executions.
  // Direct/manual callers that omit processingAlgorithmVersion for XPS are handled explicitly via legacy compatibility fallback.
  // Non-XPS executions without an explicit version remain undefined.
  const processingAlgorithmVersion = input.processingAlgorithmVersion
    ?? (input.technique === 'XPS' ? resolveXpsProcessingAlgorithmVersion(undefined) : undefined);

  const processingRun = saveProcessingRun({
    projectId: effectiveProjectId,
    datasetId: input.datasetId,
    technique: input.technique,
    parameters: sanitizedRunParameters,
    outputData: input.outputData,
    detectedFeatures: demoPeaks,
    evidence: createdEvidence,
    log: input.processingLog,
    matchResult: input.matchResult,
    ...(processingAlgorithmVersion ? { processingAlgorithmVersion } : {}),
    // Background method execution provenance (XPS-C2B-3B)
    ...(input.requestedBackgroundMethod ? { requestedBackgroundMethod: input.requestedBackgroundMethod } : {}),
    ...(input.effectiveBackgroundMethod ? { effectiveBackgroundMethod: input.effectiveBackgroundMethod } : {}),
    ...(input.backgroundConverged !== undefined ? { backgroundConverged: input.backgroundConverged } : {}),
    ...(input.backgroundIterations !== undefined ? { backgroundIterations: input.backgroundIterations } : {}),
    ...(input.backgroundStatus ? { backgroundStatus: input.backgroundStatus } : {}),
    ...(input.fallbackReason ? { fallbackReason: input.fallbackReason } : {}),
  });

  // 3. Commit AnalysisSession
  let updatedAnalysisSession: AnalysisSession | null = null;
  const targetSession = (input.sessionId ? getAnalysisSession(input.sessionId) : null) ??
    getAnalysisSessions().find((s) => s.analysisId === input.datasetId || s.uploadedRunId === input.datasetId) ??
    (input.createSessionIfMissing ? (() => {
      const created = createAnalysisSession(input.technique.toLowerCase() as 'xrd' | 'xps' | 'ftir' | 'raman', input.fileName);
      return saveAnalysisSession({
        ...created,
        title: `${input.technique} analysis - ${input.fileName}`,
        source: input.source === 'user_uploaded' ? 'user_uploaded' : 'project_lab',
        origin: input.source === 'user_uploaded' ? 'quick-analysis' : 'project-lab',
        projectId: effectiveProjectId,
        projectName: input.projectName ?? input.sampleName ?? effectiveProjectId,
      });
    })() : null);

  if (targetSession) {
    const finalParams: ProcessingParameter[] = [...(targetSession.processingParameters ?? [])];
    Object.entries(input.parameters).forEach(([key, val]) => {
      const stringVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
      const param: ProcessingParameter = {
        id: key,
        label: formatParameterLabel(key),
        value: stringVal,
        unit: '',
      };
      const idx = finalParams.findIndex(
        (p) => p.id.toLowerCase() === key.toLowerCase() || p.label.toLowerCase() === param.label.toLowerCase()
      );
      if (idx >= 0) {
        finalParams[idx] = param;
      } else {
        finalParams.push(param);
      }
    });

    // Mark pipeline steps as completed
    const updatedPipeline: ProcessingPipelineStep[] = targetSession.processingPipeline.map((step) => {
      if (input.processingAlgorithmVersion === 'ftir-processing-v2' || input.processingAlgorithmVersion === 'ftir-processing-v3' || input.processingAlgorithmVersion === 'raman-processing-v2') {
        // Only these stages are executed by the bounded vibrational array runners.
        const executed = step.id.includes('import') ||
          (step.id.includes('baseline') && input.parameters.baselineMethod !== 'None') ||
          (step.id.includes('smooth') && input.parameters.smoothingMethod !== 'None') ||
          (step.id === 'artifact-removal' && input.technique === 'Raman') ||
          ['peak-detection', 'band-detection'].includes(step.id) ||
          (['band-assignment', 'mode-assignment'].includes(step.id) && Boolean(input.matchResult));
        return { ...step, status: executed ? 'completed' : 'pending',
          timestamp: executed ? new Date().toISOString() : undefined,
          notes: executed ? 'Executed by the recorded processing algorithm.' : 'Not executed by this processing run.' };
      }
      if (input.processingAlgorithmVersion === 'xps-processing-v3' && input.parameters.region === 'Survey') {
        const executed = step.id === 'peak-detection' ||
          (step.id === 'background-subtraction' && input.parameters.backgroundMethod !== 'None');
        return { ...step, status: executed ? 'completed' : 'pending',
          timestamp: executed ? new Date().toISOString() : undefined,
          notes: executed ? 'Executed survey screening stage.' : 'Not executed by this survey run.' };
      }
      // A processing commit does not execute scientific validation or refinement.
      if (/validat|refine|rietveld|pawley|le.?bail|fit|deconvol|claim-boundary/i.test(step.id)) {
        return { ...step, status: 'pending', notes: 'Execution of this scientific stage is not recorded by this processing run.' };
      }
      const isExecutedStage =
        step.id.includes('import') ||
        step.id.includes('baseline') ||
        step.id.includes('smooth') ||
        step.id.includes('peak') ||
        step.id.includes('band') ||
        step.id.includes('match') ||
        step.id.includes('detect') ||
        step.id.includes('calibration') ||
        step.id.includes('background');

      // Keep refinement/report optional if it's the final step
      if (step.id.includes('report') || step.id.includes('export')) {
        return {
          ...step,
          status: 'pending',
          notes: 'Evidence ready for notebook / report handoff',
        };
      }

      return {
        ...step,
        status: isExecutedStage ? 'completed' : step.status,
        timestamp: isExecutedStage ? new Date().toISOString() : step.timestamp,
        notes: isExecutedStage ? `Processed with ${input.detectedFeatures.length} features detected` : step.notes,
      };
    });

    // Convert detected features to AnalysisFeature[]
    const analysisFeatures: AnalysisFeature[] = input.detectedFeatures.map((f, i) => ({
      id: f.id ?? `${input.technique.toLowerCase()}-feat-${i + 1}`,
      label: f.label,
      values: f.values ?? {
        position: f.position.toFixed(2),
        intensity: f.intensity.toFixed(2),
        ...(f.relativeIntensity !== undefined ? { relativeIntensity: `${f.relativeIntensity.toFixed(1)}%` } : {}),
        ...(f.prominence !== undefined ? { prominence: f.prominence.toFixed(1) } : {}),
        ...(f.assignment ? { assignment: f.assignment } : {}),
        ...(f.fwhm !== undefined ? { FWHM: f.fwhm.toFixed(2) } : {}),
        ...(f.confidence !== undefined ? { confidence: `${(f.confidence <= 1 ? f.confidence * 100 : f.confidence).toFixed(0)}%` } : {}),
      },
      metadata: f.metadata,
    }));

    // Update graph markers
    const markers = input.detectedFeatures.map((f) => ({
      position: f.position,
      intensity: f.intensity,
      label: f.label,
    }));

    const nextSession: AnalysisSession = {
      ...targetSession,
      status: 'saved',
      ...(processingAlgorithmVersion ? { processingAlgorithmVersion } : {}),
      processingState: `${input.detectedFeatures.length} features detected · Scientific validation not run`,
      processingParameters: finalParams,
      processingPipeline: updatedPipeline,
      extractedFeatures: analysisFeatures,
      graphData: {
        ...targetSession.graphData,
        markers,
      },
      processingLog: [
        ...(targetSession.processingLog ?? []),
        `[processing-run] ${processingRun.id}`,
        `[canonical-commit] Executed ${input.technique} processing: ${input.detectedFeatures.length} features identified`,
      ].slice(-30),
      exportState: {
        result: 'ready',
        report: 'ready',
        graph: 'ready',
        handoff: 'ready',
      },
    };

    updatedAnalysisSession = saveAnalysisSession(nextSession);
  }

  // 4. Commit UploadedSignalRun if in uploaded context
  let uploadedRunUpdated = false;
  const effectiveUploadedRunId = input.uploadedRunId ?? (input.source === 'user_uploaded' ? input.datasetId : undefined);

  if (effectiveUploadedRunId) {
    const existingRun = getUploadedRunById(effectiveUploadedRunId);
    if (existingRun) {
      const techniqueFeatures: TechniqueFeature[] = input.detectedFeatures.map((f, i) => ({
        id: f.id ?? `${input.technique.toLowerCase()}-peak-${i}`,
        technique: input.technique,
        label: f.label,
        position: f.position,
        intensity: f.intensity,
        relativeIntensity: f.relativeIntensity ?? f.intensity,
        prominence: f.prominence ?? f.intensity,
        fwhm: f.fwhm,
        context: f.context ?? f.assignment ?? 'Detected feature',
      }));

      uploadedRunUpdated = updateUploadedRunProcessingResults(effectiveUploadedRunId, {
        extractedFeatures: techniqueFeatures,
        evidenceQuality: input.evidenceQuality ?? {
          state: 'ready',
          label: 'Ready for analysis',
          canInterpret: true,
          messages: [],
        },
        processingLog: input.processingLog,
        parameterSnapshot: input.parameterSnapshot,
      });
    }
  }

  return {
    processingRun,
    evidence: createdEvidence,
    analysisSession: updatedAnalysisSession,
    uploadedRunUpdated,
  };
}
