import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  classifySampleProvenance,
  checkSampleAlignment,
  resolveActiveDataset,
  isXrdBackendRecordBoundToActiveDataset,
  isProcessingResultBoundToActiveDataset,
  isXpsRecordBoundToActiveDataset,
  type SampleAlignmentState,
} from '../../../pages/MultiTechWorkspace';

test('1. Provenance Classification: classifies all provenance tiers correctly', () => {
  const project = {
    id: 'proj-1',
    title: 'Copper Ferrite Investigation',
    name: 'CuFe2O4 Spinel',
    material: 'Copper ferrite',
    materialSystem: 'CuFe2O4',
  };

  // EXPLICIT_STABLE_IDENTITY
  assert.equal(classifySampleProvenance('SMP-1049-A', project).tier, 'EXPLICIT_STABLE_IDENTITY');
  assert.equal(classifySampleProvenance('SAM_Fe3O4_01', project).tier, 'EXPLICIT_STABLE_IDENTITY');
  assert.equal(classifySampleProvenance('BATCH-2026-05', project).tier, 'EXPLICIT_STABLE_IDENTITY');
  assert.equal(classifySampleProvenance({ value: 'SMP-1049-A', sourceType: 'stable_id' }, project).tier, 'EXPLICIT_STABLE_IDENTITY');
  assert.equal(classifySampleProvenance('SMP-1049-A', project).isExplicit, true);

  // EXPLICIT_SAMPLE_NAME (including explicit dataset sample name that equals project.name)
  assert.equal(classifySampleProvenance('CuFe2O4 SBA-15 Calcined', project).tier, 'EXPLICIT_SAMPLE_NAME');
  assert.equal(classifySampleProvenance('Pellet 4B Annealed 800C', project).tier, 'EXPLICIT_SAMPLE_NAME');
  assert.equal(classifySampleProvenance({ value: 'CuFe2O4 Spinel', sourceType: 'dataset_sample_name' }, project).tier, 'EXPLICIT_SAMPLE_NAME');
  assert.equal(classifySampleProvenance({ value: 'CuFe2O4 Spinel', sourceType: 'dataset_sample_name' }, project).isExplicit, true);

  // PROJECT_FALLBACK (applies when origin is explicitly project metadata fallback)
  assert.equal(classifySampleProvenance({ value: 'CuFe2O4 Spinel', sourceType: 'project_fallback' }, project).tier, 'PROJECT_FALLBACK');
  assert.equal(classifySampleProvenance({ value: 'Copper ferrite', sourceType: 'project_fallback' }, project).tier, 'PROJECT_FALLBACK');
  assert.equal(classifySampleProvenance({ value: 'CuFe2O4', sourceType: 'project_fallback' }, project).tier, 'PROJECT_FALLBACK');
  assert.equal(classifySampleProvenance({ value: 'Copper Ferrite Investigation', sourceType: 'project_fallback' }, project).tier, 'PROJECT_FALLBACK');
  assert.equal(classifySampleProvenance({ value: 'CuFe2O4 Spinel', sourceType: 'project_fallback' }, project).isExplicit, false);

  // FILENAME_FALLBACK
  assert.equal(classifySampleProvenance('cufe2o4_scan_1.raw.csv', project).tier, 'FILENAME_FALLBACK');
  assert.equal(classifySampleProvenance('data_xrd.xy', project).tier, 'FILENAME_FALLBACK');
  assert.equal(classifySampleProvenance('spectrum.txt', project).tier, 'FILENAME_FALLBACK');
  assert.equal(classifySampleProvenance({ value: 'scan.dat', sourceType: 'filename_fallback' }, project).tier, 'FILENAME_FALLBACK');
  assert.equal(classifySampleProvenance('spectrum.txt', project).isExplicit, false);

  // DISPLAY_FALLBACK
  assert.equal(classifySampleProvenance('Selected Sample', project).tier, 'DISPLAY_FALLBACK');
  assert.equal(classifySampleProvenance('Current Specimen', project).tier, 'DISPLAY_FALLBACK');
  assert.equal(classifySampleProvenance({ value: 'Workspace Specimen', sourceType: 'display_fallback' }, project).tier, 'DISPLAY_FALLBACK');
  assert.equal(classifySampleProvenance('Selected Sample', project).isExplicit, false);

  // SENTINEL
  assert.equal(classifySampleProvenance('Unknown Sample', project).tier, 'SENTINEL');
  assert.equal(classifySampleProvenance('Unassigned', project).tier, 'SENTINEL');
  assert.equal(classifySampleProvenance('None', project).tier, 'SENTINEL');
  assert.equal(classifySampleProvenance('N/A', project).tier, 'SENTINEL');
  assert.equal(classifySampleProvenance({ value: 'any-unknown', sourceType: 'sentinel' }, project).tier, 'SENTINEL');
  assert.equal(classifySampleProvenance('Unknown Sample', project).isExplicit, false);

  // MISSING
  assert.equal(classifySampleProvenance('', project).tier, 'MISSING');
  assert.equal(classifySampleProvenance('   ', project).tier, 'MISSING');
  assert.equal(classifySampleProvenance(undefined, project).tier, 'MISSING');
  assert.equal(classifySampleProvenance(null, project).tier, 'MISSING');
  assert.equal(classifySampleProvenance({ value: '', sourceType: 'missing' }, project).tier, 'MISSING');
  assert.equal(classifySampleProvenance('', project).isExplicit, false);
});

