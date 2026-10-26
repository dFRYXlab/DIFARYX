import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import MultiTechWorkspace from '../MultiTechWorkspace';
import { getDataset, type ProcessingRun } from '../../data/demoProjects';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('../../components/ui/Graph', () => ({ Graph: ({ externalData, xAxisLabel, yAxisLabel }: any) => <div
  data-series={JSON.stringify(externalData)} data-x-axis={xAxisLabel} data-y-axis={yAxisLabel} /> }));

const dataset = getDataset('cufe2o4-sba15-xps-demo')!;
const saved: ProcessingRun = { id: 'saved-xps', datasetId: dataset.id, projectId: dataset.projectId, technique: 'XPS',
  timestamp: '2026-10-15T01:47:22.381Z', processingAlgorithmVersion: 'xps-processing-v3', parameters: { regionSelection: 'Survey' },
  outputData: [{ x: 931.8, y: 49.21 }], detectedFeatures: [{ label: 'Recorded feature', position: 931.8, intensity: 49.21 }],
  evidence: [{ id: 'recorded-evidence', datasetId: dataset.id, technique: 'XPS', claim: 'Recorded observation', evidenceRole: 'primary',
    support: 'Observed source feature', limitations: 'Surface-specific oxidation state and elemental evidence' }], log: [] };
const render = (query = '') => renderToStaticMarkup(<MemoryRouter initialEntries={[`/workspace/multi?project=${dataset.projectId}&mode=demo${query}`]}><MultiTechWorkspace /></MemoryRouter>);
function storageSnapshot() { return Array.from({ length: localStorage.length }, (_, i) => {
  const key = localStorage.key(i)!; return [key, localStorage.getItem(key)];
}); }
beforeEach(() => { localStorage.clear(); });

describe('Fusion ordinary source-view contracts', () => {
  it('keeps free-form Project names literal in the selector', () => {
    const html = render();
    const selector = html.match(/<select aria-label="Select project"[\s\S]*?<\/select>/)?.[0] ?? '';
    expect(selector).toContain('CuFe₂O₄/SBA-15');
    expect(selector).not.toContain('SBA-₁₅');
  });
  it('never presents preloaded markers as a saved Result or an inferred phase', () => {
    const html = render();
    expect(html).toContain('Preloaded or raw dataset context; no saved Result selected');
    expect(html).toContain('No eligible source-bound phase findings');
    expect(html).not.toContain('PROVEN SPECIMEN');
    expect(html).not.toContain('Coverage 100');
    expect(html).not.toContain('Cu 2p shows Cu²⁺ envelope');
    expect(html).not.toContain('confirms SBA-15');
    expect(html).not.toContain('Comparison Preview Ready');
  });
  it('uses exact saved output and exact original-workspace links, without writing records', () => {
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([saved]));
    const before = storageSnapshot();
    const html = render(`&xpsRunId=${saved.id}`);
    expect(html).toContain('data-series="[{&quot;x&quot;:931.8,&quot;y&quot;:49.21}]"');
    expect(html).toContain(`dataset=${saved.datasetId}&amp;mode=demo&amp;run=${saved.id}`);
    expect(html).toContain('Saved ProcessingRun output');
    expect(html).toContain('Fusion execution in Agent is unavailable');
    expect(storageSnapshot()).toEqual(before);
  });
  it('requires an explicit run choice and retains unavailable state for a wrong run', () => {
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([saved, { ...saved, id: 'other-run' }]));
    expect(render()).toContain('Select one exact saved ProcessingRun');
    const html = render('&xpsRunId=missing');
    expect(html).toContain('Requested run does not belong');
    expect(html).not.toContain('Saved ProcessingRun output');
    expect(html).not.toContain('&amp;run=saved-xps');
  });
  it('fails closed when the saved catalog cannot be parsed', () => {
    localStorage.setItem('difaryx-demo-processing-runs', 'invalid');
    const before = storageSnapshot();
    expect(render()).toContain('Saved processing catalog is unavailable or invalid');
    expect(storageSnapshot()).toEqual(before);
  });
  it('does not import a different project result when the project changes', () => {
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([{ ...saved, projectId: 'cofe2o4' }]));
    const html = render(`&xpsRunId=${saved.id}`);
    expect(html).toContain('Requested run does not belong');
    expect(html).not.toContain('Saved ProcessingRun output');
  });
  it('does not let a route sample override the dataset specimen metadata', () => {
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([saved]));
    const html = render('&sample=wrong-specimen');
    expect(html).toContain('Requested sample does not match dataset sample metadata');
    expect(html).not.toContain('Saved ProcessingRun output');
  });
  it('renders a recorded empty output without asking Graph to create its built-in signal', () => {
    localStorage.setItem('difaryx-demo-processing-runs', JSON.stringify([{ ...saved, outputData: [], detectedFeatures: [], evidence: [] }]));
    const html = render(`&xpsRunId=${saved.id}`);
    expect(html).toContain('No signal points recorded for this source');
    expect(html).not.toContain('data-series="[]"');
  });
  it('does not substitute a default Demo project for an unknown explicit project', () => {
    const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/workspace/multi?project=missing-project&mode=demo']}><MultiTechWorkspace /></MemoryRouter>);
    expect(html).toContain('Project unavailable');
    expect(html).not.toContain('xrd-demo');
    expect(html).not.toContain('Saved ProcessingRun output');
  });
});
