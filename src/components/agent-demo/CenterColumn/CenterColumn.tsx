import React, { useEffect, useRef, useState } from 'react';
import { AgentMeasurement, AGENT_MEASUREMENT_DISPLAY_NOTE, displayAgentValue } from '../agentPresentation';

import { ChevronDown, ArrowUpRight, Shield, AlertCircle } from 'lucide-react';
import type { AgentExecutionState, EvidenceRecord } from '../../../types/canonicalScientificRun';
import type { CanonicalRunBinding, CanonicalRunSource } from '../agentRunFoundation';
import { getAgentExecutionLabel } from '../agentRunFoundation';
import { agentObjectivePresentations, objectivesForTechnique, decisionVerdict, decisionSufficiency, investigationIntegrityError, recordedCandidateScore, referenceApprovalLabel, evidenceLabels, gapLabels, objectiveLabel, objectivePurpose, orderedGaps, records, objectRecord, supportingEvidenceIds, validationGapReason, type ExecutionMilestone, type InvestigationSelection } from '../investigationModel';
import { LinkedInvestigationMap } from '../LinkedInvestigationMap';
import { InvestigationGraph } from '../InvestigationGraph';
import { FtirEvidence } from '../FtirEvidence';
import { RamanEvidence } from '../RamanEvidence';
import { assessRamanSource } from '../../../services/ramanInvestigation';
import { assessFtirSource } from '../../../services/ftirInvestigation';
import { XpsSurveyEvidence } from '../XpsSurveyEvidence';
import { assessXpsSurveySource, xpsSurveyResult } from '../../../services/xpsSurveyInvestigation';

interface CanonicalCenterColumnProps {
  binding: CanonicalRunBinding | null; draftSource: CanonicalRunSource | null; draftObjective: string;
  draftTechnique?: string;
  executionState: AgentExecutionState; milestones: ExecutionMilestone[]; errorMessage: string;
  selection: InvestigationSelection | null; onSelect: (selection: InvestigationSelection) => void;
  onAddData: () => void; onOpenExample?: () => void;
  reopenedStoredInvestigation: boolean;
  persistenceState: 'idle' | 'saving' | 'saved' | 'error';
  persistenceMessage: string;
  persistenceError: boolean;
  onSaveInvestigation: () => void;
  onAddToNotebook: () => void;
  onCreateReport: () => void;
  onViewHistory: () => void;
}
type DockTabId = 'evidence' | 'claims' | 'validation' | 'action' | 'map' | 'outputs';
const display = displayAgentValue;

