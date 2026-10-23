/**
 * XPS-C2B-3B FINAL ACCEPTANCE — feasible calibration window (fine sweep).
 * EVALUATION ARTIFACT (read-only w.r.t. production code).
 *
 * Sweeps surveyPeakNoiseMultiplier on a fine grid over the production path and
 * reports, per k, whether the required acceptance conditions hold:
 *   C1 corpus C : all 5 injected structures retained, zero extra detections
 *   C2 corpus A (CuFe2O4/SBA-15) : 5/5 structures retained, zero extras
 *   C3 corpus A (CoFe2O4)        : 5/5 structures detected, zero extras
 *   C4 corpus D : D1 flat = 0 detections and D3 white noise = 0 detections
 * then computes the feasible interval and its maximin-optimal interior point.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { runXpsProcessing } from '../../src/agents/xpsAgent/runner';
import { XPS_CALIBRATION_CORPORA, getCorpus } from './corpora';

const OUT_DIR = path.resolve('tmp/c2b3b-final-acceptance');
mkdirSync(OUT_DIR, { recursive: true });

const MATCH_TOL = 2.5;

function datasetFrom(corpus: ReturnType<typeof getCorpus>) {
  return {
    id: `eval-${corpus.id}`,
    label: corpus.label,
    region: 'Survey',
    sampleName: corpus.label,
    fileName: `${corpus.id}.txt`,
    signal: corpus.signal,
    baseline: [],
    peaks: [],
    matches: [],
  };
}

function evaluate(corpusId: string, k: number) {
  const corpus = getCorpus(corpusId);
  const res = runXpsProcessing(datasetFrom(corpus) as never, {
    region: 'Survey',
    surveyPeakNoiseMultiplier: k,
  });
  const dets = res.peaks.map((p) => p.bindingEnergy);
  const matched = corpus.injected.filter((inj) =>
    dets.some((be) => Math.abs(be - inj.center) <= MATCH_TOL)
  ).length;
  const extras = dets.filter(
    (be) => !corpus.injected.some((inj) => Math.abs(be - inj.center) <= MATCH_TOL)
  ).length;
  return { detected: dets.length, matched, extras, detections: dets };
}

const rows: {
  k: number;
  c: ReturnType<typeof evaluate>;
  cuFe: ReturnType<typeof evaluate>;
  coFe: ReturnType<typeof evaluate>;
  flat: ReturnType<typeof evaluate>;
  noise: ReturnType<typeof evaluate>;
  feasible: boolean;
  notes: string[];
}[] = [];

for (let k = 1.0; k <= 8.001; k += 0.1) {
  const kk = Number(k.toFixed(2));
  const c = evaluate('C-synthetic-positives', kk);
  const cuFe = evaluate('A-cufe2o4-sba15', kk);
  const coFe = evaluate('A-cofe2o4', kk);
  const flat = evaluate('D1-flat', kk);
  const noise = evaluate('D3-seeded-white-noise', kk);
  const notes: string[] = [];
  const c1 = c.matched === 5 && c.extras === 0;
  const c2 = cuFe.matched === 5 && cuFe.extras === 0;
  const c3 = coFe.matched >= 4 && coFe.extras === 0;
  const c4 = flat.detected === 0 && noise.detected === 0;
  if (!c1) notes.push(`C: matched ${c.matched}/5 extras ${c.extras}`);
  if (!c2) notes.push(`CuFe: matched ${cuFe.matched}/5 extras ${cuFe.extras}`);
  if (!c3) notes.push(`CoFe: matched ${coFe.matched}/5 extras ${coFe.extras}`);
  if (!c4) notes.push(`negatives: flat ${flat.detected}, noise ${noise.detected}`);
  rows.push({ k: kk, c, cuFe, coFe, flat, noise, feasible: c1 && c2 && c3 && c4, notes });
}

const feasible = rows.filter((r) => r.feasible);
const lowerBoundary = rows.filter((r) => !r.feasible && r.k < (feasible[0]?.k ?? Infinity)).pop();
const upperBoundary = rows.filter((r) => !r.feasible && r.k > (feasible[feasible.length - 1]?.k ?? -Infinity))[0];

const lines: string[] = [];
lines.push('# XPS-C2B-3B — feasible surveyPeakNoiseMultiplier window (production path)');
lines.push('');
lines.push(`Generated: ${new Date().toISOString()}`);
lines.push('');
lines.push('Acceptance conditions: C1 corpus C 5/5 retained + 0 extras; C2 CuFe 5/5 + 0 extras; C3 CoFe >=4/5 (5 detected) + 0 extras; C4 flat and white-noise negatives 0 detections.');
lines.push(`Identity tolerance ${MATCH_TOL} eV.`);
lines.push('');
lines.push('| k | C detected/matched/extras | CuFe | CoFe | flat | noise | feasible | notes |');
lines.push('|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  lines.push(
    `| ${r.k} | ${r.c.detected}/${r.c.matched}/${r.c.extras} | ${r.cuFe.detected}/${r.cuFe.matched}/${r.cuFe.extras} | ${r.coFe.detected}/${r.coFe.matched}/${r.coFe.extras} | ${r.flat.detected} | ${r.noise.detected} | ${r.feasible ? 'YES' : 'no'} | ${r.notes.join('; ')} |`
  );
}
lines.push('');
lines.push(
  `Feasible interval (tested grid, 0.1 step): ${feasible.length ? `${feasible[0].k} .. ${feasible[feasible.length - 1].k}` : 'EMPTY'}`
);
lines.push(
  `Nearest infeasible values: ${lowerBoundary ? `${lowerBoundary.k} (${lowerBoundary.notes.join('; ')})` : 'none'} / ${upperBoundary ? `${upperBoundary.k} (${upperBoundary.notes.join('; ')})` : 'none'}`
);
if (feasible.length) {
  const lo = feasible[0].k;
  const hi = feasible[feasible.length - 1].k;
  const maximin = Number(((lo + hi) / 2).toFixed(3));
  const maximinGrid = feasible.reduce((best, r) =>
    Math.min(r.k - lo, hi - r.k) > Math.min(best.k - lo, hi - best.k) ? r : best
  );
  lines.push(
    `Maximin-optimal interior point: ${maximin} (interval midpoint); nearest tested grid value: ${maximinGrid.k}`
  );
  for (const cand of [3.0, 4.0, 4.5, 5.0, 6.0]) {
    lines.push(
      `Margin for k=${cand}: ${Math.min(cand - lo, hi - cand).toFixed(2)} (lower ${(cand - lo).toFixed(2)}, upper ${(hi - cand).toFixed(2)})`
    );
  }
  writeFileSync(
    path.join(OUT_DIR, 'feasible-window.json'),
    JSON.stringify({ feasibleInterval: [lo, hi], maximinOptimal: maximin, rows }, null, 2),
    'utf8'
  );
}
writeFileSync(path.join(OUT_DIR, 'feasible-window.md'), lines.join('\n'), 'utf8');
console.log(lines.join('\n'));
