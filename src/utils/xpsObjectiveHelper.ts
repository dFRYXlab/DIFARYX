/**
 * XPS Objective Helper - Bounded Workflow Guidance
 * 
 * Consumes existing XPS authority (VERIFIED/BOUNDED/VALIDATION_BLOCKED/UNAVAILABLE)
 * as INPUT. Does NOT recompute authority.
 * Integrates with existing agentObjectivePresentations pattern.
 */

export type XpsAuthority = "VERIFIED" | "BOUNDED" | "VALIDATION_BLOCKED" | "UNAVAILABLE";

export type XpsObjectiveClass = 
  | "SURVEY_SCREENING"
  | "REGION_INSPECTION"
  | "REFERENCE_COMPARISON"
  | "CHEMICAL_STATE_REVIEW";

export interface XpsObjectiveInput {
  objectiveText: string;
  mode: "survey" | "region";
  selectedElement: string | null;
  detectedElements: string[];
  authority: XpsAuthority;
  hasReferenceSupport: boolean;
  hasStateAggregations: boolean;
}

export interface XpsObjectiveGuidance {
  objectiveClass: XpsObjectiveClass;
  authority: XpsAuthority;
  label: string;
  guidance: string;
  nextAction: string;
  supported: boolean;
  limitations: string[];
}

