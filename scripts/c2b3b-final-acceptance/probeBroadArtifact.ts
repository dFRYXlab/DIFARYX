/**
 * XPS-C2B-3B BROAD RESIDUAL ARTIFACT — post-fix verification.
 */

import {
  runXpsProcessing,
  computeShirleyBackground,
  smoothData,
  estimateNoiseSecondDifferenceMad,
  detectPeaksTopological,
  computeTopologicalProminence,
} from '../../src/agents/xpsAgent/runner';
import { XPS_CALIBRATION_CORPORA, getCorpus } from './corpora';

function forensicReportProduction(corpus: ReturnType<typeof getCorpus>, k: number) {
  const be = corpus.signal.bindingEnergy;
  const raw = corpus.signal.intensity;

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
    { region: 'Survey', surveyPeakNoiseMultiplier: k }
  );

  const bg = computeShirleyBackground(be, raw);
  const smoothed = smoothData(bg.corrected, 5);
  const detectionSignal = smoothed.map((v) => Math.max(0, v));
  const sigma = estimateNoiseSecondDifferenceMad(bg.corrected);

  console.log(`\n=== ${corpus.id} PRODUCTION (k=${k}) ===`);
  console.log(`injected centers: ${corpus.injected.map((i) => i.center).join(', ') || 'none'}`);
  console.log(`sigmaNoise: ${sigma.toFixed(6)}`);
  console.log(`threshold: ${(k * sigma).toFixed(6)}`);
  console.log(`detections: ${res.peaks.length}`);
  for (const p of res.peaks) {
    const idx = be.indexOf(p.bindingEnergy);
    const prom = computeTopologicalProminence(detectionSignal, idx);
    const inj = corpus.injected.find((i) => Math.abs(i.center - p.bindingEnergy) <= 2.5);
    console.log(`  extra? ${!inj ? 'YES' : 'NO'}  BE=${p.bindingEnergy}  I=${p.intensity.toFixed(3)}  FWHM=${p.fwhm.toFixed(1)}  area=${p.area.toFixed(1)}  prom=${prom.prominence.toFixed(6)}  threshold=${(k*sigma).toFixed(6)}  ratio=${(prom.prominence/(k*sigma)).toFixed(3)}  eV from high=${Math.abs(p.bindingEnergy-be[0]).toFixed(1)}  eV from low=${Math.abs(p.bindingEnergy-be[be.length-1]).toFixed(1)}  idx=${idx}/${be.length}`);
  }
  console.log(`  caveats: ${res.caveats.length}`);
  for (const c of res.caveats) console.log(`    - ${c}`);
}

const testCases = [
  { id: 'xps-a3-fe2p', corpusId: 'A-cofe2o4', label: 'CoFe2O4 project survey (Fe2+)' },
  { id: 'xps-a13-beyond-cu2p', corpusId: 'A-cufe2o4-sba15', label: 'CuFe2O4/SBA-15 project survey (Cu2+ beyond tol)' },
  { id: 'xps-b4-sodium', corpusId: 'D3-seeded-white-noise', label: 'seeded white noise negative' },
  { id: 'curved-neg', corpusId: 'D2-curved-exponential', label: 'curved exponential negative' },
];

for (const tc of testCases) {
  const corpus = getCorpus(tc.corpusId);
  console.log(`\n${'='.repeat(60)}`);
  console.log(`CASE: ${tc.id}  (${tc.label})`);
  console.log(`${'='.repeat(60)}`);
  forensicReportProduction(corpus, 5.0);
}