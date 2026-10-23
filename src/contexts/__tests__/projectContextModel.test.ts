import { describe, expect, it } from 'vitest';
import { projectSelectionKey, resolveProjectContext, scientificDisplayState, type ProjectDatasetState } from '../projectContextModel';
import type { ProjectResponse } from '../../services/api/types';

const a: ProjectResponse = { id: 'project-a', organizationId: 'org-a', ownerUserId: 'user-a', title: 'A research', createdAt: '', updatedAt: '' };
const dataset: ProjectDatasetState = { id: 'dataset-a', projectId: a.id, technique: 'xrd', displayFilename: 'actual.xy', datasetStatus: 'pending_validation', createdAt: '' };
describe('authorized project selection contract', () => {
  it.each([
    [[], null, false, false, 'NO_PROJECTS'],
    [[a], null, false, false, 'PROJECTS_AVAILABLE_NONE_SELECTED'],
    [[a], a.id, false, false, 'PROJECT_SELECTED'],
    [[a], 'removed-project', false, false, 'STALE_SELECTION'],
    [[], a.id, false, false, 'STALE_SELECTION'],
    [[a], a.id, true, false, 'LOADING'],
    [[a], a.id, false, true, 'ERROR'],
  ] as const)('resolves %s / %s without inventing a project', (projects, id, loading, error, status) => {
    const result = resolveProjectContext([...projects], id, loading, error);
    expect(result.status).toBe(status);
    expect(result.selectedProject).toEqual(status === 'PROJECT_SELECTED' ? a : null);
  });
  it('rejects A selection against B authorized catalog, even with A cached presentation', () => {
    expect(resolveProjectContext([], a.id, false, false).selectedProject).toBeNull();
    expect(projectSelectionKey('a', 'org')).not.toBe(projectSelectionKey('b', 'org'));
    expect(projectSelectionKey('a', 'org-a')).not.toBe(projectSelectionKey('a', 'org-b'));
  });
  it('does not choose the first project implicitly', () => {
    expect(resolveProjectContext([a], null, false, false).selectedProject).toBeNull();
  });
});
describe('scientific state uses data/result authority, not metadata or feature placeholders', () => {
  it('distinguishes no project, no dataset, and unprocessed source', () => {
    expect(scientificDisplayState({ projectId: null, datasets: [dataset] })).toBe('NO PROJECT');
    expect(scientificDisplayState({ projectId: a.id, datasets: [] })).toBe('PROJECT EXISTS, NO DATASET');
    expect(scientificDisplayState({ projectId: a.id, datasets: [dataset] })).toBe('DATASET EXISTS, NOT PROCESSED');
  });
  it('distinguishes pending and failed processing from saved results', () => {
    const saved = { ...dataset, result: { runId: 'r', resultId: 'result', featureCount: 0 } };
    expect(scientificDisplayState({ projectId: a.id, datasets: [saved] })).toBe('PERSISTED RESULT EXISTS');
    expect(scientificDisplayState({ projectId: a.id, datasets: [saved], activity: 'processing' })).toBe('PROCESSING');
    expect(scientificDisplayState({ projectId: a.id, datasets: [saved], activity: 'failed' })).toBe('PROCESSING FAILED');
    expect(scientificDisplayState({ projectId: a.id, datasets: [saved], activity: 'save_failed' })).toBe('RESULT SAVE FAILED');
  });
  it('never imports another project result or equates file validation with processing', () => {
    expect(scientificDisplayState({ projectId: 'b', datasets: [{ ...dataset, result: { runId: 'r', resultId: 'v' } }] })).toBe('PROJECT EXISTS, NO DATASET');
    expect(scientificDisplayState({ projectId: a.id, datasets: [{ ...dataset, datasetStatus: 'valid' }] })).toBe('DATASET EXISTS, NOT PROCESSED');
  });
  it('reports unknown on loading/error instead of reviving saved metrics', () => {
    for (const state of [{ loading: true }, { error: true }]) expect(scientificDisplayState({ projectId: a.id, datasets: [dataset], ...state })).toBe('SCIENTIFIC STATE UNKNOWN');
  });
  it('separates unavailable upload from a failed scientific computation', () => {
    expect(scientificDisplayState({ projectId: a.id, datasets: [{ ...dataset, datasetStatus: 'failed' }] })).toBe('DATASET UNAVAILABLE');
  });
});
