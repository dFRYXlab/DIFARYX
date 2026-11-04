import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { getXrdTooltipRows, placeXrdTooltip, XrdScientificTooltip, PeakMarkerDot } from '../Graph';

vi.mock('recharts', async original => ({ ...await original<any>(),
  usePlotArea: () => ({ x: 80, y: 18, width: 560, height: 300 }),
  useXAxisScale: () => (value: number) => 80 + value * 5,
  useYAxisScale: () => (value: number) => 318 - value * 2,
}));

const sample = (x: number, y: number, dataKey = 'observed', name = dataKey) => ({ dataKey, name, value: y, payload: { x } });
const bounds = { x: 80, y: 18, width: 560, height: 300 };
const box = { width: 196, height: 62 };
const overlaps = (position: { x: number; y: number }, point: { x: number; y: number }) =>
  point.x + 10 > position.x && point.x - 10 < position.x + box.width
  && point.y + 10 > position.y && point.y - 10 < position.y + box.height;

describe('XRD exact sampled-coordinate tooltip', () => {
  it('clears XRD marker selection at the focused marker on Escape', () => {
    const onInspect=vi.fn(),onHover=vi.fn();
    const marker=PeakMarkerDot({cx:100,cy:50,type:'xrd',payload:{x:35.5,observed:90},peakMarkers:[{id:'saved-feature',position:35.5,intensity:90}],selectedPosition:35.5,onInspect,onHover}) as React.ReactElement<{onKeyDown:(event:unknown)=>void}>;
    const event={key:'Escape',preventDefault:vi.fn(),stopPropagation:vi.fn()};marker.props.onKeyDown(event);
    expect(onInspect).toHaveBeenCalledExactlyOnceWith(null);expect(onHover).toHaveBeenCalledExactlyOnceWith(null);
    expect(event.preventDefault).toHaveBeenCalledOnce();expect(event.stopPropagation).toHaveBeenCalledOnce();
  });
  it('preserves paired sample X/Y near a marker instead of snapping X alone', () => {
    const payload = Object.freeze([Object.freeze(sample(35.512345, 87.654321))]);
    expect(getXrdTooltipRows(payload)[0]).toMatchObject({ x: 35.512345, y: 87.654321 });
    const html = renderToStaticMarkup(<XrdScientificTooltip active payload={payload} xLabel="2θ (°)" yLabel="Intensity (a.u.)"
      selectedPeak={{ id: 'feature', position: 35.6, intensity: 100 }} />);
    expect(html).toContain('35.512'); expect(html).toContain('87.65');
    expect(html).not.toContain('35.600');
    expect(payload[0].payload.x).toBe(35.512345); expect(payload[0].value).toBe(87.654321);
  });

  it.each(['Raw source data', 'Saved processed data'])('keeps exact %s layer identity, units and display precision', name => {
    const html = renderToStaticMarkup(<XrdScientificTooltip active payload={[sample(0, 0)]}
      primaryLabel={name} xLabel="2θ (°)" yLabel="Counts (cps)" />);
    expect(html).toContain(name); expect(html).toContain('2θ (°)'); expect(html).toContain('Counts (cps)');
    expect(html).toContain('0.000'); expect(html).toContain('0.00');
    expect(html).toContain('pointer-events-none');
  });

  it('retains every actual visible finite series including zero and negative values', () => {
    const rows = getXrdTooltipRows([sample(35, 0), sample(35, -2.3456, 'baseline', 'Baseline'),
      sample(35, 1.23456, 'overlay', 'Specimen B'), { dataKey: '__ref_anchor', value: 50, payload: { x: 35 } }],
    [{ id: 'overlay', name: 'Specimen B', data: [{ x: 35, y: 1.23456 }] }]);
    expect(rows).toHaveLength(3); expect(rows.map(row => row.y)).toEqual([0, -2.3456, 1.23456]);
  });

  it('exposes original per-series X only from exact native samples, never a tolerance join', () => {
    const overlays = Object.freeze([{ id: 'b', name: 'B', data: Object.freeze([{ x: 35.2, y: 20 }]) }]);
    const payload = [sample(35, 10), sample(35.2, 20, 'b', 'B')];
    const original = JSON.stringify({ payload, overlays });
    const rows = getXrdTooltipRows(payload, overlays as any);
    expect(rows.map(row => [row.x, row.y])).toEqual([[35, 10], [35.2, 20]]);
    const html = renderToStaticMarkup(<XrdScientificTooltip active payload={payload} overlays={overlays as any}
      xLabel="2θ (°)" yLabel="Intensity (a.u.)" />);
    expect(html).toContain('35.000'); expect(html).toContain('35.200'); expect(html).toContain('original samples');
    expect(JSON.stringify({ payload, overlays })).toBe(original);
  });

  it('does not invent coordinates for missing or nonfinite payloads', () => {
    expect(getXrdTooltipRows([{ value: 1 }, sample(NaN, 1), sample(1, Infinity), { ...sample(1, 1), value: '1' }])).toEqual([]);
    expect(getXrdTooltipRows([sample(35, 22, 'b')], [{ id: 'b', name: 'B', data: [{ x: 35.2, y: 20 }] }])).toEqual([]);
    expect(renderToStaticMarkup(<XrdScientificTooltip active={false} payload={[sample(1, 2)]} xLabel="X" yLabel="Y" />)).toBe('');
  });
});

describe('XRD plot-bound tooltip placement', () => {
  it.each([
    ['left', { x: 80, y: 160 }], ['right', { x: 640, y: 160 }],
    ['top', { x: 360, y: 18 }], ['bottom', { x: 360, y: 318 }],
    ['top-right apex', { x: 640, y: 18 }], ['bottom-left', { x: 80, y: 318 }],
    ['top-left', { x: 80, y: 18 }], ['bottom-right', { x: 640, y: 318 }],
  ])('keeps %s tooltip within the real plot and clear of the sampled point', (_label, point) => {
    const position = placeXrdTooltip(bounds, point, box);
    expect(position.x).toBeGreaterThanOrEqual(bounds.x); expect(position.y).toBeGreaterThanOrEqual(bounds.y);
    expect(position.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(position.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    expect(overlaps(position, point)).toBe(false);
  });

  it('tries a different quadrant to avoid a selected feature or cursor exclusion', () => {
    const anchor = { x: 300, y: 180 }, selected = { x: 350, y: 130 };
    const position = placeXrdTooltip(bounds, anchor, box, [selected]);
    expect(overlaps(position, anchor)).toBe(false); expect(overlaps(position, selected)).toBe(false);
  });

  it('clamps as a last resort for a small plot without changing any scientific values', () => {
    const small = { x: 80, y: 18, width: 210, height: 90 };
    const point = Object.freeze({ x: 180, y: 62 });
    const position = placeXrdTooltip(small, point, box);
    expect(position.x).toBeGreaterThanOrEqual(80); expect(position.x + box.width).toBeLessThanOrEqual(290);
    expect(position.y).toBeGreaterThanOrEqual(18); expect(position.y + box.height).toBeLessThanOrEqual(108);
    expect(point).toEqual({ x: 180, y: 62 });
  });
});
