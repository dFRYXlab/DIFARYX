import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Bot, ClipboardList, FileText, FolderOpen, History, Target, Trash2 } from 'lucide-react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Card } from '../components/ui/Card';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { ApprovalLedgerPanel } from '../components/runtime/ApprovalLedgerPanel';
import { useAuth } from '../contexts/AuthContext';
import { formatChemicalFormula } from '../utils';
import {
  demoProjectRegistry,
  getAllExperimentHistoryEvents,
  normalizeRegistryProjectId,
  type DemoExperimentHistoryEvent,
  type ExperimentEventType,
  type TechniqueId,
} from '../data/demoProjectRegistry';
import {
  getEffectiveWorkspaceMode,
  getStoredWorkspaceMode,
  setWorkspaceMode,
} from '../utils/workspaceMode';
import { getApprovalLedgerEntries, type ApprovalLedgerEntry } from '../runtime/approvalLedger';
import { deleteAnalysisSession, getAnalysisSessions, getStatusLabel, type AnalysisSession } from '../data/analysisSessions';
import { deleteUploadedSignalRun } from '../data/uploadedSignalRuns';
import { runWhenIdle } from '../utils/idle';
import {
  listCanonicalAgentInvestigations,
  listLegacyAgentRunSummaries,
  resolveAgentProjectLabel,
} from '../data/agentInvestigationRepository';
import { objectiveLabel as agentObjectiveLabel } from '../components/agent-demo/investigationModel';
import { getDataset, getProcessingRuns, type ProcessingRun } from '../data/demoProjects';
import { getNotebookEntry, getTechniqueRunNotebookEntryId } from '../data/workflowPipeline';

export function filterProcessingHistory(runs: ProcessingRun[], filters: {
  project: string; technique: string; dataset: string; eventType: string;
}) {
  return runs.filter(run => (!filters.project || run.projectId === filters.project)
    && (!filters.technique || run.technique.toLowerCase() === filters.technique)
    && (!filters.dataset || run.datasetId === filters.dataset)
    && (!filters.eventType || filters.eventType === 'evidence_processed'))
    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0) || a.id.localeCompare(b.id));
}

const EVENT_TYPES: ExperimentEventType[] = [
  'dataset_loaded',
  'parameter_checked',
  'evidence_processed',
  'validation_gap_identified',
  'notebook_entry_created',
  'report_draft_updated',
  'agent_run',
  'cross_tech_review',
];

const TECHNIQUES: TechniqueId[] = ['xrd', 'xps', 'ftir', 'raman', 'multi'];
const USER_HISTORY_SOURCE_MODES: ApprovalLedgerEntry['sourceMode'][] = ['user_uploaded', 'google_drive_connected', 'mixed'];

function techniqueLabel(id: TechniqueId) {
  if (id === 'xrd') return 'XRD';
  if (id === 'xps') return 'XPS';
  if (id === 'ftir') return 'FTIR';
  if (id === 'raman') return 'Raman';
  return 'Multi-tech';
}

function eventLabel(type: string) {
  return type.replace(/_/g, ' ');
}

function uploadedSessionQuery(session: AnalysisSession) {
  const params = new URLSearchParams();
  params.set('source', 'user_uploaded');
  params.set('sessionId', session.analysisId);
  if (session.uploadedRunId) params.set('upload', session.uploadedRunId);
  return params.toString();
}

function uploadedTechniqueWorkspacePath(session: AnalysisSession) {
  const query = uploadedSessionQuery(session);
  return `/workspace/${session.technique}?mode=quick&${query}`;
}

