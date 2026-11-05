import { xrdStagePresentation, type XrdStageState } from '../../utils/workspaceStageInteraction';
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Circle, Database, FileText, Layers, Play, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TechniqueWorkspaceConfig } from '../../data/techniqueWorkspaceContent';

export type PipelineStepState = 'done' | 'active' | 'pending' | 'optional';

interface DatasetRailState {
  fileName: string;
  sessionId: string;
  source: string;
  parseState: string;
  processingState: string;
  projectAttachment: string;
  lifecycleState: string;
  permissionState: string;
  saveState: string;
  nextIntent?: string | null;
}

export interface TechniqueEvidenceRailProps {
  config: TechniqueWorkspaceConfig;
  dataset: DatasetRailState;
  contextRows?: { label: string; value: React.ReactNode }[];
  extraMetadata?: { label: string; value: React.ReactNode }[];
  pipelineStates: Record<string, PipelineStepState>;
  xrdStages?: Record<string, XrdStageState>;
  autoMode: boolean;
  onToggleAutoMode: () => void;
  onSaveSession: () => void;
  attachProjectPath: string;
  agentPath: string;
  notebookPath: string;
  reportPath: string;
  exportPath: string;
  multiTechPath?: string;
  onStepClick?: (stepId: string) => void;
  selectedStepId?: string | null;
  datasetEditor?: React.ReactNode;
  onInspectSource?: () => void;
  collapsed?: boolean;
  onExpand?: () => void;
  onCollapse?: () => void;
}

function pipelineStateClass(state: PipelineStepState) {
  if (state === 'done') return 'text-emerald-700';
  if (state === 'active') return 'text-blue-700';
  if (state === 'optional') return 'text-slate-500';
  return 'text-amber-700';
}

function pipelineStateIcon(state: PipelineStepState) {
  if (state === 'done') return <CheckCircle2 size={12} className="text-emerald-600" />;
  if (state === 'active') return <Play size={12} className="text-blue-600" />;
  if (state === 'optional') return <Circle size={12} className="text-slate-400" />;
  return <AlertTriangle size={12} className="text-amber-600" />;
}

function formatStateLabel(state: PipelineStepState) {
  if (state === 'done') return 'done';
  if (state === 'active') return 'active';
  if (state === 'optional') return 'optional';
  return 'pending';
}

export function MetadataRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[68px_minmax(0,1fr)] gap-2 border-b border-border/60 py-1 last:border-b-0">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-[11px] font-semibold leading-relaxed text-text-main">{value}</dd>
    </div>
  );
}

function formatSourceLabel(source: string): string {
  switch (source) {
    case 'demo_preloaded':
    case 'preloaded_demo':
      return 'Preloaded demo dataset';
    case 'user_uploaded':
      return 'Local upload';
    case 'session_draft':
      return 'Session draft';
    default:
      return source;
  }
}

function DatasetTab({
  config,
  dataset,
  datasetEditor,
  contextRows,
  extraMetadata,
  onInspectSource,
}: Pick<TechniqueEvidenceRailProps, 'config' | 'dataset' | 'datasetEditor' | 'contextRows' | 'extraMetadata' | 'onInspectSource'>) {
  return (
    <div className="space-y-3">
      <div className="rounded border border-border bg-background p-2">
        <div className="flex items-start gap-2">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
            <Database size={13} />
          </span>
          <div className="min-w-0">
            <p className={config.id === 'xrd' ? 'text-xs font-medium text-text-muted' : 'text-[10px] font-bold uppercase tracking-wider text-text-muted'}>Dataset</p>
            <p className="mt-0.5 break-words text-xs font-semibold leading-snug text-text-main">
              {dataset.fileName}
            </p>
          </div>
        </div>
      </div>

      {config.id === 'xrd' ? <><dl aria-label="Spectrum information" className="space-y-2 text-xs">{extraMetadata?.map(row => <div key={row.label} className="grid grid-cols-[62px_minmax(0,1fr)] gap-2"><dt className="text-text-muted">{row.label}</dt><dd className="min-w-0 break-words">{row.value}</dd></div>)}</dl><button type="button" onClick={onInspectSource} className="min-h-8 text-xs font-medium text-primary underline focus-visible:outline focus-visible:outline-primary">Edit sample and range</button></> : <dl className="rounded border border-border bg-background px-2">
        <MetadataRow label="Project" value={dataset.projectAttachment} />
        <MetadataRow label="Technique" value={config.label} />
        <MetadataRow label="Source" value={formatSourceLabel(dataset.source)} />
        {dataset.processingState ? (
          <MetadataRow label="Processing" value={dataset.processingState} />
        ) : null}
      </dl>}

      {config.id !== 'xrd' && (datasetEditor ? (
        <div className="pt-2">
          {datasetEditor}
        </div>
      ) : contextRows && contextRows.length > 0 ? (
        <div className="space-y-1 pt-1">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-primary">Dataset context</p>
          <dl className="rounded border border-border bg-background px-2">
            {contextRows.map((row, idx) => (
              <MetadataRow key={`${row.label}-${idx}`} label={row.label} value={row.value} />
            ))}
          </dl>
        </div>
      ) : null)}
    </div>
  );
}

