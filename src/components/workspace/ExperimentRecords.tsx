import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useProjectContext } from '../../contexts/ProjectContext';
import { recordNamespace } from '../../utils/recordNamespace';
import { scientificOrganizationId } from '../../services/api/scientificRecords';
import { listExperiments, readExperiment, experimentFeedback, type ExperimentCreated, type ServerExperiment } from '../../services/api/experiments';
import { ExperimentModal } from './ExperimentModal';
import { ProjectContextStatus } from './ProjectContextStatus';
import { Button } from '../ui/Button';
import { readLocalConditionRecords } from '../../data/experimentConditionLock';

/** Browser-local Demo context remains separate from server-owned Experiments. */
export function DemoExperimentRecords({projectId}:{projectId:string}) {
  const [params,setParams]=useSearchParams();
  const [refresh,setRefresh]=useState(0);const [editing,setEditing]=useState(false);
  const [feedback,setFeedback]=useState('');
  const local=readLocalConditionRecords(projectId);const items=local.experiments;
  const selected=params.get('experiment');
  const record=items.find(item=>item.id===selected) ?? null;
  useEffect(()=>{setEditing(false);setFeedback('');},[projectId,selected]);
  return <section className="p-6 space-y-3" data-refresh={refresh}>
    <h2 className="text-lg font-semibold">Demo Experiment context · browser-local records</h2>
    <p>These records are Demo context. Condition confirmation is local review, not scientific validation.</p>
    {local.status==='unavailable' && <p role="alert">Saved Demo Experiment context is unavailable: {local.error}</p>}
    <nav aria-label="Demo Project Experiments" className="space-y-2">
      {items.map(item=><button key={item.id} className="block text-left border border-border rounded p-2" onClick={()=>{
        const next=new URLSearchParams(params);next.set('experiment',item.id);next.set('mode','demo');setParams(next);
      }}>{item.title}<span className="block text-xs">{item.datasetIds.length ? 'Demo Dataset associated; processing is separate' : 'Awaiting Dataset'}</span></button>)}
    </nav>
    {selected && !record && <p role="alert">This Demo Experiment is unavailable in the selected project.</p>}
    {record && <div className="space-y-2">
      <p>Experiment {record.id} · {record.datasetIds.length ? 'Demo Dataset association' : 'No Dataset; no Processing Run or Result implied'}</p>
      <p>{record.conditionLock?.userConfirmed ? 'Locally confirmed conditions; not scientific validation' : 'Draft conditions; review not confirmed'}</p>
      <Button onClick={()=>setEditing(true)}>Edit Demo Experiment</Button>
      <ExperimentModal open={editing} defaultProjectId={projectId} initialExperiment={record} onClose={()=>setEditing(false)}
        onCreated={()=>{throw new Error('Editing an Experiment must retain its identity');}}
        onUpdated={()=>{setRefresh(value=>value+1);setFeedback('Existing Demo Experiment saved in this browser. This action did not start scientific processing.');}} />
    </div>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

/** Experiment context inside the existing Notebook route; no scientific output is inferred. */
export function ExperimentRecords() {
  const context=useProjectContext();const [params,setParams]=useSearchParams();
  const project=context?.status==='PROJECT_SELECTED' ? context.selectedProject : null;
  const selected=params.get('experiment');
  const key=`${recordNamespace()}:${project?.id ?? ''}:${selected ?? ''}`;
  const [state,setState]=useState<{key:string;items:ServerExperiment[];record:ServerExperiment|null;error:string|null}>({key:'',items:[],record:null,error:null});
  const [retry,setRetry]=useState(0);const [modal,setModal]=useState<'new'|'edit'|null>(null);
  const [feedback,setFeedback]=useState('');
  const visible=state.key===key ? state : {items:[],record:null,error:null};
  useEffect(()=>{
    setModal(null);setFeedback('');
    if (!project) return;
    const controller=new AbortController();const owner=recordNamespace();
    setState({key:'',items:[],record:null,error:null});
    (async()=>{
      try {
        const items=await listExperiments(project.id,controller.signal);
        const record=selected ? await readExperiment(project.id,selected,controller.signal) : null;
        if (!controller.signal.aborted && owner===recordNamespace()) setState({key,items,record,error:null});
      } catch(error) {
        if (!controller.signal.aborted && owner===recordNamespace()) setState({key,items:[],record:null,error:error instanceof Error ? error.message : (error as {message?:string})?.message ?? 'Experiment catalog unavailable'});
      }
    })();
    return ()=>controller.abort();
  },[key,retry]);
  function select(id:string|null) {
    const next=new URLSearchParams(params);
    for (const field of ['upload','dataset','datasetInstanceId','canonicalRun','sessionId','source']) next.delete(field);
    if (id) next.set('experiment',id);else next.delete('experiment');
    next.set('mode','user');setParams(next);
  }
  async function refresh() {
    if (!project) throw new Error('Project context changed');
    const owner=recordNamespace();const items=await listExperiments(project.id);
    const record=selected ? await readExperiment(project.id,selected) : null;
    if (owner!==recordNamespace()) throw new Error('Account changed during display refresh');
    setState({key,items,record,error:null});
  }
  async function created(outcome:ExperimentCreated) {
    if (outcome.authority!=='server' || outcome.projectId!==project?.id || outcome.organizationId!==scientificOrganizationId()) throw new Error('Created Experiment context mismatch');
    await refresh();setFeedback(experimentFeedback(outcome));select(outcome.experimentId);
  }
  return <div className="p-6 space-y-4">
    <h1 className="text-xl font-semibold">Notebook · Experiment context</h1>
    <ProjectContextStatus />
    <label className="block text-sm">Project
      <select aria-label="Experiment project" value={project?.id ?? ''} onChange={event=>context?.selectProject(event.target.value || null)} className="ml-2 border border-border rounded p-2">
        <option value="">Select an authorized project</option>
        {context?.projects.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
    </label>
    {project && <>
      <Button onClick={()=>setModal('new')}>New Experiment</Button>
      {feedback && <p role="status">{feedback}</p>}
      {state.key!==key ? <p role="status">Loading authorized Experiments…</p> : visible.error ? <p role="alert">{visible.error} <button onClick={()=>setRetry(value=>value+1)}>Retry</button> <button onClick={()=>select(null)}>Return to project Experiments</button></p> : <>
        {!visible.items.length && <p>No saved Experiments in this project. Creating an Experiment does not require a Dataset.</p>}
        <div className="grid md:grid-cols-[240px_1fr] gap-4">
          <nav aria-label="Project Experiments" className="space-y-2">
            {visible.items.map(item=><button key={item.experimentId} onClick={()=>select(item.experimentId)} className="block w-full text-left border border-border rounded p-2">
              {item.metadata.title}<span className="block text-xs">{item.datasetId ? 'Dataset associated; processing state is separate' : 'Awaiting Dataset'}</span>
            </button>)}
          </nav>
          {visible.record && <section className="border border-border rounded p-4 space-y-2">
            <h2>{visible.record.metadata.title}</h2>
            <p>Experiment {visible.record.experimentId} · revision {visible.record.revision}</p>
            <p>Conditions revision {visible.record.conditionsRevision} · {visible.record.conditions.userConfirmed ? 'Review confirmed; not scientific validation' : 'Draft conditions; review not confirmed'}</p>
            <p>{visible.record.datasetId ? `Dataset reference: ${visible.record.datasetId}. Source availability is checked before attachment/save; this record does not establish processing or validation.` : 'No Dataset. No scientific processing or Result is implied.'}</p>
            <p>{visible.record.metadata.objective}</p><p>{visible.record.metadata.notes}</p>
            <Button onClick={()=>setModal('edit')}>Edit Experiment / Attach Dataset</Button>
          </section>}
        </div>
      </>}
      <ExperimentModal open={modal!==null} defaultProjectId={project.id} serverExperiment={modal==='edit' ? visible.record ?? undefined : undefined}
        onClose={()=>setModal(null)} onCreated={created} onUpdated={async()=>{await refresh();setFeedback('Existing Experiment revision saved. This action did not start scientific processing.');}} />
    </>}
  </div>;
}
