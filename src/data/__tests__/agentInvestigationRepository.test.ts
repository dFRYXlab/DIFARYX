import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { XRD_DEMO_DATASETS } from '../xrdDemoDatasets';
import type { DemoDataset } from '../demoProjects';
import { executeAgentInvestigation } from '../../services/agentOrchestrator';
import { createCanonicalRunBinding, type CanonicalRunBinding } from '../../components/agent-demo/agentRunFoundation';
import { buildInvestigationMap, decisionVerdict } from '../../components/agent-demo/investigationModel';
import {
  AGENT_INVESTIGATION_STORAGE_KEY,
  getCanonicalAgentInvestigation,
  listCanonicalAgentInvestigations,
  listLegacyAgentRunSummaries,
  resolveAgentProjectLabel,
  saveCanonicalAgentInvestigation,
} from '../agentInvestigationRepository';
import {
  createAgentInvestigationNotebookEntry,
  getAgentInvestigationBacklink,
  getAgentInvestigationReportSections,
  saveAgentInvestigationNotebookEntry,
} from '../agentInvestigationHandoffs';
import { saveRun } from '../runModel';

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

async function createBinding(index: number): Promise<CanonicalRunBinding> {
  const data = XRD_DEMO_DATASETS[index];
  const objective = index === 1
    ? 'Investigate unexplained residual peaks and check for hematite impurity.'
    : 'Identify the primary crystalline phase.';
  const session = await executeAgentInvestigation(objective, {
    datasetId: data.id,
    sampleName: data.sampleName,
    sourceLabel: data.fileName,
    dataPoints: data.dataPoints,
  });
  const dataset = {
    ...data,
    projectId: 'test-project',
    technique: 'XRD',
    xLabel: '2θ (°)',
    yLabel: 'Intensity (a.u.)',
    detectedFeatures: [],
  } as unknown as DemoDataset;
  return createCanonicalRunBinding(session, {
    projectId: 'test-project',
    sampleIdentity: data.sampleName,
    objective,
    datasetId: data.id,
    sourceLabel: data.fileName,
    technique: 'XRD',
  }, dataset);
}

