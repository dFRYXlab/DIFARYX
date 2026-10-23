import { getDataset, getProjectDatasets, getLocalExperiments, type DemoDataset, type DemoExperiment } from '../../data/demoProjects';
import { XRD_DEMO_DATASETS } from '../../data/xrdDemoDatasets';
import { getAnalysisSession } from '../../data/analysisSessions';
import { readDatasetIndex, type CanonicalDatasetRecord } from '../../data/uploadedSignalRuns';
import { listAllCanonicalDatasetRecords, getCanonicalDatasetRecord } from '../../utils/indexedDbStorage';
import type { CanonicalRunBinding, CanonicalRunSource } from './agentRunFoundation';
import { cachedServerDatasetMetadata } from '../../data/canonicalScientificCache';
import { recoverServerDataset } from '../../services/api/scientificRecords';
import { prepareXpsSyntheticDemoSource, XPS_SYNTHETIC_DEMO } from '../../data/xpsSyntheticDemoSource';
import { prepareFtirSyntheticDemoSource, FTIR_SYNTHETIC_DEMO } from '../../data/ftirSyntheticDemoSource';
import { prepareRamanSyntheticDemoSource, RAMAN_SYNTHETIC_DEMO } from '../../data/ramanSyntheticDemoSource';

export type AgentSourceDataset = DemoDataset & { sampleIdentity?: string; agentSourceContext?: Pick<CanonicalRunSource, 'fidelity' | 'acquisitionContext' | 'sourceContentSha256' | 'sourceOrigin' | 'syntheticDemo'> };

/** Read-only projection from an exact existing experiment link. Defaults/names never establish acquisition. */
export function withRecordedXpsAcquisition(dataset: AgentSourceDataset, experiments: DemoExperiment[]): AgentSourceDataset {
  if (dataset.technique !== 'XPS') return dataset;
  const linked = experiments.filter(e => e.projectId === dataset.projectId && e.technique === 'XPS' && e.datasetIds.includes(dataset.id));
  const conditions = linked.filter(e => e.conditionLock?.measurementConditions?.acquisitionMode?.trim());
  if (conditions.length !== 1) return { ...dataset, agentSourceContext: { ...dataset.agentSourceContext, acquisitionContext: undefined } };
  const experiment = conditions[0], lock = experiment.conditionLock!;
  return { ...dataset, agentSourceContext: { ...dataset.agentSourceContext, acquisitionContext: {
    mode: lock.measurementConditions!.acquisitionMode!, experimentId: experiment.id, projectId: experiment.projectId,
    datasetId: dataset.id, technique: 'XPS', userConfirmed: lock.userConfirmed,
    recordedAt: lock.lockedAt ?? '', origin: 'linked_experiment_condition',
    parameterContext: structuredClone(lock.parameterContexts?.xps),
  } } };
}

/** Consume only an existing exact experiment's FTIR context; never create acquisition metadata. */
export function withRecordedFtirAcquisition(dataset: AgentSourceDataset, experiments: DemoExperiment[]): AgentSourceDataset {
  if (dataset.technique !== 'FTIR') return dataset;
  const linked = experiments.filter(e => e.projectId === dataset.projectId && e.technique === 'FTIR' && e.datasetIds.includes(dataset.id) && e.conditionLock?.parameterContexts?.ftir);
  if (linked.length !== 1) return { ...dataset, agentSourceContext: { ...dataset.agentSourceContext, acquisitionContext: undefined } };
  const e = linked[0], lock = e.conditionLock!, context = lock.parameterContexts!.ftir!;
  const modes = context.measurementConditions.filter(p => p.id === 'measurementMode');
  return { ...dataset, agentSourceContext: { ...dataset.agentSourceContext, acquisitionContext: {
    mode: modes.length === 1 ? String(modes[0].value ?? '') : '', experimentId: e.id, projectId: e.projectId, datasetId: dataset.id,
    technique: 'FTIR', userConfirmed: lock.userConfirmed, recordedAt: lock.lockedAt ?? '', origin: 'linked_experiment_condition', parameterContext: structuredClone(context),
  } } };
}

