import { describe, expect, it } from 'vitest';
import { getDataset, type ProcessingRun } from '../../../data/demoProjects';
import { resolveFusionSource, fusionObservationNodes, fusionTechniqueBoundary, fusionIntensityLabel } from '../../../utils/fusionSourceSelection';
import { evaluateFusionEngine } from '../fusionEngine';
import type { UniversalEvidenceNode } from '../../../types/universalEvidence';
import { resolveActiveDataset, generateCrossTechConsistency } from '../../../pages/MultiTechWorkspace';

const dataset = getDataset('cufe2o4-sba15-xps-demo')!;
// In-memory contract inputs only. No processors, scientific fixtures or persistent records.
const run: ProcessingRun = { id: 'recorded-run', projectId: dataset.projectId, datasetId: dataset.id, technique: 'XPS',
  timestamp: '2026-10-15T01:47:22.381Z', parameters: { regionSelection: 'Survey' },
  outputData: [{ x: 931.8, y: 49.21 }], detectedFeatures: [{ position: 931.8, intensity: 49.21, label: 'Cu2+ inherited label' }],
  evidence: [{ id: 'source-evidence', datasetId: dataset.id, technique: 'XPS', evidenceRole: 'primary',
    claim: 'Historical claim', support: 'Recorded support', limitations: 'Recorded limitation' }], log: [] };

function node(technique: 'XRD' | 'Raman' | 'XPS' | 'FTIR', id: string, formula?: string): UniversalEvidenceNode {
  return { id, technique, primaryAxis: 1, primaryAxisUnit: technique === 'XPS' ? 'eV' : 'cm⁻¹', value: 100,
    valueUnit: 'intensity', label: formula ?? 'Unassigned feature', role: 'primary',
    provenance: { datasetId: id, createdAt: run.timestamp, formula } };
}

