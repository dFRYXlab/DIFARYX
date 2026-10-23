import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';
import { percentTransmittanceToAbsorbance, resolveFtirSourceRepresentation } from '../utils/ftirSignalRepresentation';
import { assertVibrationalAxes, validateSpectralInput } from '../utils/vibrationalProcessing';
import { assertFtirSyntheticDemoSource, FTIR_SYNTHETIC_DEMO } from '../data/ftirSyntheticDemoSource';

/** Representation validation only. Does not establish source origin or grant execution authority. */
export function inspectFtirInput(source: CanonicalRunSource) {
  if (source.technique !== 'FTIR') throw new Error('An FTIR source is required.');
  if (!source.projectId.trim() || !source.datasetId.trim() || !source.sourceLabel.trim() || !source.sampleIdentity.trim()) throw new Error('Exact project, dataset, sample and source identity are required.');
  if (source.fidelity !== 'FULL_RESOLUTION') throw new Error('Full-resolution source points are required.');
  assertVibrationalAxes(source.xLabel, source.yLabel, 'ftir');
  if (!/wavenumber/i.test(source.xLabel) || !/cm\s*(?:\^?\s*-\s*1|⁻¹)/i.test(source.xLabel)) throw new Error('Explicit wavenumber axis in cm⁻¹ is required.');
  validateSpectralInput(source.dataPoints.map(p => p.x), source.dataPoints.map(p => p.y), 'FTIR');
  const representation = resolveFtirSourceRepresentation(source.yLabel);
  if (representation === 'Percent transmittance') percentTransmittanceToAbsorbance(source.dataPoints.map(p => p.y));
  return { representation, pointCount: source.dataPoints.length, xUnit: 'cm⁻¹', sourceIntensityUnit: representation === 'Percent transmittance' ? '%T' : 'dimensionless absorbance' };
}

/** Independently approved exact synthetic Demo branch; experimental requirements remain separate. */
export function assessFtirSource(source: CanonicalRunSource): { eligible: boolean; reason: string } {
  try {
    inspectFtirInput(source);
    if (source.syntheticDemo || source.sourceOrigin === FTIR_SYNTHETIC_DEMO.origin) {
      assertFtirSyntheticDemoSource(source);
      return { eligible: true, reason: 'Approved synthetic FTIR demonstration: transmission-style band screening only. Generated-array identity is verified, not instrument acquisition. Scientific validation: NOT_RUN.' };
    }
    if (source.sourceOrigin !== 'experimental') throw new Error('FTIR source provenance prerequisite missing: experimental origin is not established. Other generated or unknown sources require independent approval; the exact FTIR Demo registration does not apply.');
    const c = source.acquisitionContext, context = c?.parameterContext;
    if (!c || c.technique !== 'FTIR' || c.origin !== 'linked_experiment_condition' || !c.userConfirmed || !c.experimentId
      || !c.recordedAt || !Number.isFinite(Date.parse(c.recordedAt)) || c.projectId !== source.projectId || c.datasetId !== source.datasetId
      || context?.technique !== 'ftir' || context.datasetId !== source.datasetId) throw new Error('Exact-source FTIR acquisition provenance is missing or belongs to another project/dataset. A processing default or user confirmation alone is insufficient.');
    const authoritative = (id: string) => context.measurementConditions.filter(p => p.id === id && ['instrument', 'imported_metadata'].includes(p.source));
    const instrument = authoritative('instrument'), mode = authoritative('measurementMode'), rep = authoritative('signalRepresentation');
    const representation = resolveFtirSourceRepresentation(source.yLabel);
    if (instrument.length !== 1 || !String(instrument[0].value ?? '').trim() || mode.length !== 1 || !['Transmission', 'ATR'].includes(String(mode[0].value))
      || mode[0].value !== c.mode || rep.length !== 1 || rep[0].value !== (representation === 'Percent transmittance' ? 'Transmittance' : 'Absorbance')) throw new Error('Instrument/imported FTIR instrument, measurement-mode and signal-representation records are required and must agree with the source. No acquisition conditions are inferred.');
    if (!source.sourceContentSha256 || !/^[a-f0-9]{64}$/i.test(source.sourceContentSha256)
      || !context.sourceFiles.some(f => f.filename === source.sourceLabel && f.sha256 === source.sourceContentSha256)) throw new Error('FTIR acquisition metadata must link the exact filename and verified original source-byte SHA-256.');
    if (source.canonicalResult && (source.canonicalResult.projectId !== source.projectId || source.canonicalResult.datasetId !== source.datasetId
      || source.canonicalResult.sourceSha256 !== source.sourceContentSha256)) throw new Error('Canonical source Result identity disagrees with the selected FTIR source.');
    return { eligible: true, reason: 'Exact experimental source and representation permit bounded FTIR band screening. No ATR correction or scientific validation is performed.' };
  } catch (error) { return { eligible: false, reason: error instanceof Error ? error.message : String(error) }; }
}

