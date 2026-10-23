/**
 * XPS-C2B-3B FINAL ACCEPTANCE — calibration identity + negative-control audit.
 *
 * EVALUATION ARTIFACT (read-only w.r.t. production scientific code).
 * Runs two deterministic pipelines over the frozen corpora and maps every
 * detected feature onto the injected expected structures:
 *
 *   P2_PRODUCTION — the real production entry point runXpsProcessing()
 *                   (Shirley -> MAD sigma on signed corrected -> 5-point
 *                    moving-average smoothing -> non-negative projection ->
 *                    topological prominence detection), region = 'Survey'.
 *   P1_RAW        — exact replication of scripts/calibration_sweep_c2b3b.ts
 *                   (no smoothing step), used only to reconcile the previously
 *                   published count summary 14/7/5/5.
 *
 * Outputs:
 *   tmp/c2b3b-final-acceptance/calibration-identity-audit.json
 *   tmp/c2b3b-final-acceptance/calibration-identity-audit.md
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  runXpsProcessing,
  computeShirleyBackground,
  smoothData,
  estimateNoiseSecondDifferenceMad,
  detectPeaksTopological,
  computeTopologicalProminence,
} from '../../src/agents/xpsAgent/runner';
import { XPS_CALIBRATION_CORPORA, getCorpus, type Corpus } from './corpora';

const OUT_DIR = path.resolve('tmp/c2b3b-final-acceptance');
mkdirSync(OUT_DIR, { recursive: true });

/**
 * Identity-match tolerance. A detected feature is counted as the injected
 * structure it maps onto when |BE_detected - BE_injected| <= this bound.
 * 2.5 eV = one coarse survey bin (2.3/2.4 eV on project fixtures) plus one
 * 0.5 eV synthetic grid step, i.e. the positional uncertainty of a detected
 * local maximum on these grids. Per-detection deltas are always reported so
 * any reader can re-threshold.
 */
const MATCH_TOLERANCE_EV = 2.5;

const SWEEP_K = [1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 8.0, 9.0, 10.0];
const REQUIRED_K = [4.0, 5.0, 6.0, 8.0];

interface DetectionIdentity {
  bindingEnergy: number;
  intensity: number;
  fwhm: number;
  nearestExpectedCenter: number | null;
  deltaBE: number | null;
  matchedExpectedStructure: boolean;
  expectedStructureLabel: string | null;
  topologicalProminence: number;
  threshold: number;
  sigmaNoise: number;
  prominenceToThresholdRatio: number;
  gridIndex: number;
  gridSize: number;
  eVFromHighEndpoint: number;
  eVFromLowEndpoint: number;
}

interface CorpusRunSummary {
  corpusId: string;
  corpusLabel: string;
  kind: Corpus['kind'];
  k: number;
  sigmaNoise: number;
  threshold: number;
  detectedCount: number;
  expectedStructureCount: number;
  retainedStructureCenters: number[];
  missedStructureCenters: number[];
  extraDetections: DetectionIdentity[];
  multiDetectionCenters: number[];
  detections: DetectionIdentity[];
  stateAggregationsCount: number;
  confidence: string;
  caveatCount: number;
  summary: string;
}

interface PipelineOutput {
  peaks: { bindingEnergy: number; intensity: number; fwhm: number }[];
  detectionSignal: number[];
  sigmaNoise: number;
  stateAggregations: unknown[];
  confidence: string;
  caveats: string[];
  summary: string;
  processingSteps: string[];
  baseline: number[];
  signedCorrected: number[];
}


function datasetFrom(corpus: Corpus) {
  return {
    id: `eval-${corpus.id}`,
    label: corpus.label,
    region: 'Survey',
    sampleName: corpus.label,
    fileName: `${corpus.id}.txt`,
    signal: corpus.signal,
    baseline: [] as number[],
    peaks: [] as unknown[],
    matches: [] as unknown[],
  };
}

function extractSigma(processingSteps: string[]): number | null {
  for (const step of processingSteps) {
    const m = /sigma=([0-9.]+)/.exec(step);
    if (m) return Number(m[1]);
  }
  return null;
}

