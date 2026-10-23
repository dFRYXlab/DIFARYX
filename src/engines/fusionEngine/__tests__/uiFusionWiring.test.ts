import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCrossTechConsistency } from '../../../pages/MultiTechWorkspace';

test('legacy consistency helper fails closed without source-bound Results', () => {
  const mockClaim = {
    id: 'spinel-ferrite',
    title: 'Spinel ferrite structure',
    description: 'Fe3O4 spinel ferrite',
    linkedEvidenceIds: [],
    interpretation: 'Fe3O4 spinel ferrite',
  };

  const output = generateCrossTechConsistency(mockClaim, []);
  
  // Narrative evidence has no exact Result lineage and must not trigger Demo processors.
  assert.notEqual(
    output,
    'Raman vibrational symmetry and XRD long-range order independently converge on cubic spinel structure. FTIR metal-oxygen band provides additional support. No contradictions observed across techniques.',
    'Must not return legacy static consistency string'
  );

  assert.ok(
    output.includes('No source-bound phase matches') && output.includes('not scientific validation'),
    `Output must expose the missing source contract, got: ${output}`
  );
});
