import React from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Database,
  Download,
  FilePlus2,
  FileText,
  FlaskConical,
  FolderKanban,
  History,
  Layers,
  Play,
  RotateCcw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Card } from '../components/ui/Card';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { Graph } from '../components/ui/Graph';
import {
  AnalysisFeature,
  AnalysisSession,
  AnalysisStatus,
  AnalysisTechnique,
  ProjectEvidenceEntry,
  PROJECT_OPTIONS,
  PipelineStepStatus,
  ProcessingParameter,
  TECHNIQUE_DEFINITIONS,
  createAnalysisSession,
  createUserProject,
  deleteAnalysisSession,
  getAnalysisSession,
  getAnalysisSessions,
  getOriginLabel,
  getProjectEvidenceEntries,
  getStatusLabel,
  inferTechniqueFromFile,
  restoreAnalysisVersion,
  saveAnalysisSession,
  saveCurrentAnalysisVersion,
  updateSessionProject,
} from '../data/analysisSessions';
import {
  AXIS_DEFAULTS_BY_TECHNIQUE,
  createUploadedSignalRun,
  deleteUploadedSignalRun,
  mapUploadedSignalColumns,
  parseUploadedSignalText,
  persistCanonicalUploadedDataset,
  type ParsedUploadedSignalSuccess,
  type UploadedSignalRun,
  type Technique as UploadedTechnique,
} from '../data/uploadedSignalRuns';
import { demoProjectRegistry, getRegistryProject, normalizeRegistryProjectId } from '../data/demoProjectRegistry';
import { Button, cn } from '../components/ui/Button';
import { runWhenIdle } from '../utils/idle';
import { useProjectContext } from '../contexts/ProjectContext';
import { ProjectContextStatus } from '../components/workspace/ProjectContextStatus';
import { uploadRawData, readSignalFileText, assertUploadActive } from '../services/uploadService';
import { getAuthorizedServerDataset } from '../services/api/scientificRecords';
import { buildServerSessionCsv, buildDemoUploadedSessionCsv, downloadScientificCsv } from '../services/scientificCsvExport';
import { ingestScientificSource } from '../services/scientificSourceIntake';
import { AnalysisFileIntake } from '../components/workspace/AnalysisFileIntake';
import { ServerProjectRecords } from '../components/workspace/ServerProjectRecords';
import { ProjectNavigation } from '../components/workspace/ProjectNavigation';
import { getProcessingRuns, type ProcessingRun } from '../data/demoProjects';
import { recordNamespace } from '../utils/recordNamespace';
import { useAuth } from '../contexts/AuthContext';
import { userIdForOrganization } from '../services/api/webSession';
import { executeAgentReasoningWorkflow } from '../engines/reasoningEngine';

const TECHNIQUES = ['xrd', 'xps', 'ftir', 'raman'] as const;

function isAnalysisTechnique(value: string | null): value is AnalysisTechnique {
  return Boolean(value && TECHNIQUES.some((technique) => technique === value));
}

function actionErrorMessage(reason: unknown, fallback = 'Action failed'): string {
  if (reason instanceof Error) return reason.message;
  if (reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string') return reason.message;
  return fallback;
}

function catalogNamespace(userId?: string, organizationId?: string | null): string {
  try {
    const namespace = recordNamespace();
    if (namespace === 'demo') return namespace;
    const memberUserId = organizationId ? userIdForOrganization(organizationId) : null;
    return userId && organizationId && memberUserId && namespace === `user:${encodeURIComponent(memberUserId)}:org:${encodeURIComponent(organizationId)}` ? namespace : 'unavailable';
  } catch { return 'unavailable'; }
}

const ROUTE_FLOW = [
  { label: 'Home', path: '/analysis' },
  { label: 'New Analysis', path: '/analysis/new' },
  { label: 'Quick XRD Workspace', path: '/workspace/xrd?mode=quick' },
  { label: 'Quick XPS Workspace', path: '/workspace/xps?mode=quick' },
  { label: 'Quick FTIR Workspace', path: '/workspace/ftir?mode=quick' },
  { label: 'Quick Raman Workspace', path: '/workspace/raman?mode=quick' },
  { label: 'Evidence Registry', path: '/analysis' },
  { label: 'History Continue', path: '/analysis' },
];

function quickWorkspacePath(session: AnalysisSession, runId?: string) {
  const source = session.source === 'user_uploaded' ? 'user_uploaded' : 'quick_analysis';
  const uploadedRunParam = session.uploadedRunId ? `&upload=${encodeURIComponent(session.uploadedRunId)}` : '';
  const project = session.projectId ? `&project=${encodeURIComponent(session.projectId)}` : '';
  const run = runId ? `&canonicalRun=${encodeURIComponent(runId)}` : '';
  return `/workspace/${session.technique}?mode=quick&sessionId=${encodeURIComponent(session.analysisId)}&source=${source}${uploadedRunParam}&technique=${session.technique}${project}${run}`;
}

function techniqueLabel(technique: AnalysisTechnique) {
  return TECHNIQUE_DEFINITIONS[technique].label;
}

function statusClass(status: AnalysisStatus) {
  if (status === 'saved' || status === 'completed') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'processing') return 'border-blue-200 bg-blue-50 text-blue-700';
  if (status === 'needs-review') return 'border-amber-200 bg-amber-50 text-amber-700';
  if (status === 'error') return 'border-red-200 bg-red-50 text-red-700';
  return 'border-slate-200 bg-slate-50 text-slate-600';
}

function techniqueClass(technique: AnalysisTechnique) {
  if (technique === 'xps') return 'border-indigo-200 bg-indigo-50 text-indigo-700';
  if (technique === 'ftir') return 'border-rose-200 bg-rose-50 text-rose-700';
  if (technique === 'raman') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  return 'border-blue-200 bg-blue-50 text-blue-700';
}

function qualityClass(state: string) {
  if (state === 'good') return 'text-emerald-700 bg-emerald-50 border-emerald-200';
  if (state === 'warning') return 'text-amber-700 bg-amber-50 border-amber-200';
  if (state === 'error') return 'text-red-700 bg-red-50 border-red-200';
  return 'text-slate-600 bg-slate-50 border-slate-200';
}

function stepClass(status: PipelineStepStatus) {
  if (status === 'completed') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'active') return 'border-blue-300 bg-blue-50 text-blue-700';
  if (status === 'error') return 'border-red-200 bg-red-50 text-red-700';
  if (status === 'skipped') return 'border-slate-200 bg-slate-100 text-slate-500';
  return 'border-slate-200 bg-white text-slate-500';
}

function StepIcon({ status }: { status: PipelineStepStatus }) {
  if (status === 'completed') return <CheckCircle2 size={14} />;
  if (status === 'active') return <Play size={14} />;
  if (status === 'error') return <AlertTriangle size={14} />;
  return <Clock size={14} />;
}

function formatProject(session: AnalysisSession) {
  return session.projectName || 'No project';
}

function formatProjectStatus(session: AnalysisSession) {
  return session.projectName ? `Attached: ${session.projectName}` : 'No project';
}

