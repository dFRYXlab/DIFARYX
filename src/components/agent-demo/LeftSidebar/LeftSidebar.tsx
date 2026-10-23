import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { DemoDataset, DemoProject } from '../../../data/demoProjects';
import { objectivesForTechnique } from '../investigationModel';
import { FtirParameters } from '../FtirParameters';
import { RamanParameters } from '../RamanParameters';
import type { RamanInvestigationParams } from '../../../services/ramanInvestigation';
import type { FtirInvestigationParams } from '../../../services/ftirInvestigation';
import { XpsSurveyParameters } from '../XpsSurveyParameters';
import type { XpsSurveyParams } from '../../../services/xpsSurveyInvestigation';

export interface AgentContextOption {
  id: string;
  label: string;
}

export interface AgentDatasetOption {
  id: string;
  label: string;
}

export type AgentTechniqueId = 'XRD' | 'XPS' | 'FTIR' | 'Raman';

const agentTechniques: AgentTechniqueId[] = ['XRD', 'XPS', 'FTIR', 'Raman'];

export function agentDatasetLabel(dataset: DemoDataset): string {
  const canonicalLabels: Record<string, string> = {
    'xrd-cufe2o4-clean': 'CuFe₂O₄ clean reference',
    'xrd-cufe2o4-fe2o3-impurity': 'CuFe₂O₄ + Fe₂O₃ impurity',
    'xrd-amorphous-dominant': 'Amorphous dominant',
    'xrd-nife2o4-control': 'NiFe₂O₄ control',
    'xrd-cofe2o4-control': 'CoFe₂O₄ control',
    'xrd-cufe2o4-sba15-demo': 'CuFe₂O₄/SBA-15',
  };
  const name = canonicalLabels[dataset.id] ?? dataset.sampleName ?? dataset.fileName;
  return `${name} · ${dataset.fileName} [${dataset.id}]`;
}

export function agentDatasetMeta(dataset: DemoDataset): string {
  return `${dataset.fileName} · ${dataset.dataPoints.length} points`;
}

interface LeftSidebarProps {
  ramanParameters?: RamanInvestigationParams;
  onRamanParametersChange?: (value: RamanInvestigationParams) => void;
  ftirParameters?: FtirInvestigationParams;
  onFtirParametersChange?: (value: FtirInvestigationParams) => void;
  xpsParameters?: XpsSurveyParams;
  onXpsParametersChange?: (value: XpsSurveyParams) => void;
  eligibilityMessage?: string;
  currentDataset: DemoDataset | null;
  sampleIdentity?: string;
  currentProject: Pick<DemoProject, 'id' | 'name' | 'objective'>;
  contextValue?: string;
  contextOptions?: AgentContextOption[];
  objective?: string;
  technique?: AgentTechniqueId;
  datasetOptions?: AgentDatasetOption[];
  hasLinkedSource?: boolean;
  disabled?: boolean;
  canRun?: boolean;
  running?: boolean;
  bundleLabel?: string;
  missingTechniques?: string[];
  onContextChange?: (value: string) => void;
  onObjectiveChange?: (value: string) => void;
  onTechniqueChange?: (value: AgentTechniqueId) => void;
  onDatasetChange?: (value: string) => void;
  onRunInvestigation?: () => void;
  techniqueWorkspacePath?: string;
  onAddData?: () => void;
  onAddEvidence?: () => void;
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="mb-1.5 block text-[10px] font-semibold text-slate-500">{children}</span>;
}

function SelectField(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className="h-9 w-full appearance-none rounded-md border border-slate-300 bg-white px-2.5 pr-8 text-[11px] font-semibold text-slate-800 outline-none transition-colors hover:border-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
      />
      <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
    </div>
  );
}

