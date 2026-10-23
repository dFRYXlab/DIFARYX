/**
 * XPS-C2B-3B FINAL ACCEPTANCE — deterministic evaluation corpora.
 *
 * EVALUATION ARTIFACT. Nothing in this folder is imported by production code.
 * The corpora mirror scripts/calibration_sweep_c2b3b.ts (same seeds, same
 * injected structures, same axis grids) and additionally carry explicit
 * injected-structure identity metadata required by the C2B-3B acceptance audit.
 */

import { demoProjects, getBuiltInDatasets } from '../../src/data/demoProjects';

export interface InjectedStructure {
  label: string;
  center: number;
  amplitude: number;
  widthFwhm: number;
}

export interface Corpus {
  id: string;
  label: string;
  kind: 'PROJECT_SURVEY' | 'REFERENCE_FIXTURE' | 'POSITIVE_INJECTED' | 'NEGATIVE_CONTROL';
  signal: { bindingEnergy: number[]; intensity: number[] };
  injected: InjectedStructure[];
  /** Expected count of injected / known structures. 0 => negative control. */
  expectedStructureCount: number;
  notes: string;
}

// ---------------------------------------------------------------------------
// Seeded PRNG (identical to the frozen calibration sweep script)
// ---------------------------------------------------------------------------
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

function toDescendingSignal(dataPoints: { x: number; y: number }[]) {
  const sorted = [...dataPoints].sort((a, b) => b.x - a.x);
  return {
    bindingEnergy: sorted.map((p) => p.x),
    intensity: sorted.map((p) => p.y),
  };
}

// ---------------------------------------------------------------------------
// Corpus A — deterministic active project Survey fixtures
// ---------------------------------------------------------------------------
function projectSurvey(projectId: string): Corpus {
  const project = demoProjects.find((p) => p.id === projectId);
  if (!project) throw new Error(`project ${projectId} not found`);
  const ds = getBuiltInDatasets(project).find((d) => d.technique === 'XPS');
  if (!ds) throw new Error(`XPS dataset for ${projectId} not found`);

  // Replicates the deterministic branch inside makeXpsPattern (demoProjects.ts)
  const cobalt = project.material.toLowerCase().includes('cobalt');
  const centers = cobalt
    ? [
        { c: 531, h: 66, w: 7.5 },
        { c: 710, h: 72, w: 8.8 },
        { c: 724, h: 51, w: 9.3 },
        { c: 780, h: 60, w: 9.5 },
        { c: 796, h: 43, w: 10.8 },
      ]
    : [
        { c: 531, h: 68, w: 7.4 },
        { c: 710, h: 78, w: 8.8 },
        { c: 724, h: 52, w: 9.5 },
        { c: 933, h: 55, w: 8.8 },
        { c: 953, h: 38, w: 10.5 },
      ];

  return {
    id: `A-${projectId}`,
    label: `Project survey fixture ${projectId}`,
    kind: 'PROJECT_SURVEY',
    signal: toDescendingSignal(ds.dataPoints),
    injected: centers.map((c) => ({
      label: `injected pseudo-Voigt ${c.c} eV`,
      center: c.c,
      amplitude: c.h,
      widthFwhm: c.w,
    })),
    expectedStructureCount: 5,
    notes:
      'Deterministic project fixture (makeXpsPattern, seed difaryx-xps-demo-v1:<project>). 520 pts, 0-1200 eV, dE 2.3/2.4 eV. Component widths are FWHM.',
  };
}


// ---------------------------------------------------------------------------
// Corpus B — deterministic narrow reference fixtures (1 eV grid)
// ---------------------------------------------------------------------------
const beRef: number[] = [];
for (let be = 1000; be >= 200; be -= 1) beRef.push(be);

const corpusB_Isolated: Corpus = {
  id: 'B1-isolated',
  label: 'Isolated Gaussian 500 eV (sigma 2.5 eV) on flat 100',
  kind: 'REFERENCE_FIXTURE',
  signal: {
    bindingEnergy: beRef,
    intensity: beRef.map((be) => 100 + 500 * Math.exp(-Math.pow((be - 500) / 2.5, 2))),
  },
  injected: [{ label: 'isolated 500 eV', center: 500, amplitude: 500, widthFwhm: 5.886 }],
  expectedStructureCount: 1,
  notes: 'Single resolved structure; expected detections = 1.',
};

const corpusB_Shoulder: Corpus = {
  id: 'B2-shoulder',
  label: 'Main 500 eV (600) + shoulder 506 eV (300)',
  kind: 'REFERENCE_FIXTURE',
  signal: {
    bindingEnergy: beRef,
    intensity: beRef.map(
      (be) =>
        100 +
        600 * Math.exp(-Math.pow((be - 500) / 3.0, 2)) +
        300 * Math.exp(-Math.pow((be - 506) / 2.0, 2))
    ),
  },
  injected: [
    { label: 'main 500 eV', center: 500, amplitude: 600, widthFwhm: 7.06 },
    { label: 'shoulder 506 eV', center: 506, amplitude: 300, widthFwhm: 4.71 },
  ],
  expectedStructureCount: 2,
  notes:
    'Shoulder is a genuine injected structure. Whether it is topologically detectable is the weak-feature-preservation question under calibration.',
};

