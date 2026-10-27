import React, { useState } from 'react';
import type { ProcessingRun } from '../../../data/demoProjects';
import { XRD_PHASE_DATABASE } from '../../../data/xrdPhaseDatabase';
import type { XrdAgentResult } from '../../../agents/xrdAgent/types';
import type { PeakMarker } from '../../ui/Graph';
import type { ScientificFeature } from '../ScientificFeatureTable';

/** Map existing reference records onto the existing graph layer; never create observed features. */
export function xrdReferenceMarkers(referenceId: string, selectedIndex: number | null): PeakMarker[] {
  const reference = XRD_PHASE_DATABASE.find(item => item.id === referenceId);
  return reference?.peaks.map((peak, index) => ({position:peak.position,intensity:peak.relativeIntensity,
    referenceId:`${reference.id}:${index}`,referenceName:reference.name,hkl:peak.hkl,
    label:index === selectedIndex ? `Reference ${peak.hkl}` : undefined,
    role:index === selectedIndex ? 'linked' as const : undefined})) ?? [];
}

export function XrdReferenceSelector({value,onChange}: {value:string;onChange:(id:string)=>void}) {
  return <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs font-medium">Reference overlay
    <select aria-label="Reference overlay" value={value} onChange={event=>onChange(event.target.value)} className="min-w-0 flex-1 rounded border border-border bg-surface px-2 py-1.5 font-normal">
      <option value="">None</option>{XRD_PHASE_DATABASE.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
  </label>;
}

const number = (value: number | undefined, digits = 3) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : 'Not recorded';

/** Read recorded execution settings only. Never substitute current UI defaults. */
export function recordedXrdMatchParameters(run?: ProcessingRun | null): Record<string, unknown> | null {
  const serialized = run?.parameters?.runnerParameters;
  if (typeof serialized !== 'string') return null;
  try {
    const value: unknown = JSON.parse(serialized);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

export function XrdMatchInspection({ run, runId, result, parameters, datasetId, sourceUnavailable, pending,
  referenceId: controlledReferenceId, onReferenceChange, selectedFeature, selectedReferenceIndex, onSelectReference }: {
  run?: ProcessingRun | null;
  runId?: string;
  result?: XrdAgentResult;
  parameters?: Record<string, unknown>;
  datasetId: string;
  sourceUnavailable: boolean;
  pending: boolean;
  referenceId?: string;
  onReferenceChange?: (id: string) => void;
  selectedFeature?: ScientificFeature | null;
  selectedReferenceIndex?: number | null;
  onSelectReference?: (index: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [localReferenceId, setReferenceId] = useState('');
  const referenceId = controlledReferenceId ?? localReferenceId;
  const recorded = parameters ?? recordedXrdMatchParameters(run);
  const summary = !sourceUnavailable ? run?.matchResult : undefined;
  const current = !sourceUnavailable ? result : undefined;
  const search = current?.executionLog.find(entry => entry.step === 'search_phase_database');
  const scoring = current?.executionLog.find(entry => entry.step === 'score_phase_candidates');
  const references = XRD_PHASE_DATABASE.filter(reference => `${reference.id} ${reference.name} ${reference.formula}`.toLowerCase().includes(query.toLowerCase()));
  const reference = XRD_PHASE_DATABASE.find(item => item.id === referenceId);
  const reflection = selectedReferenceIndex == null ? null : reference?.peaks[selectedReferenceIndex];
  const scalar = (key: string) => recorded?.[key] === undefined ? 'Not recorded' : String(recorded[key]);
  return <div className="space-y-5 px-3 py-4 text-xs leading-relaxed" aria-label="XRD reference screening inspection">
    <header className="space-y-1 border-b border-border pb-3"><h2 className="text-base font-semibold text-text-main">Comparison evidence</h2>
      <p className="text-text-muted">{current ? 'Applied processing result' : run ? `${run.detectedFeatures.length} saved features · Historical matching evidence` : 'No recorded result available'}. Reference overlays are view-only; recorded conclusions stay with their processing run.</p></header>
    {pending && <p role="status">Parameter changes are pending. These results belong to the previous execution.</p>}
    {sourceUnavailable ? <p role="alert">Source/run mismatch or source unavailable. No substitute candidate evidence is displayed.</p>
      : current ? <>
        <p role="status">{search ? `Reference search ${search.status}: ${search.summary}` : 'Search execution status not recorded.'}</p>
        {scoring && current.candidates.length === 0 && <p>No candidate retained in this result. Pre-rejection scores and per-reference rejection diagnostics are not included, so zero retained candidates does not establish that all scores were zero.</p>}
        {search?.status === 'complete' && current.candidates.length === 0 && <p>No accepted screening candidate. This does not establish absence of a phase; inspect search gates and broad-feature limitations.</p>}
        {current.conflicts.ambiguousCandidates.length > 0 && <p>Multiple plausible screening candidates remain within the existing 0.05 score interval. No unique phase assignment is established.</p>}
        {current.candidates.map((candidate, index) => <details key={candidate.phase.id} className="rounded border border-border p-2" open={index === 0}>
          <summary className="cursor-pointer font-semibold focus-visible:outline focus-visible:outline-primary">{candidate.phase.name} · screening score {number(candidate.score)} / 1 · {candidate.matches.length}/{candidate.phase.peaks.length} reflections</summary>
          <p>Reference coverage: {number(candidate.matchedReferencePeakRatio)}. Missing-strong-reflection penalty: {number(candidate.missingStrongPeakPenalty)}. Unexplained-sharp-feature penalty: {number(candidate.unexplainedStrongPeakPenalty)}.</p>
          <p>{candidate.phase.referenceNote} Declared source: {candidate.phase.dbSource ?? 'Not recorded'}; ID: {candidate.phase.codId ?? candidate.phase.id}. Reference hkl labels below are not validated observed-peak assignments.</p>
          <div role="region" aria-label={`${candidate.phase.name} supporting reflections`} tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-primary">
            <table className="w-full text-left text-[11px] tabular-nums"><caption className="sr-only">Recorded supporting observed/reference reflection pairs</caption>
              <thead><tr><th scope="col" className="p-1">Observed 2θ (°)</th><th scope="col">Breadth (°)</th><th scope="col">Reference 2θ (°)</th><th scope="col">|Δ2θ| (°)</th><th scope="col">Reference hkl</th></tr></thead>
              <tbody>{candidate.matches.map((match, i) => <tr key={`${match.observedPeak.id}:${i}`} className="border-t border-border"><td className="p-1">{number(match.observedPeak.position)}</td><td>{number(match.observedPeak.fwhm)}</td><td>{number(match.referencePeak.position)}</td><td>{number(match.delta)}</td><td>{match.referencePeak.hkl}</td></tr>)}</tbody>
            </table>
          </div>
          <p>Missing expected reference reflections (not proof of physical absence): {candidate.missingPeaks.map(peak => `${number(peak.position)}° ${peak.hkl}`).join(', ') || 'None in recorded comparison'}.</p>
        </details>)}
        <p>Broad features excluded from crystalline matching: {current.conflicts.broadFeatures.map(peak => `${number(peak.position)}°`).join(', ') || 'None recorded'}. Widths and overlap affect applicability.</p>
        <p>Features unexplained by the leading candidate: {current.conflicts.unexplainedPeaks.map(peak => `${number(peak.position)}°`).join(', ') || 'None recorded'}.</p>
      </> : summary ? <>
        <h3 className="text-sm font-semibold">Historical candidate</h3>
        <p>Recorded screening candidate: <strong>{summary.phase ?? 'Name not recorded'}</strong> · {number(summary.matchedPeaks, 0)} matched reflections.</p>
        <p>Recorded support label: {summary.claimStatus?.replace(/_/g, ' ') ?? 'Not recorded'}. This is a historical screening label, not independent phase validation.</p>
        <p>Missing strong reflections, recorded rounded positions: {Array.isArray(summary.missingPeaks) ? summary.missingPeaks.join(', ') || 'None recorded' : 'Not recorded'}.</p>
        <p>Unexplained features, recorded rounded positions: {Array.isArray(summary.unexplainedPeaks) ? summary.unexplainedPeaks.join(', ') || 'None recorded' : 'Not recorded'}.</p>
        <p>{summary.caveat}</p><p>Numeric score, ranked alternatives and exact supporting reflection pairs were not retained in this saved summary. They are not recomputed on inspection.</p>
      </> : <section aria-label="Recorded outcome" className="space-y-1"><h3 className="text-sm font-semibold">No candidate summary recorded</h3><p role="status">{run ? 'This saved projection does not retain search completion, rejection diagnostics or ranked alternatives; it cannot distinguish a completed no-match from unavailable screening.' : 'No saved screening evidence is available. Opening Match does not execute a search.'}</p></section>}
    {(reference || selectedFeature) && <section aria-label="Visual comparison selection" className="space-y-2 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">Selected for visual inspection</h3>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="font-semibold text-blue-700">Observed processed peak</dt><dd>{selectedFeature ? `${number(selectedFeature.position)}° 2θ · intensity ${number(selectedFeature.intensity,1)} a.u. · recorded breadth ${number(selectedFeature.fwhm)}° 2θ` : 'Select a computed marker on the graph to inspect its recorded measurement.'}</dd></div>
        <div><dt className="font-semibold text-teal-700">Catalogue reflection</dt><dd>{reflection ? `${number(reflection.position)}° 2θ · ${reflection.hkl} · reference d ${number(reflection.dSpacing,4)} Å` : 'Select a reference row below to highlight its reflection on the graph.'}</dd></div>
      </dl><p className="text-text-muted">Visual proximity is not a historically recorded matched pair. Reference hkl labels are catalogue metadata, not assignments to the selected observed peak.</p>
    </section>}
    <details className="border-t border-border pt-3" open={Boolean(reference)}>
      <summary className="cursor-pointer text-sm font-semibold focus-visible:outline focus-visible:outline-primary">Reference reflections and provenance</summary>
      <p className="mt-2 text-text-muted">{XRD_PHASE_DATABASE.length} local demonstration entries. This current catalogue is context, not a reconstruction of the historical run’s exact reference version.</p>
      {!onReferenceChange && <div className="mt-2 space-y-2"><label className="block">Find reference (inspection only)<input type="search" value={query} onChange={event => { setQuery(event.target.value); setReferenceId(''); }} className="mt-1 block w-full rounded border border-border bg-surface p-2" /></label>
      <label className="block">Reference to inspect<select value={referenceId} onChange={event => setReferenceId(event.target.value)} className="mt-1 block w-full rounded border border-border bg-surface p-2"><option value="">Select a reference</option>{references.map(item => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></label></div>}
      {references.length === 0 && <p>No catalogue entry matches this inspection filter. This is not a scientific no-match decision.</p>}
      {!reference && <p className="mt-2">Choose a reference overlay in the Reference and matching Inspector to compare its actual reflections in this same workspace.</p>}
      {reference && <div className="mt-3 space-y-3">
        <h3 className="font-semibold">{reference.name}</h3><p>{reference.formula} · {reference.crystalSystem} · {reference.spaceGroup}. Reference metadata, not measured sample properties.</p>
        <div role="region" aria-label="Reference reflection data" tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-primary"><table className="w-full text-left text-[11px] tabular-nums"><caption className="pb-2 text-left">Reference reflections at Cu Kα 1.5406 Å; not observed peaks. Activate a row to highlight it.</caption><thead className="bg-surface-hover"><tr><th scope="col" className="p-2">2θ (°)</th><th scope="col">d (Å), reference</th><th scope="col">Relative intensity</th><th scope="col">Reference hkl</th></tr></thead><tbody>{reference.peaks.map((peak, i) => <tr key={i} tabIndex={onSelectReference ? 0 : undefined} aria-selected={selectedReferenceIndex === i} onClick={()=>onSelectReference?.(i)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelectReference?.(i);}}} className={`border-t border-border focus-visible:outline focus-visible:outline-primary ${selectedReferenceIndex === i ? 'bg-teal-50 text-teal-900' : onSelectReference ? 'cursor-pointer hover:bg-surface-hover' : ''}`}><td className="p-2">{number(peak.position)}</td><td>{number(peak.dSpacing,4)}</td><td>{number(peak.relativeIntensity,1)}</td><td>{peak.hkl}</td></tr>)}</tbody></table></div>
        <details><summary className="cursor-pointer font-semibold">Reference provenance and applicability</summary><p className="mt-2">{reference.referenceNote}</p><p>Declared source: {reference.dbSource ?? 'Not recorded'}. {reference.codId && <a className="underline" href={`https://www.crystallography.net/cod/${reference.codId}.html`} target="_blank" rel="noreferrer">COD entry {reference.codId}</a>} {reference.jcpdsCard && <>Card label: {reference.jcpdsCard}; separate verification not established here.</>}</p><p>COD identifiers and notes are declared provenance; calculated reflection arrays, intensities and catalogue revision are not independently validated here. Selecting this reference only inspects catalogue data. It does not accept a phase or change processing parameters.</p></details>
      </div>}
    </details>
    {!sourceUnavailable && <details className="border-t border-border pt-3">
      <summary className="cursor-pointer font-semibold focus-visible:outline focus-visible:outline-primary">Recorded matching settings and limitations</summary>
      <p>Matching enabled: {scalar('referenceMatchEnabled')} · Source: {scalar('referenceSource')} · Wavelength: {scalar('wavelengthAngstrom')} Å · Position tolerance: ±{scalar('matchTolerance')}° 2θ.</p>
      <p>Minimum distinct sharp reflections: {scalar('minMatchedPeaks')} (runner floor: 3) · Reference coverage: {scalar('minCoverageRatio')} · Score threshold: {scalar('minCandidateScore')}.</p>
      <p>Explicit candidate IDs: {Array.isArray(recorded?.candidatePhaseIds) ? (recorded.candidatePhaseIds as string[]).join(', ') || 'All bundled entries' : 'Not recorded'}. These settings do not prove search completion.</p>
      <p>Known elements and declared phases are user hypotheses/context. This browser runner restricts search using explicit candidate IDs, not those context fields or the project name. Targeted/screening mode and named-set metadata do not select separate browser algorithms or catalogues.</p>
      <p>Matching uses sharp peaks only and distinct observed IDs; amorphous broad-halo references are excluded. Reference intensities weight coverage, not observed/reference intensity-ratio agreement. Non-Cu Kα wavelengths, requested ratio matching and local/uploaded reference sources are unavailable in this browser path; there is no silent substitute source.</p>
      <p>Coverage uses all listed reference reflections, without adjusting its denominator to the processed angular range. Unmatched references outside that range are not evidence of physical absence. Broadening, overlap, background and uncalibrated peak positions limit interpretation.</p>
      <p>No separate write-free screening action exists here. Existing Reprocess also processes and saves; this inspection does not invoke it.</p>
      <p>Observed peaks, reference reflections and screening candidates are separate evidence. Heuristic scores are not calibrated identity confidence. Scientific phase validation has not been performed by this view.</p>
    </details>}
    <details className="border-t border-border pt-3"><summary className="cursor-pointer font-semibold">Source and processing provenance</summary><p className="mt-2 break-words">Dataset: {datasetId || 'Unavailable'} · Run: {runId ?? run?.id ?? 'Recorded run ID unavailable'} · Algorithm: {scalar('algorithmVersion')}. {current ? 'Last successful in-memory screening details.' : run ? 'Saved candidate summary only.' : 'No recorded result available.'}</p>{selectedFeature && <p className="break-words">Selected recorded feature: {selectedFeature.id}</p>}</details>
  </div>;
}
