import { runXpsProcessing, type XpsProcessingParams, type XpsProcessingResult } from '../agents/xpsAgent/runner';
import { listReferenceRegions, getReferencesForElement } from '../data/xpsReferenceData';
import { assertXpsSourceAxes, assertXpsSourcePoints } from '../utils/xpsSourceInput';
import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';
import type { AgentRunSession, EvidenceRecord, ToolExecutionRecord } from '../types/canonicalScientificRun';
import { assertSessionProvenanceIntegrity, type OrchestrationCallbacks } from './agentOrchestrator';
import { canScheduleStage } from './scientificAuthorityGate';
import { assertXpsSyntheticDemoSource, XPS_SYNTHETIC_DEMO } from '../data/xpsSyntheticDemoSource';

export const XPS_SURVEY_OBJECTIVE = 'XPS Survey screening: inspect computed features and reference-window context without elemental or chemical-state confirmation.';
export type XpsSurveyParams = Pick<XpsProcessingParams, 'backgroundMethod' | 'backgroundIterations' | 'smoothingMethod' | 'smoothingWindowSize' | 'surveyPeakNoiseMultiplier' | 'peakMinDistance' | 'region' | 'energyShift'>;
export const XPS_MEMORY_ONLY = 'XPS Survey Agent investigations are in-memory only. Saving investigations, Notebook entries and Report previews is unavailable under this amendment.';

export function recordedXpsParameterOverrides(session: AgentRunSession): XpsSurveyParams {
  return structuredClone((session.toolExecutions.find(t => t.toolName === 'runXpsProcessing')?.inputSummary?.parameterOverrides ?? {}) as XpsSurveyParams);
}
export function isXpsParameterSelectionCurrent(session: AgentRunSession, selected: XpsSurveyParams): boolean {
  if (session.executionKind !== 'xps_survey') return true;
  const recorded = recordedXpsParameterOverrides(session);
  return Object.keys({ ...recorded, ...selected }).every(key => recorded[key as keyof XpsSurveyParams] === selected[key as keyof XpsSurveyParams]);
}

/** Projection only: every measurement comes directly from one returned runner peak. */
export function projectXpsSurveyFeatures(result: XpsProcessingResult, runId: string) {
  return result.peaks.map((p, i) => ({ id: `${runId}:feature:${i}`, outputIndex: i, runnerPeakId: p.id,
    position: p.bindingEnergy, intensity: p.intensity, prominence: p.prominence, fwhm: p.fwhm }));
}

