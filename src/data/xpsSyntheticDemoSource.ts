import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';

/** Prospective founder-approved Demo design. This is not an acquisition record. */
export const XPS_SYNTHETIC_DEMO = {
  registration: 'cufe2o4-sba15-xps-survey-demo-v1',
  origin: 'Generated synthetic DIFARYX Demo',
  intendedUse: 'Survey-style feature-screening demonstration',
  scopeAuthority: 'Founder-approved demonstration design, not instrument acquisition',
  scientificStatus: 'Simulated source; experimental applicability unvalidated; scientific validation NOT_RUN',
  projectId: 'cufe2o4-sba15', datasetId: 'cufe2o4-sba15-xps-demo', sourceLabel: 'cufe2o4-sba15_xps_demo.xy',
  generator: {
    module: 'src/data/demoProjects.ts', function: 'makeXpsPattern', configuration: 'difaryx-xps-demo-v1',
    reviewedGitHead: '8c991e726db637014f11f0ce3a8983317c5011c9',
    reviewedModuleSha256: 'f3bac3e166d341215a89da6e24bc63c653b02e94e4b1e2412148db7a40207dac',
    seedText: 'difaryx-xps-demo-v1:cufe2o4-sba15', materialBranch: 'non-cobalt', pointCount: 520,
    construction: 'Existing background, pseudo-Voigt contributions and seeded noise, unchanged; construction centers are not detected measurements',
  },
  arrayEncoding: 'difaryx-generated-array-v1: UTF-8 JSON with ordered [x,y] pairs, identities and axis labels',
  generatedArraySha256: 'fe20baec37501086bfef15e7975acdff55664cdde5fbd3cab20cbc85e4ea0d52',
  integrityMeaning: 'Generated numeric input identity, not instrument-file byte provenance',
} as const;
export type XpsSyntheticDemoContext = typeof XPS_SYNTHETIC_DEMO;

// Kept only in memory. A digest is verified before any source can use this registration.
let verifiedPayload: string | undefined;
function arrayPayload(source: CanonicalRunSource): string {
  return JSON.stringify({ encoding: 'difaryx-generated-array-v1', projectId: source.projectId, datasetId: source.datasetId,
    sourceLabel: source.sourceLabel, xLabel: source.xLabel, yLabel: source.yLabel, points: source.dataPoints.map(p => [p.x, p.y]) });
}

export async function prepareXpsSyntheticDemoSource(source: CanonicalRunSource): Promise<XpsSyntheticDemoContext | undefined> {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'demo' || source.technique !== 'XPS'
    || source.projectId !== XPS_SYNTHETIC_DEMO.projectId || source.datasetId !== XPS_SYNTHETIC_DEMO.datasetId
    || source.sourceLabel !== XPS_SYNTHETIC_DEMO.sourceLabel || source.dataPoints.length !== 520
    || source.canonicalResult || source.sourceContentSha256 || source.acquisitionContext
    || (source.sourceOrigin && source.sourceOrigin !== XPS_SYNTHETIC_DEMO.origin)) return undefined;
  const payload = arrayPayload(source);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  const sha = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (sha !== XPS_SYNTHETIC_DEMO.generatedArraySha256) return undefined;
  verifiedPayload = payload;
  return structuredClone(XPS_SYNTHETIC_DEMO);
}

/** Synchronous presentation/execution guard, bound to the previously SHA-256-verified exact payload. */
export function assertXpsSyntheticDemoSource(source: CanonicalRunSource): void {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'demo') throw new Error('Synthetic XPS Agent execution is available only in explicit Demo mode.');
  if (source.sourceOrigin !== XPS_SYNTHETIC_DEMO.origin || JSON.stringify(source.syntheticDemo) !== JSON.stringify(XPS_SYNTHETIC_DEMO)
    || source.canonicalResult || source.sourceContentSha256 || source.acquisitionContext) throw new Error('Unapproved or incompatible synthetic XPS origin, generator configuration or source authority.');
  if (!verifiedPayload || arrayPayload(source) !== verifiedPayload) throw new Error('Synthetic XPS generated-array integrity or exact source identity does not match the approved registration.');
}
