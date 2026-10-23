import { afterEach, describe, expect, it } from 'vitest';
import { uploadedAgentDataset, requestedAgentDataset, sourceFromDataset, loadAgentDatasets } from '../../components/agent-demo/agentSourceContext';
import { DATASET_INDEX_KEY } from '../../data/uploadedSignalRuns';
import type { CanonicalDatasetRecord } from '../../data/uploadedSignalRuns';
describe('Agent canonical source intake', () => {
  afterEach(() => localStorage.removeItem(DATASET_INDEX_KEY));
  const record = { datasetInstanceId: 'instance-exact', projectId: 'project', sampleId: 'sample', sampleName: 'Sample', fileName: 'exact.xy', technique: 'XRD', fidelity: 'FULL_RESOLUTION', availability: 'AVAILABLE', rawPoints: [{ x: 10, y: 7 }, { x: 11, y: 8 }], lockedContext: { xAxisLabel: '2θ', yAxisLabel: 'Intensity' } } as CanonicalDatasetRecord;
  it('uses immutable upload identity and complete raw points', () => {
    const dataset = uploadedAgentDataset(record)!;
    expect(dataset.id).toBe(record.datasetInstanceId); expect(dataset.sampleName).toBe(record.sampleName); expect(sourceFromDataset(dataset).sampleIdentity).toBe(record.sampleId); expect(dataset.dataPoints).toEqual(record.rawPoints);
  });
  it.each(['XPS', 'FTIR', 'Raman'] as const)('retains %s as unsupported instead of relabeling it XRD', technique => { expect(uploadedAgentDataset({ ...record, technique })?.technique).toBe(technique); });
  it('rejects missing or compacted coordinates', () => {
    expect(uploadedAgentDataset({ ...record, rawPoints: null })).toBeNull();
    expect(uploadedAgentDataset({ ...record, fidelity: 'LEGACY_COMPACTED' })).toBeNull();
    expect(uploadedAgentDataset({ ...record, availability: 'RAW_UNAVAILABLE' })).toBeNull();
  });
  it('does not replace an indexed unavailable upload with a same-ID demo source', async () => {
    localStorage.setItem(DATASET_INDEX_KEY, JSON.stringify([{ datasetInstanceId: 'xrd-cufe2o4-clean', availability: 'RAW_UNAVAILABLE' }]));
    expect((await loadAgentDatasets('cu-fe2o4-spinel', 'xrd-cufe2o4-clean')).some(d => d.id === 'xrd-cufe2o4-clean')).toBe(false);
  });
  it('honors explicit datasetInstanceId over unrelated context', () => { expect(requestedAgentDataset(new URLSearchParams('datasetInstanceId=exact&dataset=other'))).toBe('exact'); });
});
