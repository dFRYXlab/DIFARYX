/** UI projection only: selecting/configuring a stage never executes it. */
export function xrdStagePanelIds(stageId: string | null): readonly string[] {
  switch (stageId) {
    case null: case 'calibration': return ['range_radiation'];
    case 'baseline': return ['baseline'];
    case 'smooth': return ['smooth'];
    case 'peaks': return ['peaks'];
    case 'fit': return ['fit'];
    case 'match': return ['match_ref', 'local_ref'];
    default: return [];
  }
}
export function xrdStagePresentation(stageId: string, _legacyState?: string): { label: string; tone: 'muted' | 'processed' | 'configured' } {
  if (stageId === 'fit' || stageId === 'refinement') return { label: 'Unavailable', tone: 'muted' } as const;
  if (stageId === 'calibration') return { label: 'Context', tone: 'muted' } as const;
  return { label: 'Not run', tone: 'muted' } as const;
}

type Parameters = Readonly<Record<string, unknown>>;
type Point = Readonly<{ x: number; y: number }>;
export interface XrdRecordedWorkflow {
  id: string;
  projectId: string;
  datasetId: string;
  technique: string;
  parameters: Parameters;
}
export interface XrdLiveWorkflow {
  runId: string;
  projectId: string;
  datasetId: string;
  inputPoints: readonly Point[];
  parameters: Parameters;
  executionLog: readonly { step: string; status: string; summary: string }[];
}
export interface XrdStageState {
  label: string;
  tone: 'muted' | 'processed' | 'configured';
  execution: 'not_started' | 'not_recorded' | 'completed' | 'failed' | 'unavailable';
  configuration: 'configured' | 'changed' | 'not_recorded';
  dependency: 'unchanged' | 'draft_changed' | 'unknown';
  /** No independently executed/stamped intermediate exists in the current UI. */
  output: 'not_recorded';
}

const consumedKeys: Record<string, readonly string[]> = {
  calibration: ['twoThetaMin', 'twoThetaMax'],
  smooth: ['smoothingMethod', 'smoothingRadius', 'smoothingPolynomialOrder'],
  baseline: ['baselineMethod'],
  peaks: ['minProminence', 'minDistance', 'minHeight', 'maxPeakCount', 'wavelengthAngstrom'],
  match: ['referenceMatchEnabled', 'referenceSource', 'matchTolerance', 'candidatePhaseIds',
    'minMatchedPeaks', 'minCoverageRatio', 'minCandidateScore', 'useRelativeIntensity'],
};
const dependencies: Record<string, readonly string[]> = {
  calibration: [], smooth: ['calibration'], baseline: ['calibration', 'smooth'],
  peaks: ['calibration', 'smooth', 'baseline'], match: ['calibration', 'smooth', 'baseline', 'peaks'],
};
function methodKeys(stage: string, parameters: Parameters): readonly string[] {
  if (stage === 'smooth') return parameters.smoothingMethod === 'none' ? ['smoothingMethod']
    : parameters.smoothingMethod === 'moving_average' ? ['smoothingMethod', 'smoothingRadius'] : consumedKeys.smooth;
  if (stage === 'match' && parameters.referenceMatchEnabled === false) return ['referenceMatchEnabled'];
  return consumedKeys[stage] ?? [];
}
function draftComparison(stage: string, recorded: Parameters | undefined, draft: Parameters) {
  if (!recorded) return 'not_recorded' as const;
  const keys = [...new Set([...methodKeys(stage, recorded), ...methodKeys(stage, draft)])];
  if (keys.some(key => !(key in recorded))) return 'not_recorded' as const;
  return keys.some(key => JSON.stringify(recorded[key]) !== JSON.stringify(draft[key])) ? 'changed' as const : 'configured' as const;
}
function recordedRunnerSettings(record: XrdRecordedWorkflow | null): Parameters | undefined {
  const value = record?.parameters.runnerParameters;
  try {
    const decoded: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    return decoded && typeof decoded === 'object' && !Array.isArray(decoded) ? decoded as Parameters : undefined;
  } catch { return undefined; }
}

