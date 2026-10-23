import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PeakMarkerDot } from '../../components/ui/Graph';
import { ScientificFeatureTable } from '../../components/workspace/ScientificFeatureTable';
import { resolveXrdInspectionFeature, getXrdWidthLimitation } from '../../components/workspace/TechniqueWorkspaceShell';

// Accepted historical evidence is read only; no replacement Result or scientific commit.
const accepted = JSON.parse(readFileSync('tmp/w2a-xrd-processing-acceptance/preflight-numerical.json', 'utf8'));
const features = accepted.peaks.map((peak: any) => ({...peak, technique:'xrd' as const}));

describe('W2-B existing XRD inspection primitives', () => {
  it('resolves exactly one recorded feature identity and leaves measurements unchanged', () => {
    const before=JSON.stringify(features);
    expect(resolveXrdInspectionFeature(features, features[2].id)).toBe(features[2]);
    expect(resolveXrdInspectionFeature(features, 'missing')).toBeNull();
    expect(resolveXrdInspectionFeature(features, null)).toBeNull();
    expect(resolveXrdInspectionFeature([{...features[0],id:undefined}], features[0].id)).toBeNull();
    expect(resolveXrdInspectionFeature([...features,{...features[0]}],features[0].id)).toBeNull();
    expect(resolveXrdInspectionFeature([...features,{...features[0],id:'another'}],features[0].id)).toBeNull();
    expect(resolveXrdInspectionFeature([{...features[0],position:NaN}],features[0].id)).toBeNull();
    expect(JSON.stringify(features)).toBe(before);
  });

  it('reuses graph click, Enter and Space inspection with XRD units and recorded width', () => {
    const peak=features[2]; const onInspect=vi.fn();
    const marker:any=PeakMarkerDot({cx:100,cy:50,payload:{x:peak.position,observed:peak.intensity},peakMarkers:[peak],type:'xrd',onInspect});
    expect(marker.props.role).toBe('button'); expect(marker.props.tabIndex).toBe(0);
    expect(marker.props['aria-label']).toBe('Inspect peak at 35.56 ° 2θ');
    const html=renderToStaticMarkup(<svg>{marker}</svg>);
    expect(html).toContain('FWHM 1.338 ° 2θ'); expect(html).not.toContain('eV');
    const event={stopPropagation:vi.fn(),preventDefault:vi.fn(),key:'Enter'};
    marker.props.onClick(event); marker.props.onKeyDown(event); marker.props.onKeyDown({...event,key:' '});
    expect(onInspect.mock.calls).toEqual([[35.56],[35.56],[35.56]]);
  });

  it('does not snap a selectable XRD marker to a neighbouring source point', () => {
    const peak=features[2]; const onInspect=vi.fn();
    expect(PeakMarkerDot({cx:100,cy:50,payload:{x:peak.position+0.01,observed:peak.intensity},peakMarkers:[peak],type:'xrd',onInspect})).toBeNull();
    expect(onInspect).not.toHaveBeenCalled();
  });

  it('retains the existing XPS hover, click and keyboard inspection contract', () => {
    const onInspect=vi.fn(); const onHover=vi.fn();
    const marker:any=PeakMarkerDot({cx:100,cy:50,payload:{x:531.8,observed:80},peakMarkers:[{position:531.8,intensity:80,fwhm:2}],type:'xps',onInspect,onHover});
    expect(marker.props['aria-label']).toBe('Inspect peak at 531.80 eV');
    marker.props.onFocus(); marker.props.onMouseEnter(); marker.props.onBlur(); marker.props.onMouseLeave();
    expect(onHover.mock.calls).toEqual([[531.8],[531.8],[null],[null]]);
    const event={stopPropagation:vi.fn(),preventDefault:vi.fn(),key:'Enter'};
    marker.props.onClick(event); marker.props.onKeyDown(event);
    expect(onInspect.mock.calls).toEqual([[531.8],[531.8]]);
  });

  it('separates XRD keyboard focus restoration from pointer activation using the existing marker', () => {
    const peak=features[2]; const onInspect=vi.fn(); const onKeyboardInspect=vi.fn();
    const marker:any=PeakMarkerDot({cx:100,cy:50,payload:{x:peak.position,observed:peak.intensity},peakMarkers:[peak],type:'xrd',onInspect,onKeyboardInspect});
    expect(marker.props['data-xrd-peak-position']).toBe(peak.position);
    const event={stopPropagation:vi.fn(),preventDefault:vi.fn(),key:'Enter'};
    marker.props.onClick(event); marker.props.onKeyDown(event); marker.props.onKeyDown({...event,key:' '});
    expect(onInspect.mock.calls).toEqual([[peak.position]]);
    expect(onKeyboardInspect.mock.calls).toEqual([[peak.position],[peak.position]]);
  });

  it.each([{id:undefined},{referenceId:'reference'},{referenceName:'Recorded reference'},{referencePosition:35.56}])('does not make a preloaded or reference marker selectable: %j', boundary => {
    const peak={...features[2],...boundary}; const onInspect=vi.fn();
    const marker:any=PeakMarkerDot({cx:100,cy:50,payload:{x:peak.position,observed:peak.intensity},peakMarkers:[peak],type:'xrd',onInspect});
    expect(marker.props.role).toBeUndefined(); expect(marker.props.onClick).toBeUndefined();
    expect(onInspect).not.toHaveBeenCalled();
  });

  it('uses ID selection in the accessible table and preserves the accepted display values', () => {
    const before=JSON.stringify(features);
    const html=renderToStaticMarkup(<ScientificFeatureTable features={features} technique="xrd" selectedFeatureId={features[2].id} onSelectFeature={()=>{}}/>);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html.match(/tabindex="0"/g)).toHaveLength(6);
    expect(html).toContain('XRD peak measurements'); expect(html).toContain('FWHM estimate (° 2θ)');
    for(const value of ['35.56','100.0','1.338','2.523']) expect(html).toContain(value);
    expect(JSON.stringify(features)).toBe(before);
  });

  it('never substitutes generic width for a missing XRD FWHM, SNR or confidence', () => {
    const html=renderToStaticMarkup(<ScientificFeatureTable features={[{id:'missing',position:30,width:123.456}]} technique="xrd"/>);
    expect(html).not.toContain('123.456'); expect(html.match(/>—</g)?.length).toBeGreaterThanOrEqual(5);
    expect(html).not.toContain('%');
  });

  it('requires both half-height crossings and rejects floor widths without changing recorded measurements', () => {
    const feature={id:'recorded',position:30,intensity:100,fwhm:0.4}; const before=structuredClone(feature);
    const truncated=[{x:29.8,y:60},{x:29.9,y:80},{x:30,y:100},{x:30.1,y:80},{x:30.2,y:60}];
    expect(getXrdWidthLimitation(feature,truncated)).toContain('both half-height crossings');
    const bounded=truncated.map((point,i)=>({...point,y:i===0||i===4?40:point.y}));
    expect(getXrdWidthLimitation(feature,bounded)).toBeNull();
    expect(getXrdWidthLimitation({...feature,fwhm:0.05},bounded)).toContain('minimum breadth floor');
    expect(getXrdWidthLimitation(feature)).toContain('evidence are unavailable');
    expect(getXrdWidthLimitation({...feature,fwhm:undefined},bounded)).toContain('no finite recorded width');
    expect(feature).toEqual(before);
  });
});
