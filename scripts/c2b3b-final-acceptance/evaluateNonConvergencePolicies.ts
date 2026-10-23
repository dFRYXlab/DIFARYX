/**
 * XPS-C2B-3B NON-CONVERGENCE POLICY EVALUATION
 * Evaluates three policy families against reproduced corpora.
 * EVALUATION ARTIFACT — read-only w.r.t. production code.
 */

import {
  computeShirleyBackground,
  smoothData,
  estimateNoiseSecondDifferenceMad,
  detectPeaksTopological,
  computeTopologicalProminence,
} from '../../src/agents/xpsAgent/runner';
import { XPS_CALIBRATION_CORPORA, getCorpus } from './corpora';

const corpora = XPS_CALIBRATION_CORPORA;
const REQUIRED_K = [5.0];

function identityMatch(peaks: { bindingEnergy: number }[], injected: { center: number }[], tolerance = 2.5) {
  const matched = injected.filter(inj => 
    peaks.some(p => Math.abs(p.bindingEnergy - inj.center) <= tolerance)
  ).length;
  const extras = peaks.filter(p => 
// ---------------------------------------------------------------------------
// Policy implementations
// ---------------------------------------------------------------------------

// Policy A: VALIDATION_BLOCKED — no peaks from unconverged Shirley
function evaluatePolicyA(corpus, k) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = computeShirleyBackground(be, raw);
  
  if (!bg.converged) {
    return {
      peaks: [],
      sigmaNoise: 0,
      threshold: 0,
      caveats: ['VALIDATION_BLOCKED: Shirley background did not converge; no peak evidence promoted.'],
      method: 'VALIDATION_BLOCKED',
    };
  }
  
  const detectionCorrected = bg.corrected;
  const detectionSigma = estimateNoiseSecondDifferenceMad(detectionCorrected);
  const smoothed = smoothData(detectionCorrected, 5);
  const detectionSignal = smoothed.map(function(v) { return Math.max(0, v); });
  const peaks = detectPeaksTopological(be, detectionSignal, detectionSigma, k, 0.5);
  
  return {
    peaks: peaks.map(p => ({ bindingEnergy: p.bindingEnergy, intensity: p.intensity, fwhm: p.fwhm, area: p.area })),
    sigmaNoise: detectionSigma,
    threshold: k * detectionSigma,
    caveats: [],
    method: 'SHIRLEY_CONVERGED',
  };
}

// Policy B: EXPLICIT DEGRADED LINEAR FALLBACK
function evaluatePolicyB(corpus, k) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = computeShirleyBackground(be, raw);
  
  let detectionCorrected = bg.corrected;
  let detectionSigma = estimateNoiseSecondDifferenceMad(detectionCorrected);
  let method = bg.converged ? 'SHIRLEY_CONVERGED' : 'LINEAR_FALLBACK_DEGRADED';
  const caveats: string[] = [];
  
  if (!bg.converged) {
    const n = be.length;
    const start = raw[0];
    const end = raw[n - 1];
    const beSpan = be[0] - be[n - 1];
    const linearCorrected = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const frac = (be[i] - be[n - 1]) / beSpan;
      linearCorrected[i] = raw[i] - (end + (start - end) * frac);
    }
    detectionCorrected = linearCorrected;
    detectionSigma = estimateNoiseSecondDifferenceMad(linearCorrected);
    caveats.push('Shirley non-converged; peak detection performed on Linear-background residual as degraded fallback (requested=Shirley, effective=Linear).');
    method = 'LINEAR_FALLBACK_DEGRADED';
  }
  
  const smoothed = smoothData(detectionCorrected, 5);
  const detectionSignal = smoothed.map(function(v) { return Math.max(0, v); });
  const peaks = detectPeaksTopological(be, detectionSignal, detectionSigma, k, 0.5);
  
  return {
    peaks: peaks.map(p => ({ bindingEnergy: p.bindingEnergy, intensity: p.intensity, fwhm: p.fwhm, area: p.area })),
    sigmaNoise: detectionSigma,
    threshold: k * detectionSigma,
    caveats,
    method,
  };
}

