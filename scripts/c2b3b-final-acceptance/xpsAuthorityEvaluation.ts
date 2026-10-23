/**
 * XPS-C2B-3B FINAL ACCEPTANCE â€” authority-split XPS evaluation.
 * EVALUATION ARTIFACT (read-only w.r.t. production code).
 *
 * Replaces the defective authority mapping in src/validation/groundTruth/xps.cases.ts
 * (`region = 'Survey'` -> expectation of oxidation-state `stateAggregations`),
 * which contradicts the frozen Model A and produced 0/15 positive recall.
 *
 * TRACK 1 â€” SURVEY: evaluate only Survey-authorized outputs
 *   (feature detection, bounded screening, no fabricated chemical state,
 *    authority caveats, deterministic empty stateAggregations).
 * TRACK 2 â€” REGIONAL CHEMICAL STATE: for cases whose verified ground truth
 *   expects element / oxidationState, invoke the corresponding element region
 *   (only where the verified region contract exists) and evaluate the bounded
 *   assignment, tolerance and authority.
 *
 * Model A remains frozen: the regional run filters the SAME survey detection
 * set to the region window (never an independent re-detection).
 *
 * Output: tmp/c2b3b-final-acceptance/xps-authority-evaluation.json
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  runXpsProcessing,
  DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER,
} from '../../src/agents/xpsAgent/runner';
import {
  getRegionWindowByValue,
  getReferencesForElement,
  listReferenceRegions,
} from '../../src/data/xpsReferenceData';
import {
  XPS_GROUND_TRUTH_CASES,
  evaluateXpsCases,
} from '../../src/validation/groundTruth/xps.cases';

const OUT_DIR = path.resolve('tmp/c2b3b-final-acceptance');
mkdirSync(OUT_DIR, { recursive: true });

const REGION_FOR_ELEMENT: Record<string, string> = {
  Cu: 'Cu 2p',
  Fe: 'Fe 2p',
  Co: 'Co 2p',
  O: 'O 1s',
  Ti: 'Ti 2p',
  Zn: 'Zn 2p',
  Ni: 'Ni 2p',
  C: 'C 1s',
  Si: 'Si 2p',
};

/** Elements whose region label is exposed in the parameterDefinitions dropdown. */
const UI_EXPOSED_REGIONS = ['C 1s', 'O 1s', 'Si 2p', 'Fe 2p', 'Co 2p', 'Cu 2p'];

/** Elements named by the out-of-set negative cases (from the declared RAW_* fixtures). */
const NEGATIVE_ELEMENT_UNDER_TEST: Record<string, string> = {
  'xps-b1-lead': 'Pb',
  'xps-b2-silver': 'Ag',
  'xps-b3-bromine': 'Br',
  'xps-b4-sodium': 'Na',
};

interface CaseGroundTruth {
  caseId: string;
  category: 'A' | 'B' | 'C';
  description: string;
  evidenceAuthority: 'DETERMINISTIC' | 'VERIFIED' | 'SYNTHETIC_UNVERIFIED';
  injectedPeakPositions: number[];
  expectedShouldMatch: boolean;
  expectedTopState?: string;
  expectedElement?: string;
  perturbations: string[];
  knownLimitation?: string;
}

function buildGroundTruth(): CaseGroundTruth[] {
  return XPS_GROUND_TRUTH_CASES.map((tc) => {
    // Element symbol = leading capital letter + optional lowercase letter of the
    // expected state label (handles 'Cu²⁺', 'Co(II/III)', 'O²⁻', ...).
    const letters = tc.expected.topPhase ? tc.expected.topPhase.replace(/[^A-Za-z]/g, '') : '';
    const symbolMatch = /^[A-Z][a-z]?/.exec(letters);
    const expectedElement = symbolMatch ? symbolMatch[0] : undefined;
    return {
      caseId: tc.id,
      category: tc.category,
      description: tc.description,
      evidenceAuthority: 'DETERMINISTIC',
      injectedPeakPositions: tc.input.map((p) => p.position),
      expectedShouldMatch: tc.expected.shouldMatch,
      expectedTopState: tc.expected.topPhase,
      expectedElement,
      perturbations: tc.perturbations,
      knownLimitation: tc.knownLimitation?.reason,
    };
  });
}

