/**
 * Calibration sweep script for XPS-C2B-3B
 * Tests candidate surveyPeakNoiseMultiplier values across four separated corpora:
 *   A. Deterministic active project Survey fixtures (cufe2o4-sba15, cofe2o4)
 *   B. Deterministic narrow / reference fixtures (isolated, shoulder, doublet)
 *   C. Seeded deterministic synthetic positives (5 injected peaks at varying SNR)
 *   D. Seeded deterministic negative controls (flat line, curved baseline, pure seeded noise)
 */

import { demoProjects, getBuiltInDatasets } from '../src/data/demoProjects';
import {
  validateXpsInput,
  computeShirleyBackground,
  estimateNoiseSecondDifferenceMad,
  detectPeaksTopological,
} from '../src/agents/xpsAgent/runner';

// PRNG for seeded synthetic corpora
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianNoise(prng: () => number, sigma: number): number {
  const u1 = Math.max(1e-15, prng());
  const u2 = prng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * sigma;
}

// Corpus A: Project survey datasets
const projCu = demoProjects.find((p) => p.id === 'cufe2o4-sba15')!;
const projCo = demoProjects.find((p) => p.id === 'cofe2o4')!;
const dsCu = getBuiltInDatasets(projCu).find((d) => d.technique === 'XPS')!;
const dsCo = getBuiltInDatasets(projCo).find((d) => d.technique === 'XPS')!;

// Corpus A signals (sorted descending)
function toDescendingSignal(dataPoints: { x: number; y: number }[]) {
  const sorted = [...dataPoints].sort((a, b) => b.x - a.x);
  return {
    bindingEnergy: sorted.map((p) => p.x),
    intensity: sorted.map((p) => p.y),
  };
}
const corpusA_Cu = toDescendingSignal(dsCu.dataPoints);
const corpusA_Co = toDescendingSignal(dsCo.dataPoints);

// Corpus B: Reference fixtures (isolated, shoulder, doublet)
// BE from 1000 down to 200 (step 1 eV, n = 801)
const beRef: number[] = [];
for (let be = 1000; be >= 200; be -= 1) beRef.push(be);

// B1: Isolated peak at 500 eV
const corpusB_Isolated = {
  bindingEnergy: beRef,
  intensity: beRef.map((be) => 100 + 500 * Math.exp(-Math.pow((be - 500) / 2.5, 2))),
};

// B2: Shoulder (main peak at 500 eV, shoulder at 506 eV)
const corpusB_Shoulder = {
  bindingEnergy: beRef,
  intensity: beRef.map(
    (be) =>
      100 +
      600 * Math.exp(-Math.pow((be - 500) / 3.0, 2)) +
      300 * Math.exp(-Math.pow((be - 506) / 2.0, 2))
  ),
};

// B3: Doublet (peaks at 710 and 724 eV, delta = 14 eV)
const corpusB_Doublet = {
  bindingEnergy: beRef,
  intensity: beRef.map(
    (be) =>
      100 +
      700 * Math.exp(-Math.pow((be - 710) / 2.5, 2)) +
      450 * Math.exp(-Math.pow((be - 724) / 2.5, 2))
  ),
};

// Corpus C: Seeded deterministic synthetic positives
// Injected peaks at 933, 780, 711, 531, 285 eV with seeded noise (sigma = 3.0)
const prngC = mulberry32(421337);
const beSyn: number[] = [];
for (let be = 1100; be >= 200; be -= 0.5) beSyn.push(Number(be.toFixed(1)));

const corpusC_Synthetic = {
  bindingEnergy: beSyn,
  intensity: beSyn.map((be) => {
    let signal = 150 + 80 * Math.exp(-(1100 - be) / 400); // background
    // Peak 1: 933 eV (strong: 300)
    signal += 300 * Math.exp(-Math.pow((be - 933) / 2.0, 2));
    // Peak 2: 780 eV (moderate: 180)
    signal += 180 * Math.exp(-Math.pow((be - 780) / 2.2, 2));
    // Peak 3: 711 eV (moderate: 140)
    signal += 140 * Math.exp(-Math.pow((be - 711) / 2.1, 2));
    // Peak 4: 531 eV (weaker: 80)
    signal += 80 * Math.exp(-Math.pow((be - 531) / 1.8, 2));
    // Peak 5: 285 eV (weaker: 50)
    signal += 50 * Math.exp(-Math.pow((be - 285) / 1.5, 2));
    // Noise (sigma = 3.0)
    signal += gaussianNoise(prngC, 3.0);
    return Math.max(0, signal);
  }),
};

// Corpus D: Seeded negative controls
// D1: Pure flat line
const corpusD_Flat = {
  bindingEnergy: beRef,
  intensity: beRef.map(() => 100),
};

// D2: Pure curved exponential baseline without peaks
const corpusD_Curve = {
  bindingEnergy: beRef,
  intensity: beRef.map((be) => 100 + 150 * Math.exp(-(1000 - be) / 500)),
};

// D3: Pure seeded Gaussian white noise (sigma = 5.0, no true peaks)
const prngD = mulberry32(998877);
const corpusD_Noise = {
  bindingEnergy: beRef,
  intensity: beRef.map(() => Math.max(0, 100 + gaussianNoise(prngD, 5.0))),
};

// Process signal function
function runPipeline(
  signal: { bindingEnergy: number[]; intensity: number[] },
  noiseMultiplier: number
) {
  validateXpsInput(signal);
  const { baseline, corrected } = computeShirleyBackground(
    signal.bindingEnergy,
    signal.intensity
  );
  const sigmaNoise = estimateNoiseSecondDifferenceMad(corrected);
  const detectionSignal = corrected.map((v) => Math.max(0, v));
  const peaks = detectPeaksTopological(
    signal.bindingEnergy,
    detectionSignal,
    sigmaNoise,
    noiseMultiplier,
    1.0
  );
  return { sigmaNoise, peaksCount: peaks.length, peaks };
}

const candidates = [1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0, 6.0, 8.0];

console.log('=== XPS-C2B-3B CALIBRATION SWEEP ===\n');
console.log(
  'Multiplier | CuFe-SBA (A) | CoFe2O4 (A) | Iso (B) | Shld (B) | Dblt (B) | Syn Pos (C) [exp 5] | Flat (D) | Curve (D) | Noise (D) [exp 0]'
);
console.log('-'.repeat(125));

for (const k of candidates) {
  const resCu = runPipeline(corpusA_Cu, k);
  const resCo = runPipeline(corpusA_Co, k);
  const resIso = runPipeline(corpusB_Isolated, k);
  const resShld = runPipeline(corpusB_Shoulder, k);
  const resDblt = runPipeline(corpusB_Doublet, k);
  const resSyn = runPipeline(corpusC_Synthetic, k);
  const resFlat = runPipeline(corpusD_Flat, k);
  const resCurve = runPipeline(corpusD_Curve, k);
  const resNoise = runPipeline(corpusD_Noise, k);

  console.log(
    `${k.toFixed(1).padStart(10)} | ${String(resCu.peaksCount).padStart(12)} | ${String(resCo.peaksCount).padStart(11)} | ${String(resIso.peaksCount).padStart(7)} | ${String(resShld.peaksCount).padStart(8)} | ${String(resDblt.peaksCount).padStart(8)} | ${String(resSyn.peaksCount).padStart(19)} | ${String(resFlat.peaksCount).padStart(8)} | ${String(resCurve.peaksCount).padStart(9)} | ${String(resNoise.peaksCount).padStart(18)}`
  );
}