function runProductionPipeline(corpus: Corpus, k: number): PipelineOutput {
  const res = runXpsProcessing(datasetFrom(corpus) as never, {
    region: 'Survey',
    surveyPeakNoiseMultiplier: k,
  });
  const bg = computeShirleyBackground(corpus.signal.bindingEnergy, corpus.signal.intensity);
  const productionSmoothed = smoothData(bg.corrected, 5);
  const detectionSignal = productionSmoothed.map((v) => Math.max(0, v));
  return {
    peaks: res.peaks.map((p) => ({
      bindingEnergy: p.bindingEnergy,
      intensity: p.intensity,
      fwhm: p.fwhm,
    })),
    detectionSignal,
    sigmaNoise: extractSigma(res.processingSteps) ?? estimateNoiseSecondDifferenceMad(bg.corrected),
    stateAggregations: res.stateAggregations,
    confidence: res.confidence,
    caveats: res.caveats,
    summary: res.scientificSummary,
    processingSteps: res.processingSteps,
    baseline: res.baseline,
    signedCorrected: bg.corrected,
  };
}

function runRawPipeline(corpus: Corpus, k: number): PipelineOutput {
  const bg = computeShirleyBackground(corpus.signal.bindingEnergy, corpus.signal.intensity);
  const sigmaNoise = estimateNoiseSecondDifferenceMad(bg.corrected);
  const detectionSignal = bg.corrected.map((v) => Math.max(0, v));
  const peaks = detectPeaksTopological(
    corpus.signal.bindingEnergy,
    detectionSignal,
    sigmaNoise,
    k,
    1.0
  );
  return {
    peaks: peaks.map((p) => ({
      bindingEnergy: p.bindingEnergy,
      intensity: p.intensity,
      fwhm: p.fwhm,
    })),
    detectionSignal,
    sigmaNoise,
    stateAggregations: [],
    confidence: 'n/a',
    caveats: [],
    summary: '',
    processingSteps: [],
    baseline: bg.baseline,
    signedCorrected: bg.corrected,
  };
}

// ---------------------------------------------------------------------------
// Identity mapping
// ---------------------------------------------------------------------------
function mapDetections(corpus: Corpus, out: PipelineOutput): DetectionIdentity[] {
  const be = corpus.signal.bindingEnergy;
  const n = be.length;
  const high = be[0];
  const low = be[n - 1];
  return out.peaks.map((p) => {
    let nearest: { center: number; label: string; delta: number } | null = null;
    for (const inj of corpus.injected) {
      const delta = Math.abs(p.bindingEnergy - inj.center);
      if (!nearest || delta < nearest.delta) {
        nearest = { center: inj.center, label: inj.label, delta };
      }
    }
    const idx = be.indexOf(p.bindingEnergy);
    const prom =
      idx >= 0 ? computeTopologicalProminence(out.detectionSignal, idx).prominence : NaN;
    const matched = nearest !== null && nearest.delta <= MATCH_TOLERANCE_EV;
    return {
      bindingEnergy: p.bindingEnergy,
      intensity: p.intensity,
      fwhm: p.fwhm,
      nearestExpectedCenter: nearest ? nearest.center : null,
      deltaBE: nearest ? Number(nearest.delta.toFixed(3)) : null,
      matchedExpectedStructure: matched,
      expectedStructureLabel: matched && nearest ? nearest.label : null,
      topologicalProminence: Number.isFinite(prom) ? Number(prom.toFixed(4)) : NaN,
      threshold: 0,
      sigmaNoise: out.sigmaNoise,
      prominenceToThresholdRatio: 0,
      gridIndex: idx,
      gridSize: n,
      eVFromHighEndpoint: Number(Math.abs(p.bindingEnergy - high).toFixed(2)),
      eVFromLowEndpoint: Number(Math.abs(p.bindingEnergy - low).toFixed(2)),
    };
  });
}