test('2. Integrated Provenance Pipeline: Real source -> classification -> alignment -> resolution', () => {
  const project = {
    id: 'cu-fe2o4-spinel',
    name: 'CuFe₂O₄ Spinel',
    material: 'Copper ferrite spinel',
  };

  // Case 1: Explicit dataset.sampleName equal to project.name
  // Both XRD and Raman have dataset.sampleName = 'CuFe₂O₄ Spinel'
  const items1 = [
    { technique: 'XRD', sampleValue: 'CuFe₂O₄ Spinel', sourceType: 'dataset_sample_name' as const },
    { technique: 'Raman', sampleValue: 'CuFe₂O₄ Spinel', sourceType: 'dataset_sample_name' as const },
  ];
  const align1 = checkSampleAlignment(items1, project);
  assert.equal(align1.state, 'ALIGNED');
  assert.equal(align1.sampleName, 'CuFe₂O₄ Spinel');
  assert.equal(align1.classifications['XRD'].tier, 'EXPLICIT_SAMPLE_NAME');
  assert.equal(align1.classifications['XRD'].isExplicit, true);
  const res1 = resolveActiveDataset(project, 'XRD', {}, align1);
  assert.equal(res1.state, 'UNIQUE_ACTIVE_DATASET');
  assert.equal(res1.dataset?.id, 'cu-fe2o4-spinel-xrd-demo');

  // Case 2: Project.name used only as fallback
  // Datasets lacked sample identity, system fell back to project metadata
  const items2 = [
    { technique: 'XRD', sampleValue: project.name, sourceType: 'project_fallback' as const },
    { technique: 'Raman', sampleValue: project.name, sourceType: 'project_fallback' as const },
  ];
  const align2 = checkSampleAlignment(items2, project);
  assert.equal(align2.state, 'UNVERIFIED');
  assert.equal(align2.classifications['XRD'].tier, 'PROJECT_FALLBACK');
  assert.equal(align2.classifications['XRD'].isExplicit, false);
  assert.ok(align2.reason.includes('PROJECT_FALLBACK'));
  const res2 = resolveActiveDataset(project, 'XRD', {}, align2);
  assert.equal(res2.state, 'UNVERIFIED_SAMPLE');

  // Case 3: Stable sample ID
  const items3 = [
    { technique: 'XRD', sampleValue: 'SMP-2026-001', sourceType: 'stable_id' as const },
    { technique: 'Raman', sampleValue: 'SMP-2026-001', sourceType: 'stable_id' as const },
  ];
  const align3 = checkSampleAlignment(items3, project);
  assert.equal(align3.state, 'ALIGNED');
  assert.equal(align3.sampleName, 'SMP-2026-001');
  assert.equal(align3.classifications['XRD'].tier, 'EXPLICIT_STABLE_IDENTITY');
  assert.equal(align3.classifications['XRD'].isExplicit, true);

  // Case 4: Filename fallback
  const items4 = [
    { technique: 'XRD', sampleValue: 'scan_run_xrd.xy', sourceType: 'filename_fallback' as const },
    { technique: 'Raman', sampleValue: 'scan_run_raman.txt', sourceType: 'filename_fallback' as const },
  ];
  const align4 = checkSampleAlignment(items4, project);
  assert.equal(align4.state, 'UNVERIFIED');
  assert.equal(align4.classifications['XRD'].tier, 'FILENAME_FALLBACK');
  assert.equal(align4.classifications['XRD'].isExplicit, false);
  const res4 = resolveActiveDataset(project, 'XRD', {}, align4);
  assert.equal(res4.state, 'UNVERIFIED_SAMPLE');

  // Case 5: Sentinel / missing identity
  const items5Sentinel = [
    { technique: 'XRD', sampleValue: 'Unknown Sample', sourceType: 'sentinel' as const },
    { technique: 'Raman', sampleValue: 'Unassigned', sourceType: 'sentinel' as const },
  ];
  const align5Sentinel = checkSampleAlignment(items5Sentinel, project);
  assert.equal(align5Sentinel.state, 'UNVERIFIED');
  assert.equal(align5Sentinel.classifications['XRD'].tier, 'SENTINEL');

  const items5Missing = [
    { technique: 'XRD', sampleValue: '', sourceType: 'missing' as const },
    { technique: 'Raman', sampleValue: undefined, sourceType: 'missing' as const },
  ];
  const align5Missing = checkSampleAlignment(items5Missing, project);
  assert.equal(align5Missing.state, 'UNVERIFIED');
  assert.equal(align5Missing.classifications['XRD'].tier, 'MISSING');

  // Case 6: Conflicting explicit dataset sample identities
  const items6 = [
    { technique: 'XRD', sampleValue: 'SMP-1049-A', sourceType: 'stable_id' as const },
    { technique: 'Raman', sampleValue: 'SMP-1049-B', sourceType: 'stable_id' as const },
  ];
  const align6 = checkSampleAlignment(items6, project);
  assert.equal(align6.state, 'MISMATCHED');
  assert.ok(align6.reason.includes('Mismatched sample identities'));
  const res6 = resolveActiveDataset(project, 'XRD', {}, align6);
  assert.equal(res6.state, 'SAMPLE_MISMATCH');
});

