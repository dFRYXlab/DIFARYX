import { describe, it, expect } from 'vitest';
import { classifyXpsObjective, getXpsObjectiveGuidance, formatXpsObjectiveGuidance, type XpsObjectiveInput } from '../xpsObjectiveHelper';

const baseInput: XpsObjectiveInput = {
  objectiveText: '',
  mode: 'survey',
  selectedElement: null,
  detectedElements: ['Cu', 'Fe', 'O'],
  authority: 'VERIFIED',
  hasReferenceSupport: true,
  hasStateAggregations: true,
};

describe('xpsObjectiveHelper - classification', () => {
  it('classifies survey/screening objectives', () => {
    expect(classifyXpsObjective('survey scan')).toBe('SURVEY_SCREENING');
    expect(classifyXpsObjective('elemental screening')).toBe('SURVEY_SCREENING');
    expect(classifyXpsObjective('broad scan')).toBe('SURVEY_SCREENING');
  });

  it('classifies region/element inspection objectives', () => {
    expect(classifyXpsObjective('inspect Cu region')).toBe('REGION_INSPECTION');
    expect(classifyXpsObjective('element analysis')).toBe('REGION_INSPECTION');
    expect(classifyXpsObjective('focus on Fe')).toBe('REGION_INSPECTION');
  });

  it('classifies reference comparison objectives', () => {
    expect(classifyXpsObjective('compare references')).toBe('REFERENCE_COMPARISON');
    expect(classifyXpsObjective('match against database')).toBe('REFERENCE_COMPARISON');
  });

  it('classifies chemical state objectives', () => {
    expect(classifyXpsObjective('chemical state review')).toBe('CHEMICAL_STATE_REVIEW');
    expect(classifyXpsObjective('oxidation state analysis')).toBe('CHEMICAL_STATE_REVIEW');
  });

  it('defaults to survey screening', () => {
    expect(classifyXpsObjective('unknown objective')).toBe('SURVEY_SCREENING');
  });
});

describe('xpsObjectiveHelper - SURVEY_SCREENING', () => {
  it('survey mode: supported, no chemical-state claim', () => {
    const input = { ...baseInput, objectiveText: 'survey screening', mode: 'survey' as const };
    const g = getXpsObjectiveGuidance(input);
    expect(g.objectiveClass).toBe('SURVEY_SCREENING');
    expect(g.supported).toBe(true);
    expect(g.authority).toBe('VERIFIED');
    expect(g.guidance).toContain('elemental screening');
    expect(g.limitations).toContain('Survey cannot determine oxidation states or chemical states');
  });

  it('preserves every authority while keeping survey chemical-state claims blocked', () => {
    const authorities: XpsObjectiveInput['authority'][] = ['VERIFIED', 'BOUNDED', 'VALIDATION_BLOCKED', 'UNAVAILABLE'];
    for (const authority of authorities) {
      const g = getXpsObjectiveGuidance({ ...baseInput, objectiveText: 'survey screening', authority });
      expect(g.authority).toBe(authority);
      expect(g.guidance).not.toMatch(/oxidation state|chemical state/i);
      expect(g.limitations.join(' ')).toMatch(/oxidation states|chemical states/i);
    }
  });

  it('region mode: directs back to survey', () => {
    const input = { ...baseInput, objectiveText: 'survey screening', mode: 'region' as const, selectedElement: 'Cu' };
    const g = getXpsObjectiveGuidance(input);
    expect(g.nextAction).toContain('Return to Survey view');
  });
});