function summarize(
  corpus: Corpus,
  k: number,
  out: PipelineOutput,
  detections: DetectionIdentity[]
): CorpusRunSummary {
  const threshold = k * out.sigmaNoise;
  const withRatio = detections.map((d) => ({
    ...d,
    threshold,
    prominenceToThresholdRatio:
      threshold > 0 ? Number((d.topologicalProminence / threshold).toFixed(3)) : Infinity,
  }));
  const retained = corpus.injected
    .filter((inj) => withRatio.some((d) => Math.abs(d.bindingEnergy - inj.center) <= MATCH_TOLERANCE_EV))
    .map((i) => i.center);
  const missed = corpus.injected
    .filter((inj) => !retained.includes(inj.center))
    .map((i) => i.center);
  const multi = corpus.injected
    .filter(
      (inj) =>
        withRatio.filter((d) => Math.abs(d.bindingEnergy - inj.center) <= MATCH_TOLERANCE_EV)
          .length > 1
    )
    .map((i) => i.center);
  return {
    corpusId: corpus.id,
    corpusLabel: corpus.label,
    kind: corpus.kind,
    k,
    sigmaNoise: Number(out.sigmaNoise.toFixed(4)),
    threshold: Number(threshold.toFixed(4)),
    detectedCount: withRatio.length,
    expectedStructureCount: corpus.expectedStructureCount,
    retainedStructureCenters: retained,
    missedStructureCenters: missed,
    extraDetections: withRatio.filter((d) => !d.matchedExpectedStructure),
    multiDetectionCenters: multi,
    detections: withRatio,
    stateAggregationsCount: out.stateAggregations.length,
    confidence: out.confidence,
    caveatCount: out.caveats.length,
    summary: out.summary,
  };
}

// ---------------------------------------------------------------------------
// Section B — curved negative control deep audit
// ---------------------------------------------------------------------------
interface NegativeControlAudit {
  corpusId: string;
  k: number;
  sigmaNoise: number;
  threshold: number;
  detectedCount: number;
  detection: null | {
    bindingEnergy: number;
    gridIndex: number;
    gridSize: number;
    intensity: number;
    fwhm: number;
    topologicalProminence: number;
    prominenceToThresholdRatio: number;
    eVFromHighEndpoint: number;
    eVFromLowEndpoint: number;
    atEndpoint: boolean;
    correctedLocal: { be: number; signedCorrected: number; detectionSignal: number }[];
    baselineLocal: { be: number; rawIntensity: number; shirleyBaseline: number }[];
    maxResidual: number;
    minResidual: number;
    residualPeakBE: number;
    shirleyIterations: number;
    shirleyConverged: boolean;
  };
  analyticBaselineRemovedDetections: number;
  linearBackgroundDetections: number | null;
}

