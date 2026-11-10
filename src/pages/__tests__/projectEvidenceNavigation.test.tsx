import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectEvidenceRegistry, projectEvidenceSourcePath, projectEvidenceProcessingRun } from '../AnalysisWorkspace';
import { QuickExperimentSetup } from '../../components/dashboard/QuickExperimentSetup';
import { setRecordScope } from '../../utils/recordNamespace';
import { ANALYSIS_SESSION_STORAGE_KEY, seedAnalysisSessions, getProjectEvidenceEntries } from '../../data/analysisSessions';

vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
const registry = (project: string) => renderToStaticMarkup(
  <MemoryRouter initialEntries={[`/project/${project}/evidence`]}><Routes>
    <Route path="/project/:projectId/evidence" element={<ProjectEvidenceRegistry />} />
  </Routes></MemoryRouter>,
);
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); setRecordScope(null); localStorage.clear(); });
afterEach(() => { vi.unstubAllEnvs(); setRecordScope(null); });

describe('DG-01 project navigation and association boundaries', () => {
  it('gives every enabled project section a real destination with the same normalized project', () => {
    const html = registry('cufe2o4');
    const nav = html.slice(html.indexOf('<nav aria-label="Project sections"'), html.indexOf('</nav>'));
    expect(nav).toContain('href="/project/cu-fe2o4-spinel"');
    for (const path of ['workspace', 'notebook', 'reports']) {
      expect(nav).toContain(`href="/${path}?project=cu-fe2o4-spinel"`);
    }
    expect(nav).not.toMatch(/href="\/demo\/agent(?:[/?#"])/);
    expect(nav).toContain('aria-current="page"');
    expect(nav).toContain('href="/project/cufe2o4/evidence"');
    expect(nav).not.toContain('<button');
  });
  it('does not substitute seeded project identity for an unknown project', () => {
    const html = registry('unknown-project');
    const nav = html.slice(html.indexOf('<nav aria-label="Project sections"'), html.indexOf('</nav>'));
    expect(html).toContain('Project not found');
    expect(html).toContain('Some sections are unavailable for this project');
    expect(nav).toContain('disabled=""');
    expect(nav).not.toContain('cu-fe2o4-spinel');
    expect(html).toContain('No data sources are listed for this project.');
    expect(html).not.toContain('href="/demo/agent?project=unknown-project"');
    expect(localStorage.length).toBe(0);
  });
  it('opens the exact linked Analysis for a session-only project and declares incompatible sections unavailable', () => {
    const source = JSON.stringify([{ ...structuredClone(seedAnalysisSessions[0]), analysisId: 'dg01-linked', projectId: 'session-only', projectName: 'Local specimen project' }]);
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, source);
    const html = registry('session-only');
    const nav = html.slice(html.indexOf('<nav aria-label="Project sections"'), html.indexOf('</nav>'));
    expect(html).toContain('Local specimen project');
    expect(nav).toContain('href="/analysis/session/dg01-linked"');
    expect(nav).toContain('Overview (unavailable)');
    expect(nav).not.toContain('cu-fe2o4-spinel');
    expect(localStorage.getItem(ANALYSIS_SESSION_STORAGE_KEY)).toBe(source);
  });
  it('declares Standalone unavailable before continuation or any record creation', () => {
    const html = renderToStaticMarkup(<QuickExperimentSetup open onClose={() => {}} onContinue={() => { throw new Error('Unexpected continuation'); }} />);
    expect(html).toContain('Experiments need a project. Standalone is unavailable.');
    expect(html).toMatch(/disabled=""[^>]*>Continue/);
    expect(localStorage.length).toBe(0);
  });
  it('disables row and linked-session destinations when the source catalog is empty', () => {
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, '[]');
    const html = registry('nife2o4');
    expect(html).toContain('Some analyses aren&#x27;t available for this project');
    expect(html).not.toContain('href="/analysis/session/ANL-2024-000126');
    expect(html).toContain('Open analysis (unavailable)');
    // A genuine bundled source remains reachable independently of the removed session.
    expect(html).toContain('href="/workspace/xrd?project=nife2o4"');
    expect(localStorage.getItem(ANALYSIS_SESSION_STORAGE_KEY)).toBe('[]');
  });
  it.each(['foreign-project', undefined])('rejects a present source owned by %s rather than the displayed Project', projectId => {
    const sessions = seedAnalysisSessions.map(session => session.analysisId === 'ANL-2024-000126' ? { ...session, projectId } : session);
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, JSON.stringify(sessions));
    expect(registry('nife2o4')).not.toContain('href="/analysis/session/ANL-2024-000126');
  });
  it('resolves exact source identity, Project and technique without redirecting to another source', () => {
    const entry = getProjectEvidenceEntries('nife2o4').find(item => item.sourceAnalysisId === 'ANL-2024-000126')!;
    expect(projectEvidenceSourcePath(entry, 'nife2o4', seedAnalysisSessions)).toBe('/analysis/session/ANL-2024-000126');
    expect(projectEvidenceSourcePath(entry, 'cofe2o4', seedAnalysisSessions)).toBeNull();
    expect(projectEvidenceSourcePath(entry, 'nife2o4', [])).toBeNull();
    expect(projectEvidenceSourcePath({ ...entry, technique: 'xrd' }, 'nife2o4', seedAnalysisSessions)).toBeNull();
    expect(projectEvidenceSourcePath(undefined, 'nife2o4', seedAnalysisSessions)).toBeNull();
  });
  it('retains literal project and original file names with provenance under Details', () => {
    const session = { ...structuredClone(seedAnalysisSessions[0]), analysisId: 'literal-source', projectId: 'literal-project', projectName: 'NiFe2O4 and α-Fe₂O₃', fileName: 'NiFe2O4__α_01.csv' };
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, JSON.stringify([session]));
    const html = registry('literal-project');
    expect(html).toContain('NiFe2O4 and α-Fe₂O₃');
    expect(html).toContain('NiFe2O4__α_01.csv');
    expect(html).not.toContain('NiFe₂O₄');
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="source-details-/);
    // Provenance is disclosed on demand, not an oversized cell in every row.
    expect(html).not.toContain('Analysis ID');
    expect(html).toContain('href="/analysis/session/literal-source"');
  });
  it('does not equate a saved session or seeded features with a persisted processing result', () => {
    const entry = getProjectEvidenceEntries('cufe2o4-sba15').find(item => item.sourceAnalysisId === seedAnalysisSessions[0].analysisId)!;
    expect(projectEvidenceProcessingRun(entry, seedAnalysisSessions, [])).toBeNull();
    const html = registry('cufe2o4-sba15');
    expect(html).toContain('Source saved');
    expect(html).toContain('Result not verified');
    expect(html).toContain('Demo example');
    expect(html).not.toContain('Linked analysis');
    expect(html).not.toContain('View evidence</a>');
    expect(html).not.toContain('Send to agent');
    expect(html).not.toContain('Export options');
  });
  it('shows only an explicitly linked matching processing run, never a run from another source or Project', () => {
    const session = { ...structuredClone(seedAnalysisSessions[0]), uploadedRunId: 'dataset-a', processingLog: ['[processing-run] run-a'] };
    const entry = getProjectEvidenceEntries(session.projectId).find(item => item.sourceAnalysisId === session.analysisId)!;
    const run = { id: 'run-a', datasetId: 'dataset-a', projectId: session.projectId!, technique: 'XRD' as const, timestamp: 'synthetic', parameters: {}, outputData: [], detectedFeatures: [], evidence: [], log: [] };
    expect(projectEvidenceProcessingRun(entry, [session], [run])).toBe(run);
    for (const wrong of [{ ...run, datasetId: 'other' }, { ...run, projectId: 'other' }, { ...run, technique: 'XPS' as const }, { ...run, id: 'other' }]) {
      expect(projectEvidenceProcessingRun(entry, [session], [wrong])).toBeNull();
    }
    expect(projectEvidenceProcessingRun(entry, [{ ...session, projectId: 'other' }], [run])).toBeNull();
  });
  it('keeps unreadable persistence visible and does not repair it while presenting the registry', () => {
    localStorage.setItem('difaryx-demo-processing-runs', 'unreadable');
    expect(registry('cufe2o4-sba15')).toContain('Saved processing records are unavailable');
    expect(localStorage.getItem('difaryx-demo-processing-runs')).toBe('unreadable');
  });

});