export function assessXpsSurveySource(source: CanonicalRunSource): { eligible: boolean; reason: string } {
  try {
    if (source.technique !== 'XPS') throw new Error('An XPS source is required.');
    if (!source.projectId.trim() || !source.datasetId.trim() || !source.sourceLabel.trim()) throw new Error('Exact project, dataset and source identity are required.');
    if (source.fidelity !== 'FULL_RESOLUTION') throw new Error('Full-resolution source points are required; compacted or unknown fidelity is ineligible.');
    assertXpsSourceAxes(source.xLabel, source.yLabel);
    assertXpsSourcePoints(source.dataPoints);
    if (source.dataPoints.length < 5) throw new Error('XPS Survey requires at least five paired source points.');
    if (source.syntheticDemo || source.sourceOrigin === XPS_SYNTHETIC_DEMO.origin) {
      assertXpsSyntheticDemoSource(source);
      return { eligible: true, reason: 'Synthetic demonstration eligible for Survey-style feature screening only. Founder-approved Demo design, not instrument acquisition. Scientific validation: NOT_RUN.' };
    }
    if (source.sourceOrigin && !['experimental', 'Uploaded source; acquisition origin requires independent review'].includes(source.sourceOrigin)) throw new Error('Unknown or incompatible XPS source origin; no approved synthetic registration or experimental authority is established.');
    const c = source.acquisitionContext;
    if (!c || c.origin !== 'linked_experiment_condition' || !c.userConfirmed || !c.experimentId
      || !c.recordedAt || !Number.isFinite(Date.parse(c.recordedAt))) throw new Error('Authoritative Survey acquisition metadata is missing. Require an existing exact-source acquisition record with instrument/imported-metadata provenance; a user confirmation or default Survey setting alone is insufficient.');
    if (c.projectId !== source.projectId || c.datasetId !== source.datasetId || c.technique !== 'XPS') throw new Error('The acquisition condition belongs to a different project, dataset or technique.');
    if (c.mode.trim().toLowerCase() !== 'survey') throw new Error('Only explicitly recorded Survey acquisition is eligible; regional/high-resolution or unknown scope is unsupported.');
    const context = c.parameterContext;
    const acquisition = context?.measurementConditions.filter(p => p.id === 'analyzerMode');
    if (!context || context.technique !== 'xps' || context.datasetId !== source.datasetId || acquisition?.length !== 1
      || !['instrument', 'imported_metadata'].includes(acquisition[0].source) || acquisition[0].value !== 'Survey') {
      throw new Error('Authoritative Survey acquisition metadata is missing: a user-confirmed condition or default Survey setting alone is insufficient. Require the existing exact-dataset analyzerMode record with instrument/imported-metadata provenance.');
    }
    if (!source.sourceContentSha256 || !/^[a-f0-9]{64}$/i.test(source.sourceContentSha256)
      || !context.sourceFiles.some(f => f.filename === source.sourceLabel && f.sha256 === source.sourceContentSha256)) {
      throw new Error('The acquisition metadata is not linked to the verified source bytes and exact source filename.');
    }
    if (source.canonicalResult && (source.canonicalResult.projectId !== source.projectId || source.canonicalResult.datasetId !== source.datasetId
      || source.canonicalResult.sourceSha256 !== source.sourceContentSha256)) throw new Error('The selected canonical source Result belongs to another project, dataset or source-byte identity.');
    return { eligible: true, reason: 'Recorded Survey acquisition and exact full-resolution binding-energy source are eligible for feature screening; scientific validation has not run.' };
  } catch (error) { return { eligible: false, reason: error instanceof Error ? error.message : String(error) }; }
}

export class XpsSurveyExecutionError extends Error {
  readonly toolExecutions: ToolExecutionRecord[];
  constructor(message: string, tools: ToolExecutionRecord[]) {
    super(message); this.name = 'XpsSurveyExecutionError'; this.toolExecutions = structuredClone(tools);
  }
}

export function xpsSurveyResult(session: AgentRunSession): XpsProcessingResult | undefined {
  if (session.executionKind !== 'xps_survey') return undefined;
  return session.toolExecutions.find(t => t.toolName === 'runXpsProcessing' && t.status === 'completed')?.outputs?.processing as XpsProcessingResult | undefined;
}

