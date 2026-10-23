import React, { useEffect, useRef, useState } from 'react';
import { PanelRightOpen, PanelRightClose } from 'lucide-react';
import type { CanonicalRunBinding } from '../agentRunFoundation';
import type { ToolExecutionRecord } from '../../../types/canonicalScientificRun';
import { getAgentExecutionLabel } from '../agentRunFoundation';
import { AgentMeasurement, AGENT_MEASUREMENT_DISPLAY_NOTE, measuredAgentFields, referenceListFields } from '../agentPresentation';
import { decisionVerdict, decisionSufficiency, investigationIntegrityError, referenceApprovalLabel, records, selectedObject, validationGapReason, type ExecutionMilestone, type InvestigationSelection } from '../investigationModel';

function RecordedFields({ value, field, exact = false }: { value: unknown; field?: string; exact?: boolean }) {
  if (field && referenceListFields.has(field) && (value == null || (Array.isArray(value) && !value.length) || (typeof value === 'string' && !value.trim()))) return <span>None recorded</span>;
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return <span>Not recorded</span>;
  if (typeof value === 'number' && !exact && field && measuredAgentFields.has(field)) return <AgentMeasurement value={value} />;
  if (typeof value !== 'object') return <span>{typeof value === 'string' && !value.trim() ? 'Not recorded' : String(value)}</span>;
  if (Array.isArray(value)) return value.length ? <ol className="agent-recorded-list">{value.map((item, i) => <li key={i}><RecordedFields value={item} field={field} exact={exact} /></li>)}</ol> : <span>None recorded</span>;
  return <dl className="agent-recorded-fields">{Object.entries(value).map(([key, item]) => <div key={key}><dt>{['score', 'confidenceScore', 'rawConfidence', 'overallScore', 'positionScore', 'widthScore'].includes(key) ? 'Recorded heuristic matching score (not probability)' : ['interpretation', 'Interpretation Summary'].includes(key) ? 'Legacy runner interpretation (uncalibrated heuristic narrative, not Agent validation)' : key === 'confidenceLevel' ? 'Legacy qualitative score label (uncalibrated)' : key === 'referenceApprovalStatus' ? 'Recorded reference label (approval provenance not verified)' : key.replaceAll(/([a-z])([A-Z])/g, '$1 $2')}</dt><dd><RecordedFields value={item} field={key} exact={exact} /></dd></div>)}</dl>;
}

