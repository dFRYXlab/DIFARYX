import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { XRD_PHASE_DATABASE } from '../../../data/xrdPhaseDatabase';
import type { ProcessingRun } from '../../../data/demoProjects';
import { search_phase_database, score_phase_candidates, analyze_peak_conflicts } from '../../../agents/xrdAgent/runner';
import { XrdMatchInspection, recordedXrdMatchParameters, xrdReferenceMarkers } from '../xrd/XrdMatchInspection';

const hooks=vi.hoisted(()=>({states:[] as any[],index:0}));
vi.mock('react',async original=>{const actual:any=await original();return {...actual,useState:(initial:any)=>{const i=hooks.index++;if(!(i in hooks.states))hooks.states[i]=initial;return [hooks.states[i],(value:any)=>{hooks.states[i]=value;}];}};});
const accepted=JSON.parse(readFileSync('tmp/w2a-xrd-processing-acceptance/preflight-numerical.json','utf8'));
const saved=():ProcessingRun=>({id:'run-1792155699490-xgamy',datasetId:accepted.datasetId,projectId:accepted.projectId,technique:'XRD',timestamp:'',
  parameters:{runnerParameters:JSON.stringify(accepted.parameters)},outputData:[],detectedFeatures:accepted.peaks,evidence:[],log:[]});
function find(node:any,predicate:(node:any)=>boolean):any {if(!node||typeof node!=='object')return undefined;if(predicate(node))return node;for(const child of [node.props?.children].flat(Infinity)){const hit=find(child,predicate);if(hit)return hit;}}
function tree(props:Partial<React.ComponentProps<typeof XrdMatchInspection>>={}) {hooks.index=0;return XrdMatchInspection({run:saved(),datasetId:accepted.datasetId,sourceUnavailable:false,pending:false,...props});}
beforeEach(()=>{hooks.states=[];hooks.index=0;});

it('uses the five accepted recorded broad features in the unchanged matcher without preprocessing or writes',()=>{
  const before=JSON.stringify({accepted,catalogue:XRD_PHASE_DATABASE});
  expect(accepted.peaks).toHaveLength(5);expect(accepted.peaks.every((peak:any)=>peak.classification==='broad')).toBe(true);
  const results=search_phase_database(accepted.peaks,XRD_PHASE_DATABASE,accepted.parameters.matchTolerance);
  expect(results).toHaveLength(XRD_PHASE_DATABASE.length);
  expect(results.every(result=>result.matches.length===0 && result.missingPeaks.length===result.phase.peaks.length)).toBe(true);
  expect(accepted.candidates).toEqual([]);
  expect(JSON.stringify({accepted,catalogue:XRD_PHASE_DATABASE})).toBe(before);
});

it('keeps distinct observed-reflection matching and deterministic score ordering in the existing algorithm',()=>{
  const silver=XRD_PHASE_DATABASE.find(phase=>phase.id==='silver_ag')!;
  // Existing catalogue-based synthetic matching pattern, isolated in memory; not accuracy evidence.
  const observed=silver.peaks.map((peak,i)=>({id:`matching-${i}`,position:peak.position,intensity:peak.relativeIntensity,rawIntensity:peak.relativeIntensity,prominence:1,fwhm:0.2,dSpacing:peak.dSpacing,classification:'sharp' as const,label:'Synthetic algorithm check'}));
  const result=search_phase_database(observed,[silver],0.1);
  expect(new Set(result[0].matches.map(match=>match.observedPeak.id)).size).toBe(result[0].matches.length);
  const a=score_phase_candidates(result,observed);const b=score_phase_candidates(search_phase_database(observed,[silver],0.1),observed);
  expect(a.map(c=>[c.phase.id,c.score])).toEqual(b.map(c=>[c.phase.id,c.score]));
  const gold=XRD_PHASE_DATABASE.find(phase=>phase.id==='gold_au')!;
  const both=[...observed,...gold.peaks.map((peak,i)=>({...observed[0],id:`gold-${i}`,position:peak.position,intensity:peak.relativeIntensity}))];
  const tied=score_phase_candidates(search_phase_database(both,[silver,gold],0.1),both);
  expect(tied.map(candidate=>candidate.phase.id)).toEqual(['silver_ag','gold_au']);
  expect(tied[0].score).toBe(tied[1].score);
  const alternatives=[a[0],{...a[0],phase:{...silver,id:'isolated-alternative'},score:a[0].score-0.04}];
  expect(analyze_peak_conflicts(alternatives,observed).ambiguousCandidates).toHaveLength(1);
  const one=search_phase_database([observed[0]],[silver],0.1)[0];
  expect(one.matches).toHaveLength(1);expect(one.missingPeaks).toHaveLength(silver.peaks.length-1);
});

it('does not turn an absent saved summary into a completed no-match or silently use UI defaults',()=>{
  const html=renderToStaticMarkup(tree());
  expect(html).toContain('cannot distinguish a completed no-match from unavailable screening');
  expect(html).toContain('recorded');expect(html).toContain('0.1');expect(html).toContain('1.5406');
  expect(html).toContain('not calibrated identity confidence');expect(html).toContain('No separate');
  const missing=saved();missing.parameters={};expect(recordedXrdMatchParameters(missing)).toBeNull();
  missing.parameters.runnerParameters='{bad';expect(recordedXrdMatchParameters(missing)).toBeNull();
  missing.parameters.runnerParameters='[]';expect(recordedXrdMatchParameters(missing)).toBeNull();
});