function EvidenceContent({ evidence, onSelect }: { evidence: EvidenceRecord; onSelect: (s: InvestigationSelection) => void }) {
  if (evidence.technique === 'raman') return <RamanEvidence evidence={evidence} onSelect={onSelect} />;
  if (evidence.technique === 'ftir') return <FtirEvidence evidence={evidence} onSelect={onSelect} />;
  if (evidence.technique === 'xps') return <XpsSurveyEvidence evidence={evidence} onSelect={onSelect} />;
  const d = evidence.data;
  if (evidence.evidenceType === 'raw_spectrum') return <p className="agent-muted">Dataset <code>{display(d.datasetId)}</code> · {display(d.pointCount)} processed points. Raw analytical context is shown in the source graph.</p>;
  if (evidence.evidenceType === 'peak_table') return <details className="agent-evidence-details"><summary>{records(d.peaks).length} recorded peaks · inspect peak table</summary><div className="agent-table-scroll"><table><caption>Recorded detected peaks · processed intensities. {AGENT_MEASUREMENT_DISPLAY_NOTE}</caption><thead><tr><th>2θ (°)</th><th>Intensity</th><th>FWHM (°)</th><th>Class</th><th>Inspect</th></tr></thead><tbody>
    {records(d.peaks).map((p, i) => <tr key={String(p.id ?? i)}><td><AgentMeasurement value={p.position} /></td><td><AgentMeasurement value={p.intensity} /></td><td><AgentMeasurement value={p.fwhm} /></td><td>{display(p.classification)}</td><td><button type="button" className="agent-text-button" onClick={() => onSelect({ kind: 'evidence', id: evidence.evidenceId, featureId: typeof p.id === 'string' ? p.id : undefined })}>Locate peak</button></td></tr>)}
  </tbody></table>{!Array.isArray(d.peaks) && <p>Peak coordinates not recorded.</p>}</div></details>;
  if (evidence.evidenceType === 'candidate_match') return <dl className="agent-facts">
    <div><dt>Recorded candidate</dt><dd>{display(d.phaseName)} · {display(d.formula)}</dd></div>
    <div><dt>Recorded heuristic matching score</dt><dd>{recordedCandidateScore(d.score)}; screening threshold 0.65. Not a probability.</dd></div>
    <div><dt>Matched reflections</dt><dd>{display(d.matchedReflectionCount)} of {display(d.totalReferencePeaks)} reference reflections</dd></div>
    <div><dt>Crystal system / space group</dt><dd>{display(d.crystalSystem)} / {display(d.spaceGroup)}</dd></div>
    <div><dt>Reference</dt><dd>{evidence.sourceReferenceId || 'Not recorded'} · {referenceApprovalLabel(evidence)}</dd></div>
  </dl>;
  return <details className="agent-evidence-details"><summary>{records(d.unexplainedPeaks).length} unexplained reflections · {records(d.possibleImpurities).length} possible secondary phases · inspect conflicts</summary><div className="agent-conflicts">{[
    ['unexplainedPeaks', 'Unexplained reflections'], ['missingStrongPeaks', 'Missing strong reference reflections'],
    ['broadFeatures', 'Broad features'], ['possibleImpurities', 'Possible secondary phases'],
  ].map(([key, label]) => <div key={key}><h4>{label} <span>{Array.isArray(d[key]) ? d[key].length : 'Not recorded'}</span></h4>
    {records(d[key]).map((item, i) => <p key={String(item.id ?? i)}>{key === 'possibleImpurities' ? `${display(objectRecord(item.phase).name)} — ${display(item.reason)}` : `${display(item.position)}° 2θ${item.hkl ? ` · (${item.hkl})` : ''}${item.classification ? ` · ${item.classification}` : ''}`}</p>)}
  </div>)}</div></details>;
}

