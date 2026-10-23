import type { ProjectResponse } from '../services/api/types';

export type ProjectContextState = 'LOADING' | 'NO_PROJECTS' | 'PROJECTS_AVAILABLE_NONE_SELECTED' | 'PROJECT_SELECTED' | 'STALE_SELECTION' | 'ERROR';
export function resolveProjectContext(projects: ProjectResponse[], selectedId: string | null, loading: boolean, error: boolean) {
  if (loading) return { status: 'LOADING' as const, selectedProject: null };
  if (error) return { status: 'ERROR' as const, selectedProject: null };
  const selectedProject = projects.find(project => project.id === selectedId) ?? null;
  const status: ProjectContextState = selectedId && !selectedProject ? 'STALE_SELECTION'
    : selectedProject ? 'PROJECT_SELECTED' : projects.length ? 'PROJECTS_AVAILABLE_NONE_SELECTED' : 'NO_PROJECTS';
  return { status, selectedProject };
}

export interface ProjectDatasetState {
  id: string; projectId: string; technique: string; displayFilename: string; datasetStatus: string; createdAt: string;
  result?: { runId: string; resultId: string; featureCount?: number };
}
export type ScientificDisplayState = 'NO PROJECT' | 'PROJECT EXISTS, NO DATASET' | 'DATASET EXISTS, NOT PROCESSED'
  | 'PROCESSING' | 'PROCESSING FAILED' | 'RESULT SAVE FAILED' | 'PERSISTED RESULT EXISTS' | 'SCIENTIFIC STATE UNKNOWN' | 'DATASET UNAVAILABLE';
export function scientificDisplayState(input: {
  projectId: string | null; datasets: ProjectDatasetState[]; loading?: boolean; error?: boolean;
  activity?: 'processing' | 'failed' | 'save_failed' | null;
}): ScientificDisplayState {
  if (!input.projectId) return 'NO PROJECT';
  if (input.activity === 'processing') return 'PROCESSING';
  if (input.activity === 'failed') return 'PROCESSING FAILED';
  if (input.activity === 'save_failed') return 'RESULT SAVE FAILED';
  if (input.loading || input.error) return 'SCIENTIFIC STATE UNKNOWN';
  const datasets = input.datasets.filter(dataset => dataset.projectId === input.projectId);
  if (!datasets.length) return 'PROJECT EXISTS, NO DATASET';
  if (datasets.some(dataset => dataset.result)) return 'PERSISTED RESULT EXISTS';
  if (datasets.some(dataset => dataset.datasetStatus === 'unknown')) return 'SCIENTIFIC STATE UNKNOWN';
  if (datasets.every(dataset => !['pending_validation', 'validating', 'valid'].includes(dataset.datasetStatus))) return 'DATASET UNAVAILABLE';
  return 'DATASET EXISTS, NOT PROCESSED';
}

export const PROJECT_SELECTION_KEY = 'difaryx-selected-project:v1';
export function projectSelectionKey(userId: string, organizationId: string) {
  return `${PROJECT_SELECTION_KEY}:${encodeURIComponent(userId)}:${encodeURIComponent(organizationId)}`;
}