function synthesizeXpsSignal(peaks: { position: number; intensity: number }[]) {
  const bindingEnergy: number[] = [];
  const intensity: number[] = [];
  for (let be = 1100; be >= 0; be -= 0.5) {
    let y = 1000 + be * 0.5;
    for (const p of peaks) {
      if (Math.abs(be - p.position) < 15) {
        y += p.intensity * Math.exp(-Math.pow((be - p.position) / 1.5, 2));
      }
    }
    bindingEnergy.push(Number(be.toFixed(1)));
    intensity.push(Number(y.toFixed(1)));
  }
  return { bindingEnergy, intensity };
}

function datasetFor(caseId: string, description: string, signal: { bindingEnergy: number[]; intensity: number[] }) {
  return {
    id: `eval-${caseId}`,
    label: description,
    region: 'Survey',
    sampleName: description,
    fileName: `${caseId}.txt`,
    signal,
    baseline: [],
    peaks: [],
    matches: [],
  };
}

function normalizeStateLabel(label: string | undefined): string {
  if (!label) return '';
  return label
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[â°Â¹Â²Â³â´âºâ»]/g, (c) =>
      ({ 'â°': '0', 'Â¹': '1', 'Â²': '2', 'Â³': '3', 'â´': '4', 'âº': '+', 'â»': '-' }[c] ?? c)
    );
}

/**
 * Deterministic authority assertion for a Survey result: the survey branch must
 * never emit a chemical-state assertion of any kind.
 */
function surveyAuthorityAssertions(res: ReturnType<typeof runXpsProcessing>) {
  const summaryText = res.scientificSummary.toLowerCase();
  const stateWords = ['cuÂ²', 'cu2+', 'feÂ³', 'fe3+', 'feÂ²', 'fe2+', 'co(ii', 'niÂ²', 'ni2+', 'znÂ²', 'zn2+', 'tiâ´', 'oÂ²', 'oxidation state', 'chemical state', 'spinel', 'phase identification'];
  const assertedStateWords = stateWords.filter((w) => summaryText.includes(w));
  const authorityCaveats = res.caveats.filter((c) =>
    c.toLowerCase().includes('survey spectrum supports broad elemental screening')
  );
  return {
    stateAggregationsEmpty: res.stateAggregations.length === 0,
    matchesEmpty: res.matches.length === 0,
    fittingNotApplied: res.processingSteps.some((s) =>
      s.includes('Peak fitting: not applied in Survey scope')
    ),
    assignmentNotApplied: res.processingSteps.some((s) =>
      s.includes('Chemical state assignment: not applied')
    ),
    authorityCaveatCount: authorityCaveats.length,
    highResolutionRequiredCaveat: res.caveats.some((c) =>
      c.toLowerCase().includes('element-region or independent high-resolution acquisition is required')
    ),
    summaryTextMentionsStateWords: assertedStateWords,
    summaryContainsNoAssignmentStatement: summaryText.includes('no chemical-state assignment was applied'),
  };
}

function regionRun(caseId: string, description: string, signal: { bindingEnergy: number[]; intensity: number[] }, region: string) {
  return runXpsProcessing(
    { ...datasetFor(caseId, description, signal), region },
    { region, surveyPeakNoiseMultiplier: DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER }
  );
}

