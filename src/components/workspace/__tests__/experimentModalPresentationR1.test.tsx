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
    expect(html).toContain(`Workflow mode: ${label.replace('&', '&amp;')}`);
    expect(html).toContain('Project: Authorized project');
    expect(localStorage.length).toBe(0);
  });
  it('shows genuine User context and truthful unsaved conditions without storage writes',()=>{
    const html=render();expect(html).toContain(project.title);expect(html).toContain('authorized server project context');
    expect(html).toContain('Experiment form draft');expect(html).toContain('reconcile unresolved requests');expect(html).not.toContain('curated Demo project context');
    expect(localStorage.length).toBe(0);
  });
  it('does not treat corrupt local Demo-shaped conditions as User authority',()=>{
    const key=scopedRecordKey(LOCAL_EXPERIMENTS_KEY);localStorage.setItem(key,'bad-json');
    expect(render()).not.toContain('Saved local conditions are unavailable');expect(render()).toContain('authorized server project');expect(localStorage.getItem(key)).toBe('bad-json');
  });
  it('fails closed when the server project context is missing or stale',()=>{
    state.context=null;expect(render()).toContain('Project required');
    state.context={server:true,status:'STALE_SELECTION',projects:[project],selectedProjectId:project.id,
      organization:{activeOrganizationId:'org-a',organizations:[]}};
    expect(render()).toContain('Project required');expect(localStorage.length).toBe(0);
  });
});
