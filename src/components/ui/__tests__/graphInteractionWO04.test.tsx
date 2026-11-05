import React from 'react';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {LineChart,Line,XAxis,YAxis,Tooltip} from 'recharts';
import {Graph,PeakMarkerDot} from '../Graph';
const hooks=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],effects:[] as Array<()=>unknown>,deps:[] as unknown[][],s:0,r:0,e:0}));
vi.mock('react',async original=>{const actual:any=await original();const h={useState:(initial:any)=>{const i=hooks.s++;if(!(i in hooks.states)){let value=typeof initial==='function'?initial():initial;if(value&&typeof value==='object'&&'width'in value&&'height'in value)value={width:800,height:500};hooks.states[i]=value;}return [hooks.states[i],(value:any)=>{hooks.states[i]=typeof value==='function'?value(hooks.states[i]):value;}];},useRef:(initial:any)=>{const i=hooks.r++;return hooks.refs[i]??(hooks.refs[i]={current:initial});},useMemo:(fn:()=>unknown)=>fn(),useEffect:(fn:()=>unknown,deps:any[])=>{const i=hooks.e++;if(!hooks.deps[i]||deps.some((d,j)=>d!==hooks.deps[i][j]))hooks.effects.push(fn);hooks.deps[i]=deps;}};return {...actual,...h,default:{...actual.default,...h}};});
function find(node:any,predicate:(node:any)=>boolean):any{if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children].flat(Infinity)){const result=find(child,predicate);if(result)return result;}return null;}
const data=Object.freeze([Object.freeze({x:10,y:0}),Object.freeze({x:35.5123456789,y:-2.3456789}),Object.freeze({x:80,y:10})]);
function render(props:Partial<React.ComponentProps<typeof Graph>>={}):any{hooks.s=0;hooks.r=0;hooks.e=0;hooks.effects=[];return Graph({type:'xrd',externalData:data as any,height:500,...props});}
const key=(value:string,target:any={closest:()=>null,isContentEditable:false})=>({key:value,target,preventDefault:vi.fn()});
beforeEach(()=>{hooks.states=[];hooks.refs=[];hooks.deps=[];vi.stubGlobal('ResizeObserver',undefined);vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{fn();return 1;});vi.stubGlobal('cancelAnimationFrame',vi.fn());});
afterEach(()=>{vi.unstubAllGlobals();});
describe('WO04 actual shared Graph caller and viewport contracts',()=>{
 it.each([
  ['xrd','2theta (deg)','Intensity (a.u.)',false],['xps','Binding energy (eV)','Counts (cps)',true],
  ['ftir','Wavenumber (cm⁻¹)','Absorbance (a.u.)',true],['ftir','Wavenumber (cm⁻¹)','Transmittance (%)',true],
  ['raman','Raman shift (cm⁻¹)','Intensity (a.u.)',false],
 ] as const)('preserves %s native pairs, order, source labels and axis display (%s/%s)',(type,xLabel,yLabel,reversed)=>{
  const before=JSON.stringify(data);const tree=render({type,xAxisLabel:xLabel,yAxisLabel:yLabel,primarySeriesLabel:'Owned source'});
  expect(find(tree,n=>n.type===LineChart).props.data.map((p:any)=>({x:p.x,y:p.observed}))).toEqual(data);
  expect(find(tree,n=>n.type===XAxis).props.reversed).toBe(reversed);
  expect(find(tree,n=>n.type===XAxis).props.label.value).toBe(xLabel);expect(find(tree,n=>n.type===YAxis).props.label.value).toBe(yLabel);
  expect(JSON.stringify(data)).toBe(before);
 });
 it('does not generate scientific points for an explicitly empty source',()=>{
  const tree=render({externalData:[]});expect(tree.props.children).toBe('No data');expect(find(tree,n=>n.type===LineChart)).toBeNull();
 });
 it('rejects an all-nonfinite source without rewriting it',()=>{
  const points=Object.freeze([Object.freeze({x:NaN,y:1}),Object.freeze({x:Infinity,y:2})]);
  const tree=render({externalData:points as any});expect(tree.props.children).toBe('No data');expect(Number.isNaN(points[0].x)).toBe(true);expect(points[1].x).toBe(Infinity);
 });
 it('keyboard zoom and pan update only display domains and zero restores the original domain',()=>{
  let tree=render();const full=find(tree,n=>n.type===XAxis).props.domain;
  tree.props.onKeyDown(key('+'));tree=render();const zoom=find(tree,n=>n.type===XAxis).props.domain;
  expect(zoom[0]).toBeGreaterThan(full[0]);expect(zoom[1]).toBeLessThan(full[1]);
  tree.props.onKeyDown(key('ArrowRight'));tree=render();const pan=find(tree,n=>n.type===XAxis).props.domain;expect(pan[0]).toBeGreaterThan(zoom[0]);
  tree.props.onKeyDown(key('0'));tree=render();expect(find(tree,n=>n.type===XAxis).props.domain).toEqual(full);expect(data[1]).toEqual({x:35.5123456789,y:-2.3456789});
 });
 it('wheel zoom and double-click reset restore actual source domains without numerical transforms',()=>{
  let tree=render();const domain=find(tree,n=>n.type===XAxis).props.domain;
  const event={deltaY:-100,preventDefault:vi.fn()};tree.props.onWheel(event);tree=render();expect(find(tree,n=>n.type===XAxis).props.domain).not.toEqual(domain);expect(event.preventDefault).toHaveBeenCalledOnce();
  tree.props.onDoubleClick();tree=render();expect(find(tree,n=>n.type===XAxis).props.domain).toEqual(domain);
 });
 it('keeps form controls from triggering graph keyboard commands',()=>{
  let tree=render();const domain=find(tree,n=>n.type===XAxis).props.domain;tree.props.onKeyDown(key('+',{closest:()=>({tagName:'INPUT'}),isContentEditable:false}));tree=render();expect(find(tree,n=>n.type===XAxis).props.domain).toEqual(domain);
 });
 it('Escape clears an exact selected feature through the existing callback',()=>{
  const selected=vi.fn();const tree=render({peakMarkers:[{id:'saved-run-peak-2',position:35.5123456789,intensity:-2.3456789}],selectedPeakPosition:35.5123456789,onPeakSelect:selected});
  const event=key('Escape');tree.props.onKeyDown(event);expect(selected).toHaveBeenCalledExactlyOnceWith(null);expect(event.preventDefault).toHaveBeenCalledOnce();
 });
 it('keyboard feature Enter restores focus to the stable graph owner, not a replaced SVG node',()=>{
  const select=vi.fn(),focus=vi.fn(),querySelector=vi.fn();let props:any={peakMarkers:[{id:'saved-run-peak-1',position:35.5123456789,intensity:-2.3456789}],onPeakSelect:select};
  let tree=render(props);tree.props.ref.current={focus,querySelector};
  const line=find(tree,n=>n.type===Line&&n.props.dataKey==='observed');const dot=line.props.dot({cx:50,cy:60,payload:{x:35.5123456789,observed:-2.3456789}});const marker:any=PeakMarkerDot(dot.props);
  marker.props.onKeyDown({key:'Enter',preventDefault:vi.fn(),stopPropagation:vi.fn()});expect(select).toHaveBeenCalledExactlyOnceWith(35.5123456789);
  tree=render({...props,selectedPeakPosition:35.5123456789});for(const effect of hooks.effects)effect();expect(focus).toHaveBeenCalledOnce();expect(querySelector).not.toHaveBeenCalled();
 });
 it('passes the actual source arrays to XRD tooltip validation without mutating or reordering them',()=>{
  const tree=render({primarySeriesLabel:'Saved processed data'});const props=find(tree,n=>n.type===Tooltip).props.content({active:true,payload:[]}).props;
  expect(props.sourceData).toBe(data);expect(props.primaryLabel).toBe('Saved processed data');expect(data.map(p=>p.x)).toEqual([10,35.5123456789,80]);
 });
});
