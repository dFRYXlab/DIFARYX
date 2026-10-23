/**
 * XPS-C2B-3B FINAL ACCEPTANCE — shoulder / weak-feature preservation probe.
 * EVALUATION ARTIFACT (read-only w.r.t. production code).
 *
 * Answers: is the B2 "shoulder" fixture structure detectable after the
 * production Shirley + smoothing + non-negative-projection pipeline, and if
 * not, is the loss caused by the background model or by the prominence rule?
 */

import {
  runXpsProcessing,
  computeShirleyBackground,
  smoothData,
  estimateNoiseSecondDifferenceMad,
} from '../../src/agents/xpsAgent/runner';
import { getCorpus } from './corpora';

function localMaxima(be: number[], y: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < y.length - 1; i++) {
    if (y[i] > y[i - 1] && y[i] > y[i + 1]) out.push(be[i]);
  }
  return out;
}

for (const id of ['B2-shoulder', 'B1-isolated', 'B3-doublet', 'C-synthetic-positives']) {
  const corpus = getCorpus(id);
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;
  const bg = computeShirleyBackground(be, raw);
  const smoothedCorrected = smoothData(bg.corrected, 5);
  const detectionSignal = smoothedCorrected.map((v) => Math.max(0, v));

  const res = runXpsProcessing(
    {
      id: `eval-${corpus.id}`,
      label: corpus.label,
      region: 'Survey',
      sampleName: corpus.label,
      fileName: `${corpus.id}.txt`,
      signal: corpus.signal,
      baseline: [],
      peaks: [],
      matches: [],
    } as never,
    { region: 'Survey', surveyPeakNoiseMultiplier: 5.0 }
  );

  console.log(`=== ${id}`);
  console.log(`  injected centers                     : ${corpus.injected.map((i) => i.center).join(', ') || 'none'}`);
  console.log(`  true-signal local maxima             : ${localMaxima(be, raw).join(', ')}`);
  console.log(`  signed-corrected local maxima        : ${localMaxima(be, bg.corrected).join(', ')}`);
  console.log(`  smoothed detector local maxima       : ${localMaxima(be, detectionSignal).join(', ')}`);
  console.log(`  sigmaNoise                           : ${estimateNoiseSecondDifferenceMad(bg.corrected).toFixed(6)}`);
  console.log(`  production detections (k=5, Survey)  : ${res.peaks.map((p) => p.bindingEnergy).join(', ')}`);
  console.log(`  shirley iterations/converged         : ${bg.iterationsUsed}/${bg.converged}`);
  console.log('');
}
