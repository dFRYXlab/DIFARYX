/**
 * xpsC2AConfidenceCounts.test.ts
 *
 * XPS-C2A verification regression suite.
 *
 * Covers the accepted C2A corrections ONLY:
 *   A. Unmatched XPS feature confidence is undefined — never a fabricated 80%.
 *   B. Matched XPS feature preserves the real match confidence.
 *   C. Detected count = active XPS result detected peaks count.
 *   D. Matched count = active XPS result matches count.
 *   E. Label semantics — matches.length is never surfaced as "detected".
 *   F. Co 2p appears in the XPS region selector options.
 *   G. Selecting Co 2p resolves the existing reference-derived Co window.
 *   H. Co 2p regional processing executes on the existing CoFe2O4 source and
 *      the existing fitting/matching path is invoked (no predetermined
 *      oxidation-state conclusion is asserted).
 *   I. C1 continuity is verified by the separate xpsRecordContinuity suite.
 *
 * Frozen boundary: src/agents/xpsAgent/runner.ts is NOT modified.
 */

import { describe, expect, it } from 'vitest';
import {
  fmtConfidence,
  mapXpsDetectedFeatures,
  xpsDetectedMatchedCounts,
} from '../ScientificFeatureTable';
import { runXpsProcessing, type XpsProcessingResult } from '../../../agents/xpsAgent/runner';
import { cofe2o4XpsDemoData } from '../../../data/xpsDemoData';
import { getElementRegionWindow, getRegionWindowByValue } from '../../../data/xpsReferenceData';
import { getWorkspaceParameterControls } from '../../../data/parameterDefinitions';

// Co 2p regional result, computed once through the existing runner.
const CO_REGION_LABEL = getElementRegionWindow('Co')!.label; // 'Co 2p'
const co2pResult: XpsProcessingResult = runXpsProcessing(cofe2o4XpsDemoData, {
  region: CO_REGION_LABEL,
});

describe('XPS-C2A: confidence and count semantics', () => {
  // A — unmatched confidence
  it('keeps unmatched feature confidence undefined and renders the neutral dash — never 80%', () => {
    const matchedPeakIds = new Set(co2pResult.matches.map((m) => m.peakId));
    const unmatched = co2pResult.peaks.filter((p) => !matchedPeakIds.has(p.id));

    // The CoFe2O4 Co 2p region must exercise the unmatched branch.
    expect(unmatched.length).toBeGreaterThan(0);

    const features = mapXpsDetectedFeatures(co2pResult.peaks, co2pResult.matches);
    for (const peak of unmatched) {
      const feature = features.find((f) => f.id === peak.id)!;
      expect(feature.confidence).toBeUndefined();
      expect(fmtConfidence(feature.confidence)).toBe('—');
    }

    // Regression guard: no rendered cell of the table may contain "80%".
    const renderedCells = features.map((f) => fmtConfidence(f.confidence));
    expect(renderedCells).not.toContain('80%');
  });

  // B — matched confidence preserved
  it('preserves the real confidence of every matched feature (0-1, not fabricated)', () => {
    expect(co2pResult.matches.length).toBeGreaterThan(0);
    const features = mapXpsDetectedFeatures(co2pResult.peaks, co2pResult.matches);

    for (const match of co2pResult.matches) {
      const feature = features.find((f) => f.id === match.peakId)!;
      expect(feature.confidence).toBe(match.confidence);
      expect(typeof feature.confidence).toBe('number');
      expect(Number.isFinite(feature.confidence)).toBe(true);
      expect(feature.confidence).toBeGreaterThanOrEqual(0);
      expect(feature.confidence).toBeLessThanOrEqual(1);
    }
  });
  // C / D — Detected / Matched count semantics
  it('reports Detected = active XPS result peaks count and Matched = matches count', () => {
    const counts = xpsDetectedMatchedCounts(co2pResult);
    expect(counts.detected).toBe(co2pResult.peaks.length);
    expect(counts.matched).toBe(co2pResult.matches.length);
    // Detected and Matched are distinct semantic quantities, not aliases.
    expect(counts.matched).toBeLessThanOrEqual(counts.detected);
  });

  it('fails closed to zero counts when no active result exists', () => {
    expect(xpsDetectedMatchedCounts(null)).toEqual({ detected: 0, matched: 0 });
    expect(xpsDetectedMatchedCounts(undefined)).toEqual({ detected: 0, matched: 0 });
  });

  // E — label semantics guard
  it('never surfaces matches.length as the detected count', () => {
    const counts = xpsDetectedMatchedCounts(co2pResult);
    expect(counts.matched).not.toBe(counts.detected);
    expect(counts.detected).toBe(co2pResult.peaks.length);
    expect(counts.matched).toBe(co2pResult.matches.length);
  });
});

