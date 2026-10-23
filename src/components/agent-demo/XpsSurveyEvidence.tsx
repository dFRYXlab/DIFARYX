import React from 'react';
import { AgentMeasurement, AGENT_MEASUREMENT_DISPLAY_NOTE, displayAgentValue } from './agentPresentation';
import type { EvidenceRecord } from '../../types/canonicalScientificRun';
import { records, type InvestigationSelection } from './investigationModel';

const display = displayAgentValue;
export function XpsSurveyEvidence({ evidence, onSelect }: { evidence: EvidenceRecord; onSelect: (selection: InvestigationSelection) => void }) {
  const data = evidence.data;
  if (evidence.evidenceType === 'peak_table') return <details className="agent-evidence-details"><summary>{records(data.peaks).length} computed Survey features, inspect measurements</summary>
    <div className="agent-table-scroll"><table><caption>XPS Survey measurements on the processed trace; integrated area and uncertainty not recorded. {AGENT_MEASUREMENT_DISPLAY_NOTE}</caption><thead><tr><th>Binding energy (eV)</th><th>{display(data.intensityUnit)}</th><th>Prominence</th><th>Half-height FWHM (eV)</th><th>Inspect</th></tr></thead><tbody>{records(data.peaks).map(p => <tr key={String(p.id)}><td><AgentMeasurement value={p.position} /></td><td><AgentMeasurement value={p.intensity} /></td><td><AgentMeasurement value={p.prominence} /></td><td><AgentMeasurement value={p.fwhm} /></td><td><button type="button" className="agent-text-button" onClick={() => onSelect({ kind: 'evidence', id: evidence.evidenceId, featureId: String(p.id) })}>Locate feature</button></td></tr>)}</tbody></table></div>
    <p className="agent-muted">Widths are interpolated estimates, not fitted components. No elemental or chemical-state assignment was made.</p></details>;
  if (evidence.evidenceType === 'reference_context') return <details className="agent-evidence-details"><summary>{records(data.windows).length} available reference windows, context only</summary>{records(data.windows).map((w, i) => <div key={i} className="agent-record"><strong>{display(w.value)}: {display(w.min)}–{display(w.max)} eV</strong><p>{Array.isArray(w.featureIds) ? w.featureIds.length : 0} detected features in this window. Proximity does not establish an element.</p>
    <button type="button" className="agent-text-button" onClick={() => onSelect({ kind: 'evidence', id: evidence.evidenceId, region: { min: Number(w.min), max: Number(w.max), label: String(w.value) } })}>Inspect Survey window</button>
    <p className="agent-muted">Survey subset only, not an independent high-resolution acquisition. Reference version and approval provenance: Not recorded.</p>
    <details><summary>Recorded reference sources</summary>{records(w.references).map((r, j) => <p key={j}>{display(r.coreLevel)} · {display(r.bindingEnergy)} eV · {display(r.literatureSource)} · source {display(r.sourceId)} · DOI {display(r.sourceDoi)}</p>)}</details>
  </div>)}</details>;
  if (evidence.evidenceType === 'input_eligibility') return <p className="agent-muted">{display(data.reason)} {display(data.pointCount)} full-resolution source points. {data.syntheticDemo ? 'Inspect the generated-array identity and prospective Demo scope; no instrument acquisition is claimed.' : 'Inspect this record for the exact acquisition condition and source binding.'}</p>;
  if (evidence.evidenceType === 'raw_spectrum') return <p className="agent-muted">{display(data.pointCount)} original source points, {display(data.xUnit)}, {display(data.intensityUnit)}. {display(data.origin)}. The raw source is preserved separately from computation.</p>;
  if (evidence.evidenceType === 'processed_spectrum') return <p className="agent-muted">{display(data.pointCount)} computed Survey points. The graph distinguishes the original raw source from the actual processed signal; no fitted or residual curve is available.</p>;
  return <><ul>{[...(Array.isArray(data.caveats) ? data.caveats : []), ...(Array.isArray(data.limitations) ? data.limitations : [])].map((value, i) => <li key={i}>{display(value)}</li>)}</ul><details><summary>Actual processing operations</summary><ol>{(Array.isArray(data.processingSteps) ? data.processingSteps : []).map((value, i) => <li key={i}>{display(value)}</li>)}</ol></details></>;
}
