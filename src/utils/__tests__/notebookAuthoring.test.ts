import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { getDataset, type ProcessingRun } from '../../data/demoProjects';
import { createNotebookEntryFromTechniqueRun, getNotebookEntry, saveNotebookEntry } from '../../data/workflowPipeline';
import { beginNotebookAuthoring, researcherObservations, saveNotebookAuthoring } from '../notebookAuthoring';
import { buildTechniqueRunReportSections } from '../../pages/ReportBuilder';

// Isolated in-memory contract records only. No processing runner or browser fixtures.
const run: ProcessingRun = { id: 'authoring-contract', projectId: 'cufe2o4-sba15', datasetId: 'cufe2o4-sba15-xps-demo', technique: 'XPS',
  timestamp: '2026-10-14T12:00:00.000Z', parameters: { backgroundMethod: 'Linear' }, outputData: [{ x: 931.8, y: 49.21 }],
  detectedFeatures: [{ position: 931.8, intensity: 49.21, fwhm: 8.02, label: 'Recorded candidate' }], evidence: [], log: [] };
const key = 'difaryx-demo-processing-runs';
const storage = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => { const name = localStorage.key(i)!; return [name, localStorage.getItem(name)]; }));
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); localStorage.clear(); localStorage.setItem(key, JSON.stringify([run])); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('Explicit Notebook authoring on an exact saved run', () => {
  it('creates only an in-memory draft at actual authoring time, with no invented session/version/notes', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-15T07:00:00Z'));
    const before = storage(); const draft = beginNotebookAuthoring(run, null);
    expect(storage()).toEqual(before); expect(draft.entry.createdAt).toBe('2026-10-15T07:00:00.000Z');
    expect(draft.entry.createdAt).not.toBe(run.timestamp); expect(draft.entry.sourceLabel).toContain('Not available');
    expect(draft.entry.processingAlgorithmVersion).toBeUndefined(); expect(researcherObservations(draft.entry)).toBe('');
  });
  it('saves exact researcher text, verifies readback, and reopens without rewriting scientific records', () => {
    const science = localStorage.getItem(key); const original = JSON.stringify(run); const draft = beginNotebookAuthoring(run, null);
    const notes = 'TEST ONLY: interface check; no scientific claim.\n  Exact spacing preserved.  ';
    const saved = saveNotebookAuthoring(draft, notes);
    expect(getNotebookEntry(saved.id)).toEqual(saved); expect(researcherObservations(saved)).toBe(notes);
    const writes = vi.spyOn(localStorage, 'setItem');
    const reopened = beginNotebookAuthoring(run, saved);
    expect(reopened.entry).toEqual(saved); expect(writes).not.toHaveBeenCalled();
    expect(JSON.stringify(run)).toBe(original); expect(localStorage.getItem(key)).toBe(science);
    expect(Object.keys(storage()).sort()).toEqual([key, 'difaryx-workflow-notebook-entries'].sort());
  });
  it('discarding a new or existing draft does not save notes and saved report ignores unsaved edits', () => {
    beginNotebookAuthoring(run, null); expect(getNotebookEntry('notebook-run-authoring-contract')).toBeNull();
    const saved = saveNotebookAuthoring(beginNotebookAuthoring(run, null), 'TEST ONLY: saved interface check.');
    const before = storage(); const draft = beginNotebookAuthoring(run, saved);
    const unsaved = 'UNSAVED: must not be reported';
    expect(researcherObservations(draft.entry)).not.toBe(unsaved);
    const sections = buildTechniqueRunReportSections(run, getDataset(run.datasetId), null, getNotebookEntry(saved.id)!);
    const text = sections.flatMap(section => section.lines).join('\n');
    expect(text).toContain('TEST ONLY: saved interface check.'); expect(text).not.toContain(unsaved);
    expect(sections.find(section => section.heading === 'Saved researcher observations (unvalidated)')?.lines).toEqual(['TEST ONLY: saved interface check.']);
    expect(text).toContain('931.8 eV'); expect(text).toContain('FWHM 8.02 eV');
    expect(text).toContain(`Notebook authoring timestamp: ${saved.createdAt}`); expect(text).toContain(`Processing timestamp: ${run.timestamp}`);
    expect(storage()).toEqual(before);
  });
  it.each(['denied', 'unacknowledged'])('does not acknowledge a %s save or lose the draft', failure => {
    const draft = beginNotebookAuthoring(run, null); const original = JSON.stringify(draft);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { if (failure === 'denied') throw new Error('quota'); });
    expect(() => saveNotebookAuthoring(draft, 'TEST ONLY')).toThrow();
    expect(JSON.stringify(draft)).toBe(original); expect(getNotebookEntry(draft.entry.id)).toBeNull();
  });
  it('rejects changed or deleted sources before any notebook write', () => {
    const draft = beginNotebookAuthoring(run, null);
    localStorage.setItem(key, JSON.stringify([{ ...run, datasetId: 'different' }]));
    expect(() => saveNotebookAuthoring(draft, 'TEST ONLY')).toThrow('changed');
    localStorage.setItem(key, '[]'); expect(() => saveNotebookAuthoring(draft, 'TEST ONLY')).toThrow('unavailable');
    expect(getNotebookEntry(draft.entry.id)).toBeNull();
  });
  it('rejects cross-project/run/dataset or session attachment without writes', () => {
    const entry = createNotebookEntryFromTechniqueRun(run, null, 'Contract check'); const before = storage();
    for (const wrong of [{ ...entry, projectId: 'cofe2o4' }, { ...entry, processingResultId: 'other' }]) {
      expect(() => beginNotebookAuthoring(run, wrong)).toThrow('do not match');
    }
    expect(() => beginNotebookAuthoring({ ...run, datasetId: 'cofe2o4-xps-demo' }, null)).toThrow('do not match');
    expect(() => beginNotebookAuthoring(run, null, { projectId: 'other' } as any)).toThrow('session');
    expect(storage()).toEqual(before);
  });
  it('preserves externally changed authored notes and rejects stale saves', () => {
    const saved = saveNotebookAuthoring(beginNotebookAuthoring(run, null), 'Original');
    const draft = beginNotebookAuthoring(run, saved);
    const external = { ...saved, title: 'Externally changed' }; saveNotebookEntry(external);
    expect(() => saveNotebookAuthoring(draft, 'Stale')).toThrow('another view'); expect(getNotebookEntry(saved.id)).toEqual(external);
  });
  it('cannot borrow a session algorithm version when the run has none', () => {
    const entry = createNotebookEntryFromTechniqueRun(run, { fileName: 'recorded.xy', analysisId: 'session', processingAlgorithmVersion: 'other-version' } as any, 'Contract check');
    expect(entry.processingAlgorithmVersion).toBeUndefined();
  });
  it('preserves source arrays, evidence and unrelated entries across an explicit save', () => {
    const datasetBefore = JSON.stringify(getDataset(run.datasetId));
    const otherRun = { ...run, id: 'unrelated-source', projectId: 'cofe2o4', datasetId: 'cofe2o4-xps-demo' };
    localStorage.setItem(key, JSON.stringify([run, otherRun]));
    const otherEntry = createNotebookEntryFromTechniqueRun(otherRun, null, 'Contract check');
    saveNotebookEntry(otherEntry);
    const scienceBefore = localStorage.getItem(key);
    saveNotebookAuthoring(beginNotebookAuthoring(run, null), 'TEST ONLY');
    expect(localStorage.getItem(key)).toBe(scienceBefore); expect(getNotebookEntry(otherEntry.id)).toEqual(otherEntry);
    expect(JSON.stringify(getDataset(run.datasetId))).toBe(datasetBefore);
  });
});
