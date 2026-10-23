import React, { useMemo, useState } from 'react';
import type { ProcessingRun } from '../../data/demoProjects';
import type { ScientificFeature } from './ScientificFeatureTable';

type Point = Readonly<{ x: number; y: number }>;
type View = 'peaks' | 'raw' | 'processed';
const PAGE_SIZE = 500;

export function xrdInspectionNumber(value: number | undefined, exact = false): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unavailable';
  return exact ? String(value) : Number(value.toPrecision(7)).toString();
}

/** Exact coordinate lookup only. Never interpolate, round coordinates or assume index alignment. */
export function exactXrdSourcePoint(raw: readonly Point[] | undefined, processed: readonly Point[] | undefined, position: number) {
  if (!raw || !processed || !Number.isFinite(position)) return null;
  // Version 3 stores coordinates to three decimals. Link only sources exactly representable
  // at that precision, so output rounding cannot masquerade as an unchanged source point.
  if (raw.some(point => !Number.isFinite(point.x) || Number(point.x.toFixed(3)) !== point.x)) return null;
  const rawMatches = raw.map((point, index) => ({ point, index })).filter(item => item.point.x === position);
  const outputMatches = processed.filter(point => point.x === position);
  if (rawMatches.length !== 1 || outputMatches.length !== 1 || !Number.isFinite(rawMatches[0].point.y)
    || !Number.isFinite(outputMatches[0].y)) return null;
  return rawMatches[0];
}