/** Classify user text into one of four supported XPS objective classes */
export function classifyXpsObjective(text: string): XpsObjectiveClass {
  const t = text.toLowerCase();
  if (t.includes("survey") || t.includes("elemental") || t.includes("screening") || t.includes("broad")) return "SURVEY_SCREENING";
  if (t.includes("region") || t.includes("element") || t.includes("inspect") || t.includes("focus")) return "REGION_INSPECTION";
  if (t.includes("reference") || t.includes("compare") || t.includes("match")) return "REFERENCE_COMPARISON";
  if (t.includes("chemical") || t.includes("oxidation") || t.includes("state")) return "CHEMICAL_STATE_REVIEW";
  return "SURVEY_SCREENING";
}
/** Main entry: produce bounded guidance for an XPS objective */
export function getXpsObjectiveGuidance(input: XpsObjectiveInput): XpsObjectiveGuidance {
  const objClass = classifyXpsObjective(input.objectiveText);
  const { mode, selectedElement, detectedElements, authority, hasReferenceSupport, hasStateAggregations } = input;

  const isSurvey = mode === 'survey';
  const hasSelection = !!selectedElement;

  switch (objClass) {
    case 'SURVEY_SCREENING': {
      return {
        objectiveClass: 'SURVEY_SCREENING',
        authority,
        label: 'Survey / Elemental Screening',
        guidance: 'Survey provides broad elemental screening - identifies which elements are present.',
        nextAction: isSurvey
          ? 'Current view is Survey. Detected elements shown above. Select an element for chemical-state analysis.'
          : 'Return to Survey view (Spectrum tab) for elemental screening.',
        supported: true,
        limitations: [
          'Survey cannot determine oxidation states or chemical states',
          'Survey peak detection is optimized for elemental identification, not chemical-state resolution',
          'Quantitative analysis requires high-resolution region scans'
        ]
      };
    }

    case 'REGION_INSPECTION': {
      if (!hasSelection && isSurvey) {
        return {
          objectiveClass: 'REGION_INSPECTION',
          authority,
          label: 'Element Region Inspection',
          guidance: 'Element-region analysis requires selecting a detected element from the Survey.',
          nextAction: `Select an element from the detected elements (${detectedElements.join(', ') || 'none'}) to enter its core-level region.`,
          supported: false,
          limitations: ['No element currently selected']
        };
      }
      return {
        objectiveClass: 'REGION_INSPECTION',
        authority,
        label: 'Element Region Inspection',
        guidance: `Region view for ${selectedElement} filters canonical survey peaks to this element's core-level window. No re-backgrounding or re-detection.`,
        nextAction: 'Review filtered peaks, reference matches, and bounded oxidation-state candidates in the Element Analysis panel.',
        supported: true,
        limitations: [
          'Region analysis uses survey-derived peaks - not independent high-resolution acquisition',
          'Oxidation-state candidates bounded by reference availability and background quality',
          'Chemical-state claims require VERIFIED background provenance'
        ]
      };
    }

    case 'REFERENCE_COMPARISON': {
      if (!hasReferenceSupport) {
        return {
          objectiveClass: 'REFERENCE_COMPARISON',
          authority,
          label: 'Reference Comparison',
          guidance: 'No reference matches available for comparison.',
          nextAction: 'Ensure background subtraction and peak detection have run. Check reference database availability.',
          supported: false,
          limitations: ['No reference matches in current processing result']
        };
      }
      return {
        objectiveClass: 'REFERENCE_COMPARISON',
        authority,
        label: 'Reference Comparison',
        guidance: `Comparing reference candidates against detected peaks. Evidence authority: ${authority}.`,
        nextAction: 'Review match confidence scores, binding-energy deltas, and caveats in the Element Analysis panel.',
        supported: true,
        limitations: [
          'Reference similarity is candidate evidence, not definitive identification',
          'Match confidence capped at evidence authority ceiling',
          'Missing/unexplained peaks remain visible as validation gaps'
        ]
      };
    }

    case 'CHEMICAL_STATE_REVIEW': {
      if (!hasSelection && isSurvey) {
        return {
          objectiveClass: 'CHEMICAL_STATE_REVIEW',
          authority,
          label: 'Chemical-State Review',
          guidance: 'Chemical-state analysis requires element-region selection. Survey cannot resolve oxidation states.',
          nextAction: 'Select an element region from the detected elements to access bounded chemical-state candidates.',
          supported: false,
          limitations: [
            'Survey mode: peaks not resolved for chemical-state analysis',
            'Oxidation-state assignment requires core-level region (e.g., Cu 2p, Fe 2p)',
            'Survey peak density and background method not optimized for state discrimination'
          ]
        };
      }
      if (!hasStateAggregations) {
        return {
          objectiveClass: 'CHEMICAL_STATE_REVIEW',
          authority,
          label: 'Chemical-State Review',
          guidance: 'No oxidation-state aggregations available. Check peak fitting and reference matching.',
          nextAction: 'Ensure element region is selected and processing completed with reference matches.',
          supported: false,
          limitations: ['No state aggregations computed']
        };
      }
      const isBounded = authority === 'BOUNDED';
      return {
        objectiveClass: 'CHEMICAL_STATE_REVIEW',
        authority,
        label: 'Chemical-State Review',
        guidance: `Reviewing oxidation-state candidates for ${selectedElement}. Evidence authority: ${authority}.`,
        nextAction: 'Inspect each candidate: primary peak, spin-orbit partner, satellites, caveats. Do not treat BOUNDED candidates as definitive.',
        supported: true,
        limitations: [
          ...(isBounded ? ['Evidence authority is BOUNDED - treat oxidation-state candidates as bounded'] : []),
          'Binding energy alone is insufficient proof of oxidation state',
          'Chemical-state claims require cross-validation (satellites, spin-orbit, composition)',
          'Reference database may not cover all relevant compounds/states'
        ].filter(Boolean)
      };
    }
  }
}

/** Format guidance for UI display */
export function formatXpsObjectiveGuidance(g: XpsObjectiveGuidance): string {
  return [
    `**${g.label}**`,
    `**Authority:** ${g.authority}`,
    `**Status:** ${g.supported ? 'Supported' : 'Not supported with current evidence'}`,
    '',
    g.guidance,
    '',
    `**Next Action:** ${g.nextAction}`,
    g.limitations.length ? ['', '**Limitations:**', ...g.limitations.map(l => `• ${l}`)].join('\n') : ''
  ].join('\n');
}
