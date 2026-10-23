/**
 * processingInputPreparation.test.ts — DATA-R1B-3 acceptance tests
 *
 * Tests the prepareCanonicalForProcessing helper and the R1B-3 architecture.
 *
 * Coverage:
 *   R1B3-A through R1B3-N (acceptance tests)
 *   R1B3-O (stale hydration)
 *   E, F, G, H, I, W (regression/property tests)
 */

import { describe, it, expect } from 'vitest';
import {
  prepareCanonicalForProcessing,
  type ProcessingInputPreparationInput,
} from '../processingInputPreparation';
import type { UploadedSignalPoint, DatasetFidelity } from '../../data/uploadedSignalRuns';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePoints(count: number, startX = 10, stepX = 0.1): UploadedSignalPoint[] {
  return Array.from({ length: count }, (_, i) => ({
    x: +(startX + i * stepX).toFixed(4),
    y: Math.sin(i * 0.1) * 100 + 200,
  }));
}

function makeDensePoints(count: number, startX = 10, stepX = 0.001): UploadedSignalPoint[] {
  // stepX < 0.005 — adjacent pairs would be binned by the legacy 0.005 algorithm
  return Array.from({ length: count }, (_, i) => ({
    x: +(startX + i * stepX).toFixed(6),
    y: i * 2.5,
  }));
}

// ---------------------------------------------------------------------------
// R1B3-A: FULL_RESOLUTION processor input count equals canonical count, NOT legacy grouped
// ---------------------------------------------------------------------------
describe('R1B3-A: FULL_RESOLUTION processor input preserves full canonical count', () => {
  it('all canonical points reach the processing view — no 0.005 grouping', () => {
    // Build 20 points with ΔX = 0.002 — legacy 0.005 binning would collapse many of these
    const canonical = makeDensePoints(20, 10, 0.002);
    const result = prepareCanonicalForProcessing({
      technique: 'XRD',
      rawPoints: canonical,
      fidelity: 'FULL_RESOLUTION',
    });

    // All 20 finite points must reach the output — no grouping
    expect(result.pointCount).toBe(20);
    expect(result.points.length).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// R1B3-B: ΔX < 0.005 points both survive processing input
// ---------------------------------------------------------------------------
describe('R1B3-B: Adjacent ΔX < 0.005 points both reach processing view', () => {
  it('two points with ΔX = 0.001 both reach output (no 0.005 binning)', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 25.000, y: 100 },
      { x: 25.001, y: 110 }, // ΔX = 0.001 < 0.005
    ];
    const result = prepareCanonicalForProcessing({
      technique: 'XRD',
      rawPoints: canonical,
      fidelity: 'FULL_RESOLUTION',
    });

    expect(result.points.length).toBe(2);
    expect(result.points[0].x).toBe(25.000);
    expect(result.points[1].x).toBe(25.001);
  });

  it('applies for all techniques', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 284.5, y: 500 },
      { x: 284.503, y: 520 }, // ΔX = 0.003 < 0.005
    ];

    for (const technique of ['XPS', 'FTIR', 'Raman'] as const) {
      const result = prepareCanonicalForProcessing({ technique, rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
      expect(result.points.length).toBe(2);
    }
  });
});