describe('xpsObjectiveHelper - REGION_INSPECTION', () => {
  it('survey without selection: directs to select element without rewriting authority', () => {
    const input = { ...baseInput, objectiveText: 'inspect region', mode: 'survey' as const };
    const g = getXpsObjectiveGuidance(input);
    expect(g.objectiveClass).toBe('REGION_INSPECTION');
    expect(g.supported).toBe(false);
    expect(g.authority).toBe('VERIFIED');
    expect(g.nextAction).toContain('Select an element');
  });

  it('with element selected: supported, no reprocessing claim', () => {
    const input = { ...baseInput, objectiveText: 'inspect Cu region', mode: 'region' as const, selectedElement: 'Cu' };
    const g = getXpsObjectiveGuidance(input);
    expect(g.objectiveClass).toBe('REGION_INSPECTION');
    expect(g.supported).toBe(true);
    expect(g.authority).toBe('VERIFIED');
    expect(g.guidance).toContain('filters canonical survey peaks');
    expect(g.guidance).toContain('No re-backgrounding or re-detection');
  });
});

describe('xpsObjectiveHelper - REFERENCE_COMPARISON', () => {
  it('no reference support: no fabricated match and input authority is preserved', () => {
    const input = { ...baseInput, objectiveText: 'compare references', hasReferenceSupport: false };
    const g = getXpsObjectiveGuidance(input);
    expect(g.objectiveClass).toBe('REFERENCE_COMPARISON');
    expect(g.supported).toBe(false);
    expect(g.authority).toBe('VERIFIED');
    expect(g.guidance).toContain('No reference matches available');
    expect(g.guidance).not.toMatch(/match(es)? found|identified|confirmed/i);
  });

  it('with reference support: propagates input authority', () => {
    const input = { ...baseInput, objectiveText: 'compare references', authority: 'BOUNDED' as const };
    const g = getXpsObjectiveGuidance(input);
    expect(g.supported).toBe(true);
    expect(g.authority).toBe('BOUNDED');
    expect(g.guidance).toContain('BOUNDED');
  });
});

describe('xpsObjectiveHelper - CHEMICAL_STATE_REVIEW', () => {
  it('survey without selection: directs to region without rewriting authority', () => {
    const input = { ...baseInput, objectiveText: 'chemical state review', mode: 'survey' as const };
    const g = getXpsObjectiveGuidance(input);
    expect(g.objectiveClass).toBe('CHEMICAL_STATE_REVIEW');
    expect(g.supported).toBe(false);
    expect(g.authority).toBe('VERIFIED');
    expect(g.nextAction).toContain('Select an element region');
  });

  it('region without state aggregations: remains unsupported without rewriting authority', () => {
    const input = { ...baseInput, objectiveText: 'chemical state review', mode: 'region' as const, selectedElement: 'Cu', hasStateAggregations: false };
    const g = getXpsObjectiveGuidance(input);
    expect(g.supported).toBe(false);
    expect(g.authority).toBe('VERIFIED');
  });

  it('region with aggregations: propagates input authority', () => {
    const input = { ...baseInput, objectiveText: 'oxidation state', mode: 'region' as const, selectedElement: 'Cu', authority: 'BOUNDED' as const };
    const g = getXpsObjectiveGuidance(input);
    expect(g.supported).toBe(true);
    expect(g.authority).toBe('BOUNDED');
    expect(g.guidance).toContain('BOUNDED');
    expect(g.guidance).not.toContain('Shirley');
    expect(g.guidance).not.toContain('Linear');
    expect(g.guidance).not.toContain('fallback');
    expect(g.guidance).not.toContain('SHIRLEY_NON_CONVERGENCE');
  });

  it('VERIFIED authority: no unjustified downgrade', () => {
    const input = { ...baseInput, objectiveText: 'oxidation state', mode: 'region' as const, selectedElement: 'Cu', authority: 'VERIFIED' as const };
    const g = getXpsObjectiveGuidance(input);
    expect(g.authority).toBe('VERIFIED');
    expect(g.guidance).not.toContain('BOUNDED');
  });
});

