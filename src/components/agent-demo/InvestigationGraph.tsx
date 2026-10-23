import React from 'react';
import { Graph } from '../ui/Graph';
import type { CanonicalRunSource } from './agentRunFoundation';
import type { AgentRunSession } from '../../types/canonicalScientificRun';
import { recordedPeaks, records, supportingEvidenceIds, type InvestigationSelection } from './investigationModel';
import { xpsSurveyResult } from '../../services/xpsSurveyInvestigation';
import { FtirInvestigationGraph } from './FtirInvestigationGraph';
import { RamanInvestigationGraph } from './RamanInvestigationGraph';

export function InvestigationGraph({ source, session, selection, onSelect }: {
  source: CanonicalRunSource; session?: AgentRunSession; selection: InvestigationSelection | null;
  onSelect: (selection: InvestigationSelection) => void;
}) {
  if (source.technique === 'FTIR') return <FtirInvestigationGraph source={source} session={session} selection={selection} onSelect={onSelect} />;
  if (source.technique === 'Raman') return <RamanInvestigationGraph source={source} session={session} selection={selection} onSelect={onSelect} />;
  const peaks = session ? recordedPeaks(session.evidence) : [];
  const xps = source.technique === 'XPS';
  const synthetic = !!source.syntheticDemo;
  const result = session ? xpsSurveyResult(session) : undefined;
  const region = xps ? selection?.region : undefined;
  const inRegion = (p: { x: number }) => !region || (p.x >= region.min && p.x <= region.max);
  const rawPoints = region ? source.dataPoints.filter(inRegion) : source.dataPoints;
  const processed = result?.signal.bindingEnergy.map((x, i) => ({ x, y: result.signal.intensity[i] })).filter(inRegion);
  const selected = peaks.find(p => p.id === selection?.featureId);
  const evidenceIds = session ? supportingEvidenceIds(session, selection) : [];
  const residuals = session?.evidence.filter(e => evidenceIds.includes(e.evidenceId) && e.evidenceType === 'conflict_analysis').flatMap(e => records(e.data.unexplainedPeaks)).filter(p => typeof p.position === 'number') ?? [];
  const highlighted = selected ? [selected] : xps ? peaks.filter(p => inRegion({ x: p.position })) : residuals.length ? residuals : peaks.filter(p => evidenceIds.includes(p.evidenceId));
  // XPS markers carry recorded processed measurements; XRD retains its position-only projection.
  const markers = highlighted.map(p => ({ position: p.position as number, intensity: xps && typeof p.intensity === 'number' ? p.intensity : 0,
    ...(xps ? { fwhm: typeof p.fwhm === 'number' ? p.fwhm : undefined } : {}),
    label: `${(p.position as number).toFixed(2)}${xps ? ' eV' : '°'}`, role: 'selected' as const }));
  return <figure className={`agent-graph ${session ? 'agent-graph-result' : 'agent-graph-preview'}`} data-testid="run-source-graph" data-dataset-id={source.datasetId} data-point-count={source.dataPoints.length}>
    <figcaption><strong>{xps ? result ? `XPS Survey: raw and processed signals${synthetic ? ' · synthetic demonstration' : ''}` : synthetic ? 'XPS generated synthetic source signal' : 'XPS source signal' : 'XRD source pattern'}</strong><span>{source.sourceLabel} · {source.dataPoints.length.toLocaleString()} source points{region ? ` · ${region.label} Survey subset (${rawPoints.length} points), not a high-resolution acquisition` : ''}</span></figcaption>
    <div className="agent-graph-plot">
      {rawPoints.length ? <Graph type={xps ? 'xps' : 'xrd'} height="100%" externalData={rawPoints} xAxisLabel={source.xLabel} yAxisLabel={source.yLabel}
        primarySeriesLabel={xps ? synthetic ? 'Generated source signal' : 'Observed raw source' : undefined} overlaySeries={processed ? [{ id: `${session!.runId}:processed`, name: synthetic ? 'Computed Survey signal (synthetic)' : 'Computed Survey signal', data: processed, color: '#b45309' }] : undefined}
        showBackground={false} showCalculated={false} showResidual={false} showLegend={!!processed} showReferencePeaks={markers.length > 0} peakMarkers={markers}
        selectedPeakPosition={selected?.position} onPeakSelect={xps ? position => { const peak = peaks.find(p => p.position === position); if (peak) onSelect({ kind: 'evidence', id: peak.evidenceId, featureId: peak.id }); } : undefined} />
        : <p role="status">No source points occur in this reference window. No signal was generated.</p>}
    </div>
    <div className="agent-graph-footer"><span>{selected ? `Selected recorded ${xps ? 'Survey feature' : 'peak'}: ${selected.position.toFixed(2)}${xps ? ' eV' : '° 2θ'}` : 'Raw source trace · no fitted or residual curve recorded'}</span>
      {session && <button className="agent-text-button" type="button" onClick={() => onSelect({ kind: 'source', id: source.datasetId })}>Inspect source</button>}
    </div>
  </figure>;
}
