/**
 * XPS-C2B-3B FINAL ACCEPTANCE — negative-control caveat / provenance probe.
 * EVALUATION ARTIFACT (read-only w.r.t. production code).
 *
 * Prints the full production result metadata (caveats, processing steps,
 * scientific summary) for the flat, curved-exponential and white-noise
 * negative controls, to establish whether the surrogate feature on the curved
 * control is surfaced to the scientist and with which provenance.
 */

import { runXpsProcessing } from '../../src/agents/xpsAgent/runner';
import { getCorpus } from './corpora';

for (const id of ['D1-flat', 'D2-curved-exponential', 'D3-seeded-white-noise']) {
  const corpus = getCorpus(id);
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

  console.log(`=== ${id} (k = 5.0, production path)`);
  console.log(`  detected peaks        : ${res.peaks.map((p) => `${p.bindingEnergy} eV (I=${p.intensity.toFixed(2)}, FWHM=${p.fwhm.toFixed(1)})`).join(', ') || 'none'}`);
  console.log(`  confidence            : ${res.confidence}`);
  console.log(`  scientificSummary     : ${res.scientificSummary}`);
  console.log(`  algorithmVersion      : ${res.processingAlgorithmVersion}`);
  console.log(`  caveats (${res.caveats.length}):`);
  for (const c of res.caveats) console.log(`    - ${c}`);
  console.log(`  processingSteps (${res.processingSteps.length}):`);
  for (const s of res.processingSteps) console.log(`    - ${s}`);
  console.log('');
}