export function RightPanel({ binding, selection, open, onOpenChange, milestones, errorMessage, failedTools = [], technique = 'XRD', initialTab = 'Details' }: {
  binding: CanonicalRunBinding | null; selection: InvestigationSelection | null;
  open: boolean; onOpenChange: (open: boolean) => void; milestones: ExecutionMilestone[]; errorMessage: string;
  failedTools?: ToolExecutionRecord[]; technique?: string; initialTab?: 'Details' | 'Provenance' | 'Trace';
}) {
  const [tab, setTab] = useState<'Details' | 'Provenance' | 'Trace'>(initialTab);
  useEffect(() => { setTab(selection?.id === 'execution' ? 'Trace' : 'Details'); }, [selection]);
  const session = binding?.session;
  const xps = session?.executionKind === 'xps_survey';
  const ftir = session?.executionKind === 'ftir_bands';
  const raman = session?.executionKind === 'raman_peaks';
  const screening = xps || ftir || raman;
  const runner = session?.toolExecutions.find(t => t.toolName === (xps ? 'runXpsProcessing' : ftir ? 'runFtirProcessing' : raman ? 'runRamanProcessing' : 'runXrdPhaseIdentificationAgent'));
  const traceTools = session?.toolExecutions ?? failedTools;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current !== open) toggleRef.current?.focus();
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    const width = toggleRef.current?.closest('.agent-investigation')?.getBoundingClientRect().width;
    if (open && selection && width !== undefined && width <= 1050) {
      const frame = requestAnimationFrame(() => { toggleRef.current?.focus(); toggleRef.current?.scrollIntoView({ block: 'nearest' }); });
      return () => cancelAnimationFrame(frame);
    }
  }, [open, selection]);
  const integrityError = session ? investigationIntegrityError(session) : null;
  const selected = session && selection ? selectedObject(session, selection) : undefined;
  const selectedFeature = selection?.featureId && selected && 'data' in selected ? records(selected.data.peaks).find(p => p.id === selection.featureId) : undefined;
  const presentedSelected = selection?.featureId
    ? selectedFeature ? { evidenceId: selection.id, producingToolExecutionId: selected && 'producingToolExecutionId' in selected ? selected.producingToolExecutionId : 'Not recorded', measurement: selectedFeature, positionUnit: ftir || raman ? 'cm⁻¹' : xps ? 'eV' : '° 2θ', intensityUnit: selected && 'data' in selected ? selected.data.intensityUnit ?? 'Not recorded' : 'Not recorded', originalSourceIntensityAxis: binding?.source.yLabel, rawIntensityUnit: selected && 'data' in selected ? selected.data.rawIntensityUnit : undefined, uncertainty: 'Not recorded' } : { unavailable: `Recorded feature reference not found: ${selection.featureId}` }
    : session && selection?.kind === 'gap' && selected && 'gapId' in selected
    ? { ...selected, reason: validationGapReason(session, selected) }
    : session && selection?.kind === 'decision' && selected && 'verdict' in selected
      ? screening ? { verdict: decisionVerdict(session), justifyingClaimIds: selected.justifyingClaimIds, justifyingGapIds: selected.justifyingGapIds, screeningAssessment: selected.screeningAssessment, scientificSufficiency: decisionSufficiency(session) }
      : { verdict: decisionVerdict(session), justifyingClaimIds: selected.justifyingClaimIds, justifyingGapIds: selected.justifyingGapIds, screeningInputSufficient: selected.isSufficientEvidence, screeningMeaning: 'Valid input and at least three detected peaks; not sufficient evidence for phase identification', phaseIdentificationStatus: decisionSufficiency(session) }
      : selected && 'evidenceType' in selected && selected.evidenceType === 'candidate_match'
        ? { ...selected, data: { ...selected.data, score: selected.data.score ?? 'Not recorded' } }
        : selected;
  if (!open) return <aside className="agent-inspector-closed"><button ref={toggleRef} type="button" className="agent-icon-button" aria-expanded={false} aria-label="Open investigation inspector" onClick={() => onOpenChange(true)}><PanelRightOpen size={17} /></button><span>Inspector</span></aside>;
  return <aside className="agent-inspector" aria-label="Investigation inspector">
    <header><strong>Inspector</strong><button ref={toggleRef} className="agent-icon-button" type="button" aria-expanded={true} aria-label="Close investigation inspector" onClick={() => onOpenChange(false)}><PanelRightClose size={17} /></button></header>
    <div className="agent-inspector-tabs" role="tablist" aria-label="Inspector views">{(['Details', 'Provenance', 'Trace'] as const).map(name => <button key={name} id={`inspector-tab-${name}`} role="tab" type="button" aria-selected={tab === name} aria-controls="agent-inspector-content" onClick={() => setTab(name)}>{name}</button>)}</div>
    <div className="agent-inspector-content" id="agent-inspector-content" role="tabpanel" aria-labelledby={`inspector-tab-${tab}`}>
      {ftir && <p className="agent-muted">FTIR band screening only. Returned legacy interpretation messages, percentage strings and qualitative confidence labels are uncalibrated heuristics. They do not confirm functional groups or material identity. Scientific validation: NOT_RUN.</p>}
      {raman && <p className="agent-muted">Raman peak screening only. Recorded reference modes and legacy interpretation scores are uncalibrated candidates, not confirmed structure or material identity. The fixed single-spectrum spike filter is not multiple-accumulation cosmic-ray verification. Scientific validation: NOT_RUN.</p>}
      {binding?.source.syntheticDemo && <p className="agent-muted"><strong>Synthetic demonstration.</strong> Generated signal, not instrument acquisition. Experimental applicability unvalidated; scientific validation: NOT_RUN.</p>}
      {integrityError && <p role="alert">Investigation reference integrity error: {integrityError}</p>}
      {tab === 'Details' && selectedFeature && <p className="agent-muted">{AGENT_MEASUREMENT_DISPLAY_NOTE}</p>}
      {tab === 'Details' && (selection && binding ? <><p className="agent-eyebrow">{selection.kind}</p><code>{selection.id}</code>{selection.featureId && <p>Selected feature: <code>{selection.featureId}</code></p>}
        <RecordedFields value={selection.kind === 'source' ? { datasetId: binding.source.datasetId, source: binding.source.sourceLabel, sample: binding.source.sampleIdentity, technique: binding.source.technique, pointCount: binding.source.dataPoints.length, xAxis: binding.source.xLabel, yAxis: binding.source.yLabel, ...(binding.source.syntheticDemo ? { syntheticDemonstration: binding.source.syntheticDemo } : {}) } : presentedSelected ?? { unavailable: `Recorded ${selection.kind} reference not found: ${selection.id}` }} />
        <p className="agent-muted">{raman ? 'Raman peaks and candidate references do not confirm mode assignments, structure or material identity. Scientific validation: NOT_RUN. Area and uncertainty are not recorded.' : ftir ? 'FTIR bands and reference ranges are screening evidence, not confirmed functional groups or material identity. Scientific validation: NOT_RUN. Uncertainty is not recorded.' : xps ? 'Survey features and reference windows do not confirm elements or chemical states. Confidence and measurement uncertainty are not recorded. Scientific validation: NOT_RUN.' : 'Candidate scores are heuristic matching scores, not probabilities. Phase candidate screening threshold: 0.65. Scientific validation and uncertainty remain separate.'}</p>
      </> : <p className="agent-muted">Select a claim, evidence record, boundary, or map object to inspect its recorded fields.</p>)}
      {tab === 'Details' && selectedFeature && <details className="agent-evidence-details"><summary>Exact recorded feature values</summary><RecordedFields value={selectedFeature} exact /></details>}
      {tab === 'Provenance' && (binding ? <>
        <p className="agent-eyebrow">Execution-time invocation record</p>
        <RecordedFields value={runner?.inputSummary ?? 'Not recorded'} />
        {screening && <><h3>Recorded applied parameters and outcomes</h3><RecordedFields value={runner?.outputSummary ?? 'Not recorded'} /><h3>{binding.source.syntheticDemo ? 'Generated-source binding' : 'Acquisition-source binding'}</h3><RecordedFields value={binding.source.syntheticDemo ? { syntheticDemonstration: binding.source.syntheticDemo, instrumentFileByteProvenance: 'Not applicable: generated numeric array, not instrument file', experimentalAcquisition: 'Not recorded', experimentalCalibration: 'Not recorded' } : { sourceContentSha256: binding.source.sourceContentSha256 ?? 'Not recorded', acquisition: binding.source.acquisitionContext ?? 'Not recorded' }} /></>}
        <p className="agent-eyebrow">Recorded lineage</p><RecordedFields value={{ agentInvestigationId: session!.runId, createdAt: session!.createdAt, datasetId: binding.source.datasetId, sourceScientificRunIds: session!.sourceScientificRunIds, sourceProcessingRunId: binding.source.canonicalResult?.runId ?? 'Not recorded', sourceResultId: binding.source.canonicalResult?.resultId ?? 'Not recorded', sourceValidation: binding.source.canonicalResult?.validationStatus ?? 'Not recorded', sourceFile: binding.source.sourceLabel, projectId: binding.submitted.projectId, sampleContext: binding.source.sampleIdentity, ...session!.provenance, conditionLockHash: session!.provenance.conditionLockHash ?? 'Not recorded' }} />
        {selection && <RecordedFields value={{ selectedObjectId: selection.id, sourceReferenceId: selected && 'sourceReferenceId' in selected ? selected.sourceReferenceId : 'Not recorded', referenceApproval: selected && 'evidenceType' in selected ? referenceApprovalLabel(selected) : 'Not recorded' }} />}
        <p className="agent-muted">{raman ? 'No model inference or scientific validation was performed. Requested and applied parameters, the actual runner version and operation logs are recorded. Single-spectrum spike filtering and heuristic reference matching require human review.' : ftir ? 'No model inference or scientific validation was performed. Applied parameters, source representation, transformation version and operation logs are recorded. Legacy runner interpretation strings and heuristic confidence labels are uncalibrated; they do not establish molecular structure or scientific confidence.' : xps ? 'No model inference or scientific validation was performed. Returned applied parameters and actual operation logs are recorded. Exact adaptive noise values, measurement uncertainty and reference approval history remain unrecorded where absent from the runner output.' : 'No model inference is attributed here. Trace shows recorded invocation overrides and operation summaries when present. A full resolved parameter snapshot, default values and reference approval history are not recorded; current runner defaults are not historical provenance.'}</p>
      </> : <p className="agent-muted">Run provenance becomes available after an investigation completes.</p>)}
      {tab === 'Trace' && <>
        {session && <p className="agent-muted">Recorded investigation: <code>{session.runId}</code> · {session.executionState} · created {session.createdAt}</p>}
        <p className="agent-eyebrow">Orchestrator milestones</p>
        {milestones.length ? <ol className="agent-milestones">{milestones.map((m, i) => <li key={i}><strong>{getAgentExecutionLabel(m.state, technique)}</strong>{m.detail && <p>{m.detail}</p>}</li>)}</ol> : <p className="agent-muted">{session ? 'Execution milestones were not retained for this restored view. Its recorded tool execution history is shown below.' : traceTools.length ? 'Execution milestones were not retained. Recorded tool outcomes are shown below.' : 'No execution has occurred for this draft.'}</p>}
        {errorMessage && <p role="alert" className="agent-error">{errorMessage}</p>}
        <h3>Tool executions</h3>{traceTools.length ? traceTools.map((tool, i) => <details key={tool.toolExecutionId ?? i} className="agent-tool-record"><summary>{tool.toolName} · {tool.status}</summary><RecordedFields value={tool} exact /></details>) : <p className="agent-muted">No tool records available.</p>}
      </>}
    </div>
  </aside>;
}
