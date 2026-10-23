import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { setRecordScope, scopedRecordKey } from '../../utils/recordNamespace';
import { createProjectReliably, pendingProjectCreateInputs } from '../projectCreation';
import { createProject } from '../api/projects';
vi.mock('../api/projects',()=>({createProject:vi.fn()}));
const save=vi.mocked(createProject);
const ack={id:'server-project',organizationId:'org-a',ownerUserId:'a',title:'Project',createdAt:'actual',updatedAt:'actual'};
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'a',organizationId:'org-a'});localStorage.clear();save.mockReset();});
afterEach(()=>{setRecordScope(null);vi.unstubAllEnvs();});
describe('Project Create authority and retry',()=>{
 it('retries a lost acknowledgement with the exact same key and payload',async()=>{
   save.mockRejectedValueOnce(new Error('Transport timeout')).mockResolvedValueOnce(ack);
   await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow('Retry the same inputs');
   const first=save.mock.calls[0][1];expect(pendingProjectCreateInputs()?.createKey).toBe(first.createKey);
   expect(await createProjectReliably('org-a',{title:'Project'})).toEqual(ack);
   expect(save.mock.calls[1][1]).toEqual(first);expect(pendingProjectCreateInputs()).toBeNull();
 });
 it('coalesces duplicate clicks without a second request',async()=>{
   let resolve!:(value:typeof ack)=>void;save.mockReturnValue(new Promise(r=>resolve=r));
   const first=createProjectReliably('org-a',{title:'Project'});const second=createProjectReliably('org-a',{title:'Project'});
   expect(save).toHaveBeenCalledTimes(1);resolve(ack);expect(await first).toEqual(await second);
 });
 it('does not replace an uncertain request with different inputs',async()=>{
   save.mockRejectedValue(new Error('Lost response'));await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow();
   await expect(createProjectReliably('org-a',{title:'Different'})).rejects.toThrow('original title');expect(save).toHaveBeenCalledTimes(1);
 });
 it('rejects foreign organization acknowledgements',async()=>{
   save.mockResolvedValue({...ack,organizationId:'foreign'});
   await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow('another organization');
   expect(pendingProjectCreateInputs()).not.toBeNull();
 });
 it('does not read another owner pending Create or accept Demo authority',async()=>{
   save.mockRejectedValue(new Error('Lost'));await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow();
   setRecordScope({userId:'b',organizationId:'org-b'});expect(pendingProjectCreateInputs()).toBeNull();
   await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow('ownership');
   vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow('ownership');
 });
 it.each(['', ' ', 'x'.repeat(201), '\u0000bad'])('rejects invalid server fields before allocating a request identity',async title=>{
   await expect(createProjectReliably('org-a',{title})).rejects.toThrow();expect(save).not.toHaveBeenCalled();expect(pendingProjectCreateInputs()).toBeNull();
 });
 it('an empty corrupt retry hint cannot become a new Create',async()=>{
   localStorage.setItem(scopedRecordKey('difaryx-project-create-pending:v1'),'');
   await expect(createProjectReliably('org-a',{title:'Project'})).rejects.toThrow('corrupt');expect(save).not.toHaveBeenCalled();
 });
});