describe('canonical Agent investigation persistence', () => {
  let storage: MemoryStorage;
  let scenarios: CanonicalRunBinding[];

  beforeAll(async () => {
    scenarios = await Promise.all([0, 1, 2].map(createBinding));
  });

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    if (typeof window === 'undefined') vi.stubGlobal('window', { localStorage: storage });
    else Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  });

  it.each([0, 1, 2])('round-trips scenario %i without changing its scientific record or exact source', (index) => {
    const original = scenarios[index];
    const saved = saveCanonicalAgentInvestigation(original, 'Test project', storage);
    const reopened = getCanonicalAgentInvestigation(saved.investigationId, storage);
    expect(reopened?.binding).toEqual(original);
    expect(reopened?.datasetId).toBe(original.source.datasetId);
    expect(reopened?.sourceLabel).toBe(original.source.sourceLabel);
    expect(reopened?.binding.source.dataPoints).toEqual(original.source.dataPoints);
    expect(reopened?.authority).toBe('BOUNDED');
    expect(reopened?.binding.session.executionState).toBe('COMPLETED');
  });

  it('preserves the same canonical Linked Investigation Map relationships after reload', () => {
    const original = scenarios[1];
    const saved = saveCanonicalAgentInvestigation(original, 'Test project', storage);
    const reopened = getCanonicalAgentInvestigation(saved.investigationId, storage)!;
    expect(buildInvestigationMap(reopened.binding.session)).toEqual(buildInvestigationMap(original.session));
  });

  it('is idempotent for the same run ID and rejects a conflicting immutable overwrite', () => {
    const first = saveCanonicalAgentInvestigation(scenarios[0], 'Test project', storage);
    const second = saveCanonicalAgentInvestigation(scenarios[0], 'Test project', storage);
    expect(second).toEqual(first);
    expect(listCanonicalAgentInvestigations(storage)).toHaveLength(1);

    const conflicting = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
    conflicting.session.decision.verdict = 'Changed after save';
    expect(() => saveCanonicalAgentInvestigation(conflicting, 'Test project', storage)).toThrow(/immutable run ID/i);
  });

  it('returns defensive copies so later draft or caller mutations cannot alter the stored investigation', () => {
    const saved = saveCanonicalAgentInvestigation(scenarios[0], 'Test project', storage);
    saved.binding.submitted.objective = 'Changed draft objective';
    saved.binding.source.dataPoints[0].y = -1;
    const reopened = getCanonicalAgentInvestigation(saved.investigationId, storage)!;
    expect(reopened.binding.submitted.objective).toBe(scenarios[0].submitted.objective);
    expect(reopened.binding.source.dataPoints[0]).toEqual(scenarios[0].source.dataPoints[0]);
  });

  it('creates a stable History lookup identity and reopen route', () => {
    const saved = saveCanonicalAgentInvestigation(scenarios[0], 'Test project', storage);
    const listed = listCanonicalAgentInvestigations(storage);
    expect(listed[0].investigationId).toBe(saved.investigationId);
    expect(listed[0].sourceInvestigationRoute).toContain(`investigation=${encodeURIComponent(saved.investigationId)}`);
    expect(listed[0].sourceInvestigationRoute).toContain('project=test-project');
  });

  it('keeps an unassigned project visibly unassigned through save, History, Notebook, and Report projections', () => {
    const unassigned = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
    unassigned.session.runId = 'run-unassigned-project';
    unassigned.submitted.projectId = '';
    const saved = saveCanonicalAgentInvestigation(unassigned, 'CuFe2O4 Spinel', storage);
    expect(saved.projectId).toBe('');
    expect(saved.projectLabel).toBe('No project');
    expect(saved.binding.submitted.projectId).toBe('');
    expect(saved.datasetId).toBe(unassigned.source.datasetId);
    expect(listCanonicalAgentInvestigations(storage)[0].projectLabel).toBe('No project');
    expect(getCanonicalAgentInvestigation(saved.investigationId, storage)?.projectLabel).toBe('No project');
    const entry = createAgentInvestigationNotebookEntry(saved);
    const sourceLines = entry.sections.find(section => section.heading === 'Source')?.lines ?? [];
    expect(sourceLines).toContain('Project context: No project');
    expect(sourceLines.join('\n')).not.toContain('CuFe2O4 Spinel');
    expect(getAgentInvestigationReportSections(entry)?.find(section => section.heading === 'Source')?.lines).toContain('Project context: No project');
  });

  it('preserves a selected real project ID and its human-readable project label', () => {
    const saved = saveCanonicalAgentInvestigation(scenarios[0], 'Named scientific project', storage);
    expect(saved.projectId).toBe('test-project');
    expect(saved.projectLabel).toBe('Named scientific project');
    expect(resolveAgentProjectLabel(saved.projectId, saved.projectLabel)).toBe('Named scientific project');
  });

  it('repairs a stale display label on read without changing an empty canonical project ID', () => {
    const unassigned = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
    unassigned.session.runId = 'run-stale-project-label';
    unassigned.submitted.projectId = '';
    saveCanonicalAgentInvestigation(unassigned, 'No project', storage);
    const stored = JSON.parse(storage.getItem(AGENT_INVESTIGATION_STORAGE_KEY)!) as Array<{ projectId: string; projectLabel: string }>;
    stored[0].projectLabel = 'CuFe2O4 Spinel';
    storage.setItem(AGENT_INVESTIGATION_STORAGE_KEY, JSON.stringify(stored));
    const reopened = getCanonicalAgentInvestigation(unassigned.session.runId, storage)!;
    expect(reopened.projectId).toBe('');
    expect(reopened.projectLabel).toBe('No project');
    expect(reopened.binding.submitted.projectId).toBe('');
  });

  it('creates an idempotent Notebook handoff with canonical content and a stable backlink', () => {
    const saved = saveCanonicalAgentInvestigation(scenarios[1], 'Test project', storage);
    const first = saveAgentInvestigationNotebookEntry(saved);
    const second = saveAgentInvestigationNotebookEntry(saved);
    expect(second.id).toBe(first.id);
    expect(getAgentInvestigationBacklink(first)).toBe(saved.sourceInvestigationRoute);
    expect(first.sections.find((section) => section.heading === 'Objective')?.lines).toEqual([
      saved.binding.session.objective.rawInput,
      `Objective type: ${saved.binding.session.objective.interpretedType}`,
    ]);
    expect(first.sections.find((section) => section.heading === 'Decision')?.lines).toContain(decisionVerdict(saved.binding.session));
    expect(first.sections.find((section) => section.heading === 'Validation Boundary')?.lines.join('\n')).toContain(saved.binding.session.validationGaps[0].gapId);
    expect(JSON.parse(storage.getItem('difaryx-workflow-notebook-entries') ?? '[]')).toHaveLength(1);
  });

  it('projects a Report handoff only from the canonical Agent-linked notebook sections', () => {
    const saved = saveCanonicalAgentInvestigation(scenarios[1], 'Test project', storage);
    const entry = createAgentInvestigationNotebookEntry(saved);
    const sections = getAgentInvestigationReportSections(entry);
    expect(sections).toEqual(entry.sections);
    expect(sections?.find((section) => section.heading === 'Scientific Claims')?.lines).toEqual(
      saved.binding.session.claims.map((claim) => `${claim.claimId} [${claim.claimLevel}]: ${claim.statement} Supporting evidence: ${claim.supportingEvidenceIds.join(', ')}`),
    );
    expect(sections?.find((section) => section.heading === 'Objective')?.lines).toContain('Objective type: UNEXPLAINED_PEAK_INVESTIGATION');
    expect(getAgentInvestigationBacklink(entry)).toBe(saved.sourceInvestigationRoute);
  });

  it('keeps legacy lossy runs distinguishable from canonical investigations', () => {
    saveRun({
      id: 'legacy-run', projectId: 'test-project', createdAt: '2026-01-01T00:00:00.000Z', mission: 'Legacy summary',
      outputs: { phase: 'Summary only', confidence: 0, confidenceLabel: 'Legacy', evidence: [], interpretation: '', caveats: [], recommendations: [], selectedDatasets: ['XRD'] },
    });
    expect(listLegacyAgentRunSummaries()).toContainEqual(expect.objectContaining({ recordKind: 'legacy_agent_summary', runId: 'legacy-run' }));
    expect(getCanonicalAgentInvestigation('legacy-run', storage)).toBeNull();
  });

  it('does not report a saved record when durable storage fails', () => {
    const failingStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('Quota exceeded'); },
    };
    expect(() => saveCanonicalAgentInvestigation(scenarios[0], 'Test project', failingStorage)).toThrow('Quota exceeded');
    expect(failingStorage.getItem()).toBeNull();
    expect(storage.getItem(AGENT_INVESTIGATION_STORAGE_KEY)).toBeNull();
  });

  describe('multi-technique and generalized investigation persistence', () => {
    it('rejects XPS persistence under the approved in-memory-only amendment', () => {
      const xpsBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      xpsBinding.session.runId = 'run-xps-valid-1';
      xpsBinding.submitted.technique = 'XPS';
      xpsBinding.source.technique = 'XPS';
      xpsBinding.session.evidence.forEach((e) => { e.technique = 'XPS' as any; });

      expect(() => saveCanonicalAgentInvestigation(xpsBinding, 'Test project', storage)).toThrow('in-memory only');
      expect(storage.getItem(AGENT_INVESTIGATION_STORAGE_KEY)).toBeNull();
    });

    it('rejects FTIR persistence under the approved in-memory amendment even for legacy normalized casing', () => {
      const ftirBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      ftirBinding.session.runId = 'run-ftir-valid-1';
      ftirBinding.submitted.technique = 'FTIR';
      ftirBinding.source.technique = 'FTIR';
      ftirBinding.session.evidence.forEach((e) => { e.technique = 'FTIR' as any; });

      expect(() => saveCanonicalAgentInvestigation(ftirBinding, 'Test project', storage)).toThrow('in-memory only');
      expect(storage.getItem(AGENT_INVESTIGATION_STORAGE_KEY)).toBeNull();
    });

    it('rejects Raman persistence under the in-memory amendment, including alternate casing', () => {
      const ramanBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      ramanBinding.session.runId = 'run-raman-valid-1';
      ramanBinding.submitted.technique = 'RAMAN'; // test casing normalization to 'Raman'
      ramanBinding.source.technique = 'raman';
      ramanBinding.session.evidence.forEach((e) => { e.technique = 'Raman' as any; });

      expect(() => saveCanonicalAgentInvestigation(ramanBinding, 'Test project', storage)).toThrow('Raman Agent investigations are in-memory only');
    });

    it('persists a MULTI investigation when all evidence bindings and identities are valid', () => {
      const multiBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      multiBinding.session.runId = 'run-multi-valid-1';
      multiBinding.submitted.technique = 'MULTI';
      multiBinding.source.technique = 'XRD';
      multiBinding.session.evidence = [
        {
          evidenceId: 'ev-xrd-1',
          technique: 'XRD' as any,
          evidenceType: 'peak_table',
          data: {
            projectId: multiBinding.submitted.projectId,
            sampleIdentity: multiBinding.submitted.sampleIdentity,
            datasetId: multiBinding.source.datasetId,
          },
        },
        {
          evidenceId: 'ev-xps-1',
          technique: 'XPS' as any,
          evidenceType: 'candidate_match',
          data: {
            projectId: multiBinding.submitted.projectId,
            sampleIdentity: multiBinding.submitted.sampleIdentity,
            datasetId: multiBinding.source.datasetId,
          },
        },
      ];
      multiBinding.session.claims.forEach((claim) => {
        claim.supportingEvidenceIds = ['ev-xrd-1'];
      });

      const saved = saveCanonicalAgentInvestigation(multiBinding, 'Test project', storage);
      expect(saved.technique).toBe('MULTI');
      const retrieved = getCanonicalAgentInvestigation(saved.investigationId, storage);
      expect(retrieved?.technique).toBe('MULTI');
      expect(retrieved?.binding.session.evidence).toHaveLength(2);
    });

    it('rejects a MULTI investigation with empty evidence list', () => {
      const multiBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      multiBinding.session.runId = 'run-multi-empty-ev';
      multiBinding.submitted.technique = 'MULTI';
      multiBinding.source.technique = 'XRD';
      multiBinding.session.evidence = [];

      expect(() => saveCanonicalAgentInvestigation(multiBinding, 'Test project', storage)).toThrow(
        /MULTI investigation must contain at least one evidence item/i,
      );
    });

    it('rejects an investigation when submitted technique does not match source technique', () => {
      const mismatchedBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      mismatchedBinding.session.runId = 'run-mismatch-1';
      mismatchedBinding.submitted.technique = 'XPS';
      mismatchedBinding.source.technique = 'XRD';

      expect(() => saveCanonicalAgentInvestigation(mismatchedBinding, 'Test project', storage)).toThrow(
        /in-memory only/i,
      );
    });

    it('rejects an unsupported technique', () => {
      const invalidBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      invalidBinding.session.runId = 'run-invalid-tech-1';
      invalidBinding.submitted.technique = 'UV-VIS';
      invalidBinding.source.technique = 'UV-VIS';

      expect(() => saveCanonicalAgentInvestigation(invalidBinding, 'Test project', storage)).toThrow(
        /Unsupported investigation technique/i,
      );
    });

    it('rejects a MULTI investigation when an evidence item has a project identity mismatch', () => {
      const multiBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      multiBinding.session.runId = 'run-multi-proj-mismatch';
      multiBinding.submitted.technique = 'MULTI';
      multiBinding.session.evidence = [
        {
          evidenceId: 'ev-foreign-1',
          technique: 'FTIR' as any,
          evidenceType: 'peak_table',
          data: {
            projectId: 'foreign-project-id',
            sampleIdentity: multiBinding.submitted.sampleIdentity,
            datasetId: multiBinding.source.datasetId,
          },
        },
      ];
      multiBinding.session.claims.forEach((claim) => {
        claim.supportingEvidenceIds = ['ev-foreign-1'];
      });

      expect(() => saveCanonicalAgentInvestigation(multiBinding, 'Test project', storage)).toThrow(
        /project identity mismatch/i,
      );
    });

    it('rejects a MULTI investigation when an evidence item has an unsupported technique', () => {
      const multiBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      multiBinding.session.runId = 'run-multi-bad-item-tech';
      multiBinding.submitted.technique = 'MULTI';
      multiBinding.session.evidence = [
        {
          evidenceId: 'ev-bad-tech',
          technique: 'UNKNOWN_TECHNIQUE' as any,
          evidenceType: 'peak_table',
          data: {
            projectId: multiBinding.submitted.projectId,
            sampleIdentity: multiBinding.submitted.sampleIdentity,
            datasetId: multiBinding.source.datasetId,
          },
        },
      ];
      multiBinding.session.claims.forEach((claim) => {
        claim.supportingEvidenceIds = ['ev-bad-tech'];
      });

      expect(() => saveCanonicalAgentInvestigation(multiBinding, 'Test project', storage)).toThrow(
        /Unsupported investigation technique/i,
      );
    });

    it('rejects a claim referencing an orphaned evidence ID', () => {
      const orphanBinding = JSON.parse(JSON.stringify(scenarios[0])) as CanonicalRunBinding;
      orphanBinding.session.runId = 'run-orphan-evidence';
      orphanBinding.session.claims[0].supportingEvidenceIds = ['non-existent-evidence-id'];

      expect(() => saveCanonicalAgentInvestigation(orphanBinding, 'Test project', storage)).toThrow(
        /invalid evidence relationship/i,
      );
    });
  });

});