function CanonicalInvestigationCanvas({ binding, draftSource, draftObjective, draftTechnique, executionState, milestones, errorMessage, selection, onSelect, onAddData, onOpenExample, reopenedStoredInvestigation, persistenceState, persistenceMessage, persistenceError, onSaveInvestigation, onAddToNotebook, onCreateReport, onViewHistory }: CanonicalCenterColumnProps) {
  const [activeTab, setActiveTab] = useState<DockTabId>('validation');
  const [dockOpen, setDockOpen] = useState(true);
  const mainRef = useRef<HTMLElement>(null);
  const session = binding?.session;
  const presentedObjective = session?.objective.interpretedType ?? (['XPS', 'FTIR', 'Raman'].includes(draftTechnique ?? '') ? objectivesForTechnique(draftTechnique!)[0].id : draftObjective);
  const presentedObjectiveLabel = objectiveLabel(presentedObjective);
  const presentedObjectivePurpose = objectivePurpose(presentedObjective);
  const running = !['IDLE', 'COMPLETED', 'FAILED'].includes(executionState);
  const selectedTechnique = draftTechnique ?? draftSource?.technique ?? 'XRD';
  const blocked = !['XRD', 'XPS', 'FTIR', 'Raman'].includes(selectedTechnique);
  const xps = session?.executionKind === 'xps_survey';
  const ftir = session?.executionKind === 'ftir_bands';
  const raman = session?.executionKind === 'raman_peaks';
  const screening = xps || ftir || raman;
  const persistenceBlocked = screening || ['XPS', 'FTIR', 'Raman'].includes(binding?.source.technique ?? '');
  const eligibilityIssue = !session && draftSource ? selectedTechnique === 'XPS' ? assessXpsSurveySource(draftSource) : selectedTechnique === 'FTIR' ? assessFtirSource(draftSource) : selectedTechnique === 'Raman' ? assessRamanSource(draftSource) : null : null;
  const sourceBlocked = !!eligibilityIssue && !eligibilityIssue.eligible;
  const syntheticDemo = (binding?.source ?? draftSource)?.syntheticDemo;
  useEffect(() => { setActiveTab('validation'); setDockOpen(true); mainRef.current?.scrollTo({ top: 0 }); }, [session?.runId]);
  useEffect(() => { if (persistenceState !== 'idle') { setActiveTab('outputs'); setDockOpen(true); } }, [persistenceState]);
  useEffect(() => {
    if (!selection) return;
    const tab: DockTabId | undefined = selection.kind === 'claim' ? 'claims' : selection.kind === 'gap' ? 'validation' : selection.kind === 'action' ? 'action' : ['source', 'evidence', 'contradiction'].includes(selection.kind) ? 'evidence' : undefined;
    if (tab) { setActiveTab(tab); setDockOpen(true); }
    const frame = requestAnimationFrame(() => {
      const item = mainRef.current?.querySelector<HTMLElement>(`[data-object-id="${CSS.escape(selection.id)}"]`);
      item?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      item?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selection]);
  const openTab = (id: DockTabId) => { setActiveTab(id); setDockOpen(true); };
  const related = session ? supportingEvidenceIds(session, selection) : [];
  const rowProps = (id: string) => ({ 'data-object-id': id, tabIndex: -1, className: `agent-record ${selection?.id === id ? 'is-selected' : ''} ${related.includes(id) ? 'is-related' : ''}` });
  const select = (kind: InvestigationSelection['kind'], id: string) => onSelect({ kind, id });
  const panel = (id: DockTabId, children: React.ReactNode) => <div id={`agent-dock-panel-${id}`} role="tabpanel" aria-labelledby={`agent-dock-tab-${id}`} hidden={!dockOpen || activeTab !== id} className={`agent-dock-panel agent-dock-${id}`}>{children}</div>;

  const integrityError = session ? investigationIntegrityError(session) : null;
  if (integrityError) return <main className="agent-canvas" aria-label="Investigation canvas"><p role="alert" className="agent-error">Investigation reference integrity error: {integrityError}</p></main>;
  return <main ref={mainRef} className="agent-canvas" aria-label="Investigation canvas" data-state={session ? 'COMPLETED' : executionState === 'FAILED' ? 'FAILED' : running ? executionState : blocked || sourceBlocked ? 'BLOCKED' : draftSource ? 'READY' : 'EMPTY'}>
    <div className="agent-canvas-inner">
      {syntheticDemo && <section className="agent-record" aria-label={`Synthetic ${selectedTechnique} demonstration provenance`}>
        <strong>Synthetic demonstration</strong><p>{syntheticDemo.origin}. {syntheticDemo.intendedUse}. {syntheticDemo.scopeAuthority}. Experimental applicability is unvalidated; scientific validation: NOT_RUN.</p>
        <details><summary>Inspect generated-source identity</summary><dl className="agent-facts">
          <div><dt>Registered source</dt><dd>{syntheticDemo.projectId} / {syntheticDemo.datasetId}</dd></div>
          <div><dt>Generator / configuration</dt><dd>{syntheticDemo.generator.module} · {syntheticDemo.generator.function} · {syntheticDemo.generator.configuration}</dd></div>
          <div><dt>Generated-array SHA-256</dt><dd><code>{syntheticDemo.generatedArraySha256}</code></dd></div>
        </dl><p>{syntheticDemo.integrityMeaning}. No experimental acquisition or calibration evidence is supplied.</p></details>
      </section>}
      {!session ? <>
        <section className="agent-setup">
          <p className="agent-eyebrow">{running ? 'Investigation in progress' : executionState === 'FAILED' ? 'Execution stopped' : blocked ? 'Agent execution boundary' : sourceBlocked ? 'Source prerequisite missing' : draftSource ? 'Ready to investigate' : 'New investigation'}</p>
          <h2>{running ? getAgentExecutionLabel(executionState, selectedTechnique) : executionState === 'FAILED' ? 'Investigation could not complete' : blocked ? `${selectedTechnique} Agent execution unavailable` : eligibilityIssue && !eligibilityIssue.eligible ? `${selectedTechnique} execution blocked` : draftSource ? `${presentedObjectiveLabel} is ready` : 'One objective. One investigation.'}</h2>
          <p>{running ? `${presentedObjectiveLabel} is running against the exact linked ${selectedTechnique} source. Scientific findings appear only after execution completes; completion is not scientific validation.` : executionState === 'FAILED' ? errorMessage || 'The investigation failed. Review the execution trace and retry using Run investigation.' : blocked ? `Agent investigation is not yet available for ${selectedTechnique}; use its technique workspace to inspect the original source.` : eligibilityIssue && !eligibilityIssue.eligible ? eligibilityIssue.reason : draftSource ? 'Review the exact source preview, then choose Run investigation. This executes a separate analysis; it does not reuse or validate a saved processing Result.' : 'Choose an existing project or link a file through the DIFARYX Workspace. No investigation has run yet.'}</p>
          <div className="agent-setup-objective"><span>{blocked ? 'Inactive XRD objective' : 'Selected objective'}</span><strong>{presentedObjectiveLabel}</strong><small>{blocked ? `Retained for XRD only. No ${selectedTechnique} investigation can run.` : presentedObjectivePurpose}</small></div>
          {!draftSource && !blocked && <div className="agent-supported-objectives" aria-label="Supported Agent objectives">{objectivesForTechnique(selectedTechnique).map(objective => <span key={objective.id}>{objective.label}</span>)}</div>}
          {!draftSource && <div className="agent-setup-actions"><button type="button" className="agent-secondary" onClick={onAddData}>Add or link data <ArrowUpRight size={14} /></button>{onOpenExample && <button type="button" className="agent-text-button" onClick={onOpenExample}>Open synthetic XRD example</button>}</div>}
          {running && <div role="status" className="agent-execution-status">{milestones[milestones.length - 1]?.detail || getAgentExecutionLabel(executionState)}</div>}
          {executionState === 'FAILED' && <button className="agent-text-button" type="button" onClick={() => select('objective', 'execution')}>Inspect execution trace</button>}
        </section>
        {draftSource && ['XRD', 'XPS', 'FTIR', 'Raman'].includes(draftSource.technique) && draftSource.dataPoints.length > 0 && <InvestigationGraph source={draftSource} selection={null} onSelect={onSelect} />}
      </> : <>
        <section className="agent-result-identity" data-object-id={`${session.runId}:objective`} tabIndex={-1}>
          <div><p className="agent-eyebrow">{reopenedStoredInvestigation ? 'Reopened stored investigation' : 'Completed investigation'} · {binding.source.technique}{screening ? ' · Unsaved' : ''}</p><h2>{objectiveLabel(session.objective.interpretedType)}</h2><p>{binding.source.sampleIdentity} <span>·</span> {binding.source.sourceLabel}</p></div>
        </section>
        <section {...rowProps(`${session.runId}:decision`)} className={`agent-decision ${selection?.kind === 'decision' ? 'is-selected' : ''}`} data-testid="canonical-decision-card">
          <div className="agent-decision-heading"><span className="agent-eyebrow">Decision</span><span className="agent-authority"><Shield size={14} />BOUNDED <small>authority ceiling</small></span></div>
          <h3>{decisionVerdict(session)}</h3>
          <p className="agent-insufficiency"><AlertCircle size={15} />{decisionSufficiency(session)}</p>
          {xps && xpsSurveyResult(session)?.effectiveBackgroundMethod === 'None' && <p className="agent-muted">No background subtraction was applied. Computed peaks are screening features, not confirmed elements.</p>}
          <p className="agent-muted">{screening ? `${raman ? 'Raman peak' : ftir ? 'FTIR band' : 'Survey'} input eligible: ${String(session.decision.screeningAssessment?.inputEligible)}. ${session.decision.screeningAssessment?.outcome === 'no_features' ? 'No features support interpretation.' : 'Features support inspection only.'} Scientific validation: NOT_RUN.` : `Screening input sufficient: ${String(session.decision.isSufficientEvidence)}. This flag describes valid input with at least three detected peaks; it does not establish phase identity or scientific validation.`}</p>
          <div className="agent-decision-footer">
            <div className="agent-decision-links"><span>Basis</span>{session.decision.justifyingClaimIds.map((id, i) => <button type="button" className="agent-citation" key={id} onClick={() => select('claim', id)}>Claim {i + 1}</button>)}<button type="button" className="agent-text-button" onClick={() => select('decision', `${session.runId}:decision`)}>Inspect decision</button></div>
            <button type="button" className="agent-decision-boundary" onClick={() => session.validationGaps[0] && select('gap', session.validationGaps[0].gapId)} disabled={session.validationGaps.length === 0}><span>Validation boundary</span><strong>{session.validationGaps.length} recorded {session.validationGaps.length === 1 ? 'gap' : 'gaps'}</strong></button>
          </div>
        </section>
        <div className="agent-result-actions" aria-label="Completed investigation actions">
          <button type="button" className="agent-primary" onClick={() => openTab('claims')}>Review interpretation</button>
          <button type="button" className="agent-text-button" onClick={() => openTab('validation')}>Why this decision?</button>
        </div>
        <p className="agent-muted">{raman ? 'Raman screening does not confirm mode assignments, crystal structure or material identity. Scientific validation: NOT_RUN. Measurement uncertainty is not recorded.' : ftir ? 'Band screening does not confirm functional groups, molecular structure or material identity. Measurement uncertainty and scientific validation are not recorded.' : xps ? 'Survey screening produces no elemental confirmation, chemical-state assignments or confidence. Measurement uncertainty and scientific approval are not recorded.' : 'Candidate scores are heuristic matching scores, not calibrated confidence. Measurement uncertainty and human scientific approval are not recorded by this workspace.'}</p>
        <div className="agent-result-graph" data-object-id={binding.source.datasetId} tabIndex={-1}><InvestigationGraph source={binding.source} session={session} selection={selection} onSelect={onSelect} /></div>
        <section className="agent-dock" data-testid="investigation-details-dock" aria-label="Investigation details">
          <div className="agent-dock-head">
            <p className="agent-dock-title">Investigation details</p>
            <div className="agent-dock-tabs" role="tablist" aria-label="Investigation detail tabs">
              {([{ id: 'evidence', label: 'Evidence', count: session.evidence.length, hint: session.objective.interpretedType === 'UNEXPLAINED_PEAK_INVESTIGATION' ? `${session.contradictions.length} contradictions · residual evidence emphasized` : `${session.contradictions.length} recorded contradictions` }, { id: 'claims', label: 'Interpretation', count: session.claims.length, hint: 'Scientific interpretation from recorded evidence' }, { id: 'validation', label: 'Validation', count: session.validationGaps.length }, { id: 'action', label: 'Next action', hint: session.nextRecommendedAction.actionType.replaceAll('_', ' ') }, { id: 'map', label: 'Map' }, { id: 'outputs', label: 'Outputs' }] as { id: DockTabId; label: string; count?: number; hint?: string }[]).map(tab => <button key={tab.id} id={`agent-dock-tab-${tab.id}`} type="button" role="tab" className="agent-dock-tab" title={tab.hint} aria-selected={activeTab === tab.id} aria-controls={`agent-dock-panel-${tab.id}`} tabIndex={activeTab === tab.id ? 0 : -1} onKeyDown={event => {
                const tabs = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role=tab]'));
                const index = tabs.indexOf(event.currentTarget);
                const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
                if (next >= 0) { event.preventDefault(); tabs[next].focus(); tabs[next].click(); }
              }} onClick={() => openTab(tab.id)}>{tab.label}{tab.count !== undefined && <span className="agent-dock-count">{` · ${tab.count}`}</span>}</button>)}
            </div>
            <button type="button" className="agent-dock-collapse" aria-expanded={dockOpen} aria-controls="agent-dock-panels" aria-label={dockOpen ? 'Collapse investigation details' : 'Expand investigation details'} onClick={() => setDockOpen(!dockOpen)}><span>{dockOpen ? 'Collapse' : 'Expand'}</span><ChevronDown size={15} className={dockOpen ? 'is-open' : ''} /></button>
          </div>
          <div id="agent-dock-panels" className="agent-dock-panels">
            {panel('evidence', <>
          {session.evidence.map(evidence => <article key={evidence.evidenceId} {...rowProps(evidence.evidenceId)}><div className="agent-record-heading"><h3>{evidenceLabels[evidence.evidenceType]}</h3><button type="button" className="agent-text-button" onClick={() => select('evidence', evidence.evidenceId)}>Details & provenance</button></div><EvidenceContent evidence={evidence} onSelect={onSelect} /></article>)}
          {session.contradictions.length > 0 && <h3 className="agent-subheading">Contradictions</h3>}
          {session.contradictions.map(c => <article key={c.contradictionId} {...rowProps(c.contradictionId)}><p>{c.description}</p><button type="button" className="agent-text-button" onClick={() => select('contradiction', c.contradictionId)}>Inspect recorded conflict</button></article>)}
        </>)}
        {panel('claims', <><p className="agent-panel-intro">Scientific interpretation from recorded evidence.</p>{session.claims.length ? session.claims.map((claim, i) => <article key={claim.claimId} {...rowProps(claim.claimId)}>
          <div className="agent-record-heading"><button type="button" className="agent-text-button" onClick={() => select('claim', claim.claimId)}>Claim {i + 1}</button><span>{claim.claimLevel.toUpperCase()}</span></div><p>{claim.statement}</p><div className="agent-citations">{claim.supportingEvidenceIds.map(id => <button type="button" key={id} title={id} className="agent-citation" onClick={() => select('evidence', id)}>{evidenceLabels[session.evidence.find(e => e.evidenceId === id)!.evidenceType]}</button>)}</div>
        </article>) : <p>No scientific claim was recorded.</p>}</>)}
        {panel('validation', orderedGaps(session.validationGaps).map(gap => <article key={gap.gapId} {...rowProps(gap.gapId)}><div className="agent-record-heading"><span className={`agent-gap-level ${gap.blockingLevel}`}>{gapLabels[gap.blockingLevel]}</span><button type="button" className="agent-text-button" onClick={() => select('gap', gap.gapId)}>Inspect boundary</button></div><p>{validationGapReason(session, gap)}</p></article>))}
        {panel('action', <article {...rowProps(`${session.runId}:action`)}><span className="agent-outside-scope">Recommended outside Agent P0</span><h3>{session.nextRecommendedAction.description}</h3><p className="agent-muted">{session.nextRecommendedAction.rationale}</p><button type="button" className="agent-text-button" onClick={() => select('action', `${session.runId}:action`)}>Inspect recommendation</button></article>)}
        {panel('map', <LinkedInvestigationMap session={session} selection={selection} onSelect={onSelect} />)}
        {panel('outputs', <footer className="agent-outputs">
          <div>
            <button type="button" onClick={onSaveInvestigation} disabled={persistenceBlocked || persistenceState === 'saving' || persistenceState === 'saved'}>{persistenceState === 'saving' ? 'Saving…' : persistenceState === 'saved' ? 'Saved' : persistenceState === 'error' ? 'Retry save' : 'Save investigation'}</button>
            <button type="button" onClick={onAddToNotebook} disabled={persistenceBlocked || persistenceState === 'saving'}>Save and open notebook</button>
            <button type="button" onClick={onCreateReport} disabled={persistenceBlocked || persistenceState === 'saving'}>Save and open report preview</button>
            {persistenceState === 'saved' && <button type="button" onClick={onViewHistory}>View in History</button>}
          </div>
          <small role="status" className={persistenceError ? 'agent-persistence-error' : undefined}>{persistenceBlocked ? `${raman ? 'Raman' : ftir ? 'FTIR' : 'XPS Survey'} investigations are in-memory only. Save, Notebook and Report handoff are unavailable under this amendment.` : persistenceMessage || 'Saving preserves this completed canonical investigation; it does not approve or rerun the science.'}</small>
          {!persistenceBlocked && <small>Notebook and report preview actions save this investigation and a linked Agent-authored notebook entry. Opening a preview does not save a report version or approve its interpretation.</small>}
        </footer>)}
          </div>
        </section>
      </>}
    </div>
  </main>;
}


export type CenterColumnProps = CanonicalCenterColumnProps;
export function CenterColumn(props: CenterColumnProps) {
  return <CanonicalInvestigationCanvas {...props} />;
}
