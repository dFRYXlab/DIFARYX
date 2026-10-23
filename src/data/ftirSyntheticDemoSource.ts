import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';

/** Prospective founder-approved FTIR demonstration design, not acquisition history. */
export const FTIR_SYNTHETIC_DEMO = {
  registration: 'cufe2o4-sba15-ftir-transmittance-demo-v1',
  origin: 'Generated synthetic DIFARYX Demo',
  intendedUse: 'Transmission-style vibrational-band screening demonstration',
  scopeAuthority: 'Founder-approved demonstration design, not instrument acquisition',
  scientificStatus: 'Simulated source; experimental applicability unvalidated; scientific validation NOT_RUN',
  projectId: 'cufe2o4-sba15', datasetId: 'cufe2o4-sba15-ftir-demo', sourceLabel: 'cufe2o4-sba15_ftir_demo.xy',
  sampleIdentity: 'CuFe₂O₄/SBA-15', representation: 'Percent transmittance', xUnit: 'cm⁻¹', intensityUnit: '%T',
  generator: {
    module: 'src/data/demoProjects.ts', function: 'makeFtirPattern', configuration: 'difaryx-ftir-demo-v1',
    reviewedGitHead: '8c991e726db637014f11f0ce3a8983317c5011c9',
    reviewedModuleSha256: 'f3bac3e166d341215a89da6e24bc63c653b02e94e4b1e2412148db7a40207dac',
    seedText: 'difaryx-ftir-demo-v1:cufe2o4-sba15', materialBranch: 'silica', pointCount: 520,
    reviewedMaterial: 'Copper ferrite on mesoporous silica',
    construction: 'Original 400–4000 cm⁻¹ coordinates rounded to 0.1; background 94 - 1.5*(x-400)/3600; Gaussian dips [3420,14,160], [1625,10,70], [1080,28,80], [580,18,42]; seeded Box–Muller noise sigma 0.25; lower clip 20; intensity rounded to 0.001. Construction centers are simulated inputs, not validated detections.',
  },
  arrayEncoding: 'difaryx-generated-array-v1: UTF-8 JSON with ordered [x,y] pairs, identities and axis labels',
  generatedArraySha256: 'e1e5f2743aa15aa03bf2bc4a8f9991cb61c6cf5769d2a5ef40bfd6f6abcc14ae',
  integrityMeaning: 'Generated numeric input identity, not instrument-file byte provenance',
} as const;
export type FtirSyntheticDemoContext = typeof FTIR_SYNTHETIC_DEMO;
// Independent review pin: editing a registration alone cannot silently reapprove it.
const REVIEWED_REGISTRATION_SHA256 = '3e9680fb454d4207701fc4eab6ead8d3a82ef4ee14ef8a5329e9c166e2041bba';
let verifiedPayload: string | undefined;
let verifiedRegistration: string | undefined;
const payload = (s: CanonicalRunSource) => JSON.stringify({ encoding: 'difaryx-generated-array-v1', projectId: s.projectId, datasetId: s.datasetId,
  sourceLabel: s.sourceLabel, xLabel: s.xLabel, yLabel: s.yLabel, points: s.dataPoints.map(p => [p.x, p.y]) });
const sha256 = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');

/** Called only for the ordinary built-in catalog projection, never uploaded or saved inputs. */
export async function prepareFtirSyntheticDemoSource(source: CanonicalRunSource): Promise<FtirSyntheticDemoContext | undefined> {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'demo' || source.technique !== 'FTIR' || source.fidelity !== 'FULL_RESOLUTION'
    || source.projectId !== FTIR_SYNTHETIC_DEMO.projectId || source.datasetId !== FTIR_SYNTHETIC_DEMO.datasetId
    || source.sourceLabel !== FTIR_SYNTHETIC_DEMO.sourceLabel || source.sampleIdentity !== FTIR_SYNTHETIC_DEMO.sampleIdentity || source.dataPoints.length !== 520
    || source.canonicalResult || source.sourceContentSha256 || source.acquisitionContext
    || (source.sourceOrigin && source.sourceOrigin !== FTIR_SYNTHETIC_DEMO.origin)) return undefined;
  const registration = JSON.stringify(FTIR_SYNTHETIC_DEMO), numeric = payload(source);
  if (await sha256(registration) !== REVIEWED_REGISTRATION_SHA256 || await sha256(numeric) !== FTIR_SYNTHETIC_DEMO.generatedArraySha256) return undefined;
  verifiedRegistration = registration; verifiedPayload = numeric;
  return structuredClone(FTIR_SYNTHETIC_DEMO);
}

export function assertFtirSyntheticDemoSource(source: CanonicalRunSource): void {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'demo') throw new Error('Synthetic FTIR Agent execution is available only in explicit Demo mode.');
  if (source.technique !== 'FTIR' || source.fidelity !== 'FULL_RESOLUTION' || source.sampleIdentity !== FTIR_SYNTHETIC_DEMO.sampleIdentity
    || source.sourceOrigin !== FTIR_SYNTHETIC_DEMO.origin || source.canonicalResult || source.sourceContentSha256 || source.acquisitionContext
    || !verifiedRegistration || JSON.stringify(FTIR_SYNTHETIC_DEMO) !== verifiedRegistration || JSON.stringify(source.syntheticDemo) !== verifiedRegistration) throw new Error('Unapproved or incompatible synthetic FTIR origin, registration, generator configuration or source authority.');
  if (!verifiedPayload || payload(source) !== verifiedPayload) throw new Error('Synthetic FTIR generated-array integrity or exact source identity does not match the reviewed registration.');
}
