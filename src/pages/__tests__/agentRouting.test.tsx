import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import AgentWorkspace from '../AgentWorkspace';
import * as orchestrator from '../../services/agentOrchestrator';
import { createCanonicalRunBinding } from '../../components/agent-demo/agentRunFoundation';
import { syntheticAgentDatasets, sourceFromDataset, datasetFromSource, datasetFromBinding } from '../../components/agent-demo/agentSourceContext';
import { agentObjectivePresentations, buildInvestigationMap } from '../../components/agent-demo/investigationModel';
import { getCanonicalAgentInvestigation, saveCanonicalAgentInvestigation } from '../../data/agentInvestigationRepository';
import { saveAgentInvestigationNotebookEntry } from '../../data/agentInvestigationHandoffs';
import { AgentInvestigationOutput } from '../../components/agent-demo/AgentInvestigationOutput';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, user: { provider: 'demo', email: 'test@example.test' }, signOut: vi.fn() }) }));
const renderRoute = (url: string) => renderToStaticMarkup(<MemoryRouter initialEntries={[url]}><Routes><Route path="/agent" element={<AgentWorkspace />} /><Route path="/demo/agent" element={<AgentWorkspace />} /></Routes></MemoryRouter>);
function assertCanonical(html: string) {
  expect(html.match(/data-testid="canonical-agent-shell"/g)).toHaveLength(1);
  expect(html.match(/aria-label="Investigation canvas"/g)).toHaveLength(1);
  expect(html.match(/>Dashboard<\/span>/g)).toHaveLength(1);
  expect(html.match(/>Run investigation<\/button>/g)).toHaveLength(1);
  expect(html).not.toMatch(/Multi-tech Evidence Review|GPT-|Run Scientific Review|Run Workflow|Publication readiness|>Memory<|>Reasoning<|>Auto<|>Step</);
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });
describe('Actual routed canonical Agent composition', () => {
  it.each(['/agent', '/demo/agent'])('%s renders one existing shell and one empty canonical canvas', path => {
    const html = renderRoute(path); assertCanonical(html);
    expect(html).toContain('data-state="EMPTY"'); expect(html).not.toContain('canonical-decision-card');
  });
  it.each(['/agent', '/demo/agent'])('%s restores exact persisted science without invoking the orchestrator', async path => {
    for (const index of [0, 1, 2]) {
      const dataset = syntheticAgentDatasets('cu-fe2o4-spinel')[index];
      const objective = agentObjectivePresentations[index === 1 ? 1 : 0].rawInput;
      const session = await orchestrator.executeAgentInvestigation(objective, { datasetId: dataset.id, sampleName: dataset.sampleName, sourceLabel: dataset.fileName, dataPoints: dataset.dataPoints });
      const binding = createCanonicalRunBinding(session, { projectId: dataset.projectId, sampleIdentity: dataset.sampleName, objective, datasetId: dataset.id, sourceLabel: dataset.fileName, technique: 'XRD' }, dataset);
      const record = saveCanonicalAgentInvestigation(binding, 'CuFe2O4');
      const spy = vi.spyOn(orchestrator, 'executeAgentInvestigation'); spy.mockClear();
      const html = renderRoute(`${path}?investigation=${record.investigationId}`);
      assertCanonical(html); expect(spy).not.toHaveBeenCalled(); spy.mockRestore();
      expect(html).toContain('Reopened stored investigation'); expect(html).toContain('canonical-decision-card');
      expect(html).toContain(`data-dataset-id="${dataset.id}"`); expect(html).toContain('investigation-details-dock'); expect(html).toContain('id="agent-dock-tab-map"'); expect(html).toContain('Open investigation inspector');
      expect(html).toContain('BOUNDED'); expect(html).toContain('Validation boundary');
      for (const evidence of session.evidence) expect(html).toContain(evidence.evidenceId);
      expect(getCanonicalAgentInvestigation(record.investigationId)?.binding).toEqual(binding);
      expect(buildInvestigationMap(record.binding.session)).toEqual(buildInvestigationMap(session));
      expect(html.indexOf('canonical-decision-card')).toBeLessThan(html.indexOf('run-source-graph'));
      const entry = saveAgentInvestigationNotebookEntry(record);
      for (const destination of ['Notebook', 'Report'] as const) {
        const output = renderToStaticMarkup(<MemoryRouter><AgentInvestigationOutput entry={entry} destination={destination} /></MemoryRouter>);
        expect(output).toContain(record.investigationId); expect(output).toContain('View source investigation'); expect(output).toContain(session.objective.interpretedType);
      }
    }
  });
  it('invalid IDs cannot impersonate a restored canonical record', () => {
    const html = renderRoute('/agent?investigation=missing'); assertCanonical(html);
    expect(html).toContain('data-state="FAILED"'); expect(html).not.toContain('canonical-decision-card'); expect(html).not.toContain('Reopened stored investigation');
  });
  it.each(['fusion', 'multi'])('blocks %s scope before an unrelated XRD investigation can be offered', scope => {
    const spy = vi.spyOn(orchestrator, 'executeAgentInvestigation');
    const html = renderRoute(`/agent?scope=${scope}&project=cufe2o4-sba15&dataset=cufe2o4-sba15-xrd-demo`);
    expect(html).toContain('Fusion Agent execution unavailable');
    expect(html).toContain('No Fusion investigation has run.');
    expect(html).not.toContain('Run investigation');
    expect(html).not.toContain('canonical-decision-card');
    expect(spy).not.toHaveBeenCalled();
  });
  it('both App routes resolve to the corrected entry and legacy dispatch is absent', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toContain('import("./pages/AgentWorkspace")');
    for (const route of ['/agent', '/demo/agent']) expect(app).toContain(`path="${route}"`);
    const workspace = readFileSync('src/pages/AgentWorkspace.tsx', 'utf8');
    expect(workspace).not.toMatch(/AgentDemo|runAuto|runStep|setTimeout|activeStage|agentContext/);
    expect(workspace).toContain('investigation.css');
    const center = readFileSync('src/components/agent-demo/CenterColumn/CenterColumn.tsx', 'utf8');
    expect(center).not.toMatch(/RichWorkflow|CompactWorkflowStepper|activeStage|agentContext/);
  });
  it('source presentation adapter retains every original point and source identity', () => {
    const dataset = syntheticAgentDatasets('project')[1];
    const source = sourceFromDataset(dataset);
    expect(datasetFromSource(source).dataPoints).toEqual(dataset.dataPoints);
    expect(datasetFromSource(source).id).toBe(dataset.id);
  });
  it('persists a sample machine ID separately from its recorded display name', async () => {
    const dataset = { ...syntheticAgentDatasets('project')[0], id: 'immutable-instance', sampleName: 'Sample', sampleIdentity: 'sample' };
    const source = sourceFromDataset(dataset);
    const objective = agentObjectivePresentations[0].rawInput;
    const session = await orchestrator.executeAgentInvestigation(objective, { datasetId: dataset.id, sampleName: dataset.sampleName, sourceLabel: dataset.fileName, dataPoints: dataset.dataPoints });
    const binding = createCanonicalRunBinding(session, { projectId: 'project', sampleIdentity: source.sampleIdentity, objective, datasetId: dataset.id, sourceLabel: dataset.fileName, technique: 'XRD' }, dataset);
    const record = saveCanonicalAgentInvestigation(binding, 'Project');
    const reopened = getCanonicalAgentInvestigation(record.investigationId)!;
    expect(reopened.sampleIdentity).toBe('sample');
    expect(datasetFromBinding(reopened.binding).sampleName).toBe('Sample');
    expect(sourceFromDataset(datasetFromBinding(reopened.binding)).sampleIdentity).toBe('sample');
    expect(reopened.datasetId).toBe('immutable-instance');
    const html = renderRoute(`/agent?investigation=${record.investigationId}`);
    expect(html).toContain('Sample ID:'); expect(html).toContain('Sample');
  });
});
