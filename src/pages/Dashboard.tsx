import React, { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import {
  ChevronRight,
  FlaskConical,
  Layers,
  Plus,
} from 'lucide-react';
import { Button, cn } from '../components/ui/Button';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ExperimentModal } from '../components/workspace/ExperimentModal';
import { experimentFeedback } from '../services/api/experiments';
import { CreateMenu } from '../components/dashboard/CreateMenu';
import { ProjectNotebookWizard } from '../components/dashboard/ProjectNotebookWizard';
import { QuickExperimentSetup } from '../components/dashboard/QuickExperimentSetup';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_PROJECT_ID } from '../data/demoProjects';
import { formatChemicalFormula } from '../utils';
import {
  demoProjectRegistry,
  jobTypeLabel,
  type RegistryProject,
} from '../data/demoProjectRegistry';
import {
  getAnalysisSessions,
  type AnalysisSession,
} from '../data/analysisSessions';
import {
  getStoredWorkspaceMode,
  setWorkspaceMode,
  getEffectiveWorkspaceMode,
  toWorkspaceMode,
  type WorkspaceMode,
} from '../utils/workspaceMode';
import './Dashboard.css';
import { useProjectContext } from '../contexts/ProjectContext';
import { ProjectContextStatus } from '../components/workspace/ProjectContextStatus';

/* ─── Filter & Tab Types ─── */
type MainTab = 'projects' | 'samples';
type FilterOption = 'all' | 'needs_attention' | 'ready_for_review';

/* ─── Project Helpers ─── */
function getProjectStatus(project: RegistryProject) {
  if (project._raw?.status === 'Report Ready') {
    return {
      label: 'Ready for review',
      dotColor: 'bg-emerald-500',
      textColor: 'text-slate-800',
    };
  }
  if (project.claimStatus === 'validation_limited') {
    return {
      label: 'Validation limited',
      dotColor: 'bg-amber-500',
      textColor: 'text-slate-800',
    };
  }
  if (project.claimStatus === 'requires_validation') {
    return {
      label: 'Needs attention',
      dotColor: 'bg-amber-500',
      textColor: 'text-slate-800',
    };
  }
  if (project.claimStatus === 'supported_assignment') {
    return {
      label: 'Reference-supported',
      dotColor: 'bg-emerald-500',
      textColor: 'text-slate-800',
    };
  }
  return {
    label: project.statusLabel || 'In Progress',
    dotColor: 'bg-slate-400',
    textColor: 'text-slate-500',
  };
}

function getProjectNextAction(project: RegistryProject): string {
  return (
    project.agentWorkflow?.nextDecisionLabel ||
    project._raw?.nextDecisions?.[0]?.label ||
    project.crossTechniqueComparison?.recommendedNextAction ||
    'Review experimental evidence'
  );
}

function ProjectMetadataLine({
  project,
  sessionCount,
}: {
  project: RegistryProject;
  sessionCount: number;
}) {
  const techString = project.techniques.map((t) => t.id.toUpperCase()).join(' · ');
  const jobLabel = project.jobType ? jobTypeLabel(project.jobType) : null;

  return (
    <div className="flex items-center gap-1.5 text-[10.5px] mt-0.5 truncate select-none">
      {sessionCount > 0 && (
        <>
          <span className="text-slate-500 font-normal">
            {sessionCount} {sessionCount === 1 ? 'sample' : 'samples'}
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
        </>
      )}
      <span className="text-[9.5px] font-semibold tracking-[0.06em] text-slate-600 uppercase shrink-0">
        {techString}
      </span>
      {jobLabel && (
        <>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-400 font-normal truncate">
            {jobLabel}
          </span>
        </>
      )}
    </div>
  );
}

/* ─── Sample Helpers ─── */
function getSampleStatus(session: AnalysisSession) {
  switch (session.status) {
    case 'needs-review':
      return {
        label: 'Needs review',
        dotColor: 'bg-amber-500',
        textColor: 'text-slate-800',
      };
    case 'saved':
      return {
        label: 'Saved',
        dotColor: 'bg-slate-400',
        textColor: 'text-slate-500',
      };
    case 'completed':
      return {
        label: 'Completed',
        dotColor: 'bg-emerald-500',
        textColor: 'text-slate-800',
      };
    case 'draft':
      return {
        label: 'Draft',
        dotColor: 'bg-amber-400/90',
        textColor: 'text-slate-700',
      };
    case 'processing':
      return {
        label: 'Processing',
        dotColor: 'bg-blue-500',
        textColor: 'text-blue-800',
      };
    case 'error':
      return {
        label: 'Error',
        dotColor: 'bg-rose-500',
        textColor: 'text-rose-800',
      };
    default:
      return {
        label: session.status,
        dotColor: 'bg-slate-400',
        textColor: 'text-slate-500',
      };
  }
}

