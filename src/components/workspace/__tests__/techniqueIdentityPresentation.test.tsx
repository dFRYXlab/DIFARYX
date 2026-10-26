import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { TechniqueEvidenceRail } from '../TechniqueEvidenceRail';
import { getTechniqueWorkspaceConfig } from '../../../data/techniqueWorkspaceContent';

describe('Dataset identity at the Registry-to-Analysis handoff', () => {
  it.each(['CuFe2O4_SBA15_XRD_001.xy', 'CuFe₂O₄/SBA-15', 'NiFe2O4', 'SBA-15'])('preserves the literal source name %s', fileName => {
    const html = renderToStaticMarkup(<MemoryRouter><TechniqueEvidenceRail
      config={getTechniqueWorkspaceConfig('xrd')}
      dataset={{ fileName, sessionId: 'ANL-2024-000123', source: 'user_uploaded', parseState: '', processingState: '', projectAttachment: 'CuFe₂O₄/SBA-15', lifecycleState: '', permissionState: '', saveState: '' }}
      pipelineStates={{}} autoMode={false} onToggleAutoMode={() => {}} onSaveSession={() => {}}
      attachProjectPath="/project/cufe2o4-sba15" agentPath="/demo/agent" notebookPath="/notebook" reportPath="/reports" exportPath="/export"
    /></MemoryRouter>);
    expect(html).toContain(`>${fileName}</p>`);
    expect(html).toContain('CuFe₂O₄/SBA-15');
    expect(html).not.toContain('SBA-₁₅');
    expect(html).not.toContain('CuFe₂O₄_SBA15_XRD_001.xy');
  });
});
