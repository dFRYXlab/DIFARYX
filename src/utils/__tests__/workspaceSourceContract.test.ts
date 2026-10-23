import { describe, expect, it } from 'vitest';
import { getProject, getDatasetsByTechnique } from '../../data/demoProjects';
import { resolveWorkspaceDataset } from '../workspaceSourceContract';
import { workspaceRecordedParameterRows } from '../workspaceRecordedParameters';

describe('W1 exact workspace source contract', () => {
  it.each(['XRD', 'XPS', 'FTIR', 'Raman'] as const)('%s resolves the same original catalog points as the Agent source catalog', technique => {
    const project = getProject('cufe2o4-sba15')!;
    const source = getDatasetsByTechnique(project.id, technique)[0];
    const before = structuredClone(source);
    expect(resolveWorkspaceDataset(project, technique.toLowerCase(), source.id)).toEqual(source);
    expect(resolveWorkspaceDataset(project, technique.toLowerCase(), 'missing-w1-source')).toBeNull();
    expect(resolveWorkspaceDataset(getProject('cofe2o4'), technique.toLowerCase(), source.id)).toBeNull();
    const wrongTechnique = technique === 'XRD' ? 'xps' : 'xrd';
    expect(resolveWorkspaceDataset(project, wrongTechnique, source.id)).toBeNull();
    expect(source).toEqual(before);
  });
  it('cannot select a dataset without its project or fabricate a standalone source', () => {
    expect(resolveWorkspaceDataset(null, 'xrd', 'cufe2o4-sba15-xrd-demo')).toBeNull();
    expect(resolveWorkspaceDataset(getProject('cu-fe2o4-spinel'), 'ftir')).toBeNull();
  });
  it('exposes exact recorded parameters and missing values without changing the record', () => {
    const record = { baselineMethod: 'None', windowSize: 5, zero: 0, absent: undefined,
      invalid: NaN, runnerParameters: { wavelength: 1.5406 }, candidateIds: [], enabled: false };
    const before = structuredClone(record);
    expect(workspaceRecordedParameterRows(record)).toEqual([
      { label: 'Baseline method', value: 'None' }, { label: 'Window size', value: '5' },
      { label: 'Zero', value: '0' }, { label: 'Absent', value: 'Not recorded' },
      { label: 'Invalid', value: 'Not recorded' }, { label: 'Runner parameters: wavelength', value: '1.5406' },
      { label: 'Candidate ids', value: 'None recorded' }, { label: 'Enabled', value: 'false' },
    ]);
    expect(record).toEqual(before);
  });
});