// Policy C: NON-CONVERGED SHIRLEY WITH AUTHORITY BLOCK
function evaluatePolicyC(corpus, k) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = computeShirleyBackground(be, raw);
  
  const detectionCorrected = bg.corrected;
  const detectionSigma = estimateNoiseSecondDifferenceMad(detectionCorrected);
  const smoothed = smoothData(detectionCorrected, 5);
  const detectionSignal = smoothed.map(function(v) { return Math.max(0, v); });
  const peaks = detectPeaksTopological(be, detectionSignal, detectionSigma, k, 0.5);
  
  const caveats: string[] = [];
  let method = bg.converged ? 'SHIRLEY_CONVERGED' : 'SHIRLEY_UNCONVERGED_AUTHORITY_BLOCK';
  
  if (!bg.converged) {
    caveats.push('Shirley background did not converge; peaks from unconverged residual — authority blocked, not promoted as ordinary scientific evidence.');
    method = 'SHIRLEY_UNCONVERGED_AUTHORITY_BLOCK';
  }
  
  return {
    peaks: peaks.map(p => ({ bindingEnergy: p.bindingEnergy, intensity: p.intensity, fwhm: p.fwhm, area: p.area })),
    sigmaNoise: detectionSigma,
    threshold: k * detectionSigma,
    caveats,
    method,
// ---------------------------------------------------------------------------
// Evaluation runner
// ---------------------------------------------------------------------------
function evaluatePolicy(name, evaluator) {
  console.log(`\n=== ${name} ===`);
  for (const corpus of corpora) {
    for (const k of REQUIRED_K) {
      const result = evaluator(corpus, k);
      const { matched, extras, peakBEs } = identityMatch(
        result.peaks.map(p => ({ bindingEnergy: p.bindingEnergy })),
        corpus.injected
      );
      console.log(
        `${corpus.id.padEnd(25)} ${result.method.padEnd(35)} det=${result.peaks.length} matched=${matched}/${corpus.expectedStructureCount} extras=${extras} peaks=[${peakBEs.join(', ')}] sigma=${result.sigmaNoise?.toFixed(4) ?? 'n/a'} thresh=${result.threshold?.toFixed(4) ?? 'n/a'}`
      );
      if (result.caveats.length) {
        for (const c of result.caveats) console.log(`  CAVEAT: ${c}`);
      }
    }
  }
}

console.log('XPS-C2B-3B NON-CONVERGENCE POLICY COMPARISON');
console.log('k values:', REQUIRED_K);
console.log('Corpora:', corpora.map(c => c.id).join(', '));

evaluatePolicy('POLICY A: VALIDATION_BLOCKED', evaluatePolicyA);
evaluatePolicy('POLICY B: EXPLICIT DEGRADED LINEAR FALLBACK', evaluatePolicyB);
evaluatePolicy('POLICY C: NON-CONVERGED SHIRLEY AUTHORITY BLOCK', evaluatePolicyC);

// ---------------------------------------------------------------------------
// Project Survey 5→4 explanation
// ---------------------------------------------------------------------------
console.log('\n\n=== PROJECT SURVEY 5→4 EXPLANATION ===');
for (const corpusId of ['A-cufe2o4-sba15', 'A-cofe2o4']) {
  const corpus = getCorpus(corpusId);
  const bg = computeShirleyBackground(corpus.signal.bindingEnergy, corpus.signal.intensity);
  
  // Policy B (Linear fallback) results
  const linearRes = evaluatePolicyB(corpus, 5.0);
  const { matched, extras, peakBEs } = identityMatch(
    linearRes.peaks.map(p => ({ bindingEnergy: p.bindingEnergy })),
    corpus.injected
  );
  
  console.log(`\n${corpusId}:`);
  console.log(`  Injected centers: [${corpus.injected.map(i => i.center).join(', ')}]`);
  console.log(`  Linear fallback detected: [${peakBEs.join(', ')}]`);
  console.log(`  Matched: ${matched}/${corpus.expectedStructureCount}`);
  
  const missing = corpus.injected.filter(inj => 
    !linearRes.peaks.some(p => Math.abs(p.bindingEnergy - inj.center) <= 2.5)
  );
  console.log(`  Missing: [${missing.map(m => m.center).join(', ')}]`);
  
  // Also check Shirley (unconverged) raw detections
  const shirleyRes = evaluatePolicyC(corpus, 5.0);
  const { matched: m2, extras: e2, peakBEs: p2 } = identityMatch(
    shirleyRes.peaks.map(p => ({ bindingEnergy: p.bindingEnergy })),
    corpus.injected
  );
  console.log(`  Unconverged Shirley detected: [${p2.join(', ')}]`);
  console.log(`  Unconverged Shirley matched: ${m2}/${corpus.expectedStructureCount}`);
}
  };
}
    !injected.some(inj => Math.abs(p.bindingEnergy - inj.center) <= tolerance)
  ).length;
  return { matched, extras, peakBEs: peaks.map(p => p.bindingEnergy) };
}