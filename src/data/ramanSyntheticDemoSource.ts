import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';

/** Prospectively approved demonstration design. Not an instrument acquisition record. */
export const RAMAN_SYNTHETIC_DEMO = {
  registration: 'cufe2o4-sba15-raman-peak-screening-demo-v1',
  origin: 'Generated synthetic DIFARYX Demo',
  intendedUse: 'Raman peak and candidate mode-screening demonstration',
  scopeAuthority: 'Founder-approved demonstration design, not instrument acquisition',
  scientificStatus: 'Simulated source; experimental applicability unvalidated; scientific validation NOT_RUN',
  projectId: 'cufe2o4-sba15', datasetId: 'cufe2o4-sba15-raman-demo', sourceLabel: 'cufe2o4-sba15_raman_demo.xy',
  sampleIdentity: 'CuFe₂O₄/SBA-15', representation: 'Raman intensity', xUnit: 'cm⁻¹', intensityUnit: 'a.u.',
  generator: {
    module: 'src/data/demoProjects.ts', function: 'makeRamanPattern', configuration: 'difaryx-raman-demo-v1',
    reviewedGitHead: '8c991e726db637014f11f0ce3a8983317c5011c9',
    reviewedModuleSha256: 'f3bac3e166d341215a89da6e24bc63c653b02e94e4b1e2412148db7a40207dac',
    seedText: 'difaryx-raman-demo-v1:cufe2o4-sba15', materialBranch: 'non-iron-oxide', pointCount: 520,
    reviewedMaterial: 'Copper ferrite on mesoporous silica',
    construction: 'Original increasing 100–3200 cm⁻¹ coordinates rounded to 0.1; background 7 + 16*exp(-(x-100)/1650); Gaussian peaks [220,12,13], [382,20,17], [585,40,18], [690,72,21], [960,24,24], [1348,30,36]; fnv1a/mulberry32 seeded Box–Muller noise sigma 0.35; lower clip 0; intensity rounded to 0.001. Construction centers are simulated inputs, not validated detections.',
  },
  arrayEncoding: 'difaryx-generated-array-v1: UTF-8 JSON with ordered [x,y] pairs, identities and axis labels',
  generatedArraySha256: '43012be880c0c7fc36aff8d9014715147ecababb1246e6ec37181333c2e0ffda',
  integrityMeaning: 'Generated numeric input identity, not instrument-file byte provenance',
} as const;
export type RamanSyntheticDemoContext = typeof RAMAN_SYNTHETIC_DEMO;
// Independent review pin, computed from the reviewed registration JSON before enabling it.
const REVIEWED_REGISTRATION_SHA256 = 'b30cb85d5e0ecdeacd15fcf00b0388f227db237c4cbd3abd85ead4e17a012159';
let verifiedPayload: string | undefined;
let verifiedRegistration: string | undefined;
const payload = (s: CanonicalRunSource) => JSON.stringify({ encoding: 'difaryx-generated-array-v1', projectId: s.projectId, datasetId: s.datasetId,
  sourceLabel: s.sourceLabel, xLabel: s.xLabel, yLabel: s.yLabel, points: s.dataPoints.map(p => [p.x, p.y]) });
const sha256 = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');

/** Ordinary built-in catalog projection only. Imported/saved inputs never receive this registration. */
export async function prepareRamanSyntheticDemoSource(source: CanonicalRunSource): Promise<RamanSyntheticDemoContext | undefined> {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'demo' || source.technique !== 'Raman' || source.fidelity !== 'FULL_RESOLUTION'
    || source.projectId !== RAMAN_SYNTHETIC_DEMO.projectId || source.datasetId !== RAMAN_SYNTHETIC_DEMO.datasetId
    || source.sourceLabel !== RAMAN_SYNTHETIC_DEMO.sourceLabel || source.sampleIdentity !== RAMAN_SYNTHETIC_DEMO.sampleIdentity || source.dataPoints.length !== 520
    || source.canonicalResult || source.sourceContentSha256 || source.acquisitionContext
    || (source.syntheticDemo && JSON.stringify(source.syntheticDemo) !== JSON.stringify(RAMAN_SYNTHETIC_DEMO))
    || (source.sourceOrigin && source.sourceOrigin !== RAMAN_SYNTHETIC_DEMO.origin)) return undefined;
  const registration = JSON.stringify(RAMAN_SYNTHETIC_DEMO), numeric = payload(source);
  if (await sha256(registration) !== REVIEWED_REGISTRATION_SHA256 || await sha256(numeric) !== RAMAN_SYNTHETIC_DEMO.generatedArraySha256) return undefined;
  verifiedRegistration = registration; verifiedPayload = numeric;
  return structuredClone(RAMAN_SYNTHETIC_DEMO);
}

export function assertRamanSyntheticDemoSource(source: CanonicalRunSource): void {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'demo') throw new Error('Synthetic Raman Agent execution is available only in explicit Demo mode.');
  if (source.technique !== 'Raman' || source.fidelity !== 'FULL_RESOLUTION' || source.sampleIdentity !== RAMAN_SYNTHETIC_DEMO.sampleIdentity
    || source.sourceOrigin !== RAMAN_SYNTHETIC_DEMO.origin || source.canonicalResult || source.sourceContentSha256 || source.acquisitionContext
    || !verifiedRegistration || JSON.stringify(RAMAN_SYNTHETIC_DEMO) !== verifiedRegistration || JSON.stringify(source.syntheticDemo) !== verifiedRegistration) throw new Error('Unapproved or incompatible synthetic Raman origin, registration, generator configuration or source authority.');
  if (!verifiedPayload || payload(source) !== verifiedPayload) throw new Error('Synthetic Raman generated-array integrity or exact source identity does not match the reviewed registration.');
}
