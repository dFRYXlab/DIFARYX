import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
import {getXrdTooltipRows,XrdScientificTooltip,placeXrdTooltip} from '../Graph';
vi.mock('recharts',async original=>({...await original<any>(),usePlotArea:()=>({x:80,y:18,width:560,height:300}),useXAxisScale:()=>((x:number)=>80+x*5),useYAxisScale:()=>((y:number)=>318-y*2)}));
const entry=(x:number,y:number,key='observed',index?:number)=>({dataKey:key,name:key,value:y,payload:{x,__sourceIndex:index}});
describe('WO04 exact series/sample authority without tolerance joins',()=>{
 it('rejects the frozen Task03 legacy-joined unequal-grid payload instead of claiming an exact measurement',()=>{
  const overlays=[{id:'b',name:'B',data:[{x:35.2,y:20}]}];const payload=[entry(35,10),entry(35,20,'b')];const before=JSON.stringify({overlays,payload});
  expect(getXrdTooltipRows(payload,overlays).map(r=>[r.x,r.y])).toEqual([[35,10]]);
  const html=renderToStaticMarkup(<XrdScientificTooltip active payload={payload} overlays={overlays} xLabel="2θ (°)" yLabel="Intensity (a.u.)"/>);
  expect(html).toContain('Exact sample unavailable');expect(html).not.toContain('35.200');expect(JSON.stringify({overlays,payload})).toBe(before);
 });
 it('never selects a nearby or same-Y different-X sample',()=>{
  const overlays=[{id:'b',name:'B',data:[{x:34.99,y:20},{x:35.01,y:20}]}];
  expect(getXrdTooltipRows([entry(35,20,'b')],overlays)).toEqual([]);
  expect(getXrdTooltipRows([entry(35.01,20,'b')],overlays)[0]).toMatchObject({x:35.01,y:20,sampleIndex:1});
 });
 it('rejects a displaced renderer sample even when its Y coincides with another exact-grid sample',()=>{
  const overlays=[{id:'b',name:'B',data:[{x:34.9,y:20},{x:35,y:20}]}],sources={primary:[{x:35,y:10}]};
  const displaced={...entry(35,20,'b'),payload:{x:35,__seriesSampleIndices:{b:0}}};
  expect(getXrdTooltipRows([displaced],overlays,undefined,sources)).toEqual([]);
  const exact={...entry(35,20,'b'),payload:{x:35,__seriesSampleIndices:{b:1}}};
  expect(getXrdTooltipRows([exact],overlays,undefined,sources)[0]).toMatchObject({x:35,y:20,sampleIndex:1});
  expect(overlays[0].data).toEqual([{x:34.9,y:20},{x:35,y:20}]);
 });
 it('requires a valid renderer provenance index for real overlay context rather than repairing missing identity',()=>{
  const overlays=[{id:'b',name:'B',data:[{x:35,y:20}]}],sources={primary:[{x:35,y:10}]};
  expect(getXrdTooltipRows([entry(35,20,'b')],overlays,undefined,sources)).toEqual([]);
  expect(getXrdTooltipRows([{...entry(35,20,'b'),payload:{x:35,__seriesSampleIndices:{b:'0'}}}],overlays,undefined,sources)).toEqual([]);
 });
 it('validates primary samples by exact recorded pair and source acquisition index',()=>{
  const primary=Object.freeze([Object.freeze({x:35.5123456789,y:-0.000123456789}),Object.freeze({x:20,y:0})]);
  const result=getXrdTooltipRows([entry(35.5123456789,-0.000123456789,'observed',0)],[],'Saved processed data',{primary});
  expect(result[0]).toMatchObject({x:35.5123456789,y:-0.000123456789,sampleIndex:0,name:'Saved processed data'});
  expect(getXrdTooltipRows([entry(35.5123456789,0,'observed',0)],[],undefined,{primary})).toEqual([]);
  expect(getXrdTooltipRows([entry(20,0,'observed',0)],[],undefined,{primary})).toEqual([]);
  expect(primary[0].x).toBe(35.5123456789);expect(primary[0].y).toBe(-0.000123456789);expect(primary[1]).toEqual({x:20,y:0});
 });
 it('does not call index-aligned unequal-X baseline data an exact primary-X measurement',()=>{
  const sources={primary:[{x:35,y:10}],baseline:[{x:35.2,y:-2}]};
  expect(getXrdTooltipRows([entry(35,10,'observed',0),entry(35,-2,'baseline',0)],[],undefined,sources).map(r=>r.key)).toEqual(['observed']);
  expect(sources.baseline).toEqual([{x:35.2,y:-2}]);
 });
 it('rejects duplicate series IDs, reserved-key collisions and ambiguous duplicate samples',()=>{
  expect(getXrdTooltipRows([entry(35,20,'b')],[{id:'b',name:'B',data:[{x:35,y:20}]},{id:'b',name:'other',data:[{x:35,y:20}]}])).toEqual([]);
  expect(getXrdTooltipRows([entry(35,20)],[{id:'observed',name:'collision',data:[{x:35,y:20}]}])).toEqual([]);
  const primary=[{x:35,y:20},{x:35,y:20}];expect(getXrdTooltipRows([entry(35,20)],[],undefined,{primary})).toEqual([]);
  expect(getXrdTooltipRows([entry(35,20,'observed',1)],[],undefined,{primary})[0].sampleIndex).toBe(1);
 });
 it.each([NaN,Infinity,-Infinity])('does not manufacture nonfinite sample values (%s)',bad=>{
  expect(getXrdTooltipRows([entry(35,bad),entry(bad,1)])).toEqual([]);
 });
 it('retains full precision in native attributes while XRD text follows three/two decimal display',()=>{
  const primary=[{x:35.5123456789,y:87.654321987}];const before=JSON.stringify(primary);
  const html=renderToStaticMarkup(<XrdScientificTooltip active payload={[entry(primary[0].x,primary[0].y,'observed',0)]} sourceData={primary} primaryLabel="Raw source data" xLabel="2θ (°)" yLabel="Counts (cps)"/>);
  expect(html).toContain('35.512');expect(html).toContain('87.65');expect(html).toContain('data-sample-x="35.5123456789"');expect(html).toContain('data-sample-y="87.654321987"');expect(html).toContain('data-sample-index="0"');expect(JSON.stringify(primary)).toBe(before);
 });
 it.each(['Counts (cps)','Intensity (a.u.)','Measured native units'])('uses the owning caller unit label without a scientific conversion: %s',unit=>{
  const html=renderToStaticMarkup(<XrdScientificTooltip active payload={[entry(0,-2.345678)]} xLabel="Recorded angle (degree)" yLabel={unit}/>);
  expect(html).toContain(unit);expect(html).toContain('Recorded angle (degree)');expect(html).toContain('-2.35');
 });
 it('keeps a large multi-row box within plot bounds whenever it fits and clear of the sampled apex',()=>{
  const bounds={x:80,y:18,width:560,height:300},point={x:640,y:18},size={width:196,height:140};const pos=placeXrdTooltip(bounds,point,size);
  expect(pos.x).toBeGreaterThanOrEqual(80);expect(pos.y).toBeGreaterThanOrEqual(18);expect(pos.x+196).toBeLessThanOrEqual(640);expect(pos.y+140).toBeLessThanOrEqual(318);expect(pos.x+196).toBeLessThan(point.x-10);
 });
});