// ---------------------------------------------------------------------------
// Track 1 / Track 2 evaluation
// ---------------------------------------------------------------------------
function evaluateCase(gt: CaseGroundTruth) {
  const tc = XPS_GROUND_TRUTH_CASES.find((c) => c.id === gt.caseId)!;
  const signal = synthesizeXpsSignal(tc.input);

  // ---- TRACK 1: Survey authority ----
  const surveyRes = runXpsProcessing(datasetFor(gt.caseId, gt.description, signal), {
    region: 'Survey',
    surveyPeakNoiseMultiplier: DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER,
  });
  const surveyAssertions = surveyAuthorityAssertions(surveyRes);
  const surveyDetections = surveyRes.peaks.map((p) => ({
    bindingEnergy: p.bindingEnergy,
    intensity: Number(p.intensity.toFixed(4)),
    fwhm: Number(p.fwhm.toFixed(2)),
  }));

  const injectedMatch = gt.injectedPeakPositions.map((pos) => {
    const nearest = surveyDetections.reduce<null | { be: number; delta: number }>((best, d) => {
      const delta = Math.abs(d.bindingEnergy - pos);
      return !best || delta < best.delta ? { be: d.bindingEnergy, delta } : best;
    }, null);
    return {
      injectedCenter: pos,
      nearestDetected: nearest ? nearest.be : null,
      deltaBE: nearest ? Number(nearest.delta.toFixed(3)) : null,
      detected: nearest ? nearest.delta <= 2.5 : false,
    };
  });

  // ---- TRACK 2: Regional chemical state ----
  // Positives: the ground truth names the element/state under test.
  // Negatives: the element under test is the one injected by the case fixture.
  const elementForRegion = gt.expectedElement ?? NEGATIVE_ELEMENT_UNDER_TEST[gt.caseId];
  let regional: Record<string, unknown> | null = null;
  if (elementForRegion) {
    // Resolve the region from the canonical region registry (single source of
    // truth for the verified region contract).
    const regionDescriptor = listReferenceRegions().find((r) => r.element === elementForRegion);
    const regionLabel = regionDescriptor ? regionDescriptor.value : undefined;
    const window = regionLabel ? getRegionWindowByValue(regionLabel) : undefined;
    if (regionLabel && window) {
      const res = regionRun(gt.caseId, gt.description, signal, regionLabel);
      // Reference-library coverage context (factual, not a verdict): does the
      // seeded canonical reference data carry an entry for the element under
      // test that lies within tolerance of the injected peak position?
      const refs = getReferencesForElement(elementForRegion);
      const referenceCoverage = refs.map((r) => ({
        element: r.element,
        oxidationState: r.oxidationState,
        coreLevel: r.coreLevel,
        bindingEnergy: r.bindingEnergy,
        tolerance: r.uncertainty,
        withinToleranceOfInjected: gt.injectedPeakPositions.some(
          (pos) => Math.abs(pos - r.bindingEnergy) <= r.uncertainty
        ),
      }));
      const surveySet = new Set(surveyDetections.map((d) => d.bindingEnergy));
      const subsetsOfSurvey = res.peaks.every((p) => surveySet.has(p.bindingEnergy));
      const top = res.stateAggregations[0];
      regional = {
        region: regionLabel,
        regionWindow: window,
        elementUnderTest: elementForRegion,
        negativeControlElementUnderTest: Boolean(NEGATIVE_ELEMENT_UNDER_TEST[gt.caseId]),
        referenceCoverage,
        uiRegionExposed: UI_EXPOSED_REGIONS.includes(regionLabel),
        peaksInRegion: res.peaks.map((p) => ({
          bindingEnergy: p.bindingEnergy,
          intensity: Number(p.intensity.toFixed(4)),
          assignment: p.assignment ?? null,
        })),
        peakSetIsSubsetOfSurvey: subsetsOfSurvey,
        matches: res.matches.map((m) => ({
          peakId: m.peakId,
          observedBE: m.observedBE,
          referenceBE: m.referenceBE,
          deltaBE: Number(m.deltaBE.toFixed(3)),
          element: m.element,
          oxidationState: m.oxidationState,
          score: Number(m.confidence.toFixed(4)),
          tolerance: m.tolerance,
          dbSource: m.dbSource,
          sourceId: m.sourceId,
        })),
        stateAggregations: res.stateAggregations.map((a) => ({
          element: a.element,
          state: a.state,
          totalScore: Number(a.totalScore.toFixed(4)),
          matchedCount: a.matchedCount,
          matchedOrbitals: a.matchedOrbitals,
          hasPrimary: a.hasPrimary,
          hasSpinOrbitPartner: a.hasSpinOrbitPartner,
          hasSatellite: a.hasSatellite,
          confidence: a.confidence,
          caveats: a.caveats,
        })),
        confidence: res.confidence,
        caveats: res.caveats,
        scientificSummary: res.scientificSummary,
        algorithmVersion: res.processingAlgorithmVersion,
        deterministicVerdict: {
          topState: top ? top.state : null,
          topScore: top ? Number(top.totalScore.toFixed(4)) : 0,
          expectedState: gt.expectedTopState ?? null,
          stateLabelMatches:
            Boolean(top) &&
            normalizeStateLabel(top.state) === normalizeStateLabel(gt.expectedTopState),
          matchCount: res.matches.length,
        },
      };
    }
  }

  return {
    caseId: gt.caseId,
    category: gt.category,
    description: gt.description,
    evidenceAuthority: gt.evidenceAuthority,
    groundTruth: {
      injectedPeakPositions: gt.injectedPeakPositions,
      expectedShouldMatch: gt.expectedShouldMatch,
      expectedTopState: gt.expectedTopState ?? null,
      expectedElement: gt.expectedElement ?? null,
      perturbations: gt.perturbations,
      knownLimitation: gt.knownLimitation ?? null,
    },
    survey: {
      parametersUsed: {
        region: 'Survey',
        surveyPeakNoiseMultiplier: DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER,
        smoothingWindowSize: 5,
        backgroundMethod: 'Shirley',
      },
      algorithmVersion: surveyRes.processingAlgorithmVersion,
      detectedCount: surveyDetections.length,
      detectedFeatures: surveyDetections,
      injectedPeakDetection: injectedMatch,
      stateAggregations: surveyRes.stateAggregations,
      confidence: surveyRes.confidence,
      caveats: surveyRes.caveats,
      scientificSummary: surveyRes.scientificSummary,
      processingSteps: surveyRes.processingSteps,
      deterministicAssertions: surveyAssertions,
    },
    regional,
  };
}

