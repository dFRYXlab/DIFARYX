import React, { useMemo } from 'react';
import { ArrowLeft, Atom, BookOpen } from 'lucide-react';
import { Graph, type PeakMarker } from '../../ui/Graph';
import { ScientificFeatureTable, type ScientificFeature } from '../ScientificFeatureTable';
import { getElementRegionWindow, getReferencesForElement } from '../../../data/xpsReferenceData';
import { formatXpsPosition } from '../../../utils/xpsDisplayFormatting';
import type { GraphViewportAction } from '../../../utils/graphViewport';

export const XPS_REGIONAL_FITTING_UNAVAILABLE =
  'Regional component fitting is unavailable. The existing path rescaled intensities and widths without optimizing a model. No fitted result, assignment or confidence was produced. Source data and any acknowledged survey result are unchanged.';

/** View-only subset: preserve exact point/feature objects and acquisition order. */
export function inspectXpsRegion(element: string, points: Array<{x: number; y: number}>, features: ScientificFeature[]) {
  const window = getElementRegionWindow(element);
  return { window,
    points: window ? points.filter(p => p.x >= window.min && p.x <= window.max) : [],
    features: window ? features.filter(p => p.position !== undefined && p.position >= window.min && p.position <= window.max) : [],
  };
}

interface XpsElementAnalysisPanelProps {
  element: string;
  spectrumPoints: Array<{x: number; y: number}>;
  features: ScientificFeature[];
  intensityLabel: string;
  spectrumLabel: string;
  sourceLabel: string;
  elements: string[];
  selectedPeakPosition: number | null;
  onPeakSelect: (position: number | null) => void;
  onElementSelect: (element: string) => void;
  onBackToSurvey: () => void;
  viewportCommand?: {sequence: number; action: GraphViewportAction} | null;
  processingError?: string | null;
}

export function XpsElementAnalysisPanel({element, spectrumPoints, features, intensityLabel, spectrumLabel,
  sourceLabel, elements, selectedPeakPosition, onPeakSelect, onElementSelect, onBackToSurvey, viewportCommand, processingError}: XpsElementAnalysisPanelProps) {
  const region = useMemo(() => inspectXpsRegion(element, spectrumPoints, features), [element, spectrumPoints, features]);
  const references = useMemo(() => getReferencesForElement(element), [element]);
  const markers: PeakMarker[] = region.features.map(f => ({position:f.position!, intensity:f.intensity!,
    fwhm:f.fwhm, label:f.label, role:'selected'}));

  return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Atom size={16}/>{element} regional inspection</h3>
        <p className="mt-1 text-xs text-text-muted">{region.window?.label} · {region.window ? `${region.window.min}–${region.window.max} eV` : 'Window unavailable'}</p>
      </div>
      <button type="button" onClick={onBackToSurvey} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1.5 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-primary"><ArrowLeft size={13}/>Back to survey</button>
    </div>
    <label className="flex flex-wrap items-center gap-2 text-xs">Element window
      <select aria-label="Inspect element window" value={element} onChange={e=>onElementSelect(e.target.value)} className="min-w-0 rounded border border-border bg-surface px-2 py-1.5">
        {elements.map(e=><option key={e} value={e}>{getElementRegionWindow(e)?.label ?? e}</option>)}
      </select>
    </label>
    <p className="break-words text-xs text-text-muted">Source: {sourceLabel}. Cropped {spectrumLabel.toLowerCase()}; no independently acquired high-resolution core-level data are established.</p>
    <p className="text-xs text-text-muted">Changing this window inspects existing points and candidates. It does not process, fit, assign chemical states or save scientific evidence.</p>
    <p role="status" className="text-xs text-text-muted">Region inspection: view only. Regional fitting: unavailable.</p>
    {processingError && <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">{processingError}</p>}
    {!region.window || region.points.length < 2 ? <p role="status" className="text-xs">No compatible source points in this reference window.</p> :
      <div className="h-[280px] min-h-[240px] rounded border border-border">
        <Graph key={element} type="xps" height="100%" externalData={region.points} peakMarkers={markers}
          selectedPeakPosition={selectedPeakPosition} onPeakSelect={onPeakSelect} viewportCommand={viewportCommand}
          xAxisLabel="Binding energy (eV)" yAxisLabel={intensityLabel} primarySeriesLabel={`${spectrumLabel} crop`}
          showBackground={false} showCalculated={false} showResidual={false}/>
      </div>}
    <section aria-label="Regional candidate measurements">
      <h4 className="mb-1 text-xs font-semibold">Recorded candidates in this window ({region.features.length})</h4>
      <p className="mb-2 text-xs text-text-muted">Intensity: {intensityLabel}. Positions, intensities and available FWHM are unchanged from the displayed result.</p>
      {region.features.length === 0 ? <p className="text-xs text-text-muted">No recorded candidates are available in this window.</p> :
        <ScientificFeatureTable technique="xps" features={region.features} selectedPosition={selectedPeakPosition}
          onSelectFeature={f=>onPeakSelect(f.position!)}/>}
    </section>
    <p className="rounded border border-border p-2 text-xs text-text-muted">Component fitting, chemical-state interpretation and confidence are unavailable. Survey-window proximity does not identify an element or oxidation state.</p>
    <details className="rounded border border-border p-2 text-xs">
      <summary className="cursor-pointer font-semibold"><BookOpen size={13} className="mr-1 inline"/>Supplied reference energies ({element})</summary>
      <p className="my-2 text-text-muted">Reference context only; these are not measured peaks or assignments.</p>
      <div tabIndex={0} aria-label="Element reference energies" className="overflow-x-auto">
        <table className="w-full text-left"><thead><tr><th className="p-1">Reference state</th><th className="p-1">Core level</th><th className="p-1">BE (eV)</th><th className="p-1">Source</th></tr></thead>
          <tbody>{references.map((r,i)=><tr key={i}><td className="p-1">{r.oxidationState}</td><td className="p-1">{r.coreLevel}</td><td className="p-1">{formatXpsPosition(r.bindingEnergy)}</td><td className="p-1">{r.literatureSource}</td></tr>)}</tbody></table>
      </div>
    </details>
  </div>;
}