function getAcceptedFiles(technique: AnalysisTechnique | null) {
  if (technique) return '.xy, .csv, .txt, .dat';
  return '.xy, .csv, .txt, .dat';
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'size unavailable';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileExtension(fileName: string) {
  return fileName.match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase() ?? 'unknown';
}

function techniqueToUploadedTechnique(technique: AnalysisTechnique): UploadedTechnique {
  if (technique === 'xps') return 'XPS';
  if (technique === 'ftir') return 'FTIR';
  if (technique === 'raman') return 'Raman';
  return 'XRD';
}

function uploadedTechniqueToAnalysisTechnique(technique: UploadedTechnique): AnalysisTechnique | null {
  if (technique === 'XPS') return 'xps';
  if (technique === 'FTIR') return 'ftir';
  if (technique === 'Raman') return 'raman';
  if (technique === 'XRD') return 'xrd';
  return null;
}

function userUploadedProcessingState(technique: AnalysisTechnique, canInterpret: boolean) {
  const label = techniqueLabel(technique);
  if (technique === 'xrd' && canInterpret) return 'XRD parsed / processed from local upload';
  if (canInterpret) return `${label} provenance-only upload - processing adapter pending`;
  return `${label} metadata-only upload - review mapping and signal quality`;
}

function userUploadedNextPath(session: AnalysisSession, next: string | null) {
  const base = quickWorkspacePath(session);
  if (!next) return base;
  return `${base}&next=${encodeURIComponent(next)}`;
}

function uploadHandoffPath(session: AnalysisSession, destination: 'agent' | 'notebook' | 'report' | 'multi') {
  const uploadParam = session.uploadedRunId ? `&upload=${encodeURIComponent(session.uploadedRunId)}` : '';
  const sessionParam = `source=user_uploaded&sessionId=${encodeURIComponent(session.analysisId)}${uploadParam}&technique=${session.technique}`;
  if (destination === 'agent') return `/demo/agent?${sessionParam}`;
  if (destination === 'notebook') return `/notebook?${sessionParam}&template=research`;
  if (destination === 'multi') return `/workspace/multi?${sessionParam}`;
  return `/report?${sessionParam}&template=xrd-summary`;
}

function getFeatureColumns(features: AnalysisFeature[]) {
  const columns = new Set<string>();
  features.forEach((feature) => Object.keys(feature.values).forEach((key) => columns.add(key)));
  return Array.from(columns);
}

type QuickSessionCsvRow = Record<string, string | number | null | undefined>;

const QUICK_SESSION_CSV_COLUMNS = [
  'quick_analysis_session_id',
  'project_id',
  'project_name',
  'technique',
  'source_file',
  'x_value',
  'y_value',
  'x_unit',
  'y_unit',
  'processed_signal',
  'peak_position',
  'peak_intensity',
  'assignment',
  'quality_flag',
  'validation_status',
  'processing_method',
  'exported_at',
];

function csvEscape(value: string | number | null | undefined) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

async function downloadQuickSessionCsv(session: AnalysisSession, type: 'raw' | 'features' | 'summary', runId?: string) {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') {
    downloadScientificCsv(await buildServerSessionCsv(session, type, runId));
    return;
  }
  if (session.source === 'user_uploaded') {
    downloadScientificCsv(await buildDemoUploadedSessionCsv(session, type));
    return;
  }
  const exportedAt = new Date().toISOString();
  const technique = techniqueLabel(session.technique);
  const projectName = session.projectName || 'No project';
  const base = {
    quick_analysis_session_id: session.analysisId,
    project_id: session.projectId ?? '',
    project_name: projectName,
    technique,
    source_file: session.fileName,
    x_value: '',
    y_value: '',
    x_unit: session.graphData.axisLabel,
    y_unit: session.graphData.yLabel,
    processed_signal: '',
    peak_position: '',
    peak_intensity: '',
    assignment: session.projectId ? 'tentative_assignment' : 'insufficient_evidence',
    quality_flag: session.status === 'needs-review' ? 'validation_limited' : session.status === 'error' ? 'insufficient_evidence' : 'tentative_assignment',
    validation_status: session.projectId ? 'validation_limited' : 'insufficient_evidence',
    processing_method: session.processingParameters.map((item) => `${item.label}: ${item.value}`).join(' | '),
    exported_at: exportedAt,
  } satisfies QuickSessionCsvRow;

  let rows: QuickSessionCsvRow[];
  if (type === 'raw') {
    rows = makeGraphPoints(session.technique).map((point) => ({
      ...base,
      x_value: point.x,
      y_value: point.y,
      processed_signal: point.y,
    }));
  } else if (type === 'features') {
    rows = session.extractedFeatures.map((feature) => ({
      ...base,
      peak_position:
        feature.values['2theta'] ||
        feature.values['binding energy'] ||
        feature.values.wavenumber ||
        feature.values['Raman shift'] ||
        '',
      peak_intensity: feature.values.intensity || '',
      assignment:
        feature.values.assignment ||
        feature.values['oxidation-state assignment'] ||
        feature.values['mode assignment'] ||
        feature.label,
    }));
  } else {
    rows = [{
      ...base,
      assignment: session.interpretation.evidenceContribution,
      quality_flag: session.interpretation.confidence.includes('limited') ? 'validation_limited' : 'tentative_assignment',
      validation_status: session.interpretation.confidence.includes('supported') ? 'tentative_assignment' : 'insufficient_evidence',
      processing_method: session.processingState,
      summary: session.interpretation.quick.join(' '),
    }];
  }

  if (type === 'raw' && rows.length === 0) {
    rows = session.extractedFeatures.map((feature) => ({
      ...base,
      assignment: feature.values.assignment || feature.label,
      peak_intensity: feature.values.intensity || '',
    }));
  }

  const extraColumns = rows.flatMap((row) => Object.keys(row)).filter((key) => !QUICK_SESSION_CSV_COLUMNS.includes(key));
  const headers = [...QUICK_SESSION_CSV_COLUMNS, ...Array.from(new Set(extraColumns))];
  const content = [headers.join(','), ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(','))].join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const projectSlug = session.projectId ? session.projectId : 'no-project';
  const suffix = type === 'raw' ? 'raw-data' : type === 'features' ? 'features' : 'session-summary';
  anchor.href = url;
  anchor.download = `difaryx_${projectSlug}_${session.technique}_${suffix}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function makeGraphPoints(technique: AnalysisTechnique) {
  const settings: Record<AnalysisTechnique, { min: number; max: number; peaks: Array<[number, number, number]> }> = {
    xrd: {
      min: 10,
      max: 80,
      peaks: [
        [20.9, 26, 1.2],
        [35.5, 92, 0.35],
        [43.2, 52, 0.4],
        [57.1, 38, 0.5],
      ],
    },
    xps: {
      min: 0,
      max: 1200,
      peaks: [
        [284.8, 40, 16],
        [531.4, 72, 20],
        [710.8, 84, 18],
        [933.4, 78, 22],
      ],
    },
    ftir: {
      min: 400,
      max: 4000,
      peaks: [
        [620, 58, 45],
        [1084, 80, 85],
        [1625, 38, 75],
        [3420, 42, 170],
      ],
    },
    raman: {
      min: 100,
      max: 3200,
      peaks: [
        [382, 22, 28],
        [585, 64, 28],
        [690, 94, 34],
        [1348, 42, 62],
      ],
    },
  };
  const config = settings[technique];
  const count = 260;
  return Array.from({ length: count }, (_, index) => {
    const x = config.min + ((config.max - config.min) * index) / (count - 1);
    const base = technique === 'ftir' ? 92 : 8 + 3 * Math.sin(index / 12);
    const y = config.peaks.reduce((sum, [center, height, width]) => {
      const scaled = (x - center) / width;
      const peak = height * Math.exp(-0.5 * scaled * scaled);
      return technique === 'ftir' ? sum - peak * 0.45 : sum + peak;
    }, base);
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(3)) };
  });
}

function RouteMap() {
  return (
    <Card className="rounded-lg bg-white p-3">
      <div className="mb-2 flex items-center gap-2">
        <Layers size={15} className="text-primary" />
        <h2 className="text-xs font-bold uppercase tracking-wider text-text-muted">Route map / ecosystem flow</h2>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {ROUTE_FLOW.map((item, index) => (
          <React.Fragment key={item.label}>
            <Link
              to={item.path}
              className="shrink-0 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-text-main hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
            >
              {item.label}
            </Link>
            {index < ROUTE_FLOW.length - 1 && (
              <span className="flex shrink-0 items-center text-primary/60">-&gt;</span>
            )}
          </React.Fragment>
        ))}
      </div>
    </Card>
  );
}

function MiniSpectrum({ technique }: { technique: AnalysisTechnique }) {
  const w = 96;
  const h = 34;
  const stroke =
    technique === 'xps' ? '#6366f1' : technique === 'ftir' ? '#e11d48' : technique === 'raman' ? '#059669' : '#2563eb';

  const buildPath = (): string => {
    const pts: string[] = [];
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = t * w;
      let y: number;
      if (technique === 'xrd') {
        const base = h * 0.85;
        const p1 = Math.exp(-0.5 * ((t - 0.28) / 0.018) ** 2) * h * 0.35;
        const p2 = Math.exp(-0.5 * ((t - 0.45) / 0.012) ** 2) * h * 0.72;
        const p3 = Math.exp(-0.5 * ((t - 0.56) / 0.015) ** 2) * h * 0.42;
        const p4 = Math.exp(-0.5 * ((t - 0.72) / 0.02) ** 2) * h * 0.28;
        y = base - p1 - p2 - p3 - p4;
      } else if (technique === 'xps') {
        const base = h * 0.82;
        const p1 = Math.exp(-0.5 * ((t - 0.24) / 0.06) ** 2) * h * 0.32;
        const p2 = Math.exp(-0.5 * ((t - 0.44) / 0.055) ** 2) * h * 0.58;
        const p3 = Math.exp(-0.5 * ((t - 0.60) / 0.05) ** 2) * h * 0.68;
        const p4 = Math.exp(-0.5 * ((t - 0.78) / 0.06) ** 2) * h * 0.52;
        y = base - p1 - p2 - p3 - p4;
      } else if (technique === 'ftir') {
        const base = h * 0.18;
        const b1 = Math.exp(-0.5 * ((t - 0.18) / 0.04) ** 2) * h * 0.48;
        const b2 = Math.exp(-0.5 * ((t - 0.35) / 0.06) ** 2) * h * 0.62;
        const b3 = Math.exp(-0.5 * ((t - 0.55) / 0.05) ** 2) * h * 0.3;
        const b4 = Math.exp(-0.5 * ((t - 0.85) / 0.08) ** 2) * h * 0.35;
        y = base + b1 + b2 + b3 + b4;
      } else {
        const base = h * 0.82;
        const p1 = Math.exp(-0.5 * ((t - 0.22) / 0.022) ** 2) * h * 0.2;
        const p2 = Math.exp(-0.5 * ((t - 0.38) / 0.02) ** 2) * h * 0.5;
        const p3 = Math.exp(-0.5 * ((t - 0.48) / 0.025) ** 2) * h * 0.72;
        const p4 = Math.exp(-0.5 * ((t - 0.72) / 0.03) ** 2) * h * 0.32;
        y = base - p1 - p2 - p3 - p4;
      }
      pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${Math.max(2, Math.min(h - 2, y)).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const xLabel =
    technique === 'xrd' ? '2theta' : technique === 'xps' ? 'Binding energy' : technique === 'ftir' ? 'cm-1' : 'Raman shift';

  return (
    <div className="rounded-md border border-border bg-white px-1.5 py-1">
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block">
        <path d={buildPath()} fill="none" stroke={stroke} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="mt-0.5 text-center text-[8px] font-semibold text-text-muted">{xLabel}</p>
    </div>
  );
}

function TechniqueCard({
  technique,
  selected,
  to,
  onClick,
}: {
  technique: AnalysisTechnique;
  selected?: boolean;
  to?: string;
  onClick?: () => void;
}) {
  const body = (
    <div
      className={cn(
        'h-full rounded-lg border bg-white p-2.5 transition-colors hover:border-primary/40 hover:bg-primary/5',
        selected ? 'border-primary/50 bg-primary/5' : 'border-border',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className={cn('rounded border px-2 py-0.5 text-[10px] font-bold uppercase', techniqueClass(technique))}>
            {techniqueLabel(technique)}
          </span>
          <h3 className="mt-1.5 truncate text-xs font-bold text-text-main">{TECHNIQUE_DEFINITIONS[technique].fullName}</h3>
        </div>
        <MiniSpectrum technique={technique} />
      </div>
      <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-text-muted">{TECHNIQUE_DEFINITIONS[technique].useCase}</p>
      {selected && <p className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-primary">Selected</p>}
    </div>
  );

  if (to) return <Link to={to}>{body}</Link>;
  return (
    <button type="button" onClick={onClick} className="block w-full text-left">
      {body}
    </button>
  );
}

function FileDropZone({ selectedTechnique, className }: { selectedTechnique?: AnalysisTechnique | null; className?: string; compact?: boolean }) {
  return <div className={className}><AnalysisFileIntake technique={selectedTechnique ?? undefined} /></div>;
}

function HistoryActionLink({ to, children, onClick }: { to: string; children: React.ReactNode; onClick?: React.MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className="inline-flex h-7 items-center rounded-md border border-border bg-white px-2 text-[10px] font-semibold text-text-main hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
    >
      {children}
    </Link>
  );
}

export function AnalysisWorkspaceHome() {
  const server = import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server';
  const projectContext = useProjectContext();
  const { user: catalogUser } = useAuth();
  const currentProject = React.useRef(projectContext?.selectedProjectId); currentProject.current = projectContext?.selectedProjectId;
  const sourceOperation = React.useRef<AbortController | null>(null);
  const acknowledgedSource = React.useRef<UploadedSignalRun | null>(null);
  const selectingFile = React.useRef(false);
  React.useEffect(() => {
    setUploadNotice(''); setUploadError(''); setUploadedFile(null); setCreatedUploadSessionId(null); acknowledgedSource.current = null;
    return () => sourceOperation.current?.abort();
  }, [projectContext?.selectedProjectId, projectContext?.organization.activeOrganizationId]);
  const intakePending = React.useRef(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const userUploadMode = searchParams.get('source') === 'user_uploaded';
  const nextIntent = searchParams.get('next');
  const [selectedTechnique, setSelectedTechnique] = React.useState<AnalysisTechnique | null>(null);
  const [sessions, setSessions] = React.useState<AnalysisSession[]>([]);
  const [catalogError, setCatalogError] = React.useState('');
  const [catalogLoading, setCatalogLoading] = React.useState(true);
  const [catalogRevision, retryCatalog] = React.useState(0);
  const catalogScope = catalogNamespace(catalogUser?.userId, projectContext?.organization.activeOrganizationId);
  const [uploadedFile, setUploadedFile] = React.useState<{ name: string; sizeLabel: string; extension: string; parsed: ParsedUploadedSignalSuccess; file: File } | null>(null);
  const [uploadError, setUploadError] = React.useState('');
  const [uploadNotice, setUploadNotice] = React.useState('');
  const [createdUploadSessionId, setCreatedUploadSessionId] = React.useState<string | null>(null);
  const [sessionMenuOpen, setSessionMenuOpen] = React.useState<string | null>(null);
  const [sessionMenuPosition, setSessionMenuPosition] = React.useState({ top: 0, left: 0 });
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const canBrowseForFile = userUploadMode || Boolean(selectedTechnique);
  React.useEffect(() => {
    const close = () => setSessionMenuOpen(null);
    window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, []);

  const recentSessions = React.useMemo(
    () => [...sessions]
      .filter((session) => !userUploadMode || session.source === 'user_uploaded')
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 6),
    [sessions, userUploadMode],
  );

  React.useEffect(() => {
    setSessions([]); setCatalogError(''); setCatalogLoading(true);
    return runWhenIdle(() => {
      try {
        if (catalogScope === 'unavailable') throw new Error('Verified local session ownership is not ready. Select an authorized organization and retry.');
        setSessions(getAnalysisSessions());
      }
      catch (reason) { setCatalogError(reason instanceof Error ? reason.message : 'Local session catalog unavailable'); }
      finally { setCatalogLoading(false); }
    });
  }, [catalogScope, catalogRevision]);

  // DATA-R1B-2: CANONICAL_FULL_RES_WITHOUT_SOURCE_BYTES / VERIFIED when File retained
  // createQuickSession is async and awaits canonical IDB persistence. Canonical failure is
  // authoritative: the upload/session is NOT established as persisted scientific evidence
  // and the successful Quick Analysis flow is aborted (no localStorage fallback).
  // rawPoints is the pre-binning full-resolution parsed coordinate set (original file row
  // order; no grouping/binning, sorting, or compaction).
  const createQuickSession = async (
    technique: AnalysisTechnique,
    file: { name: string; sizeLabel?: string; parsed?: ParsedUploadedSignalSuccess; file?: File },
    options: { navigateAfterCreate?: boolean } = {},
  ): Promise<AnalysisSession | null> => {
    if (intakePending.current) return null;
    intakePending.current = true;
    const controller = new AbortController(); sourceOperation.current = controller;
    const startedProject = projectContext?.selectedProjectId;
    const current = () => { assertUploadActive(controller.signal); if (currentProject.current !== startedProject) throw new DOMException('Project changed', 'AbortError'); };
    try {
      if (!file.file) throw new Error('Select the actual source file. A filename is not scientific data.');
      const projectId = projectContext?.selectedProject?.id;
      const progress = (stage: string, run?: UploadedSignalRun) => { current(); if (stage === 'SAVED' && run) acknowledgedSource.current = run; setUploadNotice(stage); };
      const parsed = acknowledgedSource.current ?? await uploadRawData(file.file, technique, progress, controller.signal);
      const { run } = await ingestScientificSource(parsed, file.file, projectId, progress, controller.signal);
      current();
      const created = createAnalysisSession(technique, file.name);
      const session = saveAnalysisSession({ ...created, fileSizeLabel: file.sizeLabel,
        source: 'user_uploaded', uploadedRunId: run.id, origin: 'quick-analysis', projectId,
        projectName: projectContext?.selectedProject?.title, status: 'draft',
        processingState: 'Source saved; no persisted Result selected',
        processingLog: [run.parserExecution?.message ?? 'Parser origin unavailable', `Source dataset: ${run.id}`, 'Scientific validation has not run.'],
      });
      setSessions(getAnalysisSessions());
      setUploadNotice(`${run.parserExecution?.message ?? ''} Source saved${projectId ? ' to project' : ' locally'}.`);
      if (options.navigateAfterCreate ?? true) navigate(userUploadedNextPath(session, nextIntent));
      return session;
    } catch (error) {
      if (currentProject.current === startedProject) {
        setUploadError(acknowledgedSource.current ? `Source ${acknowledgedSource.current.id} saved; analysis context did not complete. Retry will reuse the source. ${error instanceof Error ? error.message : ''}` : error instanceof Error ? error.message : 'Source intake failed');
        setUploadNotice(acknowledgedSource.current ? 'SAVED' : controller.signal.aborted ? 'CANCELLED' : 'FAILED');
      }
      return null;
    } finally { intakePending.current = false; }
  };

  const onFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (selectingFile.current || intakePending.current) return;
    selectingFile.current = true;
    sourceOperation.current?.abort();
    const controller = new AbortController(); sourceOperation.current = controller;
    const startedProject = projectContext?.selectedProjectId;
    acknowledgedSource.current = null;
    setUploadError('');
    setUploadNotice('READING');
    setUploadedFile(null);
    setCreatedUploadSessionId(null);

    try {
      const text = await readSignalFileText(file, controller.signal);
      assertUploadActive(controller.signal);
      if (currentProject.current !== startedProject) return;
      setUploadNotice('PARSING');
      const parsed = parseUploadedSignalText(file.name, text);
      if (parsed.ok === false) {
        setUploadNotice('FAILED');
        setUploadError(parsed.error);
        return;
      }
      const fileState = { name: file.name, sizeLabel: formatBytes(file.size), extension: fileExtension(file.name), parsed, file };
      const inferredTechnique =
        selectedTechnique ||
        inferTechniqueFromFile(file.name) ||
        uploadedTechniqueToAnalysisTechnique(parsed.suggestedTechnique);
      setUploadedFile(fileState);

      if (!inferredTechnique) {
        setUploadNotice('Signal parsed. Choose XRD, XPS, FTIR, or Raman to create a user workspace session.');
        return;
      }

      if (inferredTechnique !== selectedTechnique) {
        setSelectedTechnique(inferredTechnique);
      }

      if (userUploadMode) {
        const session = await createQuickSession(inferredTechnique, fileState, { navigateAfterCreate: false });
        if (!session) return; // Canonical persistence failed; truthful error already surfaced.
        setCreatedUploadSessionId(session.analysisId);

      }
    } catch (error) {
      if (currentProject.current === startedProject) {
        setUploadNotice(controller.signal.aborted ? 'CANCELLED' : 'FAILED');
        setUploadError(error instanceof Error ? error.message : 'DIFARYX could not read the selected file in the browser.');
      }
    } finally { selectingFile.current = false; }
  };

  const handleStartProcessing = async () => {
    if (!selectedTechnique || !uploadedFile) return;
    if (createdUploadSessionId) {
      const existing = getAnalysisSession(createdUploadSessionId);
      if (existing) {
        navigate(userUploadedNextPath(existing, nextIntent));
        return;
      }
    }
    const session = await createQuickSession(selectedTechnique, uploadedFile);
    if (!session) return; // Canonical persistence failed; truthful error already surfaced.
    setCreatedUploadSessionId(session.analysisId);
  };

  const handleSaveSession = (session: AnalysisSession) => {
    setUploadNotice(''); setUploadError('');
    try {
      if (recordNamespace() !== catalogScope) throw new Error('Account or organization changed; reload the local catalog.');
      saveAnalysisSession({
        ...session,
        status: 'saved',
        processingLog: ['Saved local presentation session; canonical science unchanged', ...session.processingLog],
      });
      setSessions(getAnalysisSessions());
      setUploadNotice('Local presentation session saved. Canonical science unchanged.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Storage quota exceeded or write failure';
      console.error('Failed to save session:', message);
      setUploadError(`Save failed: ${message}`);
    }
  };

  const handleDeleteSession = (session: AnalysisSession) => {
    if (session.source !== 'user_uploaded') return;
    const confirmed = window.confirm(`Remove local session ${session.fileName}? Server Dataset, source and Result records will remain unchanged.`);
    if (!confirmed) return;

    setUploadNotice(''); setUploadError('');
    try {
      if (recordNamespace() !== catalogScope) throw new Error('Account or organization changed; reload the local catalog.');
      if (!deleteAnalysisSession(session.analysisId)) throw new Error('This local session is already unavailable. No source records were removed.');
      if (createdUploadSessionId === session.analysisId) setCreatedUploadSessionId(null);
      setSessionMenuOpen(null); setSessions(getAnalysisSessions());
      setUploadNotice(`${session.fileName} local session removed. Dataset, source and Result records were not deleted.`);
    } catch (reason) { setUploadError(reason instanceof Error ? reason.message : 'Local removal failed'); }
  };

  return (
    <DashboardLayout>
      <div className="h-full overflow-y-auto bg-slate-50">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-text-main">
                Import Data
              </h1>
              <p className="mt-1 text-xs text-text-muted">
                Import raw analytical data for inspection and processing in a technique workspace.
              </p>
            </div>
          </div>

          <ProjectContextStatus />
          {catalogLoading && <p role="status">Loading local presentation sessions…</p>}
          {catalogError && <Card className="p-4"><p role="alert">{catalogError}</p><button onClick={() => retryCatalog(value => value + 1)}>Retry local catalog</button></Card>}
          <Card className="rounded-lg bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="font-semibold text-text-muted">Technique</span>
                <div className="inline-flex rounded-md border border-border bg-slate-100 p-0.5 text-xs">
                  {TECHNIQUES.map((tech) => (
                    <button
                      key={tech}
                      type="button"
                      onClick={() => {
                        setSelectedTechnique(tech);
                        setUploadError('');
                        if (userUploadMode && uploadedFile && !createdUploadSessionId) {
                          void createQuickSession(tech, uploadedFile, { navigateAfterCreate: false }).then((session) => {
                            if (!session) return; // Canonical persistence failed; error already surfaced.
                            setCreatedUploadSessionId(session.analysisId);

                          });
                        }
                      }}
                      className={cn(
                        'rounded px-3 py-1 text-xs font-semibold transition-colors',
                        selectedTechnique === tech
                          ? 'bg-white text-text-main font-bold shadow-sm'
                          : 'text-text-muted hover:text-text-main',
                      )}
                    >
                      {techniqueLabel(tech)}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-text-muted">Accepted: .xy, .csv, .txt, .dat</p>
            </div>

            <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-stretch">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  onFiles(e.dataTransfer.files);
                }}
                className={cn(
                  'flex min-h-[116px] items-center gap-4 rounded-lg border border-dashed p-4',
                  canBrowseForFile ? 'border-primary/35 bg-blue-50/40' : 'border-slate-200 bg-slate-50',
                )}
              >
                <input
                  ref={inputRef}
                  type="file"
                  className="hidden"
                  accept={getAcceptedFiles(selectedTechnique)}
                  disabled={!canBrowseForFile}
                  onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }}
                />
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white text-primary ring-1 ring-border">
                  <Upload size={22} />
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={!canBrowseForFile}
                    onClick={() => inputRef.current?.click()}
                    className="text-left text-sm font-bold text-text-main hover:text-primary disabled:cursor-not-allowed disabled:text-text-muted"
                  >
                    Drop file here or click to browse
                  </button>
                  <p className="mt-1 text-[11px] text-text-muted">
                    {selectedTechnique
                      ? `${techniqueLabel(selectedTechnique)} accepted files: ${getAcceptedFiles(selectedTechnique)}`
                      : 'Select a technique or drop a file to auto-detect.'}
                  </p>
                  {uploadedFile && (
                    <div className="mt-2 space-y-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="max-w-[260px] truncate rounded-md border border-border bg-white px-2 py-1 font-semibold text-text-main">
                          {uploadedFile.name}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-1 text-text-muted">{uploadedFile.sizeLabel}</span>
                        <span className="rounded-md bg-slate-100 px-2 py-1 uppercase text-text-muted">{uploadedFile.extension}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[10px] font-semibold text-text-muted">
                        <span className="rounded-md border border-border bg-white px-2 py-1">
                          Detected: {uploadedFile.parsed.suggestedTechnique}
                        </span>
                        <span className="rounded-md border border-border bg-white px-2 py-1">
                          Rows: {uploadedFile.parsed.numericRows}
                        </span>
                        <span className="rounded-md border border-border bg-white px-2 py-1">
                          Mapping: {uploadedFile.parsed.columnMapping.summary}
                        </span>
                      </div>
                      {uploadedFile.parsed.warnings.length > 0 && (
                        <p className="text-[10px] font-semibold text-amber-700">{uploadedFile.parsed.warnings.join(' ')}</p>
                      )}
                    </div>
                  )}
                  {uploadError && (
                    <p className="mt-2 text-[11px] font-semibold text-red-600">{uploadError}</p>
                  )}
                  {uploadNotice && ['READING','PARSING','UPLOADING','FINALIZING'].includes(uploadNotice) && <button type="button" className="text-xs underline" onClick={() => sourceOperation.current?.abort()}>Cancel intake</button>}
                  {uploadNotice && !uploadError && (
                    <p className="mt-2 text-[11px] font-semibold text-emerald-700">{uploadNotice}</p>
                  )}
                </div>
              </div>

              <div className="flex min-w-[220px] flex-col justify-between rounded-lg border border-border bg-slate-50 p-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Processing target</p>
                  <p className="mt-1 text-sm font-bold text-text-main">
                    {selectedTechnique ? `${techniqueLabel(selectedTechnique)} Workspace` : 'No technique selected'}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">Project: {server ? projectContext?.selectedProject?.title ?? 'No authorized project selected' : 'Unassigned'}</p>
                  <p className="mt-1 text-[11px] text-text-muted">Source: {userUploadMode ? server ? 'User-supplied source; server persistence' : 'Local upload' : 'Quick session'}</p>
                  {nextIntent && (
                    <p className="mt-1 text-[11px] text-text-muted">Next: {nextIntent}</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!selectedTechnique || !uploadedFile}
                  onClick={handleStartProcessing}
                  className="mt-3 inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-xs font-bold text-white shadow-sm shadow-primary/20 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play size={14} />
                  {createdUploadSessionId
                    ? 'Open Workspace'
                    : uploadedFile && selectedTechnique
                      ? 'Save source and open Workspace'
                      : 'Upload file to continue'}
                </button>
              </div>
            </div>
          </Card>

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-text-muted">Recent Sessions</h2>
              <span className="text-[11px] text-text-muted">
                Immediate local intake history.
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border bg-white">
              <div className="grid min-w-[760px] grid-cols-[70px_minmax(170px,1fr)_110px_94px_72px_190px] gap-2 border-b border-border bg-slate-50 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                <span>Technique</span>
                <span>File name</span>
                <span>Project status</span>
                <span>Processing</span>
                <span>Updated</span>
                <span>Actions</span>
              </div>
              {recentSessions.map((session) => (
                <div
                  key={session.analysisId}
                  className="grid min-w-[760px] grid-cols-[70px_minmax(170px,1fr)_110px_94px_72px_190px] items-center gap-2 border-b border-border px-3 py-2 last:border-b-0"
                >
                  <span className={cn('w-fit rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase', techniqueClass(session.technique))}>
                    {techniqueLabel(session.technique)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-text-main">{session.fileName}</p>
                    <p className="truncate text-[10px] text-text-muted">
                      {session.analysisId} • {session.source === 'user_uploaded' ? 'Local upload' : 'Quick session'}
                    </p>
                  </div>
                  <p className="truncate text-[11px] font-semibold text-text-muted">{formatProjectStatus(session)}</p>
                  <span className={cn('w-fit rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase', statusClass(session.status))}>
                    {getStatusLabel(session.status)}
                  </span>
                  <p className="text-[11px] text-text-muted">{session.updatedLabel}</p>
                  <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap">
                    <HistoryActionLink to={quickWorkspacePath(session)}>Open Workspace</HistoryActionLink>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={event => {
                          const anchor = event.currentTarget.getBoundingClientRect();
                          setSessionMenuPosition({ left: Math.max(8, Math.min(anchor.right - 192, window.innerWidth - 200)),
                            top: anchor.bottom + 204 < window.innerHeight ? anchor.bottom + 4 : Math.max(8, anchor.top - 200) });
                          setSessionMenuOpen(sessionMenuOpen === session.analysisId ? null : session.analysisId);
                        }}
                        className="inline-flex h-7 items-center rounded-md border border-border bg-white px-2 text-[10px] font-semibold text-text-main hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                      >
                        More
                      </button>
                      {sessionMenuOpen === session.analysisId && (
                        <div className="fixed w-48 bg-white border border-border rounded-lg shadow-lg z-50" style={sessionMenuPosition}>
                          <HistoryActionLink to={`/analysis/session/${session.analysisId}/attach`} onClick={() => setSessionMenuOpen(null)}>Attach to Project</HistoryActionLink>
                          <button
                            type="button"
                            onClick={() => { void downloadQuickSessionCsv(session, 'raw').catch(error => setUploadError(actionErrorMessage(error, 'Export failed'))); setSessionMenuOpen(null); }}
                            className="w-full px-3 py-2 text-left text-[10px] font-semibold text-text-main hover:bg-surface-hover flex items-center"
                          >
                            Raw CSV
                          </button>
                          <button
                            type="button"
                            onClick={() => { void downloadQuickSessionCsv(session, 'features').catch(error => setUploadError(actionErrorMessage(error, 'Export failed'))); setSessionMenuOpen(null); }}
                            className="w-full px-3 py-2 text-left text-[10px] font-semibold text-text-main hover:bg-surface-hover flex items-center"
                          >
                            Features
                          </button>
                          <button
                            type="button"
                            onClick={() => { void downloadQuickSessionCsv(session, 'summary').catch(error => setUploadError(actionErrorMessage(error, 'Export failed'))); setSessionMenuOpen(null); }}
                            className="w-full px-3 py-2 text-left text-[10px] font-semibold text-text-main hover:bg-surface-hover flex items-center"
                          >
                            Summary CSV
                          </button>
                          <button
                            type="button"
                            onClick={() => { handleSaveSession(session); setSessionMenuOpen(null); }}
                            className="w-full px-3 py-2 text-left text-[10px] font-semibold text-text-main hover:bg-surface-hover flex items-center border-t border-border"
                          >
                            Save
                          </button>
                          {session.source === 'user_uploaded' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteSession(session)}
                              className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-[10px] font-semibold text-red-700 hover:bg-red-50"
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {recentSessions.length === 0 && !catalogError && !catalogLoading && (
                <div className="p-4">
                  <EmptyStateCard
                    type="not_executed"
                    title={userUploadMode ? "No Local Evidence Sessions" : "No Quick Sessions"}
                    description={userUploadMode ? "No local uploaded evidence sessions yet." : "No quick sessions yet."}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

export function AnalysisNew() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const techniqueParam = searchParams.get('technique');
  const selectedTechnique = isAnalysisTechnique(techniqueParam) ? techniqueParam : null;
  const pendingFile = searchParams.get('file');
  const recentFiles: Array<{ name: string; technique: AnalysisTechnique }> = [
    { name: 'sample_001.xy', technique: 'xrd' },
    { name: 'surface_scan.csv', technique: 'xps' },
    { name: 'ftir_test.csv', technique: 'ftir' },
    { name: 'raman_test.txt', technique: 'raman' },
  ];

  const chooseTechnique = (technique: AnalysisTechnique) => {
    const next = new URLSearchParams(searchParams);
    next.set('technique', technique);
    setSearchParams(next, { replace: false });
  };

  const startRecent = (fileName: string, fallbackTechnique: AnalysisTechnique) => {
    const session = createAnalysisSession(selectedTechnique || fallbackTechnique, fileName);
    navigate(quickWorkspacePath(session));
  };

  return (
    <DashboardLayout>
      <div className="h-full overflow-y-auto bg-slate-50">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 p-4">
          <div>
            <Link to="/analysis" className="inline-flex items-center gap-1 text-xs font-semibold text-text-muted hover:text-primary">
              <ArrowLeft size={13} /> Back to Analysis Workspace
            </Link>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-text-main">New Analysis — Choose Technique</h1>
            <p className="mt-1 text-sm text-text-muted">{import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? 'Choose a technique and an authorized project to import real source bytes.' : 'Choose a technique for local Demo analysis.'}</p>
            {selectedTechnique && (
              <p className="mt-2 inline-flex rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-bold uppercase text-primary">
                Technique selected: {techniqueLabel(selectedTechnique)}
              </p>
            )}
          </div>

          {pendingFile && !selectedTechnique && (
            <Card className="rounded-lg border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Select the actual file bytes for <span className="font-bold">{pendingFile}</span>. A filename alone cannot be analyzed.
            </Card>
          )}

          <div className="grid gap-3 md:grid-cols-4">
            {TECHNIQUES.map((technique) => (
              <TechniqueCard
                key={technique}
                technique={technique}
                selected={selectedTechnique === technique}
                onClick={() => chooseTechnique(technique)}
              />
            ))}
          </div>

          <Card className="rounded-lg bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <Upload size={15} className="text-primary" />
              <h2 className="text-sm font-bold text-text-main">Drop file here or click to browse</h2>
            </div>
            <FileDropZone selectedTechnique={selectedTechnique} />
          </Card>

          <Card className="rounded-lg bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <Clock size={15} className="text-primary" />
              <h2 className="text-sm font-bold text-text-main">{import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? 'Recent local sessions' : 'Demo sample files'}</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' && (getAnalysisSessions().length
                ? getAnalysisSessions().slice(0, 6).map(session => <Link className="text-primary text-xs" key={session.analysisId} to={quickWorkspacePath(session)}>{session.fileName} (local session)</Link>)
                : <p className="text-xs text-text-muted">No local sessions in this account and organization.</p>)}
              {(import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? [] : recentFiles).map((file) => (
                <button
                  key={file.name}
                  type="button"
                  onClick={() => startRecent(file.name, file.technique)}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-xs font-semibold text-text-main hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                >
                  <FileText size={14} /> {file.name}
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}

function SessionHeader({
  session,
  onSave,
}: {
  session: AnalysisSession;
  onSave: () => void;
}) {
  return (
    <Card className="rounded-lg bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/analysis" className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-text-muted hover:text-primary">
            <ArrowLeft size={13} /> Back to History
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('rounded border px-2 py-0.5 text-[10px] font-bold uppercase', techniqueClass(session.technique))}>
              {techniqueLabel(session.technique)}
            </span>
            <h1 className="text-xl font-bold tracking-tight text-text-main">
              {techniqueLabel(session.technique)} - {session.fileName}
            </h1>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
            <span>Session ID: <span className="font-semibold text-text-main">{session.analysisId}</span></span>
            <span>Owner: <span className="font-semibold text-text-main">{session.owner}</span></span>
            <span>Project: <span className="font-semibold text-text-main">{session.projectName || 'No project linked'}</span></span>
            <span>Status: <span className="font-semibold text-text-main">{getStatusLabel(session.status)}</span></span>
            <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700">
              Claim Status: {session.claimStatus || 'Unverified Draft'}
            </span>
            <span>Autosaved {session.updatedLabel === 'just now' ? '8 sec ago' : session.updatedLabel}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onSave}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90"
          >
            <Save size={14} /> Save
          </button>
          <Link to={`/analysis/session/${session.analysisId}/attach`} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
            <FolderKanban size={14} /> Attach
          </Link>
          <Link to={`/analysis/session/${session.analysisId}/export`} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
            <Download size={14} /> Export
          </Link>
        </div>
      </div>
    </Card>
  );
}

function SessionTabs({ session, active }: { session: AnalysisSession; active: string }) {
  const tabs = [
    { id: 'overview', label: 'Overview', to: `/analysis/session/${session.analysisId}?tab=overview` },
    { id: 'processing', label: 'Processing', to: `/analysis/session/${session.analysisId}?tab=processing` },
    { id: 'features', label: 'Features', to: `/analysis/session/${session.analysisId}?tab=features` },
    { id: 'match', label: 'Match / Assignment', to: `/analysis/session/${session.analysisId}?tab=match` },
    { id: 'interpretation', label: 'Interpretation', to: `/analysis/session/${session.analysisId}?tab=interpretation` },
    { id: 'notes', label: 'Notes', to: `/analysis/session/${session.analysisId}?tab=notes` },
    { id: 'export', label: 'Export', to: `/analysis/session/${session.analysisId}/export` },
  ];

  return (
    <div className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-white p-1">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          to={tab.to}
          className={cn(
            'shrink-0 rounded-md px-3 py-2 text-xs font-bold',
            active === tab.id ? 'bg-primary text-white' : 'text-text-muted hover:bg-surface-hover hover:text-text-main',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}

function ProcessingWorkspace({
  session,
  setSession,
}: {
  session: AnalysisSession;
  setSession: React.Dispatch<React.SetStateAction<AnalysisSession | null>>;
}) {
  const [isRunningAgent, setIsRunningAgent] = React.useState(false);
  const [agentError, setAgentError] = React.useState<string | null>(null);

  const handleRunWorkflow = async () => {
    setIsRunningAgent(true);
    setAgentError(null);
    try {
      const updatedSession = await executeAgentReasoningWorkflow(session.analysisId);
      setSession(updatedSession);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Agent workflow execution failed');
    } finally {
      setIsRunningAgent(false);
    }
  };

  const updateParameter = (id: string, value: string) => {
    setSession((current) => current
      ? {
          ...current,
          processingParameters: current.processingParameters.map((parameter) => (
            parameter.id === id ? { ...parameter, value } : parameter
          )),
        }
      : current);
  };

  const commitLog = (message: string) => {
    setSession((current) => {
      if (!current) return current;
      const saved = saveAnalysisSession({
        ...current,
        status: 'processing',
        processingLog: [message, ...current.processingLog],
      });
      return saved;
    });
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[290px_minmax(0,1fr)_320px]">
      <Card className="rounded-lg bg-white p-3">
        <div className="mb-3 flex items-center gap-2">
          <ClipboardList size={15} className="text-primary" />
          <h2 className="text-sm font-bold text-text-main">Processing Pipeline</h2>
        </div>
        <div className="space-y-2">
          {session.processingPipeline.map((step, index) => (
            <div key={step.id} className={cn('rounded-md border px-3 py-2 text-xs', stepClass(step.status))}>
              <div className="flex items-center gap-2">
                <StepIcon status={step.status} />
                <span className="font-bold">{index + 1}. {step.label}</span>
              </div>
              <p className="mt-1 text-[11px] opacity-80">{step.notes || step.status}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card className="rounded-lg bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div>
            <h2 className="text-sm font-bold text-text-main">Raw vs Processed graph</h2>
            <p className="text-[11px] text-text-muted">{session.graphData.axisLabel} / {session.graphData.yLabel}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['Before/After', 'Zoom', 'Pan', 'Reset', 'Auto scale'].map((item) => (
              <button
                key={item}
                type="button"
                className="h-7 rounded-md border border-border bg-white px-2 text-[10px] font-bold text-text-main hover:bg-surface-hover"
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="p-3">
          <div className="h-[410px] rounded-md border border-border bg-white p-2">
            <Graph
              type={session.technique}
              height="100%"
              externalData={makeGraphPoints(session.technique)}
              peakMarkers={session.graphData.markers}
              xAxisLabel={session.graphData.axisLabel}
              yAxisLabel={session.graphData.yLabel}
              showLegend
              showBackground
            />
          </div>
          <div className="mt-3 rounded-md border border-border bg-slate-50 p-3">
            <div className="mb-2 flex items-center gap-2">
              <History size={14} className="text-primary" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">Processing log</h3>
            </div>
            <div className="grid gap-1 sm:grid-cols-2">
              {session.processingLog.map((item, index) => (
                <div key={`${item}-${index}`} className="rounded border border-border bg-white px-2 py-1 text-[11px] text-text-main">
                  {item}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card className="rounded-lg bg-white p-3">
        <div className="mb-3 flex items-center gap-2">
          <SlidersHorizontal size={15} className="text-primary" />
          <h2 className="text-sm font-bold text-text-main">Processing Parameters</h2>
          <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700">
            Unlocked / Active Workspace
          </span>
        </div>
        <div className="space-y-2">
          {session.processingParameters.map((parameter) => (
            <label key={parameter.id} className="block rounded-md border border-border bg-slate-50 px-2 py-2 text-xs">
              <span className="font-semibold text-text-muted">{parameter.label}</span>
              <input
                value={parameter.value}
                onChange={(event) => updateParameter(parameter.id, event.target.value)}
                className="mt-1 h-8 w-full rounded border border-border bg-white px-2 text-xs font-semibold text-text-main outline-none focus:border-primary"
              />
            </label>
          ))}
        </div>

        <div className="mt-4">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted">Quality Check</h3>
          <div className="space-y-1.5">
            {session.qualityChecks.map((metric) => (
              <div key={metric.label} className={cn('flex items-center justify-between rounded border px-2 py-1.5 text-[11px]', qualityClass(metric.state))}>
                <span className="font-semibold">{metric.label}</span>
                <span>{metric.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => commitLog('Parameters changed')} className="h-8 rounded-md bg-primary text-xs font-bold text-white hover:bg-primary/90">
            Apply
          </button>
          <button type="button" onClick={() => commitLog('Parameters reset')} className="h-8 rounded-md border border-border bg-white text-xs font-bold text-text-main hover:bg-surface-hover">
            Reset
          </button>
          <button type="button" onClick={() => commitLog('Reprocess requested')} className="h-8 rounded-md border border-border bg-white text-xs font-bold text-text-main hover:bg-surface-hover">
            Reprocess
          </button>
          <button type="button" onClick={() => commitLog('Session saved')} className="h-8 rounded-md border border-primary bg-primary/10 text-xs font-bold text-primary hover:bg-primary/20">
            Save Session
          </button>
        </div>

        <div className="mt-4">
          <button
            type="button"
            onClick={handleRunWorkflow}
            disabled={isRunningAgent}
            className="h-9 w-full rounded-md bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isRunningAgent ? 'Running Agent Workflow…' : 'Run Workflow'}
          </button>
          {agentError && (
            <p className="mt-1.5 text-[11px] font-semibold text-red-600">{agentError}</p>
          )}
        </div>

        {/* Trace Panel */}
        {session.processingLog.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
              <History size={13} className="text-primary" /> Trace
            </h3>
            <div className="max-h-[140px] overflow-y-auto space-y-1 rounded-md border border-border bg-slate-50 p-2">
              {session.processingLog.slice(0, 12).map((entry, index) => (
                <div key={`${entry}-${index}`} className="rounded border border-border bg-white px-2 py-1 text-[10px] text-text-main">
                  {entry}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Evidence Panel */}
        {session.qualityChecks.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
              <FlaskConical size={13} className="text-primary" /> Evidence
            </h3>
            <div className="space-y-1.5">
              {session.qualityChecks.map((metric) => (
                <div key={metric.label} className={cn('flex items-center justify-between rounded border px-2 py-1.5 text-[10px]', qualityClass(metric.state))}>
                  <span className="font-semibold">{metric.label}</span>
                  <span>{metric.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Boundary / Claim Status Panel */}
        {session.claimStatus && (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
              <AlertTriangle size={13} className="text-primary" /> Boundary
            </h3>
            <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] font-semibold text-amber-800">
              {session.claimStatus}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function OverviewPanel({ session }: { session: AnalysisSession }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="rounded-lg bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-text-main">Continue Session from History</h2>
            <p className="mt-1 text-sm text-text-muted">Saved state is loaded and ready for continued processing.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={`/analysis/session/${session.analysisId}?tab=processing`} className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-xs font-bold text-white">
              Continue Processing <ArrowRight size={14} />
            </Link>
            <Link to={`/analysis/session/${session.analysisId}?tab=features`} className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
              Go to Features
            </Link>
          </div>
        </div>
        <div className="h-[360px] rounded-md border border-border bg-white p-2">
          <Graph
            type={session.technique}
            height="100%"
            externalData={makeGraphPoints(session.technique)}
            peakMarkers={session.graphData.markers}
            xAxisLabel={session.graphData.axisLabel}
            yAxisLabel={session.graphData.yLabel}
            showLegend
          />
        </div>
      </Card>

      <Card className="rounded-lg bg-white p-4">
        <h3 className="text-sm font-bold text-text-main">Session state preserved</h3>
        <div className="mt-3 space-y-2 text-xs">
          {[
            'raw data reference',
            'processing pipeline state',
            'parameters',
            'graph state',
            'extracted features',
            'interpretation',
            'notes',
            'save/version state',
            'project association',
          ].map((item) => (
            <div key={item} className="flex items-center gap-2 rounded border border-border bg-slate-50 px-2 py-1.5">
              <CheckCircle2 size={13} className="text-primary" />
              <span className="font-semibold text-text-main">{item}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function FeaturesPanel({ session }: { session: AnalysisSession }) {
  const columns = getFeatureColumns(session.extractedFeatures);
  return (
    <Card className="rounded-lg bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-lg font-bold text-text-main">Features / Results</h2>
          <p className="mt-1 text-xs text-text-muted">{techniqueLabel(session.technique)} extracted features after processing.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/analysis/session/${session.analysisId}?tab=interpretation`} className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-xs font-bold text-white">
            Go to Interpretation <ArrowRight size={13} />
          </Link>
          <Link to={`/analysis/session/${session.analysisId}/save`} className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-bold text-text-main hover:bg-surface-hover">Save Result</Link>
          <Link to={`/analysis/session/${session.analysisId}/attach`} className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-bold text-text-main hover:bg-surface-hover">Attach to Project</Link>
          <Link to={`/analysis/session/${session.analysisId}/export`} className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-bold text-text-main hover:bg-surface-hover">Export</Link>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-xs">
          <thead className="border-b border-border bg-slate-50 text-[10px] uppercase tracking-wider text-text-muted">
            <tr>
              <th className="px-4 py-2 font-bold">Feature</th>
              {columns.map((column) => (
                <th key={column} className="px-4 py-2 font-bold">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {session.extractedFeatures.map((feature) => (
              <tr key={feature.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 font-bold text-text-main">{feature.label}</td>
                {columns.map((column) => (
                  <td key={column} className="px-4 py-3 text-text-muted">{feature.values[column] || '-'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function InterpretationPanel({ session }: { session: AnalysisSession }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="rounded-lg bg-white p-4">
        <h2 className="text-lg font-bold text-text-main">Quick Interpretation</h2>
        <div className="mt-3 space-y-2">
          {session.interpretation.quick.map((item) => (
            <div key={item} className="rounded-md border border-border bg-slate-50 px-3 py-2 text-sm text-text-main">
              {item}
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-md border border-primary/20 bg-primary/5 p-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-primary">Evidence Contribution</h3>
            <p className="mt-2 text-sm font-semibold text-text-main">{session.interpretation.evidenceContribution}</p>
            <p className="mt-1 text-xs text-text-muted">Confidence: {session.interpretation.confidence}</p>
            <p className="mt-1 text-xs text-text-muted">Validation impact: {session.interpretation.validationImpact}</p>
          </div>
          <div className="rounded-md border border-border bg-white p-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">Quality Flags</h3>
            <div className="mt-2 space-y-1.5">
              {session.interpretation.qualityFlags.map((flag) => (
                <div key={flag} className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">
                  {flag}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card className="rounded-lg bg-white p-4">
        <h3 className="text-sm font-bold text-text-main">Recommended Next Steps</h3>
        <div className="mt-3 space-y-2">
          {session.interpretation.recommendedNextSteps.map((step) => (
            <div key={step} className="flex items-start gap-2 rounded border border-border bg-slate-50 px-2 py-2 text-xs text-text-main">
              <ArrowRight size={13} className="mt-0.5 shrink-0 text-primary" />
              <span>{step}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-2">
          {[
            ['Save Interpretation', `/analysis/session/${session.analysisId}/save`],
            ['Send to Agent', `/demo/agent?analysis=${session.analysisId}`],
            ['Send to Notebook', `/notebook?analysis=${session.analysisId}`],
            ['Attach to Project', `/analysis/session/${session.analysisId}/attach`],
            ['Export', `/analysis/session/${session.analysisId}/export`],
          ].map(([label, path]) => (
            <Link key={label} to={path} className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
              {label}
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}

function NotesPanel({ session, setSession }: { session: AnalysisSession; setSession: React.Dispatch<React.SetStateAction<AnalysisSession | null>> }) {
  const [draft, setDraft] = React.useState(session.notes.join('\n'));
  return (
    <Card className="rounded-lg bg-white p-4">
      <h2 className="text-lg font-bold text-text-main">Notes</h2>
      <p className="mt-1 text-xs text-text-muted">Session notes remain part of the saved analysis state.</p>
      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="mt-3 min-h-[260px] w-full rounded-md border border-border bg-slate-50 p-3 text-sm text-text-main outline-none focus:border-primary"
      />
      <button
        type="button"
        onClick={() => {
          const saved = saveAnalysisSession({ ...session, notes: draft.split(/\r?\n/).filter(Boolean) });
          setSession(saved);
        }}
        className="mt-3 inline-flex h-9 items-center rounded-md bg-primary px-3 text-xs font-bold text-white"
      >
        Save Notes
      </button>
    </Card>
  );
}

function MatchAssignmentPanel({ session }: { session: AnalysisSession }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {session.extractedFeatures.map((feature) => (
        <Card key={feature.id} className="rounded-lg bg-white p-4">
          <span className={cn('rounded border px-2 py-0.5 text-[10px] font-bold uppercase', techniqueClass(session.technique))}>
            {techniqueLabel(session.technique)}
          </span>
          <h3 className="mt-3 text-sm font-bold text-text-main">{feature.label}</h3>
          <div className="mt-3 space-y-1.5">
            {Object.entries(feature.values).slice(0, 5).map(([key, value]) => (
              <div key={key} className="flex items-start justify-between gap-3 rounded border border-border bg-slate-50 px-2 py-1.5 text-xs">
                <span className="text-text-muted">{key}</span>
                <span className="text-right font-semibold text-text-main">{value}</span>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

function SaveVersionPanel({ session, setSession }: { session: AnalysisSession; setSession: React.Dispatch<React.SetStateAction<AnalysisSession | null>> }) {
  const saveAsVersion = (note: string) => {
    const saved = saveCurrentAnalysisVersion(session.analysisId, note);
    if (saved) setSession(saved);
  };

  const preserveDraft = () => {
    const saved = saveAnalysisSession({ ...session, status: 'draft', processingLog: ['Preserved as draft', ...session.processingLog] });
    setSession(saved);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Card className="rounded-lg bg-white p-4">
        <h2 className="text-lg font-bold text-text-main">Save Session</h2>
        <p className="mt-1 text-xs text-text-muted">
          Saving preserves raw data reference, processing parameters, pipeline state, graph state, features,
          interpretation, notes, project association, and version history.
        </p>
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={() => saveAsVersion('saved current session')} className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-xs font-bold text-white">
            <Save size={14} /> Save current session
          </button>
          <button type="button" onClick={() => saveAsVersion('saved as new version')} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
            <FilePlus2 size={14} /> Save as new version
          </button>
          <button type="button" onClick={preserveDraft} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
            <Clock size={14} /> Preserve as draft
          </button>
        </div>
      </Card>

      <Card className="rounded-lg bg-white">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-lg font-bold text-text-main">Version History</h2>
        </div>
        <div className="divide-y divide-border">
          {session.versions.map((item) => (
            <div key={item.versionId} className="grid gap-3 px-4 py-3 text-xs md:grid-cols-[120px_minmax(0,1fr)_140px_120px]">
              <div className="font-bold text-text-main">{item.versionLabel}</div>
              <div>
                <p className="font-semibold text-text-main">{item.note}</p>
                <p className="mt-1 text-text-muted">{item.pipelineState}</p>
              </div>
              <div className="text-text-muted">{item.owner}<br />{item.timestamp}</div>
              <div className="flex gap-1">
                <button type="button" className="h-7 rounded border border-border px-2 text-[10px] font-bold text-text-main hover:bg-surface-hover">compare</button>
                <button type="button" className="h-7 rounded border border-border px-2 text-[10px] font-bold text-text-main hover:bg-surface-hover">restore</button>
                {item.isCurrent && <span className="h-7 rounded border border-primary/20 bg-primary/10 px-2 py-1 text-[10px] font-bold text-primary">current</span>}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function slugifyProjectName(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'analysis-project';
}

function AttachProjectPanel({ session, onAction }: { session: AnalysisSession; onAction: (operation: () => unknown, message: string) => Promise<void> }) {
  const [projectId, setProjectId] = React.useState(session.projectId || '');
  const [projectName, setProjectName] = React.useState('');
  const [sampleSystem, setSampleSystem] = React.useState('');
  const [contextGoal, setContextGoal] = React.useState('');
  const [attachedProject, setAttachedProject] = React.useState<{ id: string; name: string } | null>(null);

  const existingUserProjects = React.useMemo(() => {
    const projectsMap = new Map<string, { id: string; name: string; sample: string }>();
    const allSessions = getAnalysisSessions();
    allSessions.forEach((s) => {
      if (s.projectId && s.projectName) {
        projectsMap.set(s.projectId, {
          id: s.projectId,
          name: s.projectName,
          sample: s.title || `Project: ${s.projectName}`,
        });
      }
    });
    return Array.from(projectsMap.values());
  }, [session]);

  const selectedProject = existingUserProjects.find((project) => project.id === projectId) || null;

  const attachSelected = () => {
    if (!selectedProject) return;
    void onAction(() => {
      const saved = updateSessionProject(session.analysisId, selectedProject.id, selectedProject.name);
      if (saved) setAttachedProject({ id: selectedProject.id, name: selectedProject.name });
      return saved;
    }, 'Demo local session project association saved.');
  };

  const createProject = () => {
    const name = projectName || `${session.fileName} project`;
    const id = slugifyProjectName(name);
    void onAction(() => {
      const saved = updateSessionProject(session.analysisId, id, name);
      if (saved) setAttachedProject({ id, name });
      return saved;
    }, 'Demo local project label saved; no server Project was created.');
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        <Card className="rounded-lg bg-white p-4">
          <h2 className="text-lg font-bold text-text-main">Attach this analysis to a project</h2>
          <p className="text-xs text-text-muted">Demo attachment changes this local session's project association. It does not create or move server Projects or scientific records.</p>
          <div className="mt-3 grid gap-2 text-xs md:grid-cols-5">
            <div className="rounded border border-border bg-slate-50 p-2">
              <p className="text-text-muted">Current project</p>
              <p className="mt-1 font-bold text-text-main">{session.projectName || 'No project'}</p>
            </div>
            <div className="rounded border border-border bg-slate-50 p-2">
              <p className="text-text-muted">Session title</p>
              <p className="mt-1 font-bold text-text-main">{session.title}</p>
            </div>
            <div className="rounded border border-border bg-slate-50 p-2">
              <p className="text-text-muted">Technique</p>
              <p className="mt-1 font-bold text-text-main">{techniqueLabel(session.technique)}</p>
            </div>
            <div className="rounded border border-border bg-slate-50 p-2">
              <p className="text-text-muted">File / dataset</p>
              <p className="mt-1 font-bold text-text-main">{session.fileName}</p>
            </div>
            <div className="rounded border border-border bg-slate-50 p-2">
              <p className="text-text-muted">Owner / status</p>
              <p className="mt-1 font-bold text-text-main">{session.owner} / {getStatusLabel(session.status)}</p>
            </div>
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="rounded-lg bg-white p-4">
            <h3 className="text-sm font-bold text-text-main">Attach to existing project</h3>
            {existingUserProjects.length === 0 ? (
              <div className="mt-4">
                <EmptyStateCard
                  type="generic"
                  title="No Active User Projects"
                  description="No active user projects found. Enter a name or chemical formula on the right to start your first project."
                />
              </div>
            ) : (
              <>
                <input
                  placeholder="Search/select project"
                  className="mt-3 h-9 w-full rounded-md border border-border bg-white px-3 text-xs font-semibold text-text-main outline-none focus:border-primary"
                />
                <div className="mt-2 max-h-[160px] overflow-y-auto space-y-2">
                  {existingUserProjects.map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => setProjectId(project.id)}
                      className={cn(
                        'flex w-full items-start justify-between gap-3 rounded-md border px-3 py-2 text-left text-xs',
                        projectId === project.id ? 'border-primary/50 bg-primary/5' : 'border-border bg-slate-50 hover:bg-surface-hover',
                      )}
                    >
                      <span>
                        <span className="block font-bold text-text-main">{project.name}</span>
                        <span className="text-text-muted">{project.sample}</span>
                      </span>
                      {projectId === project.id && <CheckCircle2 size={15} className="text-primary" />}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={attachSelected}
                  disabled={!projectId}
                  className="mt-3 h-9 w-full rounded-md bg-primary text-xs font-bold text-white hover:bg-primary/90 disabled:opacity-40"
                >
                  Attach to Selected Project
                </button>
              </>
            )}
          </Card>

          <Card className="rounded-lg bg-white p-4">
            <h3 className="text-sm font-bold text-text-main">Create new project from this analysis</h3>
            <div className="mt-3 space-y-2">
              {[
                ['Project name', projectName, setProjectName],
                ['Sample/system', sampleSystem, setSampleSystem],
                ['Context/goal', contextGoal, setContextGoal],
              ].map(([label, value, setter]) => (
                <label key={label as string} className="block text-xs">
                  <span className="font-semibold text-text-muted">{label as string}</span>
                  <input
                    value={value as string}
                    onChange={(event) => (setter as React.Dispatch<React.SetStateAction<string>>)(event.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-border bg-white px-3 text-xs font-semibold text-text-main outline-none focus:border-primary"
                  />
                </label>
              ))}
              <label className="block text-xs">
                <span className="font-semibold text-text-muted">Technique evidence source</span>
                <input
                  readOnly
                  value={`${techniqueLabel(session.technique)} - ${session.fileName}`}
                  className="mt-1 h-9 w-full rounded-md border border-border bg-slate-50 px-3 text-xs font-semibold text-text-main"
                />
              </label>
            </div>
            <button type="button" onClick={createProject} className="mt-3 h-9 w-full rounded-md border border-primary bg-primary/10 text-xs font-bold text-primary hover:bg-primary/20">
              Create Project
            </button>
          </Card>
        </div>
      </div>

      <Card className="rounded-lg bg-white p-4">
        <h3 className="text-sm font-bold text-text-main">What will be attached</h3>
        <div className="mt-3 space-y-2">
          {[
            'raw file reference',
            'processed data',
            'processing parameters',
            'extracted features',
            'interpretation',
            'notes',
            'processing history/version',
          ].map((item) => (
            <div key={item} className="flex items-center gap-2 rounded border border-border bg-slate-50 px-2 py-1.5 text-xs font-semibold text-text-main">
              <CheckCircle2 size={13} className="text-primary" />
              {item}
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Link to={`/analysis/session/${session.analysisId}`} className="inline-flex h-9 flex-1 items-center justify-center rounded-md border border-border bg-white text-xs font-bold text-text-main hover:bg-surface-hover">
            Cancel
          </Link>
        </div>
        {attachedProject && (
          <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <p className="font-bold">Attached to {attachedProject.name}</p>
            <p className="mt-1">The session remains visible in All Analysis History and is now listed in the Project Evidence Registry.</p>
            <Link to={`/project/${attachedProject.id}/evidence`} className="mt-2 inline-flex h-8 items-center rounded-md bg-emerald-600 px-3 text-xs font-bold text-white">
              Open Evidence Registry
            </Link>
          </div>
        )}
      </Card>
    </div>
  );
}

function ExportHandoffPanel({ session }: { session: AnalysisSession }) {
  const groups = [
    {
      title: 'Export Result',
      icon: Database,
      items: ['export processed data', 'export raw + processed data', 'export table CSV'],
    },
    {
      title: 'Export Report',
      icon: FileText,
      items: ['export PDF', 'export DOCX', 'export Markdown'],
    },
    {
      title: 'Export Graph',
      icon: Activity,
      items: ['export PNG', 'export SVG if supported'],
    },
    {
      title: 'Send',
      icon: Send,
      items: ['Send to Notebook', 'Send to Agent', 'Copy Link'],
    },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      {groups.map((group) => (
        <Card key={group.title} className="rounded-lg bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <group.icon size={15} className="text-primary" />
            <h3 className="text-sm font-bold text-text-main">{group.title}</h3>
          </div>
          <div className="space-y-2">
            {group.items.map((item) => (
              <label key={item} className="flex items-center gap-2 rounded border border-border bg-slate-50 px-2 py-2 text-xs font-semibold text-text-main">
                <input type="checkbox" defaultChecked className="h-3.5 w-3.5 accent-primary" />
                {item}
              </label>
            ))}
          </div>
        </Card>
      ))}
      <Card className="rounded-lg bg-white p-4 lg:col-span-4">
        <div className="flex flex-wrap gap-2">
          {[
            ['Export Result', Download],
            ['Export Report', FileText],
            ['Send to Notebook', BookOpen],
            ['Send to Agent', Bot],
            ['Copy Link', ClipboardList],
          ].map(([label, Icon]) => (
            <button key={label as string} type="button" className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-xs font-bold text-text-main hover:bg-surface-hover">
              {React.createElement(Icon as React.ElementType, { size: 14 })} {label as string}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-text-muted">{session.exportState.handoff}</p>
      </Card>
    </div>
  );
}

function VersionHistoryPanel({ session, setSession }: { session: AnalysisSession; setSession: React.Dispatch<React.SetStateAction<AnalysisSession | null>> }) {
  const [versionA, setVersionA] = React.useState(session.versions[0]?.versionId || '');
  const [versionB, setVersionB] = React.useState(session.versions[1]?.versionId || '');
  const restore = (versionId: string) => {
    const saved = restoreAnalysisVersion(session.analysisId, versionId);
    if (saved) setSession(saved);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="rounded-lg bg-white">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-lg font-bold text-text-main">Processing Versions</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-border bg-slate-50 text-[10px] uppercase tracking-wider text-text-muted">
              <tr>
                <th className="px-4 py-2 font-bold">Version</th>
                <th className="px-4 py-2 font-bold">Name / Note</th>
                <th className="px-4 py-2 font-bold">Pipeline State</th>
                <th className="px-4 py-2 font-bold">Changed By</th>
                <th className="px-4 py-2 font-bold">Time</th>
                <th className="px-4 py-2 font-bold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {session.versions.map((item) => (
                <tr key={item.versionId} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-bold text-text-main">{item.versionLabel}</td>
                  <td className="px-4 py-3 text-text-main">{item.note}</td>
                  <td className="px-4 py-3 text-text-muted">{item.pipelineState}</td>
                  <td className="px-4 py-3 text-text-muted">{item.owner}</td>
                  <td className="px-4 py-3 text-text-muted">{item.timestamp}</td>
                  <td className="px-4 py-3">
                    {item.isCurrent ? (
                      <span className="rounded border border-primary/20 bg-primary/10 px-2 py-1 text-[10px] font-bold text-primary">Current</span>
                    ) : (
                      <button type="button" onClick={() => restore(item.versionId)} className="rounded border border-border bg-white px-2 py-1 text-[10px] font-bold text-text-main hover:bg-surface-hover">
                        Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="rounded-lg bg-white p-4">
        <h3 className="text-sm font-bold text-text-main">Compare Versions</h3>
        <label className="mt-3 block text-xs">
          <span className="font-semibold text-text-muted">Version A</span>
          <select value={versionA} onChange={(event) => setVersionA(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-border bg-white px-2 text-xs font-semibold text-text-main">
            {session.versions.map((item) => <option key={item.versionId} value={item.versionId}>{item.versionLabel}</option>)}
          </select>
        </label>
        <label className="mt-2 block text-xs">
          <span className="font-semibold text-text-muted">Version B</span>
          <select value={versionB} onChange={(event) => setVersionB(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-border bg-white px-2 text-xs font-semibold text-text-main">
            {session.versions.map((item) => <option key={item.versionId} value={item.versionId}>{item.versionLabel}</option>)}
          </select>
        </label>
        <button type="button" className="mt-3 h-9 w-full rounded-md bg-primary text-xs font-bold text-white">
          Compare
        </button>
        <div className="mt-3 rounded-md border border-border bg-slate-50 p-3 text-xs text-text-muted">
          Differences shown in graph overlay and parameter deltas for {versionA || 'Version A'} versus {versionB || 'Version B'}.
        </div>
      </Card>
    </div>
  );
}

export function AnalysisSessionPage() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const location = useLocation();
  const context = useProjectContext();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const namespace = catalogNamespace(user?.userId, context?.organization.activeOrganizationId);
  const scope = `${namespace}:${analysisId}`;
  const [revision, refresh] = React.useState(0);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  const loaded = React.useMemo(() => {
    try {
      if (namespace === 'unavailable') throw new Error('Verified local session ownership is not ready. Select an authorized organization and retry.');
      return { session: getAnalysisSession(analysisId), error: '' };
    }
    catch (reason) { return { session: null, error: reason instanceof Error ? reason.message : 'Local session catalog unavailable' }; }
  }, [scope, revision]);
  const session = loaded.session;
  const runId = searchParams.get('canonicalRun') || searchParams.get('run') || searchParams.get('runId') || undefined;
  const runQuery = runId ? `?canonicalRun=${encodeURIComponent(runId)}` : '';
  const pending = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const action = location.pathname.split('/').pop();
  const server = import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server';
  const perform = async (operation: () => unknown | Promise<unknown>, message: string) => {
    if (pending.current) return;
    pending.current = true; setBusy(true);
    setError(''); setNotice('');
    try {
      if (recordNamespace() !== namespace || !getAnalysisSession(analysisId)) throw new Error('Local session is no longer available in this account and organization.');
      const outcome = await operation();
      if (outcome === null || outcome === false) throw new Error('Action target is unavailable; no save or restore was acknowledged.');
      if (recordNamespace() !== namespace) throw new Error('Account or organization changed during this action.');
      refresh(value => value + 1); setNotice(message);
    } catch (reason) { setError(actionErrorMessage(reason)); }
    finally { pending.current = false; setBusy(false); }
  };
  React.useEffect(() => { setNotice(''); setError(''); }, [scope, action]);
  if (loaded.error) return <DashboardLayout><Card className="m-6 p-5"><p role="alert">{loaded.error}</p><button onClick={() => refresh(value => value + 1)}>Retry local catalog</button></Card></DashboardLayout>;
  if (!session) return <DashboardLayout><Card className="m-6 p-5"><h1>Local session unavailable</h1><p>No session in this account and organization matches this identifier.</p><Link to="/analysis">Return to analysis catalog</Link></Card></DashboardLayout>;
  if (!['save', 'attach', 'export', 'versions'].includes(action ?? '')) return <Navigate to={quickWorkspacePath(session, runId)} replace />;
  return <DashboardLayout><div className="p-6 space-y-4 h-full overflow-y-auto">
    <h1 className="text-xl font-bold">{session.fileName} — {action}</h1>
    <p className="text-sm">Local presentation session {session.analysisId}. Session saves and versions do not save, overwrite or delete canonical Dataset/Run/Result records.</p>
    <nav className="flex gap-4 text-primary"><Link to={quickWorkspacePath(session, runId)}>Open Workspace</Link>{['save', 'attach', 'export', 'versions'].map(item => <Link key={item} to={`/analysis/session/${session.analysisId}/${item}${runQuery}`}>{item}</Link>)}</nav>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {busy && <p role="status">Action in progress…</p>}
    <fieldset disabled={busy} className="space-y-4">
    {action === 'save' && <Card className="p-5 space-y-3"><h2>Save local session</h2>
      <button onClick={() => void perform(() => saveCurrentAnalysisVersion(session.analysisId), 'Local session version saved.')}>Save current session</button>{' '}
      <button onClick={() => void perform(() => saveCurrentAnalysisVersion(session.analysisId, 'Saved as local presentation version'), 'New local session version saved.')}>Save as new version</button>{' '}
      <button onClick={() => void perform(() => saveAnalysisSession({ ...session, status: 'draft' }), 'Local draft saved.')}>Preserve as draft</button>
    </Card>}
    {action === 'attach' && (server ? <Card className="p-5 space-y-3"><h2>Attach local session to source project</h2>
      <p>The server dataset already belongs to its authorized project. This action records that association on this local session; it does not move the dataset or create independent EvidenceObjects.</p>
      <button onClick={() => void perform(async () => {
        if (!session.uploadedRunId) throw new Error('No server dataset is linked to this local session. Import the actual source into an authorized project first.');
        const dataset = await getAuthorizedServerDataset(session.uploadedRunId);
        const project = context?.projects.find(item => item.id === dataset.projectId);
        if (!project) throw new Error('The source project is unavailable in the current authorized catalog.');
        if (recordNamespace() !== namespace) throw new Error('Account or organization changed during attachment.');
        return updateSessionProject(session.analysisId, project.id, project.title);
      }, 'Local session linked to its authorized source project.')}>Attach to source project</button>
    </Card> : <AttachProjectPanel session={session} onAction={perform} />)}
    {action === 'export' && <Card className="p-5 space-y-3"><h2>{server ? 'Authoritative source and Result CSV' : 'Demo session CSV'}</h2>
      <p>{server ? `Exports recover the authorized source and ${runId ? `selected Run ${runId}` : 'latest saved Result'}. No processing is rerun.` : 'Demo exports may contain intentionally seeded scientific examples.'}</p>
      {(['raw', 'features', 'summary'] as const).map(kind => <button className="mr-4" key={kind} onClick={() => void perform(() => downloadQuickSessionCsv(session, kind, runId), `${kind} CSV download requested.`)}>{kind} CSV</button>)}
    </Card>}
    {action === 'versions' && <Card className="p-5"><h2>Local presentation versions</h2><p>Restoring a version changes local presentation fields only. Historical canonical Results remain unchanged.</p>
      {!session.versions.length && <p>No local versions saved.</p>}
      {session.versions.map(version => <div className="border-t py-3" key={version.versionId}><p>{version.versionLabel} · {version.timestamp} · {version.note}</p>
        <button onClick={() => void perform(() => restoreAnalysisVersion(session.analysisId, version.versionId), 'Local presentation version restored; canonical science unchanged.')}>Restore local version</button>
      </div>)}
    </Card>}
    </fieldset>
  </div></DashboardLayout>;
}

export function ProjectEvidenceRegistry() {
  const { projectId } = useParams<{ projectId: string }>();
  return import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server'
    ? <ServerProjectRecords projectId={projectId} evidence /> : <DemoProjectEvidenceRegistry key={projectId ?? ''} />;
}

export function projectEvidenceSourcePath(entry: ProjectEvidenceEntry | undefined, projectId: string | undefined, sessions: AnalysisSession[]): string | null {
  if (!entry || !projectId || entry.projectId !== projectId) return null;
  if (entry.sourceAnalysisId === `registry-${projectId}-${entry.technique}`) {
    return `/workspace/${entry.technique}?project=${encodeURIComponent(projectId)}`;
  }
  const session = sessions.find(item => item.analysisId === entry.sourceAnalysisId);
  return session && normalizeRegistryProjectId(session.projectId) === projectId && session.technique === entry.technique
    ? `/analysis/session/${encodeURIComponent(session.analysisId)}` : null;
}

/** Read the explicitly recorded run link. Session status/features alone are not a saved Result. */
export function projectEvidenceProcessingRun(entry: ProjectEvidenceEntry, sessions: AnalysisSession[], runs: ProcessingRun[]) {
  const session = sessions.find(item => item.analysisId === entry.sourceAnalysisId);
  if (!session?.uploadedRunId || normalizeRegistryProjectId(session.projectId) !== entry.projectId || session.technique !== entry.technique) return null;
  const ids = session.processingLog.filter(line => line.startsWith('[processing-run] ')).map(line => line.slice('[processing-run] '.length));
  return [...ids].reverse().map(id => runs.find(run => run.id === id && run.datasetId === session.uploadedRunId
    && run.projectId === entry.projectId && run.technique.toLowerCase() === entry.technique)).find(Boolean) ?? null;
}

function DemoProjectEvidenceRegistry() {
  const { projectId } = useParams<{ projectId: string }>();
  const [sourceNotice, setSourceNotice] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [expandedEvidenceId, setExpandedEvidenceId] = React.useState<string | null>(null);
  const entries = getProjectEvidenceEntries(projectId);
  const sessions = getAnalysisSessions();
  const normalizedProjectId = normalizeRegistryProjectId(projectId) ?? projectId;
  const registryProject = demoProjectRegistry.find(project => project.id === normalizedProjectId);
  const projectName = registryProject?.title || PROJECT_OPTIONS.find(project => project.id === normalizedProjectId)?.name
    || sessions.find(session => session.projectId === normalizedProjectId)?.projectName || 'Project not found';
  let runs: ProcessingRun[] = [];
  let runCatalogUnavailable = false;
  try { runs = getProcessingRuns(undefined, { strict: true }); } catch { runCatalogUnavailable = true; }
  const linkedPath = entries.map(entry => projectEvidenceSourcePath(entry, normalizedProjectId, sessions)).find(Boolean);
  const visibleEntries = entries.filter(entry => `${entry.fileName} ${techniqueLabel(entry.technique)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const guardSessionNavigation: React.MouseEventHandler<HTMLAnchorElement> = event => {
    const match = new URL(event.currentTarget.href).pathname.match(/^\/analysis\/session\/([^/]+)/);
    if (!match) return;
    try {
      const sourceId = decodeURIComponent(match[1]);
      const entry = entries.find(item => item.sourceAnalysisId === sourceId);
      if (projectEvidenceSourcePath(entry, normalizedProjectId, getAnalysisSessions())) return;
    } catch { /* A missing/corrupt catalog cannot authorize navigation. */ }
    event.preventDefault();
    setSourceNotice("This analysis isn't available for this project. Choose another analysis or reload the registry.");
  };
  const recordStatus = (entry: ProjectEvidenceEntry) => ({
    saved: 'Source saved', 'needs-review': 'Review needed', completed: 'Session completed',
    draft: 'Draft source', processing: 'Processing', error: 'Processing failed',
  }[entry.status]);
  return <DashboardLayout>
    <div className="h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-7xl space-y-5 px-5 pb-8 pt-5 md:px-8 md:pt-6">
        <Link to="/dashboard" className="inline-flex items-center gap-1.5 rounded text-xs text-text-muted hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><ArrowLeft size={13} />Dashboard</Link>
        <header>
          <div className="flex items-center gap-4"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-soft/70 text-primary"><FolderKanban size={23} strokeWidth={1.5} /></span><h1 className="min-w-0 break-words text-[28px] font-semibold leading-tight tracking-tight">{projectName}</h1></div>
          <p className="mb-4 mt-3 text-xs leading-relaxed text-amber-800">Demo sources. Saved records and processing do not establish scientific validation or reviewer approval.</p>
          <ProjectNavigation projectId={normalizedProjectId ?? ''} evidenceProjectId={projectId} supported={Boolean(registryProject)} current="evidence" analysisPath={linkedPath} onNavigate={guardSessionNavigation} />
        </header>
        {(sourceNotice || entries.some(entry => !projectEvidenceSourcePath(entry, normalizedProjectId, sessions))) && <p role="alert" className="text-sm text-amber-800">{sourceNotice || "Some analyses aren't available for this project. Choose an available analysis."}</p>}
        {runCatalogUnavailable && <p role="alert" className="text-sm text-amber-800">Saved processing records are unavailable. Open analysis to inspect the source before using its results.</p>}
        <section aria-labelledby="evidence-heading" className="overflow-hidden rounded-xl border border-border bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="flex items-baseline gap-3"><h2 id="evidence-heading" className="text-base font-semibold tracking-tight">Evidence registry</h2><span className="text-xs text-text-muted">{visibleEntries.length} {visibleEntries.length === 1 ? 'source' : 'sources'}</span></div>
            <label className="relative w-full sm:w-64"><span className="sr-only">Find a dataset</span><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" /><input type="text" value={query} onChange={event => { setQuery(event.target.value); setExpandedEvidenceId(null); }} placeholder="Find a dataset or technique…" className="h-9 w-full rounded-md border border-border bg-soft pl-8 pr-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" /></label>
          </div>
          <div role="region" aria-label="Evidence records" tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
            <table className="w-full min-w-[620px] table-fixed text-left text-[13px]">
              <thead className="border-b border-border bg-surface text-[11px] text-text-muted"><tr>
                <th className="w-[11%] px-4 py-2.5 font-medium">Technique</th><th className="w-[40%] px-4 py-2.5 font-medium">Dataset / source</th><th className="w-[25%] px-4 py-2.5 font-medium">Record status</th><th className="px-4 py-2.5 font-medium">Action</th>
              </tr></thead>
              <tbody className="divide-y divide-border">{visibleEntries.map(entry => {
                const destination = projectEvidenceSourcePath(entry, normalizedProjectId, sessions);
                const run = projectEvidenceProcessingRun(entry, sessions, runs);
                const bundled = entry.sourceAnalysisId === `registry-${entry.projectId}-${entry.technique}`;
                const expanded = expandedEvidenceId === entry.evidenceId;
                const detailsId = `source-details-${encodeURIComponent(entry.evidenceId)}`;
                return <React.Fragment key={entry.evidenceId}><tr className={cn('transition-colors hover:bg-blue-soft/40 focus-within:bg-blue-soft/40', expanded && 'bg-blue-soft/40')}>
                  <td className="px-4 py-2.5 align-top"><span className="inline-flex min-w-10 justify-center rounded border border-primary/15 bg-blue-soft/60 px-1.5 py-1 text-[11px] font-semibold text-primary">{techniqueLabel(entry.technique)}</span></td>
                  <td className="px-4 py-2.5"><p className="break-words font-semibold text-text-main">{entry.fileName}</p>
                    <button type="button" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpandedEvidenceId(expanded ? null : entry.evidenceId)} className="mt-0.5 inline-flex min-h-7 items-center gap-1 rounded text-[11px] text-text-muted hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><ChevronDown size={12} className={expanded ? 'rotate-180' : ''} />Details</button>
                  </td>
                  <td className="px-4 py-2.5 text-xs"><p className={cn('flex items-start gap-1.5 font-medium', !destination || entry.status === 'needs-review' || entry.status === 'error' ? 'text-amber-800' : 'text-text-main')}><span aria-hidden="true" className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', !destination || entry.status === 'needs-review' || entry.status === 'error' ? 'bg-amber-500' : 'bg-slate-400')} />{destination ? recordStatus(entry) : 'Source unavailable'}</p>
                    {destination && <p className="mt-1 pl-3 text-[11px] text-text-muted">{bundled ? 'Demo example' : runCatalogUnavailable ? 'Result unavailable' : run ? 'Saved processing run' : 'Result not verified'}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-xs">{destination ? <Link to={destination} onClick={guardSessionNavigation} className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-primary/25 bg-white px-2.5 font-semibold text-primary transition-colors hover:border-primary hover:bg-blue-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Open analysis <ArrowRight size={12} /></Link>
                    : <Button type="button" size="sm" variant="outline" disabled aria-label="Open analysis (unavailable)" className="text-xs text-text-muted">Unavailable</Button>}</td>
                </tr>
                {expanded && <tr className="bg-blue-soft/20"><td colSpan={4} className="px-4 py-4">
                  <div id={detailsId} role="region" aria-label={`Details for ${entry.fileName}`} className="rounded-md border border-border bg-white p-4">
                    <dl className="grid gap-x-6 gap-y-3 break-words text-xs sm:grid-cols-3 [&_dt]:mb-1 [&_dt]:text-[11px] [&_dt]:text-text-muted">
                      <div><dt>Source</dt><dd>{entry.source}</dd></div><div><dt>Added</dt><dd>{entry.attachedAt}</dd></div><div><dt>Owner</dt><dd>{entry.owner}</dd></div>
                      <div><dt>Analysis ID</dt><dd className="break-all">{entry.sourceAnalysisId}</dd></div><div className="sm:col-span-2"><dt>Interpretation</dt><dd>{entry.interpretationSummary}</dd></div>
                      {run && <><div><dt>Processing run</dt><dd className="break-all">{run.id}</dd></div><div><dt>Recorded parameters</dt><dd className="break-words">{JSON.stringify(run.parameters)}</dd></div><div><dt>Algorithm version</dt><dd>{run.processingAlgorithmVersion || 'Not recorded'}</dd></div></>}
                    </dl>
                    {destination && !bundled && <Link to={`${destination}/export`} onClick={guardSessionNavigation} className="mt-3 inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-primary hover:bg-blue-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Export options</Link>}
                  </div>
                </td></tr>}
                </React.Fragment>;
              })}</tbody>
            </table>
            {visibleEntries.length === 0 && <div className="p-5 text-sm text-text-muted">{query ? <>No data sources match this search. <button type="button" onClick={() => setQuery('')} className="text-primary underline">Clear search</button></> : 'No data sources are listed for this project.'}</div>}
          </div>
        </section>
      </div>
    </div>
  </DashboardLayout>;
}