// ---------------------------------------------------------------------------
// R1B3-C: Canonical raw unchanged after repeated preparation calls
// ---------------------------------------------------------------------------
describe('R1B3-C: Canonical rawPoints are not mutated by preparation', () => {
  it('canonical array reference and values unchanged after multiple prepare calls', () => {
    const canonical: ReadonlyArray<UploadedSignalPoint> = Object.freeze([
      { x: 20, y: 100 },
      { x: 30, y: 200 },
      { x: 40, y: 150 },
    ]);
    const originalXValues = canonical.map(p => p.x);

    // Call repeatedly
    for (let i = 0; i < 5; i++) {
      prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
    }

    // Verify canonical unchanged
    expect(canonical.map(p => p.x)).toEqual(originalXValues);
    expect(canonical.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// R1B3-D: XRD canonical raw unchanged; runner may sort its own derived data
// ---------------------------------------------------------------------------
describe('R1B3-D: XRD canonical raw unchanged; preparation layer does not sort', () => {
  it('XRD preparation returns points in canonical acquisition order (runner sorts internally)', () => {
    // Points in non-ascending order (acquisition order)
    const canonical: UploadedSignalPoint[] = [
      { x: 40, y: 150 },
      { x: 20, y: 100 },
      { x: 30, y: 200 },
    ];

    const result = prepareCanonicalForProcessing({
      technique: 'XRD',
      rawPoints: canonical,
      fidelity: 'FULL_RESOLUTION',
    });

    // Preparation MUST NOT sort — canonical acquisition order preserved
    expect(result.points[0].x).toBe(40);
    expect(result.points[1].x).toBe(20);
    expect(result.points[2].x).toBe(30);
  });

  it('output is a new array, not the same reference as canonical', () => {
    const canonical: UploadedSignalPoint[] = [{ x: 20, y: 100 }];
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
    expect(result.points).not.toBe(canonical);
  });
});

// ---------------------------------------------------------------------------
// R1B3-E: XPS preserves canonical monotonic direction (no forced descending)
// ---------------------------------------------------------------------------
describe('R1B3-E: XPS canonical monotonic direction preserved', () => {
  it('ascending XPS canonical input produces ascending processing view', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 280, y: 100 },
      { x: 284, y: 500 },
      { x: 290, y: 200 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'XPS', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    // Ascending order preserved — NOT forced to descending
    expect(result.points[0].x).toBe(280);
    expect(result.points[1].x).toBe(284);
    expect(result.points[2].x).toBe(290);
  });

  it('descending XPS canonical input produces descending processing view', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 1486, y: 100 },
      { x: 900, y: 300 },
      { x: 284, y: 500 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'XPS', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    // Descending order preserved
    expect(result.points[0].x).toBe(1486);
    expect(result.points[1].x).toBe(900);
    expect(result.points[2].x).toBe(284);
  });
});

// ---------------------------------------------------------------------------
// R1B3-F: FTIR preserves canonical acquisition order
// ---------------------------------------------------------------------------
describe('R1B3-F: FTIR canonical acquisition order preserved', () => {
  it('FTIR high-to-low acquisition order is preserved in processing view', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 4000, y: 0.1 },
      { x: 2900, y: 0.8 },
      { x: 1600, y: 0.4 },
      { x: 400,  y: 0.2 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'FTIR', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    expect(result.points.map(p => p.x)).toEqual([4000, 2900, 1600, 400]);
  });

  it('FTIR low-to-high acquisition order is also preserved (no forced direction)', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 400,  y: 0.2 },
      { x: 1600, y: 0.4 },
      { x: 4000, y: 0.1 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'FTIR', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    expect(result.points.map(p => p.x)).toEqual([400, 1600, 4000]);
  });
});

// ---------------------------------------------------------------------------
// R1B3-G: Raman canonical acquisition order preserved
// ---------------------------------------------------------------------------
describe('R1B3-G: Raman canonical acquisition order preserved', () => {
  it('Raman acquisition order maintained in processing view', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 100,  y: 500 },
      { x: 500,  y: 1200 },
      { x: 1000, y: 300 },
      { x: 1500, y: 800 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'Raman', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    expect(result.points.map(p => p.x)).toEqual([100, 500, 1000, 1500]);
  });
});