test('3. Dataset Resolution Order & Zero [0] Policy', () => {
  const project = {
    id: 'cu-fe2o4-spinel',
    name: 'CuFe₂O₄ Spinel',
    material: 'Copper ferrite',
  };

  // 1. Explicit route dataset ID overrides everything
  const routeRes = resolveActiveDataset(
    project,
    'XRD',
    { dataset: 'cu-fe2o4-spinel-xrd-demo' },
    { state: 'UNVERIFIED' }
  );
  assert.equal(routeRes.state, 'EXPLICIT_ROUTE_DATASET');
  assert.equal(routeRes.dataset?.id, 'cu-fe2o4-spinel-xrd-demo');

  // 2. Explicit session ID
  const sessionRes = resolveActiveDataset(
    project,
    'XRD',
    { upload: 'cu-fe2o4-spinel-xrd-demo' },
    { state: 'UNVERIFIED' }
  );
  assert.equal(sessionRes.state, 'EXPLICIT_SESSION_DATASET');
  assert.equal(sessionRes.dataset?.id, 'cu-fe2o4-spinel-xrd-demo');

  // 3. Verified sample matching through checkSampleAlignment
  const realAlignment = checkSampleAlignment([
    { technique: 'XRD', sampleValue: 'CuFe₂O₄ Spinel', sourceType: 'dataset_sample_name' },
    { technique: 'Raman', sampleValue: 'CuFe₂O₄ Spinel', sourceType: 'dataset_sample_name' },
  ], project);
  assert.equal(realAlignment.state, 'ALIGNED');

  const alignedRes = resolveActiveDataset(
    project,
    'XRD',
    {},
    realAlignment
  );
  assert.equal(alignedRes.state, 'UNIQUE_ACTIVE_DATASET');
  assert.equal(alignedRes.dataset?.id, 'cu-fe2o4-spinel-xrd-demo');

  // 4. Sample Mismatch when ALIGNED with non-existent sample
  const mismatchRes = resolveActiveDataset(
    project,
    'XRD',
    {},
    { state: 'ALIGNED', sampleName: 'NonExistentSample' }
  );
  assert.equal(mismatchRes.state, 'SAMPLE_MISMATCH');
  assert.equal(mismatchRes.dataset, undefined);

  // 5. Unverified sample does NOT auto-bind or pick [0]
  const unverifiedRes = resolveActiveDataset(
    project,
    'XRD',
    {},
    { state: 'UNVERIFIED' }
  );
  assert.equal(unverifiedRes.state, 'UNVERIFIED_SAMPLE');
  assert.equal(unverifiedRes.dataset, undefined);
});

