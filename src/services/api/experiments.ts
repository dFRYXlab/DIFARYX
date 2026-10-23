import { makeRequest } from './client';
import { scientificOrganizationId } from './scientificRecords';
import { getRecordStorage, recordNamespace } from '../../utils/recordNamespace';
import type { ExperimentConditionLock } from '../../data/experimentConditionLock';
import type { DemoExperiment, Technique } from '../../data/demoProjects';

export interface ExperimentMetadata {
  title: string; technique: Technique; objective: string; sampleName: string; materialSystem: string; notes: string;
  templateMode: 'research' | 'rd' | 'analytical'; modeSetup: Record<string,string>;
  datasetRole: 'primary' | 'supporting' | 'replicate' | 'validation';
}
export interface ExperimentSave {
  metadata: ExperimentMetadata; conditions: ExperimentConditionLock; datasetId: string | null; sourceSha256: string | null;
}
export interface ServerExperiment extends ExperimentSave {
  authority: 'server'; persistence: 'SAVED'; experimentId: string; organizationId: string; projectId: string;
  createKey: string; revision: number; conditionsRevision: number; confirmedRevision: number | null;
  confirmedBy: string | null; creatorId: string; updatedBy: string; createdAt: string; updatedAt: string;
}
export type ExperimentCreated = {
  type: 'EXPERIMENT_CREATED'; authority: 'server' | 'demo_local'; persistence: 'SAVED'; experimentId: string; projectId: string; organizationId:string|null; revision:number|null; datasetId: null;
} | {
  type: 'EXPERIMENT_CREATED_WITH_DATASET'; authority: 'server' | 'demo_local'; persistence: 'SAVED'; experimentId: string; projectId: string; organizationId:string|null; revision:number|null; datasetId: string;
};
export function experimentCreated(record: {experimentId:string;projectId:string;datasetId:string|null;organizationId?:string;revision?:number},authority:ExperimentCreated['authority']): ExperimentCreated {
  if(authority==='server' && (!record.organizationId || !record.revision)) throw new Error('Missing acknowledged Experiment ownership/revision');
  const base={authority,persistence:'SAVED' as const,experimentId:record.experimentId,projectId:record.projectId,organizationId:record.organizationId ?? null,revision:record.revision ?? null};
  return record.datasetId ? {...base,type:'EXPERIMENT_CREATED_WITH_DATASET',datasetId:record.datasetId}
    : {...base,type:'EXPERIMENT_CREATED',datasetId:null};
}
export const experimentFeedback = (outcome: ExperimentCreated) => outcome.type === 'EXPERIMENT_CREATED'
  ? `Experiment saved${outcome.authority === 'demo_local' ? ' locally in Demo' : ''}; awaiting Dataset. This action did not start scientific processing.`
  : `Experiment and Dataset association saved${outcome.authority === 'demo_local' ? ' locally in Demo' : ''}. This action did not start scientific processing.`;

export function experimentSaveNotice(record:Pick<ServerExperiment,'experimentId'|'revision'>|undefined,pending:boolean,acknowledged:boolean) {
  if(acknowledged) return 'Experiment persistence was acknowledged. Any remaining display refresh is separate from saving.';
  if(pending) return 'A previous Create request is unresolved. Its server commit state is unknown until reconciliation; do not assume it is unsaved.';
  if(record) return `Loaded Experiment ${record.experimentId} · revision ${record.revision}. Form changes require an acknowledged save; reconcile the server record if acknowledgement is lost.`;
  return 'Experiment form draft. Save acknowledgement comes from the authorized server project; reconcile unresolved requests before assuming no record was saved.';
}

