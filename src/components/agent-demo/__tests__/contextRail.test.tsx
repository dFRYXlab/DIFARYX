import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { LeftSidebar, agentDatasetLabel } from '../LeftSidebar/LeftSidebar';
import { isSupportedAgentSource } from '../agentRunFoundation';
import { syntheticAgentDatasets } from '../agentSourceContext';
import { agentObjectivePresentations } from '../investigationModel';
import { getProjectDatasets } from '../../../data/demoProjects';
import { agentDatasetsForContext, compatibleAgentDataset, techniqueWorkspacePath } from '../../../pages/AgentWorkspace';
import type { AgentTechniqueId } from '../LeftSidebar/LeftSidebar';

const phaseObjective = agentObjectivePresentations[0].rawInput;
const peakObjective = agentObjectivePresentations[1].rawInput;

function renderRail(objective = phaseObjective, technique: AgentTechniqueId = 'XRD') {
  const projectId = 'cufe2o4-sba15';
  const options = agentDatasetsForContext(getProjectDatasets(projectId), projectId, technique);
  const currentDataset = options[0] ?? null;
  return renderToStaticMarkup(
    <MemoryRouter>
      <LeftSidebar
        currentDataset={currentDataset}
        currentProject={{ id: projectId, name: 'CuFe₂O₄/SBA-15', objective }}
        contextValue={projectId}
        contextOptions={[{ id: '', label: 'No project' }, { id: projectId, label: 'CuFe₂O₄/SBA-15' }]}
        objective={objective}
        technique={technique}
        datasetOptions={options.map((dataset) => ({ id: dataset.id, label: agentDatasetLabel(dataset) }))}
        hasLinkedSource={!!currentDataset}
        canRun={technique === 'XRD' && !!currentDataset}
        techniqueWorkspacePath={techniqueWorkspacePath(technique, projectId)}
      />
    </MemoryRouter>,
  );
}