const corpusB_Doublet: Corpus = {
  id: 'B3-doublet',
  label: 'Spin-orbit doublet 710 eV (700) / 724 eV (450), split 14 eV',
  kind: 'REFERENCE_FIXTURE',
  signal: {
    bindingEnergy: beRef,
    intensity: beRef.map(
      (be) =>
        100 +
        700 * Math.exp(-Math.pow((be - 710) / 2.5, 2)) +
        450 * Math.exp(-Math.pow((be - 724) / 2.5, 2))
    ),
  },
  injected: [
    { label: '2p3/2 710 eV', center: 710, amplitude: 700, widthFwhm: 5.886 },
    { label: '2p1/2 724 eV', center: 724, amplitude: 450, widthFwhm: 5.886 },
  ],
  expectedStructureCount: 2,
  notes: 'Two partially resolved structures 14 eV apart; expected detections = 2.',
};


// ---------------------------------------------------------------------------
// Corpus C — seeded deterministic synthetic positives (5 injected structures)
// ---------------------------------------------------------------------------
const XPS_C_INJECTED: InjectedStructure[] = [
  { label: 'injected 933 eV (strong)', center: 933, amplitude: 300, widthFwhm: 4.71 },
  { label: 'injected 780 eV (moderate)', center: 780, amplitude: 180, widthFwhm: 5.18 },
  { label: 'injected 711 eV (moderate)', center: 711, amplitude: 140, widthFwhm: 4.95 },
  { label: 'injected 531 eV (weak)', center: 531, amplitude: 80, widthFwhm: 4.24 },
  { label: 'injected 285 eV (weakest)', center: 285, amplitude: 50, widthFwhm: 3.53 },
];

const prngC = mulberry32(421337);
const beSyn: number[] = [];
for (let be = 1100; be >= 200; be -= 0.5) beSyn.push(Number(be.toFixed(1)));

const corpusC_Synthetic: Corpus = {
  id: 'C-synthetic-positives',
  label: 'Seeded synthetic positives — 5 injected structures at 933/780/711/531/285 eV, sigmaNoise 3.0',
  kind: 'POSITIVE_INJECTED',
  signal: {
    bindingEnergy: beSyn,
    intensity: beSyn.map((be) => {
      let signal = 150 + 80 * Math.exp(-(1100 - be) / 400);
      for (const p of XPS_C_INJECTED) {
        signal += p.amplitude * Math.exp(-Math.pow((be - p.center) / (p.widthFwhm / 2.355), 2));
      }
      signal += gaussianNoise(prngC, 3.0);
      return Math.max(0, signal);
    }),
  },
  injected: XPS_C_INJECTED,
  expectedStructureCount: 5,
  notes:
    'Structurally identical to the frozen sweep corpus (seed 421337). Injected widths are declared as FWHM = 2.355 * sigma used in the sweep.',
};

// ---------------------------------------------------------------------------
// Corpus D — seeded negative controls (no true structures)
// ---------------------------------------------------------------------------
const corpusD_Flat: Corpus = {
  id: 'D1-flat',
  label: 'Pure flat line (I = 100)',
  kind: 'NEGATIVE_CONTROL',
  signal: { bindingEnergy: beRef, intensity: beRef.map(() => 100) },
  injected: [],
  expectedStructureCount: 0,
  notes: 'Featureless control.',
};

const corpusD_Curve: Corpus = {
  id: 'D2-curved-exponential',
  label: 'Pure curved exponential background 100 + 150*exp(-(1000-BE)/500), no peaks',
  kind: 'NEGATIVE_CONTROL',
  signal: {
    bindingEnergy: beRef,
    intensity: beRef.map((be) => 100 + 150 * Math.exp(-(1000 - be) / 500)),
  },
  injected: [],
  expectedStructureCount: 0,
  notes:
    'Monotone exponential decay BE 200->1000 eV, curvature concentrated at the low-BE end. Featureless by construction.',
};

const prngD = mulberry32(998877);
const corpusD_Noise: Corpus = {
  id: 'D3-seeded-white-noise',
  label: 'Pure seeded Gaussian white noise sigma 5.0 on 100 (no true peaks)',
  kind: 'NEGATIVE_CONTROL',
  signal: {
    bindingEnergy: beRef,
    intensity: beRef.map(() => Math.max(0, 100 + gaussianNoise(prngD, 5.0))),
  },
  injected: [],
  expectedStructureCount: 0,
  notes: 'Stationary white noise control; expected detections = 0.',
};

export const XPS_CALIBRATION_CORPORA: Corpus[] = [
  projectSurvey('cufe2o4-sba15'),
  projectSurvey('cofe2o4'),
  corpusB_Isolated,
  corpusB_Shoulder,
  corpusB_Doublet,
  corpusC_Synthetic,
  corpusD_Flat,
  corpusD_Curve,
  corpusD_Noise,
];

export function getCorpus(id: string): Corpus {
  const c = XPS_CALIBRATION_CORPORA.find((x) => x.id === id);
  if (!c) throw new Error(`corpus ${id} not found`);
  return c;
}