function ProcessingPipelineTab({
  config,
  pipelineStates,
  xrdStages,
  autoMode,
  onToggleAutoMode,
  onSaveSession,
  attachProjectPath,
  agentPath,
  notebookPath,
  reportPath,
  exportPath,
  multiTechPath,
  onStepClick,
  selectedStepId,
}: Pick<
  TechniqueEvidenceRailProps,
  | 'config'
  | 'pipelineStates'
  | 'xrdStages'
  | 'autoMode'
  | 'onToggleAutoMode'
  | 'onSaveSession'
  | 'attachProjectPath'
  | 'agentPath'
  | 'notebookPath'
  | 'reportPath'
  | 'exportPath'
  | 'multiTechPath'
  | 'onStepClick'
  | 'selectedStepId'
>) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className={config.id === 'xrd' ? 'text-sm font-semibold text-primary' : 'text-[10px] font-bold uppercase tracking-wider text-primary'}>Processing pipeline</p>
        {config.id !== 'xrd' && <button
          type="button"
          role="switch"
          aria-checked={autoMode}
          onClick={onToggleAutoMode}
          className={`inline-flex h-5 items-center rounded-full px-1 text-[9px] font-bold transition-colors ${
            autoMode ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
          }`}
        >
          {autoMode ? 'Auto' : 'Manual'}
        </button>}
      </div>


      <div className="overflow-hidden rounded border border-border bg-background">
        {config.pipeline.map((step, index) => {
          const state = pipelineStates[step.id] ?? 'pending';
          const isSelected = selectedStepId === step.id;
          const presentation = config.id === 'xrd' ? xrdStages?.[step.id] ?? xrdStagePresentation(step.id) : null;
          return (
            <div
              key={step.id}
              title={config.id === 'xrd' ? `${step.summary}. Independent stage output: not recorded.` : step.summary}
              onClick={() => onStepClick?.(step.id)}
              role={config.id === 'xrd' ? 'button' : undefined}
              tabIndex={config.id === 'xrd' ? 0 : undefined}
              aria-pressed={config.id === 'xrd' ? isSelected : undefined}
              onKeyDown={config.id === 'xrd' ? event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onStepClick?.(step.id); }
              } : undefined}
              className={`flex items-center ${config.id === 'xrd' ? 'min-h-10 gap-2 px-2 transition-colors' : 'gap-2 px-2 transition-all duration-200'} border-b border-border/60 py-2 last:border-b-0 cursor-pointer focus-visible:outline focus-visible:outline-primary ${
                isSelected
                  ? config.id === 'xrd' ? 'bg-primary/10 border-l-2 border-l-primary font-semibold' : 'bg-primary/10 border-l-4 border-l-primary pl-1.5 font-bold'
                  : 'hover:bg-surface-hover/75'
              }`}
            >
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-colors ${
                isSelected ? 'bg-primary text-white' : 'bg-slate-100 text-slate-700'
              }`}>
                {index + 1}
              </span>
              <span className={`min-w-0 flex-1 ${config.id === 'xrd' ? 'text-xs' : 'text-[11px]'} font-semibold text-text-main ${config.id === 'xrd' ? 'break-words' : 'truncate'}`}>{step.label}</span>
              <span className={`shrink-0 ${config.id === 'xrd' ? 'text-xs max-w-[72px] text-right' : 'text-[10px]'} font-medium ${presentation ? presentation.tone === 'processed' ? 'text-emerald-700' : presentation.tone === 'configured' ? 'text-blue-700' : 'text-text-muted' : pipelineStateClass(state)}`}>
                {presentation?.label ?? formatStateLabel(state)}
                {xrdStages?.[step.id]?.configuration === 'changed' ? <span className="block text-text-muted">Draft changed</span>
                  : xrdStages?.[step.id]?.dependency === 'draft_changed' ? <span className="block text-text-muted">Upstream draft changed</span> : null}
              </span>
              {!presentation && pipelineStateIcon(state)}
            </div>
          );
        })}
      </div>

      {(config.id !== 'xrd' || agentPath) && <details className="group pt-1" open>
        <summary className={`flex h-8 cursor-pointer list-none items-center justify-between rounded border border-border bg-background px-2.5 ${config.id === 'xrd' ? 'text-xs' : 'text-[11px]'} font-semibold text-text-main transition-colors hover:bg-surface-hover [&::-webkit-details-marker]:hidden`}>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles size={13} className="text-primary" />
            {config.id === 'xrd' ? 'Project tools' : 'Send this evidence to'}
          </span>
          <ChevronDown size={13} className="text-text-muted transition-transform group-open:rotate-180" />
        </summary>

        <div className="mt-1.5 space-y-1 rounded border border-border bg-background p-1.5">
          <Link
            to={agentPath}
            className={`flex w-full items-center justify-between rounded px-2 font-medium transition-colors ${config.id === 'xrd' ? 'h-8 text-xs text-text-main hover:bg-surface-hover hover:text-primary' : 'h-7 bg-primary text-[10px] text-white hover:bg-primary/90'}`}
          >
            <span>{config.id === 'xrd' ? 'Agent workspace' : 'Send to Agent'}</span><Sparkles size={12} />
          </Link>
          {notebookPath && (
            <Link
              to={notebookPath}
              className={`flex w-full items-center justify-between rounded px-2 font-medium transition-colors ${config.id === 'xrd' ? 'h-8 text-xs text-text-main hover:bg-surface-hover hover:text-primary' : 'h-7 text-[10px] text-emerald-700 hover:bg-emerald-50'}`}
            >
              <span>Open Notebook</span><FileText size={12} />
            </Link>
          )}
          {reportPath && (
            <Link
              to={reportPath}
              className={`flex w-full items-center justify-between rounded px-2 font-medium transition-colors ${config.id === 'xrd' ? 'h-8 text-xs text-text-main hover:bg-surface-hover hover:text-primary' : 'h-7 text-[10px] text-amber-700 hover:bg-amber-50'}`}
            >
              <span>Open Report</span><FileText size={12} />
            </Link>
          )}
          {multiTechPath && config.id !== 'xrd' && (
            <Link
              to={multiTechPath}
              className="flex h-7 w-full items-center justify-between rounded px-2 text-[10px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-50"
            >
              <span>Add to Cross-Tech</span><Layers size={12} />
            </Link>
          )}
        </div>
      </details>}
    </div>
  );
}

export function TechniqueEvidenceRail(props: TechniqueEvidenceRailProps) {
  const [activeTab, setActiveTab] = useState<'dataset' | 'pipeline'>(props.config.id === 'xrd' ? 'pipeline' : 'dataset');
  const [compactDrawerOpen, setCompactDrawerOpen] = useState(false);
  const drawerButton = useRef<HTMLButtonElement>(null);
  const closeDrawer = () => { setCompactDrawerOpen(false); drawerButton.current?.focus(); };
  useEffect(() => {
    if (!compactDrawerOpen) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); closeDrawer(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [compactDrawerOpen]);
  const inspect = (action: () => void) => {
    action(); setCompactDrawerOpen(false);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-label="Workspace inspector"]')?.focus());
  };


  if (props.collapsed) {
    return (
      <aside className="flex w-11 shrink-0 flex-col items-center border-r border-border bg-surface py-3">
        <button
          type="button"
          onClick={props.onExpand}
          className="tip flex h-8 w-8 items-center justify-center rounded-[5px] border border-border bg-white text-[11px] font-bold text-text-muted transition-colors hover:border-primary/40 hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Expand dataset and pipeline panel"
          data-tip="Expand dataset and pipeline"
        >
          <Layers size={14} />
        </button>
      </aside>
    );
  }

  return (
    <aside className={compactDrawerOpen
      ? `workspace-left-rail  fixed inset-y-0 left-0 z-50 flex w-[300px] flex-col overflow-hidden border-r border-border bg-surface shadow-lg`
      : `workspace-left-rail  flex w-[224px] shrink-0 flex-col overflow-hidden border-r border-border bg-surface max-[1099px]:w-11`}>
      <button
        type="button"
        ref={drawerButton}
        onClick={() => setCompactDrawerOpen(true)}
        className="tip hidden h-8 w-8 self-center rounded-[5px] border border-border bg-white text-text-muted transition-colors hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary max-[1099px]:inline-flex max-[1099px]:items-center max-[1099px]:justify-center max-[1099px]:mt-3"
        aria-label="Open dataset and pipeline drawer"
        data-tip="Open dataset and pipeline"
      >
        <Layers size={14} />
      </button>
      <div className={`grid shrink-0 grid-cols-[1fr_1fr_28px] gap-1 border-b border-border p-2 ${compactDrawerOpen ? '' : 'max-[1099px]:hidden'}`}>
        <button
          type="button"
          onClick={() => setActiveTab('dataset')}
          className={`h-8 rounded ${props.config.id === 'xrd' ? 'text-xs font-medium' : 'text-[10px] font-bold uppercase tracking-wide'} transition-colors ${
            activeTab === 'dataset' ? 'bg-primary text-white' : 'bg-background text-text-muted hover:bg-surface-hover hover:text-text-main'
          }`}
        >
          Dataset
        </button>
        <button
          type="button"
          aria-label="Processing pipeline"
          onClick={() => setActiveTab('pipeline')}
          className={`h-8 rounded ${props.config.id === 'xrd' ? 'text-xs font-medium' : 'text-[10px] font-bold uppercase tracking-wide'} transition-colors ${
            activeTab === 'pipeline' ? 'bg-primary text-white' : 'bg-background text-text-muted hover:bg-surface-hover hover:text-text-main'
          }`}
        >
          {props.config.id === 'xrd' ? 'Pipeline' : 'Processing pipeline'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (compactDrawerOpen) closeDrawer();
            else props.onCollapse?.();
          }}
          className="tip inline-flex h-8 items-center justify-center rounded-[5px] text-text-muted transition-colors hover:bg-blue-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Collapse dataset and pipeline panel"
          data-tip="Collapse panel"
        >
          <Layers size={13} />
        </button>
      </div>

      <div className={`panelScroll min-h-0 flex-1 overflow-y-auto px-3 py-3 ${compactDrawerOpen ? '' : 'max-[1099px]:hidden'}`}>
        {props.config.id === 'xrd' && activeTab === 'pipeline' && <div className="mb-3 space-y-1 text-xs leading-4"><p className="break-words text-text-muted">{props.dataset.projectAttachment}</p><p className="break-words font-semibold text-text-main">{props.dataset.fileName}</p></div>}
        {activeTab === 'dataset' ? <DatasetTab {...props} onInspectSource={props.onInspectSource ? () => inspect(props.onInspectSource!) : undefined}/> : <ProcessingPipelineTab {...props} onStepClick={props.config.id === 'xrd' ? id => inspect(() => props.onStepClick?.(id)) : props.onStepClick}/>}
      </div>
    </aside>
  );
}
