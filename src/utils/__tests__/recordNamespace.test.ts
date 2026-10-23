import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordNamespace, recordStorage, setRecordScope } from '../recordNamespace';
describe('mode/user/organization browser record boundary', () => {
  beforeEach(() => { localStorage.clear(); setRecordScope(null); });
  afterEach(() => { vi.unstubAllEnvs(); setRecordScope(null); });
  it('retains existing demo records without migrating them into a user', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    recordStorage(localStorage).setItem('notebook', 'demo');
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    setRecordScope({ userId: 'a', organizationId: 'one' });
    const a = recordStorage(localStorage); expect(a.getItem('notebook')).toBeNull(); a.setItem('notebook', 'owned-a');
    setRecordScope({ userId: 'b', organizationId: 'one' });
    expect(recordStorage(localStorage).getItem('notebook')).toBeNull();
    setRecordScope({ userId: 'a', organizationId: 'two' });
    expect(recordStorage(localStorage).getItem('notebook')).toBeNull();
    setRecordScope({ userId: 'a', organizationId: 'one' });
    expect(recordStorage(localStorage).getItem('notebook')).toBe('owned-a');
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    expect(recordStorage(localStorage).getItem('notebook')).toBe('demo');
  });
  it('enumerates only the current owner and omits customer records from demo exports', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo'); recordStorage(localStorage).setItem('example','demo');
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server'); setRecordScope({userId:'a',organizationId:'one'});
    recordStorage(localStorage).setItem('owned','a');
    setRecordScope({userId:'b',organizationId:'one'}); recordStorage(localStorage).setItem('owned','b');
    const b=recordStorage(localStorage); expect(b.length).toBe(1); expect(b.key(0)).toBe('owned');
    expect(b.getItem(b.key(0)!)).toBe('b');
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo'); const demo=recordStorage(localStorage);
    expect(demo.length).toBe(1); expect(demo.key(0)).toBe('example');
  });
  it('scopes upload restoration, history and session exports without migrating examples', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');
    const {saveLastUploadedContext,readLastUploadedContext}=await import('../uploadedContextStore');
    const {buildSessionPackage}=await import('../sessionBundle');
    const {getProvenanceTimelineEvents}=await import('../provenanceTimeline');
    saveLastUploadedContext({sessionId:'demo-session',uploadedRunId:'demo-upload',technique:'xrd'});
    recordStorage(localStorage).setItem('difaryx-workflow-notebook-entries',JSON.stringify([{id:'demo-entry',timestamp:'2026-01-01'}]));
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server'); setRecordScope({userId:'a',organizationId:'one'});
    expect(readLastUploadedContext()).toBeNull(); expect(getProvenanceTimelineEvents()).toEqual([]);
    expect(buildSessionPackage().storageData).toEqual({});
    const owned=recordStorage(localStorage);
    owned.setItem('difaryx-workflow-notebook-entries','[]');
    expect(buildSessionPackage().storageData).toEqual({'difaryx-workflow-notebook-entries':'[]'});
  });
  it('fails closed before verified ownership exists', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    expect(recordStorage(localStorage).getItem('notebook')).toBeNull();
    expect(() => recordNamespace()).toThrow('ownership');
    expect(() => recordStorage(localStorage).setItem('notebook', 'unsafe')).toThrow('ownership');
  });
  it('applies ownership to tab-scoped scientific drafts', () => {
    sessionStorage.clear(); vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    recordStorage(sessionStorage).setItem('active-draft', 'example');
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); setRecordScope({ userId:'a',organizationId:'one' });
    expect(recordStorage(sessionStorage).getItem('active-draft')).toBeNull();
  });
  it('retained storage adapters cannot switch owners underneath asynchronous work', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    setRecordScope({ userId: 'a', organizationId: 'one' }); const a = recordStorage(localStorage);
    setRecordScope({ userId: 'b', organizationId: 'one' }); a.setItem('result', 'late-a');
    expect(recordStorage(localStorage).getItem('result')).toBeNull(); expect(a.getItem('result')).toBe('late-a');
  });
});
