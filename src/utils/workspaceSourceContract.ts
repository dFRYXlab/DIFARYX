import { getDataset, getDatasetsByTechnique, resolveProjectXpsDataset, type DemoDataset, type DemoProject, type Technique } from '../data/demoProjects';

/** Resolve source data, never a displayed processing result. Explicit IDs fail closed. */
export function resolveWorkspaceDataset(
  project: DemoProject | { _raw: DemoProject } | null,
  technique: string,
  explicitDatasetId?: string | null,
): DemoDataset | null {
  if (!project) return null;
  const raw = '_raw' in project ? project._raw : project;
  const matches = (dataset: DemoDataset | null) => dataset?.projectId === raw.id
    && dataset.technique.toLowerCase() === technique && dataset.dataPoints.length > 0;
  if (explicitDatasetId) {
    const dataset = getDataset(explicitDatasetId);
    return matches(dataset) ? dataset : null;
  }
  if (technique === 'xps') return resolveProjectXpsDataset(raw);
  const declared = raw.evidenceSources.find(source => source.technique.toLowerCase() === technique);
  const dataset = declared ? getDataset(declared.datasetId) : null;
  if (matches(dataset)) return dataset;
  // Existing Demo projects can declare contextual evidence IDs separately from their
  // generated dataset. Only an unambiguous default is selectable; the UI names both.
  const candidates = getDatasetsByTechnique(raw.id, (technique === 'raman' ? 'Raman' : technique.toUpperCase()) as Technique)
    .filter(candidate => matches(candidate));
  return candidates.length === 1 ? candidates[0] : null;
}
