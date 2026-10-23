import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';
import { assertVibrationalAxes, validateSpectralInput } from '../utils/vibrationalProcessing';
import { assertRamanSyntheticDemoSource, RAMAN_SYNTHETIC_DEMO } from '../data/ramanSyntheticDemoSource';

/** Input checks establish representation, never acquisition or synthetic approval. */
export function inspectRamanInput(source: CanonicalRunSource) {
  if (source.technique !== 'Raman') throw new Error('An exact Raman source is required.');
  if (![source.projectId, source.datasetId, source.sampleIdentity, source.sourceLabel].every(s => s.trim())) throw new Error('Exact project, dataset, sample and source identity are required.');
  if (source.fidelity !== 'FULL_RESOLUTION') throw new Error('Full-resolution Raman source points are required.');
  assertVibrationalAxes(source.xLabel, source.yLabel, 'raman');
  if (!/raman\s*shift/i.test(source.xLabel) || !/cm\s*(?:\^?\s*-\s*1|⁻¹)/i.test(source.xLabel)) throw new Error('Explicit Raman shift in cm⁻¹ is required.');
  // Counts are retained as counts. No count-rate or arbitrary-unit conversion occurs.
  const label = source.yLabel.trim();
  const intensityUnit = /^(?:intensity\s*)?\(?counts\)?$/i.test(label) ? 'counts'
    : /^(?:intensity\s*)?\(?a\.u\.\)?$/i.test(label) ? 'a.u.' : undefined;
  if (!intensityUnit) throw new Error('Explicit Raman intensity in counts or a.u. is required; ambiguous or transformed units are unsupported.');
  validateSpectralInput(source.dataPoints.map(p => p.x), source.dataPoints.map(p => p.y), 'Raman');
  return { representation: 'Raman intensity', sourceIntensityUnit: intensityUnit, processedIntensityUnit: intensityUnit,
    pointCount: source.dataPoints.length, xUnit: 'cm⁻¹', acquisitionOrder: source.dataPoints[1].x > source.dataPoints[0].x ? 'increasing' : 'decreasing' };
}

/** Independently approved exact Demo branch; experimental acquisition requirements remain separate. */
export function assessRamanSource(source: CanonicalRunSource): { eligible: boolean; reason: string } {
  try {
    inspectRamanInput(source);
    if (source.syntheticDemo || source.sourceOrigin === RAMAN_SYNTHETIC_DEMO.origin) {
      assertRamanSyntheticDemoSource(source);
      return { eligible: true, reason: 'Approved synthetic Raman demonstration: peak and candidate mode screening only. Generated-array identity is verified, not instrument acquisition. Scientific validation: NOT_RUN.' };
    }
    if (source.sourceOrigin !== 'experimental') throw new Error('Raman source provenance prerequisite missing: experimental origin and authoritative acquisition are not established. Other generated or unknown sources require a separately approved Raman registration; the exact Demo registration does not apply.');
    const c = source.acquisitionContext, context = c?.parameterContext;
    if (!c || c.technique !== 'Raman' || c.origin !== 'linked_experiment_condition' || !c.userConfirmed || !c.experimentId
      || !c.recordedAt || !Number.isFinite(Date.parse(c.recordedAt)) || c.projectId !== source.projectId || c.datasetId !== source.datasetId
      || context?.technique !== 'raman' || context.datasetId !== source.datasetId) throw new Error('Exact-source Raman acquisition provenance is missing or mismatched. User confirmation and defaults alone are insufficient.');
    const authoritative = (id: string) => context.measurementConditions.filter(p => p.id === id && ['instrument', 'imported_metadata'].includes(p.source));
    const instrument = authoritative('instrument'), wavelength = authoritative('laserWavelength');
    if (instrument.length !== 1 || !String(instrument[0].value ?? '').trim() || wavelength.length !== 1
      || typeof wavelength[0].value !== 'number' || !Number.isFinite(wavelength[0].value) || wavelength[0].value <= 0 || wavelength[0].unit !== 'nm') throw new Error('Instrument/imported Raman instrument and positive laser wavelength in nm are required; processing defaults do not establish acquisition.');
    if (!source.sourceContentSha256 || !/^[a-f0-9]{64}$/i.test(source.sourceContentSha256)
      || !context.sourceFiles.some(f => f.filename === source.sourceLabel && f.sha256 === source.sourceContentSha256)) throw new Error('Raman acquisition must link the exact filename and verified original source-byte SHA-256.');
    if (source.canonicalResult && (source.canonicalResult.projectId !== source.projectId || source.canonicalResult.datasetId !== source.datasetId
      || source.canonicalResult.sourceSha256 !== source.sourceContentSha256)) throw new Error('Canonical source identity disagrees with the selected Raman source.');
    return { eligible: true, reason: 'Exact experimental source permits bounded Raman peak screening. Acquisition quality, calibration and scientific interpretation still require human review.' };
  } catch (error) { return { eligible: false, reason: error instanceof Error ? error.message : String(error) }; }
}
