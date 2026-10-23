import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import HistoryPage, { filterProcessingHistory } from '../History';
import NotebookLab from '../NotebookLab';
import ReportBuilder, { buildTechniqueRunReportSections } from '../ReportBuilder';
import { getDataset, getProcessingRuns, type ProcessingRun } from '../../data/demoProjects';
import { getAnalysisSession, saveAnalysisSession } from '../../data/analysisSessions';
import { createNotebookEntryFromTechniqueRun, getNotebookEntry, saveNotebookEntry } from '../../data/workflowPipeline';
import { resolveDemoWorkflowContext } from '../../utils/demoWorkflowContext';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: any) => <main>{children}</main> }));
vi.mock('../../context/XrdWorkflowRuntimeContext', () => ({ useXrdWorkflowRuntime: () => ({ isValidated7E4: false, currentEvidence: null }) }));
vi.mock('../../hooks/useX7UniversalHook', () => ({ useX7UniversalHook: () => ({ gmailConnected: false }) }));

// Contract doubles live only in Vitest's in-memory Storage. No runner, API or real browser is used.
const run: ProcessingRun = {
  id: 'continuity-run', projectId: 'cufe2o4-sba15', datasetId: 'xps-cufe2o4-sba15-demo', technique: 'XPS',
  timestamp: '2026-10-14T12:00:00.000Z', parameters: { backgroundMethod: 'Linear' },
  outputData: [{ x: 931.8, y: 49.21 }], detectedFeatures: [{ position: 931.8, intensity: 49.21, fwhm: 8.02, label: 'Recorded candidate' }],
  evidence: [], log: ['Previously saved processing output'], processingAlgorithmVersion: 'xps-processing-v3',
};
const params = (extra = '') => new URLSearchParams(`project=${run.projectId}&mode=demo&run=${run.id}${extra}`);
const render = (page: React.ReactNode, path: string) => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>);
function catalog() { localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([run])); }
function entry() {
  const session = { ...getAnalysisSession('ANL-2024-000126')!, analysisId: 'continuity-session', projectId: run.projectId,
    fileName: getDataset(run.datasetId)!.fileName, technique: 'xps' as const, processingLog: [`[processing-run] ${run.id}`] };
  const notebook = createNotebookEntryFromTechniqueRun(run, session, 'Source-linked test context');
  return { notebook, session };
}
function storageContents() { return Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => {
  const key = localStorage.key(i)!; return [key, localStorage.getItem(key)];
})); }
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Existing History → Notebook → Report contracts', () => {
  it('separates stored runs from sample events and carries exact source/run identity', () => {
    catalog(); const before = storageContents();
    const html = render(<HistoryPage/>, `/history?mode=demo&project=${run.projectId}`);
    expect(html).toContain('Saved processing results'); expect(html).toContain('Preloaded sample timeline');
    expect(html).toContain(`run=${run.id}`); expect(html).toContain(`dataset=${run.datasetId}`);
    expect(html).toContain('Inspect notebook eligibility'); expect(html).not.toContain('Open report preview');
    expect(storageContents()).toEqual(before);
  });
  it('filters project, technique, dataset and type without changing catalog order or identity', () => {
    const other = { ...run, id: 'other', projectId: 'cofe2o4', datasetId: 'other-source', technique: 'Raman' as const,
      timestamp: '2026-10-15T12:00:00Z' };
    const source = [run, other]; const empty = { project: '', technique: '', dataset: '', eventType: '' };
    expect(filterProcessingHistory(source, empty)).toEqual([other, run]); expect(source).toEqual([run, other]);
    for (const filters of [{ project: run.projectId }, { technique: 'xps' }, { dataset: run.datasetId }]) {
      expect(filterProcessingHistory(source, { ...empty, ...filters })).toEqual([run]);
    }
    expect(filterProcessingHistory(source, { ...empty, eventType: 'agent_run' })).toEqual([]);
    expect(filterProcessingHistory(source, { ...empty, project: 'missing' })).toEqual([]);
  });
  it('shows unavailable sources without offering an exact result from a different dataset', () => {
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([{ ...run, datasetId: 'removed-source' }]));
    const html = render(<HistoryPage/>, '/history?mode=demo');
    expect(html).toContain('Source dataset unavailable or mismatched'); expect(html).not.toContain('Open exact result');
  });
  it('reports a corrupt history catalog without overwriting it or treating it as empty', () => {
    localStorage.setItem('difaryx-demo-processing-runs', '{broken'); const before = storageContents();
    const html = render(<HistoryPage/>, '/history?mode=demo');
    expect(html).toContain('Saved processing history could not be read'); expect(storageContents()).toEqual(before);
    expect(() => getProcessingRuns(undefined, { strict: true })).toThrow();
  });
  it('opens no scientific report from a non-array notebook catalog and preserves its bytes', () => {
    catalog(); localStorage.setItem('difaryx-workflow-notebook-entries', '{"invalid":"catalog"}');
    const before = storageContents();
    expect(render(<HistoryPage/>, '/history?mode=demo')).toContain(run.id);
    const html = render(<ReportBuilder/>, `/reports?mode=demo&project=${run.projectId}&entry=missing`);
    expect(html).toContain('Scientific record unavailable'); expect(html).not.toContain('Export PDF');
    expect(storageContents()).toEqual(before);
  });
  it('offers explicit authoring without creating an entry or report merely by rendering', () => {
    catalog(); const before = storageContents();
    const notebook = render(<NotebookLab/>, `/notebook?${params()}`);
    const report = render(<ReportBuilder/>, `/reports?${params()}`);
    expect(notebook).toContain('No authored notebook entry'); expect(notebook).toContain('Add to Notebook'); expect(notebook).toContain('Saving processing output does not create a notebook entry');
    expect(report).toContain('No linked notebook entry for this report'); expect(report).not.toContain('Export PDF');
    expect(storageContents()).toEqual(before); expect(getNotebookEntry(`notebook-run-${run.id}`)).toBeNull();
  });
  it.each(['run=missing', 'entry=missing', `run=${run.id}&dataset=other-source`, `run=${run.id}&analysis=ANL-2024-000126`])('rejects unavailable or wrong-source selection: %s', selection => {
    catalog(); const query = new URLSearchParams(`project=${run.projectId}&${selection}`); const before = storageContents();
    expect(resolveDemoWorkflowContext(query).error).toBeTruthy();
    const html = render(<ReportBuilder/>, `/reports?mode=demo&${query}`);
    expect(html).toContain('Scientific record unavailable'); expect(html).not.toContain('Export PDF');
    expect(storageContents()).toEqual(before);
  });
  it('does not replace a mismatched project with the default Demo project', () => {
    catalog(); const { notebook } = entry(); saveNotebookEntry(notebook);
    for (const page of [<NotebookLab/>, <ReportBuilder/>]) {
      const html = render(page, `/notebook?mode=demo&project=cofe2o4&entry=${notebook.id}`);
      expect(html).toContain('does not belong to the selected project'); expect(html).not.toContain('Export PDF');
    }
  });
  it('does not substitute another saved entry when an explicitly requested entry is missing', () => {
    catalog(); saveNotebookEntry(entry().notebook);
    expect(resolveDemoWorkflowContext(new URLSearchParams(`project=${run.projectId}&entry=removed`)).error).toContain('unavailable');
  });
  it('rejects notebook entries whose scientific source was removed even when no run is in the URL', () => {
    const { notebook } = entry(); saveNotebookEntry(notebook);
    expect(resolveDemoWorkflowContext(new URLSearchParams(`project=${run.projectId}&entry=${notebook.id}`)).error).toContain('processing record');
  });
  it('keeps Demo processing records out of the User history presentation', () => {
    catalog(); const html = render(<HistoryPage/>, '/history?mode=user');
    expect(html).not.toContain(run.id); expect(html).not.toContain('Preloaded sample timeline');
    expect(html).not.toContain('Saved processing results');
  });
  it('acknowledges no notebook save when storage silently declines the write', () => {
    const { notebook } = entry(); vi.spyOn(localStorage, 'setItem').mockImplementation(() => {});
    expect(() => saveNotebookEntry(notebook)).toThrow('acknowledge');
  });
  it('intersects dataset and technique filters instead of leaking an unrelated run', () => {
    catalog(); const html = render(<HistoryPage/>, `/history?mode=demo&dataset=${run.datasetId}&technique=raman`);
    expect(html).toContain('No saved processing results match'); expect(html).not.toContain(`Run: ${run.id}`);
  });
  it('reopens an existing exact entry by ordinary project navigation without substituting a project-level result', () => {
    catalog(); const { notebook } = entry(); saveNotebookEntry(notebook); const before = storageContents();
    const selected = resolveDemoWorkflowContext(new URLSearchParams(`project=${run.projectId}`));
    expect(selected.entry?.id).toBe(notebook.id); expect(selected.run?.id).toBe(run.id);
    const html = render(<ReportBuilder/>, `/reports?mode=demo&project=${run.projectId}`);
    expect(html).toContain('<table'); expect(html).toContain('Position (eV)');
    expect(html).toContain('931.80'); expect(html).toContain('49.21'); expect(html).toContain(run.id);
    expect(html).toContain('Scientific validation: not established'); expect(html).not.toContain('Technique: XRD');
    const notebookHtml = render(<NotebookLab/>, `/notebook?mode=demo&project=${run.projectId}&entry=${notebook.id}`);
    expect(notebookHtml).toContain(notebook.title);
    expect(notebookHtml).toContain('Scientific validation not established');
    expect(notebookHtml).not.toContain('XPS evidence recorded with validation limitations preserved');
    expect(storageContents()).toEqual(before);
  });
  it('matches sessions through the recorded run log and source, not technique alone', () => {
    catalog(); const { session } = entry(); saveAnalysisSession(session);
    expect(resolveDemoWorkflowContext(params(`&analysis=${session.analysisId}`)).error).toBeNull();
    saveAnalysisSession({ ...session, processingLog: ['Another run'] });
    expect(resolveDemoWorkflowContext(params(`&analysis=${session.analysisId}`)).error).toContain('not linked');
  });
  it('saves/reloads the exact notebook record without changing scientific records or validation', () => {
    catalog(); const { notebook } = entry(); const science = localStorage.getItem('difaryx-demo-processing-runs');
    saveNotebookEntry(notebook);
    expect(getNotebookEntry(notebook.id)).toEqual(notebook);
    expect(localStorage.getItem('difaryx-demo-processing-runs')).toBe(science);
    expect(localStorage.getItem('difaryx-workflow-processing-results')).toBeNull();
    expect(localStorage.getItem('difaryx-workflow-discussion-refinements')).toBeNull();
    expect(localStorage.getItem('difaryx-approval-ledger:v1')).toBeNull();
  });
  it('fails a denied notebook save and preserves corrupt catalogs instead of acknowledging success', () => {
    const { notebook } = entry();
    localStorage.setItem('difaryx-workflow-notebook-entries', '{broken');
    expect(() => saveNotebookEntry(notebook)).toThrow(); expect(localStorage.getItem('difaryx-workflow-notebook-entries')).toBe('{broken');
    localStorage.removeItem('difaryx-workflow-notebook-entries');
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => saveNotebookEntry(notebook)).toThrow('quota');
  });
  it('retains exact numerical values/units, parameters and missing-version limitations in report projection', () => {
    const { notebook, session } = entry(); const original = JSON.stringify(run);
    const text = buildTechniqueRunReportSections({ ...run, processingAlgorithmVersion: undefined }, getDataset(run.datasetId), session, notebook)
      .flatMap(section => section.lines).join('\n');
    expect(text).toContain('931.8 eV'); expect(text).toContain('FWHM 8.02 eV'); expect(text).toContain('backgroundMethod: Linear');
    expect(text).toContain('Processing algorithm version: Not recorded'); expect(text).toContain('No evidence objects were recorded');
    expect(JSON.stringify(run)).toBe(original);
  });
  it('prevents sample project summaries becoming reports when no notebook exists', () => {
    const before = storageContents(); const html = render(<ReportBuilder/>, `/reports?mode=demo&project=${run.projectId}`);
    expect(html).toContain('Preloaded project summaries are not a saved scientific report'); expect(html).not.toContain('Export PDF');
    expect(storageContents()).toEqual(before);
  });
  it('retains a truthful empty-measurement state rather than an empty table', () => {
    const { notebook } = entry();
    const sections = buildTechniqueRunReportSections({ ...run, detectedFeatures: [] }, getDataset(run.datasetId), null, notebook);
    const measurements = sections.find(section => section.heading === 'Recorded measurements')!;
    expect(measurements.table).toBeUndefined(); expect(measurements.lines).toEqual(['No numerical features were recorded.']);
  });
});
