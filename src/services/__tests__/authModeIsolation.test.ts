import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRecordScope } from '../../utils/recordNamespace';
import { getEffectiveWorkspaceMode, getStoredWorkspaceMode, setWorkspaceMode } from '../../utils/workspaceMode';
import { getDataset, getProject, demoProjects } from '../../data/demoProjects';
import { syntheticAgentDatasets, loadAgentDatasets } from '../../components/agent-demo/agentSourceContext';
describe('customer mode rejects automatic examples', () => {
  beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');
    setRecordScope({userId:'new-internal-user',organizationId:'new-owned-organization'}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); setRecordScope(null); });
  it('does not downgrade a server artifact from URL/profile labels', () => {
    expect(getEffectiveWorkspaceMode({searchParams:'mode=demo',authUser:{provider:'google'}})).toBe('user');
  });
  it('cannot switch a customer artifact into seeded demo mode through a mode event', () => {
    vi.stubGlobal('window',{...window,dispatchEvent:vi.fn()});
    setWorkspaceMode('demo');
    expect(getStoredWorkspaceMode()).toBe('user');
  });
  it('does not expose seeded project/dataset/Agent catalogs as customer records', async () => {
    for (const project of demoProjects) expect(getProject(project.id)).toBeNull();
    expect(getDataset('cufe2o4-sba15-xps-demo')).toBeNull();
    expect(syntheticAgentDatasets('cu-fe2o4-spinel')).toEqual([]);
    expect(await loadAgentDatasets('cu-fe2o4-spinel',null)).toEqual([]);
  });
  it('retains approved examples in explicitly selected demo mode', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');
    expect(getProject(demoProjects[0].id)).not.toBeNull();
    expect(syntheticAgentDatasets(demoProjects[0].id).length).toBeGreaterThan(0);
  });
});