function auditNegativeControl(corpusId: string, kList: number[]): NegativeControlAudit[] {
  const corpus = getCorpus(corpusId);
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = computeShirleyBackground(be, raw);
  const smoothed = smoothData(bg.corrected, 5);
  const detectionSignal = smoothed.map((v) => Math.max(0, v));
  const sigmaNoise = estimateNoiseSecondDifferenceMad(bg.corrected);

  let maxResidual = -Infinity;
  let minResidual = Infinity;
  let residualPeakBE = NaN;
  for (let i = 0; i < be.length; i++) {
    if (bg.corrected[i] > maxResidual) {
      maxResidual = bg.corrected[i];
      residualPeakBE = be[i];
    }
    if (bg.corrected[i] < minResidual) minResidual = bg.corrected[i];
  }

  // Analytic-true-baseline diagnostic: the exponential control has a known
  // analytic background; removing it exactly must leave a constant signal.
  const analytic = be.map((x) => 100 + 150 * Math.exp(-(1000 - x) / 500));
  const analyticCorrected = raw.map((v, i) => v - analytic[i]);

  const out: NegativeControlAudit[] = [];
  for (const k of kList) {
    const peaks = detectPeaksTopological(be, detectionSignal, sigmaNoise, k, 0.5);
    const detection = peaks.length
      ? (() => {
          const p = peaks[0];
          const idx = be.indexOf(p.bindingEnergy);
          const lo = Math.max(0, idx - 2);
          const hi = Math.min(be.length - 1, idx + 2);
          const correctedLocal: { be: number; signedCorrected: number; detectionSignal: number }[] = [];
          const baselineLocal: { be: number; rawIntensity: number; shirleyBaseline: number }[] = [];
          for (let i = lo; i <= hi; i++) {
            correctedLocal.push({
              be: be[i],
              signedCorrected: Number(bg.corrected[i].toFixed(4)),
              detectionSignal: Number(detectionSignal[i].toFixed(4)),
            });
            baselineLocal.push({
              be: be[i],
              rawIntensity: Number(raw[i].toFixed(4)),
              shirleyBaseline: Number(bg.baseline[i].toFixed(4)),
            });
          }
          const prom = computeTopologicalProminence(detectionSignal, idx).prominence;
          return {
            bindingEnergy: p.bindingEnergy,
            gridIndex: idx,
            gridSize: be.length,
            intensity: Number(p.intensity.toFixed(4)),
            fwhm: Number(p.fwhm.toFixed(3)),
            topologicalProminence: Number(prom.toFixed(5)),
            prominenceToThresholdRatio: Number((prom / (k * sigmaNoise)).toFixed(3)),
            eVFromHighEndpoint: Number(Math.abs(p.bindingEnergy - be[0]).toFixed(2)),
            eVFromLowEndpoint: Number(Math.abs(p.bindingEnergy - be[be.length - 1]).toFixed(2)),
            atEndpoint: idx <= 2 || idx >= be.length - 3,
            correctedLocal,
            baselineLocal,
            maxResidual: Number(maxResidual.toFixed(5)),
            minResidual: Number(minResidual.toFixed(5)),
            residualPeakBE,
            shirleyIterations: bg.iterationsUsed,
            shirleyConverged: bg.converged,
          };
        })()
      : null;

    const analyticPeaks = detectPeaksTopological(
      be,
      analyticCorrected.map((v) => Math.max(0, v)),
      estimateNoiseSecondDifferenceMad(analyticCorrected),
      k,
      0.5
    );

    let linearDetections: number | null = null;
    try {
      const linearBaseline: number[] = [];
      const n = be.length;
      const start = raw[0];
      const end = raw[n - 1];
      const span = be[0] - be[n - 1];
      for (let i = 0; i < n; i++) {
        const frac = (be[i] - be[n - 1]) / span;
        linearBaseline.push(end + (start - end) * frac);
      }
      const linearCorrected = raw.map((v, i) => v - linearBaseline[i]);
      const linearSmoothed = smoothData(linearCorrected, 5).map((v) => Math.max(0, v));
      const linearSigma = estimateNoiseSecondDifferenceMad(linearCorrected);
      linearDetections = detectPeaksTopological(be, linearSmoothed, linearSigma, k, 0.5).length;
    } catch {
      linearDetections = null;
    }

    out.push({
      corpusId,
      k,
      sigmaNoise: Number(sigmaNoise.toFixed(5)),
      threshold: Number((k * sigmaNoise).toFixed(5)),
      detectedCount: peaks.length,
      detection,
      analyticBaselineRemovedDetections: analyticPeaks.length,
      linearBackgroundDetections: linearDetections,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Markdown rendering
// ---------------------------------------------------------------------------
function identityTableMarkdown(title: string, runs: CorpusRunSummary[]): string {
  const lines: string[] = [];
  lines.push(`### ${title}`);
  lines.push('');
  lines.push(
    '| corpus | k | sigmaNoise | threshold | detected | expected structures | retained | missed | extra | multi-detect | stateAggs |'
  );
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of runs) {
    lines.push(
      `| ${r.corpusId} | ${r.k} | ${r.sigmaNoise} | ${r.threshold} | ${r.detectedCount} | ${r.expectedStructureCount} | ${r.retainedStructureCenters.length} | ${r.missedStructureCenters.join(',') || '—'} | ${r.extraDetections.length} | ${r.multiDetectionCenters.join(',') || '—'} | ${r.stateAggregationsCount} |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

function detectionDetailMarkdown(title: string, runs: CorpusRunSummary[]): string {
  const lines: string[] = [];
  lines.push(`### ${title}`);
  lines.push('');
  lines.push(
    '| corpus | k | detected BE | nearest expected center | delta BE | matched | prominence | threshold | prom/thr | eV from high end | eV from low end |'
  );
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of runs) {
    for (const d of r.detections) {
      lines.push(
        `| ${r.corpusId} | ${r.k} | ${d.bindingEnergy} | ${d.nearestExpectedCenter ?? '—'} | ${d.deltaBE ?? '—'} | ${d.matchedExpectedStructure ? 'YES' : 'NO'} | ${d.topologicalProminence} | ${d.threshold} | ${d.prominenceToThresholdRatio} | ${d.eVFromHighEndpoint} | ${d.eVFromLowEndpoint} |`
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const t0 = Date.now();
  console.log('[C2B-3B] calibration identity audit starting');

  // Production cross-check: the runner's internal sigma and smoothing must match
  // independently recomputed values (guards the audit against drift).
  const crossCheck: { corpusId: string; sigmaMatches: boolean; smoothingMatches: boolean }[] = [];
  for (const corpus of XPS_CALIBRATION_CORPORA) {
    const res = runXpsProcessing(datasetFrom(corpus) as never, {
      region: 'Survey',
      surveyPeakNoiseMultiplier: 5.0,
    });
    const bg = computeShirleyBackground(corpus.signal.bindingEnergy, corpus.signal.intensity);
    const recomputedSigma = estimateNoiseSecondDifferenceMad(bg.corrected);
    const recomputedSmoothed = smoothData(bg.corrected, 5);
    const sigmaFromSteps = extractSigma(res.processingSteps);
    crossCheck.push({
      corpusId: corpus.id,
      sigmaMatches: sigmaFromSteps !== null && Math.abs(sigmaFromSteps - recomputedSigma) < 1e-6,
      smoothingMatches: res.signal.intensity.every(
        (v, i) => Math.abs(v - recomputedSmoothed[i]) < 1e-9
      ),
    });
  }

  const productionSweep = runSweep('P2_PRODUCTION', SWEEP_K);
  const rawSweep = runSweep('P1_RAW', SWEEP_K);

  const negativeControls = [
    ...auditNegativeControl('D1-flat', REQUIRED_K),
    ...auditNegativeControl('D2-curved-exponential', [...REQUIRED_K, 9.0, 10.0]),
    ...auditNegativeControl('D3-seeded-white-noise', REQUIRED_K),
  ];

  const pick = (runs: CorpusRunSummary[], ids: string[], ks: number[]) =>
    runs.filter((r) => ids.includes(r.corpusId) && ks.includes(r.k));

  const result = {
    generatedAt: new Date().toISOString(),
    matchToleranceEv: MATCH_TOLERANCE_EV,
    pipelineDefinitions: {
      P2_PRODUCTION:
        'runXpsProcessing(region=Survey): Shirley -> second-difference MAD sigma (signed corrected) -> 5-point moving-average smoothing -> non-negative projection -> topological prominence (>= k*sigma) + minDistance',
      P1_RAW:
        'scripts/calibration_sweep_c2b3b.ts replication: Shirley -> MAD sigma -> non-negative projection -> topological prominence, NO smoothing step, minDistance = 1.0 eV',
    },
    productionCrossCheck: crossCheck,
    requiredIdentityAudit: {
      P2_PRODUCTION: pick(productionSweep, ['C-synthetic-positives'], REQUIRED_K),
      P1_RAW: pick(rawSweep, ['C-synthetic-positives'], REQUIRED_K),
    },
    extraDetectionAnalysis: {
      corpusC_P2: pick(productionSweep, ['C-synthetic-positives'], REQUIRED_K),
      corpusC_P1: pick(rawSweep, ['C-synthetic-positives'], REQUIRED_K),
    },
    negativeControlAudit: negativeControls,
    projectSurveyIdentity: pick(productionSweep, ['A-cufe2o4-sba15', 'A-cofe2o4'], REQUIRED_K),
    referenceFixtureIdentity: pick(
      productionSweep,
      ['B1-isolated', 'B2-shoulder', 'B3-doublet'],
      REQUIRED_K
    ),
    fullProductionSweep: productionSweep,
    fullRawSweep: rawSweep,
  };

  writeFileSync(
    path.join(OUT_DIR, 'calibration-identity-audit.json'),
    JSON.stringify(result, null, 2),
    'utf8'
  );
  console.log(`[C2B-3B] JSON written (${Date.now() - t0} ms)`);
  writeMarkdownReport({ result, productionSweep, rawSweep, negativeControls, crossCheck });

  echoAcceptanceLog(productionSweep, rawSweep, negativeControls, pick);
  return { result, productionSweep, rawSweep, negativeControls, crossCheck };
}

// ---------------------------------------------------------------------------
// Markdown report writer
// ---------------------------------------------------------------------------
function writeMarkdownReport(args: {
  result: Record<string, unknown>;
  productionSweep: CorpusRunSummary[];
  rawSweep: CorpusRunSummary[];
  negativeControls: NegativeControlAudit[];
  crossCheck: { corpusId: string; sigmaMatches: boolean; smoothingMatches: boolean }[];
}): void {
  const { result, productionSweep, rawSweep, negativeControls, crossCheck } = args;
  const md: string[] = [];
  md.push('# XPS-C2B-3B — Calibration Identity & Negative-Control Audit');
  md.push('');
  md.push(`Generated: ${String(result.generatedAt)}`);
  md.push('');
  md.push(
    `Identity-match tolerance: **${MATCH_TOLERANCE_EV} eV** (\`|BE_detected - BE_injected| <= ${MATCH_TOLERANCE_EV}\` eV). Per-detection deltas are listed so every table can be re-thresholded.`
  );
  md.push('');
  md.push('## Pipeline definitions');
  md.push('');
  md.push(
    `- **P2_PRODUCTION** (authoritative): ${(result.pipelineDefinitions as Record<string, string>).P2_PRODUCTION}`
  );
  md.push(
    `- **P1_RAW** (reconciliation only): ${(result.pipelineDefinitions as Record<string, string>).P1_RAW}`
  );
  md.push('');
  md.push('## Production cross-check (P2, k = 5)');
  md.push('');
  md.push('| corpus | internal sigma == recomputed sigma | runner signal == recomputed smoothed corrected |');
  md.push('|---|---|---|');
  for (const c of crossCheck) {
    md.push(`| ${c.corpusId} | ${c.sigmaMatches} | ${c.smoothingMatches} |`);
  }
  md.push('');
  md.push('## A. Injected-peak identity — seeded synthetic corpus C (5 injected structures)');
  md.push('');
  md.push(
    identityTableMarkdown(
      'P2_PRODUCTION (authoritative path)',
      productionSweep.filter((r) => r.corpusId === 'C-synthetic-positives' && REQUIRED_K.includes(r.k))
    )
  );
  md.push(
    identityTableMarkdown(
      'P1_RAW (previously published sweep path, no smoothing)',
      rawSweep.filter((r) => r.corpusId === 'C-synthetic-positives' && REQUIRED_K.includes(r.k))
    )
  );
  md.push('## B. Per-detection mapping (corpus C, required k values)');
  md.push('');
  md.push(
    detectionDetailMarkdown(
      'P2_PRODUCTION',
      productionSweep.filter((r) => r.corpusId === 'C-synthetic-positives' && REQUIRED_K.includes(r.k))
    )
  );
  md.push(
    detectionDetailMarkdown(
      'P1_RAW',
      rawSweep.filter((r) => r.corpusId === 'C-synthetic-positives' && REQUIRED_K.includes(r.k))
    )
  );
  md.push('## C. Negative control audit (P2_PRODUCTION)');
  md.push('');
  md.push('| corpus | k | sigmaNoise | threshold | detected | analytic-baseline-removed detections | Linear-background detections |');
  md.push('|---|---|---|---|---|---|---|');
  for (const nc of negativeControls) {
    md.push(
      `| ${nc.corpusId} | ${nc.k} | ${nc.sigmaNoise} | ${nc.threshold} | ${nc.detectedCount} | ${nc.analyticBaselineRemovedDetections} | ${nc.linearBackgroundDetections ?? 'n/a'} |`
    );
  }
  md.push('');
  for (const nc of negativeControls.filter((n) => n.corpusId === 'D2-curved-exponential')) {
    if (!nc.detection) {
      md.push(`### D2-curved-exponential @ k=${nc.k} — no detection`);
      md.push('');
      continue;
    }
    const d = nc.detection;
    md.push(`### D2-curved-exponential @ k=${nc.k} — detected feature`);
    md.push('');
    md.push(`- binding energy: **${d.bindingEnergy} eV** (grid index ${d.gridIndex}/${d.gridSize})`);
    md.push(
      `- topological prominence: **${d.topologicalProminence}** (threshold ${nc.threshold}; ratio ${d.prominenceToThresholdRatio})`
    );
    md.push(
      `- sigmaNoise: ${nc.sigmaNoise} eV; raw intensity ${d.intensity}; FWHM estimate ${d.fwhm} eV`
    );
    md.push(
      `- eV from high-BE endpoint (1000 eV): ${d.eVFromHighEndpoint}; from low-BE endpoint (200 eV): ${d.eVFromLowEndpoint}; endpoint-adjacent: ${d.atEndpoint}`
    );
    md.push(
      `- Shirley: ${d.shirleyIterations} iterations, converged=${d.shirleyConverged}; signed corrected residual max ${d.maxResidual} at ${d.residualPeakBE} eV, min ${d.minResidual}`
    );
    md.push(
      `- local corrected / detector values: ${d.correctedLocal
        .map((c) => `${c.be} eV -> signed ${c.signedCorrected}, detector ${c.detectionSignal}`)
        .join(' | ')}`
    );
    md.push(
      `- local raw / Shirley baseline values: ${d.baselineLocal
        .map((c) => `${c.be} eV -> raw ${c.rawIntensity}, baseline ${c.shirleyBaseline}`)
        .join(' | ')}`
    );
    md.push('');
  }
  md.push('## D. Project survey + reference fixture identity (P2_PRODUCTION)');
  md.push('');
  md.push(
    identityTableMarkdown(
      'Project surveys',
      productionSweep.filter(
        (r) => ['A-cufe2o4-sba15', 'A-cofe2o4'].includes(r.corpusId) && REQUIRED_K.includes(r.k)
      )
    )
  );
  md.push(
    identityTableMarkdown(
      'Reference fixtures',
      productionSweep.filter(
        (r) => ['B1-isolated', 'B2-shoulder', 'B3-doublet'].includes(r.corpusId) && REQUIRED_K.includes(r.k)
      )
    )
  );
  md.push('## E. Full production sweep (all k)');
  md.push('');
  md.push(identityTableMarkdown('P2_PRODUCTION', productionSweep));
  md.push('## F. Full raw sweep (all k) — reconciliation with the published 14/7/5/5 summary');
  md.push('');
  md.push(identityTableMarkdown('P1_RAW', rawSweep));
  md.push('');
  writeFileSync(path.join(OUT_DIR, 'calibration-identity-audit.md'), md.join('\n'), 'utf8');
}

// ---------------------------------------------------------------------------
// Console echo for the acceptance log (standalone; no return value)
// ---------------------------------------------------------------------------
function echoAcceptanceLog(
  productionSweep: CorpusRunSummary[],
  rawSweep: CorpusRunSummary[],
  negativeControls: NegativeControlAudit[],
  pick: (runs: CorpusRunSummary[], ids: string[], ks: number[]) => CorpusRunSummary[]
): void {
  const ccRuns = pick(productionSweep, ['C-synthetic-positives'], REQUIRED_K);
  console.log('[C2B-3B] P2 corpus C identity:');
  for (const r of ccRuns) {
    console.log(
      `  k=${r.k} detected=${r.detectedCount} retained=${r.retainedStructureCenters.join('/')} missed=${
        r.missedStructureCenters.join('/') || 'none'
      } extra=${r.extraDetections.length} extras=[${r.extraDetections
        .map((e) => `${e.bindingEnergy}(d=${e.deltaBE},p=${e.topologicalProminence})`)
        .join(', ')}]`
    );
  }
  console.log('[C2B-3B] P1 (raw) corpus C counts:');
  for (const r of pick(rawSweep, ['C-synthetic-positives'], REQUIRED_K)) {
    console.log(`  k=${r.k} detected=${r.detectedCount}`);
  }
  console.log('[C2B-3B] negatives (P2):');
  for (const nc of negativeControls) {
    console.log(
      `  ${nc.corpusId} k=${nc.k} detected=${nc.detectedCount}${
        nc.detection
          ? ` at BE=${nc.detection.bindingEnergy} prom=${nc.detection.topologicalProminence} thr=${nc.threshold}`
          : ''
      }`
    );
  }
}

main().catch((err) => {
  console.error('[C2B-3B] audit failed:', err);
  process.exit(1);
});

function runSweep(pipeline: 'P2_PRODUCTION' | 'P1_RAW', kList: number[]): CorpusRunSummary[] {
  const runner = pipeline === 'P2_PRODUCTION' ? runProductionPipeline : runRawPipeline;
  const results: CorpusRunSummary[] = [];
  for (const corpus of XPS_CALIBRATION_CORPORA) {
    for (const k of kList) {
      const out = runner(corpus, k);
      results.push(summarize(corpus, k, out, mapDetections(corpus, out)));
    }
  }
  return results;
}


