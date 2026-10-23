import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inspectXpsRegion } from '../xps/XpsElementAnalysisPanel';
import { getDatasetsByTechnique } from '../../../data/demoProjects';
import { getElementRegionWindow } from '../../../data/xpsReferenceData';
import type { ScientificFeature } from '../ScientificFeatureTable';

// Reuse existing approved source vectors and accepted numerical evidence.
const evidence = JSON.parse(readFileSync('tmp/xps-survey-screening/numerical-evidence.json','utf8'));
describe('XPS-003 canonical region inspection', () => {
  it.each(evidence)('preserves exact source points and candidate measurements for $project', sample => {
    const source = getDatasetsByTechnique(sample.project, 'XPS')[0];
    const features: ScientificFeature[] = sample.peaks.map((p: any) => ({id:p.id,position:p.bindingEnergy,
      intensity:p.intensity,fwhm:p.fwhm,label:`Peak at ${p.bindingEnergy} eV`}));
    const before = JSON.stringify({source,features});
    for (const element of sample.project === 'cofe2o4' ? ['Co','Fe','O'] : ['Cu','Fe','O']) {
      const region = inspectXpsRegion(element, source.dataPoints, features);
      const window = getElementRegionWindow(element)!;
      expect(region.points).toEqual(source.dataPoints.filter(p=>p.x>=window.min && p.x<=window.max));
      expect(region.features).toEqual(features.filter(p=>p.position!>=window.min && p.position!<=window.max));
      for (const point of region.points) expect(source.dataPoints.includes(point)).toBe(true);
      for (const feature of region.features) expect(features.includes(feature)).toBe(true);
      expect(inspectXpsRegion(element,source.dataPoints,features)).toEqual(region);
      expect(inspectXpsRegion(element,[...source.dataPoints].reverse(),features).points).toEqual([...region.points].reverse());
    }
    expect(JSON.stringify({source,features})).toBe(before);
  });
  it('keeps missing or unsupported windows empty without inventing data', () => {
    const source=getDatasetsByTechnique('cofe2o4','XPS')[0];
    expect(inspectXpsRegion('Unsupported',source.dataPoints,[]).points).toEqual([]);
    expect(inspectXpsRegion('Cu',[],[]).points).toEqual([]);
    expect(inspectXpsRegion('Cu',source.dataPoints,[]).features).toEqual([]);
  });
});
