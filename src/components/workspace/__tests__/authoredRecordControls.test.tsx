import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AuthoredDraftSave, AuthoredRecordDiscovery, SavedAuthoredRecordView } from '../AuthoredRecordControls';
import { cacheAuthoredRecord, clearAuthoredReadCache, type ServerAuthoredRecord } from '../../../data/authoredRecordCache';
import { setRecordScope } from '../../../utils/recordNamespace';

vi.mock('../../../services/api/scientificRecords', () => ({
  usesServerScientificAuthority: () => import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server',
  scientificOrganizationId: () => 'org-a',
}));
vi.mock('../../../services/api/client', () => ({ makeRequest: vi.fn() }));

describe('authored source identity and discovery rendering (not browser interaction)', () => {
  const record: ServerAuthoredRecord = {
    recordId:'record-a', organizationId:'org-a', projectId:'project-a', creatorId:'user-a', recordType:'report',
    clientRecordId:'draft-a', title:'Saved report', payload:{id:'draft-a', title:'Saved report', sections:[{heading:'Authored text',lines:['Original note']}]},
    sourceRefs:[{authority:'server',organizationId:'org-a',projectId:'project-a',datasetId:'dataset-a',runId:'run-a',resultId:'result-a',
      sourceSha256:'a'.repeat(64),featureCount:37,createdAt:'2026-10-02T00:00:00Z',validationStatus:'not_run'}],
    version:1, linkedRecordId:null,createdAt:'2026-10-02T00:00:00Z',updatedAt:'2026-10-02T00:00:00Z',
  };
  beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'user-a',organizationId:'org-a'});clearAuthoredReadCache();});
  afterEach(()=>{clearAuthoredReadCache();setRecordScope(null);vi.unstubAllEnvs();});
  it('reopens saved prose with exact canonical result identity, full count and existing export formats',()=>{
    const html=renderToStaticMarkup(<MemoryRouter><SavedAuthoredRecordView record={record}/></MemoryRouter>);
    for (const text of ['Original note','result-a','37 complete features','canonicalRun=run-a','Export MD','Export PDF','Export DOCX']) expect(html).toContain(text);
  });
  it('lists server records for their project and clears discovery when the account changes',()=>{
    cacheAuthoredRecord(record);
    expect(renderToStaticMarkup(<MemoryRouter><AuthoredRecordDiscovery kind="report" projectId="project-a"/></MemoryRouter>)).toContain('Saved report');
    setRecordScope({userId:'user-b',organizationId:'org-a'});
    expect(renderToStaticMarkup(<MemoryRouter><AuthoredRecordDiscovery kind="report"/></MemoryRouter>)).not.toContain('Saved report');
  });
  it('does not label a changed local draft as saved or offer server save in demo',()=>{
    cacheAuthoredRecord({...record,payload:{...record.payload,projectId:record.projectId,canonicalResult:record.sourceRefs[0]}});
    const payload={...record.payload,sections:[{heading:'Authored text',lines:['Unsaved edit']}]};
    expect(renderToStaticMarkup(<AuthoredDraftSave kind="report" payload={payload} reference={record.sourceRefs[0]}/>)).toContain('Unsaved draft');
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');
    expect(renderToStaticMarkup(<AuthoredDraftSave kind="report" payload={payload} reference={record.sourceRefs[0]}/>)).toBe('');
  });
  it('does not treat PostgreSQL JSONB key reordering as an unsaved edit',()=>{
    const reordered=Object.fromEntries(Object.entries({...record.payload,projectId:record.projectId,canonicalResult:record.sourceRefs[0]}).reverse());
    cacheAuthoredRecord({...record,payload:reordered});
    expect(renderToStaticMarkup(<AuthoredDraftSave kind="report" payload={record.payload} reference={record.sourceRefs[0]}/>)).toContain('Saved project record');
  });
});