export function LeftSidebar({
  ramanParameters = {},
  onRamanParametersChange,
  ftirParameters = {},
  onFtirParametersChange,
  xpsParameters = {},
  onXpsParametersChange,
  eligibilityMessage,
  currentDataset,
  sampleIdentity,
  currentProject,
  contextValue = '',
  contextOptions = [],
  objective = '',
  technique = 'XRD',
  datasetOptions = [],
  hasLinkedSource = true,
  disabled = false,
  canRun = false,
  running = false,
  bundleLabel,
  missingTechniques = [],
  onContextChange,
  onObjectiveChange,
  onTechniqueChange,
  onDatasetChange,
  onRunInvestigation,
  techniqueWorkspacePath,
  onAddData,
  onAddEvidence,
}: LeftSidebarProps) {
  void bundleLabel;
  void missingTechniques;
  const safeContextOptions = contextOptions.length > 0
    ? contextOptions
    : [{ id: currentProject?.id ?? 'default', label: currentProject?.name ?? 'Project context' }];
  const safeDatasetOptions = datasetOptions.length > 0
    ? datasetOptions
    : currentDataset
      ? [{ id: currentDataset.id, label: agentDatasetLabel(currentDataset) }]
      : [];
  const objectiveOptions = objectivesForTechnique(technique);
  const safeObjective = ['XPS', 'FTIR', 'Raman'].includes(technique) ? objectiveOptions[0].rawInput : objective || currentProject?.objective || '';
  const objectiveHelper = ['XPS', 'FTIR', 'Raman'].includes(technique) ? objectiveOptions[0].purpose : objectiveOptions.find((option) => option.rawInput === safeObjective)?.id === 'UNEXPLAINED_PEAK_INVESTIGATION'
    ? 'Investigate residual or unmatched reflections.'
    : 'Find the leading crystalline phase candidate.';
  const [collapsed, setCollapsed] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const previousCollapsed = useRef(collapsed);
  useEffect(() => {
    if (previousCollapsed.current !== collapsed) toggleRef.current?.focus();
    previousCollapsed.current = collapsed;
  }, [collapsed]);

  if (collapsed) {
    return (
      <aside className="agent-context-closed flex w-11 shrink-0 flex-col items-center border-r border-slate-200 bg-white py-3">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          ref={toggleRef}
          aria-expanded={false}
          aria-label="Expand investigation context"
          className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <PanelLeftOpen size={16} />
        </button>
        <div className="mt-4 rotate-180 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 [writing-mode:vertical-rl]">
          Investigation context
        </div>
      </aside>
    );
  }

  return (
    <aside className="agent-context-panel flex w-[200px] 2xl:w-[220px] shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white">
      <div className="flex h-11 items-center justify-between border-b border-slate-200 px-3">
        <div className="text-xs font-semibold text-slate-950">Investigation context</div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          ref={toggleRef}
          aria-expanded={true}
          aria-label="Collapse investigation context"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <PanelLeftClose size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <section className="space-y-4 border-b border-slate-200 p-3.5">
          <div>
            <FieldLabel>Project</FieldLabel>
            <SelectField aria-label="Project" value={contextValue} disabled={disabled} onChange={(event) => onContextChange?.(event.target.value)}>
              {safeContextOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </SelectField>
            <p className="mt-1.5 truncate text-[10px] leading-4 text-slate-600" title={currentDataset?.sampleName}>
              {hasLinkedSource ? currentDataset?.sampleName : currentProject.name || 'No project'}
            </p>
            {hasLinkedSource && sampleIdentity && sampleIdentity !== currentDataset?.sampleName && (
              <p className="truncate text-[10px] leading-4 text-slate-500" title={sampleIdentity}>Sample ID: {sampleIdentity}</p>
            )}
          </div>

          <div>
            <FieldLabel>Objective</FieldLabel>
            <SelectField aria-label="Investigation objective" title={safeObjective} value={safeObjective} disabled={disabled} onChange={(event) => onObjectiveChange?.(event.target.value)}>
              {objectiveOptions.map((option) => <option key={option.id} value={option.rawInput}>{option.label}</option>)}
            </SelectField>
            <p className="mt-1.5 text-[10px] leading-4 text-slate-600">{objectiveHelper}</p>
          </div>

          <div>
            <FieldLabel>Technique</FieldLabel>
            <div className="grid grid-cols-4 overflow-hidden rounded-md border border-slate-300 bg-white" role="group" aria-label="Technique">
              {agentTechniques.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={technique === option}
                  disabled={disabled}
                  onClick={() => onTechniqueChange?.(option)}
                  className={`h-8 border-r border-slate-200 px-1 text-[9px] font-semibold last:border-r-0 disabled:cursor-not-allowed ${technique === option ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950'}`}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={event => { event.preventDefault(); onRunInvestigation?.(); }}>
            <FieldLabel>Data</FieldLabel>
            {hasLinkedSource && currentDataset ? (
              <>
                <SelectField aria-label={`${technique} data`} title={currentDataset.fileName} value={currentDataset.id} disabled={disabled || safeDatasetOptions.length < 2} onChange={(event) => onDatasetChange?.(event.target.value)}>
                  {safeDatasetOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </SelectField>
                <p className="mt-1.5 truncate text-[10px] text-slate-500" title={agentDatasetMeta(currentDataset)}>{agentDatasetMeta(currentDataset)}</p>
                <p className="mt-1.5 break-all text-[10px] leading-4 text-slate-600">Dataset ID: {currentDataset.id}</p>
                {currentDataset.canonicalResult ? <p className="mt-1.5 break-all text-[10px] leading-4 text-slate-600">Source processing run: {currentDataset.canonicalResult.runId}<br />Source Result: {currentDataset.canonicalResult.resultId}<br />Source validation: {currentDataset.canonicalResult.validationStatus}</p> : <p className="mt-1.5 text-[10px] leading-4 text-slate-600">Source preview only. No saved processing Result is selected for this investigation.</p>}
              </>
            ) : safeDatasetOptions.length > 0 ? (
              <SelectField aria-label={`${technique} data`} value="" disabled={disabled} onChange={(event) => onDatasetChange?.(event.target.value)}>
                <option value="">Choose data</option>
                {safeDatasetOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </SelectField>
            ) : (
              <p className="text-[10px] leading-4 text-slate-600">No {technique} data is linked to this project.</p>
            )}

            {technique === 'FTIR' && onFtirParametersChange && <FtirParameters value={ftirParameters} onChange={onFtirParametersChange} disabled={disabled} />}
            {technique === 'Raman' && onRamanParametersChange && <RamanParameters value={ramanParameters} onChange={onRamanParametersChange} disabled={disabled} />}
            {technique === 'XPS' && onXpsParametersChange && <XpsSurveyParameters value={xpsParameters} onChange={onXpsParametersChange} disabled={disabled} />}
            {eligibilityMessage && <p role="status" className="mt-2 text-[10px] leading-4 text-slate-700">{eligibilityMessage}</p>}
            {technique === 'Raman' && !canRun && hasLinkedSource && techniqueWorkspacePath && <Link className="mt-2 inline-flex text-[11px] text-blue-700 underline underline-offset-4" to={techniqueWorkspacePath}>Open Raman analysis <ChevronRight size={12} /></Link>}
            {['XRD', 'XPS', 'FTIR', 'Raman'].includes(technique) ? (
              <button
                type="submit"
                disabled={disabled || !canRun}
                className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-md bg-blue-600 px-3 text-[11px] font-semibold text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                {running ? 'Running investigation…' : 'Run investigation'}
              </button>
            ) : (
              <>
                <p className="mt-3 text-[10px] leading-4 text-slate-600">Agent investigation not yet available for {technique}.</p>
                {hasLinkedSource && techniqueWorkspacePath ? (
                  <Link
                    to={techniqueWorkspacePath}
                    className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1 rounded-md bg-blue-600 px-3 text-[11px] font-semibold text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-200"
                  >
                    Open {technique} analysis <ChevronRight size={12} />
                  </Link>
                ) : (
                  <span className="mt-2 inline-flex h-9 w-full cursor-not-allowed items-center justify-center rounded-md bg-slate-200 px-3 text-[11px] font-semibold text-slate-500">
                    Open {technique} analysis
                  </span>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onAddData ?? onAddEvidence}
              disabled={disabled}
              className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-blue-300 bg-white px-2 text-[10px] font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
            >
              <FilePlus2 size={13} /> Add data
            </button>
          </form>
        </section>

        <section className="p-3.5">
          <Link to={currentProject.id ? `/history?project=${encodeURIComponent(currentProject.id)}` : '/history'} className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 underline underline-offset-4">
            Project history <ChevronRight size={12} />
          </Link>
        </section>
      </div>
    </aside>
  );
}
