import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyTechniqueDatasetProject } from '../ScientificRecordBoundary';
import { api } from '../../../services/api/client';

vi.mock('../../../services/api/client', () => ({ api: { tenantRequest: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());
describe('technique launch project/dataset identity boundary', () => {
  it('accepts the protected metadata identity for the selected project', async () => {
    vi.mocked(api.tenantRequest).mockResolvedValue({ id: 'dataset-a', projectId: 'project-a' });
    const controller = new AbortController();
    await expect(verifyTechniqueDatasetProject('dataset-a', 'project-a', 'org-a', controller.signal)).resolves.toBeUndefined();
    expect(api.tenantRequest).toHaveBeenCalledWith('/api/v1/datasets/dataset-a', { organizationId: 'org-a', signal: controller.signal });
  });
  it('rejects an otherwise owned dataset from a different project', async () => {
    vi.mocked(api.tenantRequest).mockResolvedValue({ id: 'dataset-a', projectId: 'project-a' });
    await expect(verifyTechniqueDatasetProject('dataset-a', 'project-b', 'org-a')).rejects.toThrow('does not belong to the selected project');
  });
  it('rejects a mismatched dataset identity and propagates server denial', async () => {
    vi.mocked(api.tenantRequest).mockResolvedValue({ id: 'another-dataset', projectId: 'project-a' });
    await expect(verifyTechniqueDatasetProject('dataset-a', 'project-a', 'org-a')).rejects.toThrow('does not belong');
    vi.mocked(api.tenantRequest).mockRejectedValue(new Error('404 dataset unavailable'));
    await expect(verifyTechniqueDatasetProject('dataset-a', 'project-a', 'org-b')).rejects.toThrow('404 dataset unavailable');
  });
});
