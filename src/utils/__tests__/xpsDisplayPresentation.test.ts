import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatXpsIntensity, formatXpsPosition, formatXpsPeakLabel, formatXpsPeakInspection } from '../xpsDisplayFormatting';
import { getLabeledMarkerPositions, getXrdMarkerLegend } from '../../components/ui/Graph';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ScientificFeatureTable } from '../../components/workspace/ScientificFeatureTable';

// Reuse accepted computed evidence; no new spectral fixtures or processing campaign.
const evidence=JSON.parse(readFileSync('tmp/xps-survey-screening/numerical-evidence.json','utf8'));
const markers=evidence[0].peaks.map((p: any)=>({ position:p.bindingEnergy,intensity:p.intensity,label:`Peak at ${p.bindingEnergy} eV`,role:'selected' as const }));
describe('XPS display-only formatting and marker layout',()=>{
  it('binds inspection announcements to the selected recorded peak, including missing widths',()=>{
    const recorded=evidence[0].peaks[0];
    const peak={position:recorded.bindingEnergy,intensity:recorded.intensity,fwhm:recorded.fwhm};
    expect(formatXpsPeakInspection(peak,'Processed Counts (a.u.)')).toBe('Peak candidate 795.40 eV · Intensity 39.88 Processed Counts (a.u.) · FWHM 9.02 eV');
    expect(formatXpsPeakInspection({...peak,fwhm:undefined},'Counts')).toContain('FWHM unavailable');
  });
  it('keeps the complete rounded XPS table keyboard-scrollable without altering measurements',()=>{
    const before=JSON.stringify(evidence);
    const features=evidence[0].peaks.map((p: any)=>({position:p.bindingEnergy,intensity:p.intensity,fwhm:p.fwhm,label:`Peak at ${p.bindingEnergy} eV`}));
    const html=renderToStaticMarkup(React.createElement(ScientificFeatureTable,{features,technique:'xps'}));
    expect(html).toContain('tabindex="0"'); expect(html).toContain('aria-label="XPS peak measurements"');
    expect(html).toContain('795.40'); expect(html).toContain('39.88'); expect(html.match(/<tr /g)).toHaveLength(6);
    expect(JSON.stringify(evidence)).toBe(before);
  });
  it('uses bounded display strings while preserving source values and missing measurements',()=>{
    const before=JSON.stringify(evidence);
    expect(formatXpsIntensity(evidence[0].peaks[0].intensity)).toBe('39.88');
    expect(formatXpsPosition(evidence[0].peaks[0].bindingEnergy)).toBe('795.40');
    expect(formatXpsIntensity(0.00012345)).toBe('1.23e-4');
    expect(formatXpsIntensity(100)).toBe('100'); expect(formatXpsIntensity(undefined)).toBe('—');
    expect(formatXpsIntensity(NaN)).toBe('—');
    expect(formatXpsPeakLabel('Peak at 795.4 eV',795.4)).toBe('Peak at 795.40 eV');
    expect(formatXpsPeakLabel('Supplied reference',795.4)).toBe('Supplied reference');
    expect(JSON.stringify(evidence)).toBe(before);
  });
  it('connects selectable table rows to the same recorded measurements',()=>{
    const features=evidence[0].peaks.map((p: any)=>({position:p.bindingEnergy,intensity:p.intensity,fwhm:p.fwhm,label:`Peak at ${p.bindingEnergy} eV`}));
    const selected=features[1];
    const html=renderToStaticMarkup(React.createElement(ScientificFeatureTable,{features,technique:'xps',selectedPosition:selected.position,onSelectFeature:()=>{}}));
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html.match(/tabindex="0"/g)).toHaveLength(6);
    expect(html).toContain(formatXpsIntensity(selected.intensity));
  });
  it.each([235,307,638,1100])('suppresses label collisions inside a %s px reversed plot without changing peaks',width=>{
    const before=structuredClone(markers); const positions=getLabeledMarkerPositions('xps',markers,width,[0,1200]);
    const intervals=[...positions].map(pos=>{
      const m=markers.find((m: any)=>m.position===pos)!; const center=(1-pos/1200)*(width-108);
      const textWidth=formatXpsPeakLabel(m.label,m.position)!.length*6+8;
      return [center-textWidth/2,center+textWidth/2];
    }).sort((a,b)=>a[0]-b[0]);
    for(let i=0;i<intervals.length;i++){ expect(intervals[i][0]).toBeGreaterThanOrEqual(0); expect(intervals[i][1]).toBeLessThanOrEqual(width-108);if(i)expect(intervals[i][0]-intervals[i-1][1]).toBeGreaterThanOrEqual(6); }
    expect(markers).toEqual(before); expect(markers).toHaveLength(5);
  });
  it('recalculates visible labels from the viewport rather than prioritizing off-screen peaks',()=>{
    const labels=getLabeledMarkerPositions('xps',markers,800,[500,600]);
    expect([...labels]).toEqual([531.8]);
    expect(getLabeledMarkerPositions('xps',markers,800,[0,100]).size).toBe(0);
  });
  it('leaves the existing FTIR/Raman persistent-label policy unchanged',()=>{
    expect([...getLabeledMarkerPositions('ftir',markers)]).toHaveLength(3);
    expect([...getLabeledMarkerPositions('raman',markers)]).toHaveLength(3);
  });
});


it('W1 feature markers remain distinct from actual reference overlays', () => {
  const before = structuredClone(markers);
  expect(getXrdMarkerLegend(markers)).toBe('Feature markers');
  const reference = { ...markers[0], referenceName: 'Recorded reference', referenceId: 'recorded-ref' };
  expect(getXrdMarkerLegend([reference])).toBe('Reference: Recorded reference');
  expect(getXrdMarkerLegend([markers[0], reference])).toBe('Feature and reference markers');
  expect(markers).toEqual(before);
});