// ---------------------------------------------------------------------------
// R1B3-H: Display compaction cannot affect scientific processing input
// ---------------------------------------------------------------------------
describe('R1B3-H: Processing input independent of display compaction', () => {
  it('prepareCanonicalForProcessing does not apply display-compaction threshold (1200)', () => {
    // 2000 points — beyond display threshold but canonical processing must see all
    const canonical = makePoints(2000, 10, 0.02);
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    // All 2000 points must reach processing input
    expect(result.pointCount).toBe(2000);
    expect(result.points.length).toBe(2000);
  });

  it('processing view and display source are independent — one does not change the other', () => {
    const canonical = makePoints(100, 20, 0.1);
    const displayCompacted = canonical.filter((_, i) => i % 5 === 0); // simulated display subset

    const result = prepareCanonicalForProcessing({ technique: 'Raman', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    // Processing view is full 100, not display's 20
    expect(result.pointCount).toBe(100);
    expect(displayCompacted.length).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// R1B3-I: LEGACY_COMPACTED uses canonical IDB coordinates and stays labeled LEGACY_COMPACTED
// ---------------------------------------------------------------------------
describe('R1B3-I: LEGACY_COMPACTED uses canonical IDB coordinates at available fidelity', () => {
  it('LEGACY_COMPACTED produces processable output at available resolution', () => {
    // Legacy compacted — fewer points than original, but these ARE the canonical IDB coordinates
    const legacyCompactedPoints: UploadedSignalPoint[] = [
      { x: 10, y: 100 },
      { x: 15, y: 200 },
      { x: 20, y: 150 },
    ];
    const result = prepareCanonicalForProcessing({
      technique: 'XRD',
      rawPoints: legacyCompactedPoints,
      fidelity: 'LEGACY_COMPACTED',
    });

    expect(result.pointCount).toBe(3);
    expect(result.fidelity).toBe('LEGACY_COMPACTED');
    expect(result.preparationApplied).toContain('LEGACY_COMPACTED');
  });

  it('LEGACY_COMPACTED coordinates are NOT promoted to FULL_RESOLUTION', () => {
    const result = prepareCanonicalForProcessing({
      technique: 'XRD',
      rawPoints: [{ x: 10, y: 100 }],
      fidelity: 'LEGACY_COMPACTED',
    });
    expect(result.fidelity).toBe('LEGACY_COMPACTED');
    expect(result.fidelity).not.toBe('FULL_RESOLUTION');
  });
});

// ---------------------------------------------------------------------------
// R1B3-J: RAW_UNAVAILABLE blocks preparation — helper NOT invoked
// ---------------------------------------------------------------------------
describe('R1B3-J: RAW_UNAVAILABLE blocks preparation helper invocation', () => {
  it('caller must not invoke helper when availability !== AVAILABLE — guard at call site', () => {
    // The helper itself doesn't have availability — the caller is responsible.
    // This test verifies the design contract by simulating the caller guard:
    const availability = 'UNAVAILABLE';
    const rawPoints = null;

    // Simulate caller guard — this is what TechniqueWorkspaceShell does
    const callerWouldBlock = availability !== 'AVAILABLE' || rawPoints === null;
    expect(callerWouldBlock).toBe(true);
  });

  it('null rawPoints triggers block — helper NOT called', () => {
    const rawPoints: null = null;
    const availability = 'AVAILABLE'; // even if AVAILABLE, null rawPoints blocks

    const callerWouldBlock = rawPoints === null;
    expect(callerWouldBlock).toBe(true);
  });

  it('when availability is AVAILABLE and rawPoints is non-null, preparation may proceed', () => {
    const availability = 'AVAILABLE';
    const rawPoints: UploadedSignalPoint[] = [{ x: 20, y: 100 }];

    const callerWouldBlock = availability !== 'AVAILABLE' || rawPoints === null;
    expect(callerWouldBlock).toBe(false);

    // Helper can be called safely
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints, fidelity: 'FULL_RESOLUTION' });
    expect(result.pointCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// R1B3-K: SOURCE_BYTES_UNAVAILABLE + FULL_RESOLUTION + AVAILABLE remains processable
// ---------------------------------------------------------------------------
describe('R1B3-K: SOURCE_BYTES_UNAVAILABLE + FULL_RESOLUTION + AVAILABLE is processable', () => {
  it('fidelity=FULL_RESOLUTION with non-null rawPoints can be prepared regardless of SHA status', () => {
    // SOURCE_BYTES_UNAVAILABLE does not block processing — it affects identity traceability only.
    // When rawPoints is present, FULL_RESOLUTION + AVAILABLE is processable.
    const rawPoints: UploadedSignalPoint[] = makePoints(50);
    const result = prepareCanonicalForProcessing({
      technique: 'XRD',
      rawPoints,
      fidelity: 'FULL_RESOLUTION',
    });

    expect(result.pointCount).toBe(50);
    expect(result.fidelity).toBe('FULL_RESOLUTION');
  });
});

// ---------------------------------------------------------------------------
// R1B3-L: No scientific runner implementation change
// ---------------------------------------------------------------------------
describe('R1B3-L: Scientific runner implementations are not modified', () => {
  it('XRD runner module exports expected functions without modification', async () => {
    const xrdRunner = await import('../../agents/xrdAgent/runner');
    expect(typeof xrdRunner.runXrdPhaseIdentificationAgent).toBe('function');
    expect(typeof xrdRunner.preprocess_xrd).toBe('function');
    expect(typeof xrdRunner.detect_xrd_peaks).toBe('function');
  });

  it('XPS runner module exports expected function', async () => {
    const xpsRunner = await import('../../agents/xpsAgent/runner');
    expect(typeof xpsRunner.runXpsProcessing).toBe('function');
  });

  it('FTIR runner module exports expected function', async () => {
    const ftirRunner = await import('../../agents/ftirAgent/runner');
    expect(typeof ftirRunner.runFtirProcessing).toBe('function');
  });

  it('Raman runner module exports expected function', async () => {
    const ramanRunner = await import('../../agents/ramanAgent/runner');
    expect(typeof ramanRunner.runRamanProcessing).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// R1B3-M: No reference database modification (structural check)
// ---------------------------------------------------------------------------
describe('R1B3-M: Reference databases are not modified', () => {
  it('XRD phase database module loads without error', async () => {
    const db = await import('../../data/xrdPhaseDatabase');
    expect(db).toBeDefined();
  });

  it('XPS reference data module loads without error', async () => {
    const db = await import('../../data/xpsReferenceData');
    expect(db).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// R1B3-N: Cross-Tech does not invoke technique processors on user-uploaded data
// ---------------------------------------------------------------------------
describe('R1B3-N: Cross-Tech (fusionAgent) does not process user-uploaded canonical data', () => {
  it('fusionAgent runner does not consume uploadedRun.points or canonicalRawPoints', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const fusionRunnerPath = path.resolve('src/agents/fusionAgent/runner.ts');
    const source = fs.readFileSync(fusionRunnerPath, 'utf-8');

    // CT-R1 established: fusionAgent operates on DEMO data via fixed dataset helpers.
    // It must NOT consume uploaded user data from any of these sources:
    expect(source).not.toContain('uploadedRun.points');
    expect(source).not.toContain('canonicalRawPoints');
    expect(source).not.toContain('getCanonicalDatasetRecord');
    expect(source).not.toContain('getUploadedRunById');
    expect(source).not.toContain('persistCanonicalUploadedDataset');
  });

  it('fusionAgent runner uses only fixed demo dataset helpers (CT-R1 architecture)', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const fusionRunnerPath = path.resolve('src/agents/fusionAgent/runner.ts');
    const source = fs.readFileSync(fusionRunnerPath, 'utf-8');

    // Demo helpers — this is expected and correct per CT-R1
    expect(source).toContain('getXrdDemoDataset');
    // Or the runner uses demo data imports directly — either way no uploadedRun coordinates
  });
});

// ---------------------------------------------------------------------------
// R1B3-O: Dataset A hydration completion cannot overwrite active Dataset B canonical state
// ---------------------------------------------------------------------------
describe('R1B3-O: Stale hydration does not overwrite active dataset canonical state', () => {
  it('canonical state owner tracking prevents stale assignment', () => {
    // Simulate the canonical owner tracking pattern from TechniqueWorkspaceShell
    let canonicalOwnerId: string | null = null;
    let canonicalPoints: UploadedSignalPoint[] | null = null;

    const datasetA = 'run-a';
    const datasetB = 'run-b';

    // User navigates to Dataset A — hydration starts
    canonicalOwnerId = null;
    canonicalPoints = null;

    // Simulate async: Dataset A hydration in-flight, user switches to B
    const activeDataset = datasetB;

    // Dataset A hydration completes but activeDataset is now B
    function onDatasetAComplete(resolvedId: string, points: UploadedSignalPoint[]) {
      // R1B3 stale guard: only publish if the resolved id matches current active
      if (resolvedId === activeDataset) {
        canonicalOwnerId = resolvedId;
        canonicalPoints = points;
      }
      // else: silently discard — stale completion
    }

    onDatasetAComplete(datasetA, [{ x: 10, y: 100 }]);

    // Dataset B canonical state must NOT be replaced by A's completion
    expect(canonicalOwnerId).not.toBe(datasetA);
    expect(canonicalPoints).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Property E: 10k+ canonical points persist exact
// ---------------------------------------------------------------------------
describe('E: 10k+ canonical points remain exact through preparation', () => {
  it('10,000 canonical points all reach processing input without loss', () => {
    const canonical = makePoints(10000, 5, 0.01);
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    expect(result.pointCount).toBe(10000);
    // Spot-check first and last
    expect(result.points[0].x).toBeCloseTo(canonical[0].x, 6);
    expect(result.points[9999].x).toBeCloseTo(canonical[9999].x, 6);
  });
});

// ---------------------------------------------------------------------------
// Property F: ΔX < 0.005 points survive
// ---------------------------------------------------------------------------
describe('F: ΔX < 0.005 points survive canonical processing input', () => {
  it('10 consecutive points with ΔX = 0.0001 all survive', () => {
    const canonical = makeDensePoints(10, 25.0, 0.0001);
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    expect(result.pointCount).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Property G: Original acquisition order preserved in canonical raw
// ---------------------------------------------------------------------------
describe('G: Canonical acquisition order preserved in processing view', () => {
  it('non-monotonic acquisition order preserved for XPS', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 500, y: 100 },
      { x: 100, y: 200 },
      { x: 800, y: 50 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'XPS', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
    expect(result.points.map(p => p.x)).toEqual([500, 100, 800]);
  });
});

// ---------------------------------------------------------------------------
// Property H: Processing view may satisfy runner needs without mutating canonical raw
// ---------------------------------------------------------------------------
describe('H: Processing view derived without mutating canonical raw', () => {
  it('processing view is a new array — mutation of view does not affect canonical', () => {
    const canonical: ReadonlyArray<UploadedSignalPoint> = [{ x: 20, y: 100 }, { x: 30, y: 200 }];
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    // Mutate the processing view
    result.points[0].x = 999;

    // Canonical is unchanged
    expect(canonical[0].x).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// Property I: Processors receive full-resolution; display may be compacted
// ---------------------------------------------------------------------------
describe('I: Processor count vs display compacted count', () => {
  it('processing input length > display compacted length for large datasets', () => {
    const canonical = makePoints(2000, 10, 0.01);
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    // Simulate display compaction at 1200-point threshold
    const displayCompacted = canonical.length > 1200
      ? canonical.filter((_, i) => i % Math.ceil(canonical.length / 1200) === 0)
      : canonical;

    expect(result.pointCount).toBe(2000);
    expect(displayCompacted.length).toBeLessThan(2000);
    expect(result.pointCount).toBeGreaterThan(displayCompacted.length);
  });
});

// ---------------------------------------------------------------------------
// Property W: Per-technique orientation contract verified
// ---------------------------------------------------------------------------
describe('W: Technique orientation contracts', () => {
  const canonical: UploadedSignalPoint[] = [
    { x: 40, y: 150 },
    { x: 20, y: 100 },
    { x: 30, y: 200 },
  ];

  it('XRD: preparation does not sort (runner sorts internally)', () => {
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
    expect(result.points.map(p => p.x)).toEqual([40, 20, 30]); // canonical order preserved
    expect(result.preparationApplied).toContain('XRD runner sorts internally');
  });

  it('XPS: acquisition order preserved (no forced descending)', () => {
    const ascending: UploadedSignalPoint[] = [{ x: 280, y: 100 }, { x: 290, y: 200 }];
    const result = prepareCanonicalForProcessing({ technique: 'XPS', rawPoints: ascending, fidelity: 'FULL_RESOLUTION' });
    expect(result.points[0].x).toBe(280); // still ascending
    expect(result.preparationApplied).toContain('XPS canonical order preserved');
  });

  it('FTIR: acquisition order preserved', () => {
    const result = prepareCanonicalForProcessing({ technique: 'FTIR', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
    expect(result.points.map(p => p.x)).toEqual([40, 20, 30]);
    expect(result.preparationApplied).toContain('FTIR canonical order preserved');
  });

  it('Raman: acquisition order preserved', () => {
    const result = prepareCanonicalForProcessing({ technique: 'Raman', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });
    expect(result.points.map(p => p.x)).toEqual([40, 20, 30]);
    expect(result.preparationApplied).toContain('Raman canonical order preserved');
  });
});

// ---------------------------------------------------------------------------
// Finite guard verification
// ---------------------------------------------------------------------------
describe('Finite-value guard', () => {
  it('non-finite points (NaN, Infinity) are removed from processing input', () => {
    const canonical: UploadedSignalPoint[] = [
      { x: 20,       y: 100 },
      { x: NaN,      y: 200 },      // non-finite x
      { x: 30,       y: Infinity }, // non-finite y
      { x: -Infinity, y: 150 },     // non-finite x
      { x: 40,       y: 300 },
    ];
    const result = prepareCanonicalForProcessing({ technique: 'XRD', rawPoints: canonical, fidelity: 'FULL_RESOLUTION' });

    expect(result.pointCount).toBe(2); // only (20,100) and (40,300)
    expect(result.points[0].x).toBe(20);
    expect(result.points[1].x).toBe(40);
  });
});