/** One pure existing Survey computation. No commit, storage, authored-record or provider imports. */
export async function executeXpsSurveyInvestigation(sourceInput: CanonicalRunSource, objective: string,
  options: { params?: XpsSurveyParams; callbacks?: OrchestrationCallbacks } = {}): Promise<AgentRunSession> {
  const source = structuredClone(sourceInput), started = performance.now();
  const synthetic = !!source.syntheticDemo;
  const runId = `xps-survey-${crypto.randomUUID()}`, createdAt = new Date().toISOString();
  const tools: ToolExecutionRecord[] = [];
  const notify = options.callbacks?.onStateChange;
  const invoke = <T,>(name: string, input: Record<string, unknown>, outputKey: string, execute: () => T): { tool: ToolExecutionRecord; value: T } => {
    const tool: ToolExecutionRecord = { toolExecutionId: `${runId}:tool:${tools.length}`, toolName: name, status: 'running', startedAt: new Date().toISOString(), inputSummary: structuredClone(input) };
    tools.push(tool);
    try {
      const authority = canScheduleStage(name);
      if (!authority.allowed) throw new Error(authority.reason);
      const value = execute(); tool.status = 'completed'; tool.completedAt = new Date().toISOString(); tool.outputs = { [outputKey]: structuredClone(value) };
      options.callbacks?.onToolComplete?.(structuredClone(tool)); return { tool, value };
    } catch (error) {
      tool.status = 'failed'; tool.completedAt = new Date().toISOString(); tool.errorMessage = error instanceof Error ? error.message : String(error);
      notify?.('FAILED', tool.errorMessage); throw new XpsSurveyExecutionError(tool.errorMessage, tools);
    }
  };
  notify?.('PLANNING', 'Checking the approved XPS Survey objective.');
  invoke('plan_xps_survey', { objective }, 'objective', () => {
    if (objective !== XPS_SURVEY_OBJECTIVE) throw new Error('Unsupported XPS objective. Only Survey feature screening is approved.');
    return { kind: 'XPS_SURVEY_SCREENING', claimCeiling: 'bounded', scientificValidation: 'NOT_RUN' };
  });
  notify?.('INGESTING', synthetic ? 'Checking the approved synthetic Demo registration, generated-array integrity, units and every original source point.' : 'Checking recorded acquisition scope, identity, units and every original source point.');
  const eligibility = invoke('validate_xps_survey_source', { projectId: source.projectId, datasetId: source.datasetId }, 'source', () => {
    const assessment = assessXpsSurveySource(source);
    if (!assessment.eligible) throw new Error(assessment.reason);
    return { ...assessment, projectId: source.projectId, datasetId: source.datasetId, sourceLabel: source.sourceLabel,
      xAxis: source.xLabel, intensityUnit: source.yLabel, pointCount: source.dataPoints.length, fidelity: source.fidelity,
      acquisition: source.acquisitionContext, sourceOrigin: source.sourceOrigin, syntheticDemo: source.syntheticDemo,
      rawPoints: source.dataPoints, sourceResult: source.canonicalResult ?? null };
  });
  notify?.('RUNNING_TOOL', 'Executing the existing XPS Survey processing runner.');
  const requested = structuredClone(options.params ?? {});
  const computed = invoke('runXpsProcessing', { datasetId: source.datasetId, projectId: source.projectId, parameterOverrides: requested,
    enforcedParameters: { region: 'Survey', energyShift: 0 },
    parameterPolicy: 'Existing runner defaults apply to unspecified controls. Effective returned parameters and background provenance are recorded in the output.',
  }, 'processing', () => {
    const allowed = new Set(['backgroundMethod', 'backgroundIterations', 'smoothingMethod', 'smoothingWindowSize', 'surveyPeakNoiseMultiplier', 'peakMinDistance', 'region', 'energyShift']);
    for (const key of Object.keys(requested)) if (!allowed.has(key)) throw new Error(`Unsupported Survey processing option: ${key}`);
    if (requested.region !== undefined && requested.region !== 'Survey') throw new Error('Regional execution is unavailable in the Survey Agent.');
    if (requested.energyShift !== undefined && requested.energyShift !== 0) throw new Error('Survey energy shift must remain zero.');
    return runXpsProcessing({ id: source.datasetId, label: source.sourceLabel, sampleName: source.sampleIdentity, fileName: source.sourceLabel, region: 'Survey',
      signal: { bindingEnergy: source.dataPoints.map(p => p.x), intensity: source.dataPoints.map(p => p.y) }, baseline: [], peaks: [], matches: [],
    }, { ...requested, region: 'Survey', energyShift: 0 });
  });
  const result = computed.value;
  computed.tool.outputSummary = { algorithmVersion: result.processingAlgorithmVersion, parametersUsed: structuredClone(result.parametersUsed),
    requestedBackgroundMethod: result.requestedBackgroundMethod, effectiveBackgroundMethod: result.effectiveBackgroundMethod,
    backgroundStatus: result.backgroundStatus, backgroundConverged: result.backgroundConverged, backgroundIterations: result.backgroundIterations,
    featureCount: result.peaks.length, processingSteps: [...result.processingSteps], uncertainty: 'Not recorded', confidence: 'Not recorded', scientificValidation: 'NOT_RUN' };
  const features = projectXpsSurveyFeatures(result, runId);
  const context = invoke('inspect_xps_reference_windows', { projectId: source.projectId, datasetId: source.datasetId, producingComputation: computed.tool.toolExecutionId }, 'windows', () => {
    const min = Math.min(...result.signal.bindingEnergy), max = Math.max(...result.signal.bindingEnergy);
    return listReferenceRegions().filter(w => w.max >= min && w.min <= max).map(w => ({ ...w, unit: 'eV',
      featureIds: features.filter(p => p.position >= w.min && p.position <= w.max).map(p => p.id),
      references: getReferencesForElement(w.element).filter(r => r.coreLevel.startsWith(w.orbital)).map(r => ({
        coreLevel: r.coreLevel, bindingEnergy: r.bindingEnergy, literatureSource: r.literatureSource, sourceId: r.sourceId ?? null, sourceDoi: r.sourceDoi ?? null,
      })), referenceSet: 'XPS_REFERENCE_DATA', referenceSetVersion: 'Not recorded', approvalProvenance: 'Not recorded',
      limitation: 'Reference-window context only. Proximity does not establish an element or chemical state; a Survey crop is not a high-resolution acquisition.',
    }));
  });
  notify?.('EVIDENCE_READY', 'Linking actual source, computation and reference-window outputs.');
  const ev = (suffix: string, type: EvidenceRecord['evidenceType'], tool: ToolExecutionRecord, key: string, data: Record<string, unknown>): EvidenceRecord => ({
    evidenceId: `${runId}:evidence:${suffix}`, technique: 'xps', evidenceType: type,
    producingToolExecutionId: tool.toolExecutionId, outputKey: key,
    data: { projectId: source.projectId, datasetId: source.datasetId, ...data },
  });
  const evidence = [
    ev('source', 'input_eligibility', eligibility.tool, 'source', { ...eligibility.value, rawPoints: undefined }),
    ev('raw', 'raw_spectrum', eligibility.tool, 'source', { pointCount: source.dataPoints.length, sampleName: source.sampleIdentity, sourceLabel: source.sourceLabel, xUnit: 'eV', intensityUnit: source.yLabel, origin: source.sourceOrigin ?? 'Experimental origin requires source review' }),
    ev('spectrum', 'processed_spectrum', computed.tool, 'processing', { pointCount: result.signal.bindingEnergy.length, sourcePointCount: source.dataPoints.length,
      sampleName: source.sampleIdentity, sourceLabel: source.sourceLabel, xUnit: 'eV', intensityUnit: source.yLabel, label: 'Computed Survey signal; raw source is retained separately' }),
    ev('features', 'peak_table', computed.tool, 'processing', { peaks: features, positionUnit: 'eV', intensityUnit: source.yLabel,
      measurementMethod: 'Processed-trace peak detection and interpolated half-height width; not component fitting', integratedArea: 'Not recorded', uncertainty: 'Not recorded' }),
    ev('references', 'reference_context', context.tool, 'windows', { windows: context.value }),
    ev('limitations', 'processing_limitations', computed.tool, 'processing', { caveats: result.caveats, processingSteps: result.processingSteps,
      limitations: [...(result.effectiveBackgroundMethod === 'None' ? ['No background subtraction was applied. Computed peaks remain screening features, not confirmed elements.'] : []), 'Survey feature screening only; no elemental confirmation, oxidation states, atomic concentration or regional fitting.',
        synthetic ? 'Synthetic Demo scope is prospectively founder-approved. No experimental acquisition, calibration or instrument-file provenance exists for this generated input.' : 'Source acquisition metadata establishes screening scope only; it is not independent scientific validation or an immutable scientific condition certificate.',
        'Measurement uncertainty and calibrated confidence are not recorded.', 'No independent corroboration or scientific reference approval was performed.'] }),
  ];
  notify?.('BOUNDING_CLAIMS', 'Describing computed features without elemental or chemical-state assignments.');
  const claims = [{ claimId: `${runId}:claim:features`, claimLevel: 'bounded' as const,
    statement: (synthetic ? 'Synthetic demonstration: ' : '') + (features.length ? `${features.length} Survey features were detected on the processed binding-energy signal. These observations do not establish elemental identity or chemical state.`
      : 'No Survey features were detected with the recorded processing settings; no elemental or chemical-state interpretation is supported.'),
    supportingEvidenceIds: [evidence[0].evidenceId, evidence[2].evidenceId, evidence[3].evidenceId, evidence[5].evidenceId] }];
  notify?.('IDENTIFYING_GAPS', 'Recording missing scientific validation, acquisition limits and reference authority.');
  const validationGaps = [
    ...(synthetic ? [{ gapId: `${runId}:gap:synthetic`, blockingLevel: 'claim_limiting' as const, reason: 'Generated synthetic DIFARYX Demo, not an experimental measurement. Experimental acquisition, calibration and applicability are unvalidated; detected features are computed observations of a simulated signal, not verified material identity.' }] : []),
    { gapId: `${runId}:gap:identity`, blockingLevel: 'claim_limiting' as const, reason: 'Elemental and chemical-state confirmation are outside this Survey objective. Regional/high-resolution acquisition, calibration context and independent review are required for stronger interpretation.' },
    { gapId: `${runId}:gap:validation`, blockingLevel: 'claim_limiting' as const, reason: 'Scientific validation, measurement uncertainty and calibrated confidence have not been established. Processing completion does not validate a scientific conclusion.' },
    { gapId: `${runId}:gap:references`, blockingLevel: 'claim_limiting' as const, reason: 'Reference windows are inspection context only. Reference-set version and verified approval provenance are not recorded.' },
    ...(!features.length ? [{ gapId: `${runId}:gap:no-features`, blockingLevel: 'decision_blocking' as const, reason: 'No detected features support an interpretation under the recorded settings.' }] : []),
  ];
  notify?.('DECISION_READY', 'Preparing a bounded screening decision for human inspection.');
  const session: AgentRunSession = {
    executionKind: 'xps_survey', runId, createdAt, sourceDatasetIds: [source.datasetId], sourceScientificRunIds: source.canonicalResult ? [source.canonicalResult.runId] : [],
    sourceIdentity: { projectId: source.projectId, datasetId: source.datasetId, technique: 'XPS', sourceLabel: source.sourceLabel },
    objective: { rawInput: objective, interpretedType: 'XPS_SURVEY_SCREENING', investigationPlan: tools.map((t, i) => ({ stepId: `${runId}:step:${i}`, toolName: t.toolName, requiredCapability: 'BOUNDED', expectedOutput: 'Recorded Survey screening output; no scientific validation' })) },
    executionState: 'COMPLETED', toolExecutions: tools, evidence, claims, contradictions: [], validationGaps,
    decision: { verdict: (synthetic ? 'Synthetic demonstration: ' : '') + (features.length ? 'Survey features are available for researcher inspection; elemental identity and chemical state remain unconfirmed.' : 'Computation completed without detected Survey features; interpretation is insufficient.'),
      justifyingClaimIds: claims.map(c => c.claimId), justifyingGapIds: validationGaps.map(g => g.gapId), isSufficientEvidence: false,
      screeningAssessment: { inputEligible: true, outcome: features.length ? 'features_detected' : 'no_features', scientificValidation: 'NOT_RUN', reason: 'Input eligibility permits screening only; scientific sufficiency is not established.' } },
    nextRecommendedAction: { actionType: 'human_review', description: 'Review the raw and processed Survey signal, detected features and acquisition conditions.', rationale: 'Reference windows guide inspection only. Stronger chemical interpretation requires separately supported acquisition and scientific review.' },
    provenance: { engineVersion: 'xps-survey-agent-v1', executionDurationMs: performance.now() - started, datasetProvenance: `${synthetic ? 'Generated synthetic DIFARYX Demo · ' : ''}Exact source: ${source.datasetId} · ${source.sourceLabel}` },
  };
  assertSessionProvenanceIntegrity(session);
  notify?.('COMPLETED', 'Survey computation completed in memory. Scientific validation has not run.');
  return session;
}
