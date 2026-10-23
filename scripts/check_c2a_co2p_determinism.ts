/**
 * check_c2a_co2p_determinism.ts
 *
 * Read-only diagnostic: does the workspace CoFe2O4 XPS dataset produce a
 * deterministic Co 2p regional result (peaks/matches)? Used to classify the
 * browser-observed Matched 0 vs 1 variance. No production behavior changed.
 */

const memory: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => memory[k] ?? null,
  setItem: (k: string, v: string) => { memory[k] = String(v); },
  removeItem: (k: string) => { delete memory[k]; },
  clear: () => { Object.keys(memory).forEach((k) => delete memory[k]); },
  get length() { return Object.keys(memory).length; },
  key: (i: number) => Object.keys(memory)[i] ?? null,
};
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = mockStorage;

import { getDatasetsByTechnique } from '../src/data/demoProjects';
import { demoDatasetToXpsDataset } from '../src/utils/techniqueDatasetAdapters';
import { runXpsProcessing } from '../src/agents/xpsAgent/runner';

const datasets = getDatasetsByTechnique('cofe2o4', 'XPS');
console.log('COFE2O4 XPS datasets:', datasets.map((d) => ({ id: d.id, file: d.fileName, points: d.dataPoints.length })));

for (const ds of datasets) {
  const adapted = demoDatasetToXpsDataset(ds);
  const survey = runXpsProcessing(adapted, { region: 'Survey' });
  const runs = [1, 2, 3].map(() => runXpsProcessing(adapted, { region: 'Co 2p' }));
  console.log(JSON.stringify({
    datasetId: ds.id,
    surveyPeaks: survey.peaks.length,
    surveyMatches: survey.matches.length,
    co2p: runs.map((r) => ({
      peaks: r.peaks.length,
      matches: r.matches.length,
      matchesDetail: r.matches.map((m) => `${m.peakId}@${m.observedBE.toFixed(1)} ${m.element} ${m.oxidationState} c=${m.confidence.toFixed(3)}`),
      steps: r.processingSteps.filter((s) => /Region focus|Peak fitting|Chemical state/.test(s)),
    })),
  }, null, 2));
}