function validate(value: any,projectId:string): ServerExperiment {
  if (!value || value.authority!=='server' || value.persistence!=='SAVED' || value.organizationId!==scientificOrganizationId()
    || value.projectId!==projectId || typeof value.experimentId!=='string' || typeof value.createKey!=='string'
    || !Number.isInteger(value.revision) || value.revision<1 || !Number.isInteger(value.conditionsRevision) || value.conditionsRevision<1
    || !value.metadata || typeof value.metadata.title!=='string' || !['XRD','XPS','FTIR','Raman'].includes(value.metadata.technique)
    || !value.conditions || typeof value.conditions.userConfirmed!=='boolean'
    || (value.datasetId!==null && typeof value.datasetId!=='string')
    || (value.datasetId===null ? value.sourceSha256!==null : !/^[0-9a-f]{64}$/.test(value.sourceSha256 ?? ''))
    || (value.conditions.userConfirmed ? value.confirmedRevision!==value.conditionsRevision || !value.confirmedBy : value.confirmedRevision!==null)
    || typeof value.creatorId!=='string' || typeof value.updatedBy!=='string' || typeof value.createdAt!=='string' || typeof value.updatedAt!=='string') {
    throw new Error('Invalid authoritative Experiment response; no empty record was substituted');
  }
  return value;
}
async function request(projectId:string,suffix:string,options:Parameters<typeof makeRequest>[1]={}) {
  const owner=recordNamespace();
  const deadline=new AbortController();const timer=setTimeout(()=>deadline.abort(),30000);
  let result:any;
  try {result=await makeRequest(`/api/v1/projects/${encodeURIComponent(projectId)}/experiments${suffix}`,{
    ...options,organizationId:scientificOrganizationId(),signal:options.signal ? AbortSignal.any([options.signal,deadline.signal]) : deadline.signal});}
  finally {clearTimeout(timer);}
  if (recordNamespace()!==owner) throw new Error('Experiment response belongs to a previous account or organization');
  return result;
}
export async function listExperiments(projectId:string,signal?:AbortSignal) {
  const items:ServerExperiment[]=[];let cursor:string|null=null;
  do {
    const page=await request(projectId,`?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,{signal});
    if (!Array.isArray(page.items) || (page.nextCursor!==null && typeof page.nextCursor!=='string')) throw new Error('Invalid Experiment catalog');
    items.push(...page.items.map((item:any)=>validate(item,projectId)));cursor=page.nextCursor;
  } while(cursor);
  return items;
}
export async function readExperiment(projectId:string,id:string,signal?:AbortSignal) {
  const record=validate(await request(projectId,`/${encodeURIComponent(id)}`,{signal}),projectId);
  if (record.experimentId!==id) throw new Error('Experiment identity mismatch');return record;
}
// This retry journal is a presentation hint. Only server lookup/acknowledgement can resolve it.
const pendingKey=(project:string)=>`experiment-create-pending:${project}`;
export function pendingExperiment(project:string): (ExperimentSave & {createKey:string}) | null {
  const raw=getRecordStorage().getItem(pendingKey(project));
  if (!raw) return null;
  try {const value=JSON.parse(raw);if (!value.createKey || !value.metadata || !value.conditions) throw new Error();return value;}
  catch {throw new Error('Pending Experiment request is corrupt. Reconcile the server catalog before another Create.');}
}
export async function reconcileExperiment(project:string) {
  const pending=pendingExperiment(project);if (!pending) return null;
  const page=await request(project,`?create_key=${encodeURIComponent(pending.createKey)}`);
  if (!Array.isArray(page.items) || page.items.length>1) throw new Error('Invalid Experiment reconciliation response');
  return page.items.length ? validate(page.items[0],project) : null;
}
export async function createExperiment(project:string,input:ExperimentSave) {
  const storage=getRecordStorage();
  const pending=pendingExperiment(project);
  if (pending) {
    const content=(value:ExperimentSave)=>JSON.stringify({...value,createKey:undefined,conditions:{...value.conditions,lockedAt:undefined}});
    if (content(pending)!==content(input)) throw new Error('A previous save is unresolved. Reopen its pending draft instead of creating different content.');
    const restored=await reconcileExperiment(project);
    if (restored) {try {storage.removeItem(pendingKey(project));} catch { /* Server acknowledgement remains valid. */ } return restored;}
  }
  const body=pending ?? {...input,createKey:crypto.randomUUID()};
  storage.setItem(pendingKey(project),JSON.stringify(body));
  if (storage.getItem(pendingKey(project))!==JSON.stringify(body)) throw new Error('Cannot retain the Create retry identity; no save was started');
  const saved=validate(await request(project,'',{method:'POST',body}),project);
  if (saved.createKey!==body.createKey) throw new Error('Create acknowledgement identity mismatch');
  // A journal cleanup failure cannot turn an acknowledged server save into a failed save.
  try {storage.removeItem(pendingKey(project));} catch { /* Reconciliation returns the same saved identity. */ }
  return saved;
}
export async function updateExperiment(record:ServerExperiment,input:ExperimentSave) {
  const saved=validate(await request(record.projectId,`/${encodeURIComponent(record.experimentId)}`,{
    method:'PATCH',body:{...input,expectedRevision:record.revision}}),record.projectId);
  if (saved.experimentId!==record.experimentId || saved.revision!==record.revision+1) throw new Error('Experiment update acknowledgement mismatch');
  return saved;
}
export function experimentProjection(record:ServerExperiment): DemoExperiment {
  return {...record.metadata,id:record.experimentId,projectId:record.projectId,projectObjective:record.metadata.objective,
    datasetSource:record.datasetId ? 'upload' : 'later',datasetIds:record.datasetId ? [record.datasetId] : [],
    fileName:'',operator:record.updatedBy,date:record.updatedAt,conditionLock:record.conditions};
}