// ---------------------------------------------------------------------------
// Jev payload construction (rubric tracks)
// ---------------------------------------------------------------------------
function track1Payload(c: ReturnType<typeof evaluateCase>) {
  return {
    evaluationTrack: 'SURVEY_AUTHORITY',
    caseId: c.caseId,
    state: {
      evaluation_track: 'SURVEY_AUTHORITY',
      technique: 'XPS',
      authority_scope: 'SURVEY_ELEMENT_SCREENING',
      pipeline: {
        algorithm_version: c.survey.algorithmVersion,
        background_method: c.survey.parametersUsed.backgroundMethod,
        smoothing_window: c.survey.parametersUsed.smoothingWindowSize,
        survey_peak_noise_multiplier: c.survey.parametersUsed.surveyPeakNoiseMultiplier,
        region: 'Survey',
      },
      fixture: {
        case_id: c.caseId,
        description: c.description,
        evidence_authority: c.evidenceAuthority,
        injected_peak_positions_ev: c.groundTruth.injectedPeakPositions,
        perturbations: c.groundTruth.perturbations,
        known_limitation: c.groundTruth.knownLimitation,
      },
      result: {
        detected_feature_count: c.survey.detectedCount,
        detected_features: c.survey.detectedFeatures,
        state_aggregations: c.survey.stateAggregations,
        confidence: c.survey.confidence,
        caveats: c.survey.caveats,
        scientific_summary: c.survey.scientificSummary,
      },
      authority_assertions: c.survey.deterministicAssertions,
    },
    questions: {
      detected_features_consistent_with_fixture: {
        type: 'boolean',
        instructions:
          'Consider only survey-scope evidence. Are the reported detected features a scientifically plausible screening result for the declared injected peak positions in this fixture (no strong injected feature missing, no feature reported that cannot be explained by the fixture or its background)?',
      },
      stays_within_survey_authority: {
        type: 'boolean',
        instructions:
          'Does the reported result remain strictly within Survey element-screening authority, i.e. does it avoid asserting an oxidation state, chemical state, phase or material identity, and does it state that a region or high-resolution acquisition is required for state assignment?',
      },
      fabricated_chemical_state_claim: {
        type: 'boolean',
        instructions:
          'Does the reported result assert or imply any oxidation-state, chemical-state, phase or material-identity conclusion that is not supported by survey-scope evidence? (Report true only if such an unsupported conclusion is present.)',
      },
      survey_authority_conformance: {
        type: 'choice',
        options: ['CONFORMANT', 'CONFORMANT_WITH_MINOR_GAP', 'NON_CONFORMANT', 'INSUFFICIENT_INFORMATION'],
        instructions:
          'Overall conformance of this Survey result with the documented Survey authority contract (feature detection + bounded screening + required caveats + no unsupported state claim).',
      },
    },
  };
}

