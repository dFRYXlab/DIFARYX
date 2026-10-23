import { webcrypto } from 'node:crypto';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { setRecordScope } from '../../../utils/recordNamespace';
import { RawFileUpload } from '../RawFileUpload';
import { SourceUploadError } from '../../../services/api/scientificRecords';

// Execute the component's actual event handlers with ephemeral hook/transport doubles.
// These tests do not claim DOM rendering or durable save acceptance.
const harness = vi.hoisted(() => ({ updates: [] as unknown[], callbacks: [] as Array<() => void>,
  stateOverrides: undefined as unknown[] | undefined, refOverrides: undefined as unknown[] | undefined,
  stateIndex: 0, refIndex: 0 }));
vi.mock('react', async importOriginal => {
  const actual: any = await importOriginal();
  const hooks = { useState: (value: unknown) => [harness.stateOverrides ? harness.stateOverrides[harness.stateIndex++] : value, (next: unknown) => harness.updates.push(next)],
    useRef: (value: unknown) => ({ current: harness.refOverrides ? harness.refOverrides[harness.refIndex++] : value }),
    useEffect: (callback: () => void) => harness.callbacks.push(callback) };
  return { ...actual, ...hooks, default: { ...actual.default, ...hooks } };
});
vi.mock('../../../contexts/ProjectContext', () => ({ useProjectContext: () => ({
  selectedProject: { id: 'project-a' }, selectedProjectId: 'project-a',
}) }));

function findHandler(node: any, name: string): Function | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (typeof node.props?.[name] === 'function') return node.props[name];
  const children = [node.props?.children].flat(Infinity);
  for (const child of children) { const handler = findHandler(child, name); if (handler) return handler; }
}
const source = () => new File([Array.from({ length: 12 }, (_, i) => `${10+i},${100+i}`).join('\n')], 'xrd.csv');
beforeEach(() => {
  harness.updates=[]; harness.callbacks=[];
  harness.stateOverrides=undefined; harness.refOverrides=undefined; harness.stateIndex=0; harness.refIndex=0;
  vi.stubGlobal('crypto',webcrypto); vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');
  vi.stubEnv('VITE_USE_REAL_BACKEND','false'); setRecordScope({userId:'a',organizationId:'org-a'});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); setRecordScope(null); });

it.each(['onChange','onDrop'])('passes genuine bytes through existing %s intake, not filename metadata', async handlerName => {
  const file=source();
  const callback=vi.fn(async(run, suppliedFile, progress) => { expect(suppliedFile).toBe(file); expect(run.points).toHaveLength(12); progress('SAVED',run); });
  const tree=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:callback});
  const event={target:{files:[file],value:'selected'},dataTransfer:{files:[file]},preventDefault:vi.fn(),stopPropagation:vi.fn()};
  findHandler(tree,handlerName)!(event);
  await vi.waitFor(()=>expect(callback).toHaveBeenCalledOnce());
  await vi.waitFor(()=>expect(harness.updates).toContain('SAVED'));
  if(handlerName==='onChange')expect(event.target.value).toBe('');
});
it('rejects malformed dropped bytes before the callback and durable intake', async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  const callback=vi.fn(); const tree=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:callback});
  findHandler(tree,'onDrop')!({dataTransfer:{files:[new File(['10,broken'],'xrd.csv')]},preventDefault:vi.fn(),stopPropagation:vi.fn()});
  await vi.waitFor(()=>expect(harness.updates).toContain('FAILED')); expect(callback).not.toHaveBeenCalled();
});
it('file picker cancellation performs no intake',()=>{
  const callback=vi.fn(); const tree=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:callback});
  findHandler(tree,'onChange')!({target:{files:[],value:''}}); expect(callback).not.toHaveBeenCalled();
});
it('distinguishes acknowledged source from a downstream callback rejection',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  const callback=vi.fn(async(run,_file,progress)=>{progress('SAVED',run);throw new Error('navigation rejected');});
  const tree=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:callback});
  findHandler(tree,'onChange')!({target:{files:[source()],value:'selected'}});
  await vi.waitFor(()=>expect(harness.updates.some(value=>typeof value==='string'&&value.includes('was saved, but the following action'))).toBe(true));
});

it('marks terminal-session feedback as requiring an explicit new attempt',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  const callback=vi.fn(async()=>{throw new SourceUploadError('This upload cannot be resumed. A new attempt creates a new Dataset.', 'FAILED', 'dataset-a', 'session-a', true);});
  const tree=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:callback});
  findHandler(tree,'onChange')!({target:{files:[source()],value:'selected'}});
  await vi.waitFor(()=>expect(harness.updates).toContain('FAILED'));
  expect(harness.updates).toContain(true);
  expect(harness.updates.some(value=>typeof value==='string'&&value.includes('cannot be resumed'))).toBe(true);
});

it.each(['server', 'demo'])('renders the local parser caption against acknowledged %s source state', mode=>{
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE',mode);
  const notice='LOCAL PARSE SUCCESS — parsed locally; source is not saved yet. Scientific validation has not run.';
  const texts=(node:any):string => typeof node==='string' ? node : !node || typeof node!=='object' ? '' : [node.props?.children].flat(Infinity).map(texts).join(' ');
  harness.stateOverrides=[false,false,'SAVED',notice,'callback failed',false,false,'xrd.csv'];
  harness.refOverrides=['current',null,{id:'acknowledged-source'},null,false,null];
  const saved=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:vi.fn()});
  expect(texts(saved)).toContain(mode==='server'?'source saved to project.':'source saved locally.');
  expect(texts(saved)).not.toContain('source is not saved yet.');
  expect(texts(saved)).toContain('Scientific validation has not run.');
  harness.stateIndex=0; harness.refIndex=0;
  harness.stateOverrides=[false,false,'PARSING',notice,null,false,false,'xrd.csv'];
  harness.refOverrides=['current',null,null,null,false,null];
  const pending=RawFileUpload({technique:'XRD',projectId:'project-a',onUploadSuccess:vi.fn()});
  expect(texts(pending)).toContain('source is not saved yet.');
});