function getSampleNextAction(session: AnalysisSession): string {
  if (session.interpretation?.recommendedNextSteps?.[0]) {
    return session.interpretation.recommendedNextSteps[0];
  }
  if (session.status === 'draft') {
    return `Review ${session.technique.toUpperCase()} evidence`;
  }
  if (session.status === 'needs-review') {
    return `Review ${session.technique.toUpperCase()} peak fits`;
  }
  if (!session.projectId) {
    return 'Assign to project';
  }
  return `Open in ${session.technique.toUpperCase()} workspace`;
}

function getSamplePrimaryIdentity(session: AnalysisSession): {
  label: string;
  isFallbackTitle: boolean;
} {
  // 1. sampleId, if a real canonical sample ID exists
  const candidateSampleId = (session as any).sampleId || (session as any).sample_id;
  if (candidateSampleId && typeof candidateSampleId === 'string' && candidateSampleId.trim()) {
    return { label: candidateSampleId.trim(), isFallbackTitle: false };
  }

  // 2. source filename / uploaded filename
  if (session.fileName && typeof session.fileName === 'string' && session.fileName.trim()) {
    return { label: session.fileName.trim(), isFallbackTitle: false };
  }

  // 3. existing session title only as a last-resort fallback
  return {
    label: session.title || session.analysisId || 'Untitled Sample',
    isFallbackTitle: true,
  };
}

