import { describe, expect, it } from 'vitest';
import { getDataset, getProject } from '../demoProjects';

describe('cufe2o4-sba15 project technique dataset identity', () => {
  it.each(['FTIR', 'Raman'] as const)('%s evidence source resolves to its project-linked dataset', (technique) => {
    const project = getProject('cufe2o4-sba15');
    expect(project).toBeDefined();

    const source = project!.evidenceSources.find((item) => item.technique === technique);
    expect(source).toBeDefined();
    expect(source!.available).toBe(true);

    const dataset = getDataset(source!.datasetId);
    expect(dataset).not.toBeNull();
    expect(dataset?.id).toBe(source!.datasetId);
    expect(dataset?.projectId).toBe(project!.id);
    expect(dataset?.technique).toBe(technique);
    expect(dataset?.dataPoints).toHaveLength(520);
  });
});
