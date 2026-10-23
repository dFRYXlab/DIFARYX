import React from 'react';
import { Graph } from '../ui/Graph';
import type { CanonicalRunSource } from './agentRunFoundation';
import type { AgentRunSession } from '../../types/canonicalScientificRun';
import { ramanInvestigationResult } from '../../services/ramanInvestigation';
import { recordedPeaks, type InvestigationSelection } from './investigationModel';

export function RamanInvestigationGraph({ source, session, selection, onSelect }: { source: CanonicalRunSource; session?: AgentRunSession; selection: InvestigationSelection | null; onSelect: (s: InvestigationSelection) => void }) {
  const result = session ? ramanInvestigationResult(session) : undefined;
  const peaks = session ? recordedPeaks(session.evidence) : [], selected = peaks.find(p => p.id === selection?.featureId);
  const processed = result?.signal.ramanShift.map((x, i) => ({ x, y: result.signal.intensity[i] }));
  return <div data-testid="run-source-graph" data-dataset-id={source.datasetId} data-point-count={source.dataPoints.length}>
    <figure className="agent-graph agent-graph-preview"><figcaption><strong>Raman original source signal{source.syntheticDemo ? ' · synthetic demonstration' : ''}</strong><span>{source.sourceLabel} · {source.dataPoints.length} source points · origin: {source.sourceOrigin ?? 'Not established'}</span></figcaption><div className="agent-graph-plot"><Graph type="raman" externalData={source.dataPoints} height="100%" xAxisLabel={source.xLabel} yAxisLabel={source.yLabel} primarySeriesLabel="Original Raman source" showBackground={false} showCalculated={false} showResidual={false} showReferencePeaks={false} /></div><p className="agent-graph-footer">Original representation: {source.yLabel}. Increasing Raman shift display; source coordinate order is retained.</p></figure>
    {processed && <figure className="agent-graph agent-graph-result"><figcaption><strong>Computed processed Raman signal{source.syntheticDemo ? ' · synthetic demonstration' : ''}</strong><span>{result?.processingAlgorithmVersion} · existing spike filter, baseline and smoothing operations</span></figcaption><div className="agent-graph-plot"><Graph type="raman" externalData={processed} height="100%" xAxisLabel="Raman shift (cm⁻¹)" yAxisLabel={source.yLabel} primarySeriesLabel="Computed processed Raman signal" showBackground={false} showCalculated={false} showResidual={false} showReferencePeaks={peaks.length > 0}
      peakMarkers={peaks.map(p => ({ position: p.position, intensity: typeof p.intensity === 'number' ? p.intensity : 0, fwhm: typeof p.fwhm === 'number' ? p.fwhm : undefined, label: `${p.position} cm⁻¹` }))} selectedPeakPosition={selected?.position} /></div>
      <div className="agent-citations" role="group" aria-label="Inspect computed Raman peaks">{peaks.map(p => <button key={p.id} type="button" className="agent-citation" aria-pressed={selected?.id === p.id} onClick={() => onSelect({ kind: 'evidence', id: p.evidenceId, featureId: p.id })}>{p.position} cm⁻¹</button>)}</div>
      <p className="agent-graph-footer">Computed peaks, not confirmed mode assignments. FWHM is a half-height estimate, not a fit. Scientific validation: NOT_RUN. {selected ? `Selected peak: ${selected.position} cm⁻¹` : 'Select a peak below the graph or inspect its measurement table.'}</p></figure>}
  </div>;
}