describe('XPS-C2A: Co 2p region exposure and processing', () => {
  // F — Co 2p is exposed in the XPS region selector
  it('exposes Co 2p in the XPS regionSelection selector options', () => {
    const control = getWorkspaceParameterControls('xps').find((c) => c.id === 'regionSelection');
    expect(control).toBeDefined();
    expect(control!.options).toContain('Co 2p');
    // Pre-existing regions remain — no removal.
    for (const region of ['Survey', 'C 1s', 'O 1s', 'Si 2p', 'Fe 2p', 'Cu 2p']) {
      expect(control!.options).toContain(region);
    }
  });

  // G — Co 2p resolves the existing reference-derived window
  it('resolves the Co 2p selector value to the existing reference-derived Co window', () => {
    const window = getElementRegionWindow('Co');
    expect(window).toBeDefined();
    expect(window!.label).toBe('Co 2p');
    expect(window!.min).toBeLessThan(window!.max);

    const resolved = getRegionWindowByValue('Co 2p');
    expect(resolved).toBeDefined();
    expect(resolved!.element).toBe('Co');
    expect(resolved!.min).toBe(window!.min);
    expect(resolved!.max).toBe(window!.max);

    // Window must cover the Co 2p doublet present in the reference table.
    expect(window!.min).toBeLessThanOrEqual(790);
    expect(window!.max).toBeGreaterThanOrEqual(805);
  });

  // H — Co 2p regional processing on the existing CoFe2O4 source
  it('runs Co 2p regional processing on the CoFe2O4 source through the existing fitting/matching path', () => {
    const regionWindow = getRegionWindowByValue('Co 2p')!;

    // Regional processing executed with region recorded and preserved.
    expect(co2pResult.parametersUsed.region).toBe('Co 2p');
    expect(co2pResult.processingSteps.some((s) => s.startsWith('Region focus: Co 2p'))).toBe(true);
    expect(co2pResult.processingSteps.some((s) => s.startsWith('Peak fitting:'))).toBe(true);
    expect(co2pResult.processingSteps.some((s) => s.startsWith('Chemical state assignment:'))).toBe(true);

    // Existing fitting/matching path invoked successfully.
    expect(co2pResult.peaks.length).toBeGreaterThan(0);
    expect(co2pResult.matches.length).toBeGreaterThan(0);

    // Region focus is a strict subset of the same survey detection.
    const surveyResult = runXpsProcessing(cofe2o4XpsDemoData, { region: 'Survey' });
    expect(co2pResult.peaks.length).toBeLessThanOrEqual(surveyResult.peaks.length);

    // Every regional peak lies inside the reference-derived Co window.
    for (const peak of co2pResult.peaks) {
      expect(peak.bindingEnergy).toBeGreaterThanOrEqual(regionWindow.min);
      expect(peak.bindingEnergy).toBeLessThanOrEqual(regionWindow.max);
    }

    // Matches reference peaks from the same regional result (no foreign IDs).
    const peakIds = new Set(co2pResult.peaks.map((p) => p.id));
    for (const match of co2pResult.matches) {
      expect(peakIds.has(match.peakId)).toBe(true);
      expect(match.element).toBe('Co');
    }

    // Technique identity: this remains XPS processing output.
    expect(co2pResult.signal.bindingEnergy.length).toBe(cofe2o4XpsDemoData.signal.bindingEnergy.length);
    expect(co2pResult.signal.intensity.length).toBe(cofe2o4XpsDemoData.signal.intensity.length);
    expect(['high', 'medium', 'low']).toContain(co2pResult.confidence);

    // No predetermined oxidation-state conclusion is asserted here — only that
    // the existing bounded matching path produced candidate evidence.
  });
});

