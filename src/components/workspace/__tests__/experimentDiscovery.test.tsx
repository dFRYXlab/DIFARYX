import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DemoExperimentRecords} from '../ExperimentRecords';
import {LOCAL_EXPERIMENTS_KEY} from '../../../data/demoProjects';
import {scopedRecordKey,setRecordScope} from '../../../utils/recordNamespace';

beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');localStorage.clear();setRecordScope(null);});
afterEach(()=>{setRecordScope(null);vi.unstubAllEnvs();});
const render=(id:string)=>renderToStaticMarkup(<MemoryRouter initialEntries={['/notebook?project=p&mode=demo&experiment='+id]}><DemoExperimentRecords projectId="p"/></MemoryRouter>);
it('discovers and reopens a source-free local Experiment without inventing scientific context',()=>{
  const records=JSON.stringify([{id:'one',projectId:'p',title:'Approved Demo draft',technique:'XRD',datasetIds:[],conditionLock:{userConfirmed:true}},{id:'foreign',projectId:'other',title:'Foreign context',technique:'XRD',datasetIds:[]}]);
  const key=scopedRecordKey(LOCAL_EXPERIMENTS_KEY);localStorage.setItem(key,records);
  const html=render('one');expect(html).toContain('Approved Demo draft');expect(html).toContain('Edit Demo Experiment');expect(html).toContain('No Dataset; no Processing Run or Result implied');expect(html).not.toContain('Foreign context');expect(localStorage.getItem(key)).toBe(records);
  expect(render('foreign')).toContain('unavailable in the selected project');
});
it('reports corrupt storage without replacing or treating it as a valid empty catalog',()=>{
  const key=scopedRecordKey(LOCAL_EXPERIMENTS_KEY);localStorage.setItem(key,'invalid');
  expect(render('one')).toContain('Saved Demo Experiment context is unavailable');expect(localStorage.getItem(key)).toBe('invalid');
});
