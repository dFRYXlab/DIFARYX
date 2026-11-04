import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRecordScope, scopedRecordKey } from '../../../utils/recordNamespace';
import { LOCAL_EXPERIMENTS_KEY } from '../../../data/demoProjects';
import { ExperimentModal } from '../ExperimentModal';
const state=vi.hoisted(()=>({context:null as any}));
vi.mock('../../../contexts/ProjectContext',()=>({useProjectContext:()=>state.context}));
const project={id:'project-a',title:'Authorized project',description:'Actual context',organizationId:'org-a',ownerUserId:'a',createdAt:'',updatedAt:''};
const render=()=>renderToStaticMarkup(<MemoryRouter><ExperimentModal open defaultProjectId={project.id} onClose={()=>{}} onCreated={()=>{}}/></MemoryRouter>);
beforeEach(()=>{
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');localStorage.clear();setRecordScope({userId:'a',organizationId:'org-a'});
  state.context={server:true,status:'PROJECT_SELECTED',projects:[project],selectedProjectId:project.id,organization:{activeOrganizationId:'org-a'}};
});
afterEach(()=>{setRecordScope(null);vi.unstubAllEnvs();});
describe('ExperimentModal condition/source presentation',()=>{
  it.each([['research', 'Research Mode'], ['rd', 'R&D Mode'], ['analytical', 'Analytical Mode']] as const)('retains requested %s mode without persisting a draft', (initialMode, label) => {
    const html = renderToStaticMarkup(<MemoryRouter><ExperimentModal open initialMode={initialMode} defaultProjectId={project.id} onClose={() => {}} onCreated={() => {}} /></MemoryRouter>);
    expect(html).toContain('aria-label="Experiment context"');
    expect(html).toContain(label.replace(' Mode', '').replace('&', '&amp;'));
    expect(html).toContain('<dd class="break-words">Authorized project</dd>');
    expect(localStorage.length).toBe(0);
  });
  it('shows genuine User context and truthful unsaved conditions without storage writes',()=>{
    const html=render();expect(html).toContain(project.title);expect(html).toContain('Unsaved changes');
    expect(html).toContain('Save details');expect(html).toContain('reconcile unresolved requests');expect(html).not.toContain('DIFARYX experiment setup');
    expect(localStorage.length).toBe(0);
  });
  it('does not treat corrupt local Demo-shaped conditions as User authority',()=>{
    const key=scopedRecordKey(LOCAL_EXPERIMENTS_KEY);localStorage.setItem(key,'bad-json');
    expect(render()).not.toContain("Saved experiments couldn&#x27;t be loaded");expect(render()).toContain(project.title);expect(localStorage.getItem(key)).toBe('bad-json');
  });
  it('fails closed when the server project context is missing or stale',()=>{
    state.context=null;expect(render()).toContain('Choose a project');
    state.context={server:true,status:'STALE_SELECTION',projects:[project],selectedProjectId:project.id,
      organization:{activeOrganizationId:'org-a',organizations:[]}};
    expect(render()).toContain('Choose a project');expect(localStorage.length).toBe(0);
  });
  it('keeps user names and existing Unicode literal while exposing save details on demand', () => {
    const named = { ...project, title: 'NiFe2O4 and α-Fe₂O₃' };
    state.context.projects = [named];
    const html = render();
    expect(html).toContain('NiFe2O4 and α-Fe₂O₃');
    expect(html).not.toContain('NiFe₂O₄');
    expect(html).toMatch(/<details[^>]*><summary[^>]*>Save details<\/summary>/);
    expect(html).not.toContain('uppercase');
    expect(localStorage.length).toBe(0);
  });
});
