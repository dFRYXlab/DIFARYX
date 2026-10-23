import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { getDataset, type ProcessingRun } from '../../../data/demoProjects';
import { exactXrdSourcePoint, XrdPointTable, XrdScientificDataInspection, xrdInspectionNumber } from '../XrdScientificDataInspection';

// Same ephemeral hook-double pattern as existing workspace tests; no DOM harness or persistence.
const hooks = vi.hoisted(() => ({ states: [] as any[], index: 0 }));
vi.mock('react', async original => {
  const actual: any = await original();
  return { ...actual, useMemo: (fn: () => unknown) => fn(), useState: (initial: any) => {
    const index = hooks.index++;
    if (!(index in hooks.states)) hooks.states[index] = initial;
    return [hooks.states[index], (next: any) => { hooks.states[index] = next; }];
  } };
});
const accepted = JSON.parse(readFileSync('tmp/w2a-xrd-processing-acceptance/preflight-numerical.json', 'utf8'));
const source = getDataset(accepted.datasetId)!;
function find(node: any, predicate: (node: any) => boolean): any {
  if (!node || typeof node !== 'object') return undefined;
  if (predicate(node)) return node;
  for (const child of [node.props?.children].flat(Infinity)) { const found = find(child, predicate); if (found) return found; }
}
function renderView(props: React.ComponentProps<typeof XrdScientificDataInspection>) {
  hooks.index = 0;
  return XrdScientificDataInspection(props);
}
beforeEach(() => { hooks.states = []; hooks.index = 0; });

it('exposes all 420 original source points in original order without mutating their precision', () => {
  const before = JSON.stringify(source.dataPoints);
  const html = renderToStaticMarkup(<XrdPointTable kind="Raw" points={source.dataPoints} />);
  expect(source.dataPoints).toHaveLength(420);
  expect(createHash('sha256').update(JSON.stringify(source.dataPoints)).digest('hex')).toBe(accepted.sourceSha256Before);
  expect((html.match(/scope="row"/g) ?? [])).toHaveLength(420);
  expect(html).toContain('420 raw points');
  expect(html.indexOf('>1</th>')).toBeLessThan(html.indexOf('>420</th>'));
  expect(JSON.stringify(source.dataPoints)).toBe(before);
});

it('preserves acquisition order and makes exact stored precision keyboard accessible through a checkbox', () => {
  const points = Object.freeze([Object.freeze({x:30, y:1.23456789012345}), Object.freeze({x:10, y:0})]);
  let tree = XrdPointTable({kind:'Raw', points});
  const compact = renderToStaticMarkup(tree);
  expect(compact.indexOf('>30</td>')).toBeLessThan(compact.indexOf('>10</td>'));
  expect(compact).toContain('title="1.23456789012345"');
  find(tree, node => node.type === 'input').props.onChange({target:{checked:true}});
  hooks.index = 0; tree = XrdPointTable({kind:'Raw', points});
  expect(renderToStaticMarkup(tree)).toContain('>1.23456789012345</td>');
});

it('handles missing, empty and nonfinite arrays without substituting zero', () => {
  expect(renderToStaticMarkup(<XrdPointTable kind="Processed" />)).toContain('array unavailable');
  expect(renderToStaticMarkup(<XrdPointTable kind="Processed" points={[]} />)).toContain('No recorded points');
  expect(xrdInspectionNumber(NaN)).toBe('Unavailable');
  expect(xrdInspectionNumber(Infinity, true)).toBe('Unavailable');
  expect(xrdInspectionNumber(0, true)).toBe('0');
});

it('links only unique exact coordinates, independently of array indices; cropping and ambiguity fail safely', () => {
  const raw = [{x:10,y:12},{x:20,y:25},{x:30,y:33}];
  expect(exactXrdSourcePoint(raw,[{x:20,y:100}],20)).toEqual({point:raw[1],index:1});
  expect(exactXrdSourcePoint(raw,[{x:20.001,y:100}],20)).toBeNull();
  expect(exactXrdSourcePoint([...raw,{x:20,y:26}],[{x:20,y:100}],20)).toBeNull();
  expect(exactXrdSourcePoint(raw,[{x:20,y:100},{x:20,y:70}],20)).toBeNull();
  expect(exactXrdSourcePoint([{x:20.0004,y:25}], [{x:20,y:100}],20)).toBeNull();
  expect(exactXrdSourcePoint([{x:20,y:NaN}], [{x:20,y:100}],20)).toBeNull();
});

it('separates recorded output from raw data and exposes no reconstructed intermediate arrays or scientific action', () => {
  // In-memory projection only, using accepted features; never a replacement persisted Result.
  const run = {id:'inspection-test-only',datasetId:source.id,technique:'XRD',parameters:{wavelength:1.5406},
    processingAlgorithmVersion:'xrd-browser-workspace-3', outputData:[{x:35.56,y:100}],detectedFeatures:accepted.peaks} as ProcessingRun;
  const props = {datasetId:source.id, sourceName:source.fileName, rawPoints:source.dataPoints,
    recordedRun:run, selectedFeature:{...accepted.peaks[2],id:`${run.id}-peak-2`,technique:'xrd' as const},children:<p>Existing peak table</p>};
  const before = JSON.stringify({source,run});
  let tree = renderView(props);
  const html = renderToStaticMarkup(tree);
  expect(html).toContain('display-derived'); expect(html).toContain('Bragg'); expect(html).toContain('1.5406');
  expect(html).toContain('exact coordinate lookup'); expect(html).toContain('not recorded');
  expect(html).toContain('separate original feature ID is not persisted');
  find(tree,node => node.type === 'button' && node.props.children === 'Processed data').props.onClick();
  tree = renderView(props);
  expect(find(tree,node => node.type === XrdPointTable).props.points).toBe(run.outputData);
  expect(renderToStaticMarkup(tree)).toContain('intermediate arrays are not recorded');
  find(tree,node => node.type === 'button' && node.props.children === 'Raw data').props.onClick();
  tree = renderView(props);
  expect(find(tree,node => node.type === XrdPointTable).props.points).toBe(source.dataPoints);
  expect(JSON.stringify({source,run})).toBe(before);
  expect(renderToStaticMarkup(tree)).not.toMatch(/Reprocess|Save result|Delete/);
});

it('rejects a mismatched saved dataset and never treats display labels as a raw-point link', () => {
  const run = {id:'wrong',datasetId:'other',technique:'XRD',parameters:{},outputData:[{x:35.56,y:100}]} as ProcessingRun;
  const tree=renderView({datasetId:source.id,sourceName:source.fileName,rawPoints:source.dataPoints,recordedRun:run,selectedFeature:null,children:null});
  expect(renderToStaticMarkup(tree)).toContain('No matching recorded processed array');
  expect(exactXrdSourcePoint(source.dataPoints,undefined,35.56)).toBeNull();
});
