import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { LeftSidebar, agentDatasetLabel, type AgentTechniqueId } from '../components/agent-demo/LeftSidebar/LeftSidebar';
import { CenterColumn } from '../components/agent-demo/CenterColumn/CenterColumn';
import { RightPanel } from '../components/agent-demo/RightPanel/RightPanel';
import { createCanonicalRunBinding, isCanonicalRunCurrentForDraft, isCanonicalRunCurrentForSource, isSupportedAgentSource, assertAgentPersistenceAllowed, type CanonicalRunBinding } from '../components/agent-demo/agentRunFoundation';
import { datasetFromSource, datasetFromBinding, loadAgentDatasets, requestedAgentDataset, sourceFromDataset, syntheticAgentDatasets } from '../components/agent-demo/agentSourceContext';
import { agentObjectivePresentations, objectivesForTechnique, type ExecutionMilestone, type InvestigationSelection } from '../components/agent-demo/investigationModel';
import { demoProjects, getLocalExperiments, getProject, type DemoDataset } from '../data/demoProjects';
import { cachedServerProjects } from '../data/canonicalScientificCache';
import { XRD_DEMO_DATASETS, isDatasetCompatibleWithProject } from '../data/xrdDemoDatasets';
import { getCanonicalAgentInvestigation, resolveAgentProjectLabel, saveCanonicalAgentInvestigationDurably } from '../data/agentInvestigationRepository';
import { saveAgentInvestigationNotebookEntryDurably } from '../data/agentInvestigationHandoffs';
import { AuthoredRecordDiscovery } from '../components/workspace/AuthoredRecordControls';
import { executeWorkspaceInvestigation } from '../services/agentExecutionDispatch';
import { assessFtirSource, FtirInvestigationExecutionError, recordedFtirParameterOverrides, isFtirParameterSelectionCurrent, type FtirInvestigationParams } from '../services/ftirInvestigation';
import { assessRamanSource, RamanInvestigationExecutionError, recordedRamanParameterOverrides, isRamanParameterSelectionCurrent, type RamanInvestigationParams } from '../services/ramanInvestigation';
import { assessXpsSurveySource, XpsSurveyExecutionError, recordedXpsParameterOverrides, isXpsParameterSelectionCurrent, type XpsSurveyParams } from '../services/xpsSurveyInvestigation';
import type { AgentExecutionState, AgentRunSession, ToolExecutionRecord } from '../types/canonicalScientificRun';
import '../components/agent-demo/investigation.css';

const agentTechniqueIds: AgentTechniqueId[] = ['XRD', 'XPS', 'FTIR', 'Raman'];
const syntheticDatasetIds = new Set(XRD_DEMO_DATASETS.map((dataset) => dataset.id));

export function areAgentParametersCurrent(session: AgentRunSession, selected: { xps: XpsSurveyParams; ftir: FtirInvestigationParams; raman?: RamanInvestigationParams }): boolean {
  if (session.executionKind === 'raman_peaks') return isRamanParameterSelectionCurrent(session, selected.raman ?? {});
  if (session.executionKind === 'xps_survey') return isXpsParameterSelectionCurrent(session, selected.xps);
  if (session.executionKind === 'ftir_bands') return isFtirParameterSelectionCurrent(session, selected.ftir);
  return true;
}

function agentTechnique(value: string | undefined): AgentTechniqueId {
  return agentTechniqueIds.includes(value as AgentTechniqueId) ? value as AgentTechniqueId : 'XRD';
}

export function agentDatasetsForContext(
  datasets: DemoDataset[],
  projectId: string,
  technique: AgentTechniqueId,
): DemoDataset[] {
  const unique = new Map<string, DemoDataset>();
  for (const dataset of datasets) {
    const isSynthetic = syntheticDatasetIds.has(dataset.id);
    const belongsToProject = projectId
      ? isSynthetic
        ? isDatasetCompatibleWithProject(dataset.id, projectId)
        : dataset.projectId === projectId
      : isSynthetic || !dataset.projectId;
    if (belongsToProject && dataset.technique === technique && !unique.has(dataset.id)) unique.set(dataset.id, dataset);
  }
  return [...unique.values()];
}