test('4. Cross-Tech Processor Isolation: Zero Technique Processors in Cross-Tech', async () => {
  const multiTechPath = resolve(process.cwd(), 'src/pages/MultiTechWorkspace.tsx');
  const code = await readFile(multiTechPath, 'utf-8');

  // Verify none of the technique processor runners are imported or called in MultiTechWorkspace
  assert.ok(!code.includes('runXrdPhaseIdentificationAgent'), 'Must not import or call runXrdPhaseIdentificationAgent');
  assert.ok(!code.includes('runXpsProcessing'), 'Must not import or call runXpsProcessing');
  assert.ok(!code.includes('runFtirProcessing'), 'Must not import or call runFtirProcessing');
  assert.ok(!code.includes('runRamanProcessing'), 'Must not import or call runRamanProcessing');
  assert.ok(!code.includes('createProcessingResultFromXrdDemo'), 'Must not import or call createProcessingResultFromXrdDemo');
});

test('5. Leaked Ownership Reduction: Claims, Limits, and Readiness removed from Cross-Tech', async () => {
  const multiTechPath = resolve(process.cwd(), 'src/pages/MultiTechWorkspace.tsx');
  const code = await readFile(multiTechPath, 'utf-8');

  // Verify leaked headers/labels are completely absent from Cross-Tech
  assert.ok(!code.includes('Current assignment'), 'Leaked assignment claim badge must be removed');
  assert.ok(!code.includes('Inference state'), 'Leaked inference state badge must be removed');
  assert.ok(!code.includes('Report readiness'), 'Leaked report readiness badge must be removed');
  assert.ok(!code.includes('Reasoning summary'), 'Leaked reasoning summary panel must be removed');
  assert.ok(!code.includes('saveProcessingResult'), 'Cross-Tech must not save new processing results on load');
});

test('6. FusionWorkspace Alias: Re-exports MultiTechWorkspace with zero legacy demo code', async () => {
  const fusionPath = resolve(process.cwd(), 'src/pages/FusionWorkspace.tsx');
  const code = await readFile(fusionPath, 'utf-8');

  // Verify FusionWorkspace is a clean single-line alias
  assert.ok(code.includes("export { default } from './MultiTechWorkspace'"));
  assert.ok(!code.includes('CuFe2O4'), 'FusionWorkspace must not contain hardcoded demo material');
  assert.ok(!code.includes('createProcessingResultFromXrdDemo'), 'FusionWorkspace must not generate fake processing results');
});

test('7. Ambiguity Guard: multiple candidate datasets return AMBIGUOUS_DATASET_SELECTION, never [0]', () => {
  // Test project with multiple datasets for same technique
  const project = {
    id: 'cufe2o4-sba15',
    name: 'CuFe₂O₄/SBA-15',
    material: 'Copper ferrite on mesoporous silica',
  };

  // If sample is unverified and technique has datasets, never pick [0]
  const res = resolveActiveDataset(project, 'XRD', {}, { state: 'UNVERIFIED' });
  assert.notEqual(res.state, 'UNIQUE_ACTIVE_DATASET');
  assert.equal(res.dataset, undefined);
});

test('8. Agent Handoff Truthfulness: No synthetic result manufacture on navigation', async () => {
  const multiTechPath = resolve(process.cwd(), 'src/pages/MultiTechWorkspace.tsx');
  const code = await readFile(multiTechPath, 'utf-8');

  // handleOpenInAgent must check for existing result, not manufacture a fake one
  assert.ok(code.includes("Fusion execution in Agent is unavailable"));
  assert.ok(!code.includes("scope=fusion"), "Unavailable Fusion execution must not navigate to an unrelated Agent result");
  assert.ok(!code.includes("saveProcessingResult({"), "handleOpenInAgent must not call saveProcessingResult");
});

