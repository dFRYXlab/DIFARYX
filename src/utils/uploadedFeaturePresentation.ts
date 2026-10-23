import type { UploadedSignalRun, TechniqueFeature } from '../data/uploadedSignalRuns';
import type { ScientificFeature, ScientificTechnique } from '../components/workspace/ScientificFeatureTable';
import type { AnalysisSession } from '../data/analysisSessions';

export function sessionMatchesUploadedSource(session: AnalysisSession, source: {
  technique: ScientificTechnique; datasetId?: string | null; projectId?: string | null;
}): boolean {
  return session.technique === source.technique && (!source.datasetId || session.uploadedRunId === source.datasetId)
    && (!source.projectId || session.projectId === source.projectId);
}

export function uploadedSourceMatchesWorkspace(run: UploadedSignalRun | null, source: {
  datasetId: string; technique: ScientificTechnique; projectId?: string | null;
}): boolean {
  if (!run || run.id !== source.datasetId || typeof run.technique !== 'string'
    || !Array.isArray(run.extractedFeatures) || run.technique.toLowerCase() !== source.technique
    || (source.projectId && run.projectId !== source.projectId)) return false;
  const result = run.canonicalResult;
  if (result && (result.datasetId !== run.id || result.projectId !== run.projectId
    || result.sourceSha256 !== run.datasetSha256 || result.featureCount !== run.extractedFeatures.length)) return false;
  return true;
}
/** Read recorded measurements only. Presentation filters never replace a Result. */
export function uploadedFeaturesForWorkspace(run: UploadedSignalRun | null, source: {
  datasetId: string; technique: ScientificTechnique; projectId?: string | null;
}): ScientificFeature[] {
  if (!uploadedSourceMatchesWorkspace(run, source) || !run) return [];
  if (run.extractedFeatures.some(feature => typeof feature?.technique !== 'string'
    || feature.technique.toLowerCase() !== source.technique || !Number.isFinite(feature.position)
    || !Number.isFinite(feature.intensity))) return [];
  return run.extractedFeatures.map(feature => {
    const recorded = feature as TechniqueFeature & { confidence?: number; assignment?: string };
    return { id: feature.id, technique: source.technique, position: feature.position,
      intensity: feature.intensity, label: feature.label,
      fwhm: Number.isFinite(feature.fwhm) && feature.fwhm! > 0 ? feature.fwhm : undefined,
      assignment: recorded.assignment || (feature.context !== 'Unassigned' ? feature.context : undefined),
      confidence: Number.isFinite(recorded.confidence) ? recorded.confidence : undefined,
      source: 'imported' as const };
  });
}