describe('Fusion source and interpretation containment', () => {
  it('requires an exact choice for multiple saved runs, without choosing latest', () => {
    expect(resolveFusionSource(dataset, [run, { ...run, id: 'second-run' }]).state).toBe('AMBIGUOUS');
    expect(resolveFusionSource(dataset, [run, { ...run, id: 'second-run' }], run.id).run).toBe(run);
  });
  it('does not substitute another result for a missing, cross-project, cross-dataset or cross-technique run', () => {
    for (const wrong of [{ ...run, projectId: 'cofe2o4' }, { ...run, datasetId: 'other' }, { ...run, technique: 'XRD' as const }]) {
      expect(resolveFusionSource(dataset, [wrong], run.id).state).toBe('UNAVAILABLE');
    }
    expect(resolveFusionSource(dataset, [run], 'missing').run).toBeUndefined();
    expect(resolveFusionSource(dataset, []).run).toBeUndefined();
  });
  it('retains the existing XPS historical alias without rewriting the run', () => {
    const historical = { ...run, datasetId: 'xps-cufe2o4-sba15-demo', evidence: [] };
    expect(resolveFusionSource(dataset, [historical]).run).toBe(historical);
    expect(historical.datasetId).toBe('xps-cufe2o4-sba15-demo');
  });
  it('rejects an inconsistent canonical Result and inconsistent evidence lineage', () => {
    expect(resolveFusionSource(dataset, [{ ...run, canonicalResult: { authority: 'server', organizationId: 'org', projectId: run.projectId,
      datasetId: run.datasetId, runId: 'other-run', resultId: 'result', sourceSha256: '', featureCount: 1, createdAt: run.timestamp, validationStatus: 'not_run' } }]).state).toBe('UNAVAILABLE');
    expect(resolveFusionSource(dataset, [{ ...run, evidence: [{ ...run.evidence[0], datasetId: 'other' }] }]).state).toBe('UNAVAILABLE');
  });
  it('preserves exact observations and source, without promoting Survey labels or fabricating confidence', () => {
    const before = JSON.stringify(run);
    const observations = fusionObservationNodes(run, dataset);
    expect(observations[0]).toMatchObject({ primaryAxis: 931.8, primaryAxisUnit: 'eV', value: 49.21, role: 'contextual',
      provenance: { datasetId: run.datasetId, sourceId: run.id, createdAt: run.timestamp, processingParameters: run.parameters } });
    expect(observations[0].confidence).toBeUndefined();
    expect(observations[0].provenance?.formula).toBeUndefined();
    expect(observations[0].label).not.toContain('Cu2+');
    expect(evaluateFusionEngine(observations)).toEqual([]);
    expect(JSON.stringify(run)).toBe(before);
    expect(fusionTechniqueBoundary('XPS')).toContain('Survey screening does not confirm oxidation state');
  });
  it('retains distinct units and observations for every technique', () => {
    for (const technique of ['XRD', 'XPS', 'FTIR', 'Raman'] as const) {
      const observation = fusionObservationNodes({ ...run, technique }, { ...dataset, technique })[0];
      expect(observation.primaryAxisUnit).toBe(technique === 'XRD' ? '° 2θ' : technique === 'XPS' ? 'eV' : 'cm⁻¹');
      expect(observation.value).toBe(run.detectedFeatures[0].intensity);
    }
  });
  it('fails closed for invalid explicit datasets and mismatched sample metadata', () => {
    const project = { id: dataset.projectId };
    expect(resolveActiveDataset(project, 'XPS', { xpsDatasetId: 'missing' }, { state: 'ALIGNED', sampleName: dataset.sampleName }).dataset).toBeUndefined();
    expect(resolveActiveDataset(project, 'XPS', { dataset: 'cofe2o4-xps-demo' }, { state: 'ALIGNED', sampleName: dataset.sampleName }).dataset).toBeUndefined();
    expect(resolveActiveDataset(project, 'XPS', { dataset: dataset.id }, { state: 'ALIGNED', sampleName: 'wrong-sample' }).state).toBe('SAMPLE_MISMATCH');
  });
  it('does not replace explicit empty evidence with implicit Demo computation', () => {
    expect(generateCrossTechConsistency({ id: 'claim', title: 'Claim', description: '', interpretation: '', linkedEvidenceIds: [] }, [])).toContain('No source-bound phase matches');
    expect(evaluateFusionEngine([])).toEqual([]);
  });
  it('does not infer CuFe2O4 from generic crystal symmetry or a phase from XPS charge alone', () => {
    for (const label of ['Cubic', 'Tetragonal', 'Cu2+']) {
      expect(evaluateFusionEngine([{ ...node(label === 'Cu2+' ? 'XPS' : 'Raman', 'generic'), label }])).toEqual([]);
    }
  });
  it('does not count generic FTIR bands or unreviewed XPS states as phase corroboration', () => {
    const structural = node('XRD', 'xrd', 'TiO2');
    const ftir = { ...node('FTIR', 'ftir'), concept: 'bonding' };
    const survey = { ...node('XPS', 'xps', 'TiO2'), label: 'Ti4+', concept: 'oxidation_state' };
    const finding = evaluateFusionEngine([structural, ftir, survey])[0];
    expect(finding.formulaTier).toBe('SINGLE-SOURCE');
    expect(finding.supportingContributions.map(c => c.technique)).toEqual(['XRD']);
    expect(finding.absentTechniques).toContain('FTIR');
    expect(finding.absentTechniques).toContain('XPS');
    expect(finding.supportingContributions[0].rawConfidence).toBeUndefined();
  });
  it('excludes reference markers and preloaded context even when a formula is supplied', () => {
    for (const matchSource of ['reference_marker', 'demo_preloaded']) {
      const marker = node('XRD', 'marker', 'TiO2');
      marker.provenance!.matchSource = matchSource;
      expect(evaluateFusionEngine([marker])).toEqual([]);
    }
  });
  it('never calls two independent records of one technique cross-technique corroboration', () => {
    const finding = evaluateFusionEngine([node('XRD', 'run-a', 'TiO2'), node('XRD', 'run-b', 'TiO2')])[0];
    expect(finding.formulaTier).toBe('SINGLE-SOURCE');
  });
  it('retains conflicting polymorph assignments on both sides without selecting a winner', () => {
    const anatase = { ...node('XRD', 'xrd', 'TiO2'), label: 'Anatase' };
    const rutile = { ...node('Raman', 'raman', 'TiO2'), label: 'Rutile' };
    const findings = evaluateFusionEngine([anatase, rutile]);
    expect(findings).toHaveLength(2);
    expect(findings.every(f => f.formulaTier === 'CONTESTED' && f.contestingContributions.length === 1)).toBe(true);
  });
  it('does not admit missing source provenance or non-finite saved observations', () => {
    expect(evaluateFusionEngine([{ ...node('XRD', 'unknown', 'TiO2'), provenance: undefined }])).toEqual([]);
    expect(resolveFusionSource(dataset, [{ ...run, detectedFeatures: [{ ...run.detectedFeatures[0], position: NaN }] }]).state).toBe('UNAVAILABLE');
  });
  it('retains a shared-origin ceiling when an additional technique record is present', () => {
    const xrd = node('XRD', 'xrd', 'TiO2'); xrd.provenance!.processingHash = 'shared';
    const independentRaman = node('Raman', 'raman-independent', 'TiO2');
    const sharedRaman = node('Raman', 'raman-shared', 'TiO2'); sharedRaman.provenance!.processingHash = 'shared';
    const result = evaluateFusionEngine([xrd, independentRaman, sharedRaman])[0];
    expect(result.formulaTier).toBe('SINGLE-SOURCE');
    expect(result.inheritedCaveats).toContain('Shared source origin; independent corroboration not established.');
  });
  it('rejects incompatible axes without converting or relabeling measurements', () => {
    expect(resolveFusionSource({ ...dataset, xLabel: 'Kinetic energy (keV)' }, [run]).reason).toContain('Incompatible source axes');
    expect(resolveFusionSource({ ...dataset, xLabel: 'Unknown' }, [run]).state).toBe('UNAVAILABLE');
  });
  it('uses the recorded FTIR v3 output representation and leaves unknown historical units explicit', () => {
    const ftir = getDataset('cufe2o4-sba15-ftir-demo')!;
    const ftirRun = { ...run, datasetId: ftir.id, technique: 'FTIR' as const, processingAlgorithmVersion: 'ftir-processing-v3',
      parameters: { normalization: 'None' } };
    expect(ftir.yLabel).toBe('Transmittance (%)');
    expect(fusionIntensityLabel(ftirRun, ftir)).toBe('Processed absorbance (dimensionless)');
    expect(fusionObservationNodes(ftirRun, ftir)[0].valueUnit).toBe('Processed absorbance (dimensionless)');
    expect(fusionIntensityLabel({ ...ftirRun, processingAlgorithmVersion: undefined }, ftir)).toContain('representation not recorded');
  });
});