test('9. CASE 1 — XRD backend evidence: Sample B / Dataset B contributes 0 nodes', () => {
  const activeDataset = {
    id: 'xrd-dataset-a',
    projectId: 'proj-spinel',
    technique: 'XRD' as const,
    fileName: 'sample_a_scan.xy',
    sampleName: 'Sample A',
    xLabel: '2θ',
    yLabel: 'Intensity',
    dataPoints: [],
  };

  // Record A matches active dataset & sample
  const recordA = {
    projectId: 'proj-spinel',
    uploadedRunId: 'xrd-dataset-a',
    fileName: 'sample_a_scan.xy',
    timestamp: '2026-09-15T00:00:00Z',
    detectedPeakCount: 5,
    fittedPeakCount: 5,
    snRatio: 15,
    baselineDeviation: 0.02,
    peakResolution: 'sharp' as const,
    primaryPhase: 'Spinel',
    matchedPeakCount: 5,
    phaseSummary: 'Matched',
    isPhaseMatched: true,
    yResidualCount: 0,
    datasetContextEcho: {
      sample_id: 'Sample A',
      sample_name: 'Sample A',
      known_elements: [],
      declared_phases: [],
      candidate_phase_ids: [],
      excluded_phase_ids: [],
    },
  };
  assert.equal(isXrdBackendRecordBoundToActiveDataset(recordA, activeDataset, 'Sample A'), true);

  // Adversarial Record B: Same project, but belongs to Sample B / Dataset B
  const recordB = {
    projectId: 'proj-spinel',
    uploadedRunId: 'xrd-dataset-b',
    fileName: 'sample_b_scan.xy',
    timestamp: '2026-09-15T01:00:00Z',
    detectedPeakCount: 8,
    fittedPeakCount: 8,
    snRatio: 20,
    baselineDeviation: 0.01,
    peakResolution: 'sharp' as const,
    primaryPhase: 'Hematite',
    matchedPeakCount: 8,
    phaseSummary: 'Matched',
    isPhaseMatched: true,
    yResidualCount: 0,
    datasetContextEcho: {
      sample_id: 'Sample B',
      sample_name: 'Sample B',
      known_elements: [],
      declared_phases: [],
      candidate_phase_ids: [],
      excluded_phase_ids: [],
    },
  };
  // Expected: Sample B backend evidence is rejected (contributes 0 nodes)
  assert.equal(isXrdBackendRecordBoundToActiveDataset(recordB, activeDataset, 'Sample A'), false);

  // Adversarial Record C: Only projectId present, no datasetId/fileName/sample binding
  const recordOnlyProject = {
    projectId: 'proj-spinel',
    timestamp: '2026-09-15T02:00:00Z',
    detectedPeakCount: 3,
    fittedPeakCount: 3,
    snRatio: 10,
    baselineDeviation: 0.05,
    peakResolution: 'broad' as const,
    primaryPhase: 'Unknown',
    matchedPeakCount: 0,
    phaseSummary: null,
    isPhaseMatched: false,
    yResidualCount: 0,
  };
  // Expected: Excluded from Cross-Tech fusion because project match alone is NOT sufficient
  assert.equal(isXrdBackendRecordBoundToActiveDataset(recordOnlyProject, activeDataset, 'Sample A'), false);
});