/** Read existing Raman acquisition context only; no defaults or synthetic registration. */
export function withRecordedRamanAcquisition(dataset: AgentSourceDataset, experiments: DemoExperiment[]): AgentSourceDataset {
  if (dataset.technique !== 'Raman') return dataset;
  const linked = experiments.filter(e => e.projectId === dataset.projectId && e.technique === 'Raman' && e.datasetIds.includes(dataset.id) && e.conditionLock?.parameterContexts?.raman);
  if (linked.length !== 1) return { ...dataset, agentSourceContext: { ...dataset.agentSourceContext, acquisitionContext: undefined } };
  const e = linked[0], lock = e.conditionLock!;
  return { ...dataset, agentSourceContext: { ...dataset.agentSourceContext, acquisitionContext: {
    mode: '', experimentId: e.id, projectId: e.projectId, datasetId: dataset.id, technique: 'Raman', userConfirmed: lock.userConfirmed,
    recordedAt: lock.lockedAt ?? '', origin: 'linked_experiment_condition', parameterContext: structuredClone(lock.parameterContexts!.raman!),
  } } };
}

// Presentation adapter only. Uploaded datasetInstanceId is retained verbatim as datasetId.
export function datasetFromSource(source: CanonicalRunSource): AgentSourceDataset {
  if (!['XRD', 'XPS', 'FTIR', 'Raman'].includes(source.technique)) throw new Error('Unsupported source technique.');
  return {
    agentSourceContext: structuredClone({ fidelity: source.fidelity, acquisitionContext: source.acquisitionContext, sourceContentSha256: source.sourceContentSha256, sourceOrigin: source.sourceOrigin, syntheticDemo: source.syntheticDemo }),
    id: source.datasetId, projectId: source.projectId, technique: source.technique as DemoDataset['technique'],
    canonicalResult: source.canonicalResult,
    fileName: source.sourceLabel, sampleName: source.sampleIdentity, sampleIdentity: source.sampleIdentity, xLabel: source.xLabel, yLabel: source.yLabel,
    dataPoints: source.dataPoints.map(p => ({ ...p })),
    detectedFeatures: source.detectedFeatures.map(p => ({ ...p, label: p.label ?? '' })),
    metadata: { experimentTitle: '', sampleName: source.sampleIdentity, materialSystem: '', operator: '', date: '', notes: '' },
    processingState: { imported: true, baseline: false, smoothing: false, normalize: false }, evidence: [], savedRuns: [],
  };
}
export function datasetFromBinding(binding: CanonicalRunBinding): AgentSourceDataset {
  const dataset = datasetFromSource(binding.source);
  const name = binding.session.evidence.find(e => e.evidenceType === 'raw_spectrum')?.data.sampleName;
  if (typeof name === 'string' && name) {
    dataset.sampleName = name;
    dataset.metadata.sampleName = name;
  }
  return dataset;
}
export function sourceFromDataset(dataset: AgentSourceDataset, projectId = dataset.projectId): CanonicalRunSource {
  return { ...structuredClone(dataset.agentSourceContext ?? {}), datasetId: dataset.id, projectId, sampleIdentity: dataset.sampleIdentity ?? dataset.sampleName, sourceLabel: dataset.fileName,
    sourceOrigin: (dataset.metadata as typeof dataset.metadata & { origin?: string }).origin ?? dataset.agentSourceContext?.sourceOrigin,
    technique: dataset.technique, xLabel: dataset.xLabel, yLabel: dataset.yLabel,
    dataPoints: dataset.dataPoints, detectedFeatures: dataset.detectedFeatures, canonicalResult: dataset.canonicalResult };
}
export function syntheticAgentDatasets(projectId: string): DemoDataset[] {
  if (import.meta.env?.VITE_WORKSPACE_DATA_MODE === 'server') return [];
  return XRD_DEMO_DATASETS.map(data => datasetFromSource({ datasetId: data.id, projectId,
    sampleIdentity: data.sampleName, sourceLabel: data.fileName, technique: 'XRD', xLabel: '2θ (°)',
    yLabel: 'Intensity (a.u.)', dataPoints: data.dataPoints, detectedFeatures: [] }));
}
export function uploadedAgentDataset(record: CanonicalDatasetRecord): AgentSourceDataset | null {
  if (record.availability !== 'AVAILABLE' || record.fidelity !== 'FULL_RESOLUTION' || !record.rawPoints || record.technique === 'Unknown') return null;
  const dataset = datasetFromSource({ datasetId: record.datasetInstanceId, projectId: record.projectId ?? '',
    sampleIdentity: record.sampleId ?? record.sampleName ?? record.fileName, sourceLabel: record.fileName,
    technique: record.technique, xLabel: record.lockedContext.xAxisLabel, yLabel: record.lockedContext.yAxisLabel,
    fidelity: record.fidelity, sourceOrigin: 'Uploaded source; acquisition origin requires independent review',
    sourceContentSha256: record.contentIdentityStatus === 'VERIFIED_SOURCE_BYTES' ? record.contentSha256 : null,
    dataPoints: record.rawPoints.map(p => ({ x: p.x, y: p.y })), detectedFeatures: record.extractedFeatures ?? [],
    canonicalResult: record.canonicalResult });
  dataset.sampleName = record.sampleName ?? record.lockedContext.sampleIdentity ?? record.fileName;
  dataset.metadata.sampleName = dataset.sampleName;
  return dataset;
}
export function requestedAgentDataset(params: URLSearchParams): string | null {
  const direct = ['datasetInstanceId', 'dataset', 'upload', 'uploadId', 'uploadedRunId', 'uploadedRun'].map(key => params.get(key)).find(Boolean);
  if (direct) return direct;
  const sessionId = params.get('sessionId') ?? params.get('analysisId') ?? params.get('session');
  if (!sessionId) return null;
  return getAnalysisSession(sessionId)?.uploadedRunId ?? `unavailable-session:${sessionId}`;
}
export async function loadAgentDatasets(projectId: string, requestedId: string | null): Promise<DemoDataset[]> {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') {
    const catalog = cachedServerDatasetMetadata().filter((item) => ['valid', 'pending_validation', 'validating'].includes(item.datasetStatus)
      && (requestedId ? item.id === requestedId : projectId ? item.projectId === projectId : false));
    const records = await Promise.all(catalog.map(async (item) => await getCanonicalDatasetRecord(item.id) ?? await recoverServerDataset(item)));
    return records.map(uploadedAgentDataset).filter((item): item is AgentSourceDataset => !!item);
  }
  const records = await listAllCanonicalDatasetRecords();
  const uploadIds = new Set([...records.map(r => r.datasetInstanceId), ...readDatasetIndex().map(r => r.datasetInstanceId)]);
  const uploaded = records.map(uploadedAgentDataset).filter((d): d is AgentSourceDataset => !!d);
  const project = projectId ? getProjectDatasets(projectId) : [];
  const direct = requestedId ? getDataset(requestedId) : null;
  // Never substitute a compacted legacy upload or a project default for an explicit source.
  const catalog = import.meta.env?.VITE_WORKSPACE_DATA_MODE === 'server' ? [] :
    [...project, ...(direct ? [direct] : []), ...syntheticAgentDatasets(projectId)].filter(d => !uploadIds.has(d.id));
  const all = [...uploaded, ...catalog];
  const unique = new Map<string, DemoDataset>();
  for (const dataset of all) if (!unique.has(dataset.id)) unique.set(dataset.id, dataset);
  const experiments = getLocalExperiments(projectId);
  const resolved = [...unique.values()].map(d => withRecordedRamanAcquisition(withRecordedFtirAcquisition(withRecordedXpsAcquisition(['XPS', 'FTIR', 'Raman'].includes(d.technique)
    ? { ...d, agentSourceContext: { ...(d as AgentSourceDataset).agentSourceContext, fidelity: uploadIds.has(d.id) ? (d as AgentSourceDataset).agentSourceContext?.fidelity : 'FULL_RESOLUTION' } }
    : d, experiments), experiments), experiments));
  return Promise.all(resolved.map(async d => {
    // Only the existing built-in catalog input can obtain this prospective Demo classification.
    if (uploadIds.has(d.id) || d.processingState.imported || d.metadata.operator !== 'DIFARYX demo') return d;
    const contextual = d as AgentSourceDataset;
    const source = sourceFromDataset(contextual);
    if (d.technique === 'Raman') {
      const syntheticDemo = await prepareRamanSyntheticDemoSource(source);
      return syntheticDemo ? { ...d, agentSourceContext: { ...contextual.agentSourceContext, syntheticDemo, sourceOrigin: RAMAN_SYNTHETIC_DEMO.origin } } : d;
    }
    if (d.technique === 'FTIR') {
      const syntheticDemo = await prepareFtirSyntheticDemoSource(source);
      return syntheticDemo ? { ...d, agentSourceContext: { ...contextual.agentSourceContext, syntheticDemo, sourceOrigin: FTIR_SYNTHETIC_DEMO.origin } } : d;
    }
    const syntheticDemo = await prepareXpsSyntheticDemoSource({ ...source,
      sourceOrigin: (d.metadata as typeof d.metadata & { origin?: string }).origin ?? source.sourceOrigin });
    return syntheticDemo ? { ...d, agentSourceContext: { ...contextual.agentSourceContext, syntheticDemo, sourceOrigin: XPS_SYNTHETIC_DEMO.origin } } : d;
  }));
}
