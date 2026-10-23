/** Source metadata guards for survey screening; never infer energy units from values. */
export function assertXpsSourceAxes(xLabel: string | undefined, yLabel: string | undefined): void {
  if (!xLabel || !/binding[\s_-]*energy/i.test(xLabel) || !/\beV\b/i.test(xLabel) || /keV|kinetic/i.test(xLabel)) {
    throw new Error('INCOMPATIBLE_XPS_INPUT: Survey screening requires an explicitly labeled binding-energy axis in eV.');
  }
  if (!yLabel || !/counts?|intensity|cps/i.test(yLabel) || !/counts?|cps|a\.?u\.?|arbitrary/i.test(yLabel)) {
    throw new Error('INCOMPATIBLE_XPS_INPUT: Establish count, count-rate or arbitrary intensity units before survey screening.');
  }
}

/** Validate every raw pair before any shared finite-point guard can omit data. */
export function assertXpsSourcePoints(points: ReadonlyArray<{ x: number; y: number }>): void {
  if (!Array.isArray(points)) throw new Error('INVALID_SCIENTIFIC_INPUT: Missing XPS source arrays.');
  let direction = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error(`INVALID_SCIENTIFIC_INPUT: Non-finite XPS source point at index ${i}.`);
    if (i > 0) {
      const step = Math.sign(p.x - points[i - 1].x);
      if (!step || (direction && step !== direction)) throw new Error('INVALID_SCIENTIFIC_INPUT: Binding energies must be strictly monotonic without duplicates.');
      direction = step;
    }
  }
}