export default function HistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const effectiveWorkspaceMode = getEffectiveWorkspaceMode({
    authUser: user,
    searchParams,
    storedMode: getStoredWorkspaceMode(),
  });
  const showUserHistory = effectiveWorkspaceMode === 'user';
  const projectFilter = normalizeRegistryProjectId(searchParams.get('project')) || '';
  const techniqueFilter = (searchParams.get('technique') || '') as TechniqueId | '';
  const eventTypeFilter = (searchParams.get('eventType') || '') as ExperimentEventType | '';
  const datasetFilter = searchParams.get('dataset') || '';
  const localCatalog = React.useMemo(() => {
    try { return { runs: showUserHistory ? [] : getProcessingRuns(undefined, { strict: true }), error: false }; }
    catch { return { runs: [] as ProcessingRun[], error: true }; }
  }, [showUserHistory]);
  const localRuns = localCatalog.runs;
  const processingRuns = React.useMemo(() => filterProcessingHistory(localRuns, {
    project: projectFilter, technique: techniqueFilter, dataset: datasetFilter, eventType: eventTypeFilter,
  }), [localRuns, projectFilter, techniqueFilter, datasetFilter, eventTypeFilter]);

  const events = React.useMemo<DemoExperimentHistoryEvent[]>(() => {
    if (showUserHistory) return [];
    // Sample events have no exact dataset or processing-record identity.
    if (datasetFilter) return [];
    let next = getAllExperimentHistoryEvents();
    if (projectFilter) next = next.filter((event) => event.projectId === projectFilter);
    if (techniqueFilter) next = next.filter((event) => event.techniqueId === techniqueFilter);
    if (eventTypeFilter) next = next.filter((event) => event.eventType === eventTypeFilter);
    return next;
  }, [projectFilter, techniqueFilter, eventTypeFilter, showUserHistory, datasetFilter]);
  const canonicalAgentInvestigations = React.useMemo(() => (showUserHistory && import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'server' ? [] : listCanonicalAgentInvestigations()).filter((record) =>
    (!projectFilter || record.projectId === projectFilter)
    && (!techniqueFilter || record.technique.toLowerCase() === techniqueFilter)
    && (!datasetFilter || record.datasetId === datasetFilter)
    && (!eventTypeFilter || eventTypeFilter === 'agent_run')
  ), [projectFilter, techniqueFilter, eventTypeFilter, datasetFilter, showUserHistory]);
  const legacyAgentSummaries = React.useMemo(() => listLegacyAgentRunSummaries().filter((record) =>
    !showUserHistory && (!projectFilter || record.projectId === projectFilter)
    && !techniqueFilter && !datasetFilter && (!eventTypeFilter || eventTypeFilter === 'agent_run')
  ), [projectFilter, techniqueFilter, datasetFilter, eventTypeFilter, showUserHistory]);

  const [userLedgerEntryCount, setUserLedgerEntryCount] = React.useState(0);
  const [userUploadedSessions, setUserUploadedSessions] = React.useState<AnalysisSession[]>([]);

  React.useEffect(() => {
    if (!showUserHistory) return;

    return runWhenIdle(() => {
      setUserLedgerEntryCount(
        getApprovalLedgerEntries().filter((entry) => USER_HISTORY_SOURCE_MODES.includes(entry.sourceMode)).length,
      );
      setUserUploadedSessions(
        getAnalysisSessions()
          .filter((session) => session.source === 'user_uploaded')
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
      );
    });
  }, [showUserHistory]);

  const handleDeleteUserUploadedSession = (session: AnalysisSession) => {
    const confirmed = window.confirm(`Delete ${session.fileName} from local uploaded evidence history?`);
    if (!confirmed) return;

    deleteAnalysisSession(session.analysisId);
    if (session.uploadedRunId) deleteUploadedSignalRun(session.uploadedRunId);
    setUserUploadedSessions((current) => current.filter((item) => item.analysisId !== session.analysisId));
  };

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: false });
  };

  const selectedProject = projectFilter
    && !showUserHistory
    ? demoProjectRegistry.find((project) => project.id === projectFilter)
    : null;

  const switchToDemoHistory = () => {
    setWorkspaceMode('demo');
    const next = new URLSearchParams(searchParams);
    next.set('mode', 'demo');
    setSearchParams(next, { replace: false });
  };

  return (
    <DashboardLayout>
      <div className="h-full overflow-y-auto p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-text-muted">DIFARYX records</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Experiment history</h1>
            <p className="mt-1 text-sm text-text-muted">
              {showUserHistory
                ? 'User Workspace history shows uploaded and connected evidence activity only.'
                : 'Saved Demo processing runs and investigations are local to this browser. The preloaded sample timeline and local approval previews are separate; they do not establish scientific execution or validation.'}
            </p>
            {user?.provider === 'google' && user.email && (
              <p className="mt-1 text-xs text-text-muted">Signed in as <span className="font-semibold text-text-main">{user.email}</span></p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
              {showUserHistory ? userUploadedSessions.length + userLedgerEntryCount : processingRuns.length + canonicalAgentInvestigations.length} saved records
            </span>
            <span className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-text-muted">
              {showUserHistory ? 'User Workspace' : `${demoProjectRegistry.length} projects`}
            </span>
            {showUserHistory && (
              <button
                type="button"
                onClick={switchToDemoHistory}
                className="rounded-full border border-primary bg-primary px-3 py-1 text-xs font-semibold text-white hover:bg-primary/90"
              >
                Show demo history
              </button>
            )}
          </div>
        </div>

        {!showUserHistory && (
        <Card className="mb-5 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-text-muted">Filters</span>
            <select
              aria-label="Project"
              value={projectFilter}
              onChange={(event) => updateFilter('project', event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-xs font-semibold text-text-main"
            >
              <option value="">Project: All</option>
              {demoProjectRegistry.map((project) => (
                <option key={project.id} value={project.id}>{project.title}</option>
              ))}
            </select>
            <select aria-label="Dataset" value={datasetFilter} onChange={event => updateFilter('dataset', event.target.value)}
              className="h-9 max-w-xs rounded-md border border-border bg-background px-3 text-xs font-semibold text-text-main">
              <option value="">Dataset: All</option>
              {Array.from(new Set(localRuns.filter(run => (!projectFilter || run.projectId === projectFilter)
                && (!techniqueFilter || run.technique.toLowerCase() === techniqueFilter)).map(run => run.datasetId))).map(id =>
                <option key={id} value={id}>{getDataset(id)?.fileName ?? id}</option>)}
              {datasetFilter && !localRuns.some(run => run.datasetId === datasetFilter) && <option value={datasetFilter}>{datasetFilter} (unavailable)</option>}
            </select>
            <select
              aria-label="Technique"
              value={techniqueFilter}
              onChange={(event) => updateFilter('technique', event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-xs font-semibold text-text-main"
            >
              <option value="">Technique: All</option>
              {TECHNIQUES.map((technique) => (
                <option key={technique} value={technique}>{techniqueLabel(technique)}</option>
              ))}
            </select>
            <select
              aria-label="Event type"
              value={eventTypeFilter}
              onChange={(event) => updateFilter('eventType', event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-xs font-semibold text-text-main"
            >
              <option value="">Event: All</option>
              {EVENT_TYPES.map((type) => (
                <option key={type} value={type}>{eventLabel(type)}</option>
              ))}
            </select>
            {(projectFilter || techniqueFilter || eventTypeFilter || datasetFilter) && (
              <button
                type="button"
                onClick={() => setSearchParams(new URLSearchParams({ mode: 'demo' }), { replace: false })}
                className="h-9 rounded-md border border-border bg-background px-3 text-xs font-semibold text-text-muted hover:bg-surface-hover"
              >
                Clear filters
              </button>
            )}
          </div>
        </Card>
        )}

        {selectedProject && (
          <Card className="mb-5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Selected project</p>
                <h2 className="mt-1 text-lg font-bold text-text-main">{formatChemicalFormula(selectedProject.title)}</h2>
                <p className="mt-1 text-sm text-text-muted">Preloaded project context. The sample summary is not a result of a saved investigation.</p>
              </div>
              <div className="text-right text-xs">
                <p className="text-text-muted">Demo sample context</p>
              </div>
            </div>
          </Card>
        )}

        {!showUserHistory && <Card className="mb-5 overflow-hidden bg-white">
          <div className="border-b border-border bg-slate-50 px-4 py-3">
            <h2 className="text-sm font-semibold">Saved processing results</h2>
            <p className="mt-1 text-xs text-slate-700">Actual browser-local ProcessingRuns, newest first. Saving a run does not create a notebook entry or validate its science.</p>
          </div>
          {localCatalog.error ? <p role="alert" className="p-4 text-sm text-amber-900">Saved processing history could not be read. Browser storage may be unavailable or contain an invalid catalog. Existing records were not replaced. Reload to retry.</p>
            : processingRuns.length === 0 && <p className="p-4 text-sm text-slate-700">No saved processing results match these filters in this browser. Preloaded sample activities below are not saved results.</p>}
          {processingRuns.map(run => {
            const dataset = getDataset(run.datasetId);
            const available = dataset?.projectId === run.projectId && dataset.technique === run.technique;
            const entry = getNotebookEntry(getTechniqueRunNotebookEntryId(run.id));
            const eligibleEntry = entry?.projectId === run.projectId && entry.processingResultId === run.id ? entry : null;
            const query = new URLSearchParams({ mode: 'demo', project: run.projectId, dataset: run.datasetId, run: run.id });
            if (eligibleEntry) { query.set('entry', eligibleEntry.id); query.set('template', eligibleEntry.templateMode); }
            return <article key={run.id} className="space-y-2 border-b border-border px-4 py-3 last:border-b-0">
              <h3 className="break-words text-sm font-semibold">{run.technique} · {dataset?.fileName ?? run.datasetId}</h3>
              <p className="break-words text-xs text-slate-700">Project: {run.projectId} · Dataset: {run.datasetId} · Run: {run.id}</p>
              <p className="text-xs text-slate-700">{Number.isFinite(Date.parse(run.timestamp)) ? new Date(run.timestamp).toLocaleString() : 'Processing time unavailable'} · {run.detectedFeatures.length} recorded features · Scientific validation not established</p>
              {available ? <div className="flex flex-wrap gap-3 text-sm">
                <Link className="text-primary underline" to={`/workspace/${run.technique.toLowerCase()}?${query}`}>Open exact result</Link>
                <Link className="text-primary underline" to={`/notebook?${query}`}>{eligibleEntry ? 'Open linked notebook' : 'Inspect notebook eligibility'}</Link>
                {eligibleEntry && <Link className="text-primary underline" to={`/reports?${query}`}>Open report preview</Link>}
                {!eligibleEntry && <span className="text-slate-700">Report requires a matching notebook entry.</span>}
              </div> : <p className="text-sm text-amber-800">Source dataset unavailable or mismatched. Exact reopen is unavailable; the saved run has not been replaced.</p>}
            </article>;
          })}
        </Card>}

        {showUserHistory && userLedgerEntryCount === 0 && userUploadedSessions.length === 0 && (
          <EmptyStateCard
            type="generic"
            title="No user history yet"
            description="Upload evidence or connect a read-only evidence preview to create user_uploaded or google_connected activity."
            actionText="Switch to Demo Mode"
            onAction={switchToDemoHistory}
            className="mb-5 bg-white"
          />
        )}

        {showUserHistory && userUploadedSessions.length > 0 && (
          <Card className="mb-5 overflow-x-auto rounded-lg bg-white">
            <div className="grid min-w-[880px] grid-cols-[minmax(240px,1fr)_96px_92px_410px] gap-3 border-b border-border bg-slate-50 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-text-muted">
              <span>Uploaded evidence</span>
              <span>Technique</span>
              <span>Status</span>
              <span>Actions</span>
            </div>
            {userUploadedSessions.map((session) => {
              const query = uploadedSessionQuery(session);
              return (
                <div key={session.analysisId} className="grid min-w-[880px] grid-cols-[minmax(240px,1fr)_96px_92px_410px] items-center gap-3 border-b border-border px-4 py-3 text-sm last:border-b-0">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-text-main">{session.fileName}</p>
                    <p className="mt-1 truncate text-xs text-text-muted">{session.analysisId} / source=user_uploaded</p>
                  </div>
                  <span className="w-fit rounded bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
                    {session.technique.toUpperCase()}
                  </span>
                  <span className="text-xs font-semibold text-text-muted">{getStatusLabel(session.status)}</span>
                  <div className="flex flex-nowrap gap-1.5 whitespace-nowrap">
                    <Link
                      to={uploadedTechniqueWorkspacePath(session)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10px] font-semibold text-text-main hover:bg-surface-hover"
                    >
                      <FolderOpen size={12} /> Workspace
                    </Link>
                    <Link
                      to={`/demo/agent?${query}`}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-primary bg-primary/10 px-2 text-[10px] font-semibold text-primary hover:bg-primary/20"
                    >
                      <Bot size={12} /> Agent
                    </Link>
                    <Link
                      to={`/notebook?${query}`}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10px] font-semibold text-text-main hover:bg-surface-hover"
                    >
                      <BookOpen size={12} /> Notebook
                    </Link>
                    <Link
                      to={`/reports?${query}`}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10px] font-semibold text-text-main hover:bg-surface-hover"
                    >
                      <FileText size={12} /> Report
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDeleteUserUploadedSession(session)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 px-2 text-[10px] font-semibold text-red-700 hover:bg-red-50"
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </Card>
        )}

        {(canonicalAgentInvestigations.length > 0 || legacyAgentSummaries.length > 0) && (
          <Card className="mb-5 overflow-hidden bg-white">
            <div className="border-b border-border bg-slate-50 px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">Agent investigations</p>
              <p className="mt-1 text-xs text-text-muted">Saved canonical investigations reopen without rerunning scientific tools.</p>
            </div>
            {canonicalAgentInvestigations.map((record) => (
              <div key={record.investigationId} className="grid gap-3 border-b border-border px-4 py-3 text-sm md:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)_auto] md:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Bot size={14} className="text-primary" />
                    <strong className="truncate text-text-main">{resolveAgentProjectLabel(record.projectId, record.projectLabel)} · {record.sampleIdentity}</strong>
                    <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">BOUNDED</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-text-muted">{record.sourceLabel} · {record.datasetId}</p>
                </div>
                <div className="text-xs text-text-muted">
                  <p className="font-semibold text-text-main">{agentObjectiveLabel(record.objective)}</p>
                  <p className="mt-1">Saved {new Date(record.savedAt).toLocaleString()}</p>
                </div>
                <Link to={record.sourceInvestigationRoute} className="inline-flex h-8 items-center gap-1 rounded-md border border-primary bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/20">
                  Reopen investigation <ArrowRight size={12} />
                </Link>
              </div>
            ))}
            {legacyAgentSummaries.length > 0 && (
              <div className="bg-slate-50/60 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Legacy summary records</p>
                <p className="mt-1 text-xs text-text-muted">These records do not contain a canonical AgentRunSession and cannot reconstruct the Linked Investigation Map.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {legacyAgentSummaries.slice(0, 8).map((record) => (
                    <Link key={record.runId} to={`/notebook?project=${encodeURIComponent(record.projectId)}&mode=demo&run=${encodeURIComponent(record.runId)}`} className="inline-flex items-center gap-1 rounded border border-border bg-white px-2 py-1 text-[10px] font-semibold text-text-muted hover:bg-surface-hover">
                      <History size={11} /> Open legacy summary {record.runId}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}

        {!techniqueFilter && !datasetFilter && !eventTypeFilter && <div className="mb-5">
          <ApprovalLedgerPanel
            projectId={!showUserHistory ? projectFilter || undefined : undefined}
            sourceModes={showUserHistory ? USER_HISTORY_SOURCE_MODES : undefined}
            description={showUserHistory ? 'User Workspace preview trail for uploaded or read-only connected evidence. Demo-preloaded entries are hidden by default.' : undefined}
            limit={6}
          />
        </div>}

        {!showUserHistory && (
        <Card className="overflow-x-auto">
          <div className="border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">Preloaded sample timeline</h2><p className="mt-1 text-xs text-slate-700">{events.length} illustrative sample events. Relative times are sample labels, not execution timestamps. Links open project context, not exact saved results.</p></div>
          <div className="grid min-w-[960px] grid-cols-[1.3fr_1fr_0.7fr_0.8fr_0.8fr_1fr_0.9fr] gap-3 border-b border-border bg-surface-hover/40 px-5 py-3 text-xs font-semibold text-text-muted">
            <div>Event</div>
            <div>Project</div>
            <div>Technique</div>
            <div>Type</div>
            <div>Time</div>
            <div>Boundary impact</div>
            <div>Links</div>
          </div>
          {events.map((event) => (
            <div
              key={event.id}
              className="grid min-w-[960px] grid-cols-[1.3fr_1fr_0.7fr_0.8fr_0.8fr_1fr_0.9fr] gap-3 border-b border-border px-5 py-3 text-sm last:border-b-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-semibold text-text-main">
                  <ClipboardList size={14} className="shrink-0 text-primary" />
                  <span className="truncate">{event.title}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">{event.summary}</p>
              </div>
              <div className="min-w-0 text-text-main">{formatChemicalFormula(event.projectTitle)}</div>
              <div>
                <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-primary">
                  {techniqueLabel(event.techniqueId)}
                </span>
              </div>
              <div>
                <span className="rounded border border-border bg-background px-2 py-0.5 text-[10px] font-semibold text-text-muted">
                  {eventLabel(event.eventType)}
                </span>
              </div>
              <div className="text-xs text-text-muted">{event.timestampLabel}</div>
              <div className="text-xs leading-relaxed text-text-muted">{event.boundaryImpact}</div>
              <div className="flex flex-wrap gap-1">
                <Link
                  to={`/workspace/analysis?project=${event.projectId}&mode=demo`}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10px] font-semibold text-text-main hover:bg-surface-hover"
                >
                  <FolderOpen size={12} /> Project workspace
                </Link>
                <Link
                  to={`/demo/agent?project=${event.projectId}&mode=demo`}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-primary bg-primary/10 px-2 text-[10px] font-semibold text-primary hover:bg-primary/20"
                >
                  <Bot size={12} /> Project agent
                </Link>
              </div>
            </div>
          ))}
          {events.length === 0 && (
            <div className="p-6 border-t border-border bg-white">
              <EmptyStateCard
                type="generic"
                title="No events match filter"
                description="No experiment history events match the current project, technique, or event type filters."
              />
            </div>
          )}
        </Card>
        )}

        {!showUserHistory && (
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {demoProjectRegistry.map((project) => (
            <Link key={project.id} to={`/history?project=${project.id}&mode=demo`}>
              <Card className="p-3 transition-colors hover:border-primary/40">
                <div className="flex items-center gap-2">
                  <Target size={14} className="text-primary" />
                  <h3 className="text-sm font-bold text-text-main">{formatChemicalFormula(project.title)}</h3>
                </div>
                <p className="mt-2 text-xs text-text-muted">{project.experimentHistory.length} registry events</p>
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
                  Filter history <ArrowRight size={11} />
                </p>
              </Card>
            </Link>
          ))}
        </div>
        )}
      </div>
    </DashboardLayout>
  );
}