export function compatibleAgentDataset(
  dataset: DemoDataset | null,
  projectId: string,
  technique: AgentTechniqueId,
): DemoDataset | null {
  return dataset && agentDatasetsForContext([dataset], projectId, technique).length === 1 ? dataset : null;
}

export function techniqueWorkspacePath(technique: AgentTechniqueId, projectId: string, dataset?: DemoDataset | null, requestedRunId?: string | null): string {
  const params = new URLSearchParams();
  if (projectId) params.set('project', projectId);
  if (demoProjects.some(project => project.id === projectId)) params.set('mode', 'demo');
  if (dataset?.technique === technique) {
    params.set('dataset', dataset.id);
    if (dataset.canonicalResult) {
      params.set('mode', 'user');
      params.set('source', 'user_uploaded');
      params.set('upload', dataset.id);
      params.set('canonicalRun', dataset.canonicalResult.runId);
    } else if (requestedRunId) params.set('run', requestedRunId);
  }
  const query = params.toString();
  return `/workspace/${technique.toLowerCase()}${query ? `?${query}` : ''}`;
}

export default function AgentWorkspace() {
  const location = useLocation();
  const scope = new URLSearchParams(location.search).get('scope')?.toLowerCase();
  if (scope === 'fusion' || scope === 'multi') return <DashboardLayout><main className="agent-context-notice" role="status"><h1>Fusion Agent execution unavailable</h1><p>This Agent workspace supports XRD, eligible XPS Survey, source-gated FTIR bands and Raman peak screening. No Fusion investigation has run. Return to Cross-Tech to inspect the original evidence.</p></main></DashboardLayout>;
  return <DashboardLayout><AgentInvestigation key={location.search} search={location.search} /></DashboardLayout>;
}
function AgentInvestigation({ search }: { search: string }) {
  const navigate = useNavigate();
  const params = new URLSearchParams(search);
  const investigationId = params.get('investigation');
  const [stored] = useState(() => investigationId ? getCanonicalAgentInvestigation(investigationId) : null);
  const [projectId, setProjectId] = useState(stored?.projectId ?? params.get('project') ?? '');
  const [objective, setObjective] = useState(stored?.binding.submitted.objective ?? agentObjectivePresentations[0].rawInput);
  const [technique, setTechnique] = useState<AgentTechniqueId>(() => agentTechnique(stored?.binding.source.technique));
  const [dataset, setDataset] = useState<DemoDataset | null>(() => stored ? datasetFromBinding(stored.binding) : null);
  const [datasets, setDatasets] = useState<DemoDataset[]>([]);
  const [ftirParameters, setFtirParameters] = useState<FtirInvestigationParams>({});
  const [ramanParameters, setRamanParameters] = useState<RamanInvestigationParams>({});
  const [xpsParameters, setXpsParameters] = useState<XpsSurveyParams>({});
  const [completed, setCompleted] = useState<CanonicalRunBinding | null>(stored?.binding ?? null);
  const [reopened, setReopened] = useState(!!stored);
  const [executionState, setExecutionState] = useState<AgentExecutionState>(stored ? 'COMPLETED' : investigationId ? 'FAILED' : 'IDLE');
  const [milestones, setMilestones] = useState<ExecutionMilestone[]>([]);
  const [failedTools, setFailedTools] = useState<ToolExecutionRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState(investigationId && !stored ? 'Stored investigation unavailable. Invalid or legacy summary records cannot be reopened as canonical science.' : '');
  const [loading, setLoading] = useState(!investigationId);
  const [selection, setSelection] = useState<InvestigationSelection | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [persistenceState, setPersistenceState] = useState<'idle' | 'saving' | 'saved' | 'error'>(stored ? 'saved' : 'idle');
  const [persistenceMessage, setPersistenceMessage] = useState('');
  const alive = useRef(true);
  const executing = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let cancelled = false;
    const requestedId = requestedAgentDataset(new URLSearchParams(search));
    loadAgentDatasets(projectId, requestedId).then(items => {
      if (cancelled) return;
      setDatasets(items);
      if (!investigationId) {
        const requested = requestedId ? items.find(d => d.id === requestedId) : null;
        const requestedIsValid = requested && (!projectId || agentDatasetsForContext([requested], projectId, agentTechnique(requested.technique)).length === 1);
        const chosen = requestedId ? requestedIsValid ? requested : null : projectId ? agentDatasetsForContext(items, projectId, 'XRD')[0] ?? null : null;
        setDataset(chosen ?? null);
        if (chosen) { setTechnique(agentTechnique(chosen.technique)); if (['XPS', 'FTIR', 'Raman'].includes(chosen.technique)) setObjective(objectivesForTechnique(chosen.technique)[0].rawInput); }
        if (requestedId && !chosen) { setExecutionState('FAILED'); setErrorMessage('The exact source is unavailable or unsupported. Link its full-resolution dataset; no substitute graph has been selected.'); }
        if (chosen?.projectId && !projectId) setProjectId(chosen.projectId);
      }
      setLoading(false);
    }).catch(error => { if (!cancelled) { setLoading(false); setExecutionState('FAILED'); setErrorMessage(`Source intake unavailable: ${error instanceof Error ? error.message : String(error)}`); } });
    return () => { cancelled = true; };
  }, [search]);
  const source = dataset ? sourceFromDataset(dataset, projectId) : null;
  const draft = { projectId, sampleIdentity: source?.sampleIdentity ?? '', objective, datasetId: source?.datasetId ?? '', sourceLabel: source?.sourceLabel ?? '', technique: source?.technique ?? '' };
  const current = isCanonicalRunCurrentForDraft(completed, draft) && isCanonicalRunCurrentForSource(completed, source)
    && (!completed || areAgentParametersCurrent(completed.session, { xps: xpsParameters, ftir: ftirParameters, raman: ramanParameters }));
  const running = !['IDLE', 'COMPLETED', 'FAILED'].includes(executionState);
  const binding = current && !running && executionState !== 'FAILED' ? completed : null;
  const project = getProject(projectId);
  const projectLabel = stored?.projectId === projectId
    ? resolveAgentProjectLabel(stored.projectId, stored.projectLabel)
    : resolveAgentProjectLabel(projectId, project?.name ?? '');
  const projects = [...new Map([...(import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? cachedServerProjects() : demoProjects),
    ...getLocalExperiments().map(e => getProject(e.projectId)).filter(p => !!p)].map(p => [p.id, p])).values()];
  function changeDraft(change: () => void) {
    if (executing.current) return;
    change(); setSelection(null); setErrorMessage(''); setExecutionState('IDLE'); setMilestones([]); setFailedTools([]);
  }
  function select(value: InvestigationSelection) { setSelection(value); setInspectorOpen(true); }
  function addData() { navigate(`/workspace?action=upload&source=user_uploaded&next=agent${projectId ? `&project=${encodeURIComponent(projectId)}` : ''}`); }
  function restoreCompleted() {
    if (!completed) return;
    if (completed.session.executionKind === 'raman_peaks') setRamanParameters(recordedRamanParameterOverrides(completed.session));
    if (completed.session.executionKind === 'ftir_bands') setFtirParameters(recordedFtirParameterOverrides(completed.session));
    if (completed.session.executionKind === 'xps_survey') setXpsParameters(recordedXpsParameterOverrides(completed.session));
    setProjectId(completed.submitted.projectId); setObjective(completed.submitted.objective);
    setTechnique(agentTechnique(completed.source.technique)); setDataset(datasetFromBinding(completed)); setExecutionState('COMPLETED'); setErrorMessage(''); setSelection(null);
  }
  async function run() {
    if (executing.current || !dataset || !source || !canRun || !['XRD', 'XPS', 'FTIR', 'Raman'].includes(technique)) return;
    executing.current = true; setSelection(null); setMilestones([]); setFailedTools([]); setErrorMessage(''); setReopened(false);
    const submitted = { ...draft };
    const exactDataset = datasetFromSource(source);
    try {
      const requestSource = sourceFromDataset(exactDataset, submitted.projectId);
      const session = await executeWorkspaceInvestigation(technique === 'XRD'
        ? { technique, source: requestSource, objective, sampleName: dataset.sampleName }
        : technique === 'Raman' ? { technique, source: requestSource, objective, params: structuredClone(ramanParameters) }
        : technique === 'FTIR' ? { technique, source: requestSource, objective, params: structuredClone(ftirParameters) }
        : { technique: 'XPS', source: requestSource, objective, params: structuredClone(xpsParameters) }, {
        onStateChange: (state, detail) => { if (alive.current) { setExecutionState(state); setMilestones(previous => [...previous, { state, detail }]); } },
      });
      if (!alive.current) return;
      if (session.executionState !== 'COMPLETED') throw new Error(session.decision.verdict);
      setCompleted(createCanonicalRunBinding(session, submitted, exactDataset)); setExecutionState('COMPLETED');
      setPersistenceState('idle'); setPersistenceMessage('');
    } catch (error) { if (alive.current) { setExecutionState('FAILED'); setErrorMessage(error instanceof Error ? error.message : String(error)); if ((error instanceof XpsSurveyExecutionError || error instanceof FtirInvestigationExecutionError || error instanceof RamanInvestigationExecutionError)) setFailedTools(error.toolExecutions); } }
    finally { executing.current = false; }
  }
  async function save() {
    if (!binding) return null;
    try { assertAgentPersistenceAllowed(binding); } catch (error) { setPersistenceState('error'); setPersistenceMessage(error instanceof Error ? error.message : String(error)); return null; }
    setPersistenceState('saving');
    try { const record = await saveCanonicalAgentInvestigationDurably(binding, projectLabel); if (!alive.current) return null; setPersistenceState('saved'); setPersistenceMessage(`Saved investigation ${record.investigationId}${import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? ' to project' : ' locally'}.`); return record; }
    catch (error) { if (alive.current) { setPersistenceState('error'); setPersistenceMessage(error instanceof Error ? error.message : String(error)); } return null; }
  }
  async function handoff(destination: 'notebook' | 'reports') {
    const record = await save(); if (!record) return;
    try {
      const entry = await saveAgentInvestigationNotebookEntryDurably(record);
      if (!alive.current) return;
      const query = new URLSearchParams({ entry: entry.id, project: record.projectId,
        mode: import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? 'user' : 'demo' });
      if (record.binding.source.canonicalResult) {
        query.set('dataset', record.binding.source.canonicalResult.datasetId);
        query.set('canonicalRun', record.binding.source.canonicalResult.runId);
      }
      navigate(`/${destination}?${query.toString()}`);
    }
    catch (error) { setPersistenceState('error'); setPersistenceMessage(`Handoff failed: ${error instanceof Error ? error.message : String(error)}`); }
  }
  const choices = agentDatasetsForContext([...(dataset ? [dataset] : []), ...datasets], projectId, technique);
  const selectedDataset = dataset?.technique === technique ? dataset : null;
  const xpsEligibility = technique === 'XPS' && source ? assessXpsSurveySource(source) : null;
  const ftirEligibility = technique === 'FTIR' && source ? assessFtirSource(source) : null;
  const ramanEligibility = technique === 'Raman' && source ? assessRamanSource(source) : null;
  const canRun = !!source && (technique === 'XRD' ? isSupportedAgentSource(source.technique, source.dataPoints.length) : technique === 'XPS' ? xpsEligibility?.eligible === true : technique === 'Raman' ? ramanEligibility?.eligible === true : technique === 'FTIR' && ftirEligibility?.eligible === true);
  return <div className="agent-investigation" data-testid="canonical-agent-shell">
    <AuthoredRecordDiscovery kind="investigation" projectId={projectId || undefined} />
    {loading && <p role="status" className="agent-context-notice">Loading source context…</p>}
    {completed && !binding && !running && <div className="agent-context-notice">Previous investigation preserved: {completed.source.sourceLabel}. It is not the current draft result. <button className="agent-text-button" onClick={restoreCompleted}>Return to previous investigation</button></div>}
    <div className="agent-workspace">
      <LeftSidebar eligibilityMessage={ramanEligibility?.reason ?? ftirEligibility?.reason ?? xpsEligibility?.reason} currentDataset={selectedDataset} sampleIdentity={selectedDataset ? source?.sampleIdentity : undefined} currentProject={{ id: projectId, name: projectLabel, objective }} contextValue={projectId} contextOptions={[{ id: '', label: 'No project' }, ...projects.map(p => ({ id: p.id, label: p.name }))]} objective={objective} technique={technique} datasetOptions={choices.map(d => ({ id: d.id, label: agentDatasetLabel(d) }))} hasLinkedSource={!!selectedDataset} disabled={running || loading} canRun={canRun} running={running} techniqueWorkspacePath={techniqueWorkspacePath(technique, projectId, selectedDataset, selectedDataset?.id === requestedAgentDataset(params) ? params.get('run') : null)}
        onContextChange={id => {
          if (id === projectId) return;
          changeDraft(() => { setProjectId(id); setDataset((currentDataset) => compatibleAgentDataset(currentDataset, id, technique)); });
          setLoading(true);
          loadAgentDatasets(id, null).then(items => { if (alive.current) { setDatasets(items); setLoading(false); } })
            .catch(error => { if (alive.current) { setLoading(false); setExecutionState('FAILED'); setErrorMessage(`Source intake unavailable: ${error instanceof Error ? error.message : String(error)}`); } });
        }}
        onObjectiveChange={value => changeDraft(() => setObjective(value))}
        onTechniqueChange={value => {
          if (value === technique) return;
          changeDraft(() => { setTechnique(value); setObjective(objectivesForTechnique(value)[0].rawInput); setDataset(currentDataset => compatibleAgentDataset(currentDataset, projectId, value)); });
        }}
        onDatasetChange={id => changeDraft(() => { const next = choices.find(d => d.id === id && d.technique === technique) ?? null; setDataset(next); })}
        ramanParameters={ramanParameters} onRamanParametersChange={value => changeDraft(() => setRamanParameters(value))}
        ftirParameters={ftirParameters} onFtirParametersChange={value => changeDraft(() => setFtirParameters(value))}
        xpsParameters={xpsParameters} onXpsParametersChange={value => changeDraft(() => setXpsParameters(value))}
        onRunInvestigation={run}
        onAddData={addData} />
      <CenterColumn binding={binding} draftSource={source} draftObjective={objective} draftTechnique={technique} executionState={executionState} milestones={milestones} errorMessage={errorMessage} selection={selection} onSelect={select} onAddData={addData}
        onOpenExample={import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' ? undefined : () => changeDraft(() => { const id = projectId || 'cu-fe2o4-spinel'; setProjectId(id); setTechnique('XRD'); setObjective(agentObjectivePresentations[0].rawInput); setDataset(agentDatasetsForContext(syntheticAgentDatasets(id), id, 'XRD')[0] ?? null); })}
        reopenedStoredInvestigation={reopened && !!binding} persistenceState={persistenceState} persistenceMessage={persistenceMessage} persistenceError={persistenceState === 'error'} onSaveInvestigation={save} onAddToNotebook={() => handoff('notebook')} onCreateReport={() => handoff('reports')} onViewHistory={() => navigate(`/history?project=${encodeURIComponent(projectId)}`)} />
      <RightPanel failedTools={failedTools} technique={technique} binding={binding} selection={selection} open={inspectorOpen} onOpenChange={setInspectorOpen} milestones={milestones} errorMessage={errorMessage} />
    </div>
  </div>;
}
