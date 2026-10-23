/**
 * XPS-C2B-3B NON-CONVERGENCE POLICY EVALUATION
 * Minimal ESM script, no TypeScript, no type annotations.
 */

import {
  computeShirleyBackground,
  smoothData,
  estimateNoiseSecondDifferenceMad,
  detectPeaksTopological,
} from '../../src/agents/xpsAgent/runner.js';
import { XPS_CALIBRATION_CORPORA, getCorpus } from './corpora.js';

const corpora = XPS_CALIBRATION_CORPORA;
const K = 5.0;
const TOL = 2.5;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function identityMatch(peaks, injected) {
  let matched = 0;
  for (const inj of injected) {
    for (const p of peaks) {
      if (Math.abs(p.bindingEnergy - inj.center) <= TOL) {
        matched++;
        break;
      }
    }
  }
  let extras = 0;
  for (const p of peaks) {
    let isExtra = true;
    for (const inj of injected) {
      if (Math.abs(p.bindingEnergy - inj.center) <= TOL) {
        isExtra = false;
        break;
      }
    }
    if (isExtra) extras++;
  }
  const peakBEs = [];
  for (const p of peaks) peakBEs.push(p.bindingEnergy);
  return { matched, extras, peakBEs };
// ---------------------------------------------------------------------------
// Policy implementations
// ---------------------------------------------------------------------------
function runPolicyA(corpus, k) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = runShirley(corpus);
  
  if (!bg.converged) {
    return {
      peaks: [],
      sigma: 0,
      thresh: 0,
      method: 'VALIDATION_BLOCKED',
      caveats: ['VALIDATION_BLOCKED: Shirley non-converged; no peak evidence promoted.'],
    };
  }
  
  const corrected = bg.corrected;
  const sigma = estimateNoiseSecondDifferenceMad(corrected);
  const smoothed = smoothData(corrected, 5);
  const detSignal = smoothed.map(function(v) { return Math.max(0, v); });
  const peaks = detectPeaksTopological(be, detSignal, sigma, k, 0.5);
  
  return {
    peaks: peaks.map(function(p) { return { bindingEnergy: p.bindingEnergy, intensity: p.intensity, fwhm: p.fwhm, area: p.area }; }),
    sigma,
    thresh: k * sigma,
    method: 'SHIRLEY_CONVERGED',
    caveats: [],
  };
}

function runPolicyB(corpus, k) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = runShirley(corpus);
  
  let corrected = bg.corrected;
  let sigma = estimateNoiseSecondDifferenceMad(corrected);
  let method = bg.converged ? 'SHIRLEY_CONVERGED' : 'LINEAR_FALLBACK_DEGRADED';
  const caveats = [];
  
  if (!bg.converged) {
    const n = be.length;
    const start = raw[0];
    const end = raw[n - 1];
    const beSpan = be[0] - be[n - 1];
    const linearCorrected = new Array(n);
    for (let i = 0; i < n; i++) {
      const frac = (be[i] - be[n - 1]) / beSpan;
      linearCorrected[i] = raw[i] - (end + (start - end) * frac);
    }
    corrected = linearCorrected;
    sigma = estimateNoiseSecondDifferenceMad(linearCorrected);
    caveats.push('Shirley non-converged; Linear degraded fallback (requested=Shirley, effective=Linear).');
    method = 'LINEAR_FALLBACK_DEGRADED';
  }
  
  const smoothed = smoothData(corrected, 5);
  const detSignal = smoothed.map(function(v) { return Math.max(0, v); });
  const peaks = detectPeaksTopological(be, detSignal, sigma, k, 0.5);
  
  return {
    peaks: peaks.map(function(p) { return { bindingEnergy: p.bindingEnergy, intensity: p.intensity, fwhm: p.fwhm, area: p.area }; }),
    sigma,
    thresh: k * sigma,
    method,
    caveats,
  };
}

function runPolicyC(corpus, k) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = runShirley(corpus);
  
  const corrected = bg.corrected;
  const sigma = estimateNoiseSecondDifferenceMad(corrected);
  const smoothed = smoothData(corrected, 5);
  const detSignal = smoothed.map(function(v) { return Math.max(0, v); });
  const peaks = detectPeaksTopological(be, detSignal, sigma, k, 0.5);
  
  const caveats = [];
  let method = bg.converged ? 'SHIRLEY_CONVERGED' : 'SHIRLEY_UNCONVERGED_AUTHORITY_BLOCK';
  
  if (!bg.converged) {
    caveats.push('Shirley non-converged; peaks from unconverged residual — authority blocked.');
    method = 'SHIRLEY_UNCONVERGED_AUTHORITY_BLOCK';
  }
  
  return {
    peaks: peaks.map(function(p) { return { bindingEnergy: p.bindingEnergy, intensity: p.intensity, fwhm: p.fwhm, area: p.area }; }),
    sigma,
    thresh: k * sigma,
    method,
    caveats,
  };
}
}

function runShirley(corpus) {
  return computeShirleyBackground(corpus.signal.bindingEnergy, corpus.signal.intensity);
}