function SampleMetadataLine({ session }: { session: AnalysisSession }) {
  const projectPart = session.projectName ? formatChemicalFormula(session.projectName) : 'Unassigned';
  const techPart = session.technique.toUpperCase();
  const fileExt = session.fileType ? `.${session.fileType.replace(/^\./, '').toLowerCase()}` : null;

  return (
    <div className="flex items-center gap-1.5 text-[10.5px] mt-0.5 truncate select-none">
      <span className="text-slate-500 font-normal truncate">
        {projectPart}
      </span>
      <span className="text-slate-300" aria-hidden="true">
        ·
      </span>
      <span className="text-[9.5px] font-semibold tracking-[0.06em] text-slate-600 uppercase shrink-0">
        {techPart}
      </span>
      {fileExt && (
        <>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-[10px] font-normal text-slate-400 lowercase shrink-0">
            {fileExt}
          </span>
        </>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
   Dashboard Component
   ══════════════════════════════════════════════════════════════ */
export default function Dashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const projectContext = useProjectContext();

  const [feedback, setFeedback] = useState('');
  const [experimentModalOpen, setExperimentModalOpen] = useState(false);
  const [experimentProjectId, setExperimentProjectId] = useState<string | undefined>(import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? undefined : DEFAULT_PROJECT_ID);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [projectNotebookWizardOpen, setProjectNotebookWizardOpen] = useState(false);
  const [quickExperimentSetupOpen, setQuickExperimentSetupOpen] = useState(false);
  const [experimentContext, setExperimentContext] = useState<{
    type: 'research' | 'rd' | 'analytical';
    attachment: 'standalone' | 'attach';
  } | null>(null);

  /* Main content tab */
  const [activeTab, setActiveTab] = useState<MainTab>('projects');

  /* Operational Filter: [ All ] [ Needs attention ] [ Ready for review ] */
  const [filter, setFilter] = useState<FilterOption>('all');

  /* Workspace / data mode (demo vs user) */
  const [workspaceMode, setWorkspaceModeState] = useState<WorkspaceMode>(() => toWorkspaceMode(getEffectiveWorkspaceMode({ authUser: user, searchParams: new URLSearchParams(location.search), storedMode: getStoredWorkspaceMode() })));
  const showDemoProjects = workspaceMode !== 'user';
  const isDemoMode = workspaceMode === 'demo';

  const [analysisSessions, setAnalysisSessions] = useState<AnalysisSession[]>([]);

  useEffect(() => {
    setAnalysisSessions(getAnalysisSessions());
    const handleModeChange = (e: CustomEvent) => {
      setWorkspaceModeState(import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? 'user' : e.detail.mode);
    };
    window.addEventListener('workspace-mode-changed', handleModeChange as EventListener);
    return () => {
      window.removeEventListener('workspace-mode-changed', handleModeChange as EventListener);
    };
  }, []);

  useEffect(() => {
    const storedMode = getStoredWorkspaceMode();
    const effectiveMode = getEffectiveWorkspaceMode({
      authUser: user,
      searchParams: new URLSearchParams(location.search),
      storedMode,
    });
    const resolvedMode = toWorkspaceMode(effectiveMode);
    setWorkspaceModeState((current) => (current === resolvedMode ? current : resolvedMode));
    if (storedMode === null && resolvedMode === 'user') {
      setWorkspaceMode('user');
    }
  }, [location.search, user]);

  /* Counts per project for truthful metadata */
  const projectSessionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of analysisSessions) {
      if (s.projectId) {
        counts[s.projectId] = (counts[s.projectId] || 0) + 1;
      }
    }
    return counts;
  }, [analysisSessions]);

  /* Projects Filtered List */
  const filteredProjects = useMemo(() => {
    if (!showDemoProjects) return [];
    if (filter === 'all') return demoProjectRegistry;
    if (filter === 'needs_attention') {
      return demoProjectRegistry.filter(
        (p) =>
          p._raw?.status === 'In Progress' ||
          p._raw?.validationState !== 'complete' ||
          p.validationGapCount > 0,
      );
    }
    if (filter === 'ready_for_review') {
      return demoProjectRegistry.filter((p) => p._raw?.status === 'Report Ready');
    }
    return demoProjectRegistry;
  }, [showDemoProjects, filter]);

  /* Samples Partitioning & Filtering */
  const activeSessions = useMemo(() => {
    return showDemoProjects
      ? analysisSessions.filter((s) => s.source !== 'user_uploaded')
      : analysisSessions.filter((s) => s.source === 'user_uploaded' && (!projectContext?.server || projectContext.projects.some(project => project.id === s.projectId)));
  }, [showDemoProjects, analysisSessions, projectContext?.projects]);

  const filteredSessions = useMemo(() => {
    if (filter === 'all') return activeSessions;
    if (filter === 'needs_attention') {
      return activeSessions.filter((s) => s.status === 'draft' || s.status === 'error');
    }
    if (filter === 'ready_for_review') {
      return activeSessions.filter((s) => s.status === 'needs-review');
    }
    return activeSessions;
  }, [activeSessions, filter]);

  /* Canonical Route Generators */
  const projectUrl = (projectId: string) =>
    `/workspace/analysis?project=${projectId}${isDemoMode ? '&mode=demo' : ''}`;

  const sampleUrl = (session: AnalysisSession) =>
    `/workspace/${session.technique}?session=${session.analysisId}${isDemoMode ? '&mode=demo' : ''}`;

  const catalogUnavailable = projectContext?.server && ['LOADING', 'ERROR'].includes(projectContext.status);
  const projectCount = catalogUnavailable ? 'Unknown' : projectContext?.server ? projectContext.projects.length : showDemoProjects ? demoProjectRegistry.length : 0;
  const sampleCount = catalogUnavailable ? 'Unknown' : activeSessions.length;

  return (
    <>
      <DashboardLayout>
        <div className="flex flex-col min-h-full p-4 md:p-6 gap-3.5 db-page-bg overflow-y-auto">
          {/* ── Operational Header: Cohesive Two-Row Block ── */}
          <div className="flex flex-col gap-2.5 shrink-0">
            {/* Row 1: Title + Primary Action */}
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-[17px] font-semibold tracking-tight text-slate-900 leading-none">
                Research Dashboard
              </h1>

              <div className="flex items-center gap-2 shrink-0">
                {feedback && (
                  <span className="hidden md:inline-flex items-center rounded-md border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                    {feedback}
                  </span>
                )}
                <Button
                  variant="primary"
                  className="gap-1.5 text-[12px] h-7.5 px-3 font-medium shadow-xs"
                  onClick={() => setCreateMenuOpen(true)}
                >
                  <Plus size={13} /> New
                </Button>
              </div>
            </div>

            {/* Row 2: Operational Controls Bar: Tabs + Filters Grouped */}
            <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
              {/* Primary Entity Tabs */}
              <div
                className="inline-flex items-center bg-slate-100/90 p-0.5 rounded-md border border-slate-200/70 shrink-0"
                role="tablist"
                aria-label="Content section"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'projects'}
                  onClick={() => setActiveTab('projects')}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium rounded transition-all select-none',
                    activeTab === 'projects'
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-500 hover:text-slate-800',
                  )}
                >
                  Projects
                  <span
                    className={cn(
                      'text-[10px] tabular-nums ml-0.5',
                      activeTab === 'projects' ? 'text-slate-700 font-semibold' : 'text-slate-400 font-normal',
                    )}
                  >
                    {projectCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'samples'}
                  onClick={() => setActiveTab('samples')}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium rounded transition-all select-none',
                    activeTab === 'samples'
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-500 hover:text-slate-800',
                  )}
                >
                  Samples
                  <span
                    className={cn(
                      'text-[10px] tabular-nums ml-0.5',
                      activeTab === 'samples' ? 'text-slate-700 font-semibold' : 'text-slate-400 font-normal',
                    )}
                  >
                    {sampleCount}
                  </span>
                </button>
              </div>

              {/* Separator */}
              <div className="h-3.5 w-px bg-slate-200 shrink-0 hidden sm:block" aria-hidden="true" />

              {/* Status Filters */}
              <div
                className="flex items-center gap-1 shrink-0"
                role="group"
                aria-label="Status filter"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'needs_attention', label: 'Needs attention' },
                    { id: 'ready_for_review', label: 'Ready for review' },
                  ] as const
                ).map((f) => {
                  const active = filter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      className={cn(
                        'px-2.5 py-0.5 text-[11px] rounded transition-colors select-none',
                        active
                          ? 'bg-slate-200/80 text-slate-800 font-medium'
                          : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100/60 font-normal',
                      )}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── Main Data Surface (hugs content naturally) ── */}
          {projectContext?.server && <ProjectContextStatus />}
          {activeTab === 'projects' ? (
            /* Projects View */
            <div className="w-full">
              {projectContext?.server ? (
                <div className="bg-white border border-slate-200/90 rounded-lg shadow-sm overflow-hidden divide-y divide-slate-100">
                  {filter === 'ready_for_review' ? <p className="p-4 text-xs">No server review-ready state is available for this catalog.</p> : projectContext.projects.map(project => (
                    <div key={project.id} className="flex items-center justify-between px-4 py-3">
                      <button className="text-left" aria-pressed={projectContext.selectedProjectId === project.id} onClick={() => projectContext.selectProject(project.id)}>
                        <span className="block text-sm font-semibold">{project.title}</span>
                        <span className="text-xs text-slate-500">{project.description || 'No description provided.'}</span>
                      </button>
                      <Link className="text-xs text-primary underline" onClick={() => projectContext.selectProject(project.id)} to={projectUrl(project.id)}>Open Workspace</Link>
                    </div>
                  ))}
                  {projectContext.status === 'NO_PROJECTS' && <p className="p-4 text-xs">No authorized projects. Create a project in the Workspace Hub.</p>}
                  <Link className="block p-4 text-xs text-primary underline" to="/workspace/analysis">Open Workspace Hub</Link>
                </div>
              ) : showDemoProjects ? (
                <div className="bg-white border border-slate-200/90 rounded-lg shadow-sm overflow-hidden divide-y divide-slate-100">
                  {/* Table Column Headers with lighter, scanning-friendly styling */}
                  <div className="flex items-center px-4 py-2 bg-slate-50/40 border-b border-slate-100 text-[9.5px] font-medium uppercase tracking-[0.06em] text-slate-400/90 shrink-0 select-none">
                    <div className="flex-[2.2_1_0%] min-w-0 pr-4">Project</div>
                    <div className="w-36 md:w-40 shrink-0 px-3">Status</div>
                    <div className="flex-[1.8_1_0%] min-w-0 px-3 hidden sm:block">Next Action</div>
                    <div className="w-16 md:w-20 shrink-0 text-right px-2 hidden md:block">Updated</div>
                    <div className="w-6 shrink-0" />
                  </div>

                  {/* Compact Rows */}
                  {filteredProjects.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 gap-2 text-[12px] text-slate-400">
                      <Layers size={22} className="text-slate-300" />
                      <span>No projects match the selected filter</span>
                    </div>
                  ) : (
                    filteredProjects.map((project) => {
                      const status = getProjectStatus(project);
                      const nextAction = getProjectNextAction(project);
                      const sessionCountForProj = projectSessionCounts[project.id] || 0;

                      return (
                        <Link
                          key={project.id}
                          to={projectUrl(project.id)}
                          className="group flex items-center px-4 py-3 hover:bg-slate-50/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset transition-colors min-h-[62px]"
                        >
                          {/* Project Identity (Dominant Column) */}
                          <div className="flex-[2.2_1_0%] min-w-0 pr-4">
                            <div className="text-[13.5px] font-semibold text-slate-900 truncate leading-snug group-hover:text-primary transition-colors">
                              {formatChemicalFormula(project.title)}
                            </div>
                            <ProjectMetadataLine
                              project={project}
                              sessionCount={sessionCountForProj}
                            />
                          </div>

                          {/* Status (Semantic Dot + Text) */}
                          <div className="w-36 md:w-40 shrink-0 px-3">
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <span className={cn('inline-block w-1.5 h-1.5 rounded-full shrink-0', status.dotColor)} />
                              <span className={cn('text-[11.5px] font-medium', status.textColor)}>
                                {status.label}
                              </span>
                            </div>
                          </div>

                          {/* Next Action (Operational Signal, Second-Largest Column) */}
                          <div className="flex-[1.8_1_0%] min-w-0 px-3 hidden sm:block">
                            <span className="text-[12px] text-slate-700 leading-snug truncate block font-normal" title={nextAction}>
                              {nextAction}
                            </span>
                          </div>

                          {/* Updated (Narrow) */}
                          <div className="w-16 md:w-20 shrink-0 text-right text-[11px] text-slate-400 tabular-nums px-2 hidden md:block">
                            {project.createdLabel}
                          </div>

                          {/* Action (Minimal Centered Chevron) */}
                          <div className="w-6 shrink-0 flex items-center justify-end text-slate-300 group-hover:text-slate-600 transition-colors" aria-hidden="true">
                            <ChevronRight size={15} />
                          </div>
                        </Link>
                      );
                    })
                  )}
                </div>
              ) : (
                /* User Mode Empty State */
                <div className="flex items-center justify-center flex-col gap-4 bg-white border border-slate-200/90 rounded-lg p-8 shadow-sm min-h-[260px]">
                  <Layers size={28} className="text-slate-300" />
                  <div className="text-center max-w-sm">
                    <h3 className="text-sm font-semibold text-slate-900">No user projects</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      No user project exists yet. Upload evidence or create a project notebook to begin.
                    </p>
                  </div>
                  <div className="flex gap-3 mt-1">
                    <Button
                      variant="primary"
                      className="gap-1.5 text-[12px] h-8 px-3 font-semibold"
                      onClick={() => setProjectNotebookWizardOpen(true)}
                    >
                      <Plus size={13} /> Create Project
                    </Button>
                    <Button
                      variant="outline"
                      className="gap-1.5 text-[12px] h-8 px-3 font-semibold"
                      onClick={() => navigate('/dashboard?mode=demo', { replace: true })}
                    >
                      Use Demo Project
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Samples View */
            <div className="w-full">
              {activeSessions.length === 0 ? (
                <div className="flex items-center justify-center flex-col gap-4 bg-white border border-slate-200/90 rounded-lg p-8 shadow-sm min-h-[260px]">
                  <FlaskConical size={28} className="text-slate-300" />
                  <div className="text-center max-w-sm">
                    <h3 className="text-sm font-semibold text-slate-900">No user sample sessions</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      No user analysis sessions yet. Upload experimental raw data to begin.
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    className="gap-1.5 text-[12px] h-8 px-3 font-semibold mt-1"
                    onClick={() => navigate('/workspace?action=upload&source=user_uploaded')}
                  >
                    <Plus size={13} /> Upload Evidence
                  </Button>
                </div>
              ) : (
                <div className="bg-white border border-slate-200/90 rounded-lg shadow-sm overflow-hidden divide-y divide-slate-100">
                  {/* Table Column Headers with lighter, scanning-friendly styling */}
                  <div className="flex items-center px-4 py-2 bg-slate-50/40 border-b border-slate-100 text-[9.5px] font-medium uppercase tracking-[0.06em] text-slate-400/90 shrink-0 select-none">
                    <div className="flex-[2.2_1_0%] min-w-0 pr-4">Sample</div>
                    <div className="w-36 md:w-40 shrink-0 px-3">Status</div>
                    <div className="flex-[1.8_1_0%] min-w-0 px-3 hidden sm:block">Next Action</div>
                    <div className="w-16 md:w-20 shrink-0 text-right px-2 hidden md:block">Updated</div>
                    <div className="w-6 shrink-0" />
                  </div>

                  {/* Compact Rows */}
                  {filteredSessions.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 gap-2 text-[12px] text-slate-400">
                      <FlaskConical size={22} className="text-slate-300" />
                      <span>No samples match the selected filter</span>
                    </div>
                  ) : (
                    filteredSessions.map((session) => {
                      const status = getSampleStatus(session);
                      const nextAction = getSampleNextAction(session);
                      const primaryIdentity = getSamplePrimaryIdentity(session);

                      return (
                        <Link
                          key={session.analysisId}
                          to={sampleUrl(session)}
                          className="group flex items-center px-4 py-3 hover:bg-slate-50/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset transition-colors min-h-[62px]"
                        >
                          {/* Sample Identity (Dominant Column: Source Filename / Sample ID) */}
                          <div className="flex-[2.2_1_0%] min-w-0 pr-4">
                            <div
                              className="text-[13px] font-semibold text-slate-900 truncate leading-snug group-hover:text-primary transition-colors tracking-tight"
                              title={primaryIdentity.label}
                            >
                              {primaryIdentity.isFallbackTitle
                                ? formatChemicalFormula(primaryIdentity.label)
                                : primaryIdentity.label}
                            </div>
                            <SampleMetadataLine session={session} />
                          </div>

                          {/* Status (Semantic Dot + Text) */}
                          <div className="w-36 md:w-40 shrink-0 px-3">
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <span className={cn('inline-block w-1.5 h-1.5 rounded-full shrink-0', status.dotColor)} />
                              <span className={cn('text-[11.5px] font-medium', status.textColor)}>
                                {status.label}
                              </span>
                            </div>
                          </div>

                          {/* Next Action (Operational Signal, Second-Largest Column) */}
                          <div className="flex-[1.8_1_0%] min-w-0 px-3 hidden sm:block">
                            <span className="text-[12px] text-slate-700 leading-snug truncate block font-normal" title={nextAction}>
                              {nextAction}
                            </span>
                          </div>

                          {/* Updated (Narrow) */}
                          <div className="w-16 md:w-20 shrink-0 text-right text-[11px] text-slate-400 tabular-nums px-2 hidden md:block">
                            {session.updatedLabel}
                          </div>

                          {/* Action (Minimal Centered Chevron) */}
                          <div className="w-6 shrink-0 flex items-center justify-end text-slate-300 group-hover:text-slate-600 transition-colors" aria-hidden="true">
                            <ChevronRight size={15} />
                          </div>
                        </Link>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </DashboardLayout>

      {/* ── Modals & Action Workflows ── */}
      <CreateMenu
        open={createMenuOpen}
        onClose={() => setCreateMenuOpen(false)}
        onSelectOption={(option) => {
          if (option === 'experiment') {
            setQuickExperimentSetupOpen(true);
          } else if (option === 'project') {
            setProjectNotebookWizardOpen(true);
          } else if (option === 'import') {
            navigate('/workspace?action=upload&source=user_uploaded');
          }
        }}
      />

      <ProjectNotebookWizard
        open={projectNotebookWizardOpen}
        onClose={() => setProjectNotebookWizardOpen(false)}
        onCreated={() => {
          setFeedback('Project Notebook created');
          window.setTimeout(() => setFeedback(''), 2000);
          setProjectNotebookWizardOpen(false);
        }}
      />

      <QuickExperimentSetup
        open={quickExperimentSetupOpen}
        onClose={() => setQuickExperimentSetupOpen(false)}
        onContinue={(data) => {
          setQuickExperimentSetupOpen(false);
          setExperimentContext(data);
          setExperimentProjectId(projectContext?.server ? projectContext.selectedProjectId ?? undefined : DEFAULT_PROJECT_ID);
          setExperimentModalOpen(true);
        }}
      />

      <ExperimentModal
        open={experimentModalOpen}
        defaultProjectId={experimentProjectId}
        initialMode={experimentContext?.type}
        onClose={() => {
          setExperimentModalOpen(false);
          setExperimentContext(null);
        }}
        onCreated={(outcome) => {
          setFeedback(experimentFeedback(outcome));
          window.setTimeout(() => setFeedback(''), 1800);
          setExperimentContext(null);
        }}
      />

      {experimentModalOpen && experimentContext && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-md">
          <div className="rounded-md border border-primary bg-primary/10 px-4 py-2 shadow-lg">
            <p className="text-sm font-semibold text-primary text-center">
              Quick Experiment ·{' '}
              {experimentContext.type === 'research'
                ? 'Research Experiment'
                : experimentContext.type === 'rd'
                  ? 'R&D Trial'
                  : 'Analytical Run'}{' '}
              · {experimentContext.attachment === 'standalone' ? 'Standalone entry' : 'Attach to project'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