it('shows saved supporting/conflicting evidence while keeping missing numeric score and exact pairs unavailable',()=>{
  const run=saved();run.matchResult={phase:'Historical screening candidate',claimStatus:'supported',matchedPeaks:3,missingPeaks:['62.8°'],unexplainedPeaks:['20.9°'],caveat:'Qualitative only'};
  const before=JSON.stringify(run);const html=renderToStaticMarkup(tree({run}));
  expect(html).toContain('62.8°');expect(html).toContain('20.9°');expect(html).toContain('not independent phase validation');
  expect(html).toContain('Numeric score, ranked alternatives and exact supporting reflection pairs were not retained');
  expect(JSON.stringify(run)).toBe(before);
  expect(renderToStaticMarkup(tree({run,sourceUnavailable:true}))).not.toContain('Historical screening candidate');
  run.matchResult={phase:'Incomplete historical summary'} as any;
  expect(renderToStaticMarkup(tree({run}))).toContain('Not recorded');
});

it('catalogue search and reference selection only inspect context, with no observed marker or candidate assignment',()=>{
  let view=tree();
  find(view,node=>node.type==='input' && node.props.type==='search').props.onChange({target:{value:'cufe2o4'}});view=tree();
  find(view,node=>node.type==='select').props.onChange({target:{value:'cufe2o4'}});view=tree();
  const html=renderToStaticMarkup(view);
  expect(html).toContain('Reference reflections at Cu Kα');expect(html).toContain('5910028');expect(html).toContain('does not accept a phase');
  expect(html).toContain('not a reconstruction of the historical run');expect(html).not.toContain('data-xrd-peak-position');
  find(view,node=>node.type==='input' && node.props.type==='search').props.onChange({target:{value:'no-such-reference'}});
  expect(renderToStaticMarkup(tree())).toContain('not a scientific no-match decision');
});

it('renders actual candidate reflection objects and ambiguity without relabelling score as scientific confidence',()=>{
  const phase=XRD_PHASE_DATABASE.find(item=>item.id==='silver_ag')!;
  const observed=phase.peaks.map((peak,i)=>({...accepted.peaks[0],id:`isolated-${i}`,position:peak.position,classification:'sharp'}));
  const candidates=score_phase_candidates(search_phase_database(observed,[phase],0.1),observed);
  const result:any={candidates,conflicts:analyze_peak_conflicts(candidates,observed),executionLog:[{step:'search_phase_database',status:'complete',summary:'Existing isolated comparison completed'}]};
  const before=JSON.stringify(result);
  const html=renderToStaticMarkup(tree({runId:'actual-current-run',result,parameters:accepted.parameters}));
  expect(html).toContain('actual-current-run');expect(html).toContain('Recorded supporting observed/reference reflection pairs');
  expect(html).toContain('Reference hkl');expect(html).toContain('screening score');
  expect(JSON.stringify(result)).toBe(before);
});

it('keeps unsupported search distinct from completed screening and does not claim rejection scores were zero',()=>{
  const emptyConflicts={ambiguousCandidates:[],broadFeatures:accepted.peaks,unexplainedPeaks:accepted.peaks};
  const result:any={candidates:[],conflicts:emptyConflicts,executionLog:[{step:'search_phase_database',status:'warning',summary:'Reference matching was disabled for this run.'},{step:'score_phase_candidates',status:'warning',summary:'No candidate produced a non-zero score.'}]};
  let html=renderToStaticMarkup(tree({result}));
  expect(html).toContain('Reference matching was disabled');expect(html).not.toContain('No accepted screening candidate.');
  expect(html).not.toContain('No candidate produced a non-zero score.');expect(html).toContain('does not establish that all scores were zero');
  result.executionLog[0]={step:'search_phase_database',status:'complete',summary:'Searched 0 selected reference phases'};
  html=renderToStaticMarkup(tree({result}));expect(html).toContain('Searched 0');expect(html).toContain('No accepted screening candidate.');
});

it('maps catalogue reflections into the existing reference layer without creating computed feature identities',()=>{
  const before=JSON.stringify(XRD_PHASE_DATABASE);
  const markers=xrdReferenceMarkers('cufe2o4',2);
  expect(markers).toHaveLength(13); expect(markers[2]).toMatchObject({position:35.58,referenceId:'cufe2o4:2',role:'linked',hkl:'(311)'});
  expect(markers.every(marker=>marker.id===undefined && marker.referencePosition===undefined)).toBe(true);
  expect(markers.filter(marker=>marker.role==='linked')).toHaveLength(1);
  expect(xrdReferenceMarkers('missing',null)).toEqual([]);
  expect(xrdReferenceMarkers('cufe2o4',999).some(marker=>marker.role==='linked')).toBe(false);
  expect(JSON.stringify(XRD_PHASE_DATABASE)).toBe(before);
});

it('keyboard reference-row inspection preserves the independently selected observed peak and recorded outcome',()=>{
  const select=vi.fn();
  const run=saved(); run.matchResult={phase:'Copper Ferrite (Cubic)',matchedPeaks:6,claimStatus:'inconclusive',missingPeaks:[],unexplainedPeaks:[],caveat:'Historical summary only'};
  const before=JSON.stringify(run);
  const view=tree({run,referenceId:'cufe2o4',onReferenceChange:vi.fn(),selectedReferenceIndex:2,onSelectReference:select,selectedFeature:{...accepted.peaks[2],technique:'xrd'}});
  const row=find(view,node=>node.type==='tr' && node.props['aria-selected']===true);
  const prevent=vi.fn(); row.props.onKeyDown({key:'Enter',preventDefault:prevent});
  expect(select).toHaveBeenCalledWith(2); expect(prevent).toHaveBeenCalled();
  const html=renderToStaticMarkup(view);
  expect(html).toContain('35.560°'); expect(html).toContain('35.580°'); expect(html).toContain('inconclusive');
  expect(html).toContain('not a historically recorded matched pair'); expect(html).toContain('6 matched reflections');
  expect(JSON.stringify(run)).toBe(before);
});
