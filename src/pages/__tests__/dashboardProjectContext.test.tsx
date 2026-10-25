import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../Dashboard';
import { setRecordScope } from '../../utils/recordNamespace';
import { ExperimentModal } from '../../components/workspace/ExperimentModal';
import { ProjectContextStatus } from '../../components/workspace/ProjectContextStatus';
const state = vi.hoisted(() => ({ context: null as any }));
vi.mock('../../contexts/ProjectContext', () => ({ useProjectContext: () => state.context }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, user: { userId: 'user-a', provider: 'server', email: 'local@example.test' }, signOut: vi.fn() }) }));
vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: any) => <main>{children}</main> }));
const project = { id: 'project-a', title: 'Authorized research A', description: 'Server metadata', organizationId: 'org-a', ownerUserId: 'user-a', createdAt: '', updatedAt: '' };
function render(node: React.ReactNode) { return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>); }
beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); localStorage.clear();
  setRecordScope({ userId: 'user-a', organizationId: 'org-a' });
  state.context = { server: true, status: 'NO_PROJECTS', projects: [], selectedProject: null, selectedProjectId: null,
    error: null, scienceError: null, scienceLoading: false, datasets: [], selectProject: vi.fn(), switchOrganization: vi.fn(), retry: vi.fn(), retryScience: vi.fn(),
    organization: { activeOrganizationId: 'org-a', organizations: [{ id: 'org-a', displayName: 'Local A' }] } };
});
afterEach(() => { setRecordScope(null); vi.unstubAllEnvs(); });
describe('Dashboard and modal use nullable authorized context', () => {
  it('closed ExperimentModal never dereferences a missing project', () => {
    expect(render(<ExperimentModal open={false} defaultProjectId="missing" onClose={() => {}} onCreated={() => {}} />)).toBe('');
  });
  it.each(['NO_PROJECTS', 'LOADING', 'STALE_SELECTION', 'ERROR'])('Dashboard safely renders %s without demo ownership', status => {
    state.context.status = status;
    const html = render(<Dashboard />);
    expect(html).toContain('Research dashboard');
    expect(html).not.toContain('CuFe');
    expect(html).not.toContain('61 persisted features');
    if (status === 'LOADING' || status === 'ERROR') expect(html).toContain('Unknown');
  });
  it('renders the real server catalog and selected identity', () => {
    Object.assign(state.context, { status: 'PROJECT_SELECTED', projects: [project], selectedProject: project, selectedProjectId: project.id });
    const html = render(<Dashboard />);
    expect(html).toContain(project.title); expect(html).toContain('project=project-a');
    expect(html).toContain('PROJECT EXISTS, NO DATASET'); expect(html).not.toContain('CuFe');
  });
  it('open modal without selection keeps an actionable truthful boundary', () => {
    const html = render(<ExperimentModal open defaultProjectId="foreign" onClose={() => {}} onCreated={() => {}} />);
    expect(html).toContain('Choose a project'); expect(html).toContain('Close'); expect(html).not.toContain('CuFe');
  });
  it('valid selected project opens the existing experiment workflow', () => {
    Object.assign(state.context, { status: 'PROJECT_SELECTED', projects: [project], selectedProject: project, selectedProjectId: project.id });
    const html = render(<ExperimentModal open defaultProjectId={project.id} onClose={() => {}} onCreated={() => {}} />);
    expect(html).toContain(project.title); expect(html).toContain('Experiment title');
  });
  it.each([null, { userId: 'user-a', organizationId: 'foreign-org' }])('missing/foreign record scope cannot open or write an experiment', scope => {
    Object.assign(state.context, { status: 'PROJECT_SELECTED', projects: [project], selectedProject: project, selectedProjectId: project.id });
    setRecordScope(scope);
    const before = localStorage.length;
    const html = render(<ExperimentModal open defaultProjectId={project.id} onClose={() => {}} onCreated={() => {}} />);
    expect(html).toContain('Choose a project');
    expect(html).not.toContain('Experiment title');
    expect(localStorage.length).toBe(before);
  });
  it('result count requires a persisted result and respects the selected project', () => {
    Object.assign(state.context, { status: 'PROJECT_SELECTED', projects: [project], selectedProject: project, selectedProjectId: project.id,
      datasets: [{ id: 'data', projectId: project.id, technique: 'xrd', datasetStatus: 'valid', displayFilename: 'actual.xy' }] });
    expect(render(<ProjectContextStatus />)).toContain('DATASET EXISTS, NOT PROCESSED');
    expect(render(<ProjectContextStatus />)).not.toContain('persisted features');
    state.context.datasets[0].result = { runId: 'run', resultId: 'result', featureCount: 61 };
    expect(render(<ProjectContextStatus />)).toContain('61 persisted features');
    state.context.selectedProject = null; state.context.selectedProjectId = null; state.context.status = 'STALE_SELECTION';
    expect(render(<ProjectContextStatus />)).not.toContain('61 persisted features');
  });
  it('preserves intentional Demo Dashboard examples', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); state.context = null;
    const html = render(<Dashboard />); expect(html).toContain('Research dashboard'); expect(html).toContain('CuFe');
  });
  it.each(['NiFe2O4 and α-Fe₂O₃', 'CuFe₂O₄/SBA-15'])('shows the literal user project name %s without inferred chemical formatting', title => {
    const named = { ...project, title };
    Object.assign(state.context, { status: 'PROJECT_SELECTED', projects: [named], selectedProject: named, selectedProjectId: named.id });
    const html = render(<Dashboard />);
    expect(html).toContain(title);
    expect(html).not.toContain('SBA-₁₅');
    expect(html).not.toContain('NiFe₂O₄');
  });
});
