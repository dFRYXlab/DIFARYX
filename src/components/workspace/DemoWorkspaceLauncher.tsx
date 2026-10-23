import React from 'react';
import { Link, useSearchParams, Navigate } from 'react-router-dom';
import {
  ArrowRight,
  FlaskConical,
  Layers3,
  Upload,
} from 'lucide-react';
import { DashboardLayout } from '../layout/DashboardLayout';
import { Card } from '../ui/Card';
import { useAuth } from '../../contexts/AuthContext';
import { formatChemicalFormula } from '../../utils';
import {
  getStoredWorkspaceMode,
  setWorkspaceMode,
} from '../../utils/workspaceMode';
import {
  buildEvidenceRouteSearch,
  getEvidenceRouteContext,
  type EvidenceRouteContext,
} from '../../utils/evidenceRouteContext';
import { getProjectEvidenceSnapshot } from '../../utils/evidenceSnapshot';
import { getAnalysisSessions } from '../../data/analysisSessions';
import { AnalysisWorkspaceHome } from '../../pages/AnalysisWorkspace';
import {
  demoProjectRegistry,
  getRegistryProject,
  isKnownProjectId,
  normalizeRegistryProjectId,
  type RegistryProject,
  type TechniqueId,
} from '../../data/demoProjectRegistry';

type WorkspaceTechniqueId = Exclude<TechniqueId, 'multi'>;

const TECHNIQUE_ORDER: WorkspaceTechniqueId[] = ['xrd', 'xps', 'ftir', 'raman'];

const TECHNIQUE_DISPLAY_NAMES: Record<WorkspaceTechniqueId, string> = {
  xrd: 'XRD',
  xps: 'XPS',
  ftir: 'FTIR',
  raman: 'Raman',
};

function techniqueRoute(technique: WorkspaceTechniqueId, projectId: string) {
  return `/workspace/${technique}?project=${projectId}&mode=demo`;
}

function projectTechniqueIds(project: RegistryProject) {
  return project.selectedTechniques.filter((technique): technique is Exclude<TechniqueId, 'multi'> => (
    technique !== 'multi'
  ));
}