/** Pure read projection. Legacy session flags/log strings never enter this authority path.
 * Saved records lacking stage receipts remain accessible, without invented execution history.
 * A live aggregate preprocess event is deliberately not expanded into smoothing/baseline receipts.
 */
export function projectXrdStageStates(input: {
  source: { projectId: string; datasetId: string; points: readonly Point[]; available: boolean };
  selectedRunId: string;
  record?: XrdRecordedWorkflow | null;
  live?: XrdLiveWorkflow | null;
  draft: Parameters;
}) {
  const { source, selectedRunId, draft } = input;
  const available = source.available && Boolean(source.datasetId) && source.points.length > 0;
  const record = available && selectedRunId && input.record?.id === selectedRunId
    && input.record.technique.toLowerCase() === 'xrd' && input.record.projectId === source.projectId
    && input.record.datasetId === source.datasetId ? input.record : null;
  const candidate = input.live;
  const savedParameters = recordedRunnerSettings(record);
  const live = available && selectedRunId && candidate?.runId === selectedRunId
    && candidate.projectId === source.projectId && candidate.datasetId === source.datasetId
    && candidate.inputPoints.length === source.points.length
    && candidate.inputPoints.every((point, index) => point.x === source.points[index].x && point.y === source.points[index].y)
    && (!record || (savedParameters && JSON.stringify(savedParameters) === JSON.stringify(candidate.parameters)))
    ? candidate : null;
  const recordedParameters = live?.parameters ?? savedParameters;
  const invalidSelection = Boolean(selectedRunId) && !record && !live;
  const stages: Record<string, XrdStageState> = {};
  for (const stage of ['calibration', 'smooth', 'baseline', 'peaks', 'match', 'fit', 'refinement']) {
    const configuration = !selectedRunId ? 'configured' : draftComparison(stage, recordedParameters, draft);
    const upstream = (dependencies[stage] ?? []).map(id => draftComparison(id, recordedParameters, draft));
    const dependency = upstream.includes('changed') ? 'draft_changed' : upstream.includes('not_recorded') ? 'unknown' : 'unchanged';
    let presentation = xrdStagePresentation(stage);
    let execution: XrdStageState['execution'] = 'not_started';
    if (stage === 'fit' || stage === 'refinement') execution = 'unavailable';
    else if (!available || invalidSelection) { presentation = { label: 'Unavailable', tone: 'muted' }; execution = 'unavailable'; }
    else if (record || live) {
      presentation = { label: 'Not recorded', tone: 'muted' }; execution = 'not_recorded';
      const operation = stage === 'peaks' ? 'detect_xrd_peaks' : stage === 'match' ? 'search_phase_database' : null;
      const entries = operation ? live?.executionLog.filter(entry => entry.step === operation) ?? [] : [];
      // Detection warning records the valid zero-feature path. Search warning means unavailable.
      // Ambiguous or missing operation entries cannot prove completion.
      if (entries.length === 1 && (entries[0].status === 'complete' || (stage === 'peaks' && entries[0].status === 'warning'))) {
        presentation = { label: 'Completed', tone: 'processed' }; execution = 'completed';
      } else if (entries.length === 1 && entries[0].status === 'error') {
        presentation = { label: 'Failed', tone: 'muted' }; execution = 'failed';
      } else if (stage === 'match' && entries.length === 1 && entries[0].status === 'warning') {
        presentation = { label: 'Unavailable', tone: 'muted' }; execution = 'unavailable';
      }
      if (stage === 'calibration') presentation = { label: 'Context', tone: 'muted' };
    }
    stages[stage] = { ...presentation, execution, configuration, dependency, output: 'not_recorded' };
  }
  return {
    stages,
    view: !available || invalidSelection ? 'unavailable' as const : selectedRunId ? 'result' as const : 'raw' as const,
    persistence: record ? 'Saved' : live ? 'Acknowledged workflow' : 'No result selected',
    draftChanged: Object.values(stages).some(stage => stage.configuration === 'changed'),
    recordedParametersAvailable: Boolean(recordedParameters),
    executionLog: live?.executionLog ?? [],
  };
}
