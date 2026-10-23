import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseXrdLocalReferenceText } from '../../utils/xrdLocalReferenceParser';
import { setRecordScope } from '../../utils/recordNamespace';
import {
  XRD_LOCAL_REFERENCES_STORAGE_KEY, approveXrdLocalReferenceDraftForMatching,
  buildXrdLocalReferenceDraftFromParseResult, canUseXrdLocalReferenceDraftForBackendMatching,
  deleteXrdLocalReferenceDraft, listXrdLocalReferenceDrafts, rejectXrdLocalReferenceDraft,
  saveXrdLocalReferenceDraft,
  getXrdLocalReferenceStorageIssue,
} from '../xrdLocalReferences';

function draft(id = 'test-reference', projectId = 'test-project') {
  return { ...buildXrdLocalReferenceDraftFromParseResult(parseXrdLocalReferenceText('two_theta,relative_intensity\n25.3,100\n37.8,60\n48.1,40', 'synthetic-reference.csv'), { projectId }), id };
}
beforeEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); localStorage.clear(); setRecordScope(null); });

describe('Local XRD reference lifecycle and integrity', () => {
  it('save/reload/review/reject preserve explicit approval and project scope', () => {
    expect(saveXrdLocalReferenceDraft(draft())?.approvalStatus).toBe('not_reviewed');
    expect(canUseXrdLocalReferenceDraftForBackendMatching(listXrdLocalReferenceDrafts('test-project')[0])).toBe(false);
    expect(listXrdLocalReferenceDrafts('other-project')).toEqual([]);
    expect(approveXrdLocalReferenceDraftForMatching('test-reference')?.userApprovedForMatching).toBe(true);
    expect(canUseXrdLocalReferenceDraftForBackendMatching(listXrdLocalReferenceDrafts('test-project')[0])).toBe(true);
    expect(rejectXrdLocalReferenceDraft('test-reference')?.approvalStatus).toBe('rejected');
    expect(canUseXrdLocalReferenceDraftForBackendMatching(listXrdLocalReferenceDrafts('test-project')[0])).toBe(false);
    expect(deleteXrdLocalReferenceDraft('test-reference')).toBe(true);
    expect(listXrdLocalReferenceDrafts('test-project')).toEqual([]);
  });
  it('a full catalog rejects a ninth draft without evicting any saved reference', () => {
    for (let i = 0; i < 8; i++) expect(saveXrdLocalReferenceDraft(draft(`ref-${i}`))).not.toBeNull();
    const before = localStorage.getItem(XRD_LOCAL_REFERENCES_STORAGE_KEY);
    expect(saveXrdLocalReferenceDraft(draft('ninth'))).toBeNull();
    expect(localStorage.getItem(XRD_LOCAL_REFERENCES_STORAGE_KEY)).toBe(before);
  });
  it('an oversized text peak list cannot be saved after preview compaction', () => {
    const text = 'two_theta,relative_intensity\n' + Array.from({ length: 201 }, (_, index) => `${10 + index * 0.1},100`).join('\n');
    const oversized = buildXrdLocalReferenceDraftFromParseResult(parseXrdLocalReferenceText(text, 'oversized.csv'), { projectId: 'test-project' });
    expect(saveXrdLocalReferenceDraft(oversized)).toBeNull();
    expect(listXrdLocalReferenceDrafts('test-project')).toEqual([]);
  });
  it.each(['{broken', '{}', '[{"id":"incomplete"}]'])('unreadable catalogs cannot be overwritten by save or review: %s', raw => {
    localStorage.setItem(XRD_LOCAL_REFERENCES_STORAGE_KEY, raw);
    expect(saveXrdLocalReferenceDraft(draft())).toBeNull();
    expect(approveXrdLocalReferenceDraftForMatching('test-reference')).toBeNull();
    expect(deleteXrdLocalReferenceDraft('test-reference')).toBe(false);
    expect(localStorage.getItem(XRD_LOCAL_REFERENCES_STORAGE_KEY)).toBe(raw);
  });
  it('failed storage writes leave saved approvals unchanged', () => {
    saveXrdLocalReferenceDraft(draft());
    const before = localStorage.getItem(XRD_LOCAL_REFERENCES_STORAGE_KEY);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(approveXrdLocalReferenceDraftForMatching('test-reference')).toBeNull();
    expect(deleteXrdLocalReferenceDraft('test-reference')).toBe(false);
    expect(localStorage.getItem(XRD_LOCAL_REFERENCES_STORAGE_KEY)).toBe(before);
  });
  it('failed storage reads cannot become a successful empty-catalog save', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('storage unavailable'); });
    expect(saveXrdLocalReferenceDraft(draft())).toBeNull();
    expect(getXrdLocalReferenceStorageIssue()).toContain('Existing records have been retained');
  });
  it('distinguishes an empty catalog from a corrupt catalog without rewriting it', () => {
    expect(getXrdLocalReferenceStorageIssue()).toBeNull();
    localStorage.setItem(XRD_LOCAL_REFERENCES_STORAGE_KEY, '{broken');
    expect(getXrdLocalReferenceStorageIssue()).toContain('could not be read');
    expect(localStorage.getItem(XRD_LOCAL_REFERENCES_STORAGE_KEY)).toBe('{broken');
  });
  it('ownership namespaces never import Demo or another user or organization', () => {
    saveXrdLocalReferenceDraft(draft('demo'));
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    setRecordScope({ userId: 'A', organizationId: 'one' });
    expect(listXrdLocalReferenceDrafts('test-project')).toEqual([]);
    saveXrdLocalReferenceDraft(draft('user-a'));
    setRecordScope({ userId: 'B', organizationId: 'one' });
    expect(listXrdLocalReferenceDrafts('test-project')).toEqual([]);
    expect(approveXrdLocalReferenceDraftForMatching('user-a')).toBeNull();
    setRecordScope({ userId: 'A', organizationId: 'two' });
    expect(listXrdLocalReferenceDrafts('test-project')).toEqual([]);
    setRecordScope({ userId: 'A', organizationId: 'one' });
    expect(listXrdLocalReferenceDrafts('test-project').map(record => record.id)).toEqual(['user-a']);
  });
  it('missing verified ownership blocks mutations', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    expect(saveXrdLocalReferenceDraft(draft())).toBeNull();
  });
  it('critical parser errors and fewer than three peaks cannot be approved', () => {
    const invalid = draft();
    invalid.parseResult.validation.errors = ['Invalid reference'];
    saveXrdLocalReferenceDraft(invalid);
    expect(approveXrdLocalReferenceDraftForMatching(invalid.id)?.userApprovedForMatching).toBe(false);
    const short = draft('short');
    short.parseResult.peaks = short.parseResult.peaks.slice(0, 2);
    saveXrdLocalReferenceDraft(short);
    expect(approveXrdLocalReferenceDraftForMatching(short.id)?.userApprovedForMatching).toBe(false);
  });
});