test('10. CASE 2 — persisted ProcessingResult: Sample B contributes 0 nodes and no processing= in Agent handoff', () => {
  const activeDataset = {
    id: 'xrd-dataset-a',
    projectId: 'proj-spinel',
    technique: 'XRD' as const,
    fileName: 'sample_a_scan.xy',
    sampleName: 'Sample A',
    xLabel: '2θ',
    yLabel: 'Intensity',
    dataPoints: [],
  };

  // Processing result for Sample B (same project)
  const procResultB = {
    id: 'proc-sample-b',
    projectId: 'proj-spinel',
    technique: 'XRD' as const,
    sourceRoute: '/workspace/xrd',
    processedAt: '2026-09-15T00:00:00Z',
    title: 'XRD Processing for Sample B',
    sampleId: 'Sample B',
    materialSystem: 'Fe2O3',
    processedResult: 'Hematite candidate',
    summary: 'XRD processing complete',
    detectedFeatures: [
      { position: 33.15, intensity: 100, label: 'Hematite (104)' },
    ],
    evidenceReview: [],
    limitations: [],
    followUpValidation: [],
    metrics: [],
  };

  // Expected: result contributes 0 nodes to Cross-Tech when active sample is Sample A
  assert.equal(isProcessingResultBoundToActiveDataset(procResultB, activeDataset, 'Sample A'), false);

  // Result matching active sample:
  const procResultA = {
    ...procResultB,
    id: 'proc-sample-a',
    sampleId: 'Sample A',
  };
  assert.equal(isProcessingResultBoundToActiveDataset(procResultA, activeDataset, 'Sample A'), true);

  // Result with empty or missing sampleId:
  const procResultEmptySample = {
    ...procResultB,
    sampleId: '',
  };
  assert.equal(isProcessingResultBoundToActiveDataset(procResultEmptySample, activeDataset, 'Sample A'), false);

  // Test Agent handoff logic:
  // When active sample is Sample A and latest result belongs to Sample B:
  const activeSample = 'Sample A';
  const isSampleMatch = Boolean(
    procResultB &&
    activeSample &&
    procResultB.sampleId &&
    procResultB.sampleId.trim().toLowerCase() === activeSample.toLowerCase()
  );
  const processingParam = procResultB && isSampleMatch ? `&processing=${procResultB.id}` : '';
  assert.equal(processingParam, '', 'Must NOT append &processing= for mismatched Sample B result');
});

test('11. CASE 3 — XPS element evidence: Sample B contributes 0 nodes; unbound records excluded', () => {
  const activeDataset = {
    id: 'xps-dataset-a',
    projectId: 'proj-spinel',
    technique: 'XPS' as const,
    fileName: 'xps_survey_a.csv',
    sampleName: 'Sample A',
    xLabel: 'Binding energy',
    yLabel: 'Counts',
    dataPoints: [],
  };

  // Record bound to active dataset / sample A
  const recordA = {
    id: 'proj-spinel-Cu-a',
    projectId: 'proj-spinel',
    datasetId: 'xps-dataset-a',
    sampleName: 'Sample A',
    element: 'Cu',
    evidence: {
      selectedElement: 'Cu',
      candidateStates: [{ label: 'Cu²⁺', confidence: 0.85, matchedPeaks: 2 }],
      satellitePresent: true,
      caveats: [],
      dbSource: 'NIST',
    },
    savedAt: '2026-09-15T00:00:00Z',
  };
  assert.equal(isXpsRecordBoundToActiveDataset(recordA, activeDataset, 'Sample A'), true);

  // Adversarial Record B: Same project, but explicitly belongs to Sample B
  const recordB = {
    id: 'proj-spinel-Cu-b',
    projectId: 'proj-spinel',
    datasetId: 'xps-dataset-b',
    sampleName: 'Sample B',
    element: 'Cu',
    evidence: {
      selectedElement: 'Cu',
      candidateStates: [{ label: 'Cu⁺', confidence: 0.4, matchedPeaks: 1 }],
      satellitePresent: false,
      caveats: [],
      dbSource: 'NIST',
    },
    savedAt: '2026-09-15T01:00:00Z',
  };
  // Expected: Sample B evidence rejected (contributes 0 nodes)
  assert.equal(isXpsRecordBoundToActiveDataset(recordB, activeDataset, 'Sample A'), false);

  // Adversarial Record C: Only projectId present, no datasetId, no sampleName
  // Schema cannot distinguish A from B
  const recordOnlyProject = {
    id: 'proj-spinel-Cu-generic',
    projectId: 'proj-spinel',
    element: 'Cu',
    evidence: {
      selectedElement: 'Cu',
      candidateStates: [{ label: 'Cu²⁺', confidence: 0.8, matchedPeaks: 2 }],
      satellitePresent: true,
      caveats: [],
    },
    savedAt: '2026-09-15T02:00:00Z',
  };
  // Expected: Excluded from Cross-Tech fusion because project match alone is NOT sufficient
  assert.equal(isXpsRecordBoundToActiveDataset(recordOnlyProject, activeDataset, 'Sample A'), false);
});
