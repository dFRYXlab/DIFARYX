import { describe, it, expect } from 'vitest';
import { validateProjectListResponse } from '../api/client';

describe('current FastAPI project pagination contract', () => {
  const project = { id: 'project', organizationId: 'actual-org', ownerUserId: 'actual-owner',
    title: 'Local project', createdAt: '2026-10-06T00:00:00Z', updatedAt: '2026-10-06T00:00:00Z' };
  it('normalizes items without inventing owner or request identities', () => {
    expect(validateProjectListResponse({ items: [project], nextCursor: null, hasMore: false }))
      .toEqual({ projects: [project], nextCursor: null });
  });
  it('rejects missing server ownership metadata', () => {
    const { ownerUserId: _owner, ...incomplete } = project;
    expect(() => validateProjectListResponse({ items: [incomplete], nextCursor: null, hasMore: false })).toThrow();
  });
  it('preserves pagination cursor and existing envelope support', () => {
    expect(validateProjectListResponse({ items: [project], nextCursor: 'cursor', hasMore: true }).nextCursor).toBe('cursor');
    expect(validateProjectListResponse({ projects: [project], nextCursor: null, requestId: 'request' }).requestId).toBe('request');
  });
});
