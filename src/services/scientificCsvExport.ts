import type { AnalysisSession } from '../data/analysisSessions';
import { getAuthorizedServerDataset, recoverServerDataset } from './api/scientificRecords';
import { recordNamespace } from '../utils/recordNamespace';
import { getCanonicalDatasetRecord } from '../utils/indexedDbStorage';

export type ScientificCsvKind = 'raw' | 'features' | 'summary';
const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
function csvDocument(filename: string, rows: Record<string, unknown>[], columns: string[]) {
  return { filename, content: [columns.join(','), ...rows.map(row => columns.map(column => escape(row[column])).join(','))].join('\n') };
}
export async function buildServerSessionCsv(session: AnalysisSession, kind: ScientificCsvKind, runId?: string) {
  const owner = recordNamespace();
  if (!session.uploadedRunId) throw new Error('This local session has no authoritative source dataset.');
  const dataset = await getAuthorizedServerDataset(session.uploadedRunId, session.projectId);
  if (dataset.technique.toLowerCase() !== session.technique) throw new Error('Session technique does not match its source dataset');
  const record = await recoverServerDataset(dataset, undefined, runId);
  if (recordNamespace() !== owner) throw new Error('Export belongs to a previous account');
  const result = record.canonicalResult;
  if (!record.rawPoints?.length || record.rawPoints.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('Authoritative source coordinates are unavailable or invalid; no CSV was generated.');
  }
  if (runId && result?.runId !== runId) throw new Error('Requested Run is unavailable; a different Result was not substituted.');
  if (kind === 'features' && !result) throw new Error('No persisted Result exists; there are no authoritative features to export.');
  const base = { project_id: dataset.projectId, dataset_id: dataset.id, run_id: result?.runId ?? '', result_id: result?.resultId ?? '',
    source_file: dataset.displayFilename, source_sha256: record.contentSha256, technique: dataset.technique,
    validation_status: result?.validationStatus ?? 'no_result', exported_at: new Date().toISOString() };
  let rows: Record<string, unknown>[];
  if (kind === 'raw') rows = record.rawPoints!.map(point => ({ ...base, x: point.x, y: point.y,
    x_axis: record.lockedContext.xAxisLabel, y_axis: record.lockedContext.yAxisLabel }));
  else if (kind === 'features') rows = record.extractedFeatures.map(feature => ({ ...base, feature_id: feature.id,
    position: feature.position, intensity: feature.intensity, label: feature.label, context: feature.context }));
  else rows = [{ ...base, file_state: dataset.datasetStatus, source_points: record.rawPoints?.length,
    feature_count: result?.featureCount ?? '', recorded_parameters: result ? JSON.stringify(record.parameterSnapshot ?? {}) : '',
    limitation: 'Recorded parameters may include UI configuration; runner parameters, when recorded, identify the runner inputs. Processing does not establish material identity or scientific validation.' }];
  const columns = rows.length ? Object.keys(rows[0]) : [...Object.keys(base), 'feature_id', 'position', 'intensity', 'label', 'context'];
  return csvDocument(`difaryx_${dataset.projectId}_${dataset.id}_${result?.runId ?? 'no-result'}_${kind}.csv`, rows, columns);
}

/** Genuine Demo-local uploads keep their source data; seeded examples use their explicit Demo path. */
export async function buildDemoUploadedSessionCsv(session: AnalysisSession, kind: ScientificCsvKind) {
  if (recordNamespace() !== 'demo' || !session.uploadedRunId) throw new Error('Demo-local source is unavailable.');
  const record = await getCanonicalDatasetRecord(session.uploadedRunId);
  if (!record || record.datasetInstanceId !== session.uploadedRunId
    || record.technique.toLowerCase() !== session.technique
    || record.canonicalResult?.authority === 'server'
    || !record.rawPoints?.length || record.rawPoints.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('Demo-local uploaded source is unavailable or mismatched. Generated examples were not substituted.');
  }
  const base = { authority: 'demo_local', dataset_id: record.datasetInstanceId, project_id: record.projectId ?? '',
    source_file: record.fileName, source_sha256: record.contentSha256, technique: record.technique,
    validation_status: 'scientific_validation_not_run', exported_at: new Date().toISOString() };
  const rows = kind === 'raw' ? record.rawPoints.map(point => ({ ...base, x: point.x, y: point.y }))
    : kind === 'features' ? record.extractedFeatures.map(feature => ({ ...base, feature_id: feature.id,
      position: feature.position, intensity: feature.intensity, label: feature.label, context: feature.context }))
    : [{ ...base, source_points: record.rawPoints.length, feature_count: record.extractedFeatures.length,
      limitation: 'Demo-local processing does not establish scientific validation or server persistence.' }];
  const columns = rows.length ? Object.keys(rows[0]) : [...Object.keys(base), 'feature_id', 'position', 'intensity', 'label', 'context'];
  return csvDocument(`difaryx_demo_${record.datasetInstanceId}_${kind}.csv`, rows, columns);
}
export function downloadScientificCsv(csv: { filename: string; content: string }) {
  const url = URL.createObjectURL(new Blob([csv.content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = csv.filename;
  try { document.body.appendChild(anchor); anchor.click(); }
  finally { anchor.remove(); URL.revokeObjectURL(url); }
}
