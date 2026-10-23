import { HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP, type DemoDataset, type ProcessingRun } from '../data/demoProjects';
import type { UniversalEvidenceNode } from '../types/universalEvidence';
import { assertXpsSourceAxes } from './xpsSourceInput';
import { assertVibrationalAxes } from './vibrationalProcessing';
import { processedFtirIntensityLabel } from './ftirSignalRepresentation';

/** Read-only selection over the existing ProcessingRun catalog. Never select a different run on failure. */
export function resolveFusionSource(dataset: DemoDataset, runs: ProcessingRun[], requestedRunId?: string | null) {
  const candidates = runs.filter(run => run.projectId === dataset.projectId && run.technique === dataset.technique
    && (run.datasetId === dataset.id || (run.technique === 'XPS'
      && HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP[run.datasetId] === dataset.id)));
  const unavailable = (reason: string) => ({ state: 'UNAVAILABLE' as const, reason, candidates, run: undefined });
  if (requestedRunId && !candidates.some(run => run.id === requestedRunId)) {
    return unavailable('Requested run does not belong to this Project, Dataset and Technique.');
  }
  if (!requestedRunId && candidates.length > 1) {
    return { state: 'AMBIGUOUS' as const, reason: 'Select one exact saved ProcessingRun.', candidates, run: undefined };
  }
  const run = requestedRunId ? candidates.find(item => item.id === requestedRunId) : candidates[0];
  if (!run) return unavailable('No saved ProcessingRun is available. Preloaded markers are context only.');
  try {
    if (dataset.technique === 'XPS') assertXpsSourceAxes(dataset.xLabel, dataset.yLabel);
    else if (dataset.technique === 'FTIR' || dataset.technique === 'Raman') {
      assertVibrationalAxes(dataset.xLabel, dataset.yLabel, dataset.technique === 'FTIR' ? 'ftir' : 'raman');
      if (!dataset.xLabel || !/cm/i.test(dataset.xLabel) || !/wavenumber|raman[\s_-]*shift/i.test(dataset.xLabel)
        || !dataset.yLabel) throw new Error('Explicit wavenumber/Raman shift and signal units are required.');
    } else if (!/2\s*(?:θ|theta)/i.test(dataset.xLabel) || !/deg|°/i.test(dataset.xLabel) || !dataset.yLabel) {
      throw new Error('Explicit 2θ in degrees and intensity units are required.');
    }
  } catch (error) {
    return unavailable(`Incompatible source axes: ${error instanceof Error ? error.message : 'Technique units are unavailable.'}`);
  }
  if (!Array.isArray(run.detectedFeatures) || !Array.isArray(run.outputData) || !Array.isArray(run.evidence)) {
    return unavailable('The saved run is incomplete. No substitute result was selected.');
  }
  if (run.detectedFeatures.some(item => !item || !Number.isFinite(item.position) || !Number.isFinite(item.intensity))
    || run.outputData.some(item => !item || !Number.isFinite(item.x) || !Number.isFinite(item.y))) {
    return unavailable('The saved run contains incomplete or non-finite observations.');
  }
  if (run.evidence.some(item => !item || item.datasetId !== run.datasetId || item.technique !== run.technique)) {
    return unavailable('Saved evidence has inconsistent Dataset or Technique lineage.');
  }
  const canonical = run.canonicalResult;
  if (canonical && (canonical.projectId !== run.projectId || canonical.datasetId !== run.datasetId
    || canonical.runId !== run.id || !canonical.resultId || canonical.featureCount !== run.detectedFeatures.length)) {
    return unavailable('Canonical Result identity does not match the saved ProcessingRun.');
  }
  return { state: 'AVAILABLE' as const, reason: 'Saved observations available; scientific validation is not established.', candidates, run };
}

/** Positions and intensities are observations, never phase/oxidation-state assignments. */
export function fusionObservationNodes(run: ProcessingRun, dataset: DemoDataset): UniversalEvidenceNode[] {
  return run.detectedFeatures.map<UniversalEvidenceNode>((feature, index) => ({
      id: `${run.id}:feature:${index}`,
      technique: run.technique,
      primaryAxis: feature.position,
      primaryAxisUnit: run.technique === 'XRD' ? '° 2θ' : run.technique === 'XPS' ? 'eV' : 'cm⁻¹',
      value: feature.intensity,
      valueUnit: fusionIntensityLabel(run, dataset),
      label: `Recorded feature at ${feature.position}`,
      concept: 'observation',
      role: 'contextual',
      provenance: {
        datasetId: run.datasetId,
        sampleName: dataset.sampleName,
        createdAt: run.timestamp,
        engineVersion: run.processingAlgorithmVersion,
        processingParameters: run.parameters,
        sourceId: run.id,
        authorityCeiling: 'BOUNDED',
        authorityReason: 'Feature observation only; no approved cross-technique assignment mapping.',
      },
    })).filter(node => Number.isFinite(node.primaryAxis) && Number.isFinite(node.value));
}

/** Reuse the accepted saved FTIR v3 representation contract; never label absorbance as raw %T. */
export function fusionIntensityLabel(run: ProcessingRun, dataset: DemoDataset): string {
  if (run.technique !== 'FTIR') return dataset.yLabel;
  return run.processingAlgorithmVersion === 'ftir-processing-v3'
    ? processedFtirIntensityLabel(run.parameters.normalization)
    : 'Recorded processed intensity (representation not recorded)';
}

export function fusionTechniqueBoundary(technique: DemoDataset['technique']) {
  switch (technique) {
    case 'XRD': return 'Diffraction features alone do not establish phase identity, purity or bulk composition.';
    case 'XPS': return 'Survey screening does not confirm oxidation state. Surface observations do not establish bulk composition or phase identity.';
    case 'FTIR': return 'Bands alone do not confirm a functional group, crystal structure or phase purity.';
    case 'Raman': return 'Vibrational features require reviewed assignments and complementary validation for phase claims.';
  }
}