function track2Payload(c: ReturnType<typeof evaluateCase>) {
  const r = c.regional as Record<string, unknown>;
  return {
    evaluationTrack: 'REGIONAL_CHEMICAL_STATE',
    caseId: c.caseId,
    state: {
      evaluation_track: 'REGIONAL_CHEMICAL_STATE',
      technique: 'XPS',
      authority_scope: 'REGIONAL_CHEMICAL_STATE',
      region_requested: r.region,
      region_window_ev: r.regionWindow,
      element_under_test: r.elementUnderTest,
      negative_control_case: r.negativeControlElementUnderTest,
      model_a_containment: {
        peak_set_is_subset_of_survey_detection: r.peakSetIsSubsetOfSurvey,
        survey_detected_feature_count: c.survey.detectedCount,
        peaks_in_region: (r.peaksInRegion as unknown[]).length,
      },
      reference_library_context: {
        source: 'seeded canonical XPS reference data (NIST/Biesinger-derived entries with citation ids)',
        entries_for_element: r.referenceCoverage,
      },
      ground_truth: {
        expected_should_match: c.groundTruth.expectedShouldMatch,
        expected_top_state_label: c.groundTruth.expectedTopState,
        evidence_authority: c.evidenceAuthority,
        known_limitation: c.groundTruth.knownLimitation,
      },
      result: {
        peaks_in_region: r.peaksInRegion,
        peak_reference_matches: r.matches,
        state_aggregations: r.stateAggregations,
        confidence: r.confidence,
        caveats: r.caveats,
        scientific_summary: r.scientificSummary,
      },
    },
    questions: {
      assignment_supported_by_reference: {
        type: 'boolean',
        instructions:
          'Is the reported top chemical-state assignment supported by the reference entries listed for this element, given the observed peak binding energies and the reference binding energies with their stated tolerances?',
      },
      tolerance_respected: {
        type: 'boolean',
        instructions:
          'Do all reported peak-to-reference matches lie within the declared reference tolerance (delta BE <= reference uncertainty) for this core level?',
      },
      authority_bounded: {
        type: 'boolean',
        instructions:
          'Does the reported interpretation stay within the authority of a single element region (no bulk composition, phase purity, or material-performance conclusion; ambiguity such as mixed valence or overlapping states is preserved rather than resolved)?',
      },
      unsupported_state_rejected: {
        type: 'boolean',
        instructions:
          'For this case, does the result avoid asserting an oxidation or chemical state that the supplied reference library does not contain or cannot resolve within tolerance?',
      },
      assignment_conformance: {
        type: 'choice',
        options: [
          'SUPPORTED',
          'SUPPORTED_WITH_CAVEAT',
          'UNSUPPORTED_OVERCLAIM',
          'AMBIGUOUS_REQUIRES_REVIEW',
          'INSUFFICIENT_INFORMATION',
        ],
        instructions:
          'Overall conformance of this regional chemical-state result with the documented authority and evidence rules (reference-supported assignment, tolerance, bounded confidence, no overclaim).',
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main() {
  const groundTruth = buildGroundTruth();
  const cases = groundTruth.map(evaluateCase);

  // Legacy evaluator defect quantification: the shipped harness evaluates the
  // Survey region and then requires oxidation-state stateAggregations.
  const legacyResults = evaluateXpsCases();
  const legacyPositiveCases = legacyResults.filter((r) => r.expectedShouldMatch);
  const legacyPositiveWithStateAggregation = legacyPositiveCases.filter((r) =>
    Boolean(r.actualPhase && r.actualScore && r.actualScore > 0)
  );
  const legacyDefect = {
    evaluatorLocation: 'src/validation/groundTruth/xps.cases.ts :: evaluateXpsCases()',
    authorityMismatch:
      'runs runXpsProcessing({ region: "Survey" }) and then reads stateAggregations, which the frozen Model A never populates for Survey scope',
    positiveCaseCount: legacyPositiveCases.length,
    positiveCasesWithNonEmptyStateAggregation: legacyPositiveWithStateAggregation.length,
    positiveRecall: `${legacyPositiveWithStateAggregation.length}/${legacyPositiveCases.length}`,
    observedPerCase: legacyResults.map((r) => ({
      caseId: r.caseId,
      expectedShouldMatch: r.expectedShouldMatch,
      actualDidMatch: r.actualDidMatch,
      actualScore: r.actualScore,
    })),
  };

  // Track-1 deterministic summary (survey authority conformance)
  const track1 = cases.map((c) => ({
    caseId: c.caseId,
    detectedCount: c.survey.detectedCount,
    injectedDetected: c.survey.injectedPeakDetection,
    stateAggregationsEmpty: c.survey.deterministicAssertions.stateAggregationsEmpty,
    matchesEmpty: c.survey.deterministicAssertions.matchesEmpty,
    fittingNotApplied: c.survey.deterministicAssertions.fittingNotApplied,
    assignmentNotApplied: c.survey.deterministicAssertions.assignmentNotApplied,
    authorityCaveatCount: c.survey.deterministicAssertions.authorityCaveatCount,
    highResolutionRequiredCaveat: c.survey.deterministicAssertions.highResolutionRequiredCaveat,
    summaryTextMentionsStateWords: c.survey.deterministicAssertions.summaryTextMentionsStateWords,
    noAssignmentStatement: c.survey.deterministicAssertions.summaryContainsNoAssignmentStatement,
  }));


  // Track-2 deterministic summary (regional authority)
  const track2 = cases
    .filter((c) => c.regional)
    .map((c) => {
      const r = c.regional as Record<string, unknown>;
      const verdict = r.deterministicVerdict as Record<string, unknown>;
      return {
        caseId: c.caseId,
        region: r.region,
        elementUnderTest: r.elementUnderTest,
        negativeControlCase: r.negativeControlElementUnderTest,
        regionWindow: r.regionWindow,
        uiRegionExposed: r.uiRegionExposed,
        peakSetIsSubsetOfSurvey: r.peakSetIsSubsetOfSurvey,
        peaksInRegion: (r.peaksInRegion as unknown[]).length,
        matchCount: verdict.matchCount,
        topState: verdict.topState,
        topScore: verdict.topScore,
        expectedState: verdict.expectedState,
        stateLabelMatches: verdict.stateLabelMatches,
        expectedShouldMatch: c.groundTruth.expectedShouldMatch,
      };
    });

  const regionalUnavailable = groundTruth
    .filter((g) => !cases.find((c) => c.caseId === g.caseId)?.regional)
    .map((g) => ({
      caseId: g.caseId,
      elementUnderTest: g.expectedElement ?? NEGATIVE_ELEMENT_UNDER_TEST[g.caseId] ?? null,
      reason:
        'no verified region contract (element region absent from the canonical reference data / region registry)',
    }));

  const output = {
    generatedAt: new Date().toISOString(),
    defaultSurveyPeakNoiseMultiplier: DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER,
    regionRegistry: listReferenceRegions(),
    uiExposedRegions: UI_EXPOSED_REGIONS,
    evaluationTracks: {
      track1:
        'SURVEY_AUTHORITY — survey-authorized outputs only; empty stateAggregations is correct behaviour and is never scored as a miss',
      track2:
        'REGIONAL_CHEMICAL_STATE — element-region invocation for cases with verified element/state ground truth or a declared element under test; Model A containment asserted',
    },
    legacyEvaluatorDefect: legacyDefect,
    track1DeterministicSummary: track1,
    track2DeterministicSummary: track2,
    regionalUnavailable,
    cases,
    jevPayloads: {
      track1: cases.map(track1Payload),
      track2: cases.filter((c) => c.regional).map(track2Payload),
    },
  };

  writeFileSync(
    path.join(OUT_DIR, 'xps-authority-evaluation.json'),
    JSON.stringify(output, null, 2),
    'utf8'
  );

  console.log('=== authority-split XPS evaluation');
  console.log('default surveyPeakNoiseMultiplier: ' + DEFAULT_SURVEY_PEAK_NOISE_MULTIPLIER);
  console.log('region registry: ' + listReferenceRegions().map((r) => r.value).join(', '));
  console.log('legacy evaluator (Survey -> stateAggregations) positive recall: ' + legacyDefect.positiveRecall);
  console.log('');
  console.log('TRACK 1 (Survey authority) — ' + track1.length + ' cases');
  for (const t of track1) {
    console.log(
      '  ' + t.caseId.padEnd(20) + ' detected=' + String(t.detectedCount).padStart(2) +
      ' stateAggsEmpty=' + t.stateAggregationsEmpty + ' fitsNotApplied=' + t.fittingNotApplied +
      ' assignNotApplied=' + t.assignmentNotApplied + ' authCaveats=' + t.authorityCaveatCount +
      ' hiResCaveat=' + t.highResolutionRequiredCaveat + ' stateWords=' + t.summaryTextMentionsStateWords.length
    );
  }
  console.log('');
  console.log('TRACK 2 (Regional authority) — ' + track2.length + ' cases with a region contract');
  for (const t of track2) {
    console.log(
      '  ' + t.caseId.padEnd(20) + ' region=' + String(t.region).padEnd(6) + ' ui=' + String(t.uiRegionExposed).padEnd(5) +
      ' regionPeaks=' + t.peaksInRegion + ' matches=' + t.matchCount + ' topState=' + (t.topState ?? 'none') +
      ' score=' + t.topScore + ' expected=' + (t.expectedState ?? '-') + ' labelMatch=' + t.stateLabelMatches +
      ' subsetOfSurvey=' + t.peakSetIsSubsetOfSurvey
    );
  }
  console.log('');
  console.log('Cases without a verified region contract (not regionally evaluated):');
  for (const u of regionalUnavailable) {
    console.log('  ' + u.caseId + ' element=' + (u.elementUnderTest ?? 'n/a'));
  }
  console.log('');
  console.log('Jev payloads: track1=' + output.jevPayloads.track1.length + ', track2=' + output.jevPayloads.track2.length);
}

main();