describe('Agent four-technique context rail', () => {
  it('renders the compact Project, Objective, Technique, Data flow and primary actions', () => {
    const html = renderRail();
    expect(html).toContain('>Project<');
    expect(html).toContain('>Objective<');
    expect(html).toContain('>Technique<');
    expect(html).toContain('>Data<');
    expect(html).toContain('No project');
    expect(html).toContain('Find the leading crystalline phase candidate.');
    expect(html).toContain('CuFe₂O₄/SBA-15');
    expect(html).toContain('cufe2o4-sba15_xrd_demo.xy');
    expect(html).toContain('Run investigation');
    expect(html).toContain('Add data');
    expect(html).toContain('Project history');
    expect(html).not.toMatch(/Project or source context|Sample context|Agent Mode P0|Historical records are separate|Other techniques/);
  });

  it('keeps both canonical objective choices and their concise purpose text', () => {
    const phase = renderRail(phaseObjective);
    const peaks = renderRail(peakObjective);
    expect(phase).toContain('Phase identification');
    expect(phase).toContain('Investigate unexplained peaks');
    expect(peaks).toContain('Investigate residual or unmatched reflections.');
  });

  it('presents all four objectives while keeping unapproved sources disabled', () => {
    const xrd = renderRail(phaseObjective, 'XRD');
    expect(isSupportedAgentSource('XRD', 701)).toBe(true);
    for (const technique of ['XRD', 'XPS', 'FTIR', 'Raman'] as const) {
      expect(xrd).toContain(`>${technique}<`);
    }
    expect(xrd).toContain('role="group" aria-label="Technique"');
    expect(xrd.match(/aria-pressed=/g)).toHaveLength(4);
    expect(xrd).toContain('Run investigation');

    const xps = renderRail(phaseObjective, 'XPS');
    expect(xps).toContain('Survey feature screening');
    expect(xps).not.toContain('>Phase identification<');
    expect(xps).toMatch(/<button[^>]*disabled[^>]*>Run investigation/);
    const ftir = renderRail(phaseObjective, 'FTIR');
    expect(ftir).toContain('Vibrational-band screening');
    expect(ftir).not.toContain('>Phase identification<');
    expect(ftir).toMatch(/<button[^>]*disabled[^>]*>Run investigation/);
    for (const technique of ['Raman'] as const) {
      const html = renderRail(phaseObjective, technique);
      expect(isSupportedAgentSource(technique, 701)).toBe(false);
      expect(html).toContain('Raman peak and mode screening');
      expect(html).toMatch(/<button[^>]*disabled[^>]*>Run investigation/);
      expect(html).not.toContain('>Phase identification<');
      expect(html).not.toContain('XRD objective retained');
    }
  });

  it('filters by project and technique without changing canonical dataset identity', () => {
    const catalog = syntheticAgentDatasets('cu-fe2o4-spinel');
    const clean = catalog.find((dataset) => dataset.id === 'xrd-cufe2o4-clean')!;
    const nickel = catalog.find((dataset) => dataset.id === 'xrd-nife2o4-control')!;
    const copperProject = agentDatasetsForContext(catalog, 'cu-fe2o4-spinel', 'XRD');
    expect(copperProject.map((dataset) => dataset.id)).toEqual([
      'xrd-cufe2o4-clean',
      'xrd-cufe2o4-fe2o3-impurity',
      'xrd-amorphous-dominant',
    ]);
    expect(copperProject[0]).toBe(clean);
    expect(agentDatasetsForContext(catalog, 'nife2o4', 'XRD')).toEqual([nickel]);
    expect(compatibleAgentDataset(clean, 'nife2o4', 'XRD')).toBeNull();
    expect(compatibleAgentDataset(clean, 'cu-fe2o4-spinel', 'XPS')).toBeNull();
    expect(compatibleAgentDataset(clean, 'cu-fe2o4-spinel', 'XRD')).toBe(clean);
  });

  it('filters every first-class technique to its own project datasets without changing identity', () => {
    const projectId = 'cufe2o4-sba15';
    const catalog = getProjectDatasets(projectId);
    for (const technique of ['XRD', 'XPS', 'FTIR', 'Raman'] as const) {
      const options = agentDatasetsForContext(catalog, projectId, technique);
      expect(options).toHaveLength(1);
      expect(options[0].technique).toBe(technique);
      expect(options[0]).toBe(catalog.find(dataset => dataset.id === options[0].id));
    }
    const xrd = agentDatasetsForContext(catalog, projectId, 'XRD')[0];
    expect(compatibleAgentDataset(xrd, projectId, 'XPS')).toBeNull();
  });

  it('distinguishes separate XRD sources that share the same sample display name', () => {
    const projectId = 'cufe2o4-sba15';
    const choices = agentDatasetsForContext([...getProjectDatasets(projectId), ...syntheticAgentDatasets(projectId)], projectId, 'XRD');
    expect(choices.length).toBeGreaterThan(1);
    const labels = choices.map(agentDatasetLabel);
    expect(new Set(labels).size).toBe(choices.length);
    choices.forEach((dataset, index) => {
      expect(labels[index]).toContain(dataset.fileName);
      expect(labels[index]).toContain(`[${dataset.id}]`);
    });
  });

  it('keeps project history scoped even before a scientific source is selected', () => {
    const html = renderToStaticMarkup(<MemoryRouter><LeftSidebar currentDataset={null}
      currentProject={{ id: 'nife2o4', name: 'NiFe₂O₄', objective: phaseObjective }} hasLinkedSource={false} /></MemoryRouter>);
    expect(html).toContain('href="/history?project=nife2o4"');
  });

  it('keeps exact dataset and requested Demo run in technique navigation, dropping mismatched technique context', () => {
    const dataset = getProjectDatasets('cufe2o4-sba15').find(item => item.technique === 'XPS')!;
    const exact = new URL(techniqueWorkspacePath('XPS', dataset.projectId, dataset, 'recorded-run'), 'https://test.invalid');
    expect(exact.searchParams.get('dataset')).toBe(dataset.id);
    expect(exact.searchParams.get('run')).toBe('recorded-run');
    const changed = new URL(techniqueWorkspacePath('FTIR', dataset.projectId, dataset, 'recorded-run'), 'https://test.invalid');
    expect(changed.searchParams.has('dataset')).toBe(false);
    expect(changed.searchParams.has('run')).toBe(false);
  });

  it('pins canonical navigation to its exact source run instead of an unrelated Demo run', () => {
    const dataset = { ...getProjectDatasets('cufe2o4-sba15').find(item => item.technique === 'XPS')!, canonicalResult: {
      authority: 'server' as const, organizationId: 'org', projectId: 'cufe2o4-sba15', datasetId: 'exact-source',
      runId: 'exact-run', resultId: 'exact-result', sourceSha256: 'source-hash', featureCount: 5, createdAt: '', validationStatus: 'not_run',
    }, id: 'exact-source' };
    const exact = new URL(techniqueWorkspacePath('XPS', dataset.projectId, dataset, 'unrelated-run'), 'https://test.invalid');
    expect(exact.searchParams.get('upload')).toBe('exact-source');
    expect(exact.searchParams.get('canonicalRun')).toBe('exact-run');
    expect(exact.searchParams.get('mode')).toBe('user');
    expect(exact.searchParams.has('run')).toBe(false);
  });
});