function WorkspaceEmptyState({ email }: { email?: string }) {
  return (
    <DashboardLayout>
      <div className="flex-1 overflow-y-auto bg-slate-50">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-text-main">Workspace</h1>
            <p className="mt-1 text-sm text-text-muted">
              {email ? `Signed in as ${email}. ` : ''}User Workspace is empty until evidence is uploaded or a project is created.
            </p>
          </div>
          <Card className="rounded-lg border-dashed bg-white p-10 text-center">
            <Upload size={42} className="mx-auto text-text-dim" />
            <h2 className="mt-4 text-lg font-bold text-text-main">No active user project</h2>
            <p className="mt-2 text-sm text-text-muted">Upload evidence to start</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link
                to="/workspace?action=upload&source=user_uploaded"
                className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90"
              >
                Upload evidence
              </Link>
              <Link
                to="/dashboard"
                className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50"
              >
                Create project
              </Link>
              <Link
                to="/workspace?project=cu-fe2o4-spinel&mode=demo"
                onClick={() => setWorkspaceMode('demo')}
                className="inline-flex h-9 items-center justify-center rounded-md border border-primary bg-primary/10 px-3 text-xs font-bold text-primary hover:bg-primary/20"
              >
                Use demo project
              </Link>
            </div>
            <p className="mt-5 text-xs font-semibold text-amber-700">External writes disabled</p>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}

function DemoProjectPrompt({ projectId }: { projectId: string }) {
  return (
    <DashboardLayout>
      <div className="flex-1 overflow-y-auto bg-slate-50">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
          <Card className="rounded-lg bg-white p-6">
            <h1 className="text-xl font-bold text-text-main">Demo project requires Demo Mode</h1>
            <p className="mt-2 text-sm text-text-muted">
              This route points to a preloaded demo project. User Workspace will not auto-load demo data after Google sign-in.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                to={`/workspace?project=${projectId}&mode=demo`}
                onClick={() => setWorkspaceMode('demo')}
                className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90"
              >
                Open in Demo Mode
              </Link>
              <Link
                to="/workspace"
                className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50"
              >
                Return to User Workspace
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}

function UploadedWorkspaceState({ routeContext, email }: { routeContext: EvidenceRouteContext; email?: string }) {
  const snapshot = getProjectEvidenceSnapshot(null, {
    source: routeContext.source,
    analysisSessionId: routeContext.sessionId,
    uploadedRunId: routeContext.uploadedRunId,
    driveFileId: routeContext.driveFileId,
    projectIdExplicit: false,
  });
  const evidenceQuery = buildEvidenceRouteSearch(routeContext);
  const technique = snapshot.primaryTechnique.toLowerCase() as TechniqueId;
  const techniqueQuery = `mode=quick${evidenceQuery ? `&${evidenceQuery}` : ''}`;
  const workspacePath = `/workspace/${technique}?${techniqueQuery}`;
  const suffix = evidenceQuery ? `?${evidenceQuery}` : '';
  const activeDataset = snapshot.activeDataset;

  return (
    <DashboardLayout>
      <div className="flex-1 overflow-y-auto bg-slate-50">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-text-main">Workspace</h1>
            <p className="mt-1 text-sm text-text-muted">
              {email ? `Signed in as ${email}. ` : ''}User-uploaded evidence is active in the User Workspace.
            </p>
          </div>

          <Card className="rounded-lg bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  User-uploaded evidence
                </span>
                <h2 className="mt-3 text-lg font-bold text-text-main">{activeDataset?.fileName ?? snapshot.sampleIdentity}</h2>
                <p className="mt-1 text-sm text-text-muted">
                  {snapshot.primaryTechnique} / {snapshot.sourceLabel ?? 'User-uploaded evidence'} / External writes disabled
                </p>
              </div>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                {snapshot.availableTechniques.join(', ') || 'Metadata only'}
              </span>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-md border border-border bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Active dataset</p>
                <p className="mt-1 truncate text-sm font-bold text-text-main">{activeDataset?.fileName ?? 'Uploaded evidence'}</p>
              </div>
              <div className="rounded-md border border-border bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Session</p>
                <p className="mt-1 truncate text-sm font-bold text-text-main">{routeContext.sessionId ?? routeContext.uploadedRunId ?? 'Local upload'}</p>
              </div>
              <div className="rounded-md border border-border bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Validation</p>
                <p className="mt-1 text-sm font-bold text-text-main">{snapshot.validationGaps.length} open boundary note{snapshot.validationGaps.length === 1 ? '' : 's'}</p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <Link to={workspacePath} className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90">
                Open technique workspace
              </Link>
              <Link to="/workspace?action=upload&source=user_uploaded" className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-primary bg-primary/10 px-3 text-xs font-bold text-primary hover:bg-primary/20">
                <Upload size={14} />
                Upload evidence
              </Link>
              <Link to={`/demo/agent${suffix}`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                Send to Agent
              </Link>
              <Link to={`/notebook${suffix}${suffix ? '&' : '?'}template=research`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                Send to Notebook
              </Link>
              <Link to={`/report${suffix}${suffix ? '&' : '?'}template=xrd-summary`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                Create Report
              </Link>
              <Link to={`/workspace/multi${suffix}`} className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-slate-50">
                Open Multi-Tech
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}

function HubCard({
  icon: Icon,
  title,
  purpose,
  children,
  cta,
}: {
  icon: React.ElementType;
  title: string;
  purpose: string;
  children?: React.ReactNode;
  cta?: React.ReactNode;
}) {
  return (
    <Card className="flex min-h-[220px] flex-col rounded-lg bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-text-main">{title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">{purpose}</p>
        </div>
      </div>
      {children ? <div className="mt-4 flex-1">{children}</div> : <div className="flex-1" />}
      {cta && <div className="mt-4">{cta}</div>}
    </Card>
  );
}

export function DemoWorkspaceLauncher() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const requestedProjectId = searchParams.get('project');
  const routeContext = getEvidenceRouteContext({
    authUser: user,
    searchParams,
    storedMode: getStoredWorkspaceMode(),
  });
  const effectiveWorkspaceMode = routeContext.effectiveWorkspaceMode;
  const isUserWorkspace = effectiveWorkspaceMode === 'user';
  const knownDemoProjectRequested = Boolean(requestedProjectId) && isKnownProjectId(requestedProjectId);

  if (routeContext.isUploadedContext && searchParams.get('action') !== 'upload') {
    return <UploadedWorkspaceState routeContext={routeContext} email={user?.email} />;
  }

  if (isUserWorkspace && knownDemoProjectRequested) {
    return <DemoProjectPrompt projectId={requestedProjectId!} />;
  }

  if (isUserWorkspace) {
    let catalog;
    try { catalog = getAnalysisSessions(); }
    catch { return <AnalysisWorkspaceHome />; }
    const userSessions = catalog
      .filter((s) => s.source === 'user_uploaded')
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    if (searchParams.get('action') === 'upload' || userSessions.length === 0) {
      return <AnalysisWorkspaceHome />;
    }

    const latestSession = userSessions[0];
    const source = latestSession.source === 'user_uploaded' ? 'user_uploaded' : 'quick_analysis';
    const uploadedRunParam = latestSession.uploadedRunId ? `&upload=${encodeURIComponent(latestSession.uploadedRunId)}` : '';
    const targetPath = `/workspace?source=${source}&sessionId=${encodeURIComponent(latestSession.analysisId)}${uploadedRunParam}&technique=${latestSession.technique}`;
    return <Navigate to={targetPath} replace />;
  }

  const projectId = normalizeRegistryProjectId(requestedProjectId);
  const project = getRegistryProject(projectId);
  const invalidProjectRequested = Boolean(requestedProjectId) && !isKnownProjectId(requestedProjectId);
  const availableTechniques = projectTechniqueIds(project);

  const updateProject = (nextProjectId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('project', nextProjectId);
    setSearchParams(next, { replace: false });
  };

  return (
    <DashboardLayout>
      <div className="min-h-0 flex-1 overflow-y-auto bg-soft">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4">
          {invalidProjectRequested && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <span className="font-semibold">Project not found.</span> Showing {formatChemicalFormula(project.title)} demo workspace.
            </div>
          )}

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-[-0.025em] text-text-main">Workspace</h1>
            </div>
            <label className="min-w-[260px] text-xs">
              <span className="mb-1 block font-bold uppercase tracking-wider text-text-muted">Active project</span>
              <select
                value={project.id}
                onChange={(event) => updateProject(event.target.value)}
                className="h-10 w-full rounded-md border border-border bg-white px-3 text-sm font-semibold text-text-main shadow-sm outline-none focus:border-primary"
              >
                {demoProjectRegistry.map((item) => (
                  <option key={item.id} value={item.id}>{item.title}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <HubCard
              icon={Upload}
              title="Import Data"
              purpose="Import a new analytical file."
              cta={
                <Link
                  to="/workspace?action=upload&source=user_uploaded"
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90"
                >
                  Import Data <ArrowRight size={13} />
                </Link>
              }
            />

            <HubCard
              icon={FlaskConical}
              title="Technique Benches"
              purpose="Open a focused technique workspace."
            >
              <div className="grid grid-cols-2 gap-2">
                {TECHNIQUE_ORDER.map((technique) => {
                  const available = availableTechniques.includes(technique);
                  const labelShort = TECHNIQUE_DISPLAY_NAMES[technique];
                  return (
                    <Link
                      key={technique}
                      to={techniqueRoute(technique, project.id)}
                      className={`rounded-[8px] border px-2.5 py-2 text-xs transition-colors ${
                        available
                          ? 'border-primary/25 bg-primary/5 text-primary hover:bg-primary/10'
                          : 'border-border bg-slate-50 text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      <span className="block font-bold">{labelShort}</span>
                      <span className="mt-1 block text-[10px] leading-snug">
                        {available ? 'Evidence Available' : 'No Dataset'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </HubCard>

            <HubCard
              icon={Layers3}
              title="Cross-Tech"
              purpose="Compare evidence across available techniques."
              cta={
                <Link
                  to={`/workspace/multi?project=${project.id}&mode=demo`}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-primary bg-primary/10 px-3 text-xs font-bold text-primary hover:bg-primary/20"
                >
                  Open Cross-Tech <ArrowRight size={13} />
                </Link>
              }
            >
              <div className="space-y-2 text-xs">
                <div className="rounded-md border border-border bg-slate-50 px-2 py-2">
                  <span className="font-bold text-text-main">{availableTechniques.length}</span>
                  <span className="ml-1 text-text-muted">techniques available</span>
                </div>
                {availableTechniques.length > 0 && (
                  <p className="font-semibold text-text-muted">
                    {availableTechniques.map((t) => TECHNIQUE_DISPLAY_NAMES[t]).join(' · ')}
                  </p>
                )}
              </div>
            </HubCard>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

export default DemoWorkspaceLauncher;