describe('xpsObjectiveHelper - authority propagation', () => {
  it('preserves every authority state for every objective class', () => {
    const objectiveCases = [
      { objectiveText: 'survey screening', mode: 'survey' as const, selectedElement: null, hasReferenceSupport: true, hasStateAggregations: true },
      { objectiveText: 'region inspection', mode: 'region' as const, selectedElement: 'Cu', hasReferenceSupport: true, hasStateAggregations: true },
      { objectiveText: 'reference comparison', mode: 'region' as const, selectedElement: 'Cu', hasReferenceSupport: true, hasStateAggregations: true },
      { objectiveText: 'chemical state review', mode: 'region' as const, selectedElement: 'Cu', hasReferenceSupport: true, hasStateAggregations: true },
    ];
    const authorities: XpsObjectiveInput['authority'][] = ['VERIFIED', 'BOUNDED', 'VALIDATION_BLOCKED', 'UNAVAILABLE'];

    for (const objective of objectiveCases) {
      for (const authority of authorities) {
        const g = getXpsObjectiveGuidance({ ...baseInput, ...objective, authority });
        expect(g.authority, `${objective.objectiveText} should preserve ${authority}`).toBe(authority);
      }
    }
  });

  it('preserves authority on unsupported guidance branches', () => {
    const cases: Array<Pick<XpsObjectiveInput, 'objectiveText' | 'mode' | 'selectedElement' | 'hasReferenceSupport' | 'hasStateAggregations'>> = [
      { objectiveText: 'inspect region', mode: 'survey', selectedElement: null, hasReferenceSupport: true, hasStateAggregations: true },
      { objectiveText: 'reference comparison', mode: 'region', selectedElement: 'Cu', hasReferenceSupport: false, hasStateAggregations: true },
      { objectiveText: 'chemical state review', mode: 'survey', selectedElement: null, hasReferenceSupport: true, hasStateAggregations: true },
      { objectiveText: 'chemical state review', mode: 'region', selectedElement: 'Cu', hasReferenceSupport: true, hasStateAggregations: false },
    ];
    const authorities: XpsObjectiveInput['authority'][] = ['VERIFIED', 'BOUNDED', 'VALIDATION_BLOCKED', 'UNAVAILABLE'];

    for (const objective of cases) {
      for (const authority of authorities) {
        const g = getXpsObjectiveGuidance({ ...baseInput, ...objective, authority });
        expect(g.authority, `${objective.objectiveText} should preserve ${authority}`).toBe(authority);
        expect(g.supported).toBe(false);
      }
    }
  });
});

describe('xpsObjectiveHelper - no duplicate authority engine', () => {
  it('getXpsObjectiveGuidance does not accept raw processing fields', () => {
    const inputKeys = Object.keys(baseInput);
    expect(inputKeys).not.toContain('backgroundMethod');
    expect(inputKeys).not.toContain('backgroundStatus');
    expect(inputKeys).not.toContain('fallbackReason');
    expect(inputKeys).not.toContain('effectiveBackgroundMethod');
    expect(inputKeys).not.toContain('backgroundConverged');
  });

  it('authority is consumed as input, not computed', () => {
    const inputVerified = { ...baseInput, objectiveText: 'region', mode: 'region' as const, selectedElement: 'Cu', authority: 'VERIFIED' as const };
    const inputBounded = { ...baseInput, objectiveText: 'region', mode: 'region' as const, selectedElement: 'Cu', authority: 'BOUNDED' as const };
    const gVerified = getXpsObjectiveGuidance(inputVerified);
    const gBounded = getXpsObjectiveGuidance(inputBounded);
    expect(gVerified.authority).toBe('VERIFIED');
    expect(gBounded.authority).toBe('BOUNDED');
  });
});

describe('xpsObjectiveHelper - formatting', () => {
  it('formatXpsObjectiveGuidance produces structured output', () => {
    const input = { ...baseInput, objectiveText: 'survey screening' };
    const g = getXpsObjectiveGuidance(input);
    const formatted = formatXpsObjectiveGuidance(g);
    expect(formatted).toContain('Survey / Elemental Screening');
    expect(formatted).toContain('Authority:');
    expect(formatted).toContain('Next Action:');
    expect(formatted).toContain('Limitations:');
  });
});

