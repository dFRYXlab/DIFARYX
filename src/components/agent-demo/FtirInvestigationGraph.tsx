import React from 'react';
import { Graph } from '../ui/Graph';
import type { CanonicalRunSource } from './agentRunFoundation';
import type { AgentRunSession } from '../../types/canonicalScientificRun';
import { ftirInvestigationResult } from '../../services/ftirInvestigation';
import { processedFtirIntensityLabel } from '../../utils/ftirSignalRepresentation';
import { recordedPeaks, type InvestigationSelection } from './investigationModel';

export function FtirInvestigationGraph({ source, session, selection, onSelect }: { source: CanonicalRunSource; session?: AgentRunSession; selection: InvestigationSelection | null; onSelect: (s: InvestigationSelection) => void }) {
  const result = session ? ftirInvestigationResult(session) : undefined;
  const peaks = session ? recordedPeaks(session.evidence) : [], selected = peaks.find(p => p.id === selection?.featureId);
  const processed = result?.signal.wavenumber.map((x, i) => ({ x, y: result.signal.absorbance[i] }));
  return <div data-testid="run-source-graph" data-dataset-id={source.datasetId} data-point-count={source.dataPoints.length}>
    <figure className="agent-graph agent-graph-preview"><figcaption><strong>FTIR original source signal{source.syntheticDemo ? ' · synthetic %T' : ''}</strong><span>{source.sourceLabel} · {source.dataPoints.length} source points · origin: {source.sourceOrigin ?? 'Not established'}</span></figcaption><div className="agent-graph-plot"><Graph type="ftir" externalData={source.dataPoints} height="100%" xAxisLabel={source.xLabel} yAxisLabel={source.yLabel} primarySeriesLabel={source.syntheticDemo ? 'Original synthetic transmittance (%T)' : 'Original source signal'} showBackground={false} showCalculated={false} showResidual={false} showReferencePeaks={false} /></div><p className="agent-graph-footer">Original representation: {source.yLabel}. Decreasing wavenumber display; original acquisition order is retained.</p></figure>
    {processed && <figure className="agent-graph agent-graph-result">
      <figcaption><strong>Computed FTIR absorbance signal{source.syntheticDemo ? ' · derived from synthetic %T' : ''}</strong><span>{result?.parametersUsed.signalTransformation} · {result?.parametersUsed.signalTransformationVersion}</span></figcaption>
      <div className="agent-graph-plot"><Graph type="ftir" externalData={processed} height="100%" xAxisLabel="Wavenumber (cm⁻¹)"
        yAxisLabel={processedFtirIntensityLabel(result?.parametersUsed.normalization)} primarySeriesLabel="Computed processed absorbance"
        showBackground={false} showCalculated={false} showResidual={false} showReferencePeaks={peaks.length > 0}
        peakMarkers={peaks.map(p => ({ position: p.position, intensity: typeof p.intensity === 'number' ? p.intensity : 0,
          fwhm: typeof p.fwhm === 'number' ? p.fwhm : undefined, label: `${p.position} cm⁻¹` }))} selectedPeakPosition={selected?.position} />
      </div>
      <div className="agent-citations" role="group" aria-label="Inspect computed FTIR bands">{peaks.map(p => <button key={p.id} type="button" className="agent-citation" aria-pressed={selected?.id === p.id}
        onClick={() => onSelect({ kind: 'evidence', id: p.evidenceId, featureId: p.id })}>{p.position} cm⁻¹</button>)}</div>
      <p className="agent-graph-footer">Computed bands are screening features. Scientific validation: NOT_RUN. {selected ? `Selected band: ${selected.position} cm⁻¹` : 'Select a band below the graph or inspect its measurement table.'}</p>
    </figure>}
  </div>;
}