export function XrdPointTable({ points, kind }: { points?: readonly Point[]; kind: 'Raw' | 'Processed' }) {
  const [exact, setExact] = useState(false);
  const [page, setPage] = useState(0);
  if (!points) return <p className="p-3 text-xs">{kind} numerical array unavailable for this source/run. No array is reconstructed from the graph or current parameters.</p>;
  const pageCount = Math.max(1, Math.ceil(points.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const offset = currentPage * PAGE_SIZE;
  return <div className="space-y-2 p-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p>{points.length} {kind.toLowerCase()} points · recorded array order · point numbers start at 1</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={exact} onChange={event => setExact(event.target.checked)} />Show exact recorded values</label>
    </div>
    <p className="text-[11px] text-text-muted">{kind === 'Raw' ? 'Original source intensity (a.u.), without normalization.' : 'Recorded final output intensity. For xrd-browser-workspace-3 this is max-normalized processed intensity (a.u., maximum 100), not raw instrument intensity or integrated area.'} Compact display rounding is not uncertainty. Exact view shows the stored numeric precision.</p>
    {points.length === 0 ? <p>No recorded points.</p> : <div role="region" aria-label={`${kind} point data`} tabIndex={0} className="max-h-[25rem] overflow-auto rounded border border-border focus-visible:outline focus-visible:outline-primary">
      <table className="w-full text-left tabular-nums text-[11px]">
        <caption className="sr-only">{kind} XRD numerical data, 2θ in degrees and intensity in a.u.</caption>
        <thead className="sticky top-0 bg-surface"><tr><th scope="col" className="p-2">Point</th><th scope="col" className="p-2">2θ (°)</th><th scope="col" className="p-2">{kind === 'Raw' ? 'Source intensity (a.u.)' : 'Processed intensity (a.u.)'}</th></tr></thead>
        <tbody>{points.slice(offset, offset + PAGE_SIZE).map((point, index) => <tr key={offset + index} className="border-t border-border/50">
          <th scope="row" className="p-2 font-normal">{offset + index + 1}</th>
          <td className="p-2" title={xrdInspectionNumber(point.x, true)}>{xrdInspectionNumber(point.x, exact)}</td>
          <td className="p-2" title={xrdInspectionNumber(point.y, true)}>{xrdInspectionNumber(point.y, exact)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {pageCount > 1 && <div className="flex items-center gap-3" aria-label={`${kind} point pages`}>
      <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous points</button>
      <span>Page {currentPage + 1} of {pageCount}</span>
      <button type="button" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next points</button>
    </div>}
  </div>;
}

export function XrdScientificDataInspection({ rawPoints, recordedRun, datasetId, sourceName, selectedFeature, children }: {
  rawPoints?: readonly Point[];
  recordedRun?: ProcessingRun | null;
  datasetId: string;
  sourceName: string;
  selectedFeature: ScientificFeature | null;
  children: React.ReactNode;
}) {
  const [view, setView] = useState<View>('peaks');
  // Caller also checks project/run scope. This guard prevents an incompatible dataset from leaking output.
  const run = recordedRun?.datasetId === datasetId && recordedRun.technique === 'XRD' ? recordedRun : null;
  const processed = run && Array.isArray(run.outputData) ? run.outputData : undefined;
  const coordinatePreservingRun = run?.processingAlgorithmVersion === 'xrd-browser-workspace-3';
  const linked = useMemo(() => coordinatePreservingRun && selectedFeature
    ? exactXrdSourcePoint(rawPoints, processed, selectedFeature.position!) : null, [coordinatePreservingRun, rawPoints, processed, selectedFeature]);
  return <div>
    <nav aria-label="XRD data inspection" className="flex flex-wrap gap-1 border-b border-border p-2">
      {(['peaks', 'raw', 'processed'] as const).map(id => <button key={id} type="button" aria-pressed={view === id}
        onClick={() => setView(id)} className={`rounded px-3 py-1.5 text-xs focus-visible:outline focus-visible:outline-primary ${view === id ? 'bg-primary text-white' : 'hover:bg-surface-hover'}`}>
        {id === 'peaks' ? 'Peaks and calculations' : id === 'raw' ? 'Raw data' : 'Processed data'}
      </button>)}
    </nav>
    <p className="break-words px-3 pt-2 text-[11px] text-text-muted">Dataset: {datasetId || 'unavailable'} · {sourceName}. {run ? `Recorded run: ${run.id} · Algorithm: ${run.processingAlgorithmVersion ?? 'not recorded'}.` : 'No matching recorded processed array available.'} Inspection is read-only.</p>
    {run && <p className="px-3 pt-1 text-[11px] text-text-muted">Recorded runner parameters describe executed browser processing. Fitting, crystallite-size, microstrain and reference-catalogue settings in the broader saved configuration do not establish that those operations ran.</p>}
    {view === 'raw' ? <XrdPointTable key={`raw:${datasetId}`} kind="Raw" points={rawPoints} /> : view === 'processed' ? <>
      <XrdPointTable key={`processed:${run?.id ?? 'missing'}`} kind="Processed" points={processed} />
      <p className="px-3 pb-3 text-[11px] text-text-muted">Baseline, corrected and smoothed intermediate arrays are not recorded by this Demo save contract. The final output is shown independently; row numbers do not imply alignment with raw rows.</p>
    </> : <>
      {children}
      <details className="border-t border-border p-3 text-[11px]" open={Boolean(selectedFeature)}>
        <summary className="cursor-pointer font-semibold focus-visible:outline focus-visible:outline-primary">Measurement and calculation provenance</summary>
        <p className="mt-2">{run ? 'Saved peak position, intensity, breadth and label are recorded values. Reopened feature IDs use the run ID and zero-based peak ordinal; a separate original feature ID is not persisted.' : 'Only actual computed features have measurements. Preloaded annotations are contextual; saved numeric field availability is not established here.'}</p>
        <p>d-spacing on reopened Demo peaks is display-derived using Bragg’s law, d = λ / [2 sin(θ)], with θ = recorded 2θ / 2 in radians. Recorded wavelength: {xrdInspectionNumber(Number(run?.parameters.wavelength), true)} Å. Current parameter edits are not inputs to this calculation.</p>
        <p>Half-height FWHM estimates depend on the processed trace, baseline and smoothing. Missing crossings remain unavailable; retained recorded breadth is not a fitted or instrument-corrected width.</p>
        <p>Numeric prominence, SNR, integrated area, uncertainty, validated assignment and assignment confidence are not recorded in these saved Demo peak rows. Reference candidates and Demo annotations do not establish Miller indices or phase identity.</p>
        {selectedFeature && <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-words">
          <dt>Selected feature</dt><dd>{selectedFeature.id ?? 'Unavailable'}</dd>
          <dt>Peak position</dt><dd>{xrdInspectionNumber(selectedFeature.position, true)} ° 2θ</dd>
          <dt>Processed intensity</dt><dd>{xrdInspectionNumber(selectedFeature.intensity, true)} a.u.{coordinatePreservingRun ? ' (max-normalized)' : ' (representation not established)'}</dd>
          <dt>d-spacing</dt><dd>{xrdInspectionNumber(selectedFeature.dSpacing, true)} Å{run ? ' (display-derived)' : ''}</dd>
          <dt>Linked raw point</dt><dd>{linked ? `${datasetId} / point ${linked.index + 1} at ${xrdInspectionNumber(linked.point.x, true)}° 2θ` : 'Not available: no verified unique exact source-coordinate link.'}</dd>
          <dt>Source intensity</dt><dd>{linked ? `${xrdInspectionNumber(linked.point.y, true)} a.u. (recorded source value, exact coordinate lookup)` : 'Not available'}</dd>
        </dl>}
      </details>
    </>}
  </div>;
}
