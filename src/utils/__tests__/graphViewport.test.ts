import { describe, expect, it } from 'vitest';
import { nextGraphViewport } from '../graphViewport';

describe('Scientific graph view coordinates', () => {
  it.each([[10, 80], [0, 1200], [400, 4000], [100, 1800]])('zooms a technique range without modifying source coordinates: %s–%s', (min, max) => {
    const full: [number, number] = [min, max];
    const before = [...full]; Object.freeze(full);
    expect(nextGraphViewport(full, null, 'zoomIn')).toEqual([min + (max - min) * 0.1, max - (max - min) * 0.1]);
    expect(full).toEqual(before);
  });
  it('left/right panning follows the displayed direction on XPS/FTIR reversed axes', () => {
    const normal = nextGraphViewport([400, 4000], [1000, 3000], 'panLeft')!;
    const reversed = nextGraphViewport([400, 4000], [1000, 3000], 'panLeft', true)!;
    expect(normal).toEqual([700, 2700]);
    expect(reversed).toEqual([1300, 3300]);
    expect(nextGraphViewport([400, 4000], reversed, 'panRight', true)).toEqual([1000, 3000]);
  });
  it('limits repeated zoom/pan to the source range and reset restores the automatic view', () => {
    let view: [number, number] | null = null;
    for (let count = 0; count < 100; count++) view = nextGraphViewport([10, 80], view, 'zoomIn');
    expect(view![1] - view![0]).toBeCloseTo(70 / 80);
    for (let count = 0; count < 1000; count++) view = nextGraphViewport([10, 80], view, 'panLeft');
    expect(view![0]).toBe(10);
    expect(nextGraphViewport([10, 80], view, 'reset')).toBeNull();
    expect(nextGraphViewport([NaN, 80], null, 'zoomIn')).toBeNull();
  });
});